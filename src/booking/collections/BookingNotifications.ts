import type { CollectionConfig } from "payload";

import { COMPONENTS } from "../admin/paths";
import { SLUGS } from "../core/types";
import { isAdmin } from "../host";
import { demoFlag } from "./shared";

/**
 * Every booking email: the demo outbox (status "Preview – not sent") and, once real
 * delivery is on, the log of what was sent or failed. Same content either way.
 */
export const BookingNotifications: CollectionConfig = {
  slug: SLUGS.notifications,
  labels: { singular: "Booking email", plural: "Booking emails (outbox)" },
  admin: {
    group: "Bookings",
    useAsTitle: "subject",
    defaultColumns: ["subject", "to", "audience", "status", "createdAt"],
    description:
      "In demo mode nothing is sent: each message is stored here so you can read exactly what the customer and you would receive.",
  },
  timestamps: true,
  access: { read: isAdmin, create: () => false, update: () => false, delete: isAdmin },
  fields: [
    {
      type: "row",
      fields: [
        { name: "to", type: "text", required: true },
        {
          name: "audience",
          type: "select",
          required: true,
          options: [
            { label: "Customer", value: "customer" },
            { label: "Owner", value: "owner" },
          ],
        },
        {
          name: "status",
          type: "select",
          required: true,
          index: true,
          options: [
            { label: "Preview – not sent (demo)", value: "preview" },
            { label: "Sending", value: "queued" },
            { label: "Sent", value: "sent" },
            { label: "Failed", value: "failed" },
            { label: "Skipped – no recipient", value: "skipped" },
          ],
        },
      ],
    },
    { name: "subject", type: "text", required: true },
    { name: "preview", type: "ui", admin: { components: { Field: COMPONENTS.emailPreview } } },
    { name: "text", type: "textarea", label: "Plain text version" },
    { name: "html", type: "textarea", admin: { hidden: true } },
    {
      type: "row",
      fields: [
        { name: "template", type: "text" },
        { name: "locale", type: "text" },
        { name: "mode", type: "text" },
      ],
    },
    { name: "booking", type: "relationship", relationTo: SLUGS.bookings as never, index: true },
    { name: "providerMessageId", type: "text" },
    { name: "error", type: "text" },
    { name: "dedupeKey", type: "text", required: true, unique: true, index: true, admin: { hidden: true } },
    demoFlag,
  ],
};
