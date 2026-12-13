"use client";

import { useConfig, useDocumentInfo, useFormFields } from "@payloadcms/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { LABELS, pill, ui } from "./styles";

const AVAILABLE: Record<string, string[]> = {
  mark_contacted: ["pending_review", "negotiating", "reschedule_requested"],
  mark_negotiating: ["pending_review", "contacted", "reschedule_requested"],
  request_reschedule: ["pending_review", "contacted", "negotiating", "confirmed"],
  confirm: ["pending_review", "contacted", "negotiating", "reschedule_requested", "confirmed"],
  complete: ["confirmed"],
  cancel: ["pending_payment", "pending_review", "contacted", "negotiating", "reschedule_requested", "confirmed"],
};
const PAID = ["paid", "partially_refunded"];
const newKey = () => `adm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={ui.field}>
      <span>{label}</span>
      {children}
    </label>
  );
}

/** Owner actions are enforced again by the server, including payment and refund rules. */
export function BookingActions() {
  const { id } = useDocumentInfo();
  const { config } = useConfig();
  const api = `${config.serverURL ?? ""}${config.routes.api}`;
  const fields = useFormFields(([all]) => ({
    bookingStatus: String(all["bookingStatus"]?.value ?? ""),
    paymentStatus: String(all["paymentStatus"]?.value ?? ""),
    requestedDate: String(all["requestedDate"]?.value ?? ""),
    requestedTime: String(all["requestedTime"]?.value ?? ""),
    confirmedDate: String(all["confirmedDate"]?.value ?? ""),
    confirmedStartTime: String(all["confirmedStartTime"]?.value ?? ""),
    confirmedEndTime: String(all["confirmedEndTime"]?.value ?? ""),
    total: Number(all["pricing.total"]?.value ?? 0),
    refunded: Number(all["refundedAmount"]?.value ?? 0),
    currency: String(all["pricing.currency"]?.value ?? "EUR"),
  }));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [form, setForm] = useState({
    date: "",
    start: "",
    end: "",
    note: "",
    proposedDate: "",
    proposedTime: "",
    proposal: "",
    cancelReason: "",
    refundAmount: "",
    refundReason: "",
  });
  const [refundKey, setRefundKey] = useState(newKey);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  useEffect(() => {
    setForm((current) => ({
      ...current,
      date: fields.confirmedDate || fields.requestedDate,
      start: fields.confirmedStartTime || fields.requestedTime,
      end: fields.confirmedEndTime,
    }));
  }, [fields.confirmedDate, fields.confirmedStartTime, fields.confirmedEndTime, fields.requestedDate, fields.requestedTime]);

  const can = useMemo(
    () => (action: string) => {
      if (action === "refund") return PAID.includes(fields.paymentStatus);
      if (!AVAILABLE[action]?.includes(fields.bookingStatus)) return false;
      return action === "cancel" || PAID.includes(fields.paymentStatus);
    },
    [fields.bookingStatus, fields.paymentStatus],
  );
  if (!id) return null;

  const run = async (action: string, input: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`${api}/booking/admin/bookings/${id}/actions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, input }),
      });
      const body = (await response.json().catch(() => ({}))) as { success?: boolean; message?: string };
      if (!response.ok || !body.success) {
        setMessage({ kind: "error", text: body.message ?? "That action could not be completed." });
        return;
      }
      if (action === "refund") setRefundKey(newKey());
      setMessage({ kind: "ok", text: "Saved. Reloading…" });
      window.location.reload();
    } catch {
      setMessage({ kind: "error", text: "The CMS could not be reached. Nothing was changed." });
    } finally {
      setBusy(false);
    }
  };

  const remaining = Math.round((fields.total - fields.refunded) * 100) / 100;
  const money = (value: number) => `${value.toFixed(2)} ${fields.currency}`;
  const anyStep = can("mark_contacted") || can("mark_negotiating") || can("complete");

  return (
    <section style={ui.panel} aria-label="Booking actions">
      <div style={{ ...ui.row, alignItems: "center", marginBottom: 6 }}>
        <h3 style={{ ...ui.heading, margin: 0 }}>Actions</h3>
        {fields.bookingStatus && <span style={pill(fields.bookingStatus)}>{LABELS[fields.bookingStatus]}</span>}
        {fields.paymentStatus && <span style={pill(fields.paymentStatus)}>{LABELS[fields.paymentStatus]}</span>}
      </div>
      <p style={ui.muted}>
        Requested by the customer: {fields.requestedDate} at {fields.requestedTime}. This is a preference until you
        confirm a schedule agreed with the customer.
      </p>
      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          style={{ color: message.kind === "error" ? "var(--theme-error-500)" : "var(--theme-success-500)", margin: "10px 0 0" }}
        >
          {message.text}
        </p>
      )}
      {fields.bookingStatus === "pending_payment" && (
        <p style={{ ...ui.muted, marginTop: 10 }}>
          This request has not been paid. It can only move forward once payment is confirmed by the payment service.
        </p>
      )}
      {anyStep && (
        <div style={ui.section}>
          <div style={ui.row}>
            <Field label="Note for the history (optional, private)">
              <input style={ui.input} value={form.note} onChange={set("note")} maxLength={2000} />
            </Field>
            {can("mark_contacted") && <button type="button" style={ui.button} disabled={busy} onClick={() => run("mark_contacted", { note: form.note })}>Mark as contacted</button>}
            {can("mark_negotiating") && <button type="button" style={ui.button} disabled={busy} onClick={() => run("mark_negotiating", { note: form.note })}>Mark as negotiating</button>}
            {can("complete") && <button type="button" style={ui.button} disabled={busy} onClick={() => run("complete", { note: form.note })}>Mark as completed</button>}
          </div>
        </div>
      )}
      {can("confirm") && (
        <div style={ui.section}>
          <p style={{ ...ui.heading, fontSize: 14 }}>
            {fields.bookingStatus === "confirmed" ? "Change the confirmed schedule" : "Confirm agreed schedule"}
          </p>
          <div style={ui.row}>
            <Field label="Confirmed date"><input type="date" style={ui.input} value={form.date} onChange={set("date")} /></Field>
            <Field label="Start"><input type="time" style={ui.input} value={form.start} onChange={set("start")} /></Field>
            <Field label="End (empty = tour duration)"><input type="time" style={ui.input} value={form.end} onChange={set("end")} /></Field>
            <button
              type="button"
              style={{ ...ui.button, ...ui.primary }}
              disabled={busy || !form.date || !form.start}
              onClick={() => run("confirm", { confirmedDate: form.date, confirmedStartTime: form.start, confirmedEndTime: form.end })}
            >
              {fields.bookingStatus === "confirmed" ? "Save new schedule" : "Confirm and email customer"}
            </button>
          </div>
          <p style={{ ...ui.muted, marginTop: 6 }}>
            Confirm only after agreeing the final date and time directly with the customer.
          </p>
        </div>
      )}
      {can("request_reschedule") && (
        <div style={ui.section}>
          <p style={{ ...ui.heading, fontSize: 14 }}>Propose another date or time</p>
          <div style={ui.row}>
            <Field label="Proposed date"><input type="date" style={ui.input} value={form.proposedDate} onChange={set("proposedDate")} /></Field>
            <Field label="Proposed time"><input type="time" style={ui.input} value={form.proposedTime} onChange={set("proposedTime")} /></Field>
            <Field label="Message to the customer"><input style={ui.input} value={form.proposal} onChange={set("proposal")} maxLength={1000} /></Field>
            <button
              type="button"
              style={ui.button}
              disabled={busy || (!form.proposedDate && !form.proposal.trim())}
              onClick={() => run("request_reschedule", { proposedDate: form.proposedDate, proposedTime: form.proposedTime, message: form.proposal })}
            >
              Email the proposal
            </button>
          </div>
        </div>
      )}
      {can("refund") && (
        <div style={ui.section}>
          <p style={{ ...ui.heading, fontSize: 14 }}>Refund</p>
          <p style={ui.muted}>
            Paid {money(fields.total)} · already refunded {money(fields.refunded)} · can still be refunded {money(remaining)}
          </p>
          <div style={{ ...ui.row, marginTop: 8 }}>
            <Field label="Reason (sent to the customer)"><input style={ui.input} value={form.refundReason} onChange={set("refundReason")} maxLength={400} /></Field>
            <Field label={`Partial amount (${fields.currency})`}>
              <input type="number" min="0.01" step="0.01" max={remaining} style={ui.input} value={form.refundAmount} onChange={set("refundAmount")} />
            </Field>
            <button type="button" style={{ ...ui.button, ...ui.danger }} disabled={busy || form.refundReason.trim().length < 3 || !(Number(form.refundAmount) > 0)} onClick={() => run("refund", { amount: Number(form.refundAmount), reason: form.refundReason, idempotencyKey: refundKey }, `Refund ${money(Number(form.refundAmount))} to the customer? This cannot be undone.`)}>Issue partial refund</button>
            <button type="button" style={{ ...ui.button, ...ui.danger }} disabled={busy || form.refundReason.trim().length < 3} onClick={() => run("refund", { amount: "full", reason: form.refundReason, idempotencyKey: refundKey }, `Refund the remaining ${money(remaining)} to the customer? This cannot be undone.`)}>Issue full refund</button>
          </div>
        </div>
      )}
      {can("cancel") && (
        <div style={ui.section}>
          <p style={{ ...ui.heading, fontSize: 14 }}>Cancel booking</p>
          <div style={ui.row}>
            <Field label="Reason (sent to the customer)"><input style={ui.input} value={form.cancelReason} onChange={set("cancelReason")} maxLength={1000} /></Field>
            <button type="button" style={{ ...ui.button, ...ui.danger }} disabled={busy || form.cancelReason.trim().length < 3} onClick={() => run("cancel", { reason: form.cancelReason }, "Cancel this booking? The customer is emailed. The payment is NOT refunded automatically.")}>Cancel booking</button>
          </div>
        </div>
      )}
    </section>
  );
}
