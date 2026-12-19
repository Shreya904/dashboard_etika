import type { Endpoint, PayloadRequest } from "payload";

import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type Locale,
} from "../types/locales";
import { projectDocumentToLocale } from "../utils/localeProjection";
import { readMediaBuffer } from "../utils/mediaGridFs";
import { checkRateLimit } from "../utils/rateLimit";

export { bookingSubmissionsEndpoint } from "./bookingSubmissions";

const normalizeLocale = (value: string | null): Locale => {
  if (value && SUPPORTED_LOCALES.includes(value as Locale)) {
    return value as Locale;
  }

  return DEFAULT_LOCALE;
};

const getClientIp = (req: PayloadRequest): string => {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }

  const realIp = req.headers.get("x-real-ip");
  return realIp || "unknown";
};

export const bicyclesEndpoint: Endpoint = {
  path: "/bicycles",
  method: "get",
  handler: async (req) => {
    const url = new URL(req.url || "http://localhost");

    const locale = normalizeLocale(url.searchParams.get("locale"));
    const slug = url.searchParams.get("slug");
    const status = url.searchParams.get("status") || "published";
    const sort = url.searchParams.get("sort") || "order";

    const statusFilter = slug
      ? { equals: status }
      : status === "published"
        ? { in: ["published", "under-construction"] }
        : { equals: status };

    const where: any = {
      and: [
        {
          status: {
            ...statusFilter,
          },
        },
      ],
    };

    if (slug) {
      (where.and as Record<string, unknown>[]).push({
        [`slug.${locale}`]: {
          equals: slug,
        },
      });
    }

    const result = await req.payload.find({
      collection: "bicycles",
      where,
      sort,
      limit: slug ? 1 : 100,
      depth: 0,
      overrideAccess: false,
    });

    if (slug) {
      const doc = result.docs[0];

      if (!doc) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }

      return Response.json(projectDocumentToLocale(doc, locale), {
        status: 200,
      });
    }

    return Response.json(
      {
        docs: result.docs.map((doc) => projectDocumentToLocale(doc, locale)),
        totalDocs: result.totalDocs,
      },
      { status: 200 },
    );
  },
};

export const contactSubmissionsEndpoint: Endpoint = {
  path: "/contact-submissions",
  method: "post",
  handler: async (req) => {
    const parsedBody =
      typeof req.json === "function"
        ? await req.json()
        : ((req as any).data ?? {});

    const body = parsedBody as {
      name?: string;
      email?: string;
      phone?: string;
      subject?: string;
      message?: string;
      locale?: Locale;
      sourcePage?: string;
      consentAccepted?: boolean;
      honeypot?: string;
    };

    if (body.honeypot) {
      return Response.json({ success: true }, { status: 200 });
    }

    const ip = getClientIp(req);
    const rateLimitKey = `contact:${ip}`;

    if (!checkRateLimit(rateLimitKey)) {
      return Response.json(
        { success: false, error: "Too many requests" },
        { status: 429 },
      );
    }

    if (
      !body.name ||
      !body.email ||
      !body.message ||
      !body.locale ||
      !body.consentAccepted
    ) {
      return Response.json(
        { success: false, error: "Missing required fields" },
        { status: 400 },
      );
    }

    if (!SUPPORTED_LOCALES.includes(body.locale)) {
      return Response.json(
        { success: false, error: "Invalid locale" },
        { status: 400 },
      );
    }

    const created = await req.payload.create({
      collection: "contactSubmissions",
      data: {
        name: body.name,
        email: body.email,
        phone: body.phone,
        subject: body.subject,
        message: body.message,
        locale: body.locale,
        sourcePage: body.sourcePage,
        consentAccepted: body.consentAccepted,
        status: "new",
      },
      overrideAccess: true,
    });

    return Response.json(
      { success: true, submissionId: created.id },
      { status: 201 },
    );
  },
};

export const mediaFileEndpoint: Endpoint = {
  path: "/media-file",
  method: "get",
  handler: async (req) => {
    const url = new URL(req.url || "http://localhost");
    const id = url.searchParams.get("id");

    if (!id) {
      return Response.json({ error: "Missing id" }, { status: 400 });
    }

    try {
      const file = await readMediaBuffer(id);
      if (!file) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }

      return new Response(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": file.contentType || "application/octet-stream",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      return Response.json({ error: "Invalid id" }, { status: 400 });
    }
  },
};

export const mediaFileByFilenameEndpoint: Endpoint = {
  path: "/media/file/:filename",
  method: "get",
  handler: async (req) => {
    const url = new URL(req.url || "http://localhost");
    const routeFilename = (req as any).routeParams?.filename as
      | string
      | undefined;
    const pathnameFilename = decodeURIComponent(
      url.pathname.split("/").pop() || "",
    );
    const filename = routeFilename || pathnameFilename;

    if (!filename) {
      return Response.json({ error: "Missing filename" }, { status: 400 });
    }

    const media = await req.payload.find({
      collection: "media",
      where: {
        filename: {
          equals: filename,
        },
      },
      sort: "-updatedAt",
      limit: 1,
      depth: 0,
      overrideAccess: true,
    });

    const doc = media.docs[0] as { gridFsFileId?: string } | undefined;
    if (!doc?.gridFsFileId) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    try {
      const file = await readMediaBuffer(String(doc.gridFsFileId));
      if (!file) {
        return Response.json({ error: "Not found" }, { status: 404 });
      }

      return new Response(new Uint8Array(file.buffer), {
        status: 200,
        headers: {
          "Content-Type": file.contentType || "application/octet-stream",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    } catch {
      return Response.json({ error: "Invalid id" }, { status: 400 });
    }
  },
};
