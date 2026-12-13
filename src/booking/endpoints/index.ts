import type { Endpoint, PayloadRequest } from "payload";

import { demoToolsAllowed } from "../core/config";
import { SLUGS } from "../core/types";
import { findOne } from "../db";
import { checkRateLimit } from "../host";
import { verifyStripeWebhook } from "../providers/payment";
import {
  createBookingRequest,
  demoCheckout,
  findBookingForCustomer,
  getPublicBookingConfig,
  recordPaymentOutcome,
  retryCheckout,
  toPublicBooking,
} from "../services/bookings";
import { resetDemoData, seedDemoData } from "../services/demo";
import { performOwnerAction } from "../services/ownerActions";
import { getOverview } from "../services/overview";
import { settleRefund, syncExternalRefundTotal } from "../services/refunds";
import { getRuntimeConfig, type Result } from "../services/runtime";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const respond = <T>(result: Result<T>, successStatus = 200) =>
  result.ok
    ? json({ success: true, data: result.data }, successStatus)
    : json(
        {
          success: false,
          error: result.error,
          ...(result.message ? { message: result.message } : {}),
          ...(result.fieldErrors ? { fieldErrors: result.fieldErrors } : {}),
        },
        result.status,
      );

async function readJson(req: PayloadRequest): Promise<unknown> {
  try {
    return typeof req.json === "function" ? await req.json() : ((req as unknown as { data?: unknown }).data ?? {});
  } catch {
    return {};
  }
}

const clientIp = (req: PayloadRequest): string => {
  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
};

const routeParam = (req: PayloadRequest, name: string): string => {
  const value = (req as unknown as { routeParams?: Record<string, unknown> }).routeParams?.[name];
  return typeof value === "string" ? decodeURIComponent(value) : "";
};

/** Owner-only endpoints check the signed-in CMS user themselves; hiding a button is not security. */
const adminActor = (req: PayloadRequest) => {
  const user = req.user as { role?: string; email?: string } | null | undefined;
  return user?.role === "admin" ? { label: user.email ?? "admin" } : null;
};
const forbidden = () => json({ success: false, error: "forbidden" }, 403);

// ---------------------------------------------------------------- public (website)

/** GET /api/booking/config — prices and limits the booking form needs. No private data. */
const configEndpoint: Endpoint = {
  path: "/booking/config",
  method: "get",
  handler: async (req) => json(await getPublicBookingConfig(req.payload)),
};

/** POST /api/booking/requests — create a booking request and open its checkout. */
const createEndpoint: Endpoint = {
  path: "/booking/requests",
  method: "post",
  handler: async (req) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    if (body?.["honeypot"]) return json({ success: false, error: "validation_failed" }, 400);
    if (!checkRateLimit(`booking:${clientIp(req)}`)) {
      return json({ success: false, error: "too_many_requests" }, 429);
    }
    return respond(await createBookingRequest(req.payload, body), 201);
  },
};

/** GET /api/booking/requests/:reference?token=… — the customer's own view of one request. */
const statusEndpoint: Endpoint = {
  path: "/booking/requests/:reference",
  method: "get",
  handler: async (req) => {
    const url = new URL(req.url || "http://localhost");
    const booking = await findBookingForCustomer(
      req.payload,
      routeParam(req, "reference"),
      url.searchParams.get("token"),
    );
    if (!booking) return json({ success: false, error: "not_found" }, 404);
    return json({ success: true, data: toPublicBooking(booking) });
  },
};

/** POST /api/booking/requests/:reference/retry — reopen the checkout of an unpaid request. */
const retryEndpoint: Endpoint = {
  path: "/booking/requests/:reference/retry",
  method: "post",
  handler: async (req) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    if (!checkRateLimit(`booking:${clientIp(req)}`)) {
      return json({ success: false, error: "too_many_requests" }, 429);
    }
    return respond(await retryCheckout(req.payload, routeParam(req, "reference"), body?.["token"]));
  },
};

/** POST /api/booking/demo-checkout — simulated payment. Answers 403 outside demo mode. */
const demoCheckoutEndpoint: Endpoint = {
  path: "/booking/demo-checkout",
  method: "post",
  handler: async (req) => respond(await demoCheckout(req.payload, await readJson(req))),
};

// ---------------------------------------------------------------- Stripe webhook

/**
 * POST /api/booking/webhooks/stripe
 * The only way a Stripe payment or refund reaches a booking. The signature is checked
 * against STRIPE_WEBHOOK_SECRET using the raw body before anything is read from it.
 */
