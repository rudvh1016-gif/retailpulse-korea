-- One verified KST sale day per row. The bank's publication date is a separate fact.
CREATE TABLE IF NOT EXISTS duty_free_exim_daily (
  service_date_kst TEXT PRIMARY KEY NOT NULL CHECK (date(service_date_kst, '+0 days') IS service_date_kst),
  publication_date_kst TEXT NOT NULL CHECK (
    date(publication_date_kst, '+0 days') IS publication_date_kst AND
    publication_date_kst BETWEEN date(service_date_kst, '-10 days') AND date(service_date_kst, '-1 day')
  ),
  krw_per_unit REAL NOT NULL CHECK (krw_per_unit > 0 AND krw_per_unit < 1000000 AND round(krw_per_unit, 2) = krw_per_unit),
  first_verified_at TEXT NOT NULL CHECK (date(first_verified_at, '+9 hours') IS service_date_kst)
);
--> statement-breakpoint
-- A single durable request budget for both existing collection triggers.
CREATE TABLE IF NOT EXISTS duty_free_exim_attempt (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  attempt_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RUNNING', 'SUCCESS', 'ERROR', 'BLOCKED')),
  next_due_at TEXT NOT NULL,
  error_code TEXT,
  lease_id TEXT,
  lease_until TEXT NOT NULL,
  CHECK ((status = 'RUNNING' AND lease_id IS NOT NULL AND lease_until > attempt_at)
      OR (status <> 'RUNNING' AND lease_id IS NULL AND lease_until = ''))
);
