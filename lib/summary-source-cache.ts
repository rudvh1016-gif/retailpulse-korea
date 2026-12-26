import {readGroups, type ReadClient, type ReadRow, type ReadStatement} from './d1-read-batch';
import type {SummaryCache} from './summary-history-cache';

// Cache only bounded inputs, never an assembled summary, congestion, health or clock.
// A fresh health read in the normal D1 batch fences every reuse.
const sources = {
  passengerForecastRows: ['INCHEON_PASSENGER_FORECAST'],
  monthToDateRows: ['INCHEON_PASSENGER_FORECAST'],
  historicalFlightCounts: ['INCHEON_FLIGHT_DETAIL'],
  flightRows: ['INCHEON_FLIGHT_DETAIL','INCHEON_DUTY_FREE_ACTUAL'],
  scheduledRows: ['INCHEON_SCHEDULED_DUTY_FREE'],
  weatherRows: ['KMA_VILAGE_FCST'],
  subwayRows: ['SEOUL_SUBWAY_RIDERSHIP'],
};
type Name = keyof typeof sources;
const names = Object.keys(sources) as Name[];
type Entry = {version:string, at:number, rows:ReadRow[]};
type Snapshot = Partial<Record<Name,Entry>>;
type Clock = {now:number,kstToday:string,serviceDate:string,kstHourStart:string};
const ttl = 15 * 60;

function version(name:Name, health:ReadRow[], clock:Clock, count:number) {
  const stamps = sources[name].map(id=>health.find(row=>row.sourceId===id));
  if(stamps.some(row=>!row || row.status!=='LIVE' || !Number.isFinite(Date.parse(String(row.retrievedAt))) ||
    Date.parse(String(row.retrievedAt))>clock.now)) return null;
  return JSON.stringify([count,name==='weatherRows'?clock.kstHourStart:null,stamps]);
}

export async function readSummaryGroups<K extends string>(
  client:ReadClient, groups:Record<K,ReadStatement[]>, maxStatements:number,
  clock:Clock, scope:{cache:SummaryCache,origin:string}, singleDayMonth=false,
) {
  const {cache,origin}=scope;
  const key=new Request(new URL('/__airport-inputs-v1/'+clock.kstToday+'/'+clock.serviceDate,origin));
  let saved:Snapshot={};
  try {
    const hit=await cache.match(key);
    if(hit?.ok) saved=await hit.json() as Snapshot ?? {};
  } catch { /* cache miss */ }
  // A warm history cache changes the month query from two ranges to one day.
  // Preserve the full snapshot separately, without writing a new timestamp.
  const first={...groups};
  const active=singleDayMonth?names.filter(name=>name!=='monthToDateRows'):names;
  const held:Name[]=[];
  for(const name of active) {
    const item=saved[name];
    if(groups[name as K]?.length && item && Number.isFinite(item.at) && item.at<=clock.now && clock.now-item.at<ttl*1000 &&
       Array.isArray(item.rows) && item.rows.length && item.rows.every(row=>row && typeof row==='object')) {
      first[name as K]=[];
      held.push(name);
    }
  }
  const result=await readGroups(client,first,{maxStatements});
  const health=result.rows['sources' as K]??[];
  const missed:Partial<Record<K,ReadStatement[]>>={};
  const next:Snapshot={};
  for(const name of held) {
    const item=saved[name]!;
    if(typeof item.version==='string' && item.version===version(name,health,clock,groups[name as K].length)) {
      result.rows[name as K]=item.rows;
      next[name]=item;
    } else missed[name as K]=groups[name as K];
  }
  if(Object.keys(missed).length) {
    const remaining=maxStatements-result.statementsAttempted;
    if(result.failedGroups.length || result.skippedGroups.length || remaining<=0) {
      result.skippedGroups.push(...Object.keys(missed) as K[]);
    } else {
      const fresh=await readGroups(client,missed as Record<K,ReadStatement[]>,{maxStatements:remaining});
      Object.assign(result.rows,fresh.rows);
      result.roundTrips+=fresh.roundTrips;
      result.statementsAttempted+=fresh.statementsAttempted;
      result.failedGroups.push(...fresh.failedGroups);
      result.skippedGroups.push(...fresh.skippedGroups);
      if(fresh.mode==='isolated')result.mode='isolated';
    }
  }
  if(result.failedGroups.length || result.skippedGroups.length || result.mode!=='batch')return result;
  let changed=false;
  for(const name of names) {
    if(next[name])continue;
    const rows=result.rows[name as K];
    if(!groups[name as K]?.length || !active.includes(name)) {
      const item=saved[name];
      if(item && item.at<=clock.now && clock.now-item.at<ttl*1000)next[name]=item;
      continue;
    }
    if(!rows?.length)continue;
    const stamp=version(name,health,clock,groups[name as K].length);
    if(!stamp)continue;
    next[name]={version:stamp,at:clock.now,rows};
    changed=true;
  }
  if(changed) {
    try { await cache.put(key,Response.json(next,{headers:{'cache-control':'public, max-age='+ttl}})); }
    catch { /* Eviction or oversized entries must not affect the response. */ }
  }
  return result;
}
