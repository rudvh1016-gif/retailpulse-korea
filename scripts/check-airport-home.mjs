import {missingPanels} from '../lib/airport-panel-health.mjs';
import { pathToFileURL } from 'node:url';

import table from '../config/airport-destinations.v1.json' with { type: 'json' };

// Mirror airport-destinations.ts in the dependency-free observer. Never infer
// a country or log arbitrary text from a new provider label.
const keyOf = name => name.trim().replace(/\s*\/\s*/g,'/').replace(/\s+/g,' ');
const names = new Set(table.destinations.map(d=>keyOf(d.name)));
const codes = new Set(table.destinations.map(d=>d.iata));
export function unreviewedDepartures(flights, day) {
  if (!Array.isArray(flights?.flights)) return 0;
  return flights.flights.filter(row=>{
    if(row?.direction!=='departure' || typeof row.scheduledAt!=='string' || !row.scheduledAt.startsWith(day+'T')) return false;
    const key = typeof row.airportCode==='string' ? keyOf(row.airportCode) : '';
    return !names.has(key) && !codes.has(key.toUpperCase());
  }).length;
}

const positive = n => Number.isSafeInteger(n) && n > 0;

// Public flight rows accumulate changes. Compare counts only when both
// feeds cover the same day, without claiming membership or pruning history.
export function departureScope(summary, flights, day) {
  if (!Array.isArray(summary?.sources) || summary.mode!=='live-summary' || summary.serviceDateKst!==day ||
      flights?.mode!=='live-flights' || flights.serviceDateKst!==day || flights.truncated!==false ||
      !Array.isArray(flights.flights) || summary.airport?.flightScope?.capped!==false) return;
  const receipts=summary.sources.filter(s=>s?.sourceId==='INCHEON_FLIGHT_DETAIL');
  const at=Date.parse(receipts[0]?.retrievedAt);
  if (receipts.length!==1 || receipts[0].status!=='LIVE' || !Number.isFinite(at) || kst(at).slice(0,10)!==day) return;
  const match=/^recent \d{4}-\d\d-\d\d\.\.(\d{4}-\d\d-\d\d); .*?today unique physical (\d+);/.exec(receipts[0].detail);
  if (!match || match[1]!==day || !positive(Number(match[2]))) return;
  const ids=flights.flights.filter(r=>r?.direction==='departure' && typeof r.scheduledAt==='string' &&
    r.scheduledAt.startsWith(day+'T')).map(r=>r.physicalFlightId);
  if (!ids.every(id=>typeof id==='string'&&id) || new Set(ids).size!==ids.length ||
      ids.length!==summary.airport.departuresTrackedToday || ids.length!==summary.airport.flightScope.total) return;
  return {latest:Number(match[2]),stored:ids.length};
}

// HTML contains placeholders before hydration. Check the two public feeds
// that populate the home screen, without keys, cache busting or provider calls.
export function checkHome(summary, flights, day) {
  const a = summary?.airport;
  const errors = [];
  if (summary?.mode !== 'live-summary' || summary.serviceDateKst !== day || summary.todayKst !== day) errors.push('SUMMARY_DATE');
  if (summary?.readStatus?.status === 'DEGRADED') errors.push('SUMMARY_DEGRADED');
  if (flights?.mode !== 'live-flights' || flights.serviceDateKst !== day || flights.truncated !== false) errors.push('FLIGHT_WINDOW');
  if (!Number.isSafeInteger(a?.todayExpectedPassengersTotal) || a.todayExpectedPassengersTotal < 0 || a.forecastCoverage?.all !== 'COMPLETE') errors.push('PASSENGERS');
  const byTerminal = a?.todayExpectedPassengersByTerminal;
  if (Number.isSafeInteger(byTerminal?.T1) && Number.isSafeInteger(byTerminal?.T2)
    && a.todayExpectedPassengersTotal !== byTerminal.T1 + byTerminal.T2) errors.push('PASSENGER_SUM');
  if (!positive(a?.departuresTrackedToday) || a?.flightScope?.capped !== false || a.flightScope.total !== a.departuresTrackedToday) errors.push('DEPARTURES');
  const rows = Array.isArray(flights?.flights) ? flights.flights : [];
  for (const key of ['T1','T2']) {
    const pax = a?.todayExpectedPassengersByTerminal?.[key];
    if (!Number.isSafeInteger(pax) || pax < 0 || a?.forecastCoverage?.byTerminal?.[key] !== 'COMPLETE') errors.push(key+'_PASSENGERS');
    if (!positive(a?.departuresTrackedTodayByTerminal?.[key]) || a.flightScope?.[key] !== a.departuresTrackedTodayByTerminal[key]) errors.push(key+'_DEPARTURES');
    if (!rows.some(r=>r?.direction==='departure' && r.terminal===key && typeof r.scheduledAt==='string' && r.scheduledAt.startsWith(day+'T') && typeof r.airportCode==='string' && r.airportCode.trim())) errors.push(key+'_DESTINATIONS');
  }
  return errors;
}

