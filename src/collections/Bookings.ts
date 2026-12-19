import type { CollectionConfig } from "payload";

import { isAdmin } from "../access/roles";

export const Bookings: CollectionConfig = {
  slug: "bookings",
  admin: {
    defaultColumns: ["createdAt"],
    description:
      "Booking records submitted by the website after a successful booking.",
  },
  timestamps: true,
  access: {
    read: isAdmin,
    create: () => false,
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      name: "bookingData",
      type: "json",
      required: true,
      admin: {
        description: "Booking details provided by the website.",
      },
    },
  ],
};
