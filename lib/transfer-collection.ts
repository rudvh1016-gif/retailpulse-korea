import type { TransferForecast } from './transfer-forecast';

type Terminal = TransferForecast['terminal'];
type Failures = Partial<Record<Terminal, string>>;
const terminals = ['T1', 'T2'] as const;

export function missingTransferTerminals(rows: readonly {terminal: string}[]) {
  return terminals.filter(terminal => !rows.some(row => row.terminal === terminal));
}

// Only bounded cause codes may reach source_health, never response bodies, paths or credentials.
export function transferFailureCode(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/^(?:SCHEMA_[A-Z_]{1,60}|PERMANENT_DOWNLOAD_HTTP|NETWORK_DOWNLOAD_FAILURE|PUBLICATION_PENDING)$/.test(message)) return message;
  if (message === 'transfer_schema_rejected') return 'SCHEMA_WORKBOOK_REJECTED';
  return message.match(/^d1_(?:http_\d{3}|query_failed_\d+|batch_statement_failed|retry_exhausted)/)?.[0] ?? 'COLLECTION_FAILURE';
}

export function transferLocks(date: string, missing: readonly Terminal[], detail?: string | null): Failures {
  const locks: Failures = {};
  if (!detail?.includes('service_date=' + date)) return locks;
  for (const part of detail.split('; ')) {
    if (!/SCHEMA_|PERMANENT_/.test(part)) continue;
    const scoped = /^(T1|T2)=((?:SCHEMA_|PERMANENT_)[A-Z_]{1,60})$/.exec(part);
    // Legacy rows have no terminal identity. Keep their full date lock, even on malformed details.
    if (!scoped) throw new Error('PERMANENT_FAILURE_REQUIRES_SCHEMA_REVIEW');
    const terminal = scoped[1] as Terminal;
    if (missing.includes(terminal)) locks[terminal] = scoped[2];
  }
  return locks;
}

export function transferFailureDetail(date: string, failures: Failures) {
  const causes = terminals.filter(t => failures[t]).map(t => t + '=' + failures[t]);
  return causes.length ? [...causes, 'service_date=' + date, 'last-good rows preserved'].join('; ') : null;
}
