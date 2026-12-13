import type { BookingStatus, PaymentStatus } from "./types";

export const OWNER_ACTIONS = [
  "mark_contacted",
  "mark_negotiating",
  "request_reschedule",
  "confirm",
  "complete",
  "cancel",
  "refund",
  "add_note",
] as const;
export type OwnerAction = (typeof OWNER_ACTIONS)[number];

export type ActionError =
  | "unknown_action"
  | "not_allowed_from_status"
  | "payment_required"
  | "nothing_to_refund";

const PAID_STATES: PaymentStatus[] = ["paid", "partially_refunded"];

/** From which booking statuses each owner action may start, and where it leads. */
export const TRANSITIONS: Record<
  Exclude<OwnerAction, "refund" | "add_note">,
  { from: BookingStatus[]; to: BookingStatus; needsPayment: boolean }
> = {
  mark_contacted: {
    from: ["pending_review", "negotiating", "reschedule_requested"],
    to: "contacted",
    needsPayment: true,
  },
  mark_negotiating: {
    from: ["pending_review", "contacted", "reschedule_requested"],
    to: "negotiating",
    needsPayment: true,
  },
  request_reschedule: {
    from: ["pending_review", "contacted", "negotiating", "confirmed"],
    to: "reschedule_requested",
    needsPayment: true,
  },
  confirm: {
    from: ["pending_review", "contacted", "negotiating", "reschedule_requested", "confirmed"],
    to: "confirmed",
    needsPayment: true,
  },
  complete: { from: ["confirmed"], to: "completed", needsPayment: true },
  cancel: {
    from: [
      "pending_payment",
      "pending_review",
      "contacted",
      "negotiating",
      "reschedule_requested",
      "confirmed",
    ],
    to: "cancelled",
    needsPayment: false,
  },
};

export function checkOwnerAction(
  action: string,
  booking: { bookingStatus: BookingStatus; paymentStatus: PaymentStatus },
): { ok: true; to: BookingStatus | null } | { ok: false; error: ActionError } {
  if (action === "add_note") return { ok: true, to: null };
  if (action === "refund") {
    return PAID_STATES.includes(booking.paymentStatus)
      ? { ok: true, to: null }
      : { ok: false, error: "nothing_to_refund" };
  }
  const rule = (TRANSITIONS as Record<string, (typeof TRANSITIONS)[keyof typeof TRANSITIONS] | undefined>)[
    action
  ];
  if (!rule) return { ok: false, error: "unknown_action" };
  if (!rule.from.includes(booking.bookingStatus)) return { ok: false, error: "not_allowed_from_status" };
  if (rule.needsPayment && !PAID_STATES.includes(booking.paymentStatus)) {
    return { ok: false, error: "payment_required" };
  }
  return { ok: true, to: rule.to };
}

/**
 * What a verified payment outcome does to a booking. Only trusted server code calls this.
 * A payment that arrives after the owner cancelled an unpaid request is still recorded as
 * paid (the money was taken) but the booking stays cancelled, so it shows up as needing a refund.
 */
export function applyPaymentOutcome(
  booking: { bookingStatus: BookingStatus; paymentStatus: PaymentStatus },
  outcome: "paid" | "failed" | "cancelled" | "expired",
): { bookingStatus: BookingStatus; paymentStatus: PaymentStatus; changed: boolean } {
  const notYetPaid = booking.paymentStatus === "unpaid" || booking.paymentStatus === "payment_failed";
  if (!notYetPaid) return { ...booking, changed: false };
  if (outcome === "paid") {
    return {
      bookingStatus: booking.bookingStatus === "pending_payment" ? "pending_review" : booking.bookingStatus,
      paymentStatus: "paid",
      changed: true,
    };
  }
  if (outcome === "failed" && booking.bookingStatus === "pending_payment") {
    return {
      bookingStatus: "pending_payment",
      paymentStatus: "payment_failed",
      changed: booking.paymentStatus !== "payment_failed",
    };
  }
  // A cancelled or expired checkout never produces a paid booking.
  return { ...booking, changed: false };
}
