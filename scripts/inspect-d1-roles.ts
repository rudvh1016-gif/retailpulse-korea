import { placement, distributePartition, weatherPreview, type Partition } from '../lib/history-distribution';
import { compareRange } from '../lib/history-reader';
import { historyDate } from '../lib/d1-history';
import { historyStores, verifiedInventory } from '../lib/d1-free-reserve';
import { inspectIsolation, inspectRoles, maintenanceLimits, storageSplit } from '../lib/d1-maintenance-guard';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { accountUsage, fetchOnce } from './d1-maintenance';
import { resolveProductionDatabaseConfig } from './production-database';

// Fixed metadata and read-only SQL only. No provider, provisioning, or handoff to a collector.
export async function inspectD1Roles(rehearse = false) {
  const config = resolveProductionDatabaseConfig('production');
  const { accountId, databaseId, apiToken } = config;
  const overflow = resolveProductionDatabaseConfig('production', 'A4_OVERFLOW_DB').databaseId;
  const utcDay = new Date().toISOString().slice(0, 10);
  const usage = await accountUsage(utcDay, config);
  const response = await fetchOnce('https://api.cloudflare.com/client/v4/accounts/' + accountId + '/d1/database?per_page=100',
    { headers: { authorization: 'Bearer ' + apiToken } });
  const inventory = verifiedInventory(await response.json(), databaseId, overflow);
  const limits = maintenanceLimits(usage, inventory.used);
  const rows = await inspectRoles(inventory, databaseId, overflow, async (id, history) => {
    const db = new CloudflareD1RestDatabase(accountId, id, apiToken, fetchOnce);
    const sql = history
      ? 'SELECT COUNT(*) AS n FROM (SELECT role FROM airport_history_v1 ORDER BY day DESC LIMIT 1000) WHERE role=?'
      : 'SELECT 1 AS n';
    const stmt = db.prepare(sql);
    const result = await (history ? stmt.bind(history) : stmt).all<{n: number}>();
    const n = result.results[0]?.n;
    if (!result.success || result.meta?.rows_written !== 0 || db.usageSnapshot().unmeasuredStatements ||
        !Number.isSafeInteger(n) || n < 0 || n > 1000 || (!history && n !== 1)) throw Error();
    return { bytes: result.meta.size_after!, days: history ? n : undefined };
  });
  if (!rehearse) console.log(JSON.stringify({ event: 'D1_ROLE_INSPECTION', utcDay, limits, usage,
    split: storageSplit(inventory, databaseId, overflow),
    stores: rows.map(({role,connection,binding,level,measuredBytes}) => ({role,connection,binding,level,measuredBytes})) }));
  if (rows.some(row => row.connection === 'UNVERIFIED')) throw Error('D1_INSPECTION_UNVERIFIED');
  if (!rehearse) return;
  if (!usage || usage.rowsRead > 3_000_000) throw Error('HISTORY_BUDGET');
  const isolated = await inspectIsolation(inventory, async id => {
    const db = new CloudflareD1RestDatabase(accountId,id,apiToken,fetchOnce);
    const result = await db.prepare(`SELECT name FROM sqlite_master WHERE type='table'
      AND name IN ('a4_pointer','a4_cutover','airport_congestion','collector_runs','source_health','a4_generation') LIMIT 6`)
      .all<{name:string}>();
    if (!result.success || result.meta?.rows_written !== 0 || db.usageSnapshot().unmeasuredStatements) throw Error();
    return result.results.map(r => r.name);
  }, async id => {
    // Only a three-way result leaves SQLite. No table names, counts or user data.
    const db = new CloudflareD1RestDatabase(accountId,id,apiToken,fetchOnce);
    const result = await db.prepare(`SELECT CASE
      WHEN EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name IN
        ('airport_flights','airport_history_v1','airport_passenger_forecast','a4_generation','airport_daily_composition'))
        THEN 1
      WHEN EXISTS (SELECT 1 FROM sqlite_master WHERE type='table'
        AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations') THEN 2
      ELSE 0 END AS catalog`).all<{catalog:number}>();
    const code = result.results[0]?.catalog;
    if (!result.success || result.meta?.rows_written !== 0 || db.usageSnapshot().unmeasuredStatements ||
        ![0,1,2].includes(code)) throw Error();
    return code === 0 ? 'NO_APP_TABLES' : code === 1 ? 'KNOWN_SCHEMA' : 'OTHER_SCHEMA';
  });
  console.log(JSON.stringify({ isolated }));
  const primary = new CloudflareD1RestDatabase(accountId,databaseId,apiToken,fetchOnce);
  const archive = (role: keyof typeof historyStores) => {
    const entry = inventory.list.find(e => e.name === historyStores[role]);
    if (!entry) throw Error('HISTORY_STORE_UNAVAILABLE');
    return new CloudflareD1RestDatabase(accountId,entry.uuid,apiToken,fetchOnce);
  };
  const stores = { flights:archive('flights'), passengerForecast:archive('passengerForecast'), weather:archive('weather') };
  for (const role of ['flights','passengerForecast'] as const) {
    const day = historyDate(role,utcDay);
    for await (const check of compareRange(primary,stores[role],role,day,day,utcDay,true)) {
      console.log(JSON.stringify({ role, day, parity:check.status }));
      if (check.status !== 'MATCH') process.exitCode = 1;
    }
  }
  for (const name of Object.keys(placement) as Partition[]) {
    const { status } = await distributePartition(primary,stores[placement[name]],name,utcDay);
    console.log(JSON.stringify({ name, status }));
  }
  const preview = await weatherPreview(primary,stores.weather,utcDay);
  console.log(JSON.stringify({ weather:preview.status, receiptCoversSource:preview.receiptCoversSource }));
  if ([primary,...Object.values(stores)].some(db => db.usageSnapshot().rowsWritten || db.usageSnapshot().unmeasuredStatements)) {
    throw Error('D1_INSPECTION_UNVERIFIED');
  }
}
