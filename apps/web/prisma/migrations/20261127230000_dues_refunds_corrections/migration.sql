-- AlterTable: dues refunds and corrections (additive; existing payments become kind = 'payment')
ALTER TABLE "DuesPayment" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'payment';
ALTER TABLE "DuesPayment" ADD COLUMN "reason" TEXT;
ALTER TABLE "DuesPayment" ADD COLUMN "voidedAt" DATETIME;
ALTER TABLE "DuesPayment" ADD COLUMN "voidedBy" TEXT;
ALTER TABLE "DuesPayment" ADD COLUMN "voidReason" TEXT;
