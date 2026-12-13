import type { Payload } from "payload";

import { demoToolsAllowed } from "../core/config";
import { SLUGS } from "../core/types";
import { count, find } from "../db";
import { getRuntimeConfig } from "./runtime";

/** Live numbers for the owner's dashboard. Everything is counted from the database. */
export async function getOverview(payload: Payload) {
  const config = getRuntimeConfig();
  const status = (value: string) => count(payload, SLUGS.bookings, { bookingStatus: { equals: value } });
  const [awaitingReview, contacted, negotiating, rescheduling, confirmed, completed, cancelled] = await Promise.all([
    status("pending_review"),
    status("contacted"),
    status("negotiating"),
    status("reschedule_requested"),
    status("confirmed"),
    status("completed"),
    status("cancelled"),
  ]);
  const refundsOutstanding = await count(payload, SLUGS.bookings, {
    and: [
      { bookingStatus: { equals: "cancelled" } },
      { paymentStatus: { in: ["paid", "partially_refunded"] } },
    ],
  });
  const paidRecords = await find(
    payload,
    SLUGS.payments,
    { status: { in: ["paid", "partially_refunded", "refunded"] } },
    { limit: 5000 },
  );
  const round = (value: number) => Math.round(value * 100) / 100;
  const received = round(paidRecords.reduce((sum, record) => sum + (record["amount"] ?? 0), 0));
  const refunded = round(paidRecords.reduce((sum, record) => sum + (record["refundedAmount"] ?? 0), 0));
  const refundsInProgress = paidRecords.filter(
    (record) =>
      Array.isArray(record["refunds"]) &&
      record["refunds"].some((entry: { status?: string }) => entry.status === "pending"),
  ).length;

  return {
    counts: {
      awaitingReview,
      inNegotiation: contacted + negotiating + rescheduling,
      confirmed,
      completed,
      cancelled,
      refundsOutstanding,
      refundsInProgress,
    },
    payments: { count: paidRecords.length, received, refunded, currency: "EUR" },
    mode: {
      payment: config.paymentMode,
      email: config.emailMode,
      enabled: config.enabled,
      errors: config.errors,
      demoTools: demoToolsAllowed(config),
    },
  };
}
