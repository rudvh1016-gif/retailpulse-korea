import type { LiveSummary } from '../app/live-signals';
import type { AirportPassengerStatsReply } from '../app/airport-passenger-stats-client';
import { dutyFreePresentation, validDutyFreeSnapshot } from './duty-free-exchange';
import { kstDayOf } from './kst';
import { selectHomeMonthlyCountries } from './home-monthly-countries';
import { queueHeat } from './airport-queue-heat';
import { isValidSummaryRefreshPayload } from './summary-refresh-policy';

type DatedValue = { day: string; checkedAt: string; value: number };
export type AirportTravelSnapshot = {
 passengers?: DatedValue;
 flights?: DatedValue & { basis: 'OFFICIAL_DEPARTURE_SCHEDULE' | 'COLLECTED_FLIGHT_RECORDS' };
 wait?: DatedValue & { terminal: 'T1' | 'T2'; zone: string; lowerBound: boolean; fresh: boolean };
 rate?: DatedValue & { publicationDateKst: string };
 routes?: {
  month: string;
  previousMonth: string | null;
  checkedAt: string;
  previousCheckedAt: string | null;
  rows: { code: string; label: string; departures: number; previousDepartures: number | null }[];
 };
};

const validClock = (value: unknown, now: number): value is string =>
 typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now;
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function projectAirportTravelSnapshot(summary: unknown, exchange: unknown, monthly: unknown, now: number, summaryDate?: string): AirportTravelSnapshot {
 const today = kstDayOf(new Date(now).toISOString());
 const day = summaryDate ?? today;
 const result: AirportTravelSnapshot = {};
 if (isValidSummaryRefreshPayload(summary, day)) {
  const { airport } = summary as LiveSummary;
  if (airport.forecastCoverage?.all === 'COMPLETE' && count(airport.todayExpectedPassengersTotal)
      && validClock(airport.passengerForecastRetrievedAt, now)) {
   result.passengers = {day, value:airport.todayExpectedPassengersTotal, checkedAt:airport.passengerForecastRetrievedAt};
  }
  const held = airport.scheduledBriefing;
  const schedule = held?.ranking?.all;
  if (held?.serviceDateKst === day && held.basis === 'OFFICIAL_DEPARTURE_SCHEDULE' && held.capped === false
      && count(schedule?.totalFlights) && schedule.totalFlights > 0 && validClock(schedule.retrievedAt, now)) {
   result.flights = {day, value:schedule.totalFlights, checkedAt:schedule.retrievedAt, basis:'OFFICIAL_DEPARTURE_SCHEDULE'};
  } else if (airport.flightScope?.capped === false && count(airport.departuresTrackedToday)
      && airport.departuresTrackedToday > 0 && validClock(airport.departuresTrackedTodayRetrievedAt, now)) {
   result.flights = {day, value:airport.departuresTrackedToday, checkedAt:airport.departuresTrackedTodayRetrievedAt, basis:'COLLECTED_FLIGHT_RECORDS'};
  }
  const waits = (airport.congestion ?? []).flatMap(row => {
   if ((row.terminal !== 'T1' && row.terminal !== 'T2') || typeof row.zone !== 'string'
       || !validClock(row.observedAt, now) || typeof row.waitTimeRaw !== 'string' || !/^(?:\d+|60\+)$/.test(row.waitTimeRaw)
       || !count(row.waitTimeMinutes) || Number.parseInt(row.waitTimeRaw, 10) !== row.waitTimeMinutes) return [];
   if (row.freshness !== 'LIVE' && row.freshness !== 'STALE') return [];
   const {state} = queueHeat(row, now);
   return [{day:kstDayOf(row.observedAt), checkedAt:row.observedAt, value:row.waitTimeMinutes,
    terminal:row.terminal, zone:row.zone, lowerBound:row.waitTimeRaw === '60+',
    fresh:state === 'current' || state === 'zero'} as NonNullable<AirportTravelSnapshot['wait']>];
  });
  const fresh = waits.filter(row=>row.fresh);
  result.wait = fresh.length
   ? fresh.sort((a,b)=>b.value-a.value || Number(b.lowerBound)-Number(a.lowerBound) || Date.parse(b.checkedAt)-Date.parse(a.checkedAt))[0]
   : waits.sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt) || b.value-a.value)[0];
 }
 if (validDutyFreeSnapshot(exchange)) {
  const rate = dutyFreePresentation(exchange, now)[0];
  if (rate?.vendor==='koreaexim' && rate.publicationDateKst && rate.serviceDateKst <= today) {
   result.rate = {day:rate.serviceDateKst, value:rate.krwPerUnit, checkedAt:rate.verifiedAt, publicationDateKst:rate.publicationDateKst};
  }
 }
 const monthlyReply = monthly as AirportPassengerStatsReply | null;
 const latest = monthlyReply?.status === 'READY' ? monthlyReply.current?.ROUTE_COUNTRY_PASSENGERS : undefined;
 if (latest && Array.isArray(latest.rows) && latest.rows.every(row=>row&&typeof row.label==='string') && /^\d{4}-(0[1-9]|1[0-2])$/.test(latest.month)
     && latest.month <= today.slice(0,7) && validClock(latest.retrievedAt, now)) {
  const prior = monthlyReply?.previous?.ROUTE_COUNTRY_PASSENGERS;
  const previousMonth = new Date(Date.parse(latest.month + '-01T00:00:00Z') - 1).toISOString().slice(0,7);
  const previous = prior?.month === previousMonth && Array.isArray(prior.rows) && validClock(prior.retrievedAt, now) ? prior : null;
  const selection = selectHomeMonthlyCountries(latest,today.slice(0,7),today);
  const rows = selection.rows.map(row=>{
   const matches = previous?.rows.filter(candidate=>candidate && !candidate.aggregate && candidate.label === row.label);
   const old = matches?.length === 1 ? matches[0].departures : null;
   return {...row,previousDepartures:count(old) ? old : null};
  });
  if (rows.length) result.routes = {month:latest.month, previousMonth:previous?.month ?? null, checkedAt:latest.retrievedAt,
   previousCheckedAt:previous?.retrievedAt ?? null, rows};
 }
 return result;
}

function newer<T extends {checkedAt:string}>(previous: T | undefined, next: T | undefined, period: (value:T)=>string) {
 if (!previous || !next) return next ?? previous;
 return period(next) > period(previous) || (period(next) === period(previous) && Date.parse(next.checkedAt) >= Date.parse(previous.checkedAt))
  ? next : previous;
}

/** Each source advances on its own. Retrieval failure cannot overwrite a valid value. */
export function mergeAirportTravelSnapshot(previous: AirportTravelSnapshot, next: AirportTravelSnapshot): AirportTravelSnapshot {
 return {
  passengers:newer(previous.passengers,next.passengers,value=>value.day),
  flights:newer(previous.flights,next.flights,value=>value.day),
  wait:newer(previous.wait,next.wait,value=>value.day),
  rate:newer(previous.rate,next.rate,value=>value.day),
  routes:newer(previous.routes,next.routes,value=>value.month),
 };
}
