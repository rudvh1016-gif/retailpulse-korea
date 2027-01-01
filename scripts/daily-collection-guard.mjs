// Native cron owns the daily slot. The existing realtime clock can reuse the
// same locked workflow if missing. Only read GitHub metadata here.
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const workflow = 'collect-production.yml';
const minute = 60_000;
const repo = 'rudvh1016-gif/retailpulse-korea';
const positive = n => Number.isSafeInteger(n) && n > 0;
const validEvents = new Set(['schedule','workflow_dispatch']);
const waiting = new Set(['requested','pending','queued','waiting']);

function serviceSlot(now) {
  // 06:07 KST. Do not admit yesterday's delayed alarm after local midnight.
  const kst = new Date(now.valueOf() + 9 * 60 * minute);
  if (kst.getUTCHours() * 60 + kst.getUTCMinutes() < 367) return;
  kst.setUTCDate(kst.getUTCDate() - 1);
  return kst.toISOString().slice(0,10) + 'T21:07Z';
}

function completePage(data, key) {
  const rows = data?.[key];
  if (!Array.isArray(rows) || rows.length !== data.total_count || rows.length > 100) throw Error('INCOMPLETE_PAGE');
  return rows;
}

async function runsSince(slot, api, file=workflow) {
  const daily = file === workflow;
  const since = daily ? slot.slice(0,16)+':00Z' : slot.slice(0,10)+'T21:20:00Z';
  const range = daily ? '>='+since : since+'..'+slot.slice(0,10)+'T23:17:00Z';
  const page = await api('workflows/'+file+'/runs?branch=main&created='+encodeURIComponent(range)+'&per_page=100');
  const rows = completePage(page,'workflow_runs');
  for (const row of rows) {
    if (!positive(row?.id) || row.head_branch !== 'main' || !validEvents.has(row.event) ||
        row.path !== '.github/workflows/'+file || !(Date.parse(row.created_at) >= Date.parse(since)) ||
        (!waiting.has(row.status) && !['completed','in_progress'].includes(row.status))) throw Error('UNVERIFIED_RUN');
  }
  return rows;
}

async function priorAttempt(rows, id, prefix, api) {
  for (const row of rows) {
    if (row.id === id || !['completed','in_progress'].includes(row.status)) continue;
    const jobs = completePage(await api('runs/'+row.id+'/jobs?filter=all&per_page=100'),'jobs');
    const latest = name => jobs.filter(job => job.name === prefix+name && job.conclusion !== 'skipped')
      .sort((a,b)=>(b.run_attempt??0)-(a.run_attempt??0))[0];
    const collect = latest('collect');
    if (!collect) continue;
    const failed = job => job?.conclusion && job.conclusion !== 'success';
    if (failed(collect) || failed(latest('retry_population / collect'))) return 'COLLECTION_FAILED';
    const verify = latest('verify_airport_home');
    if (failed(verify) || (!verify && row.status==='completed' && collect.conclusion==='success')) return 'VERIFY_FAILED';
    return prefix ? 'RECOVERY_PRESENT' : 'PRESENT';
  }
  return null;
}

export async function watchDailyRun(ticket, now, api, id) {
  const age = now.valueOf() - Date.parse(ticket);
  const slot = serviceSlot(now);
  if (!slot || !['21:22','22:22','22:52'].some(t => ticket === slot.slice(0,10)+'T'+t+'Z') ||
      !(age >= 0 && age < 25 * minute)) return 'INVALID_TICKET';
  const runs = await runsSince(slot,api);
  if (runs.length) {
    if (runs.every(r => waiting.has(r.status) && now.valueOf() - Date.parse(r.created_at) >= 25 * minute)) {
      return 'START_UNCONFIRMED';
    }
    // A finished workflow can contain a skipped collector or only a failed
    // publication check. Neither authorizes a replay against the provider.
    if (runs.every(r=>r.status==='completed') && positive(id)) {
      const native = await priorAttempt(runs,id,'',api);
      if (native) return native;
      const parents = await runsSince(slot,api,'collect-realtime.yml');
      return await priorAttempt(parents,id,'recover_missing_daily / ',api) ?? 'START_UNCONFIRMED';
    }
    return 'PRESENT';
  }
  const realtime = await runsSince(slot,api,'collect-realtime.yml');
  if (!realtime.some(row=>row.id===id && row.event==='workflow_dispatch')) throw Error('UNKNOWN_WATCH');
  return await priorAttempt(realtime,id,'recover_missing_daily / ',api) ?? 'MISSING';
}

