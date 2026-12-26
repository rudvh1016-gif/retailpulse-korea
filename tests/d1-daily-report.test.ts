import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyQuotaReport } from '../scripts/d1-daily-report';

const day = '2026-12-26';

test('D1 reporting reuses the account-wide 70/85/95 thresholds independently', () => {
  for (const [percent, level] of [[69,'NORMAL'], [70,'NOTICE'], [84,'NOTICE'], [85,'PROTECT'], [94,'PROTECT'], [95,'EMERGENCY'], [101,'EMERGENCY']] as const) {
    for (const resource of ['rowsRead','rowsWritten']) {
      const usage = { rowsRead: 0, rowsWritten: 0, [resource]: percent * (resource === 'rowsRead' ? 50_000 : 1_000) };
      const { summary, warnings } = dailyQuotaReport(day, usage);
      assert.ok(summary.includes(day+' UTC'));
      assert.ok(summary.includes('OFFICIAL_USAGE'));
      assert.ok(summary.includes(level));
      assert.equal(warnings.length, level === 'NORMAL' ? 0 : 1);
      if (warnings.length) assert.ok(warnings[0].startsWith('::warning title=D1 '+resource+' '+level+'::'));
    }
  }
});

test('missing D1 analytics never look like zero usage', () => {
  const { summary, warnings } = dailyQuotaReport(day, null);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every(line => line.includes('UNKNOWN')));
  assert.doesNotMatch(summary, /NORMAL|OFFICIAL_USAGE|0%/);
});
