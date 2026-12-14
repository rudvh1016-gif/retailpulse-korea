import type { CloudflareD1RestDatabase } from './d1-rest';
import { d1StorageHeadroom } from './storage-inventory';

const retiredAreas = ['myeongdong', 'hongdae', 'seongsu', 'itaewon'] as const;
const scope = [
  { table: 'seoul_context' },
  { table: 'seoul_realtime_forecast' },
  { table: 'seoul_realtime_area' },
  { table: 'seoul_realtime_commercial' },
  { table: 'seoul_commercial_months' },
  { table: 'seoul_estimated_sales' },
  { table: 'seoul_store_dynamics' },
  { table: 'seoul_foreign_presence_dong' },
  { table: 'seoul_foreign_presence_area' },
  { table: 'seoul_foreign_purpose_mobility' },
  { table: 'seoul_foreign_purpose_publications' },
  { table: 'area_data_coverage', areas: retiredAreas },
] as const;

type Db = Pick<CloudflareD1RestDatabase, 'prepare' | 'batch' | 'usageSnapshot'>;
type Usage = { rowsRead: number; rowsWritten: number };
type Plan = { table: (typeof scope)[number]['table']; predicate: string; areas: readonly string[]; maxRowid: number; planned: number; writeBound: number };
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

// Preserve the original UTC claim. A deployment in the middle of a billing
// day may consume only the unused second slot, even if analytics are delayed.
export const cleanupSlots = { primary: 8_000, additional: 32_000 } as const;
type Slot = keyof typeof cleanupSlots;

export function seoulDailyAllowance(usage: Usage | null) {
  if (!usage || !isCount(usage.rowsRead) || !isCount(usage.rowsWritten) || usage.rowsRead > 3_500_000) return 0;
  // Leave at least 30,000 daily writes for collection, analytics lag and indexing.
  // The cleanup itself is capped at 40,000 billable writes, including its ledger.
  return Math.max(0, Math.min(cleanupSlots.primary + cleanupSlots.additional, 70_000 - usage.rowsWritten));
}

export function seoulCleanupSkipReason({ retired, enabled, scheduled, usage }: {
  retired: boolean; enabled: boolean; scheduled: boolean; usage: Usage | null;
}) {
  if (!retired) return 'SEOUL_ACTIVE';
  if (!enabled) return 'CLEANUP_DISABLED';
  if (!scheduled) return 'NOT_SCHEDULED';
  if (!usage || !isCount(usage.rowsRead) || !isCount(usage.rowsWritten)) return 'ACCOUNT_USAGE_UNAVAILABLE';
  if (usage.rowsRead > 3_500_000) return 'ACCOUNT_READ_RESERVE';
  if (usage.rowsWritten >= 70_000) return 'ACCOUNT_WRITE_RESERVE';
  return 'INSUFFICIENT_BATCH_BUDGET';
}

