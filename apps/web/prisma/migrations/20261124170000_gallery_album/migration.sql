-- AlterTable
ALTER TABLE "GalleryItem" ADD COLUMN "album" TEXT;
ALTER TABLE "GalleryItem" ADD COLUMN "takenAt" DATETIME;

-- CreateIndex
CREATE INDEX "GalleryItem_lodgeId_sortOrder_idx" ON "GalleryItem"("lodgeId", "sortOrder");
CREATE INDEX "GalleryItem_lodgeId_album_sortOrder_idx" ON "GalleryItem"("lodgeId", "album", "sortOrder");
CREATE INDEX "GalleryItem_lodgeId_takenAt_idx" ON "GalleryItem"("lodgeId", "takenAt");
