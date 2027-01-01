import {periodKey,type Period} from './t2-period';
import { profileOf, type DayProfile } from './airport-day-profile';
import { countryDayObservations } from './airport-country-day-history';
import { AIRPORT_SIDES_VERSION } from './airport-sides';
import { bands, settledCloseDay, type Brief, type Building, type CloseDay, type Flights, type Forecast } from './airport-close';
import { DESTINATIONS_VERSION } from './airport-destinations';
import {integrationDates,monthWindow,type WindowData,type IntegrationReply} from './close-window';
import {nextFlightMonth,type AirportMonthlyRollups} from './airport-monthly-metrics';
import {AIRPORT_MONTH_VERSION} from './airport-monthly-metrics';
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
  const zones = checkedZones(p, building, true);
  const known =
    p.sidesVersion === AIRPORT_SIDES_VERSION &&
    Array.isArray(sides) &&
    sides.length === 4 &&
    sides.every(valid) &&
    sum(sides) === area.total &&
    (sides[3] === 0 || !!zones);
  return {
    total: area.total + (building === 'T1' ? p.CONCOURSE.total : 0),
    countries,
    ...(zones ? {zones} : {}),
    ...(known && sides[3] ? {unverifiedGates:sides[3]} : {}),
    east: known ? sides[0] + sides[2] : null,
    west: known ? sides[1] + sides[2] : null,
  };
}
// The collector and the API must agree on what can be shown after the close.
export function closeDayFromPayload(day: string, payload?: string): CloseDay {
  if (payload == null) return {day,flights:null,issue:'missing'};
  const invalid:CloseDay={day,flights:null,issue:'invalid'};
  try {
    const stored=JSON.parse(payload);
    const p = profileOf(stored);
    if (!p || p.day !== day) return invalid;
    const stamp=stored.all?.retrievedAt??stored.retrievedAt;
    const meta=typeof stamp==='string' && Number.isFinite(Date.parse(stamp))?{day,retrievedAt:stamp}:{day};
    if (p.complete===false) return {...meta,flights:null,issue:'incomplete'};
    if (p.complete !== true || !valid(p.unknownBuilding) || !valid(p.cancelled)) return {...invalid,...meta};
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
        return {...invalid,...meta};
    }
    const flights={ T1: terminal(p, 'T1'), T2: terminal(p, 'T2') };
    // Keep legacy totals unavailable when a terminal is unknown. Only an
    // explicitly labelled assigned-only view may use this separate series.
    return p.unknownBuilding ? {...meta,flights:null,assigned:{flights,excluded:p.unknownBuilding}} : {...meta,flights};
  } catch {
    return invalid;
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
  const days = keys.map(day=>closeDayFromPayload(day, stored.find(row=>row.day===day)?.payload));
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
// The existing covering index has target_date before terminal. Equality
// probes keep unrelated terminal rows out of the integration comparison.
export function integrationHoursSQL(days:number){
 if(!Number.isInteger(days)||days<1||days>31)throw Error('INVALID_DAYS');
 return `SELECT target_date,terminal,target_start_at,target_end_at,expected_passengers
 FROM airport_passenger_forecast INDEXED BY airport_passenger_forecast_month_idx
 WHERE direction='departure' AND is_aggregate=1 AND target_date IN (`+Array(days).fill('?').join(',')+`) AND terminal='T2'
 ORDER BY target_date,terminal,target_start_at LIMIT 745`;
}
export async function readMonthHours(db:Reader,end:string,start=end.slice(0,8)+'01',t2Only=false){
 const days=Number(end.slice(-2))-Number(start.slice(-2))+1;
 const stmt=t2Only?db.prepare(integrationHoursSQL(days)).bind(...Array.from({length:days},(_,i)=>shiftKstDay(start,i))):db.prepare(monthHoursSQL).bind(start,end);
 const data=await stmt.all<Hour>();
 if(!data.success||!data.results||data.results.length>days*(t2Only?24:48))throw Error('MONTH_HOURS_UNAVAILABLE');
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
 return {T1:t2Only?null:means('T1'),T2:means('T2')};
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
export function createCloseReader(current=false) {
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
    // The browser supplies today's already loaded, deduplicated home flight list.
    if(current && 'waiting' in result) result.days[0]={day:keys[0],flights:null};
    const incomplete =
      'waiting' in result
        ? !result.days.slice(current?1:0).every(settledCloseDay)
        : result.days.some((d) => !d.T1 || !d.T2);
    // Missing intervals should recover promptly instead of living in the 30 min cache.
    const ttl = incomplete ? 30_000 : view === 'hours' ? 1_800_000 : 300_000;
    const entry = { result, expires: Math.min(midnight, now + ttl) };
    cache[view] = entry;
    return entry;
  };
}

function checkedZones(p:DayProfile,key:Building,allowPartial=false):Zones|undefined{
 const zone=p.zones?.[key],area=p[key];
 if(!zone||p.zoneVersion!==DESTINATIONS_VERSION||p.sidesVersion!==AIRPORT_SIDES_VERSION||
    !area?.total||!Array.isArray(area.sides)||area.sides.length!==4||!area.sides.every(valid)||
    area.sides[3]>=area.total||(!allowPartial&&area.sides[3]!==0)||sum(area.sides)!==area.total)return;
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
function verifiedProfile(row:ZoneRow){
 try {
  const p=profileOf({profile:JSON.parse(row.profile)});
  if(p?.complete===true&&p.day===row.day&&p.unknownBuilding===0)return p;
 }catch{ /* Never substitute other days. */ }
}
function fromRow(row:ZoneRow,key:Building){
 const profile=verifiedProfile(row);
 return profile&&checkedZones(profile,key);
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

// Each comparison segment is at most one calendar month. Only compact profiles
// and a bounded pair of existing month snapshots are read, never raw flights.
export const integrationSQL=`SELECT day,json_extract(payload,'$.profile') AS profile,calculated_at AS stamp
 FROM airport_daily_composition WHERE day>=? AND day<=? ORDER BY day LIMIT 32`;
type Segment={unverifiedGates?:number;window:WindowData|null;hours:number[]|null;integrated?:Matrix;stamp?:string;days:number};
async function snapshot(db:Reader,end:string){
 const data=await db.prepare(`SELECT json_extract(payload,'$.monthlyRollups') AS value FROM airport_daily_composition
 WHERE day IN (?,?) LIMIT 2`).bind(shiftKstDay(end,1),end).all<{value:string}>();
 for(const row of data.results??[]){
  try{
   const r=JSON.parse(row.value) as AirportMonthlyRollups;
   if(r?.version!==AIRPORT_MONTH_VERSION||r.sidesVersion!==AIRPORT_SIDES_VERSION||r.destinationsVersion!==DESTINATIONS_VERSION)continue;
   const w=monthWindow(r.months.find(m=>m.through===end),end,'T2');
   if(w)return w;
  }catch{ /* Older snapshots may not contain a cross-tabulation. */ }
 }
 return null;
}
function subtract(a:WindowData,b:WindowData):WindowData|null{
 const routes:Matrix={};
 for(const code of new Set([...Object.keys(a.routes),...Object.keys(b.routes)])){
  const values=[0,1,2].map(i=>(a.routes[code]?.[i]??0)-(b.routes[code]?.[i]??0));
  if(!values.every(valid))return null;
  routes[code]=[values[0],values[1],values[2]];
 }
 const total=a.total-b.total,area=a.area.map((n,i)=>n-b.area[i]);
 return total>0&&sum(Object.values(routes).map(sum))<=total&&area.every(valid)?{total,area,days:a.days-b.days,routes}:null;
}
async function segment(db:Reader,start:string,end:string,url?:string):Promise<Segment>{
 const cache=url&&typeof caches!=='undefined'?(caches as CacheStorage & {default?:Cache}).default:undefined;
 const key=new Request(new URL('/__koretail/t2-comparison-v2/'+start+'/'+end,url??'https://localhost'));
 const cached=await cache?.match(key).catch(()=>undefined);
 if(cached)return cached.json() as Promise<Segment>;
 const days=Number(end.slice(-2))-Number(start.slice(-2))+1;
 const [result,hours]=await Promise.all([
  db.prepare(integrationSQL).bind(start,end).all<ZoneRow & {stamp:string}>(),
  readMonthHours(db,end,start,true).catch(()=>null),
 ]);
 const rows=result.results??[];
 const profiles=rows.map((row,i)=>row.day===shiftKstDay(start,i)?verifiedProfile(row):undefined);
 const zones=profiles.map(p=>p&&checkedZones(p,'T2',true));
 const s:Segment={days,window:null,hours:null,stamp:rows.map(r=>r.stamp).filter(Boolean).sort().at(-1)};
 if(result.success&&rows.length===days&&zones.every((z):z is Zones=>!!z)){
  const {routes,integrated}=combine(zones);
  const counts=Object.values(routes);
  // Gate exclusions affect the matrix, never the airport departure denominator.
  s.unverifiedGates=sum(profiles.map(p=>p!.T2.sides[3]));
  s.window={days,routes,total:sum(counts.map(sum))+s.unverifiedGates,area:[0,1].map(i=>sum(counts.map(v=>v[i]+v[2])))};
  s.integrated=integrated;
 }else{
  // The monthly rollup retains confirmed gates even on days with unassigned flights.
  const whole=await snapshot(db,end);
  if(start.endsWith('-01'))s.window=whole;
  else if(whole){
   const before=await snapshot(db,shiftKstDay(start,-1));
   if(before)s.window=subtract(whole,before);
  }
 }
 s.hours=hours?.T2??null;
 if(cache)await cache.put(key,Response.json(s,{headers:{'cache-control':'public,max-age='+(s.window&&s.hours?21600:600)}})).catch(()=>{});
 return s;
}
export async function readIntegration(db:Reader,today:string,url?:string,period?:Period):Promise<IntegrationReply|null>{
 const dates=integrationDates(today);
 if(!dates)return null;
 if(period)return selectedIntegration(db,dates.end,period,url);
 const {start,before,launch,end}=dates;
 const ranges:[string,string][]=[];
 for(let from=launch;from<=end;){
  const next=nextFlightMonth(from.slice(0,7))+'-01';
  ranges.push([from,next>end?end:shiftKstDay(next,-1)]);
  from=next;
 }
 // Keep at most two month segments in flight on cold starts.
 const [base,first]=await Promise.all([segment(db,start,before,url),segment(db,...ranges[0],url)]);
 const parts=[first];
 for(let i=1;i<ranges.length;i+=2){
  parts.push(...await Promise.all(ranges.slice(i,i+2).map(range=>segment(db,...range,url))));
 }
 // Some older days have unassigned gates and no preserved 16th snapshot.
 // A complete December rollup minus a verified remainder is still exact.
 if(!base.window&&parts[0].window){
  const dec=await snapshot(db,end<='2026-12-31'?end:'2026-12-31');
  if(dec)base.window=subtract(dec,parts[0].window);
 }
 const days=sum(parts.map(s=>s.days));
 const windows=parts.map(s=>s.window);
 const current=windows.every((w):w is WindowData=>!!w)?{
  days,total:sum(windows.map(w=>w.total)),area:[0,1].map(i=>sum(windows.map(w=>w.area[i]))),
  routes:combine(windows).routes,
 }:null;
 const hours=parts.every(s=>s.hours)?bands.slice(1).map((_,i)=>sum(parts.map(s=>s.hours![i]*s.days))/days):null;
 const cohort=base.integrated&&parts.every(s=>s.integrated)
  ?cohortReview(combine(parts.map(s=>({routes:{},integrated:s.integrated}))),{routes:{},integrated:base.integrated},days,base.days):null;
 return {day:end,windows:[current,base.window],forecast:{day:end,days:[{T1:null,T2:hours},{T1:null,T2:base.hours}]},
  cohort,unverifiedGates:sum([base,...parts].map(s=>s.unverifiedGates??0)),asOf:parts.at(-1)?.stamp};
}
type DayPart={date:string;zones?:Zones;excluded:number;hours:number[]|null;stamp?:string};
// Cache by calendar month, never by visitor-selected ranges.
async function periodMonth(db:Reader,month:string,yesterday:string,url?:string){
 const start=month+'-01',last=shiftKstDay(nextFlightMonth(month)+'-01',-1);
 const end=last<yesterday?last:yesterday;
 const cache=url&&typeof caches!=='undefined'?(caches as CacheStorage & {default?:Cache}).default:undefined;
 const key=new Request(new URL('/__koretail/t2-days-v2/'+end,url??'https://localhost'));
 const hit=await cache?.match(key).catch(()=>undefined);
 if(hit)return hit.json() as Promise<DayPart[]>;
 const dates=Array.from({length:Number(end.slice(-2))},(_,i)=>shiftKstDay(start,i));
 const [profiles,forecast]=await Promise.all([
  db.prepare(integrationSQL).bind(start,end).all<ZoneRow & {stamp:string}>(),
  db.prepare(integrationHoursSQL(dates.length)).bind(...dates).all<Hour>().catch(()=>null)
 ]);
 if(!profiles.success)throw Error('T2_PERIOD_UNAVAILABLE');
 const rows=new Map(profiles.results?.map(r=>[r.day,r]));
 const hours=new Map<string,Hour[]>();
 if(forecast?.success)for(const h of forecast.results??[]){
  if(!hours.has(h.target_date))hours.set(h.target_date,[]);
  hours.get(h.target_date)!.push(h);
 }
 const parts:DayPart[]=dates.map(date=>{
  const row=rows.get(date),p=row&&verifiedProfile(row);
  return {date,zones:(p&&checkedZones(p,'T2',true))||undefined,excluded:p?.T2.sides[3]??0,
   hours:groupHours(hours.get(date)??[],date,'T2'),stamp:row?.stamp};
 });
 // Exactly one missing matrix is recoverable from a complete month and
 // every other verified day. Never split a residual across multiple dates.
 const gaps=parts.filter(d=>!d.zones);
 if(gaps.length===1){
  const whole=await snapshot(db,end);
  if(whole)recoverSingleDay(parts,whole);
 }
 const ttl=parts.every(d=>d.zones&&d.hours)?21600:300;
 if(cache)await cache.put(key,Response.json(parts,{headers:{'cache-control':'public,max-age='+ttl}})).catch(()=>{});
 return parts;
}
function aggregate(days:DayPart[]):Segment{
 const n=days.length,zones=days.map(d=>d.zones);
 const result:Segment={days:n,window:null,stamp:days.at(-1)?.stamp,unverifiedGates:sum(days.map(d=>d.excluded)),
  hours:n&&days.every(d=>d.hours)?bands.slice(1).map((_,i)=>sum(days.map(d=>d.hours![i]))/n):null};
 if(n&&zones.every((z):z is Zones=>!!z)){
  const {routes,integrated}=combine(zones),counts=Object.values(routes);
  result.window={days:n,routes,total:sum(counts.map(sum))+result.unverifiedGates!,area:[0,1].map(i=>sum(counts.map(v=>v[i]+v[2])))};
  result.integrated=integrated;
 }
 return result;
}
function recoverSingleDay(parts:DayPart[],whole:WindowData){
 const gap=parts.find(d=>!d.zones);
 if(!gap||whole.days!==parts.length)return;
 const other=aggregate(parts.filter(d=>d!==gap)).window;
 const day=other?subtract(whole,other):parts.length===1?whole:null;
 if(!day||day.days!==1||!valid(day.total))return;
 const rows=Object.entries(day.routes).filter(([,v])=>sum(v)>0);
 const assigned=sum(rows.map(([,v])=>sum(v)));
 if(!assigned||assigned>day.total||rows.some(([k,v])=>!/^[A-Z]{2}$/.test(k)||v.length!==3||!v.every(valid)))return;
 if(![0,1].every(i=>day.area[i]===sum(rows.map(([,v])=>v[i]+v[2]))))return;
 gap.zones={routes:Object.fromEntries(rows)};
 gap.excluded=day.total-assigned;
}
async function selectedIntegration(db:Reader,yesterday:string,p:Period,url?:string):Promise<IntegrationReply>{
 const months=new Set<string>();
 for(const [a,b] of [[p.start,p.before],[p.launch,p.end]]){
  for(let m=a.slice(0,7);m<=b.slice(0,7);m=nextFlightMonth(m))months.add(m);
 }
 const all:DayPart[]=[];
 for(const month of months)all.push(...await periodMonth(db,month,yesterday,url));
 const range=(a:string,b:string)=>aggregate(all.filter(d=>d.date>=a&&d.date<=b));
 const prior=range(p.start,p.before),now=range(p.launch,p.end);
 return {day:yesterday,period:periodKey(p),windows:[now.window,prior.window],
  forecast:{day:yesterday,days:[now,prior].map(s=>({T1:null,T2:s.hours}))},
  cohort:now.integrated&&prior.integrated?cohortReview({routes:{},integrated:now.integrated},{routes:{},integrated:prior.integrated},now.days,prior.days):null,
  unverifiedGates:(now.unverifiedGates??0)+(prior.unverifiedGates??0),asOf:now.stamp};
}
