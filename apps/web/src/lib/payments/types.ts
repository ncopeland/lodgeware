/** Pluggable dues payment pipes — Stripe / PayPal. See docs/payments.md. */

export type PayProvider = "stripe" | "paypal";

export interface CheckoutRequest {
  lodgeId: string;
  chargeId: string;
  amountCents: number;
  memberEmail: string;
  successUrl: string;
  cancelUrl: string;
  statementDescriptor?: string;
}

export interface CheckoutSession {
  provider: PayProvider;
  redirectUrl: string;
  externalId: string;
}

export interface WebhookResult {
  chargeId: string;
  amountCents: number;
  externalId: string;
  status: "paid" | "failed";
  kind?: "dues" | "petition_fee";
  lodgeId?: string;
}

export interface PaymentProvider {
  id: PayProvider;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  verifyWebhook(
    rawBody: Buffer,
    headers: Headers
  ): Promise<WebhookResult | null>;
}

export function paymentsEnabled(
  cfg: { enabled?: boolean } | undefined | null
): boolean {
  return Boolean(cfg?.enabled);
}