export async function planSeoulCleanup(db: Db, allowance: number) {
  if (!isCount(allowance) || allowance > cleanupSlots.additional) throw Error('SEOUL_INVALID_BUDGET');
  const before = db.usageSnapshot();
  const schema = await db.prepare(
    "SELECT type, name, tbl_name AS tableName, sql FROM sqlite_master WHERE type IN ('table','trigger','index') ORDER BY name",
  ).all<{ type: string; name: string; tableName: string; sql: string | null }>();
  if (!schema.success || !isCount(schema.meta?.rows_read) || schema.meta?.rows_written !== 0) {
    throw Error('SEOUL_SCHEMA_UNVERIFIED');
  }
  // The claim and its pruning are writes too. Reject schema drift here,
  // before any deletion, just as for the retired tables below.
  const ledger = 'retired_seoul_cleanup_days';
  const objects = schema.results.filter(row => row.tableName === ledger);
  if (!objects.some(row => row.type === 'table') || objects.some(row => row.type === 'trigger')
    || objects.filter(row => row.type === 'index').length !== 1
    || schema.results.some(row => row.type === 'table' && /references[\s\S]*retired_seoul_cleanup_days/i.test(row.sql ?? ''))) {
    throw Error('SEOUL_SCOPE_UNVERIFIED');
  }
  const plans: Plan[] = [];
  const inventory: { table: string; sampledRows: number }[] = [];
  // Reserve extra writes for the daily claim and ledger pruning.
  let balance = Math.max(0, allowance - 16);
  for (const target of scope) {
    const table = target.table;
    const definition = schema.results.find(row => row.type === 'table' && row.name === table);
    if (!definition?.sql || /WITHOUT\s+ROWID/i.test(definition.sql)
      || schema.results.some(row => row.type === 'trigger' && row.tableName === table)
      || schema.results.some(row => row.type === 'table' && row.sql?.toLowerCase().includes('references')
        && new RegExp('\\b' + table + '\\b', 'i').test(row.sql.slice(row.sql.toLowerCase().indexOf('references'))))) {
      throw Error('SEOUL_SCOPE_UNVERIFIED');
    }
    const areas = 'areas' in target ? target.areas : [];
    const predicate = areas.length ? `area IN (${areas.map(() => '?').join(',')})` : '1';
    // D1 charges index entries as writes. Count primary/autoindexes too, then
    // add slack per record. Never rely on the logical SQLite change count.
    const perRow = 2 + schema.results.filter(row => row.type === 'index' && row.tableName === table).length;
    const limit = allowance === 0 ? 1 : Math.min(10_000, Math.max(1, Math.floor(balance / perRow)));
    const selected = await db.prepare(`SELECT COUNT(*) AS planned, MAX(id) AS maxRowid FROM (
      SELECT rowid AS id FROM "${table}" WHERE ${predicate} ORDER BY rowid LIMIT ?
    )`).bind(...areas, limit).all<{ planned: number; maxRowid: number | null }>();
    const row = selected.results[0];
    if (!selected.success || !isCount(selected.meta?.rows_read) || selected.meta?.rows_written !== 0
      || !row || !isCount(row.planned) || row.planned > limit
      || (row.planned > 0 && !Number.isSafeInteger(row.maxRowid))) throw Error('SEOUL_INVENTORY_UNVERIFIED');
    const writeBound = row.planned * perRow;
    if (row.planned > 0) inventory.push({ table, sampledRows: row.planned });
    if (row.planned > 0 && writeBound <= balance) {
      plans.push({ table, predicate, areas, maxRowid: row.maxRowid!, planned: row.planned, writeBound });
      balance -= writeBound;
    }
  }
  const measured = db.usageSnapshot();
  if (measured.unmeasuredStatements !== before.unmeasuredStatements
    || measured.rowsWritten !== before.rowsWritten || measured.rowsRead - before.rowsRead > 50_000) {
    throw Error('SEOUL_INVENTORY_BUDGET');
  }
  return { plans, inventory };
}

type ScheduledCheck = {
  usage: () => Promise<Usage | null>;
  bookmark: () => Promise<string>;
};

export async function applySeoulCleanup(db: Db, utcDay: string, runId: string, bookmark: string,
  plans: readonly Plan[], allowance: number, slot: Slot = 'primary', scheduled?: ScheduledCheck) {
  if (!plans.length) return { deleted: 0, rowsWritten: 0, status: 'COMPLETE' };
  const first = await commitBatch(db, utcDay, runId, bookmark, plans, allowance, slot);
  const { deleted, rowsWritten, status } = first;
  const result = { deleted, rowsWritten, status };
  // Only the job that just committed /additional gets one chance to use its
  // remaining allowance. A retry or a previous version's claim is final.
  const storage = d1StorageHeadroom(first.size);
  if (!scheduled || slot !== 'additional' || status !== 'PROCESSED' ||
      storage.level !== 'EMERGENCY' || !storage.remainingBytes ||
      !plans.some(p => p.table === 'seoul_realtime_forecast') ||
      deleted !== plans.reduce((sum, p) => sum + p.planned, 0) || rowsWritten < deleted + 1) return result;
  const measured = db.usageSnapshot();
  if (measured.unmeasuredStatements || measured.rowsRead > 100_000 || measured.rowsWritten < rowsWritten) return result;
  const usage = await scheduled.usage();
  // Count committed writes even if Analytics hasn't seen them. Keep the
  // primary reservation intact, and leave room for weather and history.
  if (!usage || usage.rowsRead + measured.rowsRead > 3_000_000) return result;
  const remaining = Math.min(allowance - rowsWritten,
    seoulDailyAllowance(usage) - cleanupSlots.primary - rowsWritten,
    39_500 - usage.rowsWritten - measured.rowsWritten);
  if (remaining <= 16) return result;
  const next = await planSeoulCleanup(db, remaining);
  const forecast = next.plans.filter(p => p.table === 'seoul_realtime_forecast');
  if (!forecast.length || db.usageSnapshot().rowsRead > 100_000) return result;
  const fresh = await scheduled.bookmark();
  const last = await commitBatch(db, utcDay, runId, fresh, forecast, remaining, slot, first.claim);
  return { deleted: deleted + last.deleted, rowsWritten: rowsWritten + last.rowsWritten, status,
    extraForecastRows: last.deleted };
}

