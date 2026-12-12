import { appendFile } from 'node:fs/promises';
import { prepareHistoryStores } from '../lib/d1-free-reserve';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { resolveProductionDatabaseConfig } from './production-database';

async function prepare() {
  const { accountId, apiToken, databaseId } = resolveProductionDatabaseConfig('production');
  const overflow = resolveProductionDatabaseConfig('production', 'A4_OVERFLOW_DB');
  const apply = process.env.RESERVE_OPERATION === 'provision';
  if (apply && (process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || process.env.GITHUB_REF !== 'refs/heads/main')) {
    throw Error('RESERVE_MAIN_ONLY');
  }
  const request = async (name?: string) => {
    const url = 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/d1/database';
    const response = await fetch(url + (name ? '' : '?per_page=100'), {
      method: name ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + apiToken, 'Content-Type': 'application/json' },
      body: name ? JSON.stringify({ name }) : undefined,
    });
    if (!response.ok) throw Error('RESERVE_' + (name ? 'CREATE_' : 'LIST_') + response.status);
    return response.json();
  };
  const report = await prepareHistoryStores({
    list: () => request(),
    create: name => request(name),
    async probe(id) {
      const db = new CloudflareD1RestDatabase(accountId, id, apiToken, (input, init) =>
        fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(10000) }));
      const response = await db.prepare('SELECT 1 AS ok').all<{ ok: number }>();
      if (!response.success || response.results[0]?.ok !== 1 || response.meta?.rows_written !== 0
          || response.meta.size_after === undefined) throw Error('RESERVE_PROBE_UNVERIFIED');
      return response.meta.size_after;
    },
  }, databaseId, overflow.databaseId, apply);
  console.log(JSON.stringify({ event: 'D1_FREE_RESERVE', ...report }));
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, [
    '### Cloudflare D1 무료 예비 공간', '',
    '계정 DB ' + report.databaseCount + '/10개 · 계정 ' + report.usedBytes + ' / ' + report.accountBytes + '바이트',
    '조회 검증한 이력용 DB ' + report.checked.length + '개 · 잔여 합계 ' + report.verifiedReserveBytes + '바이트',
    '기존 운영 DB의 개별 상한과 일일 읽기·쓰기 한도는 유지됩니다. 이력 자동 이관은 실행하지 않습니다.', '',
  ].join('\n'));
}
try {
  await prepare();
} catch (error) {
  console.error(error instanceof Error && /^RESERVE_[A-Z0-9_]+$/.test(error.message) ? error.message : 'RESERVE_UNVERIFIED');
  process.exitCode = 1;
}
