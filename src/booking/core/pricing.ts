import { toCents } from "./types";

export type TourPricing = {
  adultPrice: number;
  /** When empty, minors are charged the adult price. */
  minorPrice?: number | null;
  /** Added once when the booking is for exactly one participant. */
  soloSupplement?: number | null;
  currency: string;
  minParticipants?: number | null;
  maxParticipants?: number | null;
  bookingEnabled?: boolean | null;
};

export type Quote = {
  adults: number;
  minors: number;
  totalParticipants: number;
  adultUnitCents: number;
  minorUnitCents: number;
  adultSubtotalCents: number;
  minorSubtotalCents: number;
  supplementCents: number;
  totalCents: number;
  currency: string;
};

export type QuoteError =
  | "booking_disabled"
  | "invalid_participants"
  | "adult_required"
  | "below_minimum"
  | "above_maximum"
  | "price_missing";

/** Upper bound used when a tour defines no maximum, so a request can never be absurd. */
export const HARD_PARTICIPANT_CAP = 50;

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

export function participantLimits(pricing: TourPricing): { min: number; max: number } {
  const min = isCount(pricing.minParticipants) && pricing.minParticipants > 0 ? pricing.minParticipants : 1;
  const max =
    isCount(pricing.maxParticipants) && pricing.maxParticipants > 0
      ? Math.min(pricing.maxParticipants, HARD_PARTICIPANT_CAP)
      : HARD_PARTICIPANT_CAP;
  return { min, max };
}

/** The only place a booking total is computed. Callers never accept a total from the browser. */
export function computeQuote(
  pricing: TourPricing,
  adults: unknown,
  minors: unknown,
): { ok: true; quote: Quote } | { ok: false; error: QuoteError } {
  if (pricing.bookingEnabled === false) return { ok: false, error: "booking_disabled" };
  if (!isCount(adults) || !isCount(minors)) return { ok: false, error: "invalid_participants" };
  if (typeof pricing.adultPrice !== "number" || !(pricing.adultPrice > 0)) {
    return { ok: false, error: "price_missing" };
  }
  if (adults < 1) return { ok: false, error: "adult_required" };

  const total = adults + minors;
  const { min, max } = participantLimits(pricing);
  if (total < min) return { ok: false, error: "below_minimum" };
  if (total > max) return { ok: false, error: "above_maximum" };

  const adultUnitCents = toCents(pricing.adultPrice);
  const minorUnitCents =
    typeof pricing.minorPrice === "number" && pricing.minorPrice >= 0
      ? toCents(pricing.minorPrice)
      : adultUnitCents;
  const adultSubtotalCents = adultUnitCents * adults;
  const minorSubtotalCents = minorUnitCents * minors;
  const supplementCents =
    total === 1 && typeof pricing.soloSupplement === "number" && pricing.soloSupplement > 0
      ? toCents(pricing.soloSupplement)
      : 0;

  return {
    ok: true,
    quote: {
      adults,
      minors,
      totalParticipants: total,
      adultUnitCents,
      minorUnitCents,
      adultSubtotalCents,
      minorSubtotalCents,
      supplementCents,
      totalCents: adultSubtotalCents + minorSubtotalCents + supplementCents,
      currency: pricing.currency || "EUR",
    },
  };
}
