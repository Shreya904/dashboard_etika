import type { CollectionConfig } from "payload";

import { isAdmin } from "../access/roles";
import { tourContentFields } from "./tourContentFields";

export const Tours: CollectionConfig = {
  // Keep the existing slug so Payload continues using the collection that
  // already contains tour records.
  slug: "bookableTours",
  labels: { singular: "Tour", plural: "Tours" },
  admin: {
    useAsTitle: "title",
    defaultColumns: [
      "title",
      "tourId",
      "adultPrice",
      "minorPrice",
      "bookingEnabled",
    ],
    description:
      "Tour catalogue and detail content in English, Spanish and Catalan.",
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
      admin: {
        description:
          "The existing website identifier for this tour. Preserve it to avoid breaking links.",
      },
    },
    { name: "title", type: "text", required: true },
    ...tourContentFields,
    {
      type: "row",
      fields: [
        { name: "adultPrice", type: "number", required: true, min: 0 },
        {
          name: "minorPrice",
          type: "number",
          min: 0,
          admin: {
            description:
              "Per minor. Leave empty to use the adult price when displaying tour data.",
          },
        },
        {
          name: "soloSupplement",
          type: "number",
          min: 0,
          defaultValue: 0,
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
        { name: "durationMinutes", type: "number", min: 0 },
        { name: "minParticipants", type: "number", min: 1, defaultValue: 1 },
        {
          name: "maxParticipants",
          type: "number",
          min: 1,
          admin: { description: "Leave empty for no set limit." },
        },
      ],
    },
    {
      name: "bookingEnabled",
      type: "checkbox",
      defaultValue: true,
      label: "Can be booked online",
    },
  ],
};
