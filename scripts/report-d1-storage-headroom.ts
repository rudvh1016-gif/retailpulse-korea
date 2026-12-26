import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { d1StorageHeadroom } from '../lib/storage-inventory';
import { resolveProductionDatabaseConfig } from './production-database';

export async function reportProductionD1StorageHeadroom() {
  const primary = resolveProductionDatabaseConfig('production');
  const overflow = resolveProductionDatabaseConfig('production', 'A4_OVERFLOW_DB');
  if (primary.databaseId === overflow.databaseId) throw new Error('a4_requires_distinct_databases');

  const databases = { DB: primary, A4_OVERFLOW_DB: overflow };
  const results = await Promise.all(Object.entries(databases).map(async ([binding, config]) => {
    // Retry only the missing binding. The write adapter normally retries
    // HTTP 5xx and 429, so intercept those here to keep a hard two-call cap.
    let reason = 'NO_SIZE';
    for (let attempt = 1; attempt <= 2; attempt++) {
      let retryable = true;
      const fetchBounded: typeof fetch = async (input, init) => {
        const response = await fetch(input, { ...init, signal:AbortSignal.timeout(3_000), redirect:'manual' });
        if (!response.ok) {
          reason = 'HTTP_' + response.status;
          retryable = response.status >= 500;
          throw Error(reason);
        }
        return response;
      };
      const db = new CloudflareD1RestDatabase(config.accountId, config.databaseId, config.apiToken, fetchBounded);
      try {
        const result = await db.prepare('SELECT 1 AS ok').all<{ ok: number }>();
        const size = result.success && result.results[0]?.ok === 1 ? result.meta?.size_after : undefined;
        if (size && d1StorageHeadroom(size).usedBytes !== null) {
          return { binding, attempts:attempt, ...d1StorageHeadroom(size) };
        }
        reason = 'NO_SIZE';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'TimeoutError') reason = 'TIMEOUT';
        else if (error instanceof TypeError) reason = 'NETWORK';
        else if (!(error instanceof Error && error.message === reason)) {
          reason = 'QUERY_FAILED';
          retryable = false;
        }
      }
      if (!retryable || attempt === 2) break;
      await new Promise(resolve => setTimeout(resolve, 350));
    }
    return { binding, reason, ...d1StorageHeadroom(undefined) };
  }));

  console.log(JSON.stringify({ checkedAt: new Date().toISOString(), d1StorageHeadroom: results }));
  for (const result of results) {
    if (result.level !== 'NORMAL') {
      console.warn(`::warning title=D1 storage ${result.level}::${result.binding} remaining bytes: ${result.remainingBytes ?? 'unknown'}`);
    }
  }
  return results;
}
