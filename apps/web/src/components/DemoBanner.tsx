import { getSession } from "@/lib/auth";
import { DEMO_BANNER_TEXT, demoAutoLoginEnabled, isDemoSecretaryEmail } from "@/lib/demo-mode";

export async function DemoBanner() {
  if (!demoAutoLoginEnabled(process.env)) return null;
  const session = await getSession();
  if (!isDemoSecretaryEmail(session?.user?.email)) return null;
  return (
    <p
      role="status"
      style={{
        margin: 0,
        padding: "0.45rem 0.75rem",
        background: "var(--primary)",
        color: "var(--on-primary, var(--paper))",
        textAlign: "center",
      }}
    >
      {DEMO_BANNER_TEXT}
    </p>
  );
}
