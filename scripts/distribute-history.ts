import { appendFile } from 'node:fs/promises';
import { historyStores, verifiedInventory, type HistoryRole } from '../lib/d1-free-reserve';
import { maintenanceLimits } from '../lib/d1-maintenance-guard';
import { airportCoverage, coverageDates, checkHistoryStore, historyMode, distributePartition, placement, type Partition } from '../lib/history-distribution';
import { scheduledWeatherDay, historyBudget, storeDay, readHistory, historyDate } from '../lib/d1-history';
import { shiftKstDay } from '../lib/kst';
import { distributeCongestion } from '../lib/legacy-congestion-history';
import { rehearseReaders } from './rehearse-history-readers';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { dailyMaintenance, accountUsage, fetchOnce, recoveryBookmark } from './d1-maintenance';
import { resolveProductionDatabaseConfig } from './production-database';
import { reportProductionD1StorageHeadroom } from './report-d1-storage-headroom';

async function report(record: object) {
  const text = JSON.stringify(record);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, '`' + text + '`\n\n');
}

async function distribute() {
  const startedAt = Date.now();
  const day = new Date().toISOString().slice(0, 10);
  if (process.env.GITHUB_REF !== 'refs/heads/main') throw Error('HISTORY_MAIN_ONLY');
  const automatic = dailyMaintenance(process.env, startedAt);
  const { copy, retireWeather } = historyMode(process.env.GITHUB_EVENT_NAME, process.env.HISTORY_OPERATION, automatic);
  const apply = copy || retireWeather;
  const weatherOnly = retireWeather && !copy;
  const config = resolveProductionDatabaseConfig('production');
  const overflow = resolveProductionDatabaseConfig('production','A4_OVERFLOW_DB');
  const { accountId, databaseId, apiToken } = config;
  const usage = await accountUsage(day, config);
  await report({ day, apply, copy, retireWeather, usage });
  if (!usage) throw Error('HISTORY_USAGE_UNAVAILABLE');
  const response = await fetchOnce('https://api.cloudflare.com/client/v4/accounts/' + accountId + '/d1/database?per_page=100',
    { headers: { authorization: 'Bearer ' + apiToken } });
  const { list, used } = verifiedInventory(await response.json(), databaseId, overflow.databaseId);
  // Only role totals. Do not access tables or publish identifiers of other projects.
  await report({ event:'STORAGE_SPLIT', databaseCount:list.length, stores:list.flatMap(entry=>{
    const role=entry.uuid===databaseId?'primary':entry.uuid===overflow.databaseId?'congestion':
      (Object.keys(historyStores) as HistoryRole[]).find(k=>historyStores[k]===entry.name);
    return role?[{role,listedBytes:entry.file_size}]:[];
  }) });
  const limits = maintenanceLimits(usage, used);
  await report({ limits, used });
  for (const resource of ['reads','writes','storage'] as const) {
    if (limits[resource] !== 'NORMAL') console.warn('::warning title=D1 ' + resource + '::' + limits[resource]);
  }
  if (!historyBudget(usage)) return report({ status: 'DEFERRED_ACCOUNT_RESERVE' });
  if (apply && !limits.allowCopies) return report({status:'DEFERRED_STORAGE_RESERVE'});
  const database = (id: string) => new CloudflareD1RestDatabase(accountId,id,apiToken,fetchOnce);
  const primary = database(databaseId);
  const archives = (Object.keys(historyStores) as HistoryRole[]).map(role => {
    const entry = list.find(e => e.name === historyStores[role]);
    if (!entry || (apply && entry.file_size + 2_000_000 >= 420_000_000)) throw Error('HISTORY_STORE_UNAVAILABLE');
    return { role, db: database(entry.uuid) };
  });
  const before = await reportProductionD1StorageHeadroom();
  if (apply && before.some(row => !row.usedBytes || row.usedBytes >= 500_000_000)) throw Error('HISTORY_STORAGE_UNKNOWN');
  // Prove all three identities before any setup, write or recovery action.
  for (const {role, db} of archives) await checkHistoryStore(db,role);
  const readers = {
    flights:archives.find(a=>a.role==='flights')!.db,
    passengerForecast:archives.find(a=>a.role==='passengerForecast')!.db,
  };
  const earlier = weatherOnly ? [] : await coverageDates(readers,day);
  const samples={flights:[day],passengerForecast:[day]};
  if (!weatherOnly) {
    for (const role of ['flights','passengerForecast'] as const) {
      const {cursors,...coverage}=await airportCoverage(primary,readers[role],role,day);
      samples[role].push(...cursors);
      await report({event:'AIRPORT_ARCHIVE_COVERAGE_BEFORE',...coverage});
      if (coverage.receiptOnlyDays || coverage.missingDays>1 || !coverage.sourceDays) {
        console.warn('::warning title=Airport history coverage::'+role+' verify source and archive dates');
      }
    }
  }
  let archiveWrites = 0;
  for (const {role, db} of archives) {
    if (weatherOnly && role !== 'weather') continue;
    const date = historyDate(role, day);
    const candidate = role === 'weather' && retireWeather ? await scheduledWeatherDay(primary,db,day) : null;
    if (role === 'weather' && retireWeather && !candidate) {
      await report({ role, moved:0, status:'NO_ELIGIBLE_DAY_OR_ALREADY_CLAIMED' });
    } else if (apply && (role !== 'weather' || candidate)) {
      const bookmark = role === 'weather' ? await recoveryBookmark(config) : undefined;
      const now = new Date().toISOString();
      if (!now.startsWith(day) || now.slice(11,16) >= '23:55') throw Error('HISTORY_BILLING_DAY_CHANGED');
      try {
        await report(await storeDay(primary, db, role, day, bookmark, 39_500 - usage.rowsWritten, candidate ?? undefined));
      } catch(error) {
        if (role==='weather' || !(error instanceof Error) || error.message!=='HISTORY_SOURCE_CHANGED') throw error;
        await report({role,day:date,status:'CORRECTION_REVIEW'});
        console.warn('::warning title=Airport history correction::'+role+' keep primary and original receipt');
      }
    } else {
      const result = await readHistory(db,role,date);
      await report({ role, day: date, n: result?.count ?? 0, status: result ? 'DIGEST_VERIFIED' : 'NO_RECEIPT' });
    }
    const archive = db.usageSnapshot();
    const source = primary.usageSnapshot();
    archiveWrites += archive.rowsWritten;
    await report({ role, archive, cumulativeSource: source });
    if (archive.unmeasuredStatements || source.unmeasuredStatements || archiveWrites > 500 ||
        source.rowsWritten > 12000 || source.rowsRead > 100000) throw Error('HISTORY_BUDGET');
  }
  if (weatherOnly) {
    await reportProductionD1StorageHeadroom();
    return;
  }
  // Allow at most 6 MB (including page slack) in addition to the three
  // daily receipts. Stay inside the original 10 MB account reservation.
  const grant = apply ? { usage, accountBytes:used, archiveWrites, utcDay:day, remainingBytes:6_000_000 } : undefined;
  const copyRole = async (name: Partition, cursor: string) => {
    const target = archives.find(a => a.role === placement[name])!;
    const { status, key } = await distributePartition(primary,target.db,name,cursor,grant);
    await report({ name, key, status });
    if (status === 'CORRECTION_REVIEW' || status.startsWith('DEFERRED')) {
      console.warn('::warning title=History copy::' + name + ' ' + status);
    }
    return status;
  };
  const roles = Object.keys(placement) as Partition[];
  for (const name of roles) await copyRole(name,day);
  // Older data only. A second run on this UTC day checks the same keys.
  // Stop optional work before the existing hard read and write ceilings.
  older: for (const [i,otherCursor] of earlier.entries()) {
    for (const name of roles) {
      if (name === 'official') continue;
      const cursor=name==='flights'||name==='passengerForecast' ? samples[name][i+1] : otherCursor;
      if (!cursor) continue;
      if (Date.now()-startedAt > 165000 || primary.usageSnapshot().rowsRead > 70000 || (grant && grant.archiveWrites > 480)) {
        await report({status:'DEFERRED_BACKFILL_BUDGET'});
        break older;
      }
      if ((await copyRole(name,cursor)).startsWith('DEFERRED')) break older;
    }
  }
  // A preceding complete month, once per window instead of once per day.
  const previous = shiftKstDay(earlier.at(-1)!.slice(0,7)+'-01',-1);
  if (Date.now()-startedAt <= 165000 && primary.usageSnapshot().rowsRead <= 70000 && (!grant || grant.archiveWrites <= 480)) {
    await copyRole('official',previous);
  }
  if (Date.now()-startedAt<=165000 && primary.usageSnapshot().rowsRead<=50000) {
    const parity = await rehearseReaders(primary,readers,samples);
    await report({event:'ARCHIVE_READER_REHEARSAL',...parity});
    if ([parity.flights,parity.passengerForecast].some(r=>r.changed||r.missing||!r.matched)) {
      console.warn('::warning title=History parity::Keep original readers');
    }
  } else {
    await report({event:'ARCHIVE_READER_REHEARSAL',status:'DEFERRED_REHEARSAL_BUDGET'});
    console.warn('::warning title=History parity::Rehearsal deferred for budget');
  }
  // One older A4 date can move only after the copy survived a UTC boundary.
  // Manual dispatches can rehearse or copy but never retire congestion rows.
  const ops=archives.find(a=>a.role==='weather')!.db;
  const initialWrites=archives.reduce((n,a)=>n+a.db.usageSnapshot().rowsWritten,0);
  const pending=primary.usageSnapshot();
  const withinBudget=Date.now()-startedAt<164000 && initialWrites<=480 && pending.rowsWritten<=12000 &&
    (!grant || grant.remainingBytes>=2_000_000) &&
    !pending.unmeasuredStatements && archives.every(a=>!a.db.usageSnapshot().unmeasuredStatements);
  const legacy=withinBudget ? await distributeCongestion(primary,ops,{
    today:day,copy,automatic,usage,now:()=>new Date().toISOString(),
    checkpoint:async()=>{
      if (!dailyMaintenance(process.env)) throw Error('HISTORY_MAINTENANCE_WINDOW');
      return {usage:await accountUsage(day,config),bookmark:await recoveryBookmark(config)};
    },
  }) : {status:'DEFERRED_BUDGET'};
  await report({event:'CONGESTION_HISTORY',...legacy});
  if (!['MOVED','MATCH','NO_BACKLOG','PREVIEW','COPIED'].includes(legacy.status)) {
    console.warn('::warning title=Congestion history::'+legacy.status);
  }
  const source = primary.usageSnapshot();
  if (source.rowsWritten-pending.rowsWritten>10000 || (!automatic && source.rowsWritten!==pending.rowsWritten)) throw Error('HISTORY_BUDGET');
  const writes = archives.reduce((n,a) => n + a.db.usageSnapshot().rowsWritten,0);
  if (source.unmeasuredStatements || source.rowsRead>100000 || (!retireWeather && source.rowsWritten) ||
      archives.some(a => a.db.usageSnapshot().unmeasuredStatements) ||
      writes > 500 || (!apply && writes)) throw Error('HISTORY_BUDGET');
  await report({ primaryUnchanged:source.rowsWritten === 0, archiveBudgetVerified:true });
  if (apply) await reportProductionD1StorageHeadroom();
}
try {
  await distribute();
} catch (error) {
  console.error(error instanceof Error && /^HISTORY_[A-Z_]+$/.test(error.message) ? error.message : 'HISTORY_UNVERIFIED');
  process.exitCode = 1;
}
