import { appendFile } from 'node:fs/promises';
import { historyStores, verifiedInventory, type HistoryRole } from '../lib/d1-free-reserve';
import { maintenanceLimits } from '../lib/d1-maintenance-guard';
import { historyBudget, storeDay, readHistory, historyDate } from '../lib/d1-history';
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
  const apply = process.env.HISTORY_OPERATION === 'distribute';
  if (process.env.GITHUB_REF !== 'refs/heads/main' ||
      !['schedule', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME ?? '')) throw Error('HISTORY_MAIN_ONLY');
  const config = resolveProductionDatabaseConfig('production');
  const overflow = resolveProductionDatabaseConfig('production','A4_OVERFLOW_DB');
  const { accountId, databaseId, apiToken } = config;
  const usage = await accountUsage(day, config);
  await report({ day, apply, usage });
  if (!usage) throw Error('HISTORY_USAGE_UNAVAILABLE');
  if (apply && !historyBudget(usage)) return report({ status: 'DEFERRED_ACCOUNT_RESERVE' });
  const response = await fetchOnce('https://api.cloudflare.com/client/v4/accounts/' + accountId + '/d1/database?per_page=100',
    { headers: { authorization: 'Bearer ' + apiToken } });
  const { list, used } = verifiedInventory(await response.json(), databaseId, overflow.databaseId);
  const limits = maintenanceLimits(usage, used);
  await report({ limits, used });
  if (apply && !limits.allowCopies) return report({status:'DEFERRED_STORAGE_RESERVE'});
  const database = (id: string) => new CloudflareD1RestDatabase(accountId,id,apiToken,fetchOnce);
  const primary = database(databaseId);
  const archives = (Object.keys(historyStores) as HistoryRole[]).map(role => {
    const entry = list.find(e => e.name === historyStores[role]);
    if (!entry || (apply && entry.file_size >= 420_000_000)) throw Error('HISTORY_STORE_UNAVAILABLE');
    return { role, db: database(entry.uuid) };
  });
  await reportProductionD1StorageHeadroom();
  let archiveWrites = 0;
  for (const {role, db} of archives) {
    const date = historyDate(role, day);
    if (apply) {
      const bookmark = role === 'weather' ? await recoveryBookmark(config) : undefined;
      const now = new Date().toISOString();
      if (!now.startsWith(day) || now.slice(11,16) >= '23:55') throw Error('HISTORY_BILLING_DAY_CHANGED');
      await report(await storeDay(primary, db, role, day, bookmark, 39_500 - usage.rowsWritten));
    } else {
      const exists = await db.prepare("SELECT 1 FROM sqlite_master WHERE name='airport_history_v1' AND type='table'").all();
      if (!exists.success) throw Error('HISTORY_READ_FAILED');
      const result = exists.results.length ? await readHistory(db,role,date) : null;
      await report({ role, day: date, n: result?.count ?? 0, status: result ? 'DIGEST_VERIFIED' : 'NO_RECEIPT' });
    }
    const archive = db.usageSnapshot();
    const source = primary.usageSnapshot();
    archiveWrites += archive.rowsWritten;
    await report({ role, archive, cumulativeSource: source });
    if (archive.unmeasuredStatements || source.unmeasuredStatements || archiveWrites > 500 ||
        source.rowsWritten > 12000 || source.rowsRead > 100000) throw Error('HISTORY_BUDGET');
  }
  if (apply) await reportProductionD1StorageHeadroom();
}
try {
  await distribute();
} catch (error) {
  console.error(error instanceof Error && /^HISTORY_[A-Z_]+$/.test(error.message) ? error.message : 'HISTORY_UNVERIFIED');
  process.exitCode = 1;
}
