/* The three cache slots hold public, date-scoped observations only. */
const AndroidData = (() => {
  const scopes = ['T1','CONCOURSE','T2'];
  const failed = (summary, keys) => [summary?.readStatus?.failedGroups, summary?.readStatus?.skippedGroups]
    .some(group => Array.isArray(group) && group.some(key => keys.includes(key)));
  function schedule(summary, day, place) {
    const data = summary?.airport?.scheduledBriefing;
    const expected = place === 'ALL' ? scopes : [place];
    if (failed(summary,['database','departureScheduleRows']) ||
        data?.basis !== 'OFFICIAL_DEPARTURE_SCHEDULE' || data.serviceDateKst !== day || !Array.isArray(data.scheduled))
      return {rows:[], partial:true};
    const rows = expected.flatMap(scope => {
      const matches = data.scheduled.filter(row => row?.terminal === scope);
      const row = matches[0];
      return matches.length === 1 && Number.isSafeInteger(row.flights) && row.flights >= 0 &&
        Date.parse(row.retrievedAt) <= Date.now() ? [row] : [];
    });
    return {rows, partial:data.capped !== false || rows.length !== expected.length};
  }
  async function load(day, signal, fetcher) {
    const key = 'koretail-worker-forecast-v1-' + (Date.parse(day)/86400000 % 3);
    const matches = item => item?.serviceDateKst === day && item.airport?.serviceDateKst === day;
    try {
      const response = await fetcher('/api/live/summary?date='+day,{signal,cache:'no-store'});
      if (!response.ok) throw Error();
      const summary = await response.json();
      if (!matches(summary) || summary.clientRefresh || failed(summary,['database'])) throw Error();
      const {serviceDateKst,readStatus,generatedAt,airport} = summary;
      const fields = ['serviceDateKst','forecastCoverage','passengerForecastRetrievedAtByTerminal',
        'passengerForecastTimelineByTerminal','scheduledBriefing','periodComparisons','congestion'];
      const snapshot = {serviceDateKst,readStatus,generatedAt,airport:Object.fromEntries(fields.map(f=>[f,airport[f]]))};
      const usable = schedule(summary,day,'ALL').rows.length || ['T1','T2'].some(scope =>
        ['flat','ready'].includes(KoretailWorkerData.readForecast(summary,day,scope,null).status) ||
        KoretailWorkerData.readCheckpoint(summary,day,scope).status === 'current');
      if (usable && !signal.aborted) {
        try { localStorage.setItem(key,JSON.stringify({summary:snapshot,savedAt:new Date().toISOString()})); } catch {}
      }
      return {status:'live',summary};
    } catch (error) {
      if (signal.aborted) throw error;
      try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (matches(saved?.summary) && Date.parse(saved.savedAt) <= Date.now()) return {...saved,status:'saved'};
      } catch {}
      return {status:'error'};
    }
  }
  function departures(data, day, place) {
    if (data?.serviceDateKst !== day || data.mode !== 'live-flights' ||
        !['OFFICIAL_DEPARTURE_SCHEDULE','COLLECTED_FLIGHT_RECORDS'].includes(data.basis) ||
        !(Date.parse(data.retrievedAt) <= Date.now()) || !Array.isArray(data.flights)) return null;
    const rows = new Map();
    for (const row of data.flights) {
      if (row?.direction !== 'departure' || row.status === 'cancelled' || !row.physicalFlightId ||
          !row.flightNumber || (place !== 'ALL' && row.terminal !== place)) continue;
      const time = Date.parse(row.scheduledAt);
      if (!Number.isFinite(time) || new Date(time+9*3600000).toISOString().slice(0,10) !== day) continue;
      rows.set(row.physicalFlightId, row);
    }
    return [...rows.values()].sort((a,b)=>Date.parse(a.scheduledAt)-Date.parse(b.scheduledAt));
  }
  return {load,schedule,departures};
})();
