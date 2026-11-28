-- AlterTable: dues charge voids (additive; existing rows are unaffected)
ALTER TABLE "DuesCharge" ADD COLUMN "voidedAt" DATETIME;
ALTER TABLE "DuesCharge" ADD COLUMN "voidedBy" TEXT;
ALTER TABLE "DuesCharge" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "DuesCharge" ADD COLUMN "voidPrevStatus" TEXT;

-- AlterTable: officer-created custom pages (built-in pages keep custom = false)
ALTER TABLE "ContentPage" ADD COLUMN "custom" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ContentPage" ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;
