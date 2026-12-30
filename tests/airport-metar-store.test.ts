import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {claimAirportMetarAttempt,saveAirportMetarAttempt,readAirportMetarSnapshot,collectPreparedAirportMetar} from '../lib/airport-metar-store';
import {verifiedStoredMetarAttempt,type AirportMetarAttempt} from '../lib/airport-metar-observation';
import {airportWeatherResponse} from '../app/api/airport/weather/route';
const proof=JSON.parse(readFileSync(new URL('../docs/reviews/metar-connection-20261009/connection-proof.json',import.meta.url),'utf8'));
const start=Date.parse('2026-10-09T02:47:54Z');
function attempt(at=start,observed='2026-10-09T02:30:00Z',wind=6):AirportMetarAttempt{
 const observation={...proof.actualObservation,sourceId:'KMA_RKSI_METAR',reportType:'METAR',observedAt:observed,
  measurementScope:'GROUND_OBSERVATION',turbulenceRisk:'NOT_INFERRED',measurements:{...proof.actualObservation.measurements,meanWindSpeed:{value:wind,unit:'[kn_i]'}}};
 return verifiedStoredMetarAttempt({status:'OK',retrievedAt:new Date(at).toISOString(),observation})!;
}
function wrapper(sql:DatabaseSync){
 const prepare=(text:string)=>{let params:unknown[]=[];const statement={bind(...values:unknown[]){params=values;return statement;},async first(){return sql.prepare(text).get(...params as never[])??null;},async run(){const result=sql.prepare(text).run(...params as never[]);return {success:true,meta:{changes:Number(result.changes)}};}};return statement;};
 return {prepare,async batch(statements:{run:()=>Promise<unknown>}[]){sql.exec('BEGIN');try{const values=[];for(const statement of statements)values.push(await statement.run());sql.exec('COMMIT');return values;}catch(error){sql.exec('ROLLBACK');throw error;}}} as unknown as Pick<D1Database,'prepare'|'batch'>;
}
function setup(t:test.TestContext){const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../drizzle/0025_airport_metar.sql',import.meta.url),'utf8'));t.after(()=>sql.close());return {sql,db:wrapper(sql)};}
async function save(db:Pick<D1Database,'prepare'|'batch'>,input=attempt(),lease='one'){assert.equal(await claimAirportMetarAttempt(db,new Date(input.retrievedAt!),lease),true);return saveAirportMetarAttempt(db,input,lease);}

test('actual safe captured fields pass local canonical save, stored API and cache read',async t=>{
 const {db}=setup(t);assert.equal((await save(db)).changedRows,1);
 const response=await airportWeatherResponse(db,new Date(start+6000));const body=await response.json();
 assert.equal(body.station,'RKSI');assert.equal(body.status,'CURRENT');assert.equal(body.storage,'READY');
 assert.deepEqual(body.observation.measurements.meanWindSpeed,proof.actualObservation.measurements.meanWindSpeed);
 assert.equal(body.observation.observedAt,'2026-10-09T02:30:00.000Z');
 assert.equal(response.headers.get('cache-control'),'public, max-age=60');
 assert.equal(body.fogState,'UNKNOWN');assert.equal(body.turbulenceRisk,'NOT_INFERRED');
});
test('unchanged canonical observation writes zero rows and keeps original observation/retrieval time',async t=>{
 const {db}=setup(t);await save(db);const second=await save(db,attempt(start+3_600_001),'two');
 assert.equal(second.changedRows,0);const body=await readAirportMetarSnapshot(db,new Date(start+3_600_100));
 assert.equal(body.retrievedAt,new Date(start).toISOString());assert.equal(body.attemptedAt,new Date(start+3_600_001).toISOString());
 assert.equal(body.status,'CURRENT');
});
test('hour budget survives expired lease and duplicate calls without invoking the loader',async t=>{
 const {db}=setup(t);await claimAirportMetarAttempt(db,new Date(start),'crashed');
 assert.equal(await claimAirportMetarAttempt(db,new Date(start+120_001),'lease-expired'),false);
 let calls=0;const result=await collectPreparedAirportMetar(db,async()=>{calls++;return attempt();},()=>new Date(start+300_000));
 assert.equal(calls,0);assert.equal(result.providerRequests,0);assert.equal(result.status,'SKIPPED_NOT_DUE');
});
test('two real database connections cannot both claim the same hour',async t=>{
 const file=join(mkdtempSync(join(tmpdir(),'koretail-metar-')),'local.sqlite');const a=new DatabaseSync(file),b=new DatabaseSync(file);
 a.exec(readFileSync(new URL('../drizzle/0025_airport_metar.sql',import.meta.url),'utf8'));t.after(()=>{a.close();b.close();});
 const results=await Promise.all([claimAirportMetarAttempt(wrapper(a),new Date(start),'A'),claimAirportMetarAttempt(wrapper(b),new Date(start),'B')]);
 assert.equal(results.filter(Boolean).length,1);
});
test('a stale lease cannot overwrite a newer observation or completion metadata',async t=>{
 const {db}=setup(t);await claimAirportMetarAttempt(db,new Date(start),'old');
 await claimAirportMetarAttempt(db,new Date(start+3_600_001),'new');await saveAirportMetarAttempt(db,attempt(start+3_600_010,'2026-10-09T03:30:00Z',7),'new');
 const old=await saveAirportMetarAttempt(db,attempt(),'old');assert.equal(old.leaseOwned,false);assert.equal(old.changedRows,0);
 const body=await readAirportMetarSnapshot(db,new Date(start+3_600_100));assert.equal(body.observation?.measurements.meanWindSpeed?.value,7);
 assert.equal(body.attemptedAt,new Date(start+3_600_010).toISOString());
});
test('failed refresh preserves last-good data and clocks, marks stale and caches nothing',async t=>{
 const {db}=setup(t);await save(db);const at=start+3_600_001;
 const failure:AirportMetarAttempt={status:'TIMEOUT',retrievedAt:new Date(at).toISOString(),observation:null};await save(db,failure,'failure');
 const body=await readAirportMetarSnapshot(db,new Date(at+100));assert.equal(body.status,'STALE');assert.equal(body.latestAttemptStatus,'TIMEOUT');
 assert.equal(body.retrievedAt,new Date(start).toISOString());assert.equal(body.observation?.measurements.meanWindSpeed?.value,6);assert.equal(body.cacheControl,'no-store');
});
test('out-of-order and unverified same-time correction preserve canonical row',async t=>{
 const {db}=setup(t);await save(db);const conflict=await save(db,attempt(start+3_600_001,undefined,9),'conflict');
 assert.equal(conflict.status,'CONFLICTING_REPORTS');assert.equal(conflict.changedRows,0);
 const older=await save(db,attempt(start+7_200_010,'2026-10-09T02:00:00Z'),'older');assert.equal(older.status,'OUT_OF_ORDER');assert.equal(older.changedRows,0);
 const body=await readAirportMetarSnapshot(db,new Date(start+7_200_100));assert.equal(body.observation?.measurements.meanWindSpeed?.value,6);
});
test('authentication and rate blocking cost one attempt and block the next 24 hours',async t=>{
 const {db}=setup(t);const failure:AirportMetarAttempt={status:'AUTH_BLOCKED',retrievedAt:new Date(start).toISOString(),observation:null};await save(db,failure);
 assert.equal(await claimAirportMetarAttempt(db,new Date(start+3_600_001),'blocked'),false);
 assert.equal(await claimAirportMetarAttempt(db,new Date(start+86_400_001),'next-day'),true);
});
test('existing fifteen-minute opportunities can spend at most 24 mock requests per day',async t=>{
 const {db}=setup(t);let clock=start,calls=0;
 for(let index=0;index<96;index++){clock=start+index*900_000;await collectPreparedAirportMetar(db,async()=>{calls++;return attempt(clock);},()=>new Date(clock));}
 assert.equal(calls,24);assert.equal((await readAirportMetarSnapshot(db,new Date(clock))).status,'STALE');
});
test('incomplete schema, invalid stored unit and absent storage remain unavailable without leaking content',async t=>{
 const {db,sql}=setup(t);assert.equal((await (await airportWeatherResponse(db,new Date(start))).json()).status,'MISSING');
 await save(db);sql.prepare("UPDATE airport_metar_current SET observation_json=?").run(JSON.stringify({...attempt().observation,measurements:{meanWindSpeed:{value:6,unit:'untrusted'}}}));
 const invalid=await (await airportWeatherResponse(db,new Date(start+1000))).json();assert.equal(invalid.storage,'INVALID');assert.equal(invalid.observation,null);
 const unavailable=await airportWeatherResponse({prepare(){throw Error('private-secret-error');}} as never,new Date(start));
 assert.equal(unavailable.headers.get('cache-control'),'no-store');assert.equal((await unavailable.text()).includes('private-secret-error'),false);
 assert.equal(verifiedStoredMetarAttempt({...attempt(),observation:{...attempt().observation,station:'RKSS'}}),null);
});
test('indexed observation clock must match the validated serialized observation',async t=>{
 const {db,sql}=setup(t);await save(db);sql.prepare('UPDATE airport_metar_current SET observed_at=?').run('2026-10-09T03:00:00.000Z');
 const body=await readAirportMetarSnapshot(db,new Date(start+1000));assert.equal(body.storage,'INVALID');assert.equal(body.observation,null);
});

import {weatherDates,saveDays,weatherForDay,homeWeather,hourlyForecast,type DayForecast} from '../lib/airport-weather-days';
import {airportForecast,weatherRequest} from '../lib/airport-weather-provider';
function dayCache(t:test.TestContext){
 const f=setup(t);
 f.sql.exec(readFileSync(new URL('../drizzle/0038_airport_weather_days.sql',import.meta.url),'utf8'));
 return f;
}
test('daily weather rotates at KST midnight, retaining only three dates and one observation each',async t=>{
 const {sql,db}=dayCache(t);
 assert.deepEqual(weatherDates('2026-12-31T15:00:00Z'),['2026-12-31','2027-01-01','2027-01-02']);
 for(let i=0;i<12;i++){
  const at=new Date(start+86400000*i).toISOString(),dates=weatherDates(at);
  const fc:DayForecast={issuedAt:at,hours:{'11':[0,'snow']}};
  assert.ok(await claimAirportMetarAttempt(db,new Date(at),'f'));
  await saveDays(db,'f',at,{status:'OK',retrievedAt:at,observation:null},new Map([[dates[1],fc],[dates[2],fc],['2099-12-12',fc]]));
  const now=new Date(Date.parse(at)+3600001);
  assert.ok(await claimAirportMetarAttempt(db,now,'a'));
  const report=attempt(now.getTime(),now.toISOString());
  await saveDays(db,'a',now.toISOString(),report,new Map());
  assert.deepEqual(sql.prepare('SELECT day FROM airport_weather_days ORDER BY day').all().map(r=>r.day),dates.slice(i===0?1:0));
  assert.equal((await homeWeather(db,now))?.status,'CURRENT');
  assert.equal((await weatherForDay(db,dates[1])).forecast?.hours['11'][0],0);
  assert.equal((await weatherForDay(db,dates[2])).observation,null);
  assert.equal((await homeWeather(db,new Date(now.getTime()+5400001)))?.status,'STALE');
  assert.equal(await claimAirportMetarAttempt(db,new Date(now.getTime()+3599999),'duplicate'),false);
 }
});
test('unowned leases cannot rotate weather, rate limiting backs off for an entire day',async t=>{
 const {db,sql}=dayCache(t);const at=new Date(start).toISOString();
 assert.ok(await claimAirportMetarAttempt(db,new Date(start),'one'));
 await assert.rejects(saveDays(db,'other',at,attempt(),new Map()));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM airport_weather_days').get()!.n,0);
 await saveDays(db,'one',at,{status:'RATE_LIMITED',retrievedAt:at,observation:null},new Map());
 assert.equal(await claimAirportMetarAttempt(db,new Date(start+86399999),'two'),false);
});
test('airport grid, issue time, complete values, duplicate protection, temperature zero and forecast expiry',()=>{
 const rows=['TMP','SKY','PTY'].map((category,i)=>({category,nx:51,ny:125,baseDate:'20261009',baseTime:'1100',fcstDate:'20261009',fcstTime:'1200',fcstValue:['0','1','3'][i]}));
 const parse=(item:unknown[])=>airportForecast({items:{item}},new Date(start).toISOString());
 const fc=parse(rows).get('2026-10-09')!;
 assert.deepEqual(fc.hours['12'],[0,'snow']);
 assert.equal(hourlyForecast(fc,'2026-10-09T03:05:00Z')?.temperature,0);
 assert.equal(hourlyForecast(fc,'2026-10-10T03:05:00Z'),null);
 for(const data of [rows.slice(0,2),[...rows,rows[0]],rows.map(r=>({...r,nx:60})),rows.map(r=>({...r,baseTime:'0200'}))])assert.equal(parse(data).size,0);
});
test('exactly one bounded request per weather lease, no reroute and no credentials in outcome',async()=>{
 for(const grid of [false,true]){
  let calls=0;
  const {result}=await weatherRequest('fixture-only',grid,new Date(start),async(url,options)=>{
   calls++;const u=new URL(String(url));assert.equal(u.hostname,'apis.data.go.kr');assert.equal(options?.redirect,'error');
   assert.equal(u.searchParams.get(grid?'nx':'icao'),grid?'51':'RKSI');
   return new Response(null,{status:429});
  });
  assert.equal(calls,1);assert.equal(result.status,'RATE_LIMITED');assert.ok(!JSON.stringify(result).includes('fixture-only'));
 }
});

test('new forecast starting next hour retains the valid current hour with original issue time',async t=>{
 const {db}=dayCache(t);
 const day='2026-12-27';
 async function save(h:string,issue:string,hours:DayForecast['hours']){
  const at=day+'T'+h+':20:00+09:00';
  assert.ok(await claimAirportMetarAttempt(db,new Date(at),h));
  await saveDays(db,h,new Date(at).toISOString(),{status:'OK',retrievedAt:at,observation:null},
   new Map([[day,{issuedAt:day+'T'+issue+':00:00+09:00',hours}]]));
 }
 await save('08','08',{'14':[0,'snow'],'15':[2,'clear']});
 await save('14','14',{'15':[-1,'snow']});
 const fc=(await weatherForDay(db,day)).forecast;
 const previous=hourlyForecast(fc,day+'T14:59:00+09:00');
 assert.equal(previous?.temperature,0);
 assert.equal(previous?.issuedAt,day+'T08:00:00+09:00');
 assert.equal(hourlyForecast(fc,day+'T15:00:00+09:00')?.temperature,-1);
 assert.equal(hourlyForecast(fc,day+'T16:00:00+09:00'),null);
});

import {verifyWeather,weatherReading} from '../lib/airport-weather-reading.mjs';
test('RKSI header and monitor agree across the 90 minute gap, KST hour, and stale cutoff',()=>{
 const data={mode:'airport-metar',sourceId:'KMA_RKSI_METAR',station:'RKSI',sourceUrl:'https://www.data.go.kr/',
  generatedAt:'2026-12-27T05:59:00Z',status:'CURRENT',
  observation:{station:'RKSI',measurementScope:'GROUND_OBSERVATION',observedAt:'2026-12-27T04:00:00Z',
    measurements:{airTemperature:{unit:'Cel',value:-3}}},
  forecast:{targetAt:'2026-12-27T15:00:00+09:00',issuedAt:'2026-12-27T14:00:00+09:00',temperature:-1}};
 verifyWeather(data);
 const read=(time:string)=>weatherReading(data,Date.parse('2026-12-27T'+time+':00+09:00'));
 assert.equal(read('14:29')?.kind,'observed');
 assert.equal(read('14:30')?.kind,'previous');
 assert.equal(read('14:59')?.value,-3);
 assert.equal(read('15:00')?.kind,'forecast');
 assert.equal(read('15:00')?.value,-1);
 assert.equal(read('16:00'),null);
 assert.throws(()=>verifyWeather({...data,station:'OTHER'}));
 data.forecast.temperature=0;
 assert.equal(read('15:01')?.value,0);
 data.forecast.issuedAt='2026-12-27T03:00:00+09:00';
 assert.equal(read('15:01')?.kind,'previous');
 data.observation.observedAt='2026-12-26T23:45:00+09:00';
 assert.equal(read('00:01'),null);
});
