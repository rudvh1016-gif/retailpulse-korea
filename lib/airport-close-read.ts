import { profileOf, type DayProfile } from './airport-day-profile';
import { countryDayObservations } from './airport-country-day-history';
import { AIRPORT_SIDES_VERSION } from './airport-sides';
import { bands, type Brief, type Building, type CloseDay, type Flights, type Forecast } from './airport-close';
import { kstDayBounds } from './kst';

type Reader = Pick<D1Database, 'prepare'>;
const valid = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const sum = (list: number[]) => list.reduce((v, n) => v + n, 0);
function terminal(p: DayProfile, building: Building): Flights {
  const area = p[building];
  const counts = countryDayObservations(p, building);
  const countries =
    counts.length && counts.every((x) => valid(x.value))
      ? Object.fromEntries(counts.map((x) => [x.country, x.value!]))
      : null;
  const sides = area.sides;
  const known =
    p.sidesVersion === AIRPORT_SIDES_VERSION &&
    Array.isArray(sides) &&
    sides.length === 4 &&
    sides.every(valid) &&
    sum(sides) === area.total &&
    sides[3] === 0;
  return {
    total: area.total + (building === 'T1' ? p.CONCOURSE.total : 0),
    countries,
    east: known ? sides[0] + sides[2] : null,
    west: known ? sides[1] + sides[2] : null,
  };
}
function flights(day: string, payload?: string): CloseDay['flights'] {
  if (!payload) return null;
  try {
    const p = profileOf(JSON.parse(payload));
    if (!p || p.day !== day || p.complete !== true || p.unknownBuilding !== 0 || !valid(p.cancelled)) return null;
    for (const a of [p.T1, p.CONCOURSE, p.T2]) {
      if (
        !a ||
        !valid(a.total) ||
        !a.total ||
        !Array.isArray(a.hours) ||
        a.hours.length !== 24 ||
        !a.hours.every(valid) ||
        sum(a.hours) !== a.total
      )
        return null;
    }
    return { T1: terminal(p, 'T1'), T2: terminal(p, 'T2') };
  } catch {
    return null;
  }
}
export const closeSQL = 'SELECT day, payload FROM airport_daily_composition WHERE day IN (?,?,?) LIMIT 3';
export async function readBrief(db: Reader, keys: string[]): Promise<Brief> {
  const data = await db
    .prepare(closeSQL)
    .bind(...keys)
    .all<{ day: string; payload: string }>();
  if (!data.success || !data.results) throw new Error('BRIEF_UNAVAILABLE');
  const stored = data.results;
  const days = keys.map((day) => ({ day, flights: flights(day, stored.find((row) => row.day === day)?.payload) }));
  return { day: keys[0], waiting: false, days };
}
type Hour = {
  target_date: string;
  terminal: Building;
  target_start_at: string;
  target_end_at: string;
  expected_passengers: number;
};
function groupHours(rows: Hour[], day: string, terminal: Building) {
  const list = rows.filter((x) => x.terminal === terminal && x.target_date === day);
  if (list.length !== 24) return null;
  const { startAt, endAt } = kstDayBounds(day);
  const point = (n: number) =>
    n === 24 ? endAt : startAt.slice(0, 11) + String(n).padStart(2, '0') + startAt.slice(13);
  if (
    !list.every(
      (r, i) => valid(r.expected_passengers) && r.target_start_at === point(i) && r.target_end_at === point(i + 1),
    )
  )
    return null;
  return bands.slice(1).map((end, i) => sum(list.slice(bands[i], end).map((x) => x.expected_passengers)));
}
// Loaded on demand only. The 145th result indicates duplicate/unexpected intervals.
export const hoursSQL = `SELECT target_date,terminal,target_start_at,target_end_at,expected_passengers
 FROM airport_passenger_forecast WHERE direction='departure' AND is_aggregate=1
 AND target_date IN (?,?,?) ORDER BY target_date,terminal,target_start_at LIMIT 145`;
export async function readForecast(db: Reader, keys: string[]): Promise<Forecast> {
  const data = await db
    .prepare(hoursSQL)
    .bind(...keys)
    .all<Hour>();
  if (!data.success || !data.results || data.results.length > 144) throw new Error('FORECAST_UNAVAILABLE');
  const hours = data.results;
  return {
    day: keys[0],
    days: keys.map((day) => ({ T1: groupHours(hours, day, 'T1'), T2: groupHours(hours, day, 'T2') })),
  };
}

// Two public aggregates per Worker instance, irrespective of URL parameters.
// Only settled values are shared. Never carry request-scoped I/O across isolates.
export function createCloseReader() {
  type Entry = { result: Brief | Forecast; expires: number };
  const cache: { hours?: Entry; brief?: Entry } = {};
  return async (
    view: 'hours' | 'brief',
    keys: string[],
    midnight: number,
    getClient: () => Promise<Reader>,
    now = Date.now(),
  ) => {
    const prior = cache[view];
    if (prior && prior.result.day === keys[0] && prior.expires > now) return prior;
    const db = await getClient();
    const result = view === 'hours' ? await readForecast(db, keys) : await readBrief(db, keys);
    const incomplete =
      'waiting' in result
        ? result.days.some(
            (d) =>
              !d.flights?.T1?.countries ||
              !d.flights.T2?.countries ||
              d.flights.T1.east === null ||
              d.flights.T2.east === null,
          )
        : result.days.some((d) => !d.T1 || !d.T2);
    // Missing intervals should recover promptly instead of living in the 30 min cache.
    const ttl = incomplete ? 30_000 : view === 'hours' ? 1_800_000 : 300_000;
    const entry = { result, expires: Math.min(midnight, now + ttl) };
    cache[view] = entry;
    return entry;
  };
}
