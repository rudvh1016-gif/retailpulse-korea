// Independent receipt check. Only read bounded Actions metadata and the storage job's log.
// Never re-run maintenance, call a provider, access D1, or forward raw logs to the operator.
import { execFile } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const repo = 'rudvh1016-gif/retailpulse-korea';
const dayMs = 86_400_000;
const positive = n => Number.isSafeInteger(n) && n > 0;
const count = n => Number.isSafeInteger(n) && n >= 0;
const primary = measures => measures?.find(row => row.binding === 'DB')?.usedBytes;

// Allow the 00:37 ticket its entire 90-minute start window and a 12-minute job.
// A second existing slot covers scheduling delays. A missed day is rechecked tomorrow.
export function periodicSlot(now) {
  return [2,12].includes(now.getUTCHours()) && now.getUTCMinutes() >= 30 && now.getUTCMinutes() < 45;
}

export function seoulIssues(e) {
  const issues = [];
  const start = primary(e.before), end = primary(e.after);
  const rows = e.result?.deleted, writes = e.result?.rowsWritten;
  const done = e.reason === 'COMPLETE' && e.remaining?.length === 0 && rows === 0;
  if (!Array.isArray(e.remaining) || e.remaining.some(row => !row?.table || !positive(row.sampledRows)) ||
      new Set(e.remaining.map(row => row.table)).size !== e.remaining.length) issues.push('INVENTORY_UNKNOWN');
  if (!done && (!positive(rows) || e.reason !== 'PROCESSED')) {
    const known = ['CLEANUP_DISABLED','ACCOUNT_READ_RESERVE','ACCOUNT_WRITE_RESERVE','ACCOUNT_USAGE_UNAVAILABLE',
      'INSUFFICIENT_BATCH_BUDGET','ALREADY_PROCESSED','SEOUL_ACTIVE'];
    issues.push(known.includes(e.reason) ? e.reason : 'SEOUL_NO_PROGRESS');
  }
  if (!count(writes) || !count(rows) || !count(e.allowance) || writes < rows ||
      writes > e.allowance || e.allowance > 40_000) issues.push('WRITE_BUDGET_UNVERIFIED');
  if (positive(rows) && (!count(e.usage?.rowsRead) || !count(e.usage?.rowsWritten) ||
      e.usage.rowsRead > 3_500_000 || e.usage.rowsWritten + e.allowance > 70_000)) {
    issues.push('ACCOUNT_RESERVE_UNVERIFIED');
  }
  if (!positive(start) || !positive(end)) issues.push('HEADROOM_UNKNOWN');
  else if (positive(rows) && end >= start) issues.push('PHYSICAL_RELEASE_UNCONFIRMED');
  if (end >= 475_000_000) issues.push('PRIMARY_EMERGENCY');
  return issues;
}

// A first successful claim can mask a missing or skipped second pass in
// the aggregate. Verify each existing log receipt without any extra D1 read.
function verifiedPasses(e, passes) {
  if (!positive(e.result?.deleted)) return passes.length === 0;
  if (!passes.length || passes.length > 2) return false;
  if (e.remaining?.length && e.allowance > 8016 && passes.length !== 2) return false;
  let deleted = 0, writes = 0;
  for (const [index, pass] of passes.entries()) {
    const cap = index === 0 ? Math.min(8000,e.allowance) : Math.min(32000,e.allowance-8000);
    if (pass.slot !== (index === 0 ? 'primary' : 'additional') || pass.cap !== cap ||
        pass.status !== 'PROCESSED' || !positive(pass.deleted) || !positive(pass.rowsWritten) ||
        pass.rowsWritten <= pass.deleted || pass.rowsWritten > cap) return false;
    deleted += pass.deleted;
    writes += pass.rowsWritten;
  }
  return deleted === e.result.deleted && writes === e.result.rowsWritten;
}

export function evaluateReceipt(day, log) {
  const records = [];
  for (const line of log.split(/\r?\n/)) {
    const json = line.replace(/^\S+Z\s+/, '');
    if (!json.startsWith('{')) continue;
    try { records.push(JSON.parse(json)); } catch { /* only well-formed receipts count */ }
  }
  const summaries = records.filter(x => x.event === 'SEOUL_CLEANUP_SUMMARY');
  if (summaries.length !== 1 || summaries[0].utcDay !== day) return {day, issues:['SEOUL_RECEIPT_UNVERIFIED']};
  const e = summaries[0], issues = seoulIssues(e);
  const passes = records.filter(x => ['primary','additional'].includes(x.slot));
  if (!verifiedPasses(e,passes)) issues.push('SEOUL_PASSES_UNVERIFIED');
  if (!records.some(x => x.day === day && x.apply === true) || !records.some(x => x.archiveBudgetVerified === true)) {
    issues.push('ARCHIVE_UNVERIFIED');
  }
  for (const role of ['flights','passengerForecast','weather']) {
    const status = records.find(x => x.role === role && x.status);
    if (role === 'weather' && status?.status === 'NO_ELIGIBLE_DAY_OR_ALREADY_CLAIMED') continue;
    if (!positive(status?.n) || !['VERIFIED','ALREADY_VERIFIED','MOVED'].includes(status.status) ||
        (status.status === 'MOVED' && status.moved !== status.n)) issues.push(role + '_UNVERIFIED');
  }
  if (records.some(x => ['DEFERRED_ACCOUNT_RESERVE','DEFERRED_STORAGE_RESERVE','DEFERRED_REHEARSAL_BUDGET'].includes(x.status))) {
    issues.push('ARCHIVE_DEFERRED');
  }
  if (records.some(x => x.status === 'CORRECTION_REVIEW' || (x.event === 'ARCHIVE_READER_REHEARSAL' &&
    !x.status && [x.flights,x.passengerForecast].some(r => !positive(r?.matched) || r.missing || r.changed)))) {
    issues.push('ARCHIVE_DRIFT');
  }
  if (records.some(x => x.event === 'AIRPORT_ARCHIVE_COVERAGE_BEFORE' &&
    (!positive(x.sourceDays) || x.receiptOnlyDays || x.missingDays > 1))) issues.push('ARCHIVE_COVERAGE_GAP');
  if (records.some(x => x.event === 'CONGESTION_HISTORY' &&
      !['NO_BACKLOG','COPIED','MATCH','MOVED'].includes(x.status))) issues.push('CONGESTION_REVIEW');
  // The verified archive stores stop at 420 MB, below the per-database ceiling.
  const stores = records.find(x => x.event === 'STORAGE_SPLIT')?.stores;
  if (stores?.some(s => ['flights','passengerForecast','weather'].includes(s.role) && s.listedBytes >= 400_000_000)) {
    issues.push('ARCHIVE_NEAR_STOP');
  }
  const start = primary(e.before), end = primary(e.after);
  return {
    day, issues, usedBytes:positive(end) ? end : null, freeBytes:positive(end) ? 500_000_000-end : null,
    releasedBytes:positive(start) && positive(end) ? start-end : null,
    deleted:count(e.result?.deleted) ? e.result.deleted : null, writes:count(e.result?.rowsWritten) ? e.result.rowsWritten : null,
    remainingTables:Array.isArray(e.remaining) ? e.remaining.length : null,
  };
}

