import type { Payload } from "payload";
import { beforeEach, describe, expect, test } from "vitest";

import { createFakePayload, type FakePayload } from "../../test-stubs/fakePayload";
import { stripeBehaviour, stripeCalls } from "../../test-stubs/stripe";
import { bookingEndpoints } from "../../src/booking/endpoints";
import {
  createBookingRequest,
  demoCheckout,
  findBookingForCustomer,
  getPublicBookingConfig,
  retryCheckout,
} from "../../src/booking/services/bookings";
import { resetDemoData, seedDemoData } from "../../src/booking/services/demo";
import { performOwnerAction } from "../../src/booking/services/ownerActions";
import { getOverview } from "../../src/booking/services/overview";

const owner = { label: "owner@test" };
let fake: FakePayload;
let payload: Payload;
let n = 0;

const DEMO_ENV = { PAYLOAD_SECRET: "test-secret" };
const STRIPE_ENV = {
  PAYLOAD_SECRET: "test-secret",
  BOOKING_PAYMENT_MODE: "stripe_test",
  STRIPE_SECRET_KEY: "sk_test_123",
  STRIPE_WEBHOOK_SECRET: "whsec_123",
  BOOKING_SITE_URL: "https://site.test",
};
const BOOKING_KEYS = [
  "BOOKING_ENABLED",
  "BOOKING_PAYMENT_MODE",
  "BOOKING_EMAIL_MODE",
  "BOOKING_ALLOW_DEMO_IN_PRODUCTION",
  "BOOKING_SITE_URL",
  "BOOKING_NOTIFICATION_EMAIL",
  "BOOKING_EMAIL_FROM",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "NODE_ENV",
];
function setEnv(values: Record<string, string>) {
  for (const key of BOOKING_KEYS) delete process.env[key];
  Object.assign(process.env, values);
}

const request = (overrides: Record<string, unknown> = {}) => ({
  tourId: "red-tour-2h",
  adults: 2,
  minors: 1,
  requestedDate: "2099-06-10",
  requestedTime: "10:00",
  fullName: "Test Customer",
  email: "customer@example.com",
  phone: "+34 600 000 000",
  notes: "",
  locale: "en",
  acknowledged: true,
  idempotencyKey: `test-key-${String(++n).padStart(8, "0")}`,
  ...overrides,
});

const rows = (name: string) => fake.tables.get(name) ?? [];
const emails = (template: string) => rows("bookingNotifications").filter((row) => row["template"] === template);

async function paidBooking(overrides: Record<string, unknown> = {}) {
  const started = await createBookingRequest(payload, request(overrides));
  if (!started.ok) throw new Error(`create failed: ${started.error}`);
  await demoCheckout(payload, { ...started.data, outcome: "paid" });
  const booking = await findBookingForCustomer(payload, started.data.reference, started.data.token);
  if (!booking) throw new Error("booking missing");
  return { ...started.data, id: booking.id };
}

beforeEach(async () => {
  setEnv(DEMO_ENV);
  fake = createFakePayload();
  payload = fake as unknown as Payload;
  fake.globals.set("bookingSettings", { ownerNotificationEmail: "owner@example.com" });
  await fake.create({
    collection: "bookableTours",
    data: {
      tourId: "red-tour-2h",
      title: "Red Tour",
      content: {
        en: { title: "Red Tour" },
        es: { title: "Tour Rojo" },
        ca: { title: "Tour Vermell" },
      },
      adultPrice: 35,
      durationMinutes: 120,
      currency: "EUR",
      minParticipants: 1,
      bookingEnabled: true,
    },
  });
  stripeCalls.length = 0;
  stripeBehaviour.refundStatus = "pending";
});

