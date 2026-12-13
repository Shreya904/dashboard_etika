"use client";

import { LABELS, pill } from "./styles";

/** Coloured label for booking and payment statuses in the bookings list. */
export function StatusCell({ cellData }: { cellData?: unknown }) {
  const value = typeof cellData === "string" ? cellData : "";
  if (!value) return null;
  return <span style={pill(value)}>{LABELS[value] ?? value}</span>;
}
