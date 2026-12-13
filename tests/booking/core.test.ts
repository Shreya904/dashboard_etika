import { describe, expect, test } from "vitest";

import { demoToolsAllowed, resolveBookingConfig } from "../../src/booking/core/config";
import { buildEmail } from "../../src/booking/core/emails";
import { computeQuote } from "../../src/booking/core/pricing";
import { evaluateRefund, paymentStatusAfterRefund } from "../../src/booking/core/refunds";
import { addMinutes, isValidDate, isValidTime, toMinutes } from "../../src/booking/core/schedule";
import { applyPaymentOutcome, checkOwnerAction } from "../../src/booking/core/status";
import { parseBookingRequest } from "../../src/booking/core/validation";

describe("pricing", () => {
  test("two adults at 45 and one minor at 25 cost 115", () => {
    const result = computeQuote({ adultPrice: 45, minorPrice: 25, currency: "EUR" }, 2, 1);
    expect(result.ok && result.quote.totalCents).toBe(11500);
  });
  test("minors are charged the tour price while no minor price is set", () => {
    const result = computeQuote({ adultPrice: 80, currency: "EUR" }, 1, 2);
    expect(result.ok && result.quote.minorUnitCents).toBe(8000);
    expect(result.ok && result.quote.totalCents).toBe(24000);
  });
  test("a tour for one person carries the supplement, two people do not", () => {
    const pricing = { adultPrice: 35, soloSupplement: 20, currency: "EUR" };
    const solo = computeQuote(pricing, 1, 0);
    const pair = computeQuote(pricing, 2, 0);
    expect(solo.ok && solo.quote.totalCents).toBe(5500);
    expect(pair.ok && pair.quote.totalCents).toBe(7000);
  });
  test("rejects bad quantities", () => {
    const pricing = { adultPrice: 35, currency: "EUR", maxParticipants: 6 };
    expect(computeQuote(pricing, 0, 2)).toEqual({ ok: false, error: "adult_required" });
    expect(computeQuote(pricing, 5, 2)).toEqual({ ok: false, error: "above_maximum" });
    expect(computeQuote(pricing, 1.5, 0)).toEqual({ ok: false, error: "invalid_participants" });
    expect(computeQuote(pricing, -1, 0)).toEqual({ ok: false, error: "invalid_participants" });
    expect(computeQuote({ ...pricing, bookingEnabled: false }, 1, 0)).toEqual({
      ok: false,
      error: "booking_disabled",
    });
  });
});

describe("schedule validation", () => {
  test("validates calendar dates and 24-hour times", () => {
    expect(isValidDate("2027-03-10")).toBe(true);
    expect(isValidDate("2027-02-30")).toBe(false);
    expect(isValidTime("23:59")).toBe(true);
    expect(isValidTime("24:00")).toBe(false);
  });
  test("computes duration-based end times", () => {
    expect(addMinutes("09:00", 120)).toBe("11:00");
    expect(toMinutes("11:00")).toBeGreaterThan(toMinutes("09:00"));
  });
});

