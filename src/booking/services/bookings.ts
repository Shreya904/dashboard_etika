import type { Payload } from "payload";

import { computeQuote, participantLimits, type Quote, type TourPricing } from "../core/pricing";
import { generateReference, safeEqual } from "../core/reference";
import { todayInBarcelona } from "../core/schedule";
import { applyPaymentOutcome } from "../core/status";
import { fromCents, SLUGS, toCents, type BookingLocale } from "../core/types";
import { parseBookingRequest } from "../core/validation";
import { create, find, findById, findOne, relId, update, type Doc } from "../db";
import { getPaymentProvider, type CheckoutLine } from "../providers/payment";
import { notify } from "./notifications";
import {
  activityEntry,
  fail,
  getRuntimeConfig,
  getSettings,
  signReference,
  withActivity,
  type Result,
} from "./runtime";

/** What a customer (or anyone holding their private link) may see. Private notes stay hidden. */
export type PublicBooking = {
  reference: string;
  tourId: string;
  tourTitle: string;
  locale: string;
  adults: number;
  minors: number;
  requestedDate: string;
  requestedTime: string;
  confirmedDate: string | null;
  confirmedStartTime: string | null;
  confirmedEndTime: string | null;
  bookingStatus: string;
  paymentStatus: string;
  pricing: {
    adultUnitPrice: number;
    minorUnitPrice: number;
    adultSubtotal: number;
    minorSubtotal: number;
    supplement: number;
    total: number;
    currency: string;
  };
  refundedAmount: number;
  paymentMode: string;
  canRetryPayment: boolean;
};

export type CheckoutStart = {
  reference: string;
  token: string;
  paymentMode: string;
  /** Stripe's hosted checkout address, or null in demo mode. */
  checkoutUrl: string | null;
};

export function toPublicBooking(booking: Doc): PublicBooking {
  const pricing = booking["pricing"] ?? {};
  const awaiting =
    booking["bookingStatus"] === "pending_payment" &&
    (booking["paymentStatus"] === "unpaid" || booking["paymentStatus"] === "payment_failed");
  return {
    reference: booking["reference"],
    tourId: booking["tourId"] ?? "",
    tourTitle: booking["tourTitle"] ?? "",
    locale: booking["locale"] ?? "en",
    adults: booking["adults"] ?? 0,
    minors: booking["minors"] ?? 0,
    requestedDate: booking["requestedDate"] ?? "",
    requestedTime: booking["requestedTime"] ?? "",
    confirmedDate: booking["confirmedDate"] || null,
    confirmedStartTime: booking["confirmedStartTime"] || null,
    confirmedEndTime: booking["confirmedEndTime"] || null,
    bookingStatus: booking["bookingStatus"],
    paymentStatus: booking["paymentStatus"],
    pricing: {
      adultUnitPrice: pricing.adultUnitPrice ?? 0,
      minorUnitPrice: pricing.minorUnitPrice ?? 0,
      adultSubtotal: pricing.adultSubtotal ?? 0,
      minorSubtotal: pricing.minorSubtotal ?? 0,
      supplement: pricing.supplement ?? 0,
      total: pricing.total ?? 0,
      currency: pricing.currency ?? "EUR",
    },
    refundedAmount: booking["refundedAmount"] ?? 0,
    paymentMode: booking["paymentMode"] ?? "demo",
    canRetryPayment: awaiting,
  };
}

export function tourPricing(tour: Doc): TourPricing {
  return {
    adultPrice: tour["adultPrice"],
    minorPrice: tour["minorPrice"] ?? null,
    soloSupplement: tour["soloSupplement"] ?? null,
    currency: tour["currency"] || "EUR",
    minParticipants: tour["minParticipants"] ?? null,
    maxParticipants: tour["maxParticipants"] ?? null,
    bookingEnabled: tour["bookingEnabled"] !== false,
  };
}

