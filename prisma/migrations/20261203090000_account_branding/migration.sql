-- T2: consultancy business details, branding (logo kept by storage key) and a user signature image.
ALTER TABLE "Consultancy" DROP COLUMN "logoUrl",
ADD COLUMN "pan" TEXT,
ADD COLUMN "contactEmail" TEXT,
ADD COLUMN "contactPhone" TEXT,
ADD COLUMN "bankAccountName" TEXT,
ADD COLUMN "bankAccountNo" TEXT,
ADD COLUMN "bankIfsc" TEXT,
ADD COLUMN "bankName" TEXT,
ADD COLUMN "upiId" TEXT,
ADD COLUMN "brandColor" TEXT,
ADD COLUMN "logoKey" TEXT,
ADD COLUMN "logoType" TEXT,
ADD COLUMN "logoUpdatedAt" TIMESTAMP(3),
ADD COLUMN "setupDismissedAt" TIMESTAMP(3);

ALTER TABLE "User" ADD COLUMN "signatureKey" TEXT,
ADD COLUMN "signatureType" TEXT;
