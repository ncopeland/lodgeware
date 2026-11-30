import type { Metadata } from "next";
import { PushSettings } from "@/components/PushSettings";
import { requireModule } from "@/lib/modules";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  await requireModule("push");
  return (
    <>
      <h1>Notifications</h1>
      <p className="muted">
        Turn on notices for this phone or computer. You get a reminder before a meeting that
        has a set time, a notice when an officer adds or changes a meeting, and a notice when
        a trestleboard announcement is posted. Nothing is sent until you turn this on.
      </p>
      <PushSettings />
      <article className="card" style={{ marginTop: "1rem" }}>
        <h2>iPhone and iPad</h2>
        <p className="muted tiny">
          Apple only delivers web notifications after you install the lodge app from Safari
          (Add to Home Screen) and open it from the home screen. You need iOS 16.4 or later.
        </p>
      </article>
    </>
  );
}
