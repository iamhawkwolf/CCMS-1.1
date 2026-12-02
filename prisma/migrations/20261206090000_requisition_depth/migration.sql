-- T5: requisition depth. Source, details, recruiter, hold/cancel/reopen, activity history and saved list views.
-- Adds enum values only (no row uses them in this script), so it is safe on a database that already has requisitions.
-- CreateEnum
CREATE TYPE "RequisitionPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "RequisitionEventKind" AS ENUM ('CREATED', 'UPDATED', 'ASSIGNED', 'HELD', 'CANCELLED', 'REOPENED', 'CLOSED', 'DUPLICATED');

-- AlterEnum
ALTER TYPE "RequisitionStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.

ALTER TYPE "RequisitionSource" ADD VALUE 'PHONE';
ALTER TYPE "RequisitionSource" ADD VALUE 'WHATSAPP';
ALTER TYPE "RequisitionSource" ADD VALUE 'EMAIL';

-- AlterTable
ALTER TABLE "Requisition" ADD COLUMN     "duplicatedFromId" TEXT,
ADD COLUMN     "experienceMax" INTEGER,
ADD COLUMN     "experienceMin" INTEGER,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "noticeMaxDays" INTEGER,
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "priority" "RequisitionPriority" NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "statusChangedAt" TIMESTAMP(3),
ADD COLUMN     "statusReason" TEXT;

-- CreateTable
CREATE TABLE "RequisitionEvent" (
    "id" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "kind" "RequisitionEventKind" NOT NULL,
    "actorId" TEXT,
    "reason" TEXT,
    "data" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RequisitionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedView" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RequisitionEvent_requisitionId_at_idx" ON "RequisitionEvent"("requisitionId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "SavedView_userId_kind_name_key" ON "SavedView"("userId", "kind", "name");

-- CreateIndex
CREATE INDEX "Requisition_ownerId_idx" ON "Requisition"("ownerId");

-- AddForeignKey
ALTER TABLE "Requisition" ADD CONSTRAINT "Requisition_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequisitionEvent" ADD CONSTRAINT "RequisitionEvent_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "Requisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedView" ADD CONSTRAINT "SavedView_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
