import path from "path";
import { exportLodge } from "../src/lib/lodge-archive";

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  const pref = name + "=";
  const hit = process.argv.find((a) => a.startsWith(pref));
  return hit ? hit.slice(pref.length) : fallback;
}

function has(name: string) {
  return process.argv.includes(name);
}

async function main() {
  const lodge = arg("--lodge") || process.env.TENANT_SLUG;
  const out =
    arg("--out") ||
    path.resolve(`./lodgeware-${lodge || "lodge"}-export.tgz`);
  if (!lodge) {
    console.error("Usage: npm run lodge:export -- --lodge <id-or-slug> --out file.tgz [--include-auth]");
    process.exit(2);
  }
  if (has("--include-auth")) {
    console.error("NOTE: this archive will include password hashes. Store it like a secret.");
  }
  const result = await exportLodge({
    lodgeIdOrSlug: lodge,
    outFile: out,
    includeAuth: has("--include-auth"),
  });
  const counts = result.manifest.counts as Record<string, number>;
  const summary = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k}=${n}`)
    .join(" ");
  console.log(`Exported ${result.manifest.source.slug} to ${result.out}`);
  console.log(`format v${result.manifest.formatVersion} counts: ${summary}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
