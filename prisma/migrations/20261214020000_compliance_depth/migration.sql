-- T20: compliance depth. A statutory rule library kept as versions with an effective-from date, a log of changes to it,
-- per-client options for the reminder-type rules, renewable licences and registrations, and the day a filing was made.
ALTER TABLE "Task" ADD COLUMN "filedOn" TIMESTAMP(3);

CREATE TABLE "ComplianceRuleDef" (
    "id" TEXT NOT NULL,
    "kind" "ComplianceKind" NOT NULL,
    "code" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "frequency" JSONB NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "rates" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT,
    "note" TEXT,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedOn" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceRuleDef_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ComplianceRuleChange" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT,
    "kind" "ComplianceKind" NOT NULL,
    "state" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "affectedClients" INTEGER NOT NULL DEFAULT 0,
    "changedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComplianceRuleChange_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ClientComplianceOption" (
    "clientId" TEXT NOT NULL,
    "minWage" BOOLEAN NOT NULL DEFAULT false,
    "bonus" BOOLEAN NOT NULL DEFAULT false,
    "gratuity" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientComplianceOption_pkey" PRIMARY KEY ("clientId")
);

CREATE TABLE "ClientRegistration" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "number" TEXT,
    "issuedOn" TIMESTAMP(3),
    "expiresOn" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientRegistration_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ComplianceRuleDef_kind_state_idx" ON "ComplianceRuleDef"("kind", "state");
CREATE INDEX "ComplianceRuleChange_createdAt_idx" ON "ComplianceRuleChange"("createdAt");
CREATE INDEX "ClientRegistration_clientId_expiresOn_idx" ON "ClientRegistration"("clientId", "expiresOn");

ALTER TABLE "ClientComplianceOption" ADD CONSTRAINT "ClientComplianceOption_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientRegistration" ADD CONSTRAINT "ClientRegistration_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
