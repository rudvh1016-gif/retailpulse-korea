-- Cross-source retention seeks the oldest 100 entries without sorting the log.
CREATE INDEX IF NOT EXISTS collector_expiry_idx ON collector_runs(started_at, run_id);
