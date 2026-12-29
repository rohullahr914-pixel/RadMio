CREATE INDEX IF NOT EXISTS "Job_kind_status_dueAt_idx" ON "Job" ("kind", "status", "dueAt");
