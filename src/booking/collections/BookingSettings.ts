import type { GlobalConfig } from "payload";

import { SLUGS } from "../core/types";
import { isAdmin } from "../host";

/**
 * Owner-editable booking settings. Payment and email modes, Stripe keys and the Resend key
 * are NOT here: they are server environment variables, so a secret can never be read from the CMS.
 */
export const BookingSettings: GlobalConfig = {
  slug: SLUGS.settings,
  label: "Booking settings",
  admin: { group: "Bookings" },
  access: { read: isAdmin, update: isAdmin },
  fields: [
    {
      name: "bookingEnabled",
      type: "checkbox",
      defaultValue: true,
      label: "Accept online booking requests",
      admin: { description: "Turn off to pause online booking on every tour." },
    },
    {
      name: "ownerNotificationEmail",
      type: "email",
      admin: { description: "Where new paid requests are announced. Falls back to BOOKING_NOTIFICATION_EMAIL." },
    },
    {
      type: "row",
      fields: [
        { name: "notifyCustomer", type: "checkbox", defaultValue: true, label: "Email customers" },
        { name: "notifyOwner", type: "checkbox", defaultValue: true, label: "Email the owner" },
      ],
    },
    {
      name: "policyText",
      type: "group",
      label: "Booking policy (optional)",
      admin: {
        description:
          "Shown before payment and in the request confirmation email. Leave empty until you have decided your cancellation and refund terms.",
      },
      fields: [
        { name: "en", type: "textarea", label: "English" },
        { name: "es", type: "textarea", label: "Spanish" },
        { name: "ca", type: "textarea", label: "Catalan" },
      ],
    },
  ],
};
