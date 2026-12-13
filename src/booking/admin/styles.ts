import type { CSSProperties } from "react";

// Inline styles built on Payload's own theme variables, so the booking screens follow
// the admin's light and dark themes and need no stylesheet of their own.
export const ui = {
  panel: {
    border: "1px solid var(--theme-elevation-150)",
    borderRadius: 6,
    padding: "16px 18px",
    marginBottom: 24,
    background: "var(--theme-elevation-50)",
  },
  heading: { margin: "0 0 4px", fontSize: 16, fontWeight: 600 },
  muted: { color: "var(--theme-elevation-600)", fontSize: 13, margin: 0 },
  grid: { display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" },
  row: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" },
  field: { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, minWidth: 0, flex: "1 1 150px" },
  input: {
    padding: "8px 10px",
    border: "1px solid var(--theme-elevation-250)",
    borderRadius: 4,
    background: "var(--theme-input-bg, var(--theme-elevation-0))",
    color: "var(--theme-text)",
    font: "inherit",
    minWidth: 0,
    width: "100%",
    boxSizing: "border-box",
  },
  button: {
    padding: "8px 14px",
    border: "1px solid var(--theme-elevation-400)",
    borderRadius: 4,
    background: "var(--theme-elevation-0)",
    color: "var(--theme-text)",
    font: "inherit",
    cursor: "pointer",
  },
  primary: { background: "var(--theme-success-500)", borderColor: "var(--theme-success-500)", color: "#fff" },
  danger: { borderColor: "var(--theme-error-500)", color: "var(--theme-error-500)" },
  section: { borderTop: "1px solid var(--theme-elevation-150)", marginTop: 14, paddingTop: 14 },
} satisfies Record<string, CSSProperties>;

const TONES: Record<string, string> = {
  pending_payment: "var(--theme-elevation-500)",
  pending_review: "var(--theme-warning-500)",
  contacted: "var(--theme-warning-500)",
  negotiating: "var(--theme-warning-500)",
  reschedule_requested: "var(--theme-warning-500)",
  confirmed: "var(--theme-success-500)",
  completed: "var(--theme-success-500)",
  cancelled: "var(--theme-error-500)",
  unpaid: "var(--theme-elevation-500)",
  paid: "var(--theme-success-500)",
  payment_failed: "var(--theme-error-500)",
  partially_refunded: "var(--theme-warning-500)",
  refunded: "var(--theme-elevation-500)",
};

export const LABELS: Record<string, string> = {
  pending_payment: "Awaiting payment",
  pending_review: "Paid – awaiting review",
  contacted: "Customer contacted",
  negotiating: "Negotiating schedule",
  reschedule_requested: "Alternative proposed",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
  unpaid: "Unpaid",
  paid: "Paid",
  payment_failed: "Payment failed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

export const pill = (value: string): CSSProperties => ({
  display: "inline-block",
  padding: "2px 10px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: "nowrap",
  color: TONES[value] ?? "var(--theme-text)",
  border: `1px solid ${TONES[value] ?? "var(--theme-elevation-300)"}`,
});
