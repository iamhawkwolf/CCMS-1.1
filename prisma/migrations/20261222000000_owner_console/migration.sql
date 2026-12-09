-- T45: owner console. Additive only: new columns on "Consultancy" (all with a default or null), new tables, new enums.

-- CreateEnum
CREATE TYPE "ConsultancyStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "BillingMethod" AS ENUM ('UPI', 'BANK', 'RAZORPAY');

-- CreateEnum
CREATE TYPE "BillingPaymentStatus" AS ENUM ('PAID', 'FAILED');

-- CreateEnum
CREATE TYPE "BillingSubStatus" AS ENUM ('CREATED', 'AUTHENTICATED', 'ACTIVE', 'PENDING', 'HALTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Consultancy" ADD COLUMN "status" "ConsultancyStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "pausedAt" TIMESTAMP(3),
ADD COLUMN "pausedReason" TEXT,
ADD COLUMN "paidUntil" TIMESTAMP(3),
ADD COLUMN "overdueSince" TIMESTAMP(3),
ADD COLUMN "billingEmail" TEXT;

-- CreateTable
CREATE TABLE "BillingPayment" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "status" "BillingPaymentStatus" NOT NULL DEFAULT 'PAID',
    "amountPaise" INTEGER NOT NULL,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "method" "BillingMethod" NOT NULL,
    "reference" TEXT,
    "periodFrom" TIMESTAMP(3),
    "periodTo" TIMESTAMP(3),
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "razorpayPaymentId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingSubscription" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "razorpaySubscriptionId" TEXT NOT NULL,
    "razorpayPlanId" TEXT NOT NULL,
    "plan" "Plan" NOT NULL,
    "status" "BillingSubStatus" NOT NULL DEFAULT 'CREATED',
    "authUrl" TEXT,
    "currentPeriodEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillingRazorpayPlan" (
    "plan" "Plan" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "razorpayPlanId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingRazorpayPlan_pkey" PRIMARY KEY ("plan","amountPaise")
);

-- CreateTable
CREATE TABLE "BillingEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillingPayment_razorpayPaymentId_key" ON "BillingPayment"("razorpayPaymentId");

-- CreateIndex
CREATE INDEX "BillingPayment_consultancyId_paidOn_idx" ON "BillingPayment"("consultancyId", "paidOn");

-- CreateIndex
CREATE UNIQUE INDEX "BillingSubscription_consultancyId_key" ON "BillingSubscription"("consultancyId");

-- CreateIndex
CREATE UNIQUE INDEX "BillingSubscription_razorpaySubscriptionId_key" ON "BillingSubscription"("razorpaySubscriptionId");

-- AddForeignKey
ALTER TABLE "BillingPayment" ADD CONSTRAINT "BillingPayment_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillingSubscription" ADD CONSTRAINT "BillingSubscription_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
