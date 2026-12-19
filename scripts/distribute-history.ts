import { extraRolePlan } from '../lib/d1-additional-policy';
import { runAdditionalRoles } from '../lib/d1-additional-run';
import { appendFile } from 'node:fs/promises';
import { historyStores, verifiedInventory, type HistoryRole } from '../lib/d1-free-reserve';
import { archiveLimit, archiveMargin, maintenanceLimits, storageSplit } from '../lib/d1-maintenance-guard';
import { coverageDates, checkHistoryStore, historyMode, distributePartition, placement, type Partition } from '../lib/history-distribution';
import { scheduledWeatherDay, historyBudget, storeDay, readHistory, historyDate } from '../lib/d1-history';
import { shiftKstDay } from '../lib/kst';
import { storageSummary } from './d1-storage-summary';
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
  const extra = extraRolePlan(process.env,automatic);
  const { copy, retireWeather } = extra?.manual ? {copy:false, retireWeather:false} : historyMode(process.env.GITHUB_EVENT_NAME, process.env.HISTORY_OPERATION, automatic);
  const apply = copy || retireWeather;
  const weatherOnly = retireWeather && !copy;
  const config = resolveProductionDatabaseConfig('production');
  const overflow = resolveProductionDatabaseConfig('production','A4_OVERFLOW_DB');
  const { accountId, databaseId, apiToken } = config;
  const usage = await accountUsage(day, config);
  await report({ day, apply:apply||!!extra?.apply, extraApply:!!extra?.apply, copy, retireWeather, usage });
  if (!usage) throw Error('HISTORY_USAGE_UNAVAILABLE');
  const response = await fetchOnce('https://api.cloudflare.com/client/v4/accounts/' + accountId + '/d1/database?per_page=100',
    { headers: { authorization: 'Bearer ' + apiToken } });
  const inventory = verifiedInventory(await response.json(), databaseId, overflow.databaseId);
  const { list, used } = inventory;
  const split = storageSplit(inventory, databaseId, overflow.databaseId);
  console.log(JSON.stringify(split));
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, storageSummary(split));
  for (const store of split.stores) {
    if (store.level !== 'NORMAL' || store.archiveStop) {
      console.warn(`::warning title=D1 ${store.role}::${store.level}, ${store.remainingBytes} bytes left, archive stop: ${store.archiveStop}`);
    }
  }
  if (split.belowArchiveReserve) console.warn('::warning title=D1 history::Less than 1 GB under archive limits');
  if (split.unassignedLevel !== 'NORMAL') console.warn('::warning title=D1 unassigned::' + split.unassignedLevel);
  const limits = maintenanceLimits(usage, used);
  await report({ limits, used });
  for (const resource of ['reads','writes','storage'] as const) {
    if (limits[resource] !== 'NORMAL') console.warn('::warning title=D1 ' + resource + '::' + limits[resource]);
  }
  const database = (id: string) => new CloudflareD1RestDatabase(accountId,id,apiToken,fetchOnce);
  async function applyExtra(priorReads=0,priorWrites=0) {
    if (!extra || !usage) throw Error('HISTORY_INVALID_OPERATION');
    const result=await runAdditionalRoles({inventory,primary:databaseId,overflow:overflow.databaseId,
      utcDay:day,approvedPin:extra.approvedPin,database,automatic,apply:extra.apply,
      rowsRead:usage.rowsRead+priorReads,rowsWritten:usage.rowsWritten+priorWrites});
    await report({event:'ADDITIONAL_D1_ROLES',...result});
    if (extra.apply && result.status!=='COMPLETE') {
      if (extra.manual) throw Error('HISTORY_ADDITIONAL_INCOMPLETE');
      console.warn('::warning title=D1 additional::'+result.status);
    }
    return result.usage;
  }
  // This route cannot fall through to ordinary archive or weather writes.
  if (extra?.manual) { await applyExtra(); return; }
  if (!historyBudget(usage)) return report({ status: 'DEFERRED_ACCOUNT_RESERVE' });
  if (apply && !limits.allowCopies) return report({status:'DEFERRED_STORAGE_RESERVE'});
  const primary = database(databaseId);
  const archives = (Object.keys(historyStores) as HistoryRole[]).map(role => {
    const entry = list.find(e => e.name === historyStores[role]);
    if (!entry || (apply && entry.file_size + archiveMargin >= archiveLimit)) throw Error('HISTORY_STORE_UNAVAILABLE');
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
      await report(await storeDay(primary, db, role, day, bookmark, 39_500 - usage.rowsWritten, candidate ?? undefined));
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
  let additionalWrites=0;
  if (extra && grant) {
    const primaryUsage=primary.usageSnapshot();
    const reads=archives.reduce((n,a)=>n+a.db.usageSnapshot().rowsRead,primaryUsage.rowsRead);
    if (Date.now()-startedAt>120000 || archiveWrites>340) {
      await report({event:'ADDITIONAL_D1_ROLES',status:'DEFERRED_RUN_BUDGET'});
    } else {
      const extraUsage=await applyExtra(reads,archiveWrites+primaryUsage.rowsWritten);
      grant.archiveWrites+=extraUsage.rowsWritten;
      grant.remainingBytes-=extraUsage.reservedBytes;
      additionalWrites=extraUsage.rowsWritten;
      if (grant.archiveWrites>500 || grant.remainingBytes<0) throw Error('HISTORY_BUDGET');
    }
  }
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
  older: for (const cursor of earlier) {
    for (const name of roles) {
      if (name === 'official') continue;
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
  if (!apply) {
    const parity = await rehearseReaders(primary,readers,[day,...earlier]);
    await report({event:'ARCHIVE_READER_REHEARSAL',...parity});
    if (parity.flights.changed || parity.passengerForecast.changed) {
      console.warn('::warning title=History correction::Keep original readers');
    }
  }
  const source = primary.usageSnapshot();
  const writes = additionalWrites + archives.reduce((n,a) => n + a.db.usageSnapshot().rowsWritten,0);
  if (source.unmeasuredStatements || (!retireWeather && source.rowsWritten) ||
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
