-- T6: candidate database. One record per person across requisitions, notes, tags, consent, do-not-submit and CSV imports.
-- Existing profiles are linked to candidates at the end of this script.
-- CreateEnum
CREATE TYPE "ConsentMethod" AS ENUM ('WRITTEN', 'EMAIL', 'WHATSAPP', 'VERBAL', 'ONLINE_FORM');

-- CreateEnum
CREATE TYPE "CandidateSource" AS ENUM ('MANUAL', 'REQUISITION', 'IMPORT');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('MAPPING', 'DONE');

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN     "candidateId" TEXT;

-- CreateTable
CREATE TABLE "Candidate" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "phoneKey" TEXT,
    "emailKey" TEXT,
    "currentCompany" TEXT,
    "location" TEXT,
    "experienceYears" DECIMAL(4,1),
    "currentCtc" INTEGER,
    "expectedCtc" INTEGER,
    "noticeDays" INTEGER,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "skillKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" "CandidateSource" NOT NULL DEFAULT 'MANUAL',
    "consentMethod" "ConsentMethod",
    "consentAt" TIMESTAMP(3),
    "consentNote" TEXT,
    "consentById" TEXT,
    "doNotSubmit" BOOLEAN NOT NULL DEFAULT false,
    "doNotSubmitReason" TEXT,
    "doNotSubmitAt" TIMESTAMP(3),
    "doNotSubmitById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateNote" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateImport" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'MAPPING',
    "headers" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "mapping" JSONB,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Candidate_consultancyId_phoneKey_idx" ON "Candidate"("consultancyId", "phoneKey");

-- CreateIndex
CREATE INDEX "Candidate_consultancyId_emailKey_idx" ON "Candidate"("consultancyId", "emailKey");

-- CreateIndex
CREATE INDEX "Candidate_consultancyId_name_idx" ON "Candidate"("consultancyId", "name");

-- CreateIndex
CREATE INDEX "CandidateNote_candidateId_createdAt_idx" ON "CandidateNote"("candidateId", "createdAt");

-- CreateIndex
CREATE INDEX "CandidateImport_consultancyId_createdAt_idx" ON "CandidateImport"("consultancyId", "createdAt");

-- CreateIndex
CREATE INDEX "Profile_candidateId_idx" ON "Profile"("candidateId");

-- AddForeignKey
ALTER TABLE "Candidate" ADD CONSTRAINT "Candidate_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateNote" ADD CONSTRAINT "CandidateNote_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateImport" ADD CONSTRAINT "CandidateImport_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: every existing profile gets a candidate. One person is one candidate per consultancy: the same phone,
-- else the same email, else the profile on its own. The candidate takes its details from the newest profile.
-- The id is derived from the grouping key, so the two statements below always agree.
INSERT INTO "Candidate" ("id", "consultancyId", "name", "phone", "email", "phoneKey", "emailKey", "currentCompany", "experienceYears", "currentCtc", "expectedCtc", "noticeDays", "source", "createdAt", "updatedAt")
SELECT DISTINCT ON (g."gkey") 'cnd' || substr(md5(g."gkey"), 1, 22), g."consultancyId", g."name", g."phone", g."email", g."phoneKey", g."emailKey", g."currentCompany", g."experienceYears", g."currentCtc", g."expectedCtc", g."noticeDays", 'REQUISITION'::"CandidateSource", g."submittedAt", CURRENT_TIMESTAMP
FROM (
  SELECT p.*, r."consultancyId", r."consultancyId" || '|' || COALESCE('p:' || p."phoneKey", 'e:' || p."emailKey", 'i:' || p."id") AS "gkey"
  FROM "Profile" p JOIN "Requisition" r ON r."id" = p."requisitionId"
) g
ORDER BY g."gkey", g."submittedAt" DESC;

UPDATE "Profile" p
SET "candidateId" = 'cnd' || substr(md5(r."consultancyId" || '|' || COALESCE('p:' || p."phoneKey", 'e:' || p."emailKey", 'i:' || p."id")), 1, 22)
FROM "Requisition" r
WHERE r."id" = p."requisitionId";
