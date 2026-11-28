/**
 * Backfill GalleryItem.album and GalleryItem.takenAt from import titles
 * (and attributions). Safe to re-run: only fills null fields.
 *
 * Usage, from apps/web, with DATABASE_URL set:
 *   npx tsx prisma/backfill-gallery-albums.ts
 */
import { PrismaClient } from "@prisma/client";
import { albumFromImportTitle, takenAtFromImport } from "../src/lib/gallery";

const prisma = new PrismaClient();

async function main() {
  const items = await prisma.galleryItem.findMany({
    select: {
      id: true,
      title: true,
      attribution: true,
      createdAt: true,
      album: true,
      takenAt: true,
    },
  });
  let albumUpdated = 0;
  let takenUpdated = 0;
  for (const item of items) {
    const data: { album?: string; takenAt?: Date } = {};
    if (item.album == null) {
      const album = albumFromImportTitle(item.title);
      if (album) data.album = album;
    }
    if (item.takenAt == null) {
      const taken =
        takenAtFromImport(item.title, item.attribution, item.createdAt) ??
        item.createdAt;
      if (taken) data.takenAt = taken;
    }
    if (!data.album && !data.takenAt) continue;
    await prisma.galleryItem.update({ where: { id: item.id }, data });
    if (data.album) albumUpdated += 1;
    if (data.takenAt) takenUpdated += 1;
  }
  console.log(
    `backfill-gallery-albums: rows=${items.length} album=${albumUpdated} takenAt=${takenUpdated}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
