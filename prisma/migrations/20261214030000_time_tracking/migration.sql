-- T21: time tracking. A time entry can be billable or not, says how it was recorded, and keeps a trail of edits.
-- A client can have a monthly hours budget, and a task says whether its time is billed by default.
ALTER TABLE "TimeEntry" ADD COLUMN "billable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "source" TEXT NOT NULL DEFAULT 'TIMER',
ADD COLUMN "note" TEXT,
ADD COLUMN "editedAt" TIMESTAMP(3),
ADD COLUMN "editedById" TEXT,
ADD COLUMN "editReason" TEXT,
ADD COLUMN "invoiceId" TEXT,
ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE "Task" ADD COLUMN "billable" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Client" ADD COLUMN "timeBudgetMinutes" INTEGER;

CREATE INDEX "TimeEntry_userId_startedAt_idx" ON "TimeEntry"("userId", "startedAt");

CREATE INDEX "TimeEntry_invoiceId_idx" ON "TimeEntry"("invoiceId");
