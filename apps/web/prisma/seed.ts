import { seedTestLodge } from "./seed-testlodge";
import { seedSampleLodge } from "./seed-sample";

/** Optional comma-separated slugs that must never be seeded from this tree. */
const RESERVED_SLUGS = new Set(
  (process.env.RESERVED_SLUGS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

async function main() {
  const slug = (process.env.TENANT_SLUG || "example").trim();
  if (RESERVED_SLUGS.has(slug)) {
    throw new Error(
      `Refusing to seed reserved slug "${slug}". Unset RESERVED_SLUGS or pick a different TENANT_SLUG.`,
    );
  }
  if (slug === "testlodge") {
    await seedTestLodge();
    return;
  }
  await seedSampleLodge(slug);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
