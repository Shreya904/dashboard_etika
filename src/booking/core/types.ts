// Shared booking vocabulary. No Payload imports: everything in core/ is plain TypeScript
// so the rules can be unit-tested without a running CMS.

export const BOOKING_LOCALES = ["en", "es", "ca"] as const;
export type BookingLocale = (typeof BOOKING_LOCALES)[number];

export const BOOKING_STATUSES = [
  "pending_payment",
  "pending_review",
  "contacted",
  "negotiating",
  "reschedule_requested",
  "confirmed",
  "completed",
  "cancelled",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "unpaid",
  "paid",
  "payment_failed",
  "partially_refunded",
  "refunded",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_MODES = ["demo", "stripe_test", "stripe_live"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const EMAIL_MODES = ["demo", "resend"] as const;
export type EmailMode = (typeof EMAIL_MODES)[number];

export const SLUGS = {
  tours: "bookableTours",
  bookings: "bookings",
  payments: "paymentRecords",
  paymentEvents: "bookingPaymentEvents",
  notifications: "bookingNotifications",
  settings: "bookingSettings",
} as const;

export function isBookingLocale(value: unknown): value is BookingLocale {
  return typeof value === "string" && (BOOKING_LOCALES as readonly string[]).includes(value);
}

/** Money is stored in the CMS in major units (80 = €80.00) and computed in cents. */
export const toCents = (amount: number): number => Math.round(amount * 100);
export const fromCents = (cents: number): number => Math.round(cents) / 100;

export function formatMoney(cents: number, currency: string, locale: BookingLocale = "en"): string {
  const tag = locale === "en" ? "en-IE" : locale === "es" ? "es-ES" : "ca-ES";
  try {
    return new Intl.NumberFormat(tag, { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}
