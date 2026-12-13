import type { Payload } from "payload";

import { evaluateRefund, paymentStatusAfterRefund } from "../core/refunds";
import { formatMoney, fromCents, SLUGS, toCents } from "../core/types";
import { findById, relId, update, type Doc } from "../db";
import { getPaymentProvider } from "../providers/payment";
import { notify } from "./notifications";
import { activityEntry, fail, getRuntimeConfig, withActivity, type Actor, type Result } from "./runtime";

type RefundEntry = {
  id?: string;
  amount: number;
  status: "pending" | "succeeded" | "failed";
  reference?: string;
  reason?: string;
  requestedAt?: string;
  completedAt?: string;
  requestedBy?: string;
  failureReason?: string;
  idempotencyKey?: string;
};

const refundsOf = (record: Doc): RefundEntry[] => (Array.isArray(record["refunds"]) ? record["refunds"] : []);
const sumCents = (entries: RefundEntry[], status: RefundEntry["status"]) =>
  entries.filter((entry) => entry.status === status).reduce((total, entry) => total + toCents(entry.amount), 0);

/**
 * Brings the payment record and its booking in line with the refunds that have actually
 * succeeded. Called when a provider reports the real outcome, never on request alone.
 */
async function applyRefundTotals(
  payload: Payload,
  record: Doc,
  refunds: RefundEntry[],
  note: { type: string; message: string; actor?: Actor },
): Promise<Doc | null> {
  const paidCents = toCents(record["amount"] ?? 0);
  const refundedCents = sumCents(refunds, "succeeded");
  const status = paymentStatusAfterRefund(paidCents, refundedCents);
  await update(payload, SLUGS.payments, record.id, {
    refunds,
    refundedAmount: fromCents(refundedCents),
    ...(record["status"] === "paid" || record["status"] === "partially_refunded" || record["status"] === "refunded"
      ? { status }
      : {}),
  });
  const bookingId = relId(record["booking"]);
  const booking = bookingId ? await findById(payload, SLUGS.bookings, bookingId) : null;
  if (!booking) return null;
  return update(payload, SLUGS.bookings, booking.id, {
    refundedAmount: fromCents(refundedCents),
    ...(booking["paymentStatus"] === "paid" ||
    booking["paymentStatus"] === "partially_refunded" ||
    booking["paymentStatus"] === "refunded"
      ? { paymentStatus: status }
      : {}),
    activity: withActivity(booking, activityEntry(note.type, note.message, note.actor)),
  });
}

/** Records the real outcome of one refund (from the provider's answer or a webhook). Idempotent. */
export async function settleRefund(
  payload: Payload,
  paymentRecordId: string,
  refundReference: string,
  outcome: "succeeded" | "failed",
  failureReason?: string,
): Promise<void> {
  const record = await findById(payload, SLUGS.payments, paymentRecordId);
  if (!record) return;
  const refunds = refundsOf(record);
  const entry = refunds.find((item) => item.reference === refundReference);
  if (!entry || entry.status !== "pending") return; // unknown, or already settled

  entry.status = outcome;
  entry.completedAt = new Date().toISOString();
  if (failureReason) entry.failureReason = failureReason;
  const currency = record["currency"] ?? "EUR";
  const amount = formatMoney(toCents(entry.amount), currency);
  const booking = await applyRefundTotals(payload, record, refunds, {
    type: outcome === "succeeded" ? "refund_completed" : "refund_failed",
    message:
      outcome === "succeeded"
        ? `Refund of ${amount} completed (${refundReference}).`
        : `Refund of ${amount} failed${failureReason ? `: ${failureReason}` : ""}. Nothing was returned to the customer.`,
  });
  if (!booking || outcome !== "succeeded") return;

  const template = booking["paymentStatus"] === "refunded" ? "customer_refund_full" : "customer_refund_partial";
  const extra = { refundCents: toCents(entry.amount), ...(entry.reason ? { message: entry.reason } : {}) };
  await notify(payload, { template, booking, dedupe: refundReference, extra });
  await notify(payload, { template: "owner_refund_completed", booking, dedupe: refundReference, extra });
}

/**
 * Owner asks for a refund. `amount` is in major units (25 = €25.00) or "full".
 * The refund is stored as "in progress" before the provider is called, so a second click
 * or a second request with the same key can never return the same money twice.
 */
