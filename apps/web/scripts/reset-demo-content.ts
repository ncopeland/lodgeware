/**
 * Snapshot and restore public website content for a demo lodge.
 * Refuses to run unless DEMO_MODE or DEMO_AUTO_LOGIN is set, so a real lodge
 * is unchanged when those flags are absent.
 *
 *   npx tsx scripts/reset-demo-content.ts snapshot
 *   npx tsx scripts/reset-demo-content.ts reset
 *   npx tsx scripts/reset-demo-content.ts --nightly
 *
 * Nightly cron (only does anything when DEMO_NIGHTLY_RESET=1 as well):
 *   15 3 * * * cd /path/to/apps/web && npx tsx scripts/reset-demo-content.ts --nightly
 *
 * Member roster, minutes, ledger, chat, and petitions are not part of the snapshot.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  DEMO_RESET_EXCLUDED,
  DEMO_RESET_MODELS,
  demoContentResetAllowed,
  nightlyResetShouldRun,
} from "../src/lib/demo-mode";

const MODELS = DEMO_RESET_MODELS;

function snapshotDir(): string {
  return path.resolve(process.env.DEMO_SNAPSHOT_DIR?.trim() || path.join(process.cwd(), "data", "demo-snapshot"));
}

function tenantFile(): string {
  const explicit = process.env.TENANT_FILE?.trim();
  if (explicit) return path.resolve(explicit);
  const root = process.env.LODGEWARE_ROOT?.trim() || path.resolve(process.cwd(), "..", "..");
  const slug = (process.env.TENANT_SLUG || "").trim();
  return path.join(root, "tenants", `${slug}.json`);
}

function revive(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) ? new Date(value) : value;
  }
  return out;
}

async function assertDemo(command: string) {
  if (command === "--nightly" && !nightlyResetShouldRun(process.env)) {
    console.log("Nightly demo reset is off. Nothing was changed.");
    process.exit(0);
  }
  if (!demoContentResetAllowed(process.env)) {
    console.error("Refusing to snapshot or reset: set DEMO_AUTO_LOGIN=1 or DEMO_MODE=1 for this lodge only.");
    process.exit(1);
  }
  if (!process.env.TENANT_SLUG?.trim()) {
    console.error("TENANT_SLUG is required.");
    process.exit(1);
  }
}

async function main() {
  const command = process.argv[2] || "";
  if (command !== "snapshot" && command !== "reset" && command !== "--nightly") {
    console.error("Usage: reset-demo-content.ts snapshot|reset|--nightly");
    process.exit(1);
  }
  await assertDemo(command);
  const action = command === "--nightly" ? "reset" : command;
  const prisma = new PrismaClient();
  try {
    const slug = process.env.TENANT_SLUG!.trim();
    const lodge = await prisma.lodge.findUnique({ where: { slug } });
    if (!lodge) {
      console.error(`No lodge with slug ${slug}.`);
      process.exit(1);
    }
    const dir = snapshotDir();
    if (action === "snapshot") {
      await mkdir(dir, { recursive: true });
      const dump: Record<string, unknown[]> = {};
      for (const model of MODELS) {
        dump[model] = await (prisma as unknown as Record<string, { findMany: (q: unknown) => Promise<unknown[]> }>)[
          model
        ].findMany({ where: { lodgeId: lodge.id } });
      }
      await writeFile(path.join(dir, "content.json"), JSON.stringify({ slug, models: dump, excluded: DEMO_RESET_EXCLUDED }));
      await cp(tenantFile(), path.join(dir, "tenant.json"));
      const uploadRoot = path.resolve(process.env.UPLOAD_DIR || "./uploads");
      for (const area of ["gallery", "site"]) {
        const src = path.join(uploadRoot, slug, area);
        const dest = path.join(dir, "uploads", area);
        await rm(dest, { recursive: true, force: true });
        try {
          await cp(src, dest, { recursive: true });
        } catch {
          /* this lodge may not have that folder yet */
        }
      }
      console.log(`Saved demo snapshot for ${slug} in ${dir}.`);
      return;
    }

    const raw = JSON.parse(await readFile(path.join(dir, "content.json"), "utf8")) as {
      slug?: string;
      models?: Record<string, Record<string, unknown>[]>;
    };
    if (raw.slug !== slug) {
      console.error(`Snapshot is for ${raw.slug || "unknown"}, not ${slug}.`);
      process.exit(1);
    }
    for (const model of [...MODELS].reverse()) {
      await (prisma as unknown as Record<string, { deleteMany: (q: unknown) => Promise<unknown> }>)[model].deleteMany({
        where: { lodgeId: lodge.id },
      });
    }
    for (const model of MODELS) {
      const rows = (raw.models?.[model] || []).map((row) => revive(row));
      if (!rows.length) continue;
      await (prisma as unknown as Record<string, { createMany: (q: unknown) => Promise<unknown> }>)[model].createMany({
        data: rows,
      });
    }
    await cp(path.join(dir, "tenant.json"), tenantFile());
    const uploadRoot = path.resolve(process.env.UPLOAD_DIR || "./uploads");
    for (const area of ["gallery", "site"]) {
      const src = path.join(dir, "uploads", area);
      const dest = path.join(uploadRoot, slug, area);
      try {
        await rm(dest, { recursive: true, force: true });
        await cp(src, dest, { recursive: true });
      } catch {
        /* snapshot had no files for this area */
      }
    }
    console.log(`Restored public demo content for ${slug}. Member records were left as they are.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
