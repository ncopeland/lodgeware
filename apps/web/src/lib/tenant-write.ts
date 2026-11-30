import { copyFileSync, existsSync, renameSync, writeFileSync } from "fs";
import { randomBytes } from "crypto";
import { tenantConfigPath, type TenantConfig } from "@/lib/tenant";

/** Atomic tenant.json write. Keeps the previous file as tenant.json.prev. */
export function writeTenantConfig(next: TenantConfig) {
  const dest = tenantConfigPath();
  const tmp = `${dest}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o644 });
  if (existsSync(dest)) copyFileSync(dest, `${dest}.prev`);
  renameSync(tmp, dest);
}
