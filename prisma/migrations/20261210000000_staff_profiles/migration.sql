-- T15: staff profiles. Employee grows from a bare table into a full record, with job history and notes.
CREATE TYPE "EmployeeStatus" AS ENUM ('ONBOARDING', 'ACTIVE', 'ON_NOTICE', 'EXITED');

ALTER TABLE "Employee"
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "location" TEXT,
  ADD COLUMN "dateOfBirth" TIMESTAMP(3),
  ADD COLUMN "gender" TEXT,
  ADD COLUMN "address" TEXT,
  ADD COLUMN "emergencyName" TEXT,
  ADD COLUMN "emergencyPhone" TEXT,
  ADD COLUMN "managerId" TEXT,
  ADD COLUMN "probationEndsOn" TIMESTAMP(3),
  ADD COLUMN "noticeDays" INTEGER,
  ADD COLUMN "annualCtc" INTEGER,
  ADD COLUMN "panEnc" TEXT,
  ADD COLUMN "aadhaarEnc" TEXT,
  ADD COLUMN "bankAccountEnc" TEXT,
  ADD COLUMN "bankIfsc" TEXT,
  ADD COLUMN "bankName" TEXT,
  ADD COLUMN "uan" TEXT,
  ADD COLUMN "esiNo" TEXT,
  ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE TABLE "EmployeeJob" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "designation" TEXT,
    "department" TEXT,
    "managerId" TEXT,
    "annualCtc" INTEGER,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmployeeNote" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Employee_clientId_empCode_key" ON "Employee"("clientId", "empCode");
CREATE INDEX "Employee_clientId_status_idx" ON "Employee"("clientId", "status");
CREATE INDEX "EmployeeJob_employeeId_effectiveFrom_idx" ON "EmployeeJob"("employeeId", "effectiveFrom");
CREATE INDEX "EmployeeNote_employeeId_createdAt_idx" ON "EmployeeNote"("employeeId", "createdAt");

ALTER TABLE "Employee" ADD CONSTRAINT "Employee_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmployeeJob" ADD CONSTRAINT "EmployeeJob_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmployeeNote" ADD CONSTRAINT "EmployeeNote_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
