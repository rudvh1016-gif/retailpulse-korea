import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { evaluateReceipt, observeDay, periodicSlot, projection } from '../scripts/check-daily-storage.mjs';

const day = '2026-12-26';
const receipt = {
  event:'SEOUL_CLEANUP_SUMMARY', utcDay:day, reason:'PROCESSED', allowance:40_000,
  usage:{rowsRead:1234,rowsWritten:2500},
  result:{deleted:7_994,rowsWritten:7_999}, remaining:[{table:'seoul_realtime_forecast',sampledRows:1}],
  before:[{binding:'DB',usedBytes:446_000_000}], after:[{binding:'DB',usedBytes:441_000_000}],
};
const slots = [{slot:'primary',cap:8000,deleted:1596,rowsWritten:1598,status:'PROCESSED'},
  {slot:'additional',cap:32000,deleted:6398,rowsWritten:6401,status:'PROCESSED'}];
const history = [{ day, apply:true },{role:'flights',status:'VERIFIED',n:580},{role:'passengerForecast',status:'VERIFIED',n:432},
  {role:'weather',status:'MOVED',n:10,moved:10},{archiveBudgetVerified:true}];
const logs = (...items) => items.map(x=>day+'T00:38:10.1234567Z '+JSON.stringify(x)).join('\r\n');
const check = (changes={}) => evaluateReceipt(day,logs(...history,...(changes.reason==='COMPLETE'?[]:slots),{...receipt,...changes}));

test('a partial, repeated or unaccounted Seoul pass cannot be hidden by a successful summary',()=>{
  const partial={...receipt,result:{deleted:1596,rowsWritten:1598}};
  const checkPass=(summary,...entries)=>evaluateReceipt(day,logs(...history,...entries,summary)).issues;
  assert.deepEqual(checkPass(receipt,...slots),[]);
  assert.deepEqual(checkPass({...partial,remaining:[]},slots[0]),[]);
  assert.deepEqual(checkPass({...partial,allowance:8000},slots[0]),[]);
  for (const issues of [
    checkPass(partial,slots[0]), checkPass(receipt),checkPass(receipt,...slots,slots[1]),
    checkPass(receipt,slots[0],{...slots[1],status:'ALREADY_PROCESSED'}),
    checkPass(receipt,slots[0],{...slots[1],rowsWritten:6400}),
    checkPass(receipt,slots[0],{...slots[1],cap:32001}),
    checkPass({...receipt,remaining:[{table:'seoul_realtime_area',sampledRows:0}]},...slots),
  ]) assert.ok(issues.length);
});

test('the observer runs independently of maintenance on an existing read-only trigger, without D1 credentials',()=>{
  const {load}=createRequire(import.meta.url)('js-yaml');
  const workflow=load(readFileSync('.github/workflows/collect-realtime.yml','utf8'));
  const observer=workflow.jobs.airport_today_coverage;
  assert.equal(observer.permissions.actions,'read');
  const steps=observer.steps.filter(s=>s.run?.includes('check-daily-storage.mjs'));
  assert.equal(steps.length,1);
  assert.equal(steps[0].run,'node scripts/check-daily-storage.mjs --periodic');
  assert.deepEqual(steps[0].env,{GH_TOKEN:'${{ github.token }}'});
  assert.equal(steps[0]['continue-on-error'],undefined);
  assert.equal(steps[0]['timeout-minutes'],1);
  assert.match(steps[0].if,/!cancelled\(\).*refs\/heads\/main.*run_attempt == '1'/);
});

