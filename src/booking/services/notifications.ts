import type { Payload } from "payload";

import { buildEmail, OWNER_TEMPLATES, type EmailData, type EmailTemplate } from "../core/emails";
import { isBookingLocale, SLUGS, toCents } from "../core/types";
import { create, findOne, update, type Doc } from "../db";
import { getNotificationProvider } from "../providers/notification";
import { getRuntimeConfig, getSettings } from "./runtime";

function emailDataFor(booking: Doc, extra: Partial<EmailData>): EmailData {
  return {
    reference: booking["reference"],
    customerName: booking["customer"]?.fullName ?? "",
    customerEmail: booking["customer"]?.email ?? "",
    customerPhone: booking["customer"]?.phone ?? "",
    tourTitle: booking["tourTitle"] ?? "",
    adults: booking["adults"] ?? 0,
    minors: booking["minors"] ?? 0,
    requestedDate: booking["requestedDate"] ?? "",
    requestedTime: booking["requestedTime"] ?? "",
    totalCents: toCents(booking["pricing"]?.total ?? 0),
    currency: booking["pricing"]?.currency ?? "EUR",
    ...(booking["confirmedDate"] ? { confirmedDate: booking["confirmedDate"] } : {}),
    ...(booking["confirmedStartTime"] ? { confirmedStartTime: booking["confirmedStartTime"] } : {}),
    ...(booking["confirmedEndTime"] ? { confirmedEndTime: booking["confirmedEndTime"] } : {}),
    isDemo: booking["isDemo"] === true,
    ...extra,
  };
}

/**
 * Generates one booking email and hands it to the configured provider.
 * - The same content is produced in demo and real mode.
 * - `dedupe` makes a repeated event (a webhook delivered twice, a double click) produce one email.
 * - Never throws: a delivery problem is recorded on the message, it does not undo the booking change.
 */
export async function notify(
  payload: Payload,
  input: { template: EmailTemplate; booking: Doc; dedupe: string; extra?: Partial<EmailData> },
): Promise<void> {
  try {
    const config = getRuntimeConfig();
    const settings = await getSettings(payload, config);
    const isOwner = (OWNER_TEMPLATES as readonly string[]).includes(input.template);
    if (isOwner ? !settings.notifyOwner : !settings.notifyCustomer) return;

    const dedupeKey = `${input.booking["reference"]}:${input.template}:${input.dedupe}`;
    if (await findOne(payload, SLUGS.notifications, { dedupeKey: { equals: dedupeKey } })) return;

    const locale = isBookingLocale(input.booking["locale"]) ? input.booking["locale"] : "en";
    const data = emailDataFor(input.booking, {
      ...(settings.policyText[locale] ? { policyText: settings.policyText[locale] } : {}),
      ...input.extra,
    });
    const email = buildEmail(input.template, locale, data);
    const to = isOwner ? settings.ownerEmail : data.customerEmail;
    const provider = getNotificationProvider(config);

    const record = await create(payload, SLUGS.notifications, {
      to: to || "(no owner address set)",
      audience: isOwner ? "owner" : "customer",
      status: !to ? "skipped" : provider.mode === "demo" ? "preview" : "queued",
      subject: email.subject,
      text: email.text,
      html: email.html,
      template: input.template,
      locale: isOwner ? "en" : locale,
      mode: provider.mode,
      booking: input.booking.id,
      dedupeKey,
      isDemo: input.booking["isDemo"] === true,
      ...(!to ? { error: "Set the owner notification address in Booking settings." } : {}),
    });
    if (!to || provider.mode === "demo") return;

    const result = await provider.deliver({ to, email });
    await update(payload, SLUGS.notifications, record.id, {
      status: result.status,
      ...(result.status === "sent" ? { providerMessageId: result.providerMessageId } : {}),
      ...(result.status === "failed" ? { error: result.error } : {}),
    });
  } catch (error) {
    // Deliberately no customer data in the log line.
    payload.logger?.error?.(
      `Booking email "${input.template}" could not be generated: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}
