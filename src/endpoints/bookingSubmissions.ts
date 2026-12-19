import { createHash, timingSafeEqual } from "node:crypto";
import type { Endpoint } from "payload";

const MAX_BODY_BYTES = 64 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const bookingSubmissionsEndpoint: Endpoint = {
  path: "/booking-submissions",
  method: "post",
  handler: async (req) => {
    const secret = process.env.BOOKING_SUBMISSION_SECRET;
    if (!secret?.trim()) {
      return Response.json(
        { success: false, error: "Booking submissions are not configured." },
        { status: 503 },
      );
    }

    const authorization = req.headers.get("authorization");
    const bearerSecret = authorization?.startsWith("Bearer ")
      ? authorization.slice("Bearer ".length)
      : "";
    const expectedDigest = createHash("sha256").update(secret).digest();
    const providedDigest = createHash("sha256").update(bearerSecret).digest();

    if (!bearerSecret || !timingSafeEqual(expectedDigest, providedDigest)) {
      return Response.json(
        { success: false, error: "Unauthorized." },
        { status: 401 },
      );
    }

    const contentType = req.headers.get("content-type")?.split(";")[0].trim();
    if (contentType?.toLowerCase() !== "application/json") {
      return Response.json(
        { success: false, error: "Content-Type must be application/json." },
        { status: 415 },
      );
    }

    const contentLength = Number(req.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return Response.json(
        { success: false, error: "Request body is too large." },
        { status: 413 },
      );
    }

    if (typeof req.json !== "function") {
      return Response.json(
        { success: false, error: "Request body must be valid JSON." },
        { status: 400 },
      );
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return Response.json(
        { success: false, error: "Request body must be valid JSON." },
        { status: 400 },
      );
    }

    if (
      !isRecord(body) ||
      Object.keys(body).length !== 1 ||
      !isRecord(body.bookingData) ||
      Object.keys(body.bookingData).length === 0
    ) {
      return Response.json(
        {
          success: false,
          error: "Request body must contain a non-empty bookingData object.",
        },
        { status: 400 },
      );
    }

    if (Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_BODY_BYTES) {
      return Response.json(
        { success: false, error: "Request body is too large." },
        { status: 413 },
      );
    }

    const created = await req.payload.create({
      collection: "bookings",
      data: { bookingData: body.bookingData },
      overrideAccess: true,
    });

    return Response.json(
      { success: true, bookingId: created.id },
      { status: 201 },
    );
  },
};
