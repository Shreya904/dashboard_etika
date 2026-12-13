import type { Payload } from "payload";

import { resolveBookingConfig, type BookingRuntimeConfig } from "../core/config";
import { SLUGS, type BookingLocale } from "../core/types";
import { readGlobal, type Doc } from "../db";

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; message?: string; fieldErrors?: Record<string, string> };

export const fail = (status: number, error: string, message?: string): Result<never> => ({
  ok: false,
  status,
  error,
  ...(message ? { message } : {}),
});

export function getRuntimeConfig(): BookingRuntimeConfig {
  return resolveBookingConfig(process.env);
}

export type BookingSettingsValues = {
  bookingEnabled: boolean;
  ownerEmail: string;
  notifyCustomer: boolean;
  notifyOwner: boolean;
  policyText: Record<BookingLocale, string>;
};

export async function getSettings(payload: Payload, config: BookingRuntimeConfig): Promise<BookingSettingsValues> {
  const doc = await readGlobal(payload, SLUGS.settings);
  const policy = (doc["policyText"] ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    bookingEnabled: doc["bookingEnabled"] !== false,
    ownerEmail: text(doc["ownerNotificationEmail"]) || config.ownerEmailFallback,
    notifyCustomer: doc["notifyCustomer"] !== false,
    notifyOwner: doc["notifyOwner"] !== false,
    policyText: { en: text(policy["en"]), es: text(policy["es"]), ca: text(policy["ca"]) },
  };
}

/**
 * The private token in a customer's booking link. It is an HMAC of the reference, so it
 * can be re-derived (for a repeated submission) and checked without storing it anywhere.
 */
export async function signReference(reference: string): Promise<string> {
  const secret = (process.env["BOOKING_TOKEN_SECRET"] || process.env["PAYLOAD_SECRET"] || "").trim();
  if (!secret) throw new Error("BOOKING_TOKEN_SECRET or PAYLOAD_SECRET must be set.");
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await globalThis.crypto.subtle.sign("HMAC", key, new TextEncoder().encode(reference));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

export type Actor = { label: string };
export const SYSTEM: Actor = { label: "system" };

export function activityEntry(type: string, message: string, actor: Actor = SYSTEM) {
  return { at: new Date().toISOString(), type, message, actor: actor.label };
}

/** The booking's history with one more entry appended. History is never rewritten. */
export function withActivity(booking: Doc, ...entries: ReturnType<typeof activityEntry>[]) {
  const existing = Array.isArray(booking["activity"]) ? booking["activity"] : [];
  return [...existing, ...entries];
}
