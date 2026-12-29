-- CreateTable
CREATE TABLE "AgentProfile" (
    "tenantId" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "voiceId" TEXT NOT NULL,
    "avatar" TEXT NOT NULL,

    PRIMARY KEY ("tenantId", "agent"),
    CONSTRAINT "AgentProfile_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Turn" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "agent" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "Turn_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Memory" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tenantId" TEXT NOT NULL,
    "customer" TEXT,
    "note" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    CONSTRAINT "Memory_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Automation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "recipe" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "nextAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Automation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Turn_tenantId_userId_agent_createdAt_idx" ON "Turn"("tenantId", "userId", "agent", "createdAt");

-- CreateIndex
CREATE INDEX "Turn_expiresAt_idx" ON "Turn"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Turn_tenantId_userId_requestId_key" ON "Turn"("tenantId", "userId", "requestId");

-- CreateIndex
CREATE INDEX "Memory_tenantId_customer_idx" ON "Memory"("tenantId", "customer");

-- CreateIndex
CREATE INDEX "Memory_expiresAt_idx" ON "Memory"("expiresAt");

-- CreateIndex
CREATE INDEX "Automation_active_nextAt_idx" ON "Automation"("active", "nextAt");

-- CreateIndex
CREATE INDEX "Automation_tenantId_trigger_idx" ON "Automation"("tenantId", "trigger");
