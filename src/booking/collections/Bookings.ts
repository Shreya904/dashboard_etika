import type { CollectionConfig } from "payload";

import { COMPONENTS } from "../admin/paths";
import { BOOKING_STATUSES, PAYMENT_STATUSES, SLUGS } from "../core/types";
import { isAdmin } from "../host";
import { dateText, demoFlag, systemOnly, timeText } from "./shared";

export const BOOKING_STATUS_LABELS: Record<(typeof BOOKING_STATUSES)[number], string> = {
  pending_payment: "Awaiting payment",
  pending_review: "Paid – awaiting review",
  contacted: "Customer contacted",
  negotiating: "Negotiating schedule",
  reschedule_requested: "Alternative proposed",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const PAYMENT_STATUS_LABELS: Record<(typeof PAYMENT_STATUSES)[number], string> = {
  unpaid: "Unpaid",
  paid: "Paid",
  payment_failed: "Payment failed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const locked = { access: systemOnly, admin: { readOnly: true } } as const;

/**
 * One customer booking request. Bookings are created by the website and change through
 * the action buttons or verified payment events, never by typing into status fields:
 * that is why most fields are read-only here.
 */
export const Bookings: CollectionConfig = {
  slug: SLUGS.bookings,
  admin: {
    group: "Bookings",
    useAsTitle: "reference",
    defaultColumns: [
      "reference",
      "customer.fullName",
      "tourTitle",
      "requestedDate",
      "bookingStatus",
      "paymentStatus",
      "createdAt",
    ],
    listSearchableFields: ["reference", "customer.fullName", "customer.email", "customer.phone"],
    description:
      "Paid requests wait under “Paid – awaiting review”. Requested date and time are preferences; confirm the final schedule after agreeing it with the customer.",
  },
  timestamps: true,
  access: {
    read: isAdmin,
    create: () => false, // bookings come from the website
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      type: "row",
      fields: [
        { name: "reference", type: "text", required: true, unique: true, index: true, ...locked },
        {
          name: "bookingStatus",
          type: "select",
          required: true,
          defaultValue: "pending_payment",
          index: true,
          options: BOOKING_STATUSES.map((value) => ({ value, label: BOOKING_STATUS_LABELS[value] })),
          access: systemOnly,
          admin: { readOnly: true, components: { Cell: COMPONENTS.statusCell } },
        },
        {
          name: "paymentStatus",
          type: "select",
          required: true,
          defaultValue: "unpaid",
          index: true,
          options: PAYMENT_STATUSES.map((value) => ({ value, label: PAYMENT_STATUS_LABELS[value] })),
          access: systemOnly,
          admin: { readOnly: true, components: { Cell: COMPONENTS.statusCell } },
        },
      ],
    },
    { name: "actions", type: "ui", admin: { components: { Field: COMPONENTS.actions } } },
    {
      name: "customer",
      type: "group",
      fields: [
        {
          type: "row",
          fields: [
            { name: "fullName", type: "text", required: true },
            { name: "email", type: "email", required: true },
            { name: "phone", type: "text", required: true },
          ],
        },
        { name: "notes", type: "textarea", label: "Customer notes", admin: { readOnly: true } },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "tour", type: "relationship", relationTo: SLUGS.tours as never, index: true, ...locked },
        { name: "tourTitle", type: "text", ...locked },
        { name: "tourId", type: "text", index: true, ...locked },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "adults", type: "number", required: true, ...locked },
        { name: "minors", type: "number", required: true, ...locked },
        { name: "totalParticipants", type: "number", required: true, ...locked },
      ],
    },
    {
      type: "collapsible",
      label: "Requested schedule (customer's preference)",
      fields: [
        {
          type: "row",
          fields: [
            dateText("requestedDate", "Requested date", { required: true, index: true, ...locked } as never),
            timeText("requestedTime", "Requested time", { required: true, ...locked } as never),
          ],
        },
      ],
    },
    {
      type: "collapsible",
      label: "Confirmed schedule (set after agreeing with the customer)",
      fields: [
        {
          type: "row",
          fields: [
            dateText("confirmedDate", "Confirmed date", { index: true, ...locked } as never),
            timeText("confirmedStartTime", "Start", { ...locked } as never),
            timeText("confirmedEndTime", "End", { ...locked } as never),
          ],
        },
      ],
    },
    {
      name: "pricing",
      type: "group",
      label: "Price at the time of booking",
      access: systemOnly,
      admin: { readOnly: true },
      fields: [
        {
          type: "row",
          fields: [
            { name: "adultUnitPrice", type: "number" },
            { name: "minorUnitPrice", type: "number" },
            { name: "adultSubtotal", type: "number" },
            { name: "minorSubtotal", type: "number" },
          ],
        },
        {
          type: "row",
          fields: [
            { name: "supplement", type: "number" },
            { name: "total", type: "number" },
            { name: "currency", type: "text" },
          ],
        },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "payment", type: "relationship", relationTo: SLUGS.payments as never, ...locked },
        { name: "refundedAmount", type: "number", defaultValue: 0, ...locked },
        {
          name: "paymentMode",
          type: "select",
          options: [
            { label: "Demo (no real payment)", value: "demo" },
            { label: "Stripe test", value: "stripe_test" },
            { label: "Stripe live", value: "stripe_live" },
          ],
          ...locked,
        },
      ],
    },
    {
      name: "internalNotes",
      type: "textarea",
      admin: { description: "Private. Never shown to the customer or sent by email." },
    },
    { name: "cancellationReason", type: "textarea", ...locked },
    {
      name: "activity",
      type: "array",
      label: "Booking history",
      access: systemOnly,
      admin: { readOnly: true, initCollapsed: true },
      fields: [
        {
          type: "row",
          fields: [
            { name: "at", type: "date", admin: { date: { pickerAppearance: "dayAndTime" } } },
            { name: "type", type: "text" },
            { name: "actor", type: "text" },
          ],
        },
        { name: "message", type: "textarea" },
      ],
    },
    {
      name: "locale",
      type: "select",
      options: [
        { label: "Spanish", value: "es" },
        { label: "English", value: "en" },
        { label: "Catalan", value: "ca" },
      ],
      access: systemOnly,
      admin: { position: "sidebar", readOnly: true, description: "Language used for customer emails." },
    },
    { name: "acknowledgedNotice", type: "checkbox", access: systemOnly, admin: { position: "sidebar", readOnly: true } },
    { name: "idempotencyKey", type: "text", unique: true, index: true, access: systemOnly, admin: { hidden: true } },
    demoFlag,
  ],
};