describe("customer request and demo payment", () => {
  test("public booking config uses localized titles from tour content", async () => {
    expect(await getPublicBookingConfig(payload)).toMatchObject({
      enabled: true,
      tours: [{ title: { en: "Red Tour", es: "Tour Rojo", ca: "Tour Vermell" } }],
    });
  });

  test("the server prices the request from CMS data and ignores any total sent by the browser", async () => {
    const started = await createBookingRequest(payload, request({ total: 1, pricing: { total: 1 } }));
    expect(started.ok).toBe(true);
    const booking = rows("bookings")[0] as Record<string, any>;
    // Red tour is €35; minors pay the tour price until a minor price is set: 3 × 35.
    expect(booking["pricing"]).toMatchObject({ adultUnitPrice: 35, minorUnitPrice: 35, total: 105, currency: "EUR" });
    expect(booking).toMatchObject({ bookingStatus: "pending_payment", paymentStatus: "unpaid", isDemo: true });
    expect(rows("paymentRecords")[0]).toMatchObject({ status: "pending", amount: 105, provider: "demo" });
  });

  test("a simulated successful payment moves the request to pending_review / paid and generates both emails", async () => {
    const started = await createBookingRequest(payload, request());
    if (!started.ok) throw new Error("create failed");
    const result = await demoCheckout(payload, { ...started.data, outcome: "paid" });
    expect(result.ok && result.data).toMatchObject({ bookingStatus: "pending_review", paymentStatus: "paid" });
    expect(rows("paymentRecords")[0]).toMatchObject({ status: "paid" });
    expect(emails("customer_request_received")).toHaveLength(1);
    expect(emails("owner_new_paid_request")[0]).toMatchObject({ to: "owner@example.com", status: "preview" });
    expect(String(emails("customer_request_received")[0]?.["text"])).toContain("not a guaranteed reservation");
  });

  test("a failed simulated payment leaves the booking unpaid and can be retried", async () => {
    const started = await createBookingRequest(payload, request());
    if (!started.ok) throw new Error("create failed");
    const failed = await demoCheckout(payload, { ...started.data, outcome: "failed" });
    expect(failed.ok && failed.data).toMatchObject({
      bookingStatus: "pending_payment",
      paymentStatus: "payment_failed",
      canRetryPayment: true,
    });
    expect(emails("customer_payment_failed")).toHaveLength(1);
    const retry = await retryCheckout(payload, started.data.reference, started.data.token);
    expect(retry.ok).toBe(true);
    const paid = await demoCheckout(payload, { ...started.data, outcome: "paid" });
    expect(paid.ok && paid.data.paymentStatus).toBe("paid");
  });

  test("a cancelled checkout never creates a paid booking", async () => {
    const started = await createBookingRequest(payload, request());
    if (!started.ok) throw new Error("create failed");
    const cancelled = await demoCheckout(payload, { ...started.data, outcome: "cancelled" });
    expect(cancelled.ok && cancelled.data).toMatchObject({ bookingStatus: "pending_payment", paymentStatus: "unpaid" });
    expect(rows("paymentRecords")[0]).toMatchObject({ status: "cancelled" });
    expect(emails("customer_request_received")).toHaveLength(0);
  });

  test("the same submission sent twice creates one booking", async () => {
    const body = request();
    const first = await createBookingRequest(payload, body);
    const second = await createBookingRequest(payload, body);
    expect(first.ok && second.ok && first.data.reference === second.data.reference).toBe(true);
    expect(rows("bookings")).toHaveLength(1);
  });

  test("paying twice does not duplicate anything", async () => {
    const started = await createBookingRequest(payload, request());
    if (!started.ok) throw new Error("create failed");
    await demoCheckout(payload, { ...started.data, outcome: "paid" });
    const again = await demoCheckout(payload, { ...started.data, outcome: "paid" });
    expect(again).toMatchObject({ ok: false, error: "no_open_checkout" });
    expect(emails("customer_request_received")).toHaveLength(1);
  });

  test("a booking can only be read with its private token", async () => {
    const started = await createBookingRequest(payload, request());
    if (!started.ok) throw new Error("create failed");
    expect(await findBookingForCustomer(payload, started.data.reference, "0".repeat(64))).toBeNull();
    expect(await findBookingForCustomer(payload, started.data.reference, started.data.token)).not.toBeNull();
  });

  test("invalid input, unknown tours and paused booking are refused", async () => {
    expect(await createBookingRequest(payload, request({ acknowledged: false }))).toMatchObject({
      ok: false,
      status: 400,
      fieldErrors: { acknowledged: "must_accept" },
    });
    expect(await createBookingRequest(payload, request({ tourId: "no-such-tour" }))).toMatchObject({
      ok: false,
      error: "tour_not_bookable",
    });
    expect(await createBookingRequest(payload, request({ adults: 0, minors: 2 }))).toMatchObject({
      ok: false,
      error: "adult_required",
    });
    fake.globals.set("bookingSettings", { bookingEnabled: false });
    expect(await createBookingRequest(payload, request())).toMatchObject({ ok: false, error: "booking_disabled" });
    expect(await getPublicBookingConfig(payload)).toEqual({ enabled: false, reason: "booking_disabled" });
  });
});

