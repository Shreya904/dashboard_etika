"use client";

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, FormEvent } from "react";

import { bookingCopy, parseBookingLocale } from "./copy";

type Tour = {
  tourId: string;
  title: string | Record<string, string>;
  adultPrice: number;
  minorPrice: number | null;
  soloSupplement: number;
  currency: string;
  minParticipants: number;
  maxParticipants: number | null;
};

type BookingConfig = {
  enabled: boolean;
  reason?: string;
  policyText?: Record<string, string>;
  tours?: Tour[];
};

const money = (amount: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);

const tourTitle = (tour: Tour, locale: string) => {
  if (typeof tour.title === "string") return tour.title;
  return tour.title[locale] || tour.title.en || tour.title.es || tour.title.ca || tour.tourId;
};

export default function BookingPage() {
  const [locale, setLocale] = useState<ReturnType<typeof parseBookingLocale>>("en");
  const [config, setConfig] = useState<BookingConfig | null>(null);
  const [tourId, setTourId] = useState("");
  const [adults, setAdults] = useState(1);
  const [minors, setMinors] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = bookingCopy[locale];

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setLocale(parseBookingLocale(query.get("locale")));
    setTourId(query.get("tourId") ?? "");
    fetch("/api/booking/config", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("config");
        setConfig((await response.json()) as BookingConfig);
      })
      .catch(() => setConfig({ enabled: false }));
  }, []);

  const tour = config?.tours?.find((item) => item.tourId === tourId) ?? config?.tours?.[0];
  useEffect(() => {
    if (!tourId && config?.tours?.[0]) setTourId(config.tours[0].tourId);
  }, [config, tourId]);

  const total = useMemo(() => {
    if (!tour) return 0;
    return (
      adults * tour.adultPrice +
      minors * (tour.minorPrice ?? tour.adultPrice) +
      (adults + minors === 1 ? tour.soloSupplement : 0)
    );
  }, [adults, minors, tour]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tour) return;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/booking/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tourId: tour.tourId,
          adults,
          minors,
          requestedDate: form.get("requestedDate"),
          requestedTime: form.get("requestedTime"),
          fullName: form.get("fullName"),
          email: form.get("email"),
          phone: form.get("phone"),
          notes: form.get("notes"),
          locale,
          acknowledged: form.get("acknowledged") === "on",
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const result = (await response.json()) as {
        success?: boolean;
        data?: { reference: string; token: string; checkoutUrl: string | null };
        message?: string;
      };
      if (!response.ok || !result.success || !result.data) {
        throw new Error(result.message || t.failed);
      }
      if (result.data.checkoutUrl) {
        window.location.assign(result.data.checkoutUrl);
        return;
      }
      const params = new URLSearchParams({ t: result.data.token, locale });
      window.location.assign(`/booking/status/${encodeURIComponent(result.data.reference)}?${params}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.failed);
      setBusy(false);
    }
  };

  const panel: CSSProperties = {
    maxWidth: 720,
    margin: "48px auto",
    padding: 24,
    fontFamily: "system-ui, sans-serif",
    color: "#18211f",
  };
  const field: CSSProperties = { display: "grid", gap: 6, margin: "14px 0" };
  const input: CSSProperties = { padding: 10, border: "1px solid #aeb8b4", borderRadius: 4, font: "inherit" };

  return (
    <main style={panel}>
      <label style={{ ...field, maxWidth: 180 }}>
        <span>Language</span>
        <select value={locale} onChange={(event) => setLocale(parseBookingLocale(event.target.value))} style={input}>
          {(["en", "es", "ca"] as const).map((value) => (
            <option key={value} value={value}>{bookingCopy[locale].languages[value]}</option>
          ))}
        </select>
      </label>
      <h1>{t.title}</h1>
      <p>{t.description}</p>
      {!config ? <p>{t.loading}</p> : !config.enabled ? <p role="alert">{t.unavailable}</p> : null}
      {config?.enabled && !config.tours?.length && <p>{t.noTours}</p>}
      {tour && config?.enabled && (
        <form onSubmit={submit}>
          <label style={field}>
            <span>{t.tour}</span>
            <select value={tour.tourId} onChange={(event) => setTourId(event.target.value)} style={input}>
              {config.tours?.map((item) => (
                <option key={item.tourId} value={item.tourId}>
                  {tourTitle(item, locale)} — {money(item.adultPrice, item.currency, locale)}
                </option>
              ))}
            </select>
          </label>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <label style={field}>
              <span>{t.adults}</span>
              <input
                type="number"
                name="adults"
                min={1}
                max={tour.maxParticipants ?? undefined}
                value={adults}
                onChange={(event) => setAdults(Math.max(1, Number(event.target.value)))}
                style={input}
              />
            </label>
            <label style={field}>
              <span>{t.minors}</span>
              <input
                type="number"
                name="minors"
                min={0}
                max={tour.maxParticipants === null ? undefined : Math.max(0, tour.maxParticipants - adults)}
                value={minors}
                onChange={(event) => setMinors(Math.max(0, Number(event.target.value)))}
                style={input}
              />
            </label>
          </div>
          <label style={field}><span>{t.fullName}</span><input name="fullName" required autoComplete="name" style={input} /></label>
          <label style={field}><span>{t.email}</span><input name="email" type="email" required autoComplete="email" style={input} /></label>
          <label style={field}><span>{t.phone}</span><input name="phone" type="tel" required autoComplete="tel" style={input} /></label>
          <label style={field}><span>{t.date}</span><input name="requestedDate" type="date" required style={input} /></label>
          <label style={field}><span>{t.time}</span><input name="requestedTime" type="time" required style={input} /></label>
          <label style={field}><span>{t.notes}</span><textarea name="notes" rows={3} style={input} /></label>
          <p>{t.requestedSchedule}</p>
          {config.policyText?.[locale] && <p>{config.policyText[locale]}</p>}
          <p>
            {t.adults}: {money(tour.adultPrice, tour.currency, locale)} · {t.minors}:{" "}
            {money(tour.minorPrice ?? tour.adultPrice, tour.currency, locale)}
          </p>
          <p><strong>{t.total}: {money(total, tour.currency, locale)}</strong></p>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", margin: "16px 0" }}>
            <input name="acknowledged" type="checkbox" required />
            <span>{t.policyAcknowledgement}</span>
          </label>
          {error && <p role="alert" style={{ color: "#a31621" }}>{error}</p>}
          <button type="submit" disabled={busy} style={{ ...input, cursor: "pointer", fontWeight: 600 }}>
            {busy ? t.loading : t.submit}
          </button>
        </form>
      )}
    </main>
  );
}
