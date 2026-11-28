import assert from "node:assert/strict";
import { test } from "node:test";
import {
  albumFromImportTitle,
  albumSlug,
  arrangeAlbumOptions,
  DEFAULT_PER_PAGE,
  galleryHref,
  galleryThumbSrc,
  isYearAlbum,
  pageWindow,
  parseGalleryQuery,
  takenAtFromImport,
  uniqueAlbumSlugs,
} from "../src/lib/gallery.ts";

test("albumFromImportTitle uses real source names and years for untitled or dated groups", () => {
  assert.equal(
    albumFromImportTitle("Steve Wright 3rd degree, August 28, 2013"),
    "Steve Wright 3rd degree",
  );
  assert.equal(
    albumFromImportTitle("Rose on the Altar play, October 4, 2019"),
    "Rose on the Altar play",
  );
  assert.equal(albumFromImportTitle("Cover photos, June 6, 2012"), "Cover photos");
  assert.equal(
    albumFromImportTitle("Railroad Avenue Cleanup, November 3, 2014"),
    "Railroad Avenue Cleanup",
  );
  assert.equal(
    albumFromImportTitle("March dining out - Cool Basil, March 25, 2019"),
    "March dining out - Cool Basil",
  );
  assert.equal(
    albumFromImportTitle("Profile pictures?, September 22, 2022"),
    "Profile pictures?",
  );
  assert.equal(
    albumFromImportTitle("Untitled album (11 items), January 5, 2012"),
    "2012",
  );
  assert.equal(
    albumFromImportTitle("Untitled album (8 items), October 11, 2012"),
    "2012",
  );
  assert.equal(albumFromImportTitle("January 23, 2024"), "2024");
  assert.equal(albumFromImportTitle("August 12, 2026"), "2026");
  assert.equal(
    albumFromImportTitle("Example Lodge float, 2002 (photo 1)"),
    "Example Lodge float, 2002",
  );
  assert.equal(
    albumFromImportTitle("Example Lodge float, 2002 (photo 2)"),
    "Example Lodge float, 2002",
  );
  assert.equal(albumFromImportTitle("Lodge officers, 2003"), "Lodge officers, 2003");
  assert.equal(albumFromImportTitle("Historic temple exterior"), null);
  assert.equal(albumFromImportTitle("1723 Scottish apron"), null);
  assert.equal(albumFromImportTitle(""), null);
});

test("takenAtFromImport parses title dates and keeps createdAt time on the same day", () => {
  const created = new Date("2024-01-23T18:53:00.000Z");
  assert.equal(
    takenAtFromImport("January 23, 2024", null, created)?.toISOString(),
    "2024-01-23T18:53:00.000Z",
  );
  assert.equal(
    takenAtFromImport(
      "Rose on the Altar play, October 4, 2019",
      "Example Lodge Facebook, October 4, 2019",
      new Date("2019-10-04T14:07:00.000Z"),
    )?.toISOString(),
    "2019-10-04T14:07:00.000Z",
  );
  // Historic imports were stamped with the load date; use the year from the title.
  assert.equal(
    takenAtFromImport(
      "Example Lodge float, 2002 (photo 1)",
      "example-lodge.org Pictures page",
      new Date("2026-11-24T03:48:22.205Z"),
    )?.toISOString(),
    "2002-01-01T00:00:00.000Z",
  );
  assert.equal(
    takenAtFromImport("Lodge officers, 2003")?.toISOString(),
    "2003-01-01T00:00:00.000Z",
  );
  assert.equal(
    takenAtFromImport(
      "Untitled album (11 items), January 5, 2012",
    )?.toISOString(),
    "2012-01-05T00:00:00.000Z",
  );
  assert.equal(
    takenAtFromImport(
      "Cover photos, January 8, 2017",
      "Example Lodge Facebook, January 8, 2017",
    )?.toISOString(),
    "2017-01-08T00:00:00.000Z",
  );
  assert.equal(takenAtFromImport("Historic temple exterior"), null);
});

test("parseGalleryQuery defaults and clamps per-page options", () => {
  assert.deepEqual(parseGalleryQuery({}), {
    page: 1,
    per: DEFAULT_PER_PAGE,
    albumSlug: null,
  });
  assert.deepEqual(parseGalleryQuery({ page: "3", per: "48" }), {
    page: 3,
    per: 48,
    albumSlug: null,
  });
  assert.deepEqual(parseGalleryQuery({ page: "0", per: "13", album: "  " }), {
    page: 1,
    per: 24,
    albumSlug: null,
  });
  assert.equal(parseGalleryQuery({ per: "12" }).per, 12);
  assert.equal(parseGalleryQuery({ per: "96" }).per, 96);
  assert.equal(parseGalleryQuery({ album: "rose-on-the-altar-play" }).albumSlug, "rose-on-the-altar-play");
});

test("galleryHref is shareable and omits default page and per", () => {
  assert.equal(galleryHref({}), "/gallery");
  assert.equal(galleryHref({ page: 1, per: 24 }), "/gallery");
  assert.equal(galleryHref({ page: 3, per: 48 }), "/gallery?per=48&page=3");
  assert.equal(
    galleryHref({ album: "steve-wright-3rd-degree", page: 2, per: 24 }),
    "/gallery?album=steve-wright-3rd-degree&page=2",
  );
});

test("albumSlug and uniqueAlbumSlugs", () => {
  assert.equal(albumSlug("Rose on the Altar play"), "rose-on-the-altar-play");
  assert.equal(albumSlug("Steve Wright 3rd degree"), "steve-wright-3rd-degree");
  assert.equal(albumSlug("Profile pictures?"), "profile-pictures");
  assert.equal(albumSlug("2012"), "2012");
  const slugs = uniqueAlbumSlugs(["Alpha", "Alpha!", "Beta"]);
  assert.equal(slugs.get("Alpha"), "alpha");
  assert.equal(slugs.get("Alpha!"), "alpha-2");
  assert.equal(slugs.get("Beta"), "beta");
});

test("pageWindow includes ends, current neighbors, and ellipses", () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageWindow(10, 68), [1, "ellipsis", 8, 9, 10, 11, 12, "ellipsis", 68]);
});

test("galleryThumbSrc appends thumb=1", () => {
  assert.equal(
    galleryThumbSrc("/api/media/gallery/abc.jpg"),
    "/api/media/gallery/abc.jpg?thumb=1",
  );
  assert.equal(
    galleryThumbSrc("/gallery/temple4a.webp"),
    "/gallery/temple4a.webp?thumb=1",
  );
});

test("arrangeAlbumOptions lists named albums then years newest-first", () => {
  const arranged = arrangeAlbumOptions([
    { name: "2012", slug: "2012", count: 42, sort: 100 },
    { name: "2026", slug: "2026", count: 77, sort: 15000 },
    { name: "Steve Wright 3rd degree", slug: "steve-wright-3rd-degree", count: 3, sort: 870 },
    { name: "Rose on the Altar play", slug: "rose-on-the-altar-play", count: 28, sort: 7160 },
  ]);
  assert.deepEqual(
    arranged.map((a) => a.name),
    ["Rose on the Altar play", "Steve Wright 3rd degree", "2026", "2012"],
  );
  assert.equal(isYearAlbum("2024"), true);
  assert.equal(isYearAlbum("Cover photos"), false);
});
