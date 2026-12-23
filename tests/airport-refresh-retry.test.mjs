import {reserveAirportRequestBudget} from '../lib/airport-request-budget.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {SqliteD1} from './helpers/operational-sqlite.mjs';
import {airportRefreshDue,retryableAirportRefresh} from '../lib/airport-refresh-retry.ts';
import {runSelectedProductionSources} from '../lib/production-runner.ts';

const now='2026-12-23T13:32:00Z',finished='2026-12-23T12:45:00Z';
const detail='failureStage=FETCH failureClass=NETWORK causeCode=UND_ERR_SOCKET attempts=1 elapsedMs=10600 retryExhausted=true';
const error={status:'ERROR',health:'ERROR',detail,healthDetail:detail,finished};
test('only retry classified same-day transient failures after cooldown',()=>{
  assert.ok(retryableAirportRefresh(error,now));
  for(const patch of [{health:'LIVE'},{finished:now},{finished:'2026-12-22T12:45:00Z'},{healthDetail:''}])
    assert.equal(retryableAirportRefresh({...error,...patch},now),false);
  for(const text of [detail.replace('FETCH','STORE'),detail+' httpStatus=429',detail.replace('NETWORK','AUTH'),detail+' failureClass=SCHEMA'])
    assert.equal(retryableAirportRefresh({...error,detail:text,healthDetail:text},now),false);
  const pending='targetDate=2026-12-23; NOT_YET_PUBLISHED; requests 110; future schedule writes 0; observed last-good rows preserved';
  assert.ok(retryableAirportRefresh({status:'NOT_YET_PUBLISHED',health:'STALE',detail:pending,healthDetail:pending,finished},now));
});
test('a queued retry rechecks the latest source state and reserves midnight capacity',async()=>{
  const db=new SqliteD1();
  try{
    db.raw.prepare("INSERT INTO source_health(source_id,status,detail,updated_at,schema_version) VALUES('INCHEON_FLIGHT_DETAIL','ERROR',?,?,'v1')").run(detail,finished);
    const insert=db.raw.prepare("INSERT INTO collector_runs(run_id,source_id,status,started_at,finished_at,detail,records_read,records_written) VALUES(?,?,?,?,?,?,?,0)");
    insert.run('a','INCHEON_FLIGHT_DETAIL','ERROR',finished,finished,detail,0);
    assert.ok(await airportRefreshDue(db,now));
    insert.run('b','INCHEON_FLIGHT_REQUEST_BUDGET','RESERVED',now,now,'',126);
    assert.equal(await reserveAirportRequestBudget(db,now,125,'late-retry',true),false);
    assert.equal(await airportRefreshDue(db,now),false);
    db.raw.exec("DELETE FROM collector_runs WHERE run_id='b'");
    insert.run('c','INCHEON_FLIGHT_DETAIL','SUCCESS',now,now,'recent',577);
    assert.equal(await airportRefreshDue(db,now),false);
    const [result]=await runSelectedProductionSources({DB:db,A1_REFRESH_RETRY:true,A1_RESCAN_TODAY:true,A1_SHARED_REQUEST_BUDGET:true,A1_MAX_REQUESTS:125,A1_EXPECTED_TARGET_DATE:'2026-12-23'},['airport_recent'],new Date(now));
    assert.equal(result.providerRequests,0);
    assert.equal(result.status,'SKIPPED_RECOVERY_SOURCE_PROTECTED');
  } finally {db.raw.close();}
});
