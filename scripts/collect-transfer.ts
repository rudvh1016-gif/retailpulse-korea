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
  let response: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    response = await fetch(url, {signal: AbortSignal.timeout(30000)}).catch(() => null);
    if (response?.ok) break;
    if (response && response.status !== 429 && response.status < 500) throw new Error('PERMANENT_DOWNLOAD_HTTP');
    if (attempt < 2) await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
  }
  if (!response?.ok) throw new Error('NETWORK_DOWNLOAD_FAILURE');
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

export async function runTransferCollection(db: D1Database, now: Date, download = downloadTransfer) {
  // Before 17 KST today's real file is available; after 17 use D+1, including delayed runs after midnight.
  const date = transferServiceDate(now);
  const rows = await db.prepare('SELECT terminal FROM airport_transfer_forecast WHERE service_date=? AND quality_status=? AND schema_version=?')
    .bind(date, 'OFFICIAL_FORECAST', 'incheon-transfer-security-v1').all<{terminal:string}>();
  if (!rows.success || !Array.isArray(rows.results)) throw new Error('TRANSFER_COVERAGE_READ_FAILED');
  const missing = missingTransferTerminals(rows.results);
  if (!missing.length) {
    console.log('SKIPPED_ALREADY_HEALTHY providerRequests=0 changedRows=0');
    return;
  }

  const health = await db.prepare('SELECT detail FROM source_health WHERE source_id=?').bind(TRANSFER_SOURCE).first<{detail:string | null}>();
  const failures = transferLocks(date, missing, health?.detail);
  const pending = missing.filter(terminal => !failures[terminal]);
  if (!pending.length) throw new Error('PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW; ' + transferFailureDetail(date, failures));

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
  const detail = transferFailureDetail(date, failures);
  if (detail) {
    await writeSourceHealth(db, TRANSFER_SOURCE, 'ERROR', detail);
    throw new Error(detail);
  }
  await writeSourceHealth(db, TRANSFER_SOURCE, 'LIVE', `service_date=${date}; arrival transfer security forecast; no combined departure total`,
    {retrievedAt:now.toISOString(), schemaVersion:'incheon-transfer-security-v1'});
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
