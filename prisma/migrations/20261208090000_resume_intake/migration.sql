-- T7: resume intake. How a resume was read, client storage connections (keys encrypted), reader corrections, candidate education and employers.

-- AlterTable
ALTER TABLE "Consultancy" ADD COLUMN     "keepCorrections" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "education" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "employers" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "filesDeletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ResumeUpload" ADD COLUMN     "confidence" JSONB,
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "ocr" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rereadAt" TIMESTAMP(3),
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'UPLOAD',
ADD COLUMN     "sourceRef" TEXT,
ADD COLUMN     "sha256" TEXT;

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN     "resumeSha256" TEXT;

-- CreateTable
CREATE TABLE "StorageConnection" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "clientId" TEXT,
    "name" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT 'us-east-1',
    "bucket" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT '',
    "accessKeyEnc" TEXT NOT NULL,
    "secretKeyEnc" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    CONSTRAINT "StorageConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResumeCorrection" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "extracted" TEXT,
    "corrected" TEXT,
    "readerVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ResumeCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StorageConnection_consultancyId_idx" ON "StorageConnection"("consultancyId");

-- CreateIndex
CREATE INDEX "ResumeCorrection_consultancyId_field_idx" ON "ResumeCorrection"("consultancyId", "field");

-- CreateIndex
CREATE INDEX "ResumeUpload_consultancyId_sourceRef_idx" ON "ResumeUpload"("consultancyId", "sourceRef");

-- AddForeignKey
ALTER TABLE "StorageConnection" ADD CONSTRAINT "StorageConnection_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeCorrection" ADD CONSTRAINT "ResumeCorrection_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
