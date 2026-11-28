import path from "path";
import { importLodge } from "../src/lib/lodge-archive";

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
  const archive = arg("--in") || arg("--archive");
  const slug = arg("--slug");
  if (!archive || !slug) {
    console.error(
      "Usage: npm run lodge:import -- --in file.tgz --slug <new-slug> [--include-auth] [--data-dir DIR]",
    );
    process.exit(2);
  }
  const result = await importLodge({
    archiveFile: path.resolve(archive),
    slug,
    includeAuth: has("--include-auth"),
    dataDir: arg("--data-dir"),
  });
  const summary = Object.entries(result.counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k}=${n}`)
    .join(" ");
  console.log(`Imported ${result.manifest.source.slug} -> ${result.slug} (new lodge id remapped)`);
  console.log(`counts: ${summary}`);
  console.log(`includeAuth=${result.includeAuth}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
