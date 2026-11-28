import { prisma } from "@/lib/db";
import { getLodge, getModules, loadTenantFile } from "@/lib/tenant";
import { lodgeStripeReady } from "@/lib/payments/config";
import { netPaidCents, statusFromPayments } from "@/lib/record-rules";

/** Stripe Pay Now is shown only when the module is on AND keys are present. */
export async function payNowStatus(): Promise<"off" | "unconfigured" | "ready"> {
  const lodge = await getLodge();
  const modules = getModules(lodge);
  if (!modules.stripe) return "off";
  const tenant = loadTenantFile();
  // Prefer DB module flag (already in getModules) plus tenant payments + keys.
  if (!lodgeStripeReady({ ...tenant, modules: { ...tenant.modules, stripe: true } })) {
    return "unconfigured";
  }
  return "ready";
}

export function remainingCents(charge: {
  amountCents: number;
  payments: { amountCents: number; voidedAt?: Date | null }[];
}) {
  // Net of refunds; entries marked "entered in error" don't count.
  const paid = netPaidCents(charge.payments);
  return Math.max(0, charge.amountCents - paid);
}

/** Idempotent ledger write for a Stripe (or other provider) dues payment. */
export async function recordOnlineDuesPayment(opts: {
  lodgeId: string;
  chargeId: string;
  amountCents: number;
  provider: string;
  providerRef: string;
  recordedBy?: string | null;
}) {
  const charge = await prisma.duesCharge.findFirst({
    where: { id: opts.chargeId, lodgeId: opts.lodgeId },
    include: { payments: true },
  });
  if (!charge) return { ok: false as const, error: "unknown_charge" };

  const existing = await prisma.duesPayment.findFirst({
    where: {
      lodgeId: opts.lodgeId,
      provider: opts.provider,
      providerRef: opts.providerRef,
    },
  });
  if (existing) return { ok: true as const, duplicate: true, paymentId: existing.id };

  const payment = await prisma.duesPayment.create({
    data: {
      lodgeId: opts.lodgeId,
      chargeId: charge.id,
      amountCents: opts.amountCents,
      method: "online",
      provider: opts.provider,
      providerRef: opts.providerRef,
      recordedBy: opts.recordedBy ?? null,
    },
  });
  // A payment that arrives for a void charge is still recorded (the money is
  // real) but the void stands; the officer decides whether to undo it.
  if (charge.status === "void" || charge.voidedAt) {
    return { ok: true as const, duplicate: false, paymentId: payment.id, status: "void" };
  }
  const all = await prisma.duesPayment.findMany({ where: { chargeId: charge.id } });
  const status = statusFromPayments(charge.amountCents, netPaidCents(all));
  await prisma.duesCharge.update({
    where: { id: charge.id },
    data: { status },
  });
  return { ok: true as const, duplicate: false, paymentId: payment.id, status };
}
