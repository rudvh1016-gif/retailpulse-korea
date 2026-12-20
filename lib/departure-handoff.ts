import {isValidKstDay,kstDayOf,shiftKstDay} from './kst';
import type {GlanceScope} from './airport-glance';
import type {GlanceWeekReference} from './glance-week-comparison';
import type {summarizeScheduledBriefing} from './scheduled-briefing';

type Schedule = ReturnType<typeof summarizeScheduledBriefing>;
const count = (value:unknown):value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** The held airport timetable is independent of the health of yesterday's scan.
 * It is never promoted into the current scan or combined with partial live rows. */
export function advanceDepartures(schedule:Schedule|undefined,day:string,scope:GlanceScope,now:number) {
  if (!isValidKstDay(day) || !Number.isFinite(now) || kstDayOf(new Date(now).toISOString())!==day ||
      !schedule || schedule.serviceDateKst!==day || schedule.basis!=='OFFICIAL_DEPARTURE_SCHEDULE' ||
      schedule.capped!==false || !Array.isArray(schedule.scheduled)) return null;
  const seen=new Set<string|null>();
  let sum=0;
  for (const item of schedule.scheduled) {
    if (!item || seen.has(item.terminal) || !count(item.flights) || !item.retrievedAt ||
        !Number.isFinite(Date.parse(item.retrievedAt)) || Date.parse(item.retrievedAt)>now) return null;
    seen.add(item.terminal);
    sum+=item.flights;
  }
  if (scope!=='all') {
    const held=schedule.scheduled.find(row=>row.terminal===scope);
    return held ? {flights:held.flights,retrievedAt:held.retrievedAt}:null;
  }
  const all=schedule.ranking?.all;
  if (!seen.has('T1') || !seen.has('T2') || !seen.has('CONCOURSE') || !all ||
      !count(all.totalFlights) || sum!==all.totalFlights || !all.retrievedAt ||
      !Number.isFinite(Date.parse(all.retrievedAt)) || Date.parse(all.retrievedAt)>now) return null;
  return {flights:all.totalFlights,retrievedAt:all.retrievedAt};
}

/** Require coverage across the airport before replacing a held timetable.
 * Unplaced flights may contribute only to the airport total. */
export function completeHandoff(totals:GlanceWeekReference['selectedFlights']|undefined) {
  return !!totals && count(totals.all) && count(totals.T1) && count(totals.T2) && count(totals.CONCOURSE)
    && totals.all >= totals.T1 + totals.T2 + totals.CONCOURSE;
}

export function historicalDepartures(reference:GlanceWeekReference|null|undefined,day:string,scope:GlanceScope) {
  if (!reference || !isValidKstDay(day) || reference.day!==day || reference.previousDay!==shiftKstDay(day,-7)) return null;
  const n=reference.flights?.[scope];
  return typeof n==='number' && Number.isSafeInteger(n) && n>=0 ? n:null;
}
