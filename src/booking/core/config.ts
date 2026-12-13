import { EMAIL_MODES, PAYMENT_MODES, type EmailMode, type PaymentMode } from "./types";

export type BookingRuntimeConfig = {
  enabled: boolean;
  paymentMode: PaymentMode;
  emailMode: EmailMode;
  siteUrl: string;
  emailFrom: string;
  ownerEmailFallback: string;
  isProduction: boolean;
  /** When not empty, bookings must be refused: something is misconfigured. */
  errors: string[];
};

type Env = Record<string, string | undefined>;
const read = (env: Env, key: string): string => (env[key] ?? "").trim();
const isTrue = (value: string): boolean => value.toLowerCase() === "true";

/**
 * Reads the booking configuration from environment variables.
 * - No payment configuration at all means demo mode.
 * - A real mode with missing or mismatched keys is an error. It never falls back to demo.
 * - Demo in production needs BOOKING_ALLOW_DEMO_IN_PRODUCTION=true, so it is always a choice.
 * - Live mode needs BOOKING_PAYMENT_MODE=stripe_live AND a live key, so it never starts by accident.
 */
export function resolveBookingConfig(env: Env): BookingRuntimeConfig {
  const errors: string[] = [];
  const isProduction = read(env, "NODE_ENV") === "production";
  const allowDemoInProduction = isTrue(read(env, "BOOKING_ALLOW_DEMO_IN_PRODUCTION"));
  const enabledRaw = read(env, "BOOKING_ENABLED");
  const enabled = enabledRaw === "" ? true : isTrue(enabledRaw);

  const rawPayment = read(env, "BOOKING_PAYMENT_MODE") || "demo";
  let paymentMode: PaymentMode = "demo";
  if ((PAYMENT_MODES as readonly string[]).includes(rawPayment)) {
    paymentMode = rawPayment as PaymentMode;
  } else {
    errors.push(`BOOKING_PAYMENT_MODE "${rawPayment}" is not one of demo, stripe_test, stripe_live.`);
  }

  const stripeKey = read(env, "STRIPE_SECRET_KEY");
  if (paymentMode === "demo") {
    if (isProduction && !allowDemoInProduction) {
      errors.push(
        "Demo payments are off in production. Set BOOKING_ALLOW_DEMO_IN_PRODUCTION=true to demo here, or configure Stripe.",
      );
    }
  } else {
    const wanted = paymentMode === "stripe_live" ? "live" : "test";
    if (!stripeKey) {
      errors.push(`BOOKING_PAYMENT_MODE=${paymentMode} needs STRIPE_SECRET_KEY.`);
    } else if (!new RegExp(`^(sk|rk)_${wanted}_`).test(stripeKey)) {
      errors.push(`BOOKING_PAYMENT_MODE=${paymentMode} needs a Stripe ${wanted} secret key.`);
    }
    if (!read(env, "STRIPE_WEBHOOK_SECRET")) {
      errors.push(`BOOKING_PAYMENT_MODE=${paymentMode} needs STRIPE_WEBHOOK_SECRET.`);
    }
    if (!read(env, "BOOKING_SITE_URL")) {
      errors.push(`BOOKING_PAYMENT_MODE=${paymentMode} needs BOOKING_SITE_URL for the return addresses.`);
    }
  }

  const rawEmail = read(env, "BOOKING_EMAIL_MODE") || "demo";
  let emailMode: EmailMode = "demo";
  if ((EMAIL_MODES as readonly string[]).includes(rawEmail)) {
    emailMode = rawEmail as EmailMode;
  } else {
    errors.push(`BOOKING_EMAIL_MODE "${rawEmail}" is not one of demo, resend.`);
  }
  if (emailMode === "resend") {
    if (!read(env, "RESEND_API_KEY")) errors.push("BOOKING_EMAIL_MODE=resend needs RESEND_API_KEY.");
    if (!read(env, "BOOKING_EMAIL_FROM")) errors.push("BOOKING_EMAIL_MODE=resend needs BOOKING_EMAIL_FROM.");
  } else if (paymentMode === "stripe_live") {
    errors.push("Live payments need real emails: set BOOKING_EMAIL_MODE=resend.");
  }

  return {
    enabled,
    paymentMode,
    emailMode,
    siteUrl: read(env, "BOOKING_SITE_URL").replace(/\/$/, ""),
    emailFrom: read(env, "BOOKING_EMAIL_FROM"),
    ownerEmailFallback: read(env, "BOOKING_NOTIFICATION_EMAIL"),
    isProduction,
    errors,
  };
}

/** Demo seeding and reset are development tools: never reachable in production. */
export function demoToolsAllowed(config: BookingRuntimeConfig): boolean {
  return config.paymentMode === "demo" && (!config.isProduction || config.errors.length === 0);
}
