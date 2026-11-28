import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function withTempPrisma<T>(
  fn: (prisma: PrismaClient, dir: string, dbUrl: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "lw-unit-"));
  const db = path.join(dir, "dev.db");
  const dbUrl = `file:${db}`;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: WEB,
    env: { ...process.env, DATABASE_URL: dbUrl, NODE_ENV: "test" },
    stdio: "pipe",
  });
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  try {
    return await fn(prisma, dir, dbUrl);
  } finally {
    await prisma.$disconnect();
    await rm(dir, { recursive: true, force: true });
  }
}

export function lodgeSeed(slug: string, name: string) {
  return {
    slug,
    name,
    number: slug === "alpha" ? "1" : "2",
    jurisdiction: "Iowa",
    city: "Testville",
    state: "IA",
  };
}
