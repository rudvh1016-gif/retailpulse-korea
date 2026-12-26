import { historyStores, type HistoryRole, verifiedInventory } from './d1-free-reserve';
import { evaluateQuotaUsage } from './quota-guard';
import { D1_FREE_PLANNING_LIMITS } from './storage-inventory';

type Usage = { rowsRead: number; rowsWritten: number };
type Inventory = ReturnType<typeof verifiedInventory>;
const { accountBytes, perDatabaseBytes } = D1_FREE_PLANNING_LIMITS;

export function maintenanceLimits(usage: Usage | null, used: number) {
  const level = (n: number | undefined, limit: number) =>
    n !== undefined && Number.isSafeInteger(n) && n >= 0
      ? evaluateQuotaUsage(n, limit, 'OFFICIAL_USAGE').level : 'UNKNOWN';
  const reads = level(usage?.rowsRead, 5_000_000);
  const writes = level(usage?.rowsWritten, 100_000);
  const storage = level(used, accountBytes);
  // Reserve 1 GB across the account, including room for this bounded run.
  const allowCopies = used + 10_000_000 <= accountBytes - 1_000_000_000 &&
    [reads, writes, storage].every(l => l === 'NORMAL' || l === 'NOTICE');
  return { reads, writes, storage, allowCopies };
}

function identify(entry: Inventory['list'][number], primary: string, overflow: string) {
  const history = (Object.keys(historyStores) as HistoryRole[]).find(k => historyStores[k] === entry.name);
  const binding = entry.uuid === primary ? 'DB' : entry.uuid === overflow ? 'A4_OVERFLOW_DB' : null;
  return { binding, history } as const;
}

export const archiveLimit = 420_000_000;
export const archiveMargin = 2_000_000;

// Use a single list snapshot for all proportions. The independent SQL probes
// remain mandatory before writing. Unassigned capacity is never a reserve.
export function storageSplit(inventory: Inventory, primary: string, overflow: string) {
  const percent = (n: number, total: number) => total ? Math.round(n / total * 10000) / 100 : 0;
  let unassignedBytes = 0, unassignedMax = 0, archiveHeadroomBytes = 0;
  const stores = inventory.list.flatMap(entry => {
    const { binding, history } = identify(entry, primary, overflow);
    const role: 'primary' | 'congestion' | HistoryRole | undefined = binding === 'DB' ? 'primary' : binding ? 'congestion' : history;
    const listedBytes = entry.file_size;
    if (!role) {
      unassignedBytes += listedBytes;
      unassignedMax = Math.max(unassignedMax, listedBytes);
      return [];
    }
    const { level } = evaluateQuotaUsage(listedBytes, perDatabaseBytes, 'OFFICIAL_USAGE');
    const archiveStop = !!history && listedBytes + archiveMargin >= archiveLimit;
    if (history && !archiveStop) archiveHeadroomBytes += archiveLimit - listedBytes;
    return [{ role, listedBytes, level, fillPercent: percent(listedBytes, perDatabaseBytes),
      remainingBytes: Math.max(0, perDatabaseBytes - listedBytes), archiveStop }];
  });
  const top = stores.reduce((a, b) => a.listedBytes >= b.listedBytes ? a : b);
  return { event: 'STORAGE_SPLIT', databaseCount: inventory.list.length, accountUsedBytes: inventory.used,
    largest: { role: top.role, accountSharePercent: percent(top.listedBytes, inventory.used) },
    stores, archiveHeadroomBytes, belowArchiveReserve: archiveHeadroomBytes < 1_000_000_000,
    unassignedCount: inventory.list.length - stores.length, unassignedBytes,
    unassignedLevel: evaluateQuotaUsage(unassignedMax, perDatabaseBytes, 'OFFICIAL_USAGE').level };
}

// Never print unverified database names or identifiers. A name match outside
// the three provisioned history stores is not an ownership grant.
export async function inspectRoles(inventory: Inventory, primary: string, overflow: string,
  probe: (id: string, history?: HistoryRole) => Promise<{ bytes: number; days?: number }>) {
  const rows = [];
  for (const entry of inventory.list) {
    const { binding, history } = identify(entry, primary, overflow);
    const role = binding ?? history ?? 'UNVERIFIED';
    let connection = 'NOT_PROBED';
    let measured;
    if (binding || history) {
      try {
        measured = await probe(entry.uuid, history);
        if (!Number.isSafeInteger(measured.bytes) || measured.bytes <= 0) throw Error();
        connection = 'SELECT_VERIFIED';
      } catch {
        measured = undefined;
        connection = 'UNVERIFIED';
      }
    }
    const bytes = Math.max(measured?.bytes ?? 0, entry.file_size);
    rows.push({ role, binding, connection, listBytes: entry.file_size, measuredBytes: measured?.bytes,
      receiptDays: measured?.days, level: evaluateQuotaUsage(bytes, perDatabaseBytes, 'OFFICIAL_USAGE').level });
  }
  return rows;
}

// These exact two disposable fixtures belong to verify-a4-staging.ts. They
// must never enter the archive pool: its test runner resets their tables.
export async function inspectIsolation(inventory: Inventory,
  schema: (id:string) => Promise<readonly string[]>,
  catalog?: (id:string) => Promise<'NO_APP_TABLES'|'KNOWN_SCHEMA'|'OTHER_SCHEMA'>) {
  const known = new Set<string>(['retailpulse-korea-production','retailpulse-korea-production-overflow',...Object.values(historyStores)]);
  const isolated = [];
  for (const {name,uuid} of inventory.list) {
    if (known.has(name)) continue;
    const primary = name === 'retailpulse-korea-a4-verification-primary';
    if (primary || name === 'retailpulse-korea-a4-verification-overflow') {
      const expected = primary ? ['a4_pointer','a4_cutover','airport_congestion','collector_runs','source_health'] : ['a4_generation'];
      const tables: readonly string[] = await schema(uuid).catch(() => []);
      isolated.push({ role: primary ? 'A4_TEST_PRIMARY' : 'A4_TEST_OVERFLOW',
        state:expected.every(t => tables.includes(t)) ? 'SCHEMA_MATCH' : 'UNVERIFIED' });
    } else {
      const role = name === 'retailpulse-korea-staging' ? 'STAGING_LABEL_ONLY'
        : /^(retailpulse-korea|koretail)(-|$)/i.test(name) ? 'PROJECT_LABEL_ONLY' : 'UNKNOWN';
      // A label is only a lead. Manual inspection can check database reachability
      // and a fixed catalog predicate, never application rows or foreign names.
      if (catalog && role === 'PROJECT_LABEL_ONLY' && !name.includes('-a4-verification-')) {
        const hint = /(?:^|-)(test|fixture|verification|verify|preview|sandbox)(?:-|$)/i.test(name) ? 'TEST'
          : /(?:^|-)(archive|history|backup|reserve)(?:-|$)/i.test(name) ? 'RESERVE'
          : /(?:^|-)(analytics|metrics|events|stats)(?:-|$)/i.test(name) ? 'METRICS'
          : /(?:^|-)(auth|accounts|users|personal|member)(?:-|$)/i.test(name) ? 'ACCOUNTS'
          : /(?:^|-)(overflow|standby|shard)(?:-|$)/i.test(name) ? 'STANDBY' : 'UNKNOWN';
        isolated.push({role,hint,state:await catalog(uuid).catch(() => 'UNVERIFIED')});
      } else isolated.push({role,state:'NOT_PROBED'});
    }
  }
  return isolated;
}
