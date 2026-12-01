-- Per-account Web editor grant. Existing accounts stay off. Role codes are unchanged.
ALTER TABLE "User" ADD COLUMN "canEditSite" BOOLEAN NOT NULL DEFAULT false;
