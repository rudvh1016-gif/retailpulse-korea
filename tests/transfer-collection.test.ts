import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { TRANSFER_SOURCE, type TransferForecast } from '../lib/transfer-forecast';
import { runTransferCollection } from '../scripts/collect-transfer';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';

const now = new Date('2026-12-19T08:22:00Z');
const serviceDate = '2026-12-20';
type Terminal = TransferForecast['terminal'];

function fixture(t: TestContext) {
  const sqlite = new SqliteD1();
  t.after(() => sqlite.raw.close());
  const calls: Terminal[] = [];
  const db = sqlite as unknown as D1Database;
  const health = () => sqlite.raw.prepare('SELECT status,detail FROM source_health WHERE source_id=?').get(TRANSFER_SOURCE);
  const writes = () => Number(sqlite.raw.prepare('SELECT total_changes() AS n').get()?.n);
  const run = (errors: Partial<Record<Terminal, string>> = {}, at = now) =>
    runTransferCollection(db, at, async (date, terminal) => {
      calls.push(terminal);
      if (errors[terminal]) throw new Error(errors[terminal]);
      return {serviceDate:date, terminal, expectedTransferPassengers:0, basis:'ARRIVAL_TRANSFER_SECURITY',
        schemaVersion:'incheon-transfer-security-v1', sourceHash:'a'.repeat(64)};
    });
  return { sqlite, health, writes, run, calls };
}

test('T1 rejection cannot block T2; a locked retry makes no requests or writes', async t => {
  const { run, calls, health, sqlite, writes } = fixture(t);
  await assert.rejects(run({T1:'SCHEMA_WORKBOOK_REJECTED'}), /T1=SCHEMA_WORKBOOK_REJECTED/);
  assert.deepEqual(calls, ['T1','T2']);
  assert.equal(sqlite.raw.prepare('SELECT terminal FROM airport_transfer_forecast WHERE service_date=?').get(serviceDate)?.terminal, 'T2');
  assert.equal(health()?.status, 'ERROR');
  const before = writes();
  await assert.rejects(run(), /PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW/);
  assert.deepEqual(calls, ['T1','T2']);
  assert.equal(writes(), before);
});

test('a terminal lock survives the other terminal retrying and recovering past midnight', async t => {
  const { run, calls, health } = fixture(t);
  await assert.rejects(run({T1:'NETWORK_DOWNLOAD_FAILURE', T2:'PERMANENT_DOWNLOAD_HTTP'}), /T1=NETWORK_DOWNLOAD_FAILURE.*T2=PERMANENT_DOWNLOAD_HTTP/);
  await assert.rejects(run({}, new Date('2026-12-19T15:07:00Z')), /T2=PERMANENT_DOWNLOAD_HTTP/);
  assert.deepEqual(calls, ['T1','T2','T1']);
  assert.equal(health()?.status, 'ERROR');
  assert.doesNotMatch(String(health()?.detail), /NETWORK_DOWNLOAD_FAILURE/);
  await run({}, new Date('2026-12-20T08:22:00Z'));
  assert.deepEqual(calls, ['T1','T2','T1','T1','T2']);
  assert.equal(health()?.status, 'LIVE');
});

test('repair only the missing terminal; valid zero counts also skip subsequent downloads and writes', async t => {
  const { run, calls, health, writes } = fixture(t);
  await assert.rejects(run({T1:'NETWORK_DOWNLOAD_FAILURE'}), /T1=NETWORK_DOWNLOAD_FAILURE/);
  await run();
  assert.equal(health()?.status, 'LIVE');
  const before = writes();
  await run();
  assert.deepEqual(calls, ['T1','T2','T1']);
  assert.equal(writes(), before);
});