async function commitBatch(db: Db, utcDay: string, runId: string, bookmark: string,
  plans: readonly Plan[], allowance: number, slot: Slot, parentClaim?: string) {
  const bound = plans.reduce((total, plan) => total + plan.writeBound, 16);
  if (!isCount(allowance) || !Object.hasOwn(cleanupSlots, slot) || allowance > cleanupSlots[slot] || bound > allowance) throw Error('SEOUL_WRITE_BUDGET');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(utcDay) || !bookmark) throw Error('SEOUL_CLAIM_UNVERIFIED');
  const parent = utcDay + '/additional';
  const key = parentClaim ? parent + '/final' : slot === 'primary' ? utcDay : parent;
  // Fresh per invocation, including a retried job with the same run ID.
  const claim = runId + '/' + crypto.randomUUID();
  const statements = [
    parentClaim
      ? db.prepare(`INSERT OR IGNORE INTO retired_seoul_cleanup_days (day, run_id, recovery_bookmark)
          SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM retired_seoul_cleanup_days WHERE day = ? AND run_id = ?)`)
        .bind(key, claim, bookmark, parent, parentClaim)
      : db.prepare(`INSERT OR IGNORE INTO retired_seoul_cleanup_days (day, run_id, recovery_bookmark)
          SELECT ?, ?, ? WHERE ? = 'primary' OR EXISTS (SELECT 1 FROM retired_seoul_cleanup_days WHERE day = ?)`)
        .bind(key, claim, bookmark, slot, utcDay),
    ...plans.map(({ table, predicate, areas, maxRowid, planned }) =>
      db.prepare(`DELETE FROM "${table}" WHERE rowid IN (
        SELECT rowid FROM "${table}" WHERE ${predicate} AND rowid <= ? ORDER BY rowid LIMIT ?
      ) AND EXISTS (SELECT 1 FROM retired_seoul_cleanup_days WHERE day = ? AND run_id = ?)`)
        .bind(...areas, maxRowid, planned, key, claim)),
    db.prepare("DELETE FROM retired_seoul_cleanup_days WHERE day < date(?, '-14 days') AND day = (SELECT MIN(day) FROM retired_seoul_cleanup_days) AND EXISTS (SELECT 1 FROM retired_seoul_cleanup_days WHERE day = ? AND run_id = ?)").bind(utcDay, key, claim),
  ];
  const results = await db.batch(statements);
  const recorded = results[0]?.meta?.changes;
  if (results.length !== statements.length || (recorded !== 0 && recorded !== 1)
    || !results.every(result => result.success && isCount(result.meta?.rows_read) && isCount(result.meta?.rows_written) && isCount(result.meta?.changes))) {
    throw Error('SEOUL_RESULT_UNVERIFIED');
  }
  const rowsWritten = results.reduce((sum, result) => sum + result.meta!.rows_written!, 0);
  const deleted = results.slice(1, -1).reduce((sum, result) => sum + result.meta!.changes!, 0);
  if (rowsWritten > bound || (recorded === 0 && deleted !== 0)) throw Error('SEOUL_WRITE_BOUND_EXCEEDED');
  return { deleted, rowsWritten, claim, size: results.at(-1)?.meta?.size_after, status: recorded ? 'PROCESSED' : 'ALREADY_PROCESSED' };
}
