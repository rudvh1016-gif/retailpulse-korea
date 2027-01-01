import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { dispatchScheduledCollection, PRODUCTION_CRONS, REALTIME_CRON } from '../lib/realtime-dispatch.ts';

const {load} = createRequire(import.meta.url)('js-yaml');
const dir = '.github/workflows/';
const realtime = 'collect-realtime.yml';
const workflow = name => load(readFileSync(dir + name, 'utf8'));
const fixed = Date.parse('2026-12-15T00:37:00Z');
const at = '2026-12-15T00:37Z';

test('168 alarms, one maintenance, twelve transfer and three daily checks without new requests', async () => {
  const tagged = [];
  let calls = 0;
  for (const cron of PRODUCTION_CRONS) {
    const [minutes,hours] = cron.split(' ');
    const slots = hours === '*' ? Array.from({length:24},(_,i)=>i) : hours.split(',').map(Number);
    for (const hour of slots) for (const minute of minutes.split(',').map(Number)) {
      const time = Date.UTC(2026,11,15,hour,minute);
      const log = await dispatchScheduledCollection(cron,{GITHUB_DISPATCH_TOKEN:'stub'},async (url,init) => {
        calls++;
        const body = JSON.parse(init.body);
        assert.equal(body.ref,'main');
        if (body.inputs) tagged.push([hour,minute,url.split('/').at(-2),body.inputs]);
        return new Response(null,{status:204});
      }, () => new Date(time + 70000), time);
      assert.equal(log.event,'dispatch_success');
    }
  }
  assert.equal(calls,168);
  assert.deepEqual(tagged,[
    [0,37,realtime,{maintenance_utc:at}],
    ...['08:07','08:22','08:37','08:52','09:22','10:07','11:07','12:37','14:07','15:07','18:07']
      .map(slot => [...slot.split(':').map(Number),realtime,{transfer_utc:'2026-12-15T'+slot+'Z'}]),
    [21,22,realtime,{daily_watch_utc:'2026-12-15T21:22Z'}],
    [22,7,realtime,{transfer_utc:'2026-12-15T22:07Z'}],
    ...[22,52].map(minute => [22,minute,realtime,{daily_watch_utc:'2026-12-15T22:'+minute+'Z'}]),
  ]);
});

test('unknown alarm time never enables maintenance and delayed retry keeps the same ticket', async () => {
  for (const scheduledTime of [undefined,NaN,Infinity,0,fixed]) {
    const bodies=[];
    await dispatchScheduledCollection(REALTIME_CRON,{GITHUB_DISPATCH_TOKEN:'stub'},async (_,init) => {
      bodies.push(JSON.parse(init.body));
      return new Response(null,{status:scheduledTime===fixed && bodies.length===1?503:204});
    },()=>new Date(fixed),scheduledTime);
    if(scheduledTime===fixed) {
      assert.equal(bodies.length,2);
      assert.deepEqual(bodies[0],bodies[1]);
      assert.equal(bodies[0].inputs.maintenance_utc,at);
    } else assert.deepEqual(bodies,[{ref:'main'}]);
  }
});

test('only the current production main window can spend the scheduled allowance', async () => {
  const { dailyMaintenance } = await import('../scripts/d1-maintenance.ts');
  const env={
    GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',
    GITHUB_WORKFLOW_REF:'rudvh1016-gif/retailpulse-korea/.github/workflows/collect-realtime.yml@refs/heads/main',
    RPK_MAINTENANCE_UTC:at,
  };
  const {historyMode} = await import('../lib/history-distribution.ts');
  const automatic=dailyMaintenance(env,fixed+90_000);
  assert.equal(automatic,true);
  assert.deepEqual(historyMode('workflow_dispatch','distribute',automatic),{copy:true,retireWeather:true});
  assert.deepEqual(historyMode('workflow_dispatch','distribute',false),{copy:true,retireWeather:false});
  assert.throws(()=>historyMode('workflow_dispatch','retire-weather',automatic),/HISTORY_INVALID_OPERATION/);
  assert.throws(()=>dailyMaintenance({...env,GITHUB_EVENT_NAME:'schedule'},fixed),/MAINTENANCE_WINDOW/);
  assert.equal(dailyMaintenance({...env,RPK_MAINTENANCE_UTC:undefined,GITHUB_WORKFLOW_REF:'manual'},fixed),false);
  for(const changes of [
    {GITHUB_EVENT_NAME:'pull_request'}, {GITHUB_REF:'refs/heads/feature'}, {GITHUB_RUN_ATTEMPT:'2'},
    {GITHUB_WORKFLOW_REF:'elsewhere'}, {RPK_MAINTENANCE_UTC:''}, {RPK_MAINTENANCE_UTC:'2026-12-15T01:37Z'},
    {RPK_MAINTENANCE_UTC:'2026-12-14T00:37Z'}, {RPK_MAINTENANCE_UTC:'garbage'},
  ]) assert.throws(()=>dailyMaintenance({...env,...changes},fixed),/MAINTENANCE_WINDOW/);
  for(const now of [fixed-1,fixed+90*60_000,fixed+86400000,NaN]) {
    assert.throws(()=>dailyMaintenance(env,now),/MAINTENANCE_WINDOW/);
  }
});

test('one independent owner runs both bounded operations under the existing lock without provider access', () => {
  const entry = workflow(realtime);
  assert.deepEqual(Object.keys(entry.on),['workflow_dispatch']);
  assert.equal(entry.on.workflow_dispatch.inputs.maintenance_utc.default,'');
  const job=entry.jobs.daily_storage;
  assert.equal(job.environment,'production');
  assert.deepEqual(job.concurrency,{group:'production-collector','cancel-in-progress':false});
  assert.equal(job.needs,undefined);
  assert.match(job.if,/inputs\.maintenance_utc != ''/);
  assert.match(job.if,/github\.ref == 'refs\/heads\/main'/);
  assert.match(job.if,/vars\.ENABLE_PRODUCTION_COLLECTOR == 'true'/);
  assert.equal(job.env.RPK_MAINTENANCE_UTC,'${{ inputs.maintenance_utc }}');
  assert.doesNotMatch(JSON.stringify(job),/DATA_GO_KR|SEOUL_OPEN_DATA_KEY|GITHUB_TOKEN|actions: write/);
  const owners=[];
  for(const file of readdirSync(dir).filter(name=>name.endsWith('.yml'))){
    const contents=readFileSync(dir+file,'utf8');
    if(!/scripts\/(cleanup-retired-seoul|distribute-history)\.ts/.test(contents))continue;
    if(['retired-seoul-cleanup.yml','distribute-history.yml'].includes(file)){
      assert.deepEqual(Object.keys(workflow(file).on),['workflow_dispatch']);
      continue;
    }
    owners.push(file);
  }
  assert.deepEqual(owners,[realtime]);
  const [archive,seoul]=job.steps.filter(s=>s.run?.includes('scripts/'));
  assert.match(archive.run,/distribute-history\.ts/);
  assert.equal(archive.env.HISTORY_OPERATION,'distribute');
  assert.match(seoul.run,/cleanup-retired-seoul\.ts/);
  assert.match(seoul.env.RPK_RETIRED_SEOUL_CLEANUP,/vars\.RPK_RETIRED_SEOUL_CLEANUP/);
  assert.match(seoul.if,/!cancelled\(\)/);
});
