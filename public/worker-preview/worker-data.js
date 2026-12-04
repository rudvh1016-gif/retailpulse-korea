/* Shared by the optional worker preview and its data-contract tests. */
(function (root) {
  'use strict';

  const HOUR = 3600000;
  const DAY = 24 * HOUR;
  const MAX_AGE = 30 * HOUR;
  const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

  function validDay(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
    const stamp = Date.parse(day + 'T00:00:00Z');
    return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === day;
  }

  function instant(iso) {
    return typeof iso === 'string' && isoTime.test(iso) && validDay(iso.slice(0, 10)) ? Date.parse(iso) : NaN;
  }

  function clockMinutes(value) {
    if (value === '24:00') return 1440;
    if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return NaN;
    return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  }

  function sourceFailed(data) {
    const groups = [data?.readStatus?.failedGroups, data?.readStatus?.skippedGroups];
    return groups.some(group => Array.isArray(group) && group.some(key => key === 'database' || key === 'passengerForecastRows'));
  }

  function matchingDate(data, day) {
    return validDay(day) && data?.serviceDateKst === day && data.airport?.serviceDateKst === day;
  }

  /* Only complete one-hour A5 departure bins inside the shift can compete.
     Concourse departures share T1 passenger coverage. */
  function readForecast(summary, day, place, shift, asOfIso = new Date().toISOString()) {
    const scope = place === 'CONCOURSE' ? 'T1' : place;
    const result = {status:'missing', scope, asOf:null, bands:[], peaks:[]};
    if (scope !== 'T1' && scope !== 'T2') return result;
    if (sourceFailed(summary) || summary?.clientRefresh) return {...result, status:'failed'};
    if (!matchingDate(summary, day)) return result;

    const airport = summary.airport;
    const coverage = airport.forecastCoverage?.byTerminal?.[scope];
    const stamp = airport.passengerForecastRetrievedAtByTerminal?.[scope];
    if (Number.isFinite(instant(stamp))) result.asOf = stamp;
    if (coverage !== 'COMPLETE') return {...result, status:coverage === 'PARTIAL' ? 'partial' : 'missing'};
    const age = instant(asOfIso) - instant(stamp);
    if (!Number.isFinite(age) || age < 0 || age > MAX_AGE) return {...result, status:'stale'};
    const open = shift == null ? 0 : clockMinutes(shift.open);
    const close = shift == null ? 1440 : clockMinutes(shift.close);
    if (!Number.isFinite(open) || !Number.isFinite(close) || close < open) return {...result, status:'short'};
    const from = open === close ? 0 : Math.ceil(open / 60);
    const to = open === close ? 24 : Math.floor(close / 60);
    if (to - from < 2) return {...result, status:'short'};

    const rows = airport.passengerForecastTimelineByTerminal?.[scope];
    if (!Array.isArray(rows) || !rows.length) return {...result, status:'partial'};
    const midnight = Date.parse(day + 'T00:00:00+09:00');
    const hours = new Map();
    for (const row of rows) {
      const start = instant(row?.targetStartAt), end = instant(row?.targetEndAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return {...result, status:'partial'};
      if (end <= midnight + from * HOUR || start >= midnight + to * HOUR) continue;
      const hour = (start - midnight) / HOUR;
      const people = row.expectedPassengers;
      if (!Number.isInteger(hour) || hour < from || hour >= to || end - start !== HOUR ||
          hours.has(hour) || !Number.isSafeInteger(people) || people < 0) return {...result, status:'partial'};
      hours.set(hour, people);
    }
    if (hours.size !== to - from) return {...result, status:'partial'};
    const bands = Array.from({length:to-from}, (_, index) => ({hour:from+index, people:hours.get(from+index)}));
    const most = Math.max(...hours.values());
    const peaks = bands.filter(row => row.people === most).map(row => row.hour);
    if (peaks.length === bands.length) return {...result, status:'flat', bands};
    return {...result, status:'ready', bands, peaks};
  }

  function storageDefault() {
    try { return root.localStorage; } catch { return null; }
  }

  function compact(summary) {
    const airport = summary.airport;
    return {
      serviceDateKst:summary.serviceDateKst, readStatus:summary.readStatus, generatedAt:summary.generatedAt,
      airport:{
        serviceDateKst:airport.serviceDateKst, forecastCoverage:airport.forecastCoverage,
        passengerForecastRetrievedAtByTerminal:airport.passengerForecastRetrievedAtByTerminal,
        passengerForecastTimelineByTerminal:airport.passengerForecastTimelineByTerminal
      }
    };
  }

  /* Fixed cache slots bound storage. The embedded date must still match exactly.
     Keep a known good snapshot if a newer request reports missing coverage. */
  async function loadDay(day, options = {}) {
    if (!validDay(day)) throw new RangeError('Invalid forecast date');
    const storage = options.storage === undefined ? storageDefault() : options.storage;
    const now = options.now ? new Date(options.now).toISOString() : new Date().toISOString();
    const key = 'koretail-worker-forecast-v1-' + (Math.floor(Date.parse(day+'T00:00:00Z') / DAY) % 3);
    let saved = null;
    try {
      const record = JSON.parse(storage?.getItem(key) || 'null');
      if (matchingDate(record?.summary, day) && Number.isFinite(instant(record.savedAt)) && instant(record.savedAt) <= instant(now)) saved = record;
    } catch { /* Browser storage is optional. */ }
    try {
      const fetcher = options.fetcher || root.fetch.bind(root);
      const response = await fetcher('/api/live/summary?date=' + day, {signal:options.signal, cache:'no-cache', headers:{Accept:'application/json'}});
      if (!response.ok) throw new Error('Summary unavailable');
      const summary = await response.json();
      if (!matchingDate(summary, day) || sourceFailed(summary) || summary.clientRefresh) throw new Error('Forecast read failed');
      const snapshot = compact(summary);
      const usable = (item, scope) => ['flat','ready'].includes(readForecast(item,day,scope,null,now).status);
      const terminals = ['T1','T2'];
      const hasNewData = terminals.some(scope => usable(snapshot, scope));
      const losesData = saved && terminals.some(scope => usable(saved.summary, scope) && !usable(snapshot, scope));
      const isOlder = saved && instant(saved.summary.generatedAt) > instant(snapshot.generatedAt);
      if (hasNewData && !losesData && !isOlder) {
        try { storage?.setItem(key, JSON.stringify({savedAt:now,summary:snapshot})); } catch { /* Storage may be disabled or full. */ }
      }
      return {status:'live', summary, savedAt:null};
    } catch (error) {
      if (error?.name === 'AbortError' || options.signal?.aborted) throw error;
      return saved ? {status:'saved', summary:saved.summary, savedAt:saved.savedAt}
                   : {status:'error', summary:null, savedAt:null};
    }
  }

  root.KoretailWorkerData = {readForecast, loadDay};
})(typeof window !== 'undefined' ? window : globalThis);
