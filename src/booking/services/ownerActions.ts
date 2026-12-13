import type { Payload } from "payload";

import { addMinutes, isValidDate, isValidTime, toMinutes } from "../core/schedule";
import { checkOwnerAction, type ActionError } from "../core/status";
import { SLUGS } from "../core/types";
import { findById, relId, update, type Doc } from "../db";
import { notify } from "./notifications";
import { requestRefund } from "./refunds";
import { activityEntry, fail, withActivity, type Actor, type Result } from "./runtime";

const ACTION_MESSAGES: Record<ActionError, string> = {
  unknown_action: "Unknown action.",
  not_allowed_from_status: "This action is not available for the booking's current status.",
  payment_required: "This booking has no payment on record, so it cannot move forward.",
  nothing_to_refund: "This booking has no payment that can be refunded.",
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Confirms a schedule agreed with the customer; requested times are not reservations. */
async function confirm(payload: Payload, booking: Doc, input: Record<string, unknown>, actor: Actor): Promise<Result<Doc>> {
  const date = text(input["confirmedDate"]);
  const start = text(input["confirmedStartTime"]);
  let end = text(input["confirmedEndTime"]);
  if (!isValidDate(date) || !isValidTime(start)) {
    return fail(400, "schedule_required", "A confirmed date and start time are required to confirm the booking.");
  }

  const tourDocId = relId(booking["tour"]);
  const tour = tourDocId ? await findById(payload, SLUGS.tours, tourDocId) : null;
  if (!end) {
    const duration = typeof tour?.["durationMinutes"] === "number" ? tour["durationMinutes"] : 0;
    if (duration <= 0) return fail(400, "end_time_required", "Enter an end time: this tour has no duration set.");
    if (toMinutes(start) + duration > 23 * 60 + 59) {
      return fail(400, "end_time_required", "Enter an end time before midnight.");
    }
    end = addMinutes(start, duration);
  }
  if (!isValidTime(end) || toMinutes(end) <= toMinutes(start)) {
    return fail(400, "schedule_required", "Enter a valid end time after the start time.");
  }

  const wasConfirmed = booking["bookingStatus"] === "confirmed";
  const updated = await update(payload, SLUGS.bookings, booking.id, {
    bookingStatus: "confirmed",
    confirmedDate: date,
    confirmedStartTime: start,
    confirmedEndTime: end,
    activity: withActivity(
      booking,
      activityEntry(
        wasConfirmed ? "schedule_modified" : "booking_confirmed",
        `${wasConfirmed ? "Confirmed schedule changed to" : "Booking confirmed for"} ${date}, ${start}–${end}.`,
        actor,
      ),
    ),
  });
  await notify(payload, {
    template: "customer_schedule_confirmed",
    booking: updated,
    dedupe: `${date}_${start}_${end}`,
  });
  return { ok: true, data: updated };
}

/** Every owner action is checked here after the caller verifies the admin session. */
export async function performOwnerAction(
  payload: Payload,
  bookingId: string,
  action: unknown,
  rawInput: unknown,
  actor: Actor,
): Promise<Result<Doc>> {
  const booking = await findById(payload, SLUGS.bookings, bookingId);
  if (!booking) return fail(404, "not_found", "Booking not found.");
  const input = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const name = text(action);
  if (name === "refund") {
    const result = await requestRefund(
      payload,
      booking,
      { amount: input["amount"], reason: input["reason"], idempotencyKey: input["idempotencyKey"] },
      actor,
    );
    if (!result.ok) return result;
    return { ok: true, data: (await findById(payload, SLUGS.bookings, booking.id)) ?? booking };
  }
  const allowed = checkOwnerAction(name, {
    bookingStatus: booking["bookingStatus"],
    paymentStatus: booking["paymentStatus"],
  });
  if (!allowed.ok) return fail(409, allowed.error, ACTION_MESSAGES[allowed.error]);

  const note = text(input["note"]).slice(0, 2000);
  const noteSuffix = note ? ` Note: ${note}` : "";

  switch (name) {
    case "add_note": {
      if (!note) return fail(400, "note_required", "Write a note first.");
      const updated = await update(payload, SLUGS.bookings, booking.id, {
        activity: withActivity(booking, activityEntry("note", note, actor)),
      });
      return { ok: true, data: updated };
    }
    case "mark_contacted":
    case "mark_negotiating": {
      const contacted = name === "mark_contacted";
      const updated = await update(payload, SLUGS.bookings, booking.id, {
        bookingStatus: allowed.to,
        activity: withActivity(
          booking,
          activityEntry(
            contacted ? "customer_contacted" : "status_changed",
            (contacted ? "Owner contacted the customer." : "Schedule is being negotiated with the customer.") + noteSuffix,
            actor,
          ),
        ),
      });
      return { ok: true, data: updated };
    }
    case "request_reschedule": {
      const proposedDate = text(input["proposedDate"]);
      const proposedTime = text(input["proposedTime"]);
      if (proposedDate && !isValidDate(proposedDate)) return fail(400, "invalid_date", "Use the format YYYY-MM-DD.");
      if (proposedTime && !isValidTime(proposedTime)) return fail(400, "invalid_time", "Use the 24-hour format HH:mm.");
      const message = text(input["message"]).slice(0, 1000);
      if (!proposedDate && !message) {
        return fail(400, "proposal_required", "Propose a date or write a message for the customer.");
      }
      const proposal = [proposedDate && `${proposedDate}${proposedTime ? ` · ${proposedTime}` : ""}`, message]
        .filter(Boolean)
        .join(" — ");
      const updated = await update(payload, SLUGS.bookings, booking.id, {
        bookingStatus: allowed.to,
        activity: withActivity(
          booking,
          activityEntry("reschedule_requested", `Alternative proposed to the customer: ${proposal}`, actor),
        ),
      });
      await notify(payload, {
        template: "customer_reschedule_proposed",
        booking: updated,
        dedupe: String(Date.now()),
        extra: { message: proposal },
      });
      return { ok: true, data: updated };
    }
    case "confirm":
      return confirm(payload, booking, input, actor);
    case "complete": {
      const updated = await update(payload, SLUGS.bookings, booking.id, {
        bookingStatus: allowed.to,
        activity: withActivity(booking, activityEntry("booking_completed", "Tour completed." + noteSuffix, actor)),
      });
      return { ok: true, data: updated };
    }
    case "cancel": {
      const reason = text(input["reason"]).slice(0, 1000);
      if (reason.length < 3) return fail(400, "reason_required", "Give a reason for the cancellation.");
      const wasPaid = ["paid", "partially_refunded"].includes(booking["paymentStatus"]);
      const updated = await update(payload, SLUGS.bookings, booking.id, {
        bookingStatus: allowed.to,
        cancellationReason: reason,
        activity: withActivity(
          booking,
          activityEntry(
            "booking_cancelled",
            `Booking cancelled. Reason: ${reason}` +
              (wasPaid ? " The payment has NOT been refunded yet: use “Refund” to return it." : ""),
            actor,
          ),
        ),
      });
      if (booking["paymentStatus"] !== "unpaid" && booking["paymentStatus"] !== "payment_failed") {
        await notify(payload, { template: "customer_cancelled", booking: updated, dedupe: "once", extra: { message: reason } });
        await notify(payload, { template: "owner_booking_cancelled", booking: updated, dedupe: "once", extra: { message: reason } });
      }
      return { ok: true, data: updated };
    }
    default:
      return fail(400, "unknown_action", ACTION_MESSAGES.unknown_action);
  }
}
