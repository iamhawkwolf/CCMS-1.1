-- T34: public job links, their views, and the applications that come back through them.

-- CreateEnum
CREATE TYPE "JobApplicationStatus" AS ENUM ('RECEIVED', 'HELD');

-- AlterEnum
ALTER TYPE "CandidateSource" ADD VALUE 'JOB_LINK';

-- CreateTable
CREATE TABLE "JobLink" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenEnc" TEXT,
    "fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "showClient" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobLinkView" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipTag" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "JobLinkView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobApplication" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "linkId" TEXT,
    "candidateId" TEXT,
    "status" "JobApplicationStatus" NOT NULL DEFAULT 'RECEIVED',
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phoneKey" TEXT,
    "emailKey" TEXT,
    "currentCompany" TEXT,
    "noticeDays" INTEGER,
    "expectedCtc" INTEGER,
    "resumeName" TEXT,
    "uploadId" TEXT,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "ipTag" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobApplication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobLink_tokenHash_key" ON "JobLink"("tokenHash");

-- CreateIndex
CREATE INDEX "JobLink_requisitionId_createdAt_idx" ON "JobLink"("requisitionId", "createdAt");

-- CreateIndex
CREATE INDEX "JobLink_consultancyId_idx" ON "JobLink"("consultancyId");

-- CreateIndex
CREATE INDEX "JobLinkView_linkId_viewedAt_idx" ON "JobLinkView"("linkId", "viewedAt");

-- CreateIndex
CREATE INDEX "JobApplication_requisitionId_createdAt_idx" ON "JobApplication"("requisitionId", "createdAt");

-- CreateIndex
CREATE INDEX "JobApplication_linkId_idx" ON "JobApplication"("linkId");

-- CreateIndex
CREATE INDEX "JobApplication_candidateId_idx" ON "JobApplication"("candidateId");

-- CreateIndex
CREATE INDEX "JobApplication_consultancyId_phoneKey_idx" ON "JobApplication"("consultancyId", "phoneKey");

-- CreateIndex
CREATE INDEX "JobApplication_consultancyId_emailKey_idx" ON "JobApplication"("consultancyId", "emailKey");

-- AddForeignKey
ALTER TABLE "JobLink" ADD CONSTRAINT "JobLink_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "Requisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobLinkView" ADD CONSTRAINT "JobLinkView_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "JobLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobApplication" ADD CONSTRAINT "JobApplication_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "Requisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobApplication" ADD CONSTRAINT "JobApplication_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "JobLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobApplication" ADD CONSTRAINT "JobApplication_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
