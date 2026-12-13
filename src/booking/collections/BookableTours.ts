import type { CollectionConfig } from "payload";

import { SLUGS } from "../core/types";
import { isAdmin } from "../host";
import { tourContentFields } from "./tourContentFields";

/**
 * Tour catalogue content and booking facts. Keep tourId stable because bookings
 * and existing website addresses depend on it.
 */
export const BookableTours: CollectionConfig = {
  slug: SLUGS.tours,
  labels: { singular: "Tour (booking)", plural: "Tours (booking)" },
  admin: {
    group: "Bookings",
    useAsTitle: "title",
    defaultColumns: ["title", "tourId", "adultPrice", "minorPrice", "bookingEnabled"],
    description:
      "Tour catalogue and detail content in English, Spanish and Catalan, plus booking prices and limits.",
  },
  access: {
    read: () => true,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      name: "tourId",
      type: "text",
      required: true,
      unique: true,
      index: true,
      admin: { description: "The website's identifier for this tour, e.g. red-tour-2h. Do not change." },
    },
    { name: "title", type: "text", required: true, admin: { description: "Shown in the catalogue and admin." } },
    ...tourContentFields,
    {
      type: "row",
      fields: [
        { name: "adultPrice", type: "number", required: true, min: 0, admin: { description: "Per adult." } },
        {
          name: "minorPrice",
          type: "number",
          min: 0,
          admin: { description: "Per minor. Leave empty to charge minors the adult price." },
        },
        {
          name: "soloSupplement",
          type: "number",
          min: 0,
          defaultValue: 0,
          admin: { description: "Added once when the booking is for a single participant." },
        },
      ],
    },
    {
      name: "currency",
      type: "select",
      required: true,
      defaultValue: "EUR",
      options: [{ label: "Euro (EUR)", value: "EUR" }],
    },
    {
      type: "row",
      fields: [
        {
          name: "durationMinutes",
          type: "number",
          min: 0,
          admin: { description: "Used to fill in the end time when a booking is confirmed." },
        },
        { name: "minParticipants", type: "number", min: 1, defaultValue: 1 },
        { name: "maxParticipants", type: "number", min: 1, admin: { description: "Leave empty for no set limit." } },
      ],
    },
    { name: "bookingEnabled", type: "checkbox", defaultValue: true, label: "Can be booked online" },
  ],
};
