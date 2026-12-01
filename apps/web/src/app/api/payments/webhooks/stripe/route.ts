import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createStripeProvider } from "@/lib/payments/stripe";
import { getLodge, getModules, loadTenantFile } from "@/lib/tenant";
import { recordOnlineDuesPayment } from "@/lib/dues-ledger";
import { demoOutboundDisabled } from "@/lib/demo-mode";

export const runtime = "nodejs";

/** Lodge-owned Stripe webhooks — never Ilion SaaS billing. */
export async function POST(req: Request) {
  if (demoOutboundDisabled(process.env)) {
    return NextResponse.json({ ok: true, ignored: "demo" });
  }
  const lodge = await getLodge();
  const tenant = loadTenantFile();
  const modules = getModules(lodge);
  const stripeCfg = tenant.payments?.providers?.stripe;
  if (!modules.stripe || !tenant.payments?.enabled || !stripeCfg?.enabled) {
    return NextResponse.json({ ok: false, error: "Stripe disabled" }, { status: 404 });
  }

  const rawBody = Buffer.from(await req.arrayBuffer());
  let result;
  try {
    const stripe = createStripeProvider(tenant);
    result = await stripe.verifyWebhook(rawBody, req.headers);
  } catch (e) {
    console.error("stripe webhook verify failed", e);
    return NextResponse.json(
      { ok: false, error: "Invalid signature" },
      { status: 400 }
    );
  }

  if (!result) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  if (result.lodgeId && result.lodgeId !== lodge.id) {
    return NextResponse.json({ ok: false, error: "Lodge mismatch" }, { status: 400 });
  }

  if (result.kind === "petition_fee") {
    const sub = await prisma.petitionSubmission.findFirst({
      where: { id: result.chargeId, lodgeId: lodge.id },
    });
    if (!sub) {
      return NextResponse.json({ ok: false, error: "Unknown petition" }, { status: 404 });
    }

    if (sub.feeStatus === "paid" && sub.feeProviderRef === result.externalId) {
      return NextResponse.json({ ok: true, duplicate: true });
    }

    if (result.status === "paid") {
      await prisma.petitionSubmission.update({
        where: { id: sub.id },
        data: {
          feeStatus: "paid",
          feeProvider: "stripe",
          feeProviderRef: result.externalId,
          feeCents: result.amountCents || sub.feeCents,
          feePaidAt: new Date(),
        },
      });
      if (sub.pipelinePersonId) {
        const person = await prisma.pipelinePerson.findUnique({
          where: { id: sub.pipelinePersonId },
        });
        if (person) {
          const note = `\n\n[Fee paid via Stripe ${result.externalId} — $${((result.amountCents || sub.feeCents) / 100).toFixed(2)}]`;
          await prisma.pipelinePerson.update({
            where: { id: person.id },
            data: { notes: (person.notes || "") + note },
          });
        }
      }
    } else {
      await prisma.petitionSubmission.update({
        where: { id: sub.id },
        data: { feeStatus: "failed", feeProviderRef: result.externalId },
      });
    }

    return NextResponse.json({ ok: true });
  }

  if (result.kind === "dues") {
    if (result.status !== "paid") {
      return NextResponse.json({ ok: true, ignored: true, reason: "not_paid" });
    }
    const recorded = await recordOnlineDuesPayment({
      lodgeId: lodge.id,
      chargeId: result.chargeId,
      amountCents: result.amountCents,
      provider: "stripe",
      providerRef: result.externalId,
      recordedBy: "stripe-webhook",
    });
    if (!recorded.ok) {
      return NextResponse.json({ ok: false, error: recorded.error }, { status: 404 });
    }
    return NextResponse.json({
      ok: true,
      duplicate: recorded.duplicate,
      paymentId: recorded.paymentId,
    });
  }

  return NextResponse.json({ ok: true, ignored: true, kind: result.kind });
}