describe("statuses", () => {
  test("a verified payment moves the request to the owner's review queue", () => {
    expect(applyPaymentOutcome({ bookingStatus: "pending_payment", paymentStatus: "unpaid" }, "paid")).toEqual({
      bookingStatus: "pending_review",
      paymentStatus: "paid",
      changed: true,
    });
  });
  test("failed and cancelled checkouts never produce a paid booking", () => {
    const start = { bookingStatus: "pending_payment", paymentStatus: "unpaid" } as const;
    expect(applyPaymentOutcome(start, "failed").paymentStatus).toBe("payment_failed");
    expect(applyPaymentOutcome(start, "cancelled")).toEqual({ ...start, changed: false });
    expect(applyPaymentOutcome(start, "expired")).toEqual({ ...start, changed: false });
  });
  test("a repeated payment event changes nothing", () => {
    const paid = { bookingStatus: "pending_review", paymentStatus: "paid" } as const;
    expect(applyPaymentOutcome(paid, "paid").changed).toBe(false);
    expect(applyPaymentOutcome({ bookingStatus: "cancelled", paymentStatus: "refunded" }, "paid").changed).toBe(
      false,
    );
  });
  test("a payment arriving after the owner cancelled is recorded but the booking stays cancelled", () => {
    expect(applyPaymentOutcome({ bookingStatus: "cancelled", paymentStatus: "unpaid" }, "paid")).toEqual({
      bookingStatus: "cancelled",
      paymentStatus: "paid",
      changed: true,
    });
  });
  test("owner actions follow the workflow and need a payment", () => {
    const paid = { bookingStatus: "pending_review", paymentStatus: "paid" } as const;
    expect(checkOwnerAction("mark_contacted", paid)).toEqual({ ok: true, to: "contacted" });
    expect(checkOwnerAction("confirm", paid)).toEqual({ ok: true, to: "confirmed" });
    expect(checkOwnerAction("complete", paid)).toEqual({ ok: false, error: "not_allowed_from_status" });
    expect(checkOwnerAction("confirm", { bookingStatus: "pending_payment", paymentStatus: "unpaid" })).toEqual({
      ok: false,
      error: "not_allowed_from_status",
    });
    expect(checkOwnerAction("confirm", { bookingStatus: "contacted", paymentStatus: "refunded" })).toEqual({
      ok: false,
      error: "payment_required",
    });
    expect(checkOwnerAction("cancel", { bookingStatus: "cancelled", paymentStatus: "paid" })).toEqual({
      ok: false,
      error: "not_allowed_from_status",
    });
    expect(checkOwnerAction("refund", { bookingStatus: "cancelled", paymentStatus: "unpaid" })).toEqual({
      ok: false,
      error: "nothing_to_refund",
    });
    expect(checkOwnerAction("make_it_paid", paid)).toEqual({ ok: false, error: "unknown_action" });
  });
});

describe("refunds", () => {
  test("full refund returns everything that is left", () => {
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 0, pendingCents: 0, requested: "full" })).toEqual({
      ok: true,
      amountCents: 11500,
      isFull: true,
    });
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 2500, pendingCents: 0, requested: "full" })).toEqual({
      ok: true,
      amountCents: 9000,
      isFull: true,
    });
  });
  test("partial refunds cannot exceed what is left, counting refunds in progress", () => {
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 0, pendingCents: 0, requested: 2500 })).toEqual({
      ok: true,
      amountCents: 2500,
      isFull: false,
    });
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 10000, pendingCents: 0, requested: 2500 })).toEqual({
      ok: false,
      error: "exceeds_remaining",
    });
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 0, pendingCents: 11500, requested: "full" })).toEqual({
      ok: false,
      error: "refund_in_progress",
    });
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 11500, pendingCents: 0, requested: "full" })).toEqual({
      ok: false,
      error: "nothing_to_refund",
    });
    expect(evaluateRefund({ paidCents: 11500, refundedCents: 0, pendingCents: 0, requested: 0 })).toEqual({
      ok: false,
      error: "invalid_amount",
    });
  });
  test("payment status follows refunds that succeeded", () => {
    expect(paymentStatusAfterRefund(11500, 0)).toBe("paid");
    expect(paymentStatusAfterRefund(11500, 2500)).toBe("partially_refunded");
    expect(paymentStatusAfterRefund(11500, 11500)).toBe("refunded");
  });
});

