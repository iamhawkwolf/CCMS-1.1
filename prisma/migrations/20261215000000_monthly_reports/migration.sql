-- T24: monthly branded report per client: plan (day, recipients) and the reports made.
-- CreateTable
CREATE TABLE "ReportPlan" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "sendDay" INTEGER NOT NULL DEFAULT 5,
    "holdForApproval" BOOLEAN NOT NULL DEFAULT false,
    "emails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "whatsapp" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastPeriod" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyReport" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "summaryNote" TEXT,
    "data" JSONB NOT NULL,
    "shareToken" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "sentById" TEXT,
    "sentTo" JSONB,

    CONSTRAINT "MonthlyReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportPlan_clientId_key" ON "ReportPlan"("clientId");

-- CreateIndex
CREATE INDEX "ReportPlan_consultancyId_idx" ON "ReportPlan"("consultancyId");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyReport_shareToken_key" ON "MonthlyReport"("shareToken");

-- CreateIndex
CREATE INDEX "MonthlyReport_consultancyId_period_idx" ON "MonthlyReport"("consultancyId", "period");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyReport_clientId_period_key" ON "MonthlyReport"("clientId", "period");

-- AddForeignKey
ALTER TABLE "ReportPlan" ADD CONSTRAINT "ReportPlan_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyReport" ADD CONSTRAINT "MonthlyReport_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

