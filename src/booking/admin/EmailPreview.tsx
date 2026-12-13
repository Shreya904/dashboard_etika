"use client";

import { useFormFields } from "@payloadcms/ui";

import { ui } from "./styles";

/** Shows a stored booking email exactly as the recipient would see it. */
export function EmailPreview() {
  const html = useFormFields(([fields]) => fields["html"]?.value);
  if (typeof html !== "string" || !html) return null;
  return (
    <div style={{ marginBottom: 24 }}>
      <p style={{ ...ui.muted, marginBottom: 8 }}>Preview</p>
      {/* sandbox: the message is shown as a picture of itself; nothing in it can run or navigate. */}
      <iframe
        title="Email preview"
        sandbox=""
        srcDoc={html}
        style={{ width: "100%", height: 520, border: "1px solid var(--theme-elevation-150)", borderRadius: 6, background: "#fff" }}
      />
    </div>
  );
}