describe("configuration", () => {
  test("no configuration means demo mode outside production", () => {
    const config = resolveBookingConfig({});
    expect(config.paymentMode).toBe("demo");
    expect(config.emailMode).toBe("demo");
    expect(config.errors).toEqual([]);
    expect(demoToolsAllowed(config)).toBe(true);
  });
  test("production never runs demo payments unless explicitly allowed", () => {
    expect(resolveBookingConfig({ NODE_ENV: "production" }).errors.length).toBe(1);
    expect(
      resolveBookingConfig({ NODE_ENV: "production", BOOKING_ALLOW_DEMO_IN_PRODUCTION: "true" }).errors,
    ).toEqual([]);
  });
  test("Stripe modes without valid credentials are errors, never a silent demo", () => {
    const missing = resolveBookingConfig({ BOOKING_PAYMENT_MODE: "stripe_test" });
    expect(missing.paymentMode).toBe("stripe_test");
    expect(missing.errors.length).toBeGreaterThan(0);
    const testKeyInLive = resolveBookingConfig({
      BOOKING_PAYMENT_MODE: "stripe_live",
      STRIPE_SECRET_KEY: "sk_test_x",
      STRIPE_WEBHOOK_SECRET: "whsec_x",
      BOOKING_SITE_URL: "https://example.com",
      BOOKING_EMAIL_MODE: "resend",
      RESEND_API_KEY: "re_x",
      BOOKING_EMAIL_FROM: "a@b.co",
    });
    expect(testKeyInLive.errors).toEqual(["BOOKING_PAYMENT_MODE=stripe_live needs a Stripe live secret key."]);
    const liveKeyAlone = resolveBookingConfig({ STRIPE_SECRET_KEY: "sk_live_x" });
    expect(liveKeyAlone.paymentMode).toBe("demo");
  });
  test("resend without credentials is an error", () => {
    expect(resolveBookingConfig({ BOOKING_EMAIL_MODE: "resend" }).errors.length).toBe(2);
  });
});

describe("request validation", () => {
  const valid = {
    tourId: "red-tour-2h",
    adults: 2,
    minors: 1,
    requestedDate: "2027-03-10",
    requestedTime: "10:30",
    fullName: "Demo Customer",
    email: "Demo@Example.com",
    phone: "+34 600 000 000",
    notes: "",
    locale: "en",
    acknowledged: true,
    idempotencyKey: "0123456789abcdef0123",
  };
  test("accepts a complete request and normalises the email", () => {
    const result = parseBookingRequest(valid, "2027-01-01");
    expect(result.ok && result.value.email).toBe("demo@example.com");
  });
  test("the notice must be acknowledged", () => {
    const result = parseBookingRequest({ ...valid, acknowledged: false }, "2027-01-01");
    expect(result).toEqual({ ok: false, fieldErrors: { acknowledged: "must_accept" } });
  });
  test("rejects past dates, impossible dates, bad email and phone", () => {
    const result = parseBookingRequest(
      { ...valid, requestedDate: "2026-12-31", email: "nope", phone: "abc", requestedTime: "25:00" },
      "2027-01-01",
    );
    expect(result).toEqual({
      ok: false,
      fieldErrors: { requestedDate: "past_date", email: "invalid", phone: "invalid", requestedTime: "invalid" },
    });
    const impossible = parseBookingRequest({ ...valid, requestedDate: "2027-02-30" }, "2027-01-01");
    expect(impossible).toEqual({ ok: false, fieldErrors: { requestedDate: "invalid" } });
  });
});

describe("emails", () => {
  const data = {
    reference: "ETK-AAAA-BBBB",
    customerName: "Demo <Customer>",
    customerEmail: "demo@example.com",
    customerPhone: "+34 600 000 000",
    tourTitle: "Red Tour",
    adults: 2,
    minors: 1,
    requestedDate: "2027-03-10",
    requestedTime: "10:30",
    totalCents: 11500,
    currency: "EUR",
  };
  test("the request confirmation says the schedule is still to be agreed, in every language", () => {
    expect(buildEmail("customer_request_received", "en", data).text).toContain("not a guaranteed reservation");
    expect(buildEmail("customer_request_received", "es", data).text).toContain("no una reserva garantizada");
    expect(buildEmail("customer_request_received", "ca", data).text).toContain("no una reserva garantida");
  });
  test("customer text is escaped in the HTML version", () => {
    expect(buildEmail("customer_request_received", "en", data).html).toContain("Demo &lt;Customer&gt;");
  });
  test("the schedule confirmation shows the confirmed slot, not the requested one", () => {
    const email = buildEmail("customer_schedule_confirmed", "en", {
      ...data,
      confirmedDate: "2027-03-11",
      confirmedStartTime: "09:00",
      confirmedEndTime: "11:00",
    });
    expect(email.text).toContain("2027-03-11 · 09:00–11:00");
    expect(email.text).not.toContain("2027-03-10");
  });
});
