-- T17: exit and full and final: the exit case, its exit interview and letters, and the settlement worksheet.
CREATE TYPE "ExitKind" AS ENUM ('RESIGNATION', 'TERMINATION', 'OTHER');
CREATE TYPE "ExitState" AS ENUM ('OPEN', 'COMPLETED', 'WITHDRAWN');
CREATE TYPE "FnfStatus" AS ENUM ('DRAFT', 'APPROVED');

CREATE TABLE "ExitCase" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "kind" "ExitKind" NOT NULL,
    "state" "ExitState" NOT NULL DEFAULT 'OPEN',
    "noticeGivenOn" TIMESTAMP(3) NOT NULL,
    "lastWorkingOn" TIMESTAMP(3) NOT NULL,
    "noticeDays" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "reasonCategory" TEXT,
    "interview" JSONB,
    "interviewedOn" TIMESTAMP(3),
    "interviewedById" TEXT,
    "letters" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "ExitCase_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FnfSheet" (
    "id" TEXT NOT NULL,
    "exitId" TEXT NOT NULL,
    "inputs" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "net" INTEGER NOT NULL,
    "status" "FnfStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FnfSheet_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ExitCase_employeeId_state_idx" ON "ExitCase"("employeeId", "state");
CREATE INDEX "ExitCase_clientId_state_lastWorkingOn_idx" ON "ExitCase"("clientId", "state", "lastWorkingOn");
CREATE UNIQUE INDEX "FnfSheet_exitId_key" ON "FnfSheet"("exitId");

ALTER TABLE "ExitCase" ADD CONSTRAINT "ExitCase_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FnfSheet" ADD CONSTRAINT "FnfSheet_exitId_fkey" FOREIGN KEY ("exitId") REFERENCES "ExitCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
