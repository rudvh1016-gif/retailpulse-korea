import { observeQuota } from '../lib/quota-observation';

// Only use the official account snapshot already read by the weather lease.
// These annotations must never change collector admission or trigger retries.
export function dailyQuotaReport(day: string, usage: { rowsRead: number; rowsWritten: number } | null) {
  const lines = [`### D1 계정 일일 사용량 · ${day} UTC`, ''];
  const warnings: string[] = [];
  for (const [resource, limit] of [['rowsRead', 5_000_000], ['rowsWritten', 100_000]] as const) {
    const { level, detail } = observeQuota({
      resource, limit, used: usage?.[resource] ?? null,
      basis: 'OFFICIAL_USAGE', measurementSource: 'Cloudflare Analytics',
    });
    const message = level === 'UNKNOWN' ? '공식 사용량 확인 불가' : detail;
    lines.push(`- ${resource} **${level}** · ${message}`);
    if (level !== 'NORMAL') warnings.push(`::warning title=D1 ${resource} ${level}::${day} UTC ${message}`);
  }
  return { summary: lines.join('\n') + '\n', warnings };
}
