import { recheckAfterMaintenance } from './recheck-daily';
import { appendFile } from 'node:fs/promises';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { applySeoulCleanup, cleanupSlots, planSeoulCleanup, seoulCleanupSkipReason, seoulDailyAllowance } from '../lib/retired-seoul-cleanup';
import { SEOUL_ENABLED } from '../lib/product-scope';
import { reportProductionD1StorageHeadroom } from './report-d1-storage-headroom';
import { seoulCleanupSummary } from './retired-seoul-cleanup-summary';
import { resolveProductionDatabaseConfig } from './production-database';
import { dailyMaintenance, fetchOnce, accountUsage, recoveryBookmark } from './d1-maintenance';

const utcDay = new Date().toISOString().slice(0, 10);
const evidence: Parameters<typeof seoulCleanupSummary>[0] = { utcDay, reason: 'SEOUL_CLEANUP_UNVERIFIED' };
try {
  const automatic = dailyMaintenance(process.env);
  const config = resolveProductionDatabaseConfig('production');
  const db = new CloudflareD1RestDatabase(config.accountId, config.databaseId, config.apiToken, fetchOnce);
  const usage = evidence.usage = await accountUsage(utcDay, config);
  const requested = automatic ||
    (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' && process.env.SEOUL_MAINTENANCE === 'apply');
  const gates = { retired: !SEOUL_ENABLED, enabled: process.env.RPK_RETIRED_SEOUL_CLEANUP === 'true',
    scheduled: requested && process.env.GITHUB_REF === 'refs/heads/main', usage };
  const allowance = evidence.allowance = gates.retired && gates.enabled && gates.scheduled ? seoulDailyAllowance(usage) : 0;
  evidence.before = await reportProductionD1StorageHeadroom();
  if (allowance && evidence.before.some(row => !row.usedBytes || row.usedBytes > 500_000_000)) {
    throw Error('SEOUL_STORAGE_UNVERIFIED');
  }
  const total = { deleted: 0, rowsWritten: 0 };
  evidence.reason = seoulCleanupSkipReason(gates);
  const checkpoint = async () => {
    const bookmark = await recoveryBookmark(config);
    const now = new Date().toISOString();
    if (!now.startsWith(utcDay) || now.slice(11, 16) >= '23:59') throw Error('SEOUL_BILLING_DAY_CHANGED');
    return bookmark;
  };
  const scheduled = automatic
    ? { usage: () => accountUsage(utcDay, config), bookmark: checkpoint } : undefined;
  // Reserve the full primary slot against the same usage sample even if a
  // previous job claimed it. Re-plan on current rowids after each commit.
  for (const slot of ['primary', 'additional'] as const) {
    const cap = Math.min(cleanupSlots[slot], allowance - (slot === 'additional' ? cleanupSlots.primary : 0));
    if (cap <= 16) break;
    if (db.usageSnapshot().unmeasuredStatements || db.usageSnapshot().rowsRead > 100_000) {
      throw Error('SEOUL_INVENTORY_BUDGET');
    }
    const { plans } = await planSeoulCleanup(db, cap);
    if (!plans.length) break;
    // Never present a partial total as the final result after an ambiguous response.
    delete evidence.result;
    const result = await applySeoulCleanup(db, utcDay, process.env.GITHUB_RUN_ID ?? 'scheduled',
      await checkpoint(), plans, cap, slot, scheduled);
    console.log(JSON.stringify({ slot, cap, ...result }));
    total.deleted += result.deleted;
    total.rowsWritten += result.rowsWritten;
    if (evidence.reason !== 'PROCESSED') evidence.reason = result.status;
    evidence.result = total;
  }
  evidence.result = total;
  if (allowance) evidence.after = await reportProductionD1StorageHeadroom();
  try {
    const { inventory } = await planSeoulCleanup(db, 0);
    evidence.remaining = inventory;
    if (!inventory.length && !total.deleted) evidence.reason = 'COMPLETE';
  } catch (error) {
    if (!total.deleted) throw error;
    console.warn('::warning title=Seoul cleanup evidence::Post-run inventory unavailable');
  }
  if (requested && gates.enabled && !usage) throw Error('SEOUL_ACCOUNT_USAGE_UNAVAILABLE');
  // Follow up only after a successful automatic pass. Never retry maintenance
  // or turn a manual inventory into a write to the incident ledger.
  if (automatic && usage) {
    try {
      const dailyRecheck = await recheckAfterMaintenance(db as unknown as D1Database, process.env,
        db.usageSnapshot(), () => accountUsage(utcDay, config));
      console.log(JSON.stringify({ dailyRecheck }));
      if (process.env.GITHUB_STEP_SUMMARY) {
        await appendFile(process.env.GITHUB_STEP_SUMMARY,
          '\n### Daily incident verification\n\n`' + JSON.stringify(dailyRecheck) + '`\n');
      }
    } catch {
      console.warn('::warning title=Daily incident verification::RECHECK_UNVERIFIED');
    }
  }
} catch (error) {
  const reason = error instanceof Error && /^SEOUL_[A-Z_]+$/.test(error.message) ? error.message : 'SEOUL_CLEANUP_UNVERIFIED';
  console.error(JSON.stringify({ status: 'STOPPED', reason }));
  evidence.reason = reason;
  process.exitCode = 1;
} finally {
  console.log(JSON.stringify({ event: 'SEOUL_CLEANUP_SUMMARY', ...evidence }));
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, seoulCleanupSummary(evidence));
}
