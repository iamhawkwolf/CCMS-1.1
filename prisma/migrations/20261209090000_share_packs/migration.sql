-- T8: sharing profiles with the client. The sheet's summary fields, share packs with view tracking.

-- AlterTable
ALTER TABLE "Profile" ADD COLUMN     "pitch" TEXT,
ADD COLUMN     "reasonForChange" TEXT;

-- CreateTable
CREATE TABLE "SharePack" (
    "id" TEXT NOT NULL,
    "consultancyId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "note" TEXT,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SharePack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SharePackItem" (
    "packId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    CONSTRAINT "SharePackItem_pkey" PRIMARY KEY ("packId","profileId")
);

-- CreateTable
CREATE TABLE "SharePackView" (
    "id" TEXT NOT NULL,
    "packId" TEXT NOT NULL,
    "profileId" TEXT,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipTag" TEXT,
    "userAgent" TEXT,
    CONSTRAINT "SharePackView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SharePack_requisitionId_idx" ON "SharePack"("requisitionId");

-- CreateIndex
CREATE INDEX "SharePack_consultancyId_createdAt_idx" ON "SharePack"("consultancyId", "createdAt");

-- CreateIndex
CREATE INDEX "SharePackItem_profileId_idx" ON "SharePackItem"("profileId");

-- CreateIndex
CREATE INDEX "SharePackView_packId_viewedAt_idx" ON "SharePackView"("packId", "viewedAt");

-- AddForeignKey
ALTER TABLE "SharePack" ADD CONSTRAINT "SharePack_consultancyId_fkey" FOREIGN KEY ("consultancyId") REFERENCES "Consultancy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharePack" ADD CONSTRAINT "SharePack_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "Requisition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharePackItem" ADD CONSTRAINT "SharePackItem_packId_fkey" FOREIGN KEY ("packId") REFERENCES "SharePack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharePackItem" ADD CONSTRAINT "SharePackItem_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharePackView" ADD CONSTRAINT "SharePackView_packId_fkey" FOREIGN KEY ("packId") REFERENCES "SharePack"("id") ON DELETE CASCADE ON UPDATE CASCADE;
