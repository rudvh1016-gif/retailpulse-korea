// GitHub runner only. XLS parsing never runs in the serving Worker.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { resolveProductionDatabaseConfig } from './production-database';
import { persistTransferForecast, validateTransferDownloadHeaders, transferServiceDate, TRANSFER_SOURCE, type TransferForecast } from '../lib/transfer-forecast';
import { missingTransferTerminals, transferFailureCode, transferFailureDetail, transferLocks } from '../lib/transfer-collection';
import { currentTransferWindow } from '../lib/transfer-window';
import { writeSourceHealth } from '../lib/collector';

async function downloadTransfer(date: string, terminal: TransferForecast['terminal']): Promise<TransferForecast> {
  const url = `https://www.airport.kr/pni/ap_ko/statisticPredictCrowdedOfInoutExcel.do?selTm=${terminal}&pday=${date.replaceAll('-', '')}`;
  // Spread recovery across clock ticks instead of exhausting retries in a few seconds.
  const response = await fetch(url, {signal: AbortSignal.timeout(30000), redirect:'manual'}).catch(() => null);
  if (!response || response.status >= 500) throw new Error('NETWORK_DOWNLOAD_FAILURE');
  if (response.status === 202 || response.status === 204) throw new Error('PUBLICATION_PENDING');
  if (response.status !== 200) throw new Error('PERMANENT_DOWNLOAD_HTTP');
  validateTransferDownloadHeaders(response.headers, date, terminal);
  const raw = Buffer.from(await response.arrayBuffer());
  if (raw.length > 2_000_000) throw new Error('SCHEMA_SIZE');
  const dir = mkdtempSync(join(tmpdir(), 'koretail-transfer-'));
  try {
    const file = join(dir, terminal + '.xls');
    writeFileSync(file, raw);
    try {
      return JSON.parse(execFileSync('python3', ['scripts/parse-transfer.py', file, date, terminal],
        {encoding:'utf8', timeout:30000, stdio:['ignore','pipe','pipe']}));
    } catch { throw new Error('SCHEMA_WORKBOOK_REJECTED'); }
  } finally { rmSync(dir, {recursive:true, force:true}); }
}

const schema = 'incheon-transfer-security-v1';

async function readCoverage(db: D1Database, date: string) {
  const rows = await db.prepare(`SELECT terminal,retrieved_at AS retrievedAt FROM airport_transfer_forecast
    WHERE service_date=? AND source_id=? AND quality_status=? AND schema_version=? AND basis=?
      AND typeof(expected_transfer_passengers)='integer' AND expected_transfer_passengers BETWEEN 0 AND 1000000`)
    .bind(date,TRANSFER_SOURCE,'OFFICIAL_FORECAST',schema,'ARRIVAL_TRANSFER_SECURITY')
    .all<{terminal:string, retrievedAt:string}>();
  if (!rows.success || !Array.isArray(rows.results) || rows.results.some(row => !Number.isFinite(Date.parse(row.retrievedAt)))) {
    throw new Error('TRANSFER_COVERAGE_READ_FAILED');
  }
  return rows.results;
}

export async function runTransferCollection(db: D1Database, now: Date, download = downloadTransfer) {
  const date = transferServiceDate(now);
  const rows = await readCoverage(db,date);
  const missing = missingTransferTerminals(rows);
  const health = await db.prepare('SELECT status,detail,last_retrieved_at AS retrievedAt FROM source_health WHERE source_id=?')
    .bind(TRANSFER_SOURCE).first<{status:string, detail:string | null, retrievedAt:string | null}>();
  const previousDate = health?.detail?.match(/service_date=(\d{4}-\d{2}-\d{2})/)?.[1];
  if (previousDate && previousDate > date) throw new Error('TRANSFER_NEWER_SERVICE_DATE');
  const failures = transferLocks(date, missing, health?.detail);
  if (!missing.length && previousDate === date && /SCHEMA_|PERMANENT_/.test(health?.detail ?? '')) {
    throw new Error('PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW');
  }
  const pending = missing.filter(terminal => !failures[terminal]);
  if (missing.length && !pending.length) throw new Error('PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW; ' + transferFailureDetail(date, failures));

  // Keep an existing lock even if the other terminal succeeds or needs a later retry.
  for (const terminal of pending) {
    try {
      const parsed = await download(date, terminal);
      if (parsed.terminal !== terminal || parsed.serviceDate !== date) throw new Error('SCHEMA_WORKBOOK_REJECTED');
      const counts = await persistTransferForecast(db, parsed, now.toISOString());
      console.log(JSON.stringify({terminal, serviceDate:date, ...counts, status:'OFFICIAL_FORECAST'}));
    } catch (error) {
      failures[terminal] = transferFailureCode(error);
    }
  }
  // A write response is not proof of both terminals. Read back only after attempting a repair.
  let stored = rows;
  if (pending.length && !Object.keys(failures).length) {
    stored = await readCoverage(db,date);
    for (const terminal of missingTransferTerminals(stored)) failures[terminal] = 'STORAGE_INCOMPLETE';
  }
  const detail = transferFailureDetail(date, failures);
  if (detail && Object.values(failures).every(code => code === 'PUBLICATION_PENDING')) {
    // An explicit pending response is not an outage. Keep last-good health and
    // let the next ticket recheck missing rows. Never mask a concurrent failure.
    console.log(detail);
    return;
  }
  if (detail) {
    await writeSourceHealth(db, TRANSFER_SOURCE, 'ERROR', detail);
    throw new Error(detail);
  }
  // A runner can stop after the final insert but before writing health. Reconcile from stored evidence.
  const retrievedAt = stored.map(row => row.retrievedAt).sort().at(-1);
  if (!retrievedAt) throw new Error('TRANSFER_COVERAGE_READ_FAILED');
  if (health?.status === 'LIVE' && previousDate === date && health.retrievedAt === retrievedAt && !pending.length) {
    console.log('SKIPPED_ALREADY_HEALTHY providerRequests=0 changedRows=0');
    return;
  }
  await writeSourceHealth(db, TRANSFER_SOURCE, 'LIVE', `service_date=${date}; arrival transfer security forecast; no combined departure total`,
    {retrievedAt, schemaVersion:schema});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.ENABLE_PRODUCTION_COLLECTOR !== 'true') throw new Error('production_collector_not_enabled');
  const ticket = process.env.RPK_TRANSFER_UTC;
  const now = new Date();
  if ((ticket || process.env.GITHUB_WORKFLOW_REF?.includes('/collect-realtime.yml@')) && !currentTransferWindow(ticket ?? '', now)) {
    console.log('SKIPPED_INVALID_OR_EXPIRED_TRANSFER_WINDOW providerRequests=0 changedRows=0');
    process.exit(0);
  }
  const {accountId, databaseId, apiToken} = resolveProductionDatabaseConfig('production');
  const db = new CloudflareD1RestDatabase(accountId, databaseId, apiToken) as unknown as D1Database;
  await runTransferCollection(db, now);
}
