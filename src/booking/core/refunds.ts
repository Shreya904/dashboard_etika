import type { PaymentStatus } from "./types";

export type RefundError =
  | "nothing_to_refund"
  | "invalid_amount"
  | "exceeds_remaining"
  | "refund_in_progress";

/**
 * Validates a refund request against what was paid, what was already refunded and what is
 * still being processed, so the same money can never be returned twice.
 */
export function evaluateRefund(input: {
  paidCents: number;
  refundedCents: number;
  pendingCents: number;
  /** "full" refunds everything that is left. */
  requested: number | "full";
}): { ok: true; amountCents: number; isFull: boolean } | { ok: false; error: RefundError } {
  const remaining = input.paidCents - input.refundedCents - input.pendingCents;
  if (input.paidCents <= 0 || input.paidCents - input.refundedCents <= 0) {
    return { ok: false, error: "nothing_to_refund" };
  }
  if (remaining <= 0) return { ok: false, error: "refund_in_progress" };
  if (input.requested === "full") {
    return { ok: true, amountCents: remaining, isFull: input.refundedCents + remaining === input.paidCents };
  }
  if (!Number.isInteger(input.requested) || input.requested <= 0) {
    return { ok: false, error: "invalid_amount" };
  }
  if (input.requested > remaining) return { ok: false, error: "exceeds_remaining" };
  return {
    ok: true,
    amountCents: input.requested,
    isFull: input.refundedCents + input.requested === input.paidCents,
  };
}

/** Payment status once refunds that actually SUCCEEDED add up to `refundedCents`. */
export function paymentStatusAfterRefund(paidCents: number, refundedCents: number): PaymentStatus {
  if (refundedCents <= 0) return "paid";
  return refundedCents >= paidCents ? "refunded" : "partially_refunded";
}
