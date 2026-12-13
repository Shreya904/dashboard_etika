import type { CollectionConfig } from "payload";

import { SLUGS } from "../core/types";
import { isAdmin } from "../host";
import { demoFlag } from "./shared";

/**
 * One record per checkout attempt, plus its refunds. Written only by the booking system.
 * No card numbers or other card details are ever stored here.
 */
export const PaymentRecords: CollectionConfig = {
  slug: SLUGS.payments,
  admin: {
    group: "Bookings",
    useAsTitle: "checkoutSessionId",
    defaultColumns: ["booking", "status", "amount", "refundedAmount", "mode", "createdAt"],
    description: "Read-only audit trail of payments and refunds.",
  },
  timestamps: true,
  access: { read: isAdmin, create: () => false, update: () => false, delete: () => false },
  fields: [
    { name: "booking", type: "relationship", relationTo: SLUGS.bookings as never, required: true, index: true },
    {
      type: "row",
      fields: [
        {
          name: "provider",
          type: "select",
          required: true,
          options: [
            { label: "Demo", value: "demo" },
            { label: "Stripe", value: "stripe" },
          ],
        },
        {
          name: "mode",
          type: "select",
          required: true,
          options: [
            { label: "Demo (no real payment)", value: "demo" },
            { label: "Stripe test", value: "stripe_test" },
            { label: "Stripe live", value: "stripe_live" },
          ],
        },
        {
          name: "status",
          type: "select",
          required: true,
          defaultValue: "pending",
          index: true,
          options: [
            { label: "Pending", value: "pending" },
            { label: "Paid", value: "paid" },
            { label: "Failed", value: "failed" },
            { label: "Cancelled", value: "cancelled" },
            { label: "Expired", value: "expired" },
            { label: "Partially refunded", value: "partially_refunded" },
            { label: "Refunded", value: "refunded" },
          ],
        },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "checkoutSessionId", type: "text", index: true },
        { name: "paymentIntentId", type: "text", index: true },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "amount", type: "number", required: true },
        { name: "currency", type: "text", required: true },
        { name: "refundedAmount", type: "number", defaultValue: 0 },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "paidAt", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
        { name: "failedAt", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
      ],
    },
    {
      name: "refunds",
      type: "array",
      fields: [
        {
          type: "row",
          fields: [
            { name: "amount", type: "number", required: true },
            {
              name: "status",
              type: "select",
              required: true,
              options: [
                { label: "In progress", value: "pending" },
                { label: "Completed", value: "succeeded" },
                { label: "Failed", value: "failed" },
              ],
            },
            { name: "reference", type: "text" },
          ],
        },
        { name: "reason", type: "text" },
        {
          type: "row",
          fields: [
            { name: "requestedAt", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
            { name: "completedAt", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
            { name: "requestedBy", type: "text" },
          ],
        },
        { name: "failureReason", type: "text" },
        { name: "idempotencyKey", type: "text", admin: { hidden: true } },
      ],
    },
    {
      name: "events",
      type: "array",
      label: "Payment events",
      admin: { initCollapsed: true },
      fields: [
        {
          type: "row",
          fields: [
            { name: "eventId", type: "text" },
            { name: "type", type: "text" },
            { name: "at", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
          ],
        },
      ],
    },
    demoFlag,
  ],
};

/** Every processed payment event, by its unique id, so a repeated delivery is ignored. */
export const BookingPaymentEvents: CollectionConfig = {
  slug: SLUGS.paymentEvents,
  admin: { group: "Bookings", useAsTitle: "eventId", hidden: true },
  timestamps: true,
  access: { read: isAdmin, create: () => false, update: () => false, delete: () => false },
  fields: [
    { name: "eventId", type: "text", required: true, unique: true, index: true },
    { name: "type", type: "text" },
    { name: "provider", type: "text" },
    { name: "booking", type: "relationship", relationTo: SLUGS.bookings as never },
    demoFlag,
  ],
};
