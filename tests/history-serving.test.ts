import assert from 'node:assert/strict';
import test from 'node:test';
import { readFlightsForDate } from '../app/api/live/flights/route';
import { summarizeLiveSummary, type SummaryClient } from '../app/api/live/summary/route';
import { encodeHistory } from '../lib/d1-history';
import { settledReceipt, type AirportRole, type Reader, type Row } from '../lib/history-reader';
import { flightFallback, recoverSummaryDay } from '../lib/history-serving';
import { isValidSummaryRefreshPayload } from '../lib/summary-refresh-policy';
import { kstDayBounds, kstHourStartIsoOf, kstNowIsoOf, shiftKstDay } from '../lib/kst';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';

const day='2026-08-30', today='2026-12-26', generatedAt=today+'T03:00:00Z', now=Date.parse(generatedAt);
const saved='2026-12-24T01:00:00Z', stamp=day+'T01:00:00Z';
const error=new Error('unavailable');
const flight={ id:'a', flight_number:'KE1', physical_flight_id:'A', airport_code:'NRT', airline_code:'KE',
  direction:'departure', terminal:'T2', checkin_counter:'A', gate:'201', aircraft_subtype:'B777', aircraft_reg_no:null,
  scheduled_at:day+'T08:00:00+09:00', retrieved_at:stamp, status:'DEP', source_hash:'private' };
const archived=(role:AirportRole,rows:Row[],overrides:Record<string,unknown>={})=>{
  const {payload,sha}=encodeHistory(rows);
  const row={day,role,n:rows.length,payload,sha,saved_at:saved,...overrides};
  return {prepare:(sql:string)=>({bind:(...args:string[])=>({all:async()=>{
    assert.match(sql,/WHERE a.day=\? AND a.role=\? AND NOT EXISTS/);
    assert.equal(args[0],day);
    return {success:true,results:[row],meta:{rows_read:1,rows_written:0}};
  }})})} as unknown as Reader;
};

test('an unavailable cold flight query gets exactly the public day projection and original collection clock',async()=>{
  const db=new SqliteD1();
  try {
    const rows=[flight,{...flight,id:'b',physical_flight_id:'B',flight_number:'AA2',direction:'arrival'}];
    for(const r of rows){
      const raw={...r,source_id:'A1',record_origin:'API',event_at:stamp,freshness:'LIVE',schema_version:'v1',quality_status:'OK'};
      db.raw.prepare('INSERT INTO airport_flights ('+Object.keys(raw).join(',')+') VALUES ('+Object.keys(raw).map(()=>'?').join(',')+')').run(...Object.values(raw));
    }
    const live=await readFlightsForDate(db as unknown as D1Database,day,today);
    const {archiveFallback,...result}=await flightFallback(error,day,now,async()=>archived('flights',rows));
    assert.deepEqual(archiveFallback,{freshness:'STALE',archivedAt:saved});
    assert.deepEqual(result,JSON.parse(JSON.stringify(live)));
    assert.equal(result.retrievedAt,stamp);
    assert.doesNotMatch(JSON.stringify(result),/private|source_hash|recovery|payload/);
  }finally{db.raw.close();}
});

test('wrong date, role, digest, collection time and early T-5 receipts cannot masquerade as settled history',async()=>{
  for(const patch of [{day:today},{role:'weather'},{sha:'bad'},{saved_at:'2026-09-04T00:00:00Z'},{saved_at:'2027-01-01T00:00:00Z'}]){
    await assert.rejects(flightFallback(error,day,now,async()=>archived('flights',[flight],patch)),error);
  }
  for(const patch of [{scheduled_at:today+'T08:00:00+09:00'},{direction:'unknown'},{retrieved_at:'invalid'}]){
    assert.equal(await settledReceipt(archived('flights',[{...flight,...patch}]),'flights',day,now),null);
  }
});

test('no secondary load for quota exhaustion, hot dates, withdrawals, or exhausted statement budgets',async()=>{
  let calls=0;
  const load=async()=>{calls++;return undefined;};
  await assert.rejects(flightFallback(error,shiftKstDay(today,-55),now,load));
  await assert.rejects(flightFallback(new Error('D1_ERROR: exceeded D1 daily row read limit'),day,now,load));
  const base={mode:'isolated' as const, statementsAttempted:20,roundTrips:2,
    rows:{flightRows:[],passengerForecastRows:[]},failedGroups:['flightRows'],skippedGroups:[]};
  for(const changed of [{mode:'batch' as const},{failedGroups:[]},{statementsAttempted:50},{skippedGroups:['hallRows']}]){
    assert.equal(await recoverSummaryDay({...base,...changed},day,now,load),undefined);
  }
  assert.equal(calls,0);
});

test('summary recovers only the failed older day, counts official aggregates once and preserves the failure',async()=>{
  const db=new SqliteD1();
  const passengers:Row[]=[];
  for(const terminal of ['T1','T2']) for(let h=0;h<24;h++){
    const at=(i:number)=>i===24 ? shiftKstDay(day,1)+'T00:00:00+09:00' : day+'T'+String(i).padStart(2,'0')+':00:00+09:00';
    const row={id:terminal+h,terminal,direction:'departure',zone:'ALL',is_aggregate:1,target_date:day,
      time_band_raw:String(h),target_start_at:at(h),target_end_at:at(h+1),expected_passengers:terminal==='T1'?100:50,retrieved_at:stamp};
    passengers.push(row,{...row,id:'component'+row.id,zone:'1',is_aggregate:0});
  }
  const clock={generatedAt,now,kstNowIso:kstNowIsoOf(generatedAt),kstToday:today,kstHourStart:kstHourStartIsoOf(generatedAt),
    serviceDate:day,dayRelation:'PAST' as const,dayStartAt:kstDayBounds(day).startAt};
  try{
    const reader=db as unknown as SummaryClient;
    let calls=0;
    const scope={includeSeoul:false,historyLookup:async(role:AirportRole)=>{
      calls++;return archived(role,role==='flights'?[flight]:passengers);
    }};
    const empty=await (await summarizeLiveSummary(reader,clock,scope)).json();
    assert.equal(calls,0);
    assert.equal(empty.archiveFallback,undefined);
    const prepare=db.prepare.bind(db);
    db.prepare=(sql:string)=>prepare(sql.includes('FROM airport_passenger_forecast f')?sql.replace('FROM airport_passenger_forecast f','FROM unavailable f'):sql);
    const response=await summarizeLiveSummary(reader,clock,scope);
    const body=await response.json();
    assert.equal(calls,1);
    assert.equal(body.readStatus.status,'DEGRADED');
    assert.deepEqual(body.readStatus.failedGroups,['passengerForecastRows']);
    assert.ok(body.readStatus.statementsAttempted<=50);
    assert.match(response.headers.get('cache-control')!,/no-store/);
    assert.equal(body.archiveFallback.archivedAt.passengerForecast,saved);
    assert.equal(body.airport.todayExpectedPassengersTotal,3600);
    assert.deepEqual(body.airport.todayExpectedPassengersByTerminal,{T1:2400,T2:1200});
    assert.ok(isValidSummaryRefreshPayload(body,day));
    assert.equal(isValidSummaryRefreshPayload(body,day,empty),false);
    assert.equal(isValidSummaryRefreshPayload(body,null),false);
  }finally{db.raw.close();}
});