const kst = now => new Date(now + 9*3600000).toISOString();
export function periodicSlot(now) {
  const local = kst(now);
  return [5,8,11,14,17,20,23].includes(Number(local.slice(11,13))) && Number(local.slice(14,16)) < 15;
}

export function checkClose(report, today) {
  const prior = n => new Date(Date.parse(today+'T00:00:00Z')-86400000*n).toISOString().slice(0,10);
  if (report?.day !== prior(1) || report.waiting !== false || !Array.isArray(report.days)) return ['CLOSE_DATE'];
  const errors = [];
  for (const day of [prior(1),prior(2)]) {
    const row = report.days.find(r=>r?.day===day);
    const pair = row?.flights ?? (positive(row?.assigned?.excluded) ? row.assigned.flights : null);
    for (const key of ['T1','T2']) {
      const row=pair?.[key];
      if (!positive(row?.total)) errors.push(day+'_'+key+'_CLOSE');
      else if (![row.east,row.west].every(n=>Number.isInteger(n)&&n>=0) ||
               !Object.keys(row.zones?.routes??{}).length) errors.push(day+'_'+key+'_ZONES');
    }
  }
  return errors;
}

// One retry of a failed public GET only. No cache-busting or provider dispatch.
export async function readPublic(path, request=fetch, pause=()=>new Promise(r=>setTimeout(r,3000))) {
  for (let attempt=0; attempt<2; attempt++) {
    let res;
    try {
      res = await request('https://koretaildata.com/api/live/'+path, {signal:AbortSignal.timeout(12000),redirect:'error'});
      if (res.ok) return await res.json();
      if (res.status < 500) throw Error('HTTP '+res.status);
    } catch (error) {
      if (attempt || res || !(error instanceof TypeError || error.name==='TimeoutError')) throw error;
    }
    if (attempt) throw Error('HTTP '+res.status);
    await pause();
  }
}

const now = Date.now();
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href &&
    (!process.argv.includes('--periodic') || periodicSlot(now))) {
  const local = kst(now), day = local.slice(0,10);
  const includeClose = Number(local.slice(11,13))>=5;
  const [summary,flights,close,hours,recent] = await Promise.allSettled([
    readPublic('summary'),readPublic('flights?date='+day+'&_day='+day),
    ...(includeClose ? [readPublic('airport-close'), readPublic('airport-close?view=hours'), readPublic('duty-free-exchange/recent')] : []),
  ]);
  const errors = checkHome(summary.value,flights.value,day);
  const scope = departureScope(summary.value,flights.value,day);
  if (scope && scope.latest!==scope.stored) {
    console.log('::notice title=Departure counts::'+day+' latest scan '+scope.latest+', accumulated '+scope.stored);
    if (scope.latest>scope.stored) errors.push('DEPARTURE_COUNT_SHORTFALL');
  }
  const unknown = unreviewedDepartures(flights.value,day);
  if (unknown) console.warn('::warning title=Airport destination review::'+day+' departures requiring country review before close: '+unknown);
  if (includeClose) errors.push(...checkClose(close.value,day));
  if(includeClose){
    // Keep secondary feeds distinct from the core home availability result.
    const gaps=missingPanels(summary.value,hours.value,recent.value,now);
    if(gaps.length)console.warn('::warning title=Airport panel coverage::'+day+' '+gaps.join(', '));
  }
  if(errors.length){
    console.error('::error title=Airport verification::'+day+' '+errors.join(', '));
    process.exitCode=1;
  }else console.log(day+' airport home OK: all, T1, T2. Forecast, flights, destinations'+(includeClose?' and prior close comparison':'')+' present.');
}
