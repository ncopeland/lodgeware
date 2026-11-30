import Link from "next/link";
import { getLodge, getModules, loadTenantFile } from "@/lib/tenant";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";
import type { Metadata } from "next";
import { InstallHints } from "@/components/InstallHints";

export const metadata: Metadata = { title: "Install app" };
export const dynamic = "force-dynamic";

export default async function InstallPage() {
  const tenant = loadTenantFile();
  const lodgeName = lodgeDisplayName(tenant);
  let pushOn = false;
  try {
    pushOn = getModules(await getLodge()).push === true;
  } catch {
    pushOn = false;
  }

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
      {pushOn ? (
        <article className="card" style={{ marginTop: "1rem" }}>
          <h2>Meeting notices</h2>
          <p>
            After you sign in, you can turn on alerts for this phone. Notices stay off until you
            enable them on the device.
          </p>
          <Link className="btn-submit push-install-link" href="/portal/notifications">
            Turn on notifications
          </Link>
        </article>
      ) : null}
    </div>
  );
}
