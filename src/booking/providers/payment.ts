import type { BookingRuntimeConfig } from "../core/config";
import type { PaymentMode } from "../core/types";

export type CheckoutLine = { name: string; unitCents: number; quantity: number };

export type CheckoutInput = {
  reference: string;
  bookingId: string;
  paymentRecordId: string;
  currency: string;
  lines: CheckoutLine[];
  customerEmail: string;
  locale: string;
  successUrl: string;
  cancelUrl: string;
};

export type CheckoutResult = {
  sessionId: string;
  /** Where to send the customer. `null` in demo mode: the website shows its own simulated checkout. */
  checkoutUrl: string | null;
};

export type RefundInput = {
  paymentIntentId: string;
  amountCents: number;
  reason: string;
  reference: string;
  idempotencyKey: string;
};

export type RefundResult = {
  reference: string;
  status: "succeeded" | "pending" | "failed";
  failureReason?: string;
};

/** Everything the booking workflow needs from a payment service. Nothing else touches Stripe. */
export interface PaymentProvider {
  readonly name: "demo" | "stripe";
  readonly mode: PaymentMode;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  refund(input: RefundInput): Promise<RefundResult>;
}

const randomId = (prefix: string): string => {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
};

/** Simulated payments. Never contacts a payment service and never asks for card details. */
export class DemoPaymentProvider implements PaymentProvider {
  readonly name = "demo" as const;
  readonly mode = "demo" as const;

  async createCheckout(): Promise<CheckoutResult> {
    return { sessionId: randomId("demo_cs"), checkoutUrl: null };
  }

  async refund(): Promise<RefundResult> {
    return { reference: randomId("demo_re"), status: "succeeded" };
  }
}

export class StripePaymentProvider implements PaymentProvider {
  readonly name = "stripe" as const;

  constructor(
    readonly mode: "stripe_test" | "stripe_live",
    private readonly secretKey: string,
  ) {}

  private async client() {
    // Loaded on demand so demo mode works before the `stripe` package is installed.
    const { default: Stripe } = await import("stripe");
    return new Stripe(this.secretKey);
  }

  async createCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const stripe = await this.client();
    const metadata = { bookingReference: input.reference, bookingId: input.bookingId };
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: input.reference,
        customer_email: input.customerEmail,
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        locale: input.locale === "en" || input.locale === "es" ? input.locale : "auto",
        metadata,
        payment_intent_data: { metadata },
        line_items: input.lines.map((line) => ({
          quantity: line.quantity,
          price_data: {
            currency: input.currency.toLowerCase(),
            unit_amount: line.unitCents,
            product_data: { name: line.name },
          },
        })),
      },
      { idempotencyKey: `checkout_${input.paymentRecordId}` },
    );
    if (!session.url) throw new Error("Stripe returned no checkout address.");
    return { sessionId: session.id, checkoutUrl: session.url };
  }

  async refund(input: RefundInput): Promise<RefundResult> {
    const stripe = await this.client();
    const refund = await stripe.refunds.create(
      {
        payment_intent: input.paymentIntentId,
        amount: input.amountCents,
        reason: "requested_by_customer",
        metadata: { bookingReference: input.reference, note: input.reason.slice(0, 400) },
      },
      { idempotencyKey: input.idempotencyKey },
    );
    const status =
      refund.status === "succeeded"
        ? "succeeded"
        : refund.status === "failed" || refund.status === "canceled"
          ? "failed"
          : "pending";
    return {
      reference: refund.id,
      status,
      ...(refund.failure_reason ? { failureReason: refund.failure_reason } : {}),
    };
  }
}

/** Picks the provider for the configured mode. Throws rather than ever falling back to demo. */
export function getPaymentProvider(config: BookingRuntimeConfig): PaymentProvider {
  if (config.errors.length > 0) {
    throw new Error(`Booking payments are not configured: ${config.errors.join(" ")}`);
  }
  if (config.paymentMode === "demo") return new DemoPaymentProvider();
  return new StripePaymentProvider(config.paymentMode, (process.env["STRIPE_SECRET_KEY"] ?? "").trim());
}

/** Verifies a Stripe webhook against the endpoint's signing secret and returns the event. */
export async function verifyStripeWebhook(rawBody: string, signature: string) {
  const { default: Stripe } = await import("stripe");
  const stripe = new Stripe((process.env["STRIPE_SECRET_KEY"] ?? "").trim());
  return stripe.webhooks.constructEventAsync(
    rawBody,
    signature,
    (process.env["STRIPE_WEBHOOK_SECRET"] ?? "").trim(),
  );
}
