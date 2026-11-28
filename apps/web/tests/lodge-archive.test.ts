import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

test("export produces an archive and a second lodge is not included", async () => {
  await withTempPrisma(async (prisma, dir, dbUrl) => {
    const a = await prisma.lodge.create({ data: lodgeSeed("alpha", "Alpha Lodge") });
    const b = await prisma.lodge.create({ data: lodgeSeed("beta", "Beta Lodge") });
    await prisma.contentPage.create({
      data: { lodgeId: a.id, slug: "history", title: "Alpha history", body: "only alpha" },
    });
    await prisma.contentPage.create({
      data: { lodgeId: b.id, slug: "history", title: "Beta secret", body: "must not export" },
    });
    const root = path.join(dir, "root");
    await mkdir(path.join(root, "tenants"), { recursive: true });
    const tenant = { slug: "alpha", name: "Alpha Lodge", modules: {} };
    await writeFile(path.join(root, "tenants", "alpha.json"), JSON.stringify(tenant));
    process.env.DATABASE_URL = dbUrl;
    process.env.TENANT_SLUG = "alpha";
    process.env.TENANT_FILE = path.join(root, "tenants", "alpha.json");
    process.env.LODGEWARE_ROOT = root;
    process.env.LODGEWARE_DATA = dir;

    const { exportLodge } = await import("../src/lib/lodge-archive.ts");
    const outFile = path.join(dir, "alpha.tgz");
    await exportLodge({
      lodgeIdOrSlug: "alpha",
      outFile,
      siteOrigin: "http://alpha.example",
    });
    const st = await stat(outFile);
    assert.ok(st.size > 0, "archive should be non-empty");

    const { execFileSync } = await import("node:child_process");
    const listing = execFileSync("tar", ["-tzf", outFile], { encoding: "utf8" });
    assert.ok(listing.includes("data.json"), listing);
    const dataJson = execFileSync("tar", ["-xOf", outFile, "data.json"], {
      encoding: "utf8",
    });
    assert.ok(dataJson.includes("Alpha history"));
    assert.ok(!dataJson.includes("Beta secret"), "other lodge content leaked into export");
  });
});
