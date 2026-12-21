import { profileOf, type DayProfile } from './airport-day-profile';
import { countryDayObservations } from './airport-country-day-history';
import { AIRPORT_SIDES_VERSION } from './airport-sides';
import { bands, type Brief, type Building, type CloseDay, type Flights, type Forecast } from './airport-close';
import { DESTINATIONS_VERSION } from './airport-destinations';
import { launchDay } from './t2-integration';
import { combine, cohortReview, tracking, closesMonth, monthLines, type Matrix, type Zones, type MonthReview } from './close-zones';
import { kstDayBounds, shiftKstDay } from './kst';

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
    ...(known?{zones:checkedZones(p,building)}:{}),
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
  const [month,baseline]=await Promise.all([
    readMonthZones(db,keys[0]).catch(()=>undefined),readPreIntegration(db,keys[0]).catch(()=>undefined),
  ]);
  return {
    day: keys[0],
    ...(month?{month}:{}),...(baseline?{baseline}:{}),
    days: keys.map((day) => ({ T1: groupHours(hours, day, 'T1'), T2: groupHours(hours, day, 'T2') })),
  };
}

// One covered range per closed month. Keep only the two terminals' six means.
export const monthHoursSQL=`SELECT target_date,terminal,target_start_at,target_end_at,expected_passengers
 FROM airport_passenger_forecast INDEXED BY airport_passenger_forecast_month_idx
 WHERE direction='departure' AND is_aggregate=1 AND target_date>=? AND target_date<=?
 ORDER BY target_date,terminal,target_start_at LIMIT 1489`;
export async function readMonthHours(db:Reader,end:string){
 const start=end.slice(0,8)+'01',days=Number(end.slice(-2));
 const data=await db.prepare(monthHoursSQL).bind(start,end).all<Hour>();
 if(!data.success||!data.results||data.results.length>1488)throw Error('MONTH_HOURS_UNAVAILABLE');
 const byDate=new Map<string,Hour[]>();
 for(const row of data.results){
  const list=byDate.get(row.target_date)??[];
  list.push(row);byDate.set(row.target_date,list);
 }
 function means(terminal:Building){
  const totals=bands.slice(1).map(()=>0);
  for(let i=0;i<days;i++){
   const date=shiftKstDay(start,i),values=groupHours(byDate.get(date)??[],date,terminal);
   if(!values)return null;
   values.forEach((v,j)=>totals[j]+=v);
  }
  return totals.map(n=>n/days);
 }
 return {T1:means('T1'),T2:means('T2')};
}
type Means=Awaited<ReturnType<typeof readMonthHours>>;
const savedMonths=new Map<string,{values:Means;expires:number}>();
export async function cachedMonthHours(end:string,url:string,getClient:()=>Promise<Reader>){
 const now=Date.now(),saved=savedMonths.get(end);
 if(saved&&saved.expires>now)return saved.values;
 const cache=typeof caches==='undefined'?undefined:(caches as CacheStorage & {default?:Cache}).default;
 const key=new Request(new URL('/__koretail/monthly-hours-v1/'+end,url));
 const cached=await cache?.match(key).catch(()=>undefined);
 const values=cached?await cached.json() as Means:await readMonthHours(await getClient(),end);
 const ttl=values.T1&&values.T2?21600:600;
 if(!cached&&cache)await cache.put(key,Response.json(values,{headers:{'cache-control':'public,max-age='+ttl}})).catch(()=>{});
 if(!cached){
  savedMonths.set(end,{values,expires:now+ttl*1000});
  if(savedMonths.size>8)savedMonths.delete(savedMonths.keys().next().value!);
 }
 return values;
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

function checkedZones(p:DayProfile,key:Building):Zones|undefined{
 const zone=p.zones?.[key],area=p[key];
 if(!zone||p.zoneVersion!==DESTINATIONS_VERSION||p.sidesVersion!==AIRPORT_SIDES_VERSION||
    !area?.total||area.sides?.length!==4||area.sides[3]!==0||sum(area.sides)!==area.total)return;
 function validMatrix(matrix:Matrix,all?:Matrix){
  if(!matrix||typeof matrix!=='object'||Array.isArray(matrix))return false;
  const totals=[0,0,0];
  for(const [code,values] of Object.entries(matrix)){
   if(!/^[A-Z]{2}$/.test(code)||!Array.isArray(values)||values.length!==3||
    !values.every((v,i)=>valid(v)&&(!all||v<=(all[code]?.[i]??0))))return false;
   values.forEach((v,i)=>totals[i]+=v);
  }
  return !!all||totals.every((v,i)=>v===area.sides[i]);
 }
 if(validMatrix(zone.routes))return {routes:zone.routes,...(zone.integrated&&validMatrix(zone.integrated,zone.routes)?{integrated:zone.integrated}:{})};
}
export const monthZoneSQL=`SELECT day,json_extract(payload,'$.profile') AS profile FROM airport_daily_composition
 WHERE day>=? AND day<=? ORDER BY day LIMIT 62`;
export const baseZoneSQL=`SELECT day,json_extract(payload,'$.profile') AS profile FROM airport_daily_composition
 WHERE day IN (?,?,?,?,?) LIMIT 5`;
type ZoneRow={day:string;profile:string};
function fromRow(row:ZoneRow,key:Building){
 try {
  const p=profileOf({profile:JSON.parse(row.profile)});
  if(p?.complete===true&&p.day===row.day&&p.unknownBuilding===0)return checkedZones(p,key);
 }catch{ /* Never substitute other days. */ }
}
export async function readMonthZones(db:Reader,day:string):Promise<MonthReview|undefined>{
 if(!closesMonth(day))return;
 const month=day.slice(0,7),previous=shiftKstDay(month+'-01',-1).slice(0,7);
 const first=previous+'-01',days=Number(day.slice(-2)),baseDays=Number(shiftKstDay(month+'-01',-1).slice(-2));
 const result=await db.prepare(monthZoneSQL).bind(first,day).all<ZoneRow>();
 const rows=result.results;
 if(!result.success||!rows||rows.length!==days+baseDays||rows.some((row,i)=>row.day!==shiftKstDay(first,i)))return;
 const review:MonthReview={month,previous,days,baseDays};
 for(const key of ['T1','T2'] as const){
  const zones=rows.map(row=>fromRow(row,key));
  if(zones.every((z):z is Zones=>!!z))review[key]=monthLines(zones.slice(baseDays),zones.slice(0,baseDays),month,key==='T2'&&(tracking(day)||tracking(month+'-01')));
 }
 return review;
}
export async function readPreIntegration(db:Reader,day:string){
 if(!tracking(day))return;
 const offset=(Date.parse(day)-Date.parse(launchDay))/86400000%7;
 const keys=[day,...[1,2,3,4].map(w=>shiftKstDay(launchDay,offset-7*w))];
 const current=await db.prepare(baseZoneSQL).bind(...keys).all<ZoneRow>();
 if(!current.success||current.results?.length!==5)return;
 const dates=new Map(current.results.map(r=>[r.day,fromRow(r,'T2')]));
 const periods=keys.map(k=>dates.get(k));
 if(!periods.every((v):v is Zones=>!!v))return;
 return '통합 전 4주 같은 요일 평균 대비 · 통합 항공편\n'+cohortReview(periods[0],combine(periods.slice(1)),1,4);
}