export async function observeDay(day, get) {
  try {
    const range = encodeURIComponent(day+'T00:37:00Z..'+day+'T02:07:00Z');
    const runs = JSON.parse(await get('workflows/collect-realtime.yml/runs?branch=main&event=workflow_dispatch&created='+range+'&per_page=10'));
    if (runs.total_count > 10 || runs.workflow_runs.length > 10) throw Error();
    const jobs = (await Promise.all(runs.workflow_runs.map(async run => {
      if (!positive(run.id)) throw Error();
      return JSON.parse(await get('runs/'+run.id+'/attempts/1/jobs?per_page=50')).jobs;
    }))).flat().filter(j => j.name === 'daily_storage' && j.conclusion !== 'skipped');
    if (jobs.length !== 1) return {day,issues:[jobs.length ? 'DUPLICATE_JOB' : 'MISSING_JOB']};
    const job = jobs[0];
    if (job.conclusion !== 'success' || !positive(job.id)) return {day, issues:['JOB_INCOMPLETE']};
    return evaluateReceipt(day, await get('jobs/'+job.id+'/logs'));
  } catch { return {day, issues:['GITHUB_EVIDENCE_UNAVAILABLE']}; }
}

export function projection(current, weekAgo) {
  if (!positive(current.usedBytes) || !positive(weekAgo.usedBytes) ||
      Date.parse(current.day)-Date.parse(weekAgo.day) !== 7*dayMs) return null;
  const delta = current.usedBytes-weekAgo.usedBytes;
  return {basis:'INTERNAL_ESTIMATE',netBytes7d:delta,
    daysTo95:current.usedBytes >= 475_000_000 ? 0 : delta > 0 ? Math.floor((475_000_000-current.usedBytes)*7/delta) : null};
}

async function main() {
  const periodic = process.argv[2] === '--periodic';
  const now = new Date();
  if (periodic && !periodicSlot(now)) return;
  const day = (!periodic && process.argv[2]) || now.toISOString().slice(0,10);
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || new Date(day).toISOString().slice(0,10) !== day) throw Error();
  const signal = AbortSignal.timeout(25_000);
  const get = async path => (await promisify(execFile)('gh',['api','repos/'+repo+'/actions/'+path],
    {signal,timeout:10_000,maxBuffer:2_000_000})).stdout;
  const results = [];
  for (const offset of [0,1,7]) {
    results.push(await observeDay(new Date(Date.parse(day)-offset*dayMs).toISOString().slice(0,10),get));
  }
  const [current,yesterday,weekAgo] = results;
  const trend = projection(current,weekAgo);
  const warnings = [current,yesterday].flatMap(r => r.issues.map(issue => r.day+' '+issue));
  if (!trend) warnings.push('WEEKLY_TREND_UNKNOWN');
  else if (trend.daysTo95 !== null && trend.daysTo95 <= 30) warnings.push('PRIMARY_95_WITHIN_30_DAYS');
  console.log(JSON.stringify({event:'DAILY_STORAGE_CHECK',current,yesterday,trend,warnings}));
  for (const warning of warnings) console.warn('::warning title=Daily storage::'+warning);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const mb = n => n == null ? '미확인' : (n/1e6).toFixed(2)+'MB';
    await appendFile(process.env.GITHUB_STEP_SUMMARY, [
      '\n### 저장공간 자동 점검 · '+day,
      '운영 DB 잔여 '+mb(current.freeBytes)+' · 서울 정리로 확보한 공간 '+mb(current.releasedBytes),
      '최근 7일 순증감 '+mb(trend?.netBytes7d)+' · 95% 도달 추정 '+(trend?.daysTo95 == null ? '산출 보류' : trend.daysTo95+'일'),
      ...warnings.map(w => '- '+w), '',
    ].join('\n\n'));
  }
  if (warnings.length && !periodic) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.warn('::warning title=Daily storage::MONITOR_UNAVAILABLE');
    if (process.argv[2] !== '--periodic') process.exitCode = 2;
  });
}
