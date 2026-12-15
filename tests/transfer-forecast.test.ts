import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { isUnpublishedTransferWorkbook } from '../scripts/transfer-workbook-response';
import { readFileSync } from 'node:fs';
import { persistTransferForecast, validateTransferDownloadHeaders, transferServiceDate, isTransferRetryWindow, type TransferForecast } from '../lib/transfer-forecast';

test('transfer rows are dated, idempotent, and last-good values survive rejected writes', async () => {
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync('drizzle/0019_airport_transfer_forecast.sql','utf8'));
  const db={prepare(query:string){return {bind(...params:unknown[]){return {query,params};}};},async batch(statements:{query:string;params:never[]}[]){return statements.map(s=>{const result=sql.prepare(s.query).run(...s.params);return {meta:{changes:Number(result.changes)}};});}} as unknown as D1Database;
  const row:TransferForecast={serviceDate:'2026-09-09',terminal:'T1',expectedTransferPassengers:559,basis:'ARRIVAL_TRANSFER_SECURITY',sourceHash:'a'.repeat(64),schemaVersion:'incheon-transfer-security-v1'};
  try {
    assert.equal((await persistTransferForecast(db,row,'2026-09-08T08:10:00Z')).changedRows,1);
    assert.equal((await persistTransferForecast(db,row,'2026-09-08T08:30:00Z')).changedRows,0);
    await assert.rejects(()=>persistTransferForecast(db,{...row,expectedTransferPassengers:NaN},'2026-09-08T09:00:00Z'));
    await persistTransferForecast(db,{...row,serviceDate:'2026-09-10',expectedTransferPassengers:600},'2026-09-09T08:10:00Z');
    const rows=sql.prepare('SELECT service_date,expected_transfer_passengers,retrieved_at FROM airport_transfer_forecast ORDER BY service_date').all();
    assert.equal(rows.length,2);assert.equal(rows[0].expected_transfer_passengers,559);assert.equal(rows[0].retrieved_at,'2026-09-08T08:10:00Z');
  } finally {sql.close();}
});

test('actual official T1/T2 filename contracts and wrong-date responses', () => {
  for (const [terminal,filename] of [['T1','E20260909.xls'],['T2','E20260909T2.xls']] as const) {
    const headers=new Headers({'content-type':'application/x-msdownload; charset=UTF-8;','content-disposition':`attachment; filename=${filename};`});
    assert.doesNotThrow(()=>validateTransferDownloadHeaders(headers,'2026-09-09',terminal));
    assert.throws(()=>validateTransferDownloadHeaders(headers,'2026-09-10',terminal));
    headers.set('content-type','text/html');
    assert.throws(()=>validateTransferDownloadHeaders(headers,'2026-09-09',terminal));
  }
});

test('publication service date respects17 KST, midnight, and year rollover', () => {
  for (const [now,date] of [['2026-09-08T07:59:00Z','2026-09-08'],['2026-09-08T08:10:00Z','2026-09-09'],['2026-09-08T15:01:00Z','2026-09-09'],['2026-12-31T08:30:00Z','2027-01-01']]) {
    assert.equal(transferServiceDate(new Date(now)),date);
  }
});

test('backup slots are missing-only checks in bounded same-service-date windows', () => {
  const evening = '17 11 * * *';
  const morning = '23 21 * * *';
  const at = (s: string) => new Date(`2026-12-${s}Z`);
  assert.equal(isTransferRetryWindow(at('06T11:16:59'), evening), false);
  assert.equal(isTransferRetryWindow(at('06T11:17:00'), evening), true);
  assert.equal(transferServiceDate(at('06T11:17:00')), '2026-12-07');
  assert.equal(isTransferRetryWindow(at('06T13:00:00'), evening), true);
  assert.equal(isTransferRetryWindow(at('06T13:01:00'), evening), false);
  assert.equal(isTransferRetryWindow(at('06T15:17:00'), evening), false);
  assert.equal(isTransferRetryWindow(at('06T21:22:59'), morning), false);
  assert.equal(isTransferRetryWindow(at('06T21:23:00'), morning), true);
  assert.equal(transferServiceDate(at('06T21:23:00')), '2026-12-07');
  assert.equal(isTransferRetryWindow(at('06T23:01:00'), morning), false);
  assert.equal(isTransferRetryWindow(at('07T08:10:00'), morning), false);
  assert.equal(isTransferRetryWindow(at('07T08:10:00'), '10,30 8 * * *'), true);
  assert.equal(isTransferRetryWindow(at('07T00:00:00'), ''), true);
});

test('only the exact airport unpublished-workbook response is eligible for later retry', async () => {
  const url = 'https://www.airport.kr/pni/ap_ko/statisticPredictCrowdedOfInoutExcel.do?selTm=T1&pday=20261207';
  const marker = "<html><title>파일을 열수 없습니다</title><script>alert('첨부파일이 없습니다');</script></html>";
  function response(body: string, type = 'text/html; charset=UTF-8', finalUrl = url, disposition?: string) {
    const headers = new Headers({ 'content-type': type });
    if (disposition) headers.set('content-disposition', disposition);
    const res = new Response(body, { headers });
    Object.defineProperty(res, 'url', { value: finalUrl });
    return res;
  }
  assert.equal(await isUnpublishedTransferWorkbook(response(marker), url), true);
  assert.equal(await isUnpublishedTransferWorkbook(response('<html><title>로그인</title></html>'), url), false);
  assert.equal(await isUnpublishedTransferWorkbook(response(marker, 'text/html', url + '&redirected=1'), url), false);
  assert.equal(await isUnpublishedTransferWorkbook(response(marker, 'application/x-msdownload'), url), false);
  assert.equal(await isUnpublishedTransferWorkbook(response(marker, 'text/html', url, 'attachment; filename=wrong.xls'), url), false);
  assert.equal(await isUnpublishedTransferWorkbook(response(marker + ' '.repeat(2050)), url), false);
});
