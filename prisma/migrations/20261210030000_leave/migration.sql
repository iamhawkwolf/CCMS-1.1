-- T16: leave and holidays (basic): holiday calendar, leave types, requests, a ledger of balance changes and employee links.
CREATE TYPE "LeaveAccrual" AS ENUM ('UPFRONT', 'MONTHLY');
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
CREATE TYPE "LeaveLedgerKind" AS ENUM ('GRANT', 'ACCRUAL', 'CARRY', 'LAPSE', 'USED', 'RETURNED', 'ADJUST');

CREATE TABLE "LeaveSettings" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "yearStartMonth" INTEGER NOT NULL DEFAULT 1,
    "weekOffs" TEXT NOT NULL DEFAULT '0',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeaveType" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "annualDays" DECIMAL(6,2) NOT NULL,
    "accrual" "LeaveAccrual" NOT NULL DEFAULT 'UPFRONT',
    "carryForwardMax" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "maxBalance" DECIMAL(6,2),
    "paid" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LeaveType_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeaveRequest" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "fromDate" TIMESTAMP(3) NOT NULL,
    "toDate" TIMESTAMP(3) NOT NULL,
    "half" BOOLEAN NOT NULL DEFAULT false,
    "days" DECIMAL(6,2) NOT NULL,
    "reason" TEXT,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "viaLink" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeaveLedger" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "kind" "LeaveLedgerKind" NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "note" TEXT,
    "refKey" TEXT,
    "requestId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaveLedger_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeaveLink" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "uses" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LeaveLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LeaveSettings_clientId_key" ON "LeaveSettings"("clientId");
CREATE UNIQUE INDEX "Holiday_clientId_date_key" ON "Holiday"("clientId", "date");
CREATE UNIQUE INDEX "LeaveType_clientId_code_key" ON "LeaveType"("clientId", "code");
CREATE INDEX "LeaveRequest_clientId_status_idx" ON "LeaveRequest"("clientId", "status");
CREATE INDEX "LeaveRequest_employeeId_fromDate_idx" ON "LeaveRequest"("employeeId", "fromDate");
CREATE UNIQUE INDEX "LeaveLedger_refKey_key" ON "LeaveLedger"("refKey");
CREATE INDEX "LeaveLedger_employeeId_leaveTypeId_date_idx" ON "LeaveLedger"("employeeId", "leaveTypeId", "date");
CREATE UNIQUE INDEX "LeaveLink_tokenHash_key" ON "LeaveLink"("tokenHash");
CREATE INDEX "LeaveLink_employeeId_idx" ON "LeaveLink"("employeeId");

ALTER TABLE "LeaveSettings" ADD CONSTRAINT "LeaveSettings_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Holiday" ADD CONSTRAINT "Holiday_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaveType" ADD CONSTRAINT "LeaveType_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaveRequest" ADD CONSTRAINT "LeaveRequest_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaveLedger" ADD CONSTRAINT "LeaveLedger_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "LeaveType"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeaveLink" ADD CONSTRAINT "LeaveLink_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