function tourTitleForLocale(tour: Doc, locale: BookingLocale): string {
  const title = tour["title"];
  const legacyTitles = title && typeof title === "object" ? (title as Record<string, unknown>) : null;
  const content = tour["content"] && typeof tour["content"] === "object"
    ? (tour["content"] as Record<string, unknown>)
    : null;

  for (const language of [locale, "en", "es", "ca"] as const) {
    const languageContent = content?.[language];
    const localizedContent = languageContent && typeof languageContent === "object"
      ? (languageContent as Record<string, unknown>)
      : null;
    const contentTitle = localizedContent?.["title"];
    if (typeof contentTitle === "string" && contentTitle.trim()) return contentTitle.trim();

    const value = legacyTitles?.[language];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return typeof title === "string" && title.trim() ? title.trim() : "Tour";
}

/** Why online booking is unavailable right now, or null when it can be used. */
export async function bookingUnavailableReason(payload: Payload): Promise<string | null> {
  const config = getRuntimeConfig();
  if (config.errors.length > 0) return "not_configured";
  if (!config.enabled) return "booking_disabled";
  const settings = await getSettings(payload, config);
  return settings.bookingEnabled ? null : "booking_disabled";
}

/** Public information the website needs to show the booking form for its tours. */
export async function getPublicBookingConfig(payload: Payload) {
  const config = getRuntimeConfig();
  const reason = await bookingUnavailableReason(payload);
  if (reason) return { enabled: false as const, reason };
  const settings = await getSettings(payload, config);
  const tours = await find(payload, SLUGS.tours, { bookingEnabled: { not_equals: false } });
  return {
    enabled: true as const,
    paymentMode: config.paymentMode,
    policyText: settings.policyText,
    tours: tours.map((tour) => {
      const pricing = tourPricing(tour);
      return {
        tourId: tour["tourId"] as string,
        title: {
          en: tourTitleForLocale(tour, "en"),
          es: tourTitleForLocale(tour, "es"),
          ca: tourTitleForLocale(tour, "ca"),
        },
        adultPrice: pricing.adultPrice,
        minorPrice: typeof pricing.minorPrice === "number" ? pricing.minorPrice : null,
        soloSupplement: pricing.soloSupplement ?? 0,
        currency: pricing.currency,
        ...participantLimits(pricing),
      };
    }),
  };
}

const quoteLines = (quote: Quote, tourTitle: string): CheckoutLine[] => {
  const lines: CheckoutLine[] = [{ name: `${tourTitle} – adult`, unitCents: quote.adultUnitCents, quantity: quote.adults }];
  if (quote.minors > 0) {
    lines.push({ name: `${tourTitle} – minor`, unitCents: quote.minorUnitCents, quantity: quote.minors });
  }
  if (quote.supplementCents > 0) {
    lines.push({ name: "Single participant supplement", unitCents: quote.supplementCents, quantity: 1 });
  }
  return lines;
};

function linesFromBooking(booking: Doc): CheckoutLine[] {
  const p = booking["pricing"] ?? {};
  return quoteLines(
    {
      adults: booking["adults"],
      minors: booking["minors"],
      totalParticipants: booking["totalParticipants"],
      adultUnitCents: toCents(p.adultUnitPrice ?? 0),
      minorUnitCents: toCents(p.minorUnitPrice ?? 0),
      adultSubtotalCents: toCents(p.adultSubtotal ?? 0),
      minorSubtotalCents: toCents(p.minorSubtotal ?? 0),
      supplementCents: toCents(p.supplement ?? 0),
      totalCents: toCents(p.total ?? 0),
      currency: p.currency ?? "EUR",
    },
    booking["tourTitle"] ?? "Tour",
  );
}

/** Opens a checkout for a booking that is still waiting for its payment. */
async function startCheckout(payload: Payload, booking: Doc): Promise<Result<CheckoutStart>> {
  const config = getRuntimeConfig();
  let provider;
  try {
    provider = getPaymentProvider(config);
  } catch {
    return fail(503, "not_configured");
  }
  const token = await signReference(booking["reference"]);

  // Earlier attempts that never completed are closed, so only one checkout is open per booking.
  const open = await find(payload, SLUGS.payments, {
    and: [{ booking: { equals: booking.id } }, { status: { equals: "pending" } }],
  });
  for (const record of open) await update(payload, SLUGS.payments, record.id, { status: "cancelled" });

  const record = await create(payload, SLUGS.payments, {
    booking: booking.id,
    provider: provider.name,
    mode: provider.mode,
    status: "pending",
    amount: booking["pricing"]?.total ?? 0,
    currency: booking["pricing"]?.currency ?? "EUR",
    refundedAmount: 0,
    isDemo: provider.mode === "demo",
  });

  const locale = (booking["locale"] ?? "en") as BookingLocale;
  const base = `${config.siteUrl}/booking/status/${encodeURIComponent(booking["reference"])}?t=${token}&locale=${locale}`;
  try {
    const checkout = await provider.createCheckout({
      reference: booking["reference"],
      bookingId: booking.id,
      paymentRecordId: record.id,
      currency: booking["pricing"]?.currency ?? "EUR",
      lines: linesFromBooking(booking),
      customerEmail: booking["customer"]?.email ?? "",
      locale,
      successUrl: `${base}&from=checkout`,
      cancelUrl: `${base}&from=cancelled`,
    });
    await update(payload, SLUGS.payments, record.id, { checkoutSessionId: checkout.sessionId });
    await update(payload, SLUGS.bookings, booking.id, { payment: record.id, paymentMode: provider.mode });
    return {
      ok: true,
      data: {
        reference: booking["reference"],
        token,
        paymentMode: provider.mode,
        checkoutUrl: checkout.checkoutUrl,
      },
    };
  } catch (error) {
    await update(payload, SLUGS.payments, record.id, { status: "failed", failedAt: new Date().toISOString() });
    payload.logger?.error?.(
      `Checkout could not be started for ${booking["reference"]}: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    // The booking stays unpaid. A real-payment failure is never turned into a simulated success.
    return fail(502, "payment_unavailable");
  }
}

/** Creates a booking request from a website submission and opens its checkout. */
export async function createBookingRequest(payload: Payload, body: unknown): Promise<Result<CheckoutStart>> {
  const unavailable = await bookingUnavailableReason(payload);
  if (unavailable) return fail(503, unavailable);

  const parsed = parseBookingRequest(body, todayInBarcelona());
  if (!parsed.ok) {
    return { ok: false, status: 400, error: "validation_failed", fieldErrors: parsed.fieldErrors };
  }
  const input = parsed.value;

  // The same submission sent twice (double click, retry after a timeout) returns the first booking.
  const existing = await findOne(payload, SLUGS.bookings, { idempotencyKey: { equals: input.idempotencyKey } });
  if (existing) {
    if (existing["customer"]?.email !== input.email) return fail(409, "duplicate_submission");
    if (existing["bookingStatus"] !== "pending_payment") {
      return {
        ok: true,
        data: {
          reference: existing["reference"],
          token: await signReference(existing["reference"]),
          paymentMode: existing["paymentMode"] ?? "demo",
          checkoutUrl: null,
        },
      };
    }
    return startCheckout(payload, existing);
  }

  const tour = await findOne(payload, SLUGS.tours, { tourId: { equals: input.tourId } });
  if (!tour) return fail(404, "tour_not_bookable");

  // The total comes from CMS prices only. Nothing the browser sent about money is read.
  const quoted = computeQuote(tourPricing(tour), input.adults, input.minors);
  if (!quoted.ok) return fail(400, quoted.error);
  const quote = quoted.quote;
  const config = getRuntimeConfig();

  let booking: Doc | null = null;
  for (let attempt = 0; attempt < 3 && !booking; attempt += 1) {
    const reference = generateReference();
    if (await findOne(payload, SLUGS.bookings, { reference: { equals: reference } })) continue;
    booking = await create(payload, SLUGS.bookings, {
      reference,
      bookingStatus: "pending_payment",
      paymentStatus: "unpaid",
      customer: { fullName: input.fullName, email: input.email, phone: input.phone, notes: input.notes },
      tour: tour.id,
      tourId: input.tourId,
      tourTitle: tourTitleForLocale(tour, input.locale),
      locale: input.locale,
      adults: quote.adults,
      minors: quote.minors,
      totalParticipants: quote.totalParticipants,
      requestedDate: input.requestedDate,
      requestedTime: input.requestedTime,
      pricing: {
        adultUnitPrice: fromCents(quote.adultUnitCents),
        minorUnitPrice: fromCents(quote.minorUnitCents),
        adultSubtotal: fromCents(quote.adultSubtotalCents),
        minorSubtotal: fromCents(quote.minorSubtotalCents),
        supplement: fromCents(quote.supplementCents),
        total: fromCents(quote.totalCents),
        currency: quote.currency,
      },
      refundedAmount: 0,
      paymentMode: config.paymentMode,
      acknowledgedNotice: true,
      idempotencyKey: input.idempotencyKey,
      isDemo: config.paymentMode === "demo",
      activity: [activityEntry("booking_created", "Booking request created from the website.")],
    });
  }
  if (!booking) return fail(500, "reference_unavailable");
  return startCheckout(payload, booking);
}

/** Finds a booking by reference, but only for someone holding its private token. */
export async function findBookingForCustomer(
  payload: Payload,
  reference: unknown,
  token: unknown,
): Promise<Doc | null> {
  if (typeof reference !== "string" || typeof token !== "string") return null;
  if (!/^[A-Z0-9-]{6,24}$/.test(reference) || !/^[a-f0-9]{64}$/.test(token)) return null;
  if (!safeEqual(await signReference(reference), token)) return null;
  return findOne(payload, SLUGS.bookings, { reference: { equals: reference } });
}

export async function retryCheckout(payload: Payload, reference: unknown, token: unknown): Promise<Result<CheckoutStart>> {
  const unavailable = await bookingUnavailableReason(payload);
  if (unavailable) return fail(503, unavailable);
  const booking = await findBookingForCustomer(payload, reference, token);
  if (!booking) return fail(404, "not_found");
  if (!toPublicBooking(booking).canRetryPayment) return fail(409, "not_awaiting_payment");
  return startCheckout(payload, booking);
}

export type PaymentOutcome = "paid" | "failed" | "cancelled" | "expired";

/**
 * Applies a VERIFIED payment outcome. The only callers are the Stripe webhook (after its
 * signature check) and the demo checkout (demo mode only). The website's success page never does.
 * Safe to call any number of times with the same event id.
 */
export async function recordPaymentOutcome(
  payload: Payload,
  input: {
    paymentRecord: Doc;
    outcome: PaymentOutcome;
    eventId: string;
    eventType: string;
    paymentIntentId?: string;
  },
): Promise<{ duplicate: boolean; booking: Doc | null }> {
  const bookingId = relId(input.paymentRecord["booking"]);
  const booking = bookingId ? await findById(payload, SLUGS.bookings, bookingId) : null;
  if (await findOne(payload, SLUGS.paymentEvents, { eventId: { equals: input.eventId } })) {
    return { duplicate: true, booking };
  }
  if (!booking) return { duplicate: false, booking: null };

  const now = new Date().toISOString();
  const record = input.paymentRecord;
  const events = [
    ...(Array.isArray(record["events"]) ? record["events"] : []),
    { eventId: input.eventId, type: input.eventType, at: now },
  ];
  const recordStatus: Record<PaymentOutcome, string> = {
    paid: "paid",
    failed: "failed",
    cancelled: "cancelled",
    expired: "expired",
  };
  // A record that is already paid or refunded is never moved backwards by a late event.
  const recordIsOpen = record["status"] === "pending" || record["status"] === "failed";
  await update(payload, SLUGS.payments, record.id, {
    events,
    ...(recordIsOpen ? { status: recordStatus[input.outcome] } : {}),
    ...(recordIsOpen && input.outcome === "paid" ? { paidAt: now } : {}),
    ...(recordIsOpen && input.outcome === "failed" ? { failedAt: now } : {}),
    ...(input.paymentIntentId ? { paymentIntentId: input.paymentIntentId } : {}),
  });

  const next = applyPaymentOutcome(
    { bookingStatus: booking["bookingStatus"], paymentStatus: booking["paymentStatus"] },
    input.outcome,
  );
  let updated = booking;
  const paidAfterCancel = input.outcome === "paid" && next.changed && next.bookingStatus !== "pending_review";
  const messages: Record<PaymentOutcome, string> = {
    paid: paidAfterCancel
      ? "Payment received after this booking was cancelled. A refund is outstanding."
      : "Payment received. Request moved to the owner's review queue.",
    failed: "Payment failed. No amount was charged.",
    cancelled: "Customer left the checkout without paying.",
    expired: "Checkout expired without payment.",
  };
  if (next.changed || input.outcome === "cancelled" || input.outcome === "expired") {
    updated = await update(payload, SLUGS.bookings, booking.id, {
      bookingStatus: next.bookingStatus,
      paymentStatus: next.paymentStatus,
      payment: record.id,
      activity: withActivity(booking, activityEntry(`payment_${input.outcome}`, messages[input.outcome])),
    });
  }

  await create(payload, SLUGS.paymentEvents, {
    eventId: input.eventId,
    type: input.eventType,
    provider: record["provider"],
    booking: booking.id,
    isDemo: record["isDemo"] === true,
  }).catch(() => undefined); // a concurrent delivery already stored it

  if (next.changed && input.outcome === "paid") {
    if (!paidAfterCancel) await notify(payload, { template: "customer_request_received", booking: updated, dedupe: "once" });
    await notify(payload, { template: "owner_new_paid_request", booking: updated, dedupe: "once" });
  }
  if (next.changed && input.outcome === "failed") {
    await notify(payload, { template: "customer_payment_failed", booking: updated, dedupe: record.id });
    await notify(payload, { template: "owner_payment_failed", booking: updated, dedupe: record.id });
  }
  return { duplicate: false, booking: updated };
}

/** The simulated checkout. Refused outright unless the CMS is in demo payment mode. */
export async function demoCheckout(
  payload: Payload,
  body: unknown,
): Promise<Result<PublicBooking>> {
  const config = getRuntimeConfig();
  if (config.paymentMode !== "demo" || config.errors.length > 0) return fail(403, "demo_mode_off");
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const outcome = raw["outcome"];
  if (outcome !== "paid" && outcome !== "failed" && outcome !== "cancelled") return fail(400, "invalid_outcome");

  const booking = await findBookingForCustomer(payload, raw["reference"], raw["token"]);
  if (!booking) return fail(404, "not_found");
  const record = await findOne(payload, SLUGS.payments, {
    and: [{ booking: { equals: booking.id } }, { status: { equals: "pending" } }, { provider: { equals: "demo" } }],
  });
  if (!record) return fail(409, "no_open_checkout");

  const result = await recordPaymentOutcome(payload, {
    paymentRecord: record,
    outcome,
    eventId: `${record["checkoutSessionId"]}:${outcome}`,
    eventType: `demo.checkout.${outcome}`,
    ...(outcome === "paid" ? { paymentIntentId: `demo_pi_${String(record["checkoutSessionId"]).slice(8)}` } : {}),
  });
  return { ok: true, data: toPublicBooking(result.booking ?? booking) };
}