export async function requestRefund(
  payload: Payload,
  booking: Doc,
  input: { amount: unknown; reason: unknown; idempotencyKey: unknown },
  actor: Actor,
): Promise<Result<{ status: "succeeded" | "pending" | "failed"; amount: number }>> {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < 3) return fail(400, "reason_required", "Give a reason for the refund.");
  const key = typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
  if (!/^[A-Za-z0-9-]{8,64}$/.test(key)) return fail(400, "idempotency_key_required");

  const recordId = relId(booking["payment"]);
  const record = recordId ? await findById(payload, SLUGS.payments, recordId) : null;
  const refunds = record ? refundsOf(record) : [];
  const repeated = refunds.find((entry) => entry.idempotencyKey === key);
  if (repeated) return { ok: true, data: { status: repeated.status, amount: repeated.amount } };
  if (!record || !["paid", "partially_refunded"].includes(record["status"])) {
    return fail(409, "nothing_to_refund", "This booking has no payment that can be refunded.");
  }

  const requested =
    input.amount === "full" ? "full" : typeof input.amount === "number" ? toCents(input.amount) : Number.NaN;
  const evaluated = evaluateRefund({
    paidCents: toCents(record["amount"] ?? 0),
    refundedCents: sumCents(refunds, "succeeded"),
    pendingCents: sumCents(refunds, "pending"),
    requested,
  });
  if (!evaluated.ok) {
    const messages: Record<string, string> = {
      nothing_to_refund: "This payment has already been refunded in full.",
      invalid_amount: "Enter a refund amount greater than zero.",
      exceeds_remaining: "The amount is more than what is left to refund.",
      refund_in_progress: "A refund for the remaining amount is already in progress.",
    };
    return fail(409, evaluated.error, messages[evaluated.error]);
  }

  let provider;
  try {
    provider = getPaymentProvider(getRuntimeConfig());
  } catch {
    return fail(503, "not_configured", "Payments are not configured, so the refund cannot be sent.");
  }
  if (provider.name !== record["provider"]) {
    return fail(
      409,
      "wrong_payment_mode",
      `This payment was taken in ${record["mode"]} mode. Switch BOOKING_PAYMENT_MODE back to refund it.`,
    );
  }

  const placeholder = `pending_${key}`;
  const entry: RefundEntry = {
    amount: fromCents(evaluated.amountCents),
    status: "pending",
    reference: placeholder,
    reason,
    requestedAt: new Date().toISOString(),
    requestedBy: actor.label,
    idempotencyKey: key,
  };
  const currency = record["currency"] ?? "EUR";
  await update(payload, SLUGS.payments, record.id, { refunds: [...refunds, entry] });
  await update(payload, SLUGS.bookings, booking.id, {
    activity: withActivity(
      booking,
      activityEntry(
        "refund_initiated",
        `${evaluated.isFull ? "Full" : "Partial"} refund of ${formatMoney(evaluated.amountCents, currency)} requested. Reason: ${reason}`,
        actor,
      ),
    ),
  });

  let result;
  try {
    result = await provider.refund({
      paymentIntentId: record["paymentIntentId"] ?? "",
      amountCents: evaluated.amountCents,
      reason,
      reference: booking["reference"],
      idempotencyKey: `refund_${record.id}_${key}`,
    });
  } catch (error) {
    result = {
      reference: placeholder,
      status: "failed" as const,
      failureReason: error instanceof Error ? error.message : "The payment service refused the refund.",
    };
  }

  // Swap the placeholder for the provider's own reference, then record the real outcome.
  const fresh = await findById(payload, SLUGS.payments, record.id);
  const current = refundsOf(fresh ?? record);
  const stored = current.find((item) => item.idempotencyKey === key);
  if (stored) stored.reference = result.reference;
  await update(payload, SLUGS.payments, record.id, { refunds: current });
  if (result.status !== "pending") {
    await settleRefund(payload, record.id, result.reference, result.status, result.failureReason);
  }
  if (result.status === "failed") {
    return fail(502, "refund_failed", result.failureReason ?? "The refund could not be completed.");
  }
  return { ok: true, data: { status: result.status, amount: entry.amount } };
}

/**
 * Stripe's `charge.refunded` reports the total refunded so far. If that is more than this
 * system knows about (a refund made in the Stripe dashboard), the difference is recorded
 * so the CMS and Stripe stay in agreement.
 */
export async function syncExternalRefundTotal(
  payload: Payload,
  record: Doc,
  totalRefundedCents: number,
  eventId: string,
): Promise<void> {
  const refunds = refundsOf(record);
  const known = sumCents(refunds, "succeeded") + sumCents(refunds, "pending");
  const missing = totalRefundedCents - known;
  if (missing <= 0) return;
  refunds.push({
    amount: fromCents(missing),
    status: "succeeded",
    reference: `external_${eventId}`,
    reason: "Refund issued directly in Stripe",
    requestedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    requestedBy: "stripe",
  });
  const booking = await applyRefundTotals(payload, record, refunds, {
    type: "refund_completed",
    message: `Refund of ${formatMoney(missing, record["currency"] ?? "EUR")} issued directly in Stripe was recorded.`,
  });
  if (!booking) return;
  const template = booking["paymentStatus"] === "refunded" ? "customer_refund_full" : "customer_refund_partial";
  await notify(payload, { template, booking, dedupe: eventId, extra: { refundCents: missing } });
}
