-- T13: onboarding. A joined candidate becomes an employee, with a checklist, a document-request link and background checks.
CREATE TYPE "ChecklistScope" AS ENUM ('ONBOARDING', 'EXIT_HANDOVER', 'EXIT_ASSET');
CREATE TYPE "ChecklistCategory" AS ENUM ('DOCUMENT', 'FORM', 'IT', 'ASSET', 'INDUCTION', 'HANDOVER', 'OTHER');
CREATE TYPE "BgvStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'CLEAR', 'DISCREPANCY');

-- The candidate profile an employee was made from (read-only link; the profile keeps working without it).
ALTER TABLE "Employee" ADD COLUMN "profileId" TEXT;
CREATE UNIQUE INDEX "Employee_profileId_key" ON "Employee"("profileId");
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Which document-request link an uploaded vault document came through.
ALTER TABLE "VaultDoc" ADD COLUMN "requestId" TEXT, ADD COLUMN "requestKey" TEXT;

CREATE TABLE "Onboarding" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "dayOneDetails" TEXT,
    "welcomeSentAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Onboarding_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChecklistItem" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "scope" "ChecklistScope" NOT NULL,
    "category" "ChecklistCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "dueOn" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "note" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChecklistTemplate" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocRequest" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "items" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "remindersSent" INTEGER NOT NULL DEFAULT 0,
    "lastReminderAt" TIMESTAMP(3),

    CONSTRAINT "DocRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BgvCheck" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "vendor" TEXT,
    "status" "BgvStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedOn" TIMESTAMP(3) NOT NULL,
    "completedOn" TIMESTAMP(3),
    "note" TEXT,
    "reportDocId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BgvCheck_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Onboarding_employeeId_key" ON "Onboarding"("employeeId");
CREATE INDEX "Onboarding_clientId_idx" ON "Onboarding"("clientId");
CREATE INDEX "ChecklistItem_employeeId_scope_idx" ON "ChecklistItem"("employeeId", "scope");
CREATE UNIQUE INDEX "ChecklistTemplate_clientId_key" ON "ChecklistTemplate"("clientId");
CREATE UNIQUE INDEX "DocRequest_tokenHash_key" ON "DocRequest"("tokenHash");
CREATE INDEX "DocRequest_employeeId_idx" ON "DocRequest"("employeeId");
CREATE INDEX "DocRequest_consultancyId_completedAt_revokedAt_idx" ON "DocRequest"("consultancyId", "completedAt", "revokedAt");
CREATE INDEX "BgvCheck_employeeId_idx" ON "BgvCheck"("employeeId");

ALTER TABLE "VaultDoc" ADD CONSTRAINT "VaultDoc_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "DocRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Onboarding" ADD CONSTRAINT "Onboarding_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChecklistTemplate" ADD CONSTRAINT "ChecklistTemplate_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocRequest" ADD CONSTRAINT "DocRequest_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BgvCheck" ADD CONSTRAINT "BgvCheck_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BgvCheck" ADD CONSTRAINT "BgvCheck_reportDocId_fkey" FOREIGN KEY ("reportDocId") REFERENCES "VaultDoc"("id") ON DELETE SET NULL ON UPDATE CASCADE;
