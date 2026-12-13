import type { BookingRuntimeConfig } from "../core/config";
import type { BuiltEmail } from "../core/emails";

export type DeliveryResult =
  | { status: "preview" }
  | { status: "sent"; providerMessageId: string }
  | { status: "failed"; error: string };

/** Everything the booking workflow needs from an email service. */
export interface NotificationProvider {
  readonly mode: "demo" | "resend";
  deliver(message: { to: string; email: BuiltEmail }): Promise<DeliveryResult>;
}

/** Sends nothing. The message is kept in the outbox so it can be read in the CMS. */
export class DemoNotificationProvider implements NotificationProvider {
  readonly mode = "demo" as const;
  async deliver(): Promise<DeliveryResult> {
    return { status: "preview" };
  }
}

export class ResendNotificationProvider implements NotificationProvider {
  readonly mode = "resend" as const;

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async deliver(message: { to: string; email: BuiltEmail }): Promise<DeliveryResult> {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: this.from,
          to: [message.to],
          subject: message.email.subject,
          text: message.email.text,
          html: message.email.html,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const body = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!response.ok) {
        return { status: "failed", error: `Resend ${response.status}: ${body.message ?? "request failed"}` };
      }
      return { status: "sent", providerMessageId: body.id ?? "" };
    } catch (error) {
      return { status: "failed", error: error instanceof Error ? error.message : "Email delivery failed" };
    }
  }
}

export function getNotificationProvider(config: BookingRuntimeConfig): NotificationProvider {
  if (config.emailMode === "resend") {
    return new ResendNotificationProvider((process.env["RESEND_API_KEY"] ?? "").trim(), config.emailFrom);
  }
  return new DemoNotificationProvider();
}
