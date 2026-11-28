import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge, loadTenantFile } from "@/lib/tenant";
import { canManageDues } from "@/lib/roles";
import { createStripeProvider } from "@/lib/payments/stripe";
import { siteOrigin } from "@/lib/payments/config";
import { payNowStatus, remainingCents } from "@/lib/dues-ledger";
import { lodgeDisplayName } from "@/lib/public-copy";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session?.user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const status = await payNowStatus();
  if (status === "off") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (status === "unconfigured") {
    return NextResponse.json(
      { error: "Online payments are not configured for this lodge." },
      { status: 409 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    chargeId?: string;
    amountCents?: number;
  } | null;
  const chargeId = String(body?.chargeId || "").trim();
  if (!chargeId) {
    return NextResponse.json({ error: "chargeId required" }, { status: 400 });
  }

  const lodge = await getLodge();
  const charge = await prisma.duesCharge.findFirst({
    where: { id: chargeId, lodgeId: lodge.id },
    include: { member: true, year: true, payments: true },
  });
  if (!charge) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (charge.status === "void" || charge.voidedAt) {
    return NextResponse.json({ error: "This charge was voided." }, { status: 400 });
  }
  if (charge.status === "paid" || charge.status === "waived") {
    return NextResponse.json({ error: "This charge is already settled." }, { status: 400 });
  }

  const email = session.user.email.toLowerCase();
  const isOwn =
    (charge.member.email || "").toLowerCase() === email;
  if (!isOwn && !canManageDues(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const remaining = remainingCents(charge);
  if (remaining <= 0) {
    return NextResponse.json({ error: "Nothing due on this charge." }, { status: 400 });
  }
  let amount = remaining;
  if (typeof body?.amountCents === "number" && Number.isFinite(body.amountCents)) {
    amount = Math.round(body.amountCents);
    if (amount <= 0 || amount > remaining) {
      return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
    }
  }

  const tenant = loadTenantFile();
  const origin = siteOrigin();
  try {
    const stripe = createStripeProvider(tenant);
    const checkout = await stripe.createCheckout({
      lodgeId: lodge.id,
      chargeId: charge.id,
      referenceId: charge.id,
      kind: "dues",
      amountCents: amount,
      memberEmail: charge.member.email || email,
      customerName: charge.member.name,
      productName: `${lodgeDisplayName(tenant)} dues ${charge.year.year}`,
      successUrl: `${origin}/portal/dues?paid=1`,
      cancelUrl: `${origin}/portal/dues?canceled=1`,
    });
    return NextResponse.json({ url: checkout.redirectUrl, id: checkout.externalId });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Checkout failed" },
      { status: 502 },
    );
  }
}
