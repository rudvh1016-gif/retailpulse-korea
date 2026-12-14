import { appendFile } from 'node:fs/promises';
import { historyStores, verifiedInventory, type HistoryRole } from '../lib/d1-free-reserve';
import { maintenanceLimits } from '../lib/d1-maintenance-guard';
import { checkHistoryStore, historyMode, distributePartition, placement, type Partition } from '../lib/history-distribution';
import { scheduledWeatherDay, historyBudget, storeDay, readHistory, historyDate } from '../lib/d1-history';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { accountUsage, fetchOnce, recoveryBookmark } from './d1-maintenance';
import { resolveProductionDatabaseConfig } from './production-database';
import { reportProductionD1StorageHeadroom } from './report-d1-storage-headroom';

async function report(record: object) {
  const text = JSON.stringify(record);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, '`' + text + '`\n\n');
}

async function distribute() {
  const day = new Date().toISOString().slice(0, 10);
  if (process.env.GITHUB_REF !== 'refs/heads/main') throw Error('HISTORY_MAIN_ONLY');
  const { copy:apply, retireWeather } = historyMode(process.env.GITHUB_EVENT_NAME,process.env.HISTORY_OPERATION);
  const config = resolveProductionDatabaseConfig('production');
  const overflow = resolveProductionDatabaseConfig('production','A4_OVERFLOW_DB');
  const { accountId, databaseId, apiToken } = config;
  const usage = await accountUsage(day, config);
  await report({ day, apply, retireWeather, usage });
  if (!usage) throw Error('HISTORY_USAGE_UNAVAILABLE');
  const response = await fetchOnce('https://api.cloudflare.com/client/v4/accounts/' + accountId + '/d1/database?per_page=100',
    { headers: { authorization: 'Bearer ' + apiToken } });
  const { list, used } = verifiedInventory(await response.json(), databaseId, overflow.databaseId);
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
  let archiveWrites = 0;
  for (const {role, db} of archives) {
    const date = historyDate(role, day);
    const candidate = role === 'weather' && retireWeather ? await scheduledWeatherDay(primary,db,day) : null;
    if (apply && (role !== 'weather' || candidate)) {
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
  // The manual command never obtains a bookmark or mutates primary. With no
  // grant, the exact same queries independently compare the committed values.
  const grant = apply ? { usage, accountBytes:used, archiveWrites, utcDay:day } : undefined;
  for (const name of Object.keys(placement) as Partition[]) {
    const target = archives.find(a => a.role === placement[name])!;
    const { status, key } = await distributePartition(primary,target.db,name,day,grant);
    await report({ name, key, status });
    if (status === 'CORRECTION_REVIEW') console.warn('::warning title=History correction::' + name);
  }
  const source = primary.usageSnapshot();
  const writes = archives.reduce((n,a) => n + a.db.usageSnapshot().rowsWritten,0);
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