test('monitor is read-only after the full delayed ticket window and repeats independently', () => {
  for(const [time,expected] of [['00:37',false],['02:29',false],['02:37',true],['02:45',false],['12:37',true],['23:37',false]]) {
    assert.equal(periodicSlot(new Date(day+'T'+time+'Z')),expected);
  }
});
test('daily receipt proves bytes, rows, billing and remaining inventory separately',()=>{
  assert.deepEqual(check().issues,[]);
  assert.equal(check().releasedBytes,5_000_000);
  assert.equal(check().freeBytes,59_000_000);
  assert.equal(check().remainingTables,1);
  assert.deepEqual(check({reason:'COMPLETE',remaining:[],result:{deleted:0,rowsWritten:0},after:receipt.before}).issues,[]);
  for(const changes of [
    {reason:'CLEANUP_DISABLED'}, {reason:'ACCOUNT_WRITE_RESERVE'}, {remaining:undefined},
    {after:receipt.before}, {after:[{binding:'DB',usedBytes:475_000_000}]}, {after:[]}, {allowance:40_001},
    {result:{deleted:0,rowsWritten:0}}, {result:{deleted:5,rowsWritten:40_001}}, {utcDay:'2026-12-25'},
    {usage:null}, {usage:{rowsRead:3_500_001,rowsWritten:0}}, {usage:{rowsRead:0,rowsWritten:30_001}},
    {usage:{rowsRead:0,rowsWritten:-1}},
  ])assert.ok(check(changes).issues.length);
});
test('a workflow success without archive evidence or with unresolved discrepancies is not healthy',()=>{
  for(const entries of [[],[receipt],history,[...history,receipt,receipt],[...history,receipt,{status:'CORRECTION_REVIEW'}],
    [...history,receipt,{event:'ARCHIVE_READER_REHEARSAL',flights:{missing:1},passengerForecast:{changed:0}}],
    [...history,receipt,{status:'DEFERRED_STORAGE_RESERVE'}]])assert.ok(evaluateReceipt(day,logs(...entries)).issues.length);
});
test('a deferred reader rehearsal, incomplete coverage or a store approaching its stop is flagged',()=>{
  for (const record of [
    {event:'ARCHIVE_READER_REHEARSAL',status:'DEFERRED_REHEARSAL_BUDGET'},
    {event:'AIRPORT_ARCHIVE_COVERAGE_BEFORE',sourceDays:75,receiptOnlyDays:2,missingDays:0},
    {event:'ARCHIVE_READER_REHEARSAL',flights:{matched:0},passengerForecast:{matched:1}},
    {event:'STORAGE_SPLIT',stores:[{role:'flights',listedBytes:400_000_000}]},
  ])assert.ok(evaluateReceipt(day,logs(...history,receipt,record)).issues.length);
});
test('only matching storage jobs count, even with a cancelled parent, and no raw logs escape',async()=>{
  const query = (jobs, error = false) => async path => {
    if(error) throw Error('secret');
    if(path.includes('workflows/'))return JSON.stringify({workflow_runs:[{id:42,conclusion:'cancelled'}]});
    if(path.startsWith('jobs/'))return 'secret\n'+logs(...history,...slots,receipt);
    return JSON.stringify({jobs});
  };
  const job={id:80,name:'daily_storage',conclusion:'success'};
  const healthy=await observeDay(day,query([job]));
  assert.deepEqual(healthy.issues,[]);
  for(const jobs of [[],[job,job],[{...job,conclusion:'failure'}],[{...job,conclusion:'skipped'}]]) {
    assert.ok((await observeDay(day,query(jobs))).issues.length);
  }
  const unavailable=await observeDay(day,query([],true));
  assert.ok(unavailable.issues.length);
  assert.doesNotMatch(JSON.stringify([healthy,unavailable]),/secret/);
});
test('only comparable measurements give a net trend; shrinking does not predict infinite life',()=>{
  const prev={...check(),day:'2026-12-19',usedBytes:434_000_000};
  assert.equal(projection(check(),prev).daysTo95,34);
  assert.equal(projection(check(),{...prev,usedBytes:455_000_000}).daysTo95,null);
  assert.equal(projection(check(),{...prev,usedBytes:null}),null);
  assert.equal(projection(check(),{...prev,day:'2026-12-22'}),null);
});