describe("owner workflow", () => {
  test("contact, negotiate, confirm the agreed schedule, complete", async () => {
    const booking = await paidBooking();
    expect((await performOwnerAction(payload, booking.id, "mark_contacted", {}, owner)).ok).toBe(true);
    expect((await performOwnerAction(payload, booking.id, "mark_negotiating", {}, owner)).ok).toBe(true);

    const noSchedule = await performOwnerAction(payload, booking.id, "confirm", {}, owner);
    expect(noSchedule).toMatchObject({ ok: false, error: "schedule_required" });

    const confirmed = await performOwnerAction(
      payload,
      booking.id,
      "confirm",
      { confirmedDate: "2099-06-11", confirmedStartTime: "09:00" },
      owner,
    );
    // Red tour lasts 2 hours, so the end time is filled in.
    expect(confirmed.ok && confirmed.data).toMatchObject({
      bookingStatus: "confirmed",
      requestedDate: "2099-06-10",
      requestedTime: "10:00",
      confirmedDate: "2099-06-11",
      confirmedStartTime: "09:00",
      confirmedEndTime: "11:00",
    });
    const email = emails("customer_schedule_confirmed")[0];
    expect(String(email?.["text"])).toContain("2099-06-11 · 09:00–11:00");

    const done = await performOwnerAction(payload, booking.id, "complete", {}, owner);
    expect(done.ok && done.data["bookingStatus"]).toBe("completed");
    const types = (done.ok ? done.data["activity"] : []).map((entry: { type: string }) => entry.type);
    expect(types).toEqual([
      "booking_created",
      "payment_paid",
      "customer_contacted",
      "status_changed",
      "booking_confirmed",
      "booking_completed",
    ]);
  });

  test("an unpaid request cannot be confirmed", async () => {
    const started = await createBookingRequest(payload, request());
    if (!started.ok) throw new Error("create failed");
    const booking = await findBookingForCustomer(payload, started.data.reference, started.data.token);
    const result = await performOwnerAction(
      payload,
      booking?.id ?? "",
      "confirm",
      { confirmedDate: "2099-06-11", confirmedStartTime: "09:00" },
      owner,
    );
    expect(result).toMatchObject({ ok: false, error: "not_allowed_from_status" });
  });

  test("confirmed requests may overlap because schedule conflicts are not checked", async () => {
    const first = await paidBooking();
    const second = await paidBooking();
    const slot = { confirmedDate: "2099-06-11", confirmedStartTime: "09:00" };

    expect((await performOwnerAction(payload, first.id, "confirm", slot, owner)).ok).toBe(true);
    expect((await performOwnerAction(payload, second.id, "confirm", slot, owner)).ok).toBe(true);
  });

  test("proposing an alternative emails the customer and keeps the booking unconfirmed", async () => {
    const booking = await paidBooking();
    const result = await performOwnerAction(
      payload,
      booking.id,
      "request_reschedule",
      { proposedDate: "2099-06-12", proposedTime: "16:00", message: "Morning is full." },
      owner,
    );
    expect(result.ok && result.data["bookingStatus"]).toBe("reschedule_requested");
    expect(String(emails("customer_reschedule_proposed")[0]?.["text"])).toContain("2099-06-12 · 16:00 — Morning is full.");
  });
});

