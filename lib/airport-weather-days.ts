import { kstDayOf, kstNowIsoOf, shiftKstDay } from './kst';
import { verifiedStoredMetarAttempt, airportMetarProjection, type AirportMetarAttempt } from './airport-metar-observation';

type Store = Pick<D1Database,'prepare'|'batch'>;
export type Sky = 'clear'|'cloudy'|'rain'|'snow'|'mixed';
type Point = [number,Sky];
type Bulletin = {issuedAt:string; hours:Record<string,Point>};
export type DayForecast = Bulletin & {previous?:Bulletin};
type Row = {day:string; observation:string|null; forecast:string|null};
const conditions = new Set(['clear','cloudy','rain','snow','mixed']);

export function weatherDates(at:string) {
  const day=kstDayOf(at);
  return [shiftKstDay(day,-1),day,shiftKstDay(day,1)];
}
function slot(day:string) { return Date.parse(day+'T00:00:00Z')/86400000%3; }
function decode(data:string|null) {
  try { return data && data.length<=4096 ? JSON.parse(data) : null; } catch {return null;}
}
export async function weatherForDay(db:Pick<Store,'prepare'>,day:string){
  const row=await db.prepare('SELECT day,observation,forecast FROM airport_weather_days WHERE slot=? AND day=?')
    .bind(slot(day),day).first<Row>();
  const observation=verifiedStoredMetarAttempt(decode(row?.observation??null));
  const forecast=decode(row?.forecast??null) as DayForecast|null;
  return {observation,forecast};
}
export function hourlyForecast(forecast:DayForecast|null,now:string) {
  // Only a matching, unexpired hourly point may bridge a bulletin rollover.
  return pointForHour(forecast,now) ?? pointForHour(forecast?.previous,now);
}
function pointForHour(forecast:Bulletin|null|undefined,now:string) {
  if(!forecast || typeof forecast.issuedAt!=='string')return null;
  const age=Date.parse(now)-Date.parse(forecast.issuedAt);
  const hour=kstNowIsoOf(now).slice(11,13);
  const point=forecast.hours?.[hour];
  if(!(age>=0 && age<12*3600000) || !Array.isArray(point) || !Number.isFinite(point[0]) ||
     point[0]<-60 || point[0]>60 || !conditions.has(point[1]))return null;
  return {temperature:point[0],condition:point[1],issuedAt:forecast.issuedAt,
    targetAt:kstNowIsoOf(now).slice(0,13)+':00:00+09:00'};
}
export async function homeWeather(db:Pick<Store,'prepare'>,now:Date) {
  const at=now.toISOString();
  const {observation,forecast}=await weatherForDay(db,kstDayOf(at));
  const valid=observation?.observation && kstDayOf(observation.observation.observedAt)===kstDayOf(at) ? observation:null;
  if(!valid&&!forecast)return null;
  return {mode:'airport-metar' as const,generatedAt:at,storage:'READY' as const,
    ...airportMetarProjection(valid,valid,at),forecast:hourlyForecast(forecast,at),cacheControl:'no-store'};
}

// Only this new cache rotates. No other forecasts, official statistics or history are removed.
export async function saveDays(db:Store,lease:string,now:string,result:AirportMetarAttempt,days:Map<string,DayForecast>) {
  const dates=weatherDates(now), active="EXISTS (SELECT 1 FROM airport_metar_attempt WHERE station='RKSI' AND lease_id=?)";
  const statements=[db.prepare('DELETE FROM airport_weather_days WHERE day NOT IN (?,?,?) AND '+active).bind(...dates,lease)];
  const input=verifiedStoredMetarAttempt(result);
  if(input?.observation && days.size)throw Error('ONE_WEATHER_SOURCE_PER_LEASE');
  for(const day of dates){
    const observation=input?.observation && kstDayOf(input.observation.observedAt)===day ? JSON.stringify(input):null;
    const forecast=days.get(day);
    if(!observation&&!forecast)continue;
    statements.push(db.prepare(`INSERT INTO airport_weather_days(slot,day,observation,forecast,updated_at)
      SELECT ?,?,?,?,? WHERE ${active}
      ON CONFLICT(slot) DO UPDATE SET
      observation=COALESCE(excluded.observation,observation),forecast=CASE
        WHEN excluded.forecast IS NULL THEN forecast
        WHEN forecast IS NULL OR NOT json_valid(forecast) THEN excluded.forecast
        ELSE json_set(excluded.forecast,'$.previous',json_remove(forecast,'$.previous'))
      END,updated_at=excluded.updated_at
      WHERE day=excluded.day AND updated_at<=excluded.updated_at AND (
        (excluded.observation IS NOT NULL AND (observation IS NULL OR
          json_extract(excluded.observation,'$.observation.observedAt')>json_extract(observation,'$.observation.observedAt'))) OR
        (excluded.forecast IS NOT NULL AND (forecast IS NULL OR NOT json_valid(forecast) OR
          json_extract(excluded.forecast,'$.issuedAt')>json_extract(forecast,'$.issuedAt'))))`)
      .bind(slot(day),day,observation,forecast?JSON.stringify(forecast):null,now,lease));
  }
  const blocked=['AUTH_BLOCKED','RATE_LIMITED'].includes(result.status);
  statements.push(db.prepare(`UPDATE airport_metar_attempt SET status=?,attempted_at=?,lease_id=NULL,lease_until='',
    next_allowed_at=MAX(next_allowed_at,?) WHERE station='RKSI' AND lease_id=?`)
    .bind(result.status,now,new Date(Date.parse(now)+(blocked?24:1)*3600000).toISOString(),lease));
  const saved=await db.batch(statements);
  if(saved.some(r=>!r.success||typeof r.meta?.changes!=='number')||saved.at(-1)?.meta?.changes!==1)throw Error('WEATHER_RECEIPT_UNVERIFIED');
  return saved.slice(0,-1).reduce((n,r)=>n+(r.meta?.changes??0),0);
}
