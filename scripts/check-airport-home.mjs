import { pathToFileURL } from 'node:url';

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
  if (!(a?.departuresTrackedToday > 0)) errors.push('DEPARTURES');
  const rows = Array.isArray(flights?.flights) ? flights.flights : [];
  for (const key of ['T1','T2']) {
    const pax = a?.todayExpectedPassengersByTerminal?.[key];
    if (!Number.isSafeInteger(pax) || pax < 0 || a?.forecastCoverage?.byTerminal?.[key] !== 'COMPLETE') errors.push(key+'_PASSENGERS');
    if (!(a?.departuresTrackedTodayByTerminal?.[key] > 0)) errors.push(key+'_DEPARTURES');
    if (!rows.some(r=>r?.direction==='departure' && r.terminal===key && typeof r.scheduledAt==='string' && r.scheduledAt.startsWith(day+'T') && typeof r.airportCode==='string' && r.airportCode.trim())) errors.push(key+'_DESTINATIONS');
  }
  return errors;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const day = new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const read = async path => {
    const res = await fetch('https://koretaildata.com/api/live/'+path, {signal: AbortSignal.timeout(15000), redirect:'error'});
    if (!res.ok) throw Error('HTTP '+res.status);
    return res.json();
  };
  const [summary,flights] = await Promise.allSettled([read('summary'),read('flights?date='+day+'&_day='+day)]);
  const errors = checkHome(summary.value,flights.value,day);
  if(errors.length){
    console.error('::error title=Airport home verification::'+day+' '+errors.join(', '));
    process.exitCode=1;
  }else console.log(day+' airport home OK: all, T1, T2. Public forecast, flight counts and destinations present.');
}
