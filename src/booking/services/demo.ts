import type { Payload } from "payload";

import { SLUGS } from "../core/types";
import { create, find, remove } from "../db";
import { createBookingRequest, demoCheckout, findBookingForCustomer } from "./bookings";
import { performOwnerAction } from "./ownerActions";
import { type Actor } from "./runtime";

const isoDate = (daysAhead: number): string => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
};

const key = (label: string) => `demoseed-${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Creates clearly marked sample bookings through the normal workflow. Demo mode only. */
export async function seedDemoData(payload: Payload, actor: Actor) {
  const tours = await find(payload, SLUGS.tours, { bookingEnabled: { not_equals: false } });
  if (tours.length === 0) return { bookings: [], reason: "no_bookable_tours" };
  const demoTourId = String(tours[0]["tourId"]);

  const samples = [
    { adults: 2, minors: 1, day: 7, time: "10:00", stage: "paid" },
    { adults: 1, minors: 0, day: 8, time: "09:30", stage: "negotiating" },
    { adults: 4, minors: 0, day: 7, time: "10:00", stage: "confirmed" },
    { adults: 2, minors: 2, day: 9, time: "09:00", stage: "cancelled_refunded" },
    { adults: 3, minors: 0, day: 10, time: "11:00", stage: "payment_failed" },
  ] as const;

  const references: string[] = [];
  for (const [index, sample] of samples.entries()) {
    const started = await createBookingRequest(payload, {
      tourId: demoTourId,
      adults: sample.adults,
      minors: sample.minors,
      requestedDate: isoDate(sample.day),
      requestedTime: sample.time,
      fullName: `DEMO Customer ${index + 1} (sample)`,
      email: `demo.customer.${index + 1}@example.com`,
      phone: `+34 600 000 10${index}`,
      notes: "Sample booking created by the demo seed.",
      locale: (["en", "es", "ca"] as const)[index % 3],
      acknowledged: true,
      idempotencyKey: key(String(index)),
    });
    if (!started.ok) continue;
    const { reference, token } = started.data;
    references.push(reference);
    await demoCheckout(payload, { reference, token, outcome: sample.stage === "payment_failed" ? "failed" : "paid" });
    const booking = await findBookingForCustomer(payload, reference, token);
    if (!booking || sample.stage === "paid" || sample.stage === "payment_failed") continue;

    await performOwnerAction(payload, booking.id, "mark_contacted", { note: "Sample step." }, actor);
    if (sample.stage === "negotiating") {
      await performOwnerAction(payload, booking.id, "mark_negotiating", {}, actor);
    }
    if (sample.stage === "confirmed") {
      await performOwnerAction(
        payload,
        booking.id,
        "confirm",
        { confirmedDate: isoDate(sample.day), confirmedStartTime: sample.time },
        actor,
      );
    }
    if (sample.stage === "cancelled_refunded") {
      await performOwnerAction(payload, booking.id, "cancel", { reason: "Sample cancellation." }, actor);
      await performOwnerAction(
        payload,
        booking.id,
        "refund",
        { amount: "full", reason: "Sample full refund.", idempotencyKey: key("refund") },
        actor,
      );
    }
  }
  return { bookings: references };
}

/** Removes only demo bookings, payments, processed events, and notification records. */
export async function resetDemoData(payload: Payload) {
  const removed: Record<string, number> = {};
  for (const slug of [SLUGS.notifications, SLUGS.paymentEvents, SLUGS.payments, SLUGS.bookings]) {
    const docs = await find(payload, slug, { isDemo: { equals: true } }, { limit: 5000 });
    for (const doc of docs) await remove(payload, slug, doc.id);
    removed[slug] = docs.length;
  }
  return removed;
}