describe("cancellation and refunds (demo)", () => {
  test("cancel needs a reason and leaves the payment to be refunded", async () => {
    const booking = await paidBooking();
    expect(await performOwnerAction(payload, booking.id, "cancel", {}, owner)).toMatchObject({
      ok: false,
      error: "reason_required",
    });
    const cancelled = await performOwnerAction(payload, booking.id, "cancel", { reason: "No agreement" }, owner);
    expect(cancelled.ok && cancelled.data).toMatchObject({ bookingStatus: "cancelled", paymentStatus: "paid" });
    expect(emails("customer_cancelled")).toHaveLength(1);
    expect((await getOverview(payload)).counts.refundsOutstanding).toBe(1);
  });

  test("a full refund marks the booking refunded and cannot be issued twice", async () => {
    const booking = await paidBooking();
    await performOwnerAction(payload, booking.id, "cancel", { reason: "No agreement" }, owner);
    const refund = { amount: "full", reason: "Cancelled", idempotencyKey: "refund-key-1" };
    const first = await performOwnerAction(payload, booking.id, "refund", refund, owner);
    expect(first.ok && first.data).toMatchObject({ paymentStatus: "refunded", refundedAmount: 105 });
    // Same click again: answered from the stored refund, nothing new is created.
    const repeat = await performOwnerAction(payload, booking.id, "refund", refund, owner);
    expect(repeat.ok).toBe(true);
    const another = await performOwnerAction(
      payload,
      booking.id,
      "refund",
      { ...refund, idempotencyKey: "refund-key-2" },
      owner,
    );
    expect(another).toMatchObject({ ok: false, error: "nothing_to_refund" });
    const record = rows("paymentRecords")[0] as Record<string, any>;
    expect(record["refunds"]).toHaveLength(1);
    expect(record).toMatchObject({ status: "refunded", refundedAmount: 105 });
    expect(emails("customer_refund_full")).toHaveLength(1);
    expect((await getOverview(payload)).counts.refundsOutstanding).toBe(0);
  });

  test("partial refunds add up and cannot exceed what was paid", async () => {
    const booking = await paidBooking();
    const partial = await performOwnerAction(
      payload,
      booking.id,
      "refund",
      { amount: 35, reason: "One person fewer", idempotencyKey: "refund-key-a" },
      owner,
    );
    expect(partial.ok && partial.data).toMatchObject({ paymentStatus: "partially_refunded", refundedAmount: 35 });
    expect(emails("customer_refund_partial")).toHaveLength(1);
    const tooMuch = await performOwnerAction(
      payload,
      booking.id,
      "refund",
      { amount: 100, reason: "Too much", idempotencyKey: "refund-key-b" },
      owner,
    );
    expect(tooMuch).toMatchObject({ ok: false, error: "exceeds_remaining" });
    const rest = await performOwnerAction(
      payload,
      booking.id,
      "refund",
      { amount: "full", reason: "Rest", idempotencyKey: "refund-key-c" },
      owner,
    );
    expect(rest.ok && rest.data).toMatchObject({ paymentStatus: "refunded", refundedAmount: 105 });
    expect(await performOwnerAction(payload, booking.id, "refund", { amount: 1, reason: "x" }, owner)).toMatchObject({
      ok: false,
    });
  });
});

describe("demo data", () => {
  test("seed creates flagged samples through the real workflow, reset removes only those", async () => {
    const seeded = await seedDemoData(payload, owner);
    expect(seeded.bookings).toHaveLength(5);
    expect(rows("bookings").every((row) => row["isDemo"] === true)).toBe(true);
    const statuses = rows("bookings").map((row) => `${row["bookingStatus"]}/${row["paymentStatus"]}`).sort();
    expect(statuses).toEqual([
      "cancelled/refunded",
      "confirmed/paid",
      "negotiating/paid",
      "pending_payment/payment_failed",
      "pending_review/paid",
    ]);
    await resetDemoData(payload);
    expect(rows("bookings")).toHaveLength(0);
    expect(rows("paymentRecords")).toHaveLength(0);
    expect(rows("bookingNotifications")).toHaveLength(0);
    expect(rows("bookableTours")).toHaveLength(1);
    expect(rows("bookableTours")[0]).toMatchObject({ adultPrice: 35, tourId: "red-tour-2h" });
  });

  test("demo seeding does not create records when no real tours are configured", async () => {
    fake.tables.set("bookableTours", []);
    await expect(seedDemoData(payload, owner)).resolves.toMatchObject({
      bookings: [],
      reason: "no_bookable_tours",
    });
    expect(rows("bookings")).toHaveLength(0);
  });
});

