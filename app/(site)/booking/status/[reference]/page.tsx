"use client";

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { useParams } from "next/navigation";

import { bookingCopy, parseBookingLocale } from "../../copy";

type Booking = {
  reference: string;
  tourTitle: string;
  requestedDate: string;
  requestedTime: string;
  confirmedDate: string | null;
  confirmedStartTime: string | null;
  confirmedEndTime: string | null;
  bookingStatus: string;
  paymentStatus: string;
  paymentMode: string;
  canRetryPayment: boolean;
  pricing: { total: number; currency: string };
};

export default function BookingStatusPage() {
  const params = useParams<{ reference: string }>();
  const reference = params.reference;
  const [token, setToken] = useState("");
  const [locale, setLocale] = useState<ReturnType<typeof parseBookingLocale>>("en");
  const [from, setFrom] = useState("");
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const t = bookingCopy[locale];

  const load = useCallback(async () => {
    if (!token || !reference) return;
    try {
      const response = await fetch(
        `/api/booking/requests/${encodeURIComponent(reference)}?token=${encodeURIComponent(token)}`,
        { cache: "no-store" },
      );
      const result = (await response.json()) as { success?: boolean; data?: Booking };
      if (!response.ok || !result.success || !result.data) throw new Error(t.notFound);
      setBooking(result.data);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.notFound);
    }
  }, [reference, t.notFound, token]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setToken(query.get("t") ?? "");
    setLocale(parseBookingLocale(query.get("locale")));
    setFrom(query.get("from") ?? "");
    if (!query.get("t")) setError(bookingCopy[parseBookingLocale(query.get("locale"))].notFound);
  }, []);

  useEffect(() => {
    if (token) void load();
  }, [load, token]);

  useEffect(() => {
    if (!booking || from !== "checkout" || booking.paymentStatus === "paid" || booking.paymentStatus === "refunded") {
      return;
    }
    const timer = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(timer);
  }, [booking, from, load]);

  const post = async (path: string, body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = (await response.json()) as {
        success?: boolean;
        data?: Booking & { checkoutUrl?: string | null };
        message?: string;
      };
      if (!response.ok || !result.success || !result.data) throw new Error(result.message || t.failed);
      if (result.data.checkoutUrl) {
        window.location.assign(result.data.checkoutUrl);
        return;
      }
      setBooking(result.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  const simulate = (outcome: "paid" | "failed" | "cancelled") =>
    post("/api/booking/demo-checkout", { reference, token, outcome });

  const retry = () =>
    (async () => {
      setBusy(true);
      setError("");
      try {
        const response = await fetch(`/api/booking/requests/${encodeURIComponent(reference)}/retry`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const result = (await response.json()) as {
          success?: boolean;
          data?: { checkoutUrl: string | null };
          message?: string;
        };
        if (!response.ok || !result.success || !result.data) throw new Error(result.message || t.failed);
        if (result.data.checkoutUrl) {
          window.location.assign(result.data.checkoutUrl);
          return;
        }
        await load();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t.failed);
      } finally {
        setBusy(false);
      }
    })();

  const panel: CSSProperties = {
    maxWidth: 720,
    margin: "48px auto",
    padding: 24,
    fontFamily: "system-ui, sans-serif",
    color: "#18211f",
  };
  const button: CSSProperties = {
    padding: "10px 14px",
    margin: "6px 6px 6px 0",
    border: "1px solid #aeb8b4",
    borderRadius: 4,
    background: "white",
    cursor: "pointer",
  };

  return (
    <main style={panel}>
      <h1>{t.statusTitle}</h1>
      {error && <p role="alert">{error}</p>}
      {!error && !booking && <p>{t.loading}</p>}
      {booking && (
        <>
          <h2>{booking.tourTitle}</h2>
          <p><strong>{t.reference}:</strong> {booking.reference}</p>
          <p><strong>{t.paymentStatus}:</strong> {booking.paymentStatus}</p>
          <p><strong>{t.bookingStatus}:</strong> {booking.bookingStatus}</p>
          <p><strong>{t.statusTotal}:</strong> {new Intl.NumberFormat(locale, { style: "currency", currency: booking.pricing.currency }).format(booking.pricing.total)}</p>
          <p><strong>{t.requested}:</strong> {booking.requestedDate} · {booking.requestedTime}</p>
          {booking.confirmedDate && (
            <p><strong>{t.confirmed}:</strong> {booking.confirmedDate} · {booking.confirmedStartTime}–{booking.confirmedEndTime}</p>
          )}
          {booking.paymentMode === "demo" && booking.bookingStatus === "pending_payment" && (
            <section aria-label={t.demoNote}>
              <p>{t.demoNote}</p>
              <button type="button" disabled={busy} onClick={() => void simulate("paid")} style={button}>{t.demoPaid}</button>
              <button type="button" disabled={busy} onClick={() => void simulate("failed")} style={button}>{t.demoFailed}</button>
              <button type="button" disabled={busy} onClick={() => void simulate("cancelled")} style={button}>{t.demoCancelled}</button>
            </section>
          )}
          {booking.canRetryPayment && booking.paymentMode !== "demo" && (
            <button type="button" disabled={busy} onClick={() => void retry()} style={button}>{t.retry}</button>
          )}
          {from === "cancelled" && <p>{t.cancelled}</p>}
          {from === "checkout" && booking.paymentStatus !== "paid" && <p>{t.waiting}</p>}
          <button type="button" onClick={() => void load()} style={button}>{t.refresh}</button>
        </>
      )}
      <p><a href={`/booking?locale=${locale}`}>{t.back}</a></p>
    </main>
  );
}
