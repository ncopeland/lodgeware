/** Resolve lodge-owned payment provider credentials from tenant env key names. */

import type { TenantConfig } from "@/lib/tenant";
import type { PayProvider } from "@/lib/payments/types";

export function getStripeEnvKeys(tenant: TenantConfig) {
  const s = tenant.payments?.providers?.stripe;
  return {
    secret: process.env[s?.secretKeyEnv || "STRIPE_SECRET_KEY"]?.trim() || "",
    publishable:
      process.env[s?.publishableKeyEnv || "STRIPE_PUBLISHABLE_KEY"]?.trim() ||
      "",
    webhookSecret:
      process.env[s?.webhookSecretEnv || "STRIPE_WEBHOOK_SECRET"]?.trim() || "",
    statementDescriptor: s?.statementDescriptor || "LODGE PAYMENT",
  };
}

/** True when lodge Stripe pipe is on and secret key is present (never use Ilion SaaS keys). */
export function lodgeStripeReady(tenant: TenantConfig): boolean {
  // Product switch: modules.stripe must be on. Off unless a lodge opts in.
  if (!tenant.modules?.stripe) return false;
  const payments = tenant.payments;
  const stripe = payments?.providers?.stripe;
  if (!payments?.enabled || !stripe?.enabled) return false;
  const { secret } = getStripeEnvKeys(tenant);
  return Boolean(secret);
}

export function parseMoneyToCents(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const dollars = Number(cleaned);
  if (!Number.isFinite(dollars) || dollars <= 0) return null;
  return Math.round(dollars * 100);
}

/**
 * Petition "Fee Enclosed". Blank and zero are no fee. A positive amount is
 * cents. Anything else is not a dollar amount.
 */
export function petitionFeeCents(
  raw: string,
): { ok: true; cents: number } | { ok: false } {
  const text = raw.trim();
  if (!text) return { ok: true, cents: 0 };
  const cents = parseMoneyToCents(text);
  if (cents != null) return { ok: true, cents };
  const zero = text.replace(/[$,\s]/g, "");
  if (/^0(?:\.0{1,2})?$/.test(zero)) return { ok: true, cents: 0 };
  return { ok: false };
}

export function siteOrigin(): string {
  const explicit =
    process.env.SITE_URL?.trim().replace(/\/$/, "") ||
    process.env.NEXTAUTH_URL?.trim().replace(/\/$/, "") ||
    process.env.AUTH_URL?.trim().replace(/\/$/, "");
  if (explicit) return explicit;
  const port = process.env.PORT?.trim();
  return port ? `http://127.0.0.1:${port}` : "http://127.0.0.1";
}

export type CheckoutKind = "dues" | "petition_fee";

export function assertProvider(id: string): asserts id is PayProvider {
  if (id !== "stripe" && id !== "paypal") {
    throw new Error(`Unknown payment provider: ${id}`);
  }
}
