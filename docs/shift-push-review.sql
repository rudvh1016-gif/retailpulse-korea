-- Review only. Not a migration. Requires an approved, separate KORETAIL database.
CREATE TABLE IF NOT EXISTS shift_opt_in(
 owner TEXT PRIMARY KEY,
 device TEXT NOT NULL UNIQUE,
 body TEXT NOT NULL,
 due INTEGER NOT NULL,
 expires INTEGER NOT NULL,
 sent_day TEXT,
 shift_day TEXT
);
CREATE INDEX IF NOT EXISTS shift_due ON shift_opt_in(due);
CREATE INDEX IF NOT EXISTS shift_expiration ON shift_opt_in(expires);
