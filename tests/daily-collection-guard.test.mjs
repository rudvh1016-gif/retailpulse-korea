import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { decideDailyRun, watchDailyRun } from '../scripts/daily-collection-guard.mjs';

const now = new Date('2026-12-28T22:24:00Z');
const ticket = '2026-12-28T22:22Z';
const run = {id:45, head_branch:'main', event:'schedule', status:'completed', conclusion:'success',
  created_at:'2026-12-28T21:10:00Z', path:'.github/workflows/collect-production.yml'};
const list = (...rows) => ({total_count:rows.length,workflow_runs:rows});
const active = {...run,id:46,created_at:now.toISOString(),status:'in_progress',conclusion:null};

const watch = {...active,id:48,event:'workflow_dispatch',path:'.github/workflows/collect-realtime.yml'};
test('one missing daily slot authorizes a reusable call only after verifying the realtime parent', async () => {
  const calls=[];
  const api=async path => { calls.push(path); return path.includes('collect-realtime')?list(watch):list(); };
  assert.equal(await watchDailyRun(ticket,now,api,watch.id),'MISSING');
  assert.equal(calls.length,2);
  assert.ok(decodeURIComponent(calls[0]).includes('2026-12-28T21:07:00Z'));
  assert.match(calls[1],/collect-realtime\.yml\/runs/);
  await assert.rejects(watchDailyRun(ticket,now,api,99));
  await assert.rejects(watchDailyRun(ticket,now,async()=>{throw Error();},watch.id));
});

test('delayed, pending, manual, failed and queued runs are all evidence against another dispatch',async()=>{
  for(const row of [run,{...run,event:'workflow_dispatch'},{...run,conclusion:'failure'},
    ...['queued','pending','in_progress','waiting'].map(status=>({...active,status}))]) {
    assert.equal(await watchDailyRun(ticket,now,async (_,body)=>{assert.equal(body,undefined);return list(row);}), 'PRESENT');
  }
  assert.equal(await watchDailyRun(ticket,now,async (_,body)=>{
    assert.equal(body,undefined);return list({...run,status:'queued',conclusion:null});
  }), 'START_UNCONFIRMED');
  for (const minute of [52,53]) {
    assert.equal(await watchDailyRun('2026-12-28T22:52Z',new Date('2026-12-28T22:'+minute+':10Z'),
      async (_,body)=>{ assert.equal(body,undefined); return list({...run,event:'workflow_dispatch'}); }), 'PRESENT');
  }
  for (const invalid of [null,{}, {total_count:1,workflow_runs:[]},list({...run,id:null}),
    list({...run,head_branch:'dev'}),list({...run,created_at:'2026-12-28T21:06:59Z'})]) {
    await assert.rejects(watchDailyRun(ticket,now,async()=>invalid));
  }
  for (const stale of ['', '2026-12-27T22:22Z','2026-12-28T22:52Z','2026-12-28T22:07Z']) {
    assert.equal(await watchDailyRun(stale,now,()=>assert.fail()),'INVALID_TICKET');
  }
});

test('a late native event and a racing recovery cannot both call providers under the shared lock', async () => {
  const decide = (rows, ticket='', current=active, at=now, jobs=[{name:'collect',conclusion:'success'}],parents=[watch]) =>
    decideDailyRun({id:current.id,event:current.event,ticket,now:at},async path =>
      path.includes('/jobs?') ? {total_count:jobs.length,jobs} :
      path.includes('collect-realtime') ? list(...parents) : list(...rows));
  assert.equal(await decide([active]),true);
  assert.equal(await decide([],ticket,watch),true);
  assert.equal(await decide([active,{...run,event:'workflow_dispatch'}]),false);
  assert.equal(await decide([run],ticket,watch),false);
  // A delayed manual request can start AFTER a newer native event has completed.
  const manual={...active,id:43,event:'workflow_dispatch'};
  assert.equal(await decide([manual],'',manual),true);
  assert.equal(await decide([run,manual],'',manual),false);
  assert.equal(await decide([active,{...manual,status:'queued'}]),true);
  const recovered=[{name:'recover_missing_daily / collect',conclusion:'success'}];
  assert.equal(await decide([active],'',active,now,recovered),false);
  assert.equal(await decide([manual],'',manual,now,recovered),false);
  assert.equal(await decide([],ticket,watch,now,recovered,[watch,{...watch,id:47}]),false);
  assert.equal(await decide([active],'',active,now,[{...recovered[0],conclusion:'skipped'}]),true);
  assert.equal(await decide([active,{...run,conclusion:'cancelled'}],'',active,now,[]),true);
  assert.equal(await decide([active,{...run,conclusion:'cancelled'}],'',active,now,[{name:'collect',conclusion:'cancelled'}]),false);
  assert.equal(await decide([active,{...run,status:'pending',conclusion:null}]),true);
  assert.equal(await decide([],'2026-12-27T22:22Z',watch),false);
  await assert.rejects(decide([]));
  await assert.rejects(decide([active,{...run,status:'unknown'}]));
  assert.equal(await decide([active],'',active,new Date('2026-12-29T15:05:00Z')),false);
  const early=new Date('2026-12-29T15:05:00Z');
  const currentManual={...manual,created_at:early.toISOString()};
  assert.equal(await decide([currentManual],'',currentManual,early),true);
  await assert.rejects(decide([],'',manual,early));
});

test('only a read-only check can call the daily workflow, all daily entry jobs use the same admission result',()=>{
  const {load}=createRequire(import.meta.url)('js-yaml');
  const flow=name=>load(readFileSync('.github/workflows/collect-'+name+'.yml','utf8'));
  const daily=flow('production'), realtime=flow('realtime');
  const watch=realtime.jobs.check_missing_daily;
  assert.equal(realtime.on.schedule,undefined);
  assert.equal(daily.on.schedule.length,1);
  assert.match(watch.if,/refs\/heads\/main.*run_attempt == '1'.*daily_watch_utc/);
  assert.equal(watch.permissions.actions,'read');
  assert.equal(realtime.jobs.recover_missing_daily.uses,'./.github/workflows/collect-production.yml');
  assert.equal(realtime.jobs.recover_missing_daily.needs,'check_missing_daily');
  assert.equal(realtime.jobs.recover_missing_daily.permissions.actions,'read');
  assert.match(realtime.jobs.recover_missing_daily.if,/outputs.missing == 'true'/);
  assert.equal(daily.on.workflow_call.inputs.daily_watch_utc.required,true);
  assert.doesNotMatch(readFileSync('scripts/daily-collection-guard.mjs','utf8'),/POST|dispatches|CLOUDFLARE/);
  assert.doesNotMatch(JSON.stringify(watch),/secrets\.|environment|npm ci/);
  assert.equal(daily.jobs.admit_daily.permissions.actions,'read');
  assert.equal(daily.concurrency.group,'production-collector');
  for(const job of ['collect','official-calendar-refresh','customs-allowance-check']){
    assert.equal(daily.jobs[job].needs,'admit_daily');
    assert.match(daily.jobs[job].if,/needs.admit_daily.outputs.admitted == 'true'/);
  }
});
