import assert from "node:assert/strict";
import { test } from "node:test";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";
import {
  arrangeAlbumOptions,
  galleryNewestFirst,
  uniqueAlbumSlugs,
} from "../src/lib/gallery.ts";

test("gallery pages and album filters sort newest takenAt first", async () => {
  await withTempPrisma(async (prisma) => {
    const lodge = await prisma.lodge.create({
      data: lodgeSeed("alpha", "Alpha Lodge"),
    });
    const other = await prisma.lodge.create({
      data: lodgeSeed("beta", "Beta Lodge"),
    });
    const rows = [
      { title: "old-a", album: "Alpha night", takenAt: new Date("2019-01-01"), sortOrder: 10 },
      { title: "mid-a", album: "Alpha night", takenAt: new Date("2022-06-01"), sortOrder: 20 },
      { title: "new-a", album: "Alpha night", takenAt: new Date("2024-12-01"), sortOrder: 30 },
      { title: "old-b", album: "Banquet", takenAt: new Date("2018-01-01"), sortOrder: 40 },
      { title: "new-b", album: "Banquet", takenAt: new Date("2025-01-15"), sortOrder: 50 },
      { title: "loose", album: null, takenAt: new Date("2023-05-01"), sortOrder: 60 },
    ];
    for (const r of rows) {
      await prisma.galleryItem.create({
        data: {
          lodgeId: lodge.id,
          title: r.title,
          imagePath: `/api/media/gallery/${r.title}.jpg`,
          album: r.album,
          takenAt: r.takenAt,
          sortOrder: r.sortOrder,
        },
      });
    }
    await prisma.galleryItem.create({
      data: {
        lodgeId: other.id,
        title: "other-new",
        imagePath: "/api/media/gallery/other.jpg",
        album: "Alpha night",
        takenAt: new Date("2026-01-01"),
        sortOrder: 1,
      },
    });

    const page1 = await prisma.galleryItem.findMany({
      where: { lodgeId: lodge.id },
      orderBy: galleryNewestFirst,
      skip: 0,
      take: 3,
    });
    assert.deepEqual(
      page1.map((i) => i.title),
      ["new-b", "new-a", "loose"],
    );

    const albumPage = await prisma.galleryItem.findMany({
      where: { lodgeId: lodge.id, album: "Alpha night" },
      orderBy: galleryNewestFirst,
      skip: 0,
      take: 12,
    });
    assert.deepEqual(
      albumPage.map((i) => i.title),
      ["new-a", "mid-a", "old-a"],
    );

    const grouped = await prisma.galleryItem.groupBy({
      by: ["album"],
      where: { lodgeId: lodge.id, album: { not: null } },
      _count: { _all: true },
      _min: { sortOrder: true },
    });
    const slugs = uniqueAlbumSlugs(
      grouped.map((g) => g.album).filter((n): n is string => Boolean(n)),
    );
    const albums = arrangeAlbumOptions(
      grouped
        .filter((g): g is typeof g & { album: string } => Boolean(g.album))
        .map((g) => ({
          name: g.album,
          slug: slugs.get(g.album) || g.album,
          count: g._count._all,
          sort: g._min.sortOrder ?? 0,
        })),
    );
    assert.deepEqual(
      albums.map((a) => [a.name, a.count]),
      [
        ["Alpha night", 3],
        ["Banquet", 2],
      ],
    );
    assert.equal(await prisma.galleryItem.count({ where: { lodgeId: lodge.id } }), 6);
    assert.equal(
      await prisma.galleryItem.count({
        where: { lodgeId: lodge.id, album: "Banquet" },
      }),
      2,
    );
  });
});
