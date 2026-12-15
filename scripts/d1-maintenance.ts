import type { ProductionDatabaseConfig } from './production-database';

// The two manual maintenance workflows have no automatic allowance.
// Reject stale tickets, reruns, and any other scheduled owner before D1 access.
export function dailyMaintenance(env: NodeJS.ProcessEnv, now = Date.now()) {
  const owner = 'rudvh1016-gif/retailpulse-korea/.github/workflows/collect-realtime.yml@refs/heads/main';
  const ticket = env.RPK_MAINTENANCE_UTC;
  if (!ticket && env.GITHUB_WORKFLOW_REF !== owner && env.GITHUB_EVENT_NAME === 'workflow_dispatch') return false;
  if (!Number.isFinite(now) || env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_WORKFLOW_REF !== owner ||
      env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_RUN_ATTEMPT !== '1' ||
      ticket !== new Date(now).toISOString().slice(0, 10) + 'T00:37Z') throw Error('D1_MAINTENANCE_WINDOW');
  const age = now - Date.parse(ticket);
  if (age < 0 || age >= 90 * 60_000) throw Error('D1_MAINTENANCE_WINDOW');
  return true;
}

const responseTimeout = 10_000;
export const fetchOnce: typeof fetch = async (input, init) => {
  const response = await fetch(input, { ...init, signal: AbortSignal.timeout(responseTimeout), redirect: 'manual' });
  // Never let the collector adapter retry a delete after an ambiguous HTTP failure.
  if (!response.ok) throw Error('SEOUL_D1_REQUEST_FAILED');
  return response;
};
export async function accountUsage(day: string, { accountId, apiToken }: ProductionDatabaseConfig) {
  const tokens = [...new Set([process.env.CLOUDFLARE_API_TOKEN?.trim(), apiToken].filter(Boolean))];
  const query = `query ($account: string!, $day: Date!) {
    viewer { accounts(filter: { accountTag: $account }) {
      d1AnalyticsAdaptiveGroups(limit: 1, filter: { date_geq: $day, date_leq: $day }) {
        sum { rowsRead rowsWritten }
      }
    } }
  }`;
  for (const token of tokens) {
    try {
      const response = await fetchOnce('https://api.cloudflare.com/client/v4/graphql', {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ query, variables: { account: accountId, day } }),
      });
      const body = await response.json();
      const accounts = body?.data?.viewer?.accounts;
      const groups = accounts?.[0]?.d1AnalyticsAdaptiveGroups;
      const sum = groups?.[0]?.sum;
      if (!body?.errors?.length && accounts?.length === 1 && groups?.length === 1
        && Number.isSafeInteger(sum?.rowsRead) && sum.rowsRead >= 0
        && Number.isSafeInteger(sum?.rowsWritten) && sum.rowsWritten >= 0) {
        return { rowsRead: sum.rowsRead as number, rowsWritten: sum.rowsWritten as number };
      }
    } catch { /* Missing usage always prevents deletion. */ }
  }
  return null;
}

export async function recoveryBookmark({ accountId, databaseId, apiToken }: ProductionDatabaseConfig) {
  const response = await fetchOnce(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/time_travel/bookmark`,
    { headers: { authorization: `Bearer ${apiToken}` } },
  );
  const body = await response.json();
  if (body?.success !== true || typeof body.result?.bookmark !== 'string' || !body.result.bookmark) {
    throw Error('SEOUL_RECOVERY_BOOKMARK_UNAVAILABLE');
  }
  // The atomic batch records this in D1. Keep it out of public job logs.
  return body.result.bookmark as string;
}
