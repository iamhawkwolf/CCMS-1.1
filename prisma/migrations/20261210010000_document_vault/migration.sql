-- T14: the document vault: documents with versions, expiring share links and an access log.
CREATE TYPE "VaultCategory" AS ENUM ('CONTRACT', 'POLICY', 'ID', 'EDUCATION', 'EMPLOYMENT', 'BANK', 'LETTER', 'STATUTORY', 'BGV', 'ATTENDANCE', 'OTHER');

CREATE TABLE "VaultDoc" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "employeeId" TEXT,
    "category" "VaultCategory" NOT NULL,
    "title" TEXT NOT NULL,
    "period" TEXT,
    "expiresOn" TIMESTAMP(3),
    "clientVisible" BOOLEAN NOT NULL DEFAULT false,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMP(3),
    "deletedById" TEXT,
    "createdById" TEXT,
    "createdByLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultDoc_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VaultVersion" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "fileKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "note" TEXT,
    "uploadedById" TEXT,
    "uploadedByLabel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VaultLink" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" TIMESTAMP(3),

    CONSTRAINT "VaultLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VaultAccess" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "versionId" TEXT,
    "userId" TEXT,
    "linkId" TEXT,
    "action" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VaultAccess_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "VaultDoc_consultancyId_clientId_deletedAt_idx" ON "VaultDoc"("consultancyId", "clientId", "deletedAt");
CREATE INDEX "VaultDoc_employeeId_idx" ON "VaultDoc"("employeeId");
CREATE INDEX "VaultDoc_expiresOn_idx" ON "VaultDoc"("expiresOn");
CREATE UNIQUE INDEX "VaultVersion_docId_version_key" ON "VaultVersion"("docId", "version");
CREATE UNIQUE INDEX "VaultLink_tokenHash_key" ON "VaultLink"("tokenHash");
CREATE INDEX "VaultLink_docId_idx" ON "VaultLink"("docId");
CREATE INDEX "VaultAccess_docId_at_idx" ON "VaultAccess"("docId", "at");

ALTER TABLE "VaultDoc" ADD CONSTRAINT "VaultDoc_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VaultDoc" ADD CONSTRAINT "VaultDoc_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VaultVersion" ADD CONSTRAINT "VaultVersion_docId_fkey" FOREIGN KEY ("docId") REFERENCES "VaultDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VaultLink" ADD CONSTRAINT "VaultLink_docId_fkey" FOREIGN KEY ("docId") REFERENCES "VaultDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VaultAccess" ADD CONSTRAINT "VaultAccess_docId_fkey" FOREIGN KEY ("docId") REFERENCES "VaultDoc"("id") ON DELETE CASCADE ON UPDATE CASCADE;
