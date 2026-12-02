-- T11: offers, the candidate's answer, joining and the replacement guarantee.

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'CHANGES_REQUESTED', 'APPROVED', 'SENT', 'ACCEPTED', 'DECLINED', 'LAPSED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "JoiningStatus" AS ENUM ('PENDING', 'CONFIRMED', 'JOINED', 'DID_NOT_JOIN');

-- CreateTable
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'DRAFT',
    "designation" TEXT NOT NULL,
    "department" TEXT,
    "location" TEXT,
    "reportingTo" TEXT,
    "probationMonths" INTEGER,
    "noticeDays" INTEGER,
    "candidateAddress" TEXT,
    "ctc" INTEGER NOT NULL,
    "breakup" JSONB NOT NULL,
    "joiningDate" TIMESTAMP(3) NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "docId" TEXT,
    "approvalNote" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "sentAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "counterNote" TEXT,
    "declineReason" TEXT,
    "joining" "JoiningStatus" NOT NULL DEFAULT 'PENDING',
    "confirmedOn" TIMESTAMP(3),
    "joinedOn" TIMESTAMP(3),
    "didNotJoinReason" TEXT,
    "guaranteeDays" INTEGER NOT NULL DEFAULT 90,
    "guaranteeEndsOn" TIMESTAMP(3),
    "earlyExitOn" TIMESTAMP(3),
    "earlyExitReason" TEXT,
    "replacementRequisitionId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Offer_consultancyId_status_idx" ON "Offer"("consultancyId", "status");

-- CreateIndex
CREATE INDEX "Offer_profileId_idx" ON "Offer"("profileId");

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Offer" ADD CONSTRAINT "Offer_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