test('legacy date-wide permanent errors still block both terminals', async t => {
  const { run, calls, sqlite, writes } = fixture(t);
  for (const code of ['SCHEMA_DOWNLOAD_HEADERS', 'PERMANENT_DOWNLOAD_HTTP']) {
    sqlite.raw.prepare("INSERT OR REPLACE INTO source_health(source_id,status,schema_version,detail) VALUES (?,'ERROR','unavailable',?)")
      .run(TRANSFER_SOURCE, code + '; service_date=' + serviceDate + '; last-good rows preserved');
    const before = writes();
    await assert.rejects(run(), /PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW/);
    assert.equal(writes(), before);
  }
  assert.deepEqual(calls, []);
});

test('permanent HTTP and wrong-date headers fail separately with no second request', async t => {
  const { sqlite, health, writes } = fixture(t);
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const terminal = new URL(url).searchParams.get('selTm') ?? '';
    requests.push(terminal);
    if (terminal === 'T1') return new Response('denied', {status:403});
    return new Response('wrong day', {headers:{
      'content-type':'application/x-msdownload',
      'content-disposition':'attachment; filename=E20261219T2.xls',
    }});
  });
  const run = () => runTransferCollection(sqlite as unknown as D1Database, now);
  await assert.rejects(run(), /T1=PERMANENT_DOWNLOAD_HTTP; T2=SCHEMA_DOWNLOAD_HEADERS/);
  assert.equal(health()?.status, 'ERROR');
  const before = writes();
  await assert.rejects(run(), /PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW/);
  assert.deepEqual(requests, ['T1','T2']);
  assert.equal(writes(), before);
});

test('non-contract errors omit arbitrary text and stay retryable', async t => {
  const { run, calls, health } = fixture(t);
  await assert.rejects(run({T1:'filesystem path /secret', T2:'d1_http_502_example'}), /T1=COLLECTION_FAILURE; T2=d1_http_502/);
  assert.doesNotMatch(String(health()?.detail), /secret|example/);
  await run();
  assert.deepEqual(calls, ['T1','T2','T1','T2']);
});

