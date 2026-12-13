import { isValidDate, isValidTime } from "./schedule";
import { isBookingLocale, type BookingLocale } from "./types";

export type BookingRequestInput = {
  tourId: string;
  adults: number;
  minors: number;
  requestedDate: string;
  requestedTime: string;
  fullName: string;
  email: string;
  phone: string;
  notes: string;
  locale: BookingLocale;
  idempotencyKey: string;
};

export type FieldError = "required" | "invalid" | "too_long" | "past_date" | "must_accept";
export type FieldErrors = Partial<Record<keyof BookingRequestInput | "acknowledged", FieldError>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Validates everything a visitor submits. `today` is the earliest date that can be requested. */
export function parseBookingRequest(
  body: unknown,
  today: string,
): { ok: true; value: BookingRequestInput } | { ok: false; fieldErrors: FieldErrors } {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const errors: FieldErrors = {};

  const tourId = text(raw["tourId"]);
  if (!tourId) errors.tourId = "required";
  else if (!/^[a-z0-9-]{1,80}$/.test(tourId)) errors.tourId = "invalid";

  const adults = raw["adults"];
  const minors = raw["minors"] ?? 0;
  if (typeof adults !== "number" || !Number.isInteger(adults) || adults < 0 || adults > 99) {
    errors.adults = "invalid";
  }
  if (typeof minors !== "number" || !Number.isInteger(minors) || minors < 0 || minors > 99) {
    errors.minors = "invalid";
  }

  const requestedDate = text(raw["requestedDate"]);
  if (!requestedDate) errors.requestedDate = "required";
  else if (!isValidDate(requestedDate)) errors.requestedDate = "invalid";
  else if (requestedDate < today) errors.requestedDate = "past_date";

  const requestedTime = text(raw["requestedTime"]);
  if (!requestedTime) errors.requestedTime = "required";
  else if (!isValidTime(requestedTime)) errors.requestedTime = "invalid";

  const fullName = text(raw["fullName"]);
  if (!fullName) errors.fullName = "required";
  else if (fullName.length < 2) errors.fullName = "invalid";
  else if (fullName.length > 120) errors.fullName = "too_long";

  const email = text(raw["email"]).toLowerCase();
  if (!email) errors.email = "required";
  else if (email.length > 254) errors.email = "too_long";
  else if (!EMAIL.test(email)) errors.email = "invalid";

  const phone = text(raw["phone"]);
  if (!phone) errors.phone = "required";
  else if (!/^[+0-9 ().-]{6,30}$/.test(phone) || phone.replace(/\D/g, "").length < 6) {
    errors.phone = "invalid";
  }

  const notes = text(raw["notes"]);
  if (notes.length > 1000) errors.notes = "too_long";

  const locale = raw["locale"];
  if (!isBookingLocale(locale)) errors.locale = "invalid";

  if (raw["acknowledged"] !== true) errors.acknowledged = "must_accept";

  const idempotencyKey = text(raw["idempotencyKey"]);
  if (!/^[A-Za-z0-9-]{16,64}$/.test(idempotencyKey)) errors.idempotencyKey = "invalid";

  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    value: {
      tourId,
      adults: adults as number,
      minors: minors as number,
      requestedDate,
      requestedTime,
      fullName,
      email,
      phone,
      notes,
      locale: locale as BookingLocale,
      idempotencyKey,
    },
  };
}
