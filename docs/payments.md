# LodgeWare payments (Stripe / PayPal / …)

## Verdict

**Yes — lodges should take dues online.**  
**No — do not put [Paymenter](https://paymenter.org) in the LodgeWare stack.**

Paymenter is a **hosting billing panel** (Laravel + MariaDB): products, subscriptions, server provisioning (Pterodactyl/cPanel), customer portal. LodgeWare already owns:

- roster ↔ member identity
- `DuesYear` / `DuesCharge` / `DuesPayment`
- GL remittance ledger
- RBAC (treasurer / secretary / WM)

Bolting Paymenter on means **two member directories, two invoices, PHP sidecar, sync hell**. Steal the *idea* (pluggable gateways + webhooks), not the product.

## Architecture (Paymenter-shaped, LodgeWare-owned)

```
Member taps Pay on /portal/dues
        │
        ▼
LodgeWare Checkout API  ──creates──►  Stripe Checkout / PayPal Order
        │                                    │
        │◄──────── webhook (signed) ─────────┘
        ▼
DuesPayment { method, provider, providerRef, amountCents }
DuesCharge.status → partial | paid
```

**SoT stays LodgeWare.** Gateways are pipes only — same rule as Grand View.

| Layer | Owns |
| --- | --- |
| LodgeWare | Charges, balances, who owes what year, cash/check still work |
| Stripe / PayPal | Card rails, fraud, PCI, payouts to lodge bank |
| Paymenter | ❌ not used |

## Per-lodge config (`tenants/<slug>.json`)

```json
"payments": {
  "enabled": true,
  "currency": "USD",
  "providers": {
    "stripe": {
      "enabled": true,
      "mode": "checkout",
      "publishableKeyEnv": "STRIPE_PUBLISHABLE_KEY",
      "secretKeyEnv": "STRIPE_SECRET_KEY",
      "webhookSecretEnv": "STRIPE_WEBHOOK_SECRET",
      "statementDescriptor": "LODGE DUES"
    },
    "paypal": {
      "enabled": false,
      "clientIdEnv": "PAYPAL_CLIENT_ID",
      "secretEnv": "PAYPAL_CLIENT_SECRET",
      "webhookIdEnv": "PAYPAL_WEBHOOK_ID",
      "mode": "live"
    }
  },
  "allowPartial": true,
  "allowCashCheck": true
}
```

Hosted multi-tenant: keys live in secrets per lodge (or Stripe Connect / PayPal Partner later).  
Self-host: lodge puts their own Stripe/PayPal keys in env — money never touches Ilion.

## Provider adapter (code shape)

```ts
// apps/web/src/lib/payments/types.ts
export type PayProvider = "stripe" | "paypal";

export interface CheckoutRequest {
  lodgeId: string;
  chargeId: string;
  amountCents: number;
  memberEmail: string;
  successUrl: string;
  cancelUrl: string;
}

export interface CheckoutSession {
  provider: PayProvider;
  redirectUrl: string;
  externalId: string; // Stripe session id / PayPal order id
}

export interface PaymentProvider {
  id: PayProvider;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  verifyWebhook(rawBody: Buffer, headers: Headers): Promise<{
    chargeId: string;
    amountCents: number;
    externalId: string;
    status: "paid" | "failed";
  } | null>;
}
```

Routes:

- `POST /api/payments/checkout` — member starts pay for open charge  
- `POST /api/payments/webhooks/stripe`  
- `POST /api/payments/webhooks/paypal`  

Idempotent webhook → insert `DuesPayment` with `method: "online"`, `provider`, `providerRef` (unique).

## Ledger fields (schema)

On `DuesPayment`:

| Field | Purpose |
| --- | --- |
| `method` | `cash` \| `check` \| `online` \| … |
| `provider` | `stripe` \| `paypal` \| null |
| `providerRef` | session/order/payment intent id (unique per lodge) |
| `rawStatus` | optional last gateway status |

Cash/check recording stays as today (treasurer form). Online is just another method that auto-records via webhook.

## Petition fees (Form 8 “Fee Enclosed”)

When the online petition includes a dollar amount in **Fee enclosed**:

1. LodgeWare saves the petition + pipeline row  
2. If `petition.feeCheckout` + `payments.enabled` + lodge Stripe keys → **Stripe Checkout**  
3. Webhook `POST /api/payments/webhooks/stripe` marks `PetitionSubmission.feeStatus=paid`

**Keys are lodge-owned** via tenant env names (`STRIPE_*` or a lodge-prefixed name you choose). Never point these at a platform or SaaS billing account.

```json
"petition": { "feeCheckout": true },
"payments": {
  "enabled": true,
  "providers": {
    "stripe": {
      "enabled": true,
      "secretKeyEnv": "STRIPE_SECRET_KEY",
      "publishableKeyEnv": "STRIPE_PUBLISHABLE_KEY",
      "webhookSecretEnv": "STRIPE_WEBHOOK_SECRET",
      "statementDescriptor": "LODGE DUES"
    }
  }
}
```

Stripe Dashboard webhook endpoint: `https://lodge.example.com/api/payments/webhooks/stripe`  
Events: `checkout.session.completed`, `checkout.session.expired`

If Stripe is off or keys missing, petition still saves with `feeStatus=pay_later`.

## Stripe Connect vs lodge-owned keys

| Mode | When |
| --- | --- |
| **Lodge-owned keys** (v1) | Self-host + early hosted; lodge creates Stripe/PayPal under their EIN |
| **Stripe Connect / PayPal Partner** (v2) | Ilion hosted SaaS at scale — one platform account, payouts to lodge |

v1 is a single lodge-owned Stripe account. Use Stripe Connect only when onboarding many lodges.

## What we deliberately skip (Paymenter-isms)

- Product catalog / “buy a VPS”
- Auto-provisioning servers
- Separate customer storefront
- Recurring hosting subscriptions as the primary model  

Optional later (still in LodgeWare): **annual dues reminder + saved payment method** via Stripe Billing / PayPal vault — still keyed off `DuesCharge`, not a hosting plan SKU.

## Rollout

1. Schema: `provider` + `providerRef` on `DuesPayment`  
2. Tenant `payments` block (disabled by default)  
3. Stripe Checkout + webhook (one opted-in lodge first)  
4. PayPal Orders v2  
5. Member “Pay now” on mobile dues tab  
6. Connect only if hosted SaaS needs it  

## Ilion hosted note

If Ilion sells LodgeWare ~$10/mo, **that** SaaS billing can use Stripe for *product* subscriptions — separate from *lodge member dues*. Don’t conflate the two ledgers.


## Product switch: `modules.stripe`

Stripe is an **optional per-lodge module**. The flag lives in `tenants/<slug>.json`:

```json
"modules": { "stripe": false }
```

When `modules.stripe` is `false`:

- No Pay Now button on `/portal/dues`
- No petition fee Stripe Checkout
- No other Stripe UI

When it is `true`, `payments.enabled` must also be true and the lodge must supply its **own** Stripe keys via the env names in `payments.providers.stripe`. Lodges without a Stripe account leave the module off.


To turn Stripe on for a lodge that has keys:

1. Set `modules.stripe` to `true`
2. Set `payments.enabled` to `true` and `payments.providers.stripe.enabled` to `true`
3. Point `publishableKeyEnv` / `secretKeyEnv` / `webhookSecretEnv` at that lodge's env vars
4. Register the webhook at `https://<lodge-host>/api/payments/webhooks/stripe`
5. Restart the lodge's LodgeWare unit
