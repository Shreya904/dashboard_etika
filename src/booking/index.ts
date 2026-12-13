// Etika Bikes tour booking for Payload CMS.
// Add these three exports to payload.config.ts (see README.md).

import { BookableTours } from "./collections/BookableTours";
import { BookingNotifications } from "./collections/BookingNotifications";
import { Bookings } from "./collections/Bookings";
import { BookingPaymentEvents, PaymentRecords } from "./collections/PaymentRecords";

export { COMPONENTS as bookingAdminComponents } from "./admin/paths";
export { BookingSettings } from "./collections/BookingSettings";
export { bookingEndpoints } from "./endpoints";

export const bookingCollections = [
  Bookings,
  BookableTours,
  PaymentRecords,
  BookingNotifications,
  BookingPaymentEvents,
];
