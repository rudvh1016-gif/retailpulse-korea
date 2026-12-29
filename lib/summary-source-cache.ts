import {hourlyDepartureCounts, restoreHourlyDepartures} from './airport-mtd';
import type {AirportForecastAggregateRow} from './airport-today-summary';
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
type Entry = {version:string, at:number, rowCount:number, rows:ReadRow[]};
type Snapshot = Partial<Record<Name,Entry>>;
type Clock = {now:number,kstToday:string,serviceDate:string,kstHourStart:string};
const ttl = 15 * 60;

// Avoid parsing and rewriting thousands of identical field names and times
// even on requests that only need the selected day. A gap or a non-hourly
// terminal keeps its entire original day. Never compress a partial response.
function packMonth(rows: ReadRow[]) {
  const packed: ReadRow[] = [];
  for (let i = 0; i < rows.length;) {
    const date = rows[i].targetDate;
    let end = i+1;
    while (end < rows.length && rows[end].targetDate === date) end++;
    const day = rows.slice(i,end);
    const counts = typeof date === 'string'
      ? hourlyDepartureCounts(day as unknown as AirportForecastAggregateRow[], date) : null;
    if (counts) packed.push({targetDate:date, hourlyCounts:counts});
    else packed.push(...day);
    i = end;
  }
  return packed;
}

function unpackMonth(rows: ReadRow[]) {
  const result: ReadRow[] = [];
  for (const row of rows) {
    if (!('hourlyCounts' in row)) result.push(row);
    else {
      const day = restoreHourlyDepartures(String(row.targetDate),row.hourlyCounts);
      if (!day) return null;
      result.push(...day);
    }
    if (result.length > 3200) return null;
  }
  return result;
}

function version(name:Name, health:ReadRow[], clock:Clock, count:number) {
  const stamps = sources[name].map(id=>health.find(row=>row.sourceId===id));
  if(stamps.some(row=>!row || row.status!=='LIVE' || !Number.isFinite(Date.parse(String(row.retrievedAt))) ||
    Date.parse(String(row.retrievedAt))>clock.now)) return null;
  return JSON.stringify([count,name==='weatherRows'?clock.kstHourStart:null,stamps]);
}

type CacheScope = {cache:SummaryCache,origin:string};

export async function readSummarySnapshot(clock: Clock, {cache,origin}: CacheScope) {
  const key=new Request(new URL('/__airport-inputs-v2/'+clock.kstToday+'/'+clock.serviceDate,origin));
  let saved:Snapshot={};
  try {
    const hit=await cache.match(key);
    if(hit?.ok) saved=await hit.json() as Snapshot ?? {};
  } catch { /* cache miss */ }
  return {key,saved};
}

export async function readSummaryGroups<K extends string>(
  client:ReadClient, groups:Record<K,ReadStatement[]>, maxStatements:number,
  clock:Clock, scope:CacheScope, singleDayMonth=false, snapshot=readSummarySnapshot(clock,scope),
) {
  const {cache}=scope;
  const {key,saved}=await snapshot;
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
      const rows = name === 'monthToDateRows' ? unpackMonth(item.rows) : item.rows;
      // Per-hour checks cannot detect a whole day or another full row lost
      // from an otherwise parseable snapshot. Compare after expansion.
      if (!rows || rows.length !== item.rowCount) { missed[name as K]=groups[name as K]; continue; }
      result.rows[name as K]=rows;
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
    next[name]={version:stamp,at:clock.now,rowCount:rows.length,rows:name==='monthToDateRows'?packMonth(rows):rows};
    changed=true;
  }
  if(changed) {
    try { await cache.put(key,Response.json(next,{headers:{'cache-control':'public, max-age='+ttl}})); }
    catch { /* Eviction or oversized entries must not affect the response. */ }
  }
  return result;
}