describe("endpoints", () => {
  const endpoint = (path: string, method: string) => {
    const found = bookingEndpoints.find((item) => item.path === path && item.method === method);
    if (!found) throw new Error(`no endpoint ${method} ${path}`);
    return found.handler;
  };
  const call = (
    path: string,
    method: string,
    options: { body?: unknown; user?: unknown; params?: Record<string, string>; headers?: Record<string, string>; url?: string } = {},
  ) => {
    const raw = options.body === undefined ? "" : typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    return endpoint(path, method)({
      payload,
      user: options.user ?? null,
      url: options.url ?? "http://cms.test/api" + path,
      headers: new Headers(options.headers ?? {}),
      routeParams: options.params ?? {},
      json: async () => JSON.parse(raw || "{}"),
      text: async () => raw,
    } as never) as Promise<Response>;
  };

  test("owner endpoints refuse visitors and editors", async () => {
    const booking = await paidBooking();
    for (const user of [null, { role: "editor", email: "e@test" }]) {
      const overview = await call("/booking/admin/overview", "get", { user });
      const action = await call("/booking/admin/bookings/:id/actions", "post", {
        user,
        params: { id: booking.id },
        body: { action: "cancel", input: { reason: "nope" } },
      });
      const seed = await call("/booking/admin/demo/seed", "post", { user });
      expect([overview.status, action.status, seed.status]).toEqual([403, 403, 403]);
    }
    expect(rows("bookings")[0]).toMatchObject({ bookingStatus: "pending_review" });
  });

  test("the public status answer contains no private fields", async () => {
    const booking = await paidBooking({ notes: "customer note" });
    await performOwnerAction(payload, booking.id, "add_note", { note: "private owner note" }, owner);
    const response = await call("/booking/requests/:reference", "get", {
      params: { reference: booking.reference },
      url: `http://cms.test/api/booking/requests/${booking.reference}?token=${booking.token}`,
    });
    const text = await response.text();
    expect(response.status).toBe(200);
    for (const secret of ["private owner note", "customer@example.com", "+34 600", "activity", "internalNotes"]) {
      expect(text).not.toContain(secret);
    }
    const wrong = await call("/booking/requests/:reference", "get", {
      params: { reference: booking.reference },
      url: `http://cms.test/api/booking/requests/${booking.reference}?token=${"a".repeat(64)}`,
    });
    expect(wrong.status).toBe(404);
  });

  test("demo tools are off when demo payments are not the configured mode", async () => {
    setEnv(STRIPE_ENV);
    const admin = { role: "admin", email: "a@test" };
    expect((await call("/booking/admin/demo/seed", "post", { user: admin })).status).toBe(403);
    expect((await call("/booking/demo-checkout", "post", { body: { outcome: "paid" } })).status).toBe(403);
  });
});

