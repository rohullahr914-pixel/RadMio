-- Apply as migrations administrator on a backed-up v0.1 database.
-- This script only adds metadata, tables and indexes. Legacy rows are retained.
BEGIN;
SET LOCAL search_path TO radmio;
ALTER TABLE "Tenant" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'live';
ALTER TABLE "User" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'owner';
UPDATE "Tenant" t SET "mode" = 'demo' WHERE EXISTS (
  SELECT 1 FROM "User" u WHERE u."tenantId" = t.id
  AND u.email ~ '^demo-[a-f0-9]{24}@example\.test$'
);
CREATE TABLE "Job" (
  id TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  key TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0, "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lease TEXT, error TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Job_tenantId_key_key" ON "Job"("tenantId",key);
CREATE INDEX "Job_status_dueAt_idx" ON "Job"(status,"dueAt");
CREATE INDEX "Job_tenantId_createdAt_idx" ON "Job"("tenantId","createdAt");
CREATE TABLE "Mailbox" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  email TEXT NOT NULL, "encryptedToken" TEXT NOT NULL, "pageToken" TEXT, "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Mailbox_email_key" ON "Mailbox"(email);
CREATE TABLE "RateBucket" (id TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 1, "expiresAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "RateBucket_expiresAt_idx" ON "RateBucket"("expiresAt");
REVOKE ALL ON "Job","Mailbox","RateBucket" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='radmio_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "Job","Mailbox","RateBucket" TO radmio_app;
  END IF;
END $$;
COMMIT;
