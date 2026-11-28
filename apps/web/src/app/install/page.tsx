import { loadTenantFile } from "@/lib/tenant";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";
import type { Metadata } from "next";
import { InstallHints } from "@/components/InstallHints";

export const metadata: Metadata = { title: "Install app" };
export const dynamic = "force-dynamic";

export default function InstallPage() {
  const tenant = loadTenantFile();
  const lodgeName = lodgeDisplayName(tenant);

  return (
    <div className="wrap section install-page">
      <h1>Install on your phone or computer</h1>
      <p className="lead-mobile">
        Install {lodgeName} like an app. It opens full screen, loads fast, and
        works on a slow connection. It&apos;s still just this website, so
        there&apos;s nothing to download from an app store.
      </p>
      <InstallHints
        appName={getPublicCopy(tenant).applicationName ?? "LodgeWare"}
      />
    </div>
  );
}
