-- AlterTable: short lodge name on the portal user, separate from the login role
ALTER TABLE "User" ADD COLUMN "lodgeName" TEXT;
