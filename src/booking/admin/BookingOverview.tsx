"use client";

import { useConfig } from "@payloadcms/ui";
import { useCallback, useEffect, useState } from "react";

import { ui } from "./styles";

type Overview = {
  counts: {
    awaitingReview: number;
    inNegotiation: number;
    confirmed: number;
    completed: number;
    cancelled: number;
    refundsOutstanding: number;
    refundsInProgress: number;
  };
  payments: { count: number; received: number; refunded: number; currency: string };
  mode: { payment: string; email: string; enabled: boolean; errors: string[]; demoTools: boolean };
};

const MODE_LABEL: Record<string, string> = {
  demo: "DEMO MODE — no real payment is charged",
  stripe_test: "Stripe TEST mode — test cards only",
  stripe_live: "Stripe LIVE — real payments",
};

/**
 * Booking summary shown at the top of the CMS dashboard. Every number is read from the
 * database when the page opens; nothing here is hardcoded.
 */
export function BookingOverview() {
  const { config } = useConfig();
  const api = `${config.serverURL ?? ""}${config.routes.api}`;
  const admin = config.routes.admin;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${api}/booking/admin/overview`, { credentials: "include" });
      if (response.status === 403) return setError("hidden");
      if (!response.ok) throw new Error();
      setData((await response.json()) as Overview);
      setError("");
    } catch {
      setError("The booking summary could not be loaded.");
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (path: string, label: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(path);
    setNotice("");
    try {
      const response = await fetch(`${api}${path}`, { method: "POST", credentials: "include" });
      setNotice(response.ok ? `${label}: done.` : `${label} is not available.`);
      await load();
    } catch {
      setNotice(`${label} failed.`);
    } finally {
      setBusy("");
    }
  };

  if (error === "hidden") return null; // editors do not see booking data
  if (error) return <div style={ui.panel}>{error}</div>;
  if (!data) return <div style={ui.panel}>Loading bookings…</div>;

  const list = (query: string) => `${admin}/collections/bookings?${query}`;
  const money = (value: number) =>
    new Intl.NumberFormat("en-IE", { style: "currency", currency: data.payments.currency }).format(value);
  const tiles: { label: string; value: number | string; href?: string; alert?: boolean }[] = [
    {
      label: "New paid requests to review",
      value: data.counts.awaitingReview,
      href: list("where[bookingStatus][equals]=pending_review"),
      alert: data.counts.awaitingReview > 0,
    },
    {
      label: "Being negotiated",
      value: data.counts.inNegotiation,
      href: list("where[bookingStatus][in]=contacted,negotiating,reschedule_requested"),
    },
    { label: "Confirmed", value: data.counts.confirmed, href: list("where[bookingStatus][equals]=confirmed") },
    { label: "Completed", value: data.counts.completed, href: list("where[bookingStatus][equals]=completed") },
    { label: "Cancelled", value: data.counts.cancelled, href: list("where[bookingStatus][equals]=cancelled") },
    {
      label: "Cancelled but not yet refunded",
      value: data.counts.refundsOutstanding,
      href: list("where[bookingStatus][equals]=cancelled&where[paymentStatus][in]=paid,partially_refunded"),
      alert: data.counts.refundsOutstanding > 0,
    },
    { label: "Refunds in progress", value: data.counts.refundsInProgress },
    { label: `Payments received (${data.payments.count})`, value: money(data.payments.received) },
    { label: "Refunded", value: money(data.payments.refunded) },
  ];

  return (
    <section style={ui.panel} aria-label="Bookings overview">
      <h2 style={ui.heading}>Tour bookings</h2>
      <p style={ui.muted}>
        {MODE_LABEL[data.mode.payment] ?? data.mode.payment} · Emails:{" "}
        {data.mode.email === "demo" ? "previews only (not sent)" : "sent with Resend"}
        {data.mode.enabled ? "" : " · Online booking is switched off"}
      </p>
      {data.mode.errors.length > 0 && (
        <div role="alert" style={{ ...ui.section, color: "var(--theme-error-500)" }}>
          <strong>Booking is unavailable until this is fixed:</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {data.mode.errors.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <div style={{ ...ui.grid, marginTop: 14 }}>
        {tiles.map((tile) => {
          const body = (
            <>
              <div style={{ fontSize: 24, fontWeight: 600, color: tile.alert ? "var(--theme-warning-500)" : "inherit" }}>
                {tile.value}
              </div>
              <div style={{ fontSize: 13 }}>{tile.label}</div>
            </>
          );
          const style = {
            display: "block",
            padding: 12,
            border: "1px solid var(--theme-elevation-150)",
            borderRadius: 6,
            background: "var(--theme-elevation-0)",
            color: "var(--theme-text)",
            textDecoration: "none",
          };
          return tile.href ? (
            <a key={tile.label} href={tile.href} style={style}>
              {body}
            </a>
          ) : (
            <div key={tile.label} style={style}>
              {body}
            </div>
          );
        })}
      </div>
      <div style={{ ...ui.section, ...ui.row }}>
        {data.mode.demoTools && (
          <>
            <button
              type="button"
              style={ui.button}
              disabled={busy !== ""}
              onClick={() => run("/booking/admin/demo/seed", "Creating demo data")}
            >
              Create demo bookings
            </button>
            <button
              type="button"
              style={{ ...ui.button, ...ui.danger }}
              disabled={busy !== ""}
              onClick={() =>
                run(
                  "/booking/admin/demo/reset",
                  "Removing demo data",
                  "Remove every demo booking, payment and email? Real records and tour prices are not touched.",
                )
              }
            >
              Remove all demo data
            </button>
          </>
        )}
        {notice && (
          <span role="status" style={ui.muted}>
            {notice}
          </span>
        )}
      </div>
    </section>
  );
}
