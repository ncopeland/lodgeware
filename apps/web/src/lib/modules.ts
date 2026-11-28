import { notFound } from "next/navigation";
import { getLodge, getModules, type LodgeModuleFlags } from "@/lib/tenant";

export type ModuleName = keyof LodgeModuleFlags;

export async function getEnabledModules(): Promise<LodgeModuleFlags> {
  const lodge = await getLodge();
  return getModules(lodge);
}

/** Return 404 when a module is turned off for this lodge. */
export async function requireModule(name: ModuleName): Promise<LodgeModuleFlags> {
  const modules = await getEnabledModules();
  if (!modules[name]) notFound();
  return modules;
}
