import Stripe from "stripe";
import {
  getStripeEnvKeys,
  type CheckoutKind,
} from "@/lib/payments/config";
import type {
  CheckoutRequest,
  CheckoutSession,
  PaymentProvider,
  WebhookResult,
} from "@/lib/payments/types";
import type { TenantConfig } from "@/lib/tenant";
import { demoOutboundDisabled } from "@/lib/demo-mode";

export type StripeCheckoutRequest = CheckoutRequest & {
  kind: CheckoutKind;
  /** PetitionSubmission id or DuesCharge id */
  referenceId: string;
  productName: string;
  customerName?: string;
};

export function createStripeProvider(tenant: TenantConfig): PaymentProvider & {
  createCheckout(req: StripeCheckoutRequest): Promise<CheckoutSession>;
} {
  const keys = getStripeEnvKeys(tenant);
  if (!keys.secret) {
    throw new Error(
      "Lodge Stripe secret key missing — set the env named in payments.providers.stripe.secretKeyEnv (lodge account, not Ilion)"
    );
  }

  const stripe = new Stripe(keys.secret, {
    apiVersion: "2025-02-24.acacia",
    typescript: true,
  });

  return {
    id: "stripe",

    async createCheckout(req: StripeCheckoutRequest): Promise<CheckoutSession> {
      if (demoOutboundDisabled(process.env)) {
        throw new Error("Demo mode does not take card payments.");
      }
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: req.memberEmail || undefined,
        client_reference_id: req.referenceId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: (tenant.payments?.currency || "usd").toLowerCase(),
              unit_amount: req.amountCents,
              product_data: {
                name: req.productName,
                description: req.customerName
                  ? `Petitioner: ${req.customerName}`
                  : undefined,
              },
            },
          },
        ],
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
        metadata: {
          lodgeId: req.lodgeId,
          kind: req.kind,
          referenceId: req.referenceId,
          chargeId: req.chargeId,
        },
      });

      if (!session.url) {
        throw new Error("Stripe Checkout session missing URL");
      }

      return {
        provider: "stripe",
        redirectUrl: session.url,
        externalId: session.id,
      };
    },

    async verifyWebhook(
      rawBody: Buffer,
      headers: Headers
    ): Promise<WebhookResult | null> {
      if (!keys.webhookSecret) {
        throw new Error("Lodge Stripe webhook secret missing");
      }
      const sig = headers.get("stripe-signature");
      if (!sig) return null;

      const event = stripe.webhooks.constructEvent(
        rawBody,
        sig,
        keys.webhookSecret
      );

      if (event.type === "checkout.session.completed") {
        const session = event.data.object as Stripe.Checkout.Session;
        const referenceId =
          session.metadata?.referenceId ||
          session.client_reference_id ||
          session.metadata?.chargeId ||
          "";
        const amountCents = session.amount_total ?? 0;
        if (!referenceId) return null;
        return {
          chargeId: referenceId,
          amountCents,
          externalId: session.id,
          status: session.payment_status === "paid" ? "paid" : "failed",
          kind: (session.metadata?.kind as CheckoutKind) || "dues",
          lodgeId: session.metadata?.lodgeId,
        };
      }

      if (event.type === "checkout.session.expired") {
        const session = event.data.object as Stripe.Checkout.Session;
        const referenceId =
          session.metadata?.referenceId || session.client_reference_id || "";
        if (!referenceId) return null;
        return {
          chargeId: referenceId,
          amountCents: session.amount_total ?? 0,
          externalId: session.id,
          status: "failed",
          kind: (session.metadata?.kind as CheckoutKind) || "dues",
          lodgeId: session.metadata?.lodgeId,
        };
      }

      return null;
    },
  };
}
