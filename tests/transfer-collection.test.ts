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
  const writes = () => sqlite.raw.prepare('SELECT total_changes() AS n').get()?.n;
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
