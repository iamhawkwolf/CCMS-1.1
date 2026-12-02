-- T12: placement fee terms per client, the fee invoice made on joining, and credit notes.

-- CreateEnum
CREATE TYPE "PlacementFeeKind" AS ENUM ('PERCENT', 'FIXED');

-- AlterTable
ALTER TABLE "Consultancy" ADD COLUMN     "nextCreditNoteNo" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "feeFixedPaise" INTEGER,
ADD COLUMN     "feeKind" "PlacementFeeKind",
ADD COLUMN     "feePercent" DECIMAL(5,2),
ADD COLUMN     "feeTermsDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "guaranteeDays" INTEGER NOT NULL DEFAULT 90;

-- AlterTable
ALTER TABLE "Offer" ADD COLUMN     "feePaise" INTEGER,
ADD COLUMN     "invoiceId" TEXT;

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "subtotalPaise" INTEGER NOT NULL,
    "cgstPaise" INTEGER NOT NULL DEFAULT 0,
    "sgstPaise" INTEGER NOT NULL DEFAULT 0,
    "igstPaise" INTEGER NOT NULL DEFAULT 0,
    "totalPaise" INTEGER NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditNote_invoiceId_idx" ON "CreditNote"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_consultancyId_number_key" ON "CreditNote"("consultancyId", "number");

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
