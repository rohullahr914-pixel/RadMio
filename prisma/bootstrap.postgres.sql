-- Run once as an administrator for a new hosted database.
-- Isolated application schema; deliberately not exposed through public REST APIs.
-- Configure DATABASE_URL with ?schema=radmio and a runtime role with only
-- USAGE on this schema and SELECT/INSERT/UPDATE/DELETE on these tables.
CREATE SCHEMA radmio;
REVOKE ALL ON SCHEMA radmio FROM PUBLIC;
SET search_path TO radmio;
CREATE TABLE "Tenant" ("id" TEXT PRIMARY KEY, "name" TEXT NOT NULL);
CREATE TABLE "User" ("id" TEXT PRIMARY KEY, "email" TEXT NOT NULL, "password" TEXT NOT NULL, "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE TABLE "Session" ("id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE, "expiresAt" TIMESTAMP(3) NOT NULL);
CREATE TABLE "Record" ("id" TEXT PRIMARY KEY, "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE, "kind" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL, "status" TEXT NOT NULL DEFAULT 'active', "meta" TEXT NOT NULL DEFAULT '{}', "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "Record_tenantId_kind_idx" ON "Record"("tenantId","kind");
RESET search_path;
