import { runD1Batches } from './d1-write-counts';
export const TRANSFER_SOURCE = 'INCHEON_TRANSFER_FORECAST';
export interface TransferForecast {
  serviceDate: string; terminal: 'T1' | 'T2'; expectedTransferPassengers: number;
  basis: 'ARRIVAL_TRANSFER_SECURITY'; sourceHash: string; schemaVersion: string;
}
export async function persistTransferForecast(db: D1Database, row: TransferForecast, retrievedAt: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.serviceDate) || !['T1','T2'].includes(row.terminal)
    || !Number.isSafeInteger(row.expectedTransferPassengers) || row.expectedTransferPassengers < 0
    || row.basis !== 'ARRIVAL_TRANSFER_SECURITY' || row.schemaVersion !== 'incheon-transfer-security-v1'
    || !/^[a-f0-9]{64}$/.test(row.sourceHash)) throw new Error('transfer_schema_rejected');
  return runD1Batches(db, [db.prepare(`INSERT INTO airport_transfer_forecast
    (source_id,service_date,terminal,expected_transfer_passengers,basis,published_at,retrieved_at,source_hash,quality_status,schema_version)
    VALUES (?,?,?,?,?,NULL,?,?,'OFFICIAL_FORECAST',?)
    ON CONFLICT(service_date,terminal) DO UPDATE SET
    expected_transfer_passengers=excluded.expected_transfer_passengers,retrieved_at=excluded.retrieved_at,
    source_hash=excluded.source_hash,schema_version=excluded.schema_version
    WHERE airport_transfer_forecast.expected_transfer_passengers != excluded.expected_transfer_passengers
      OR airport_transfer_forecast.schema_version != excluded.schema_version`)
    .bind(TRANSFER_SOURCE,row.serviceDate,row.terminal,row.expectedTransferPassengers,row.basis,retrievedAt,row.sourceHash,row.schemaVersion)]);
}

/** Verified actual server filenames differ between T1 and T2. */
export function validateTransferDownloadHeaders(headers: Headers, date: string, terminal: 'T1' | 'T2') {
  const filename = `E${date.replaceAll('-', '')}${terminal === 'T2' ? 'T2' : ''}.xls`;
  if (!/application\/(x-msdownload|vnd.ms-excel|octet-stream)(?:;|$)/i.test(headers.get('content-type') ?? '')
    || !(headers.get('content-disposition') ?? '').split(';').some(part => part.trim() === `filename=${filename}` || part.trim() === `filename="${filename}"`)) {
    throw new Error('SCHEMA_DOWNLOAD_HEADERS');
  }
}

/** Latest official publication's service date, including deployment bootstrap. */
export function transferServiceDate(now: Date): string {
  const kst = new Date(now.getTime() + 9 * 3600000);
  return new Date(kst.getTime() + (kst.getUTCHours() >= 17 ? 86400000 : 0)).toISOString().slice(0, 10);
}

/** A delayed backup slot must not collect outside its intended KST window. */
export function isTransferRetryWindow(now: Date, schedule: string): boolean {
  const kst = new Date(now.getTime() + 9 * 3600000);
  const minute = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  if (schedule === '17 11 * * *') return minute >= 20 * 60 + 17 && minute <= 22 * 60;
  if (schedule === '23 21 * * *') return minute >= 6 * 60 + 23 && minute <= 8 * 60;
  return true; // Keep the existing normal, dispatch and deployment triggers.
}

/** Distinguish the airport's explicit not-yet-available HTML from other HTML errors. */
export async function isUnpublishedTransferWorkbook(response: Response, requestedUrl: string): Promise<boolean> {
  if (response.status !== 200 || response.url !== requestedUrl
    || !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') ?? '')
    || response.headers.has('content-disposition') || !response.body) return false;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 2048) return false;
      html += decoder.decode(value, { stream: true });
    }
    html += decoder.decode();
    return /<title>파일을 열수 없습니다<\/title>/.test(html) && /alert\('첨부파일이 없습니다'\);/.test(html);
  } finally {
    await reader.cancel();
  }
}
