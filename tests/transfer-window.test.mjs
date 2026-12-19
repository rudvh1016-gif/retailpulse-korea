import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { currentTransferWindow, transferAlarm } from '../lib/transfer-window.ts';
import { dispatchScheduledCollection, REALTIME_CRON } from '../lib/realtime-dispatch.ts';
import { transferServiceDate } from '../lib/transfer-forecast.ts';

const {load} = createRequire(import.meta.url)('js-yaml');
const workflow = name => load(readFileSync('.github/workflows/' + name + '.yml', 'utf8'));
const ticket = '2026-12-19T08:22Z';
const now = new Date(ticket);

test('only a current, exact tagged slot can start a scheduled D+1 transfer fetch', () => {
  assert.equal(transferAlarm(now), ticket);
  assert.equal(transferServiceDate(now), '2026-12-20');
  assert.equal(currentTransferWindow(ticket, now), true);
  assert.equal(currentTransferWindow(ticket, new Date(+now+899999)), true);
  for (const delta of [-1, 900000, 86400000]) assert.equal(currentTransferWindow(ticket,new Date(+now+delta)),false);
  for (const invalid of ['', 'bad', '2026-12-19T08:21Z', '2026-12-19T08:22:00Z', '2026-12-19T17:22+09:00']) {
    assert.equal(currentTransferWindow(invalid,now),false);
  }
});

test('transient dispatch retry never acquires a later transfer window', async () => {
  const sent=[];
  await dispatchScheduledCollection(REALTIME_CRON,{GITHUB_DISPATCH_TOKEN:'stub'},async (_,init) => {
    sent.push(JSON.parse(init.body));
    return new Response(null,{status:sent.length===1 ? 503 : 204});
  },()=>new Date(+now+900000),+now);
  assert.deepEqual(sent,[{ref:'main',inputs:{transfer_utc:ticket}},{ref:'main',inputs:{transfer_utc:ticket}}]);
});

test('only one timer owns transfer; manual and deploy bootstraps share the lock and never block realtime',()=>{
  const entry=workflow('collect-realtime');
  const child=workflow('collect-transfer');
  const job=entry.jobs.transfer_forecast;
  assert.equal(entry.on.workflow_dispatch.inputs.transfer_utc.default,'');
  assert.equal(entry.on.schedule,undefined);
  assert.equal(child.on.schedule,undefined);
  assert.equal(child.on.workflow_call.inputs.transfer_utc.required,true);
  assert.deepEqual(child.on.workflow_run.workflows,['Deploy Cloudflare']);
  assert.ok('workflow_dispatch' in child.on);
  assert.equal(job.needs,undefined);
  assert.equal(entry.jobs.collect.needs,undefined);
  assert.equal(job.uses,'./.github/workflows/collect-transfer.yml');
  assert.match(job.if,/github\.ref == 'refs\/heads\/main'/);
  assert.match(job.if,/github\.run_attempt == '1'/);
  assert.match(job.if,/inputs\.transfer_utc != ''/);
  assert.equal(job.with.transfer_utc,'${{ inputs.transfer_utc }}');
  assert.deepEqual(Object.keys(job.secrets),['CLOUDFLARE_D1_WRITE_TOKEN']);
  assert.deepEqual(child.concurrency,{group:'production-collector-transfer','cancel-in-progress':false});
  const collector=child.jobs.collect;
  assert.equal(collector.environment,'production');
  assert.match(collector.if,/ENABLE_PRODUCTION_COLLECTOR/);
  assert.equal(collector.steps.at(-1).env.RPK_TRANSFER_UTC,'${{ inputs.transfer_utc }}');
});

test('transfer monitoring is silent; only exact, complete public rows can prove coverage', async () => {
  const {transferCoverage} = await import('../scripts/check-transfer-coverage.ts');
  const date = '2026-12-20';
  const row = terminal => ({terminal,serviceDate:date,expectedTransferPassengers:0,retrievedAt:now.toISOString()});
  const summary = (...terminals) => ({serviceDateKst:date,readStatus:{status:'COMPLETE'},airport:{transferForecast:terminals.map(row)}});
  function verify(expected,body,when=now,day=date) {
    const verdict=transferCoverage(day,when,body);
    assert.equal(verdict.status,expected);
    assert.equal(verdict.notify,false);
    assert.equal(verdict.dispatch,false);
    return verdict.missing;
  }
  verify('INVALID_DATE',null,now,'2026-02-31');
  verify('NOT_DUE',null,new Date('2026-12-19T07:59:59Z'));
  verify('COMPLETE',summary('T1','T2'));
  assert.deepEqual(verify('AWAITING_COLLECTION',summary()),['T1','T2']);
  assert.deepEqual(verify('AWAITING_COLLECTION',summary('T1'),new Date('2026-12-19T10:30:00Z')),['T2']);
  assert.deepEqual(verify('AWAITING_COLLECTION',summary('T1'),new Date('2026-12-19T15:09:59Z')),['T2']);
  assert.deepEqual(verify('REVIEW_IN_ACTIONS',summary('T1'),new Date('2026-12-19T15:10:00Z')),['T2']);
  for (const malformed of [null, summary('T1','T1'), summary('T3'),
    {...summary('T1','T2'),serviceDateKst:'2026-12-19'},
    {...summary(),readStatus:{status:'PARTIAL'}},
    {...summary(),airport:{transferForecast:[{...row('T1'),serviceDate:'2026-12-21'}]}},
    {...summary(),airport:{transferForecast:[{...row('T2'),expectedTransferPassengers:-1}]}},
    {...summary(),airport:{transferForecast:[{...row('T2'),expectedTransferPassengers:1000001}]}},
    ...['', undefined, '2026-12-18T08:22:00Z', '2026-12-19T08:23:00Z'].map(retrievedAt =>
      ({...summary(),airport:{transferForecast:[row('T1'),{...row('T2'),retrievedAt}]}}))
  ]) verify('UNVERIFIED',malformed);
});

test('a delayed final recovery window works only before KST midnight, including year rollover', () => {
  const last = '2026-12-31T14:07Z';
  assert.equal(transferAlarm(new Date(last)),last);
  assert.equal(currentTransferWindow(last,new Date('2026-12-31T14:06:59Z')),false);
  assert.equal(currentTransferWindow(last,new Date('2026-12-31T14:59:59Z')),true);
  assert.equal(currentTransferWindow(last,new Date('2026-12-31T15:00:00Z')),false);
  assert.equal(currentTransferWindow(last,new Date('2027-01-01T14:07:00Z')),false);
  assert.equal(transferServiceDate(new Date('2026-12-31T14:59:59Z')),'2027-01-01');
});