test('a runner interrupted after the second save repairs only health, keeping actual retrieval times', async t => {
  const { run, calls, sqlite, health, writes } = fixture(t);
  sqlite.raw.exec("CREATE TRIGGER simulate_stop BEFORE INSERT ON source_health BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  await assert.rejects(run(), /interrupted/);
  assert.equal(health(),undefined);
  sqlite.raw.exec('DROP TRIGGER simulate_stop');
  const before = writes();
  await run({},new Date('2026-12-19T14:07:00Z'));
  assert.equal(health()?.status,'LIVE');
  assert.equal(sqlite.raw.prepare('SELECT last_retrieved_at FROM source_health WHERE source_id=?').get(TRANSFER_SOURCE)?.last_retrieved_at,now.toISOString());
  assert.equal(writes(),before+1);
  await run({},new Date('2026-12-19T14:40:00Z'));
  assert.deepEqual(calls,['T1','T2']);
  assert.equal(writes(),before+1);
});

test('a silently dropped terminal insert cannot produce LIVE, and the late slot repairs only that terminal', async t => {
  const { run, calls, sqlite, health } = fixture(t);
  sqlite.raw.exec("CREATE TRIGGER drop_t2 BEFORE INSERT ON airport_transfer_forecast WHEN NEW.terminal='T2' BEGIN SELECT RAISE(IGNORE); END");
  await assert.rejects(run(),/T2=STORAGE_INCOMPLETE/);
  assert.equal(health()?.status,'ERROR');
  sqlite.raw.exec('DROP TRIGGER drop_t2');
  await run({},new Date('2026-12-19T14:07:00Z'));
  assert.deepEqual(calls,['T1','T2','T2']);
  assert.equal(health()?.status,'LIVE');
});

test('unpublished files wait for a later slot, without redownloading a good terminal', async t => {
  const { sqlite, health, run, calls } = fixture(t);
  await run({T2:'PUBLICATION_PENDING'});
  const requests: string[] = [];
  t.mock.method(globalThis,'fetch',async (url:string) => {
    requests.push(new URL(url).searchParams.get('selTm') ?? '');
    return new Response(null,{status: requests.length===1 ? 202 : 204});
  });
  for (const time of ['08:37','10:07']) {
    await runTransferCollection(sqlite as unknown as D1Database,new Date('2026-12-19T'+time+':00Z'));
    assert.equal(health()?.status,undefined);
  }
  await run({},new Date('2026-12-19T14:07:00Z'));
  assert.deepEqual(requests,['T2','T2']);
  assert.deepEqual(calls,['T1','T2','T2']);
  assert.equal(health()?.status,'LIVE');
});

test('HTTP throttling spends no retry and the terminal remains locked through the late slot', async t => {
  const { sqlite, run, calls, writes } = fixture(t);
  await assert.rejects(run({T1:'NETWORK_DOWNLOAD_FAILURE'}),/T1=NETWORK_DOWNLOAD_FAILURE/);
  const requests: string[]=[];
  t.mock.method(globalThis,'fetch',async (url:string) => {
    requests.push(new URL(url).searchParams.get('selTm') ?? '');
    return new Response(null,{status:429});
  });
  await assert.rejects(runTransferCollection(sqlite as unknown as D1Database, now),/T1=PERMANENT_DOWNLOAD_HTTP/);
  const before = writes();
  await assert.rejects(run({},new Date('2026-12-19T14:07:00Z')),/PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW/);
  assert.deepEqual(requests,['T1']);
  assert.deepEqual(calls,['T1','T2']);
  assert.equal(writes(),before);
});

test('older invocations may not overwrite newer-day health or lift its permanent lock', async t => {
  const { run, calls, writes } = fixture(t);
  await assert.rejects(run({T2:'SCHEMA_WORKBOOK_REJECTED'},new Date('2026-12-20T08:22:00Z')), /SCHEMA_WORKBOOK_REJECTED/);
  const before = writes();
  await assert.rejects(run(), /TRANSFER_NEWER_SERVICE_DATE/);
  assert.deepEqual(calls,['T1','T2']);
  assert.equal(writes(),before);
});

test('health reconciliation never silently clears a permanent review lock', async t => {
  const { run, sqlite, calls, writes } = fixture(t);
  await run();
  sqlite.raw.prepare("UPDATE source_health SET status='ERROR',detail=? WHERE source_id=?")
    .run('T1=SCHEMA_WORKBOOK_REJECTED; service_date='+serviceDate,TRANSFER_SOURCE);
  const before = writes();
  await assert.rejects(run(), /PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW/);
  assert.deepEqual(calls,['T1','T2']);
  assert.equal(writes(),before);
});

test('an unpublished terminal cannot silence a real failure; the overnight attempt repairs both', async t => {
  const {run, health, calls} = fixture(t);
  await assert.rejects(run({T1:'PUBLICATION_PENDING',T2:'NETWORK_DOWNLOAD_FAILURE'}), /T2=NETWORK_DOWNLOAD_FAILURE/);
  assert.equal(health()?.status,'ERROR');
  await run({},new Date('2026-12-19T15:07:00Z'));
  assert.deepEqual(calls,['T1','T2','T1','T2']);
  assert.equal(health()?.status,'LIVE');
});

test('a 5xx consumes one request per missing terminal and recovers on a later ticket', async t => {
  const {sqlite,run,health,calls} = fixture(t);
  const fetch = t.mock.method(globalThis,'fetch',async () => new Response(null,{status:503}));
  await assert.rejects(runTransferCollection(sqlite as unknown as D1Database,now), /NETWORK_DOWNLOAD_FAILURE/);
  assert.equal(fetch.mock.callCount(),2);
  await run({},new Date('2026-12-19T08:37:00Z'));
  assert.deepEqual(calls,['T1','T2']);
  assert.equal(health()?.status,'LIVE');
});
