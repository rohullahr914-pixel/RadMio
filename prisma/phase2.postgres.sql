CREATE INDEX IF NOT EXISTS "Job_kind_status_dueAt_idx" ON radmio."Job" ("kind", "status", "dueAt");