const stripeWebhookEndpoint: Endpoint = {
  path: "/booking/webhooks/stripe",
  method: "post",
  handler: async (req) => {
    const config = getRuntimeConfig();
    if (config.paymentMode === "demo" || config.errors.length > 0) {
      return json({ error: "stripe_not_configured" }, 503);
    }
    const signature = req.headers.get("stripe-signature");
    const rawBody = typeof req.text === "function" ? await req.text() : "";
    if (!signature || !rawBody) return json({ error: "missing_signature" }, 400);

    let event;
    try {
      event = await verifyStripeWebhook(rawBody, signature);
    } catch {
      return json({ error: "invalid_signature" }, 400);
    }
    // A test event must never touch live bookings, and the other way round.
    if (event.livemode !== (config.paymentMode === "stripe_live")) return json({ received: true, ignored: "mode" });

    try {
      const payload = req.payload;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const object = event.data.object as any;

      if (event.type.startsWith("checkout.session.")) {
        const record = await findOne(payload, SLUGS.payments, { checkoutSessionId: { equals: object.id } });
        if (!record) return json({ received: true, ignored: "unknown_session" });
        const paymentIntentId = typeof object.payment_intent === "string" ? object.payment_intent : undefined;
        const outcome =
          event.type === "checkout.session.completed"
            ? object.payment_status === "paid"
              ? "paid"
              : null // delayed payment method: wait for async_payment_succeeded
            : event.type === "checkout.session.async_payment_succeeded"
              ? "paid"
              : event.type === "checkout.session.async_payment_failed"
                ? "failed"
                : event.type === "checkout.session.expired"
                  ? "expired"
                  : null;
        if (outcome) {
          await recordPaymentOutcome(payload, {
            paymentRecord: record,
            outcome,
            eventId: event.id,
            eventType: event.type,
            ...(paymentIntentId ? { paymentIntentId } : {}),
          });
        }
      } else if (
        event.type === "refund.updated" ||
        event.type === "refund.failed" ||
        event.type === "charge.refund.updated"
      ) {
        const record = object.payment_intent
          ? await findOne(payload, SLUGS.payments, { paymentIntentId: { equals: object.payment_intent } })
          : null;
        if (record && (object.status === "succeeded" || object.status === "failed" || object.status === "canceled")) {
          await settleRefund(
            payload,
            record.id,
            object.id,
            object.status === "succeeded" ? "succeeded" : "failed",
            object.failure_reason ?? undefined,
          );
        }
      } else if (event.type === "charge.refunded") {
        const record = object.payment_intent
          ? await findOne(payload, SLUGS.payments, { paymentIntentId: { equals: object.payment_intent } })
          : null;
        if (record && typeof object.amount_refunded === "number") {
          await syncExternalRefundTotal(payload, record, object.amount_refunded, event.id);
        }
      }
      return json({ received: true });
    } catch (error) {
      // No customer data and no secrets in the log. A 500 makes Stripe deliver the event again.
      req.payload.logger?.error?.(
        `Stripe event ${event.id} (${event.type}) failed: ${error instanceof Error ? error.message : "unknown error"}`,
      );
      return json({ error: "processing_failed" }, 500);
    }
  },
};

// ---------------------------------------------------------------- owner (CMS admin only)

/** GET /api/booking/admin/overview */
const overviewEndpoint: Endpoint = {
  path: "/booking/admin/overview",
  method: "get",
  handler: async (req) => (adminActor(req) ? json(await getOverview(req.payload)) : forbidden()),
};

/** POST /api/booking/admin/bookings/:id/actions  { action, input } */
const actionEndpoint: Endpoint = {
  path: "/booking/admin/bookings/:id/actions",
  method: "post",
  handler: async (req) => {
    const actor = adminActor(req);
    if (!actor) return forbidden();
    const body = (await readJson(req)) as Record<string, unknown>;
    const result = await performOwnerAction(req.payload, routeParam(req, "id"), body?.["action"], body?.["input"], actor);
    return result.ok
      ? json({
          success: true,
          data: { bookingStatus: result.data["bookingStatus"], paymentStatus: result.data["paymentStatus"] },
        })
      : respond(result);
  },
};

/** POST /api/booking/admin/demo/seed and /reset — demo mode only, never in a live setup. */
const demoTool = (path: string, run: (req: PayloadRequest, actor: { label: string }) => Promise<unknown>): Endpoint => ({
  path,
  method: "post",
  handler: async (req) => {
    const actor = adminActor(req);
    if (!actor) return forbidden();
    if (!demoToolsAllowed(getRuntimeConfig())) return json({ success: false, error: "demo_tools_off" }, 403);
    return json({ success: true, data: await run(req, actor) });
  },
});

export const bookingEndpoints: Endpoint[] = [
  configEndpoint,
  createEndpoint,
  retryEndpoint,
  statusEndpoint,
  demoCheckoutEndpoint,
  stripeWebhookEndpoint,
  overviewEndpoint,
  actionEndpoint,
  demoTool("/booking/admin/demo/seed", (req, actor) => seedDemoData(req.payload, actor)),
  demoTool("/booking/admin/demo/reset", (req) => resetDemoData(req.payload)),
];