describe("Stripe test mode (stubbed Stripe)", () => {
  const webhook = bookingEndpoints.find((item) => item.path === "/booking/webhooks/stripe");
  const deliver = (event: unknown, signature = "valid:whsec_123") => {
    const raw = JSON.stringify(event);
    return webhook?.handler({
      payload,
      headers: new Headers({ "stripe-signature": signature }),
      text: async () => raw,
    } as never) as Promise<Response>;
  };
  const completed = (sessionId: string, id = "evt_1") => ({
    id,
    type: "checkout.session.completed",
    livemode: false,
    data: { object: { id: sessionId, payment_status: "paid", payment_intent: "pi_test_1" } },
  });

  beforeEach(() => setEnv(STRIPE_ENV));

  test("selecting Stripe without credentials is an error, never a demo payment", async () => {
    setEnv({ PAYLOAD_SECRET: "test-secret", BOOKING_PAYMENT_MODE: "stripe_test" });
    expect(await createBookingRequest(payload, request())).toMatchObject({ ok: false, status: 503, error: "not_configured" });
    expect(rows("bookings")).toHaveLength(0);
  });

  test("checkout is created on the server with the server's amounts", async () => {
    const started = await createBookingRequest(payload, request());
    expect(started.ok && started.data.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\//);
    const params = stripeCalls[0]?.params as Record<string, any>;
    expect(params["line_items"].map((line: any) => [line.quantity, line.price_data.unit_amount])).toEqual([
      [2, 3500],
      [1, 3500],
    ]);
    expect(params["success_url"]).toContain("https://site.test/en/booking/status/");
    expect(rows("bookings")[0]).toMatchObject({ paymentStatus: "unpaid", isDemo: false, paymentMode: "stripe_test" });
  });

  test("only a correctly signed webhook marks the booking paid; a repeat is ignored", async () => {
    await createBookingRequest(payload, request());
    const sessionId = String(rows("paymentRecords")[0]?.["checkoutSessionId"]);

    expect((await deliver(completed(sessionId), "forged")).status).toBe(400);
    expect(rows("bookings")[0]).toMatchObject({ bookingStatus: "pending_payment", paymentStatus: "unpaid" });

    expect((await deliver(completed(sessionId))).status).toBe(200);
    expect((await deliver(completed(sessionId))).status).toBe(200);
    expect(rows("bookings")[0]).toMatchObject({ bookingStatus: "pending_review", paymentStatus: "paid" });
    expect(rows("paymentRecords")[0]).toMatchObject({ status: "paid", paymentIntentId: "pi_test_1" });
    expect(rows("bookingPaymentEvents")).toHaveLength(1);
    expect(emails("customer_request_received")).toHaveLength(1);
    expect(emails("owner_new_paid_request")).toHaveLength(1);
    const activity = (rows("bookings")[0] as Record<string, any>)["activity"];
    expect(activity.filter((entry: { type: string }) => entry.type === "payment_paid")).toHaveLength(1);
  });

  test("live-mode events are ignored in test mode", async () => {
    await createBookingRequest(payload, request());
    const sessionId = String(rows("paymentRecords")[0]?.["checkoutSessionId"]);
    await deliver({ ...completed(sessionId), livemode: true });
    expect(rows("bookings")[0]).toMatchObject({ paymentStatus: "unpaid" });
  });

  test("a refund is completed only when Stripe says so", async () => {
    await createBookingRequest(payload, request());
    const sessionId = String(rows("paymentRecords")[0]?.["checkoutSessionId"]);
    await deliver(completed(sessionId));
    const bookingId = String(rows("bookings")[0]?.id);

    const requested = await performOwnerAction(
      payload,
      bookingId,
      "refund",
      { amount: "full", reason: "Cancelled", idempotencyKey: "refund-key-s1" },
      owner,
    );
    // Stripe answered "pending": requested, but not yet returned to the customer.
    expect(requested.ok && requested.data).toMatchObject({ paymentStatus: "paid", refundedAmount: 0 });
    const second = await performOwnerAction(
      payload,
      bookingId,
      "refund",
      { amount: "full", reason: "Again", idempotencyKey: "refund-key-s2" },
      owner,
    );
    expect(second).toMatchObject({ ok: false, error: "refund_in_progress" });

    const refundId = (rows("paymentRecords")[0] as Record<string, any>)["refunds"][0].reference;
    const refundEvent = {
      id: "evt_refund_1",
      type: "refund.updated",
      livemode: false,
      data: { object: { id: refundId, status: "succeeded", payment_intent: "pi_test_1" } },
    };
    await deliver(refundEvent);
    await deliver(refundEvent);
    expect(rows("bookings")[0]).toMatchObject({ paymentStatus: "refunded", refundedAmount: 105 });
    expect(emails("customer_refund_full")).toHaveLength(1);
  });

  test("a failed Stripe refund returns nothing and says so", async () => {
    stripeBehaviour.refundStatus = "failed";
    await createBookingRequest(payload, request());
    await deliver(completed(String(rows("paymentRecords")[0]?.["checkoutSessionId"])));
    const result = await performOwnerAction(
      payload,
      String(rows("bookings")[0]?.id),
      "refund",
      { amount: "full", reason: "Cancelled", idempotencyKey: "refund-key-f1" },
      owner,
    );
    expect(result).toMatchObject({ ok: false, error: "refund_failed" });
    expect(rows("bookings")[0]).toMatchObject({ paymentStatus: "paid", refundedAmount: 0 });
  });
});

describe("email delivery modes", () => {
  test("resend without credentials blocks booking instead of dropping emails", async () => {
    setEnv({ ...DEMO_ENV, BOOKING_EMAIL_MODE: "resend" });
    expect(await createBookingRequest(payload, request())).toMatchObject({ ok: false, error: "not_configured" });
  });
});