async function dailyAdmission({id,event,ticket,now}, api) {
  if (!positive(id) || !validEvents.has(event)) throw Error('INVALID_CONTEXT');
  if (event === 'workflow_dispatch' && ticket) {
    return watchDailyRun(ticket,now,api,id);
  }
  // A manual request may remain queued until AFTER a newer scheduled run.
  // Pre-06:07 manual work has its own window beginning at KST midnight.
  const slot = serviceSlot(now) ?? (event === 'workflow_dispatch' ? now.toISOString().slice(0,10)+'T15:00Z' : null);
  if (!slot || ticket) return 'OUTSIDE_SLOT';
  const rows = await runsSince(slot,api);
  if (!rows.some(r => r.id === id && r.event === event)) throw Error('CURRENT_RUN_UNKNOWN');
  // The workflow-level lock covers admission AND all workers. Queued records
  // can be stale even for days. Only real, non-skipped jobs prove an attempt.
  const prior = await priorAttempt(rows,id,'',api);
  if (prior) return prior;
  if (now.valueOf() < Date.parse(slot.slice(0,10)+'T21:22Z')) return 'MISSING';
  return await priorAttempt(await runsSince(slot,api,'collect-realtime.yml'),id,'recover_missing_daily / ',api) ?? 'MISSING';
}

export async function decideDailyRun(context,api) {
  return await dailyAdmission(context,api) === 'MISSING';
}

async function report(env,slot,status,key) {
  const allowed = status==='MISSING';
  const recheck = status==='VERIFY_FAILED';
  const event = key==='missing' ? 'DAILY_RUN_CHECK' : 'DAILY_RUN_ADMISSION';
  console.log(JSON.stringify({event,slot,status,[key]:allowed,recheck}));
  await appendFile(env.GITHUB_OUTPUT,key+'='+allowed+'\nrecheck='+recheck+'\n');
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY,
    'Daily '+slot+' — '+status+' / '+key+'='+allowed+(recheck?' / rechecking public airport data only':'')+'\n');
  if (status==='COLLECTION_FAILED') {
    console.error('::error title=Daily schedule::Prior collection failed. No duplicate provider requests.');
    process.exitCode=1;
  } else if (!['PRESENT','RECOVERY_PRESENT'].includes(status) && !(key==='admitted' && allowed)) {
    console.warn('::warning title=Daily schedule::'+status);
  }
}

async function main(env) {
  if (env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== 'refs/heads/main' || !env.GH_TOKEN) throw Error();
  const api = async path => {
    const response = await fetch('https://api.github.com/repos/'+repo+'/actions/'+path,{
      redirect:'error', signal:AbortSignal.timeout(12_000),
      headers:{authorization:'Bearer '+env.GH_TOKEN,accept:'application/vnd.github+json'},
    });
    if (!response.ok) throw Error();
    return response.json();
  };
  const now = new Date();
  if (process.argv[2] === 'watch' && env.GITHUB_RUN_ATTEMPT === '1' && env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    const status = await watchDailyRun(env.DAILY_WATCH_UTC,now,api,Number(env.GITHUB_RUN_ID));
    return report(env,serviceSlot(now),status,'missing');
  }
  if (process.argv[2] !== 'admit') throw Error();
  if (env.GITHUB_WORKFLOW === 'Collect Realtime Signals' && !env.DAILY_WATCH_UTC) throw Error();
  // The new run may take a moment to appear in GitHub's list. Retry the
  // read-only admission check once, never a dispatch or a collection step.
  const decide = () => dailyAdmission({id:Number(env.GITHUB_RUN_ID),event:env.GITHUB_EVENT_NAME,
    ticket:env.DAILY_WATCH_UTC,now:new Date()},api);
  const status = await decide().catch(async () => {
    await new Promise(resolve => setTimeout(resolve, 5000));
    return decide();
  });
  await report(env,serviceSlot(now),status,'admitted');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.env).catch(() => {
    console.error('::error title=Daily schedule::DAILY_EVIDENCE_UNVERIFIED');
    process.exitCode = 1;
  });
}
