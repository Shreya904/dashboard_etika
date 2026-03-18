import type {
  CollectionBeforeChangeHook,
  CollectionBeforeValidateHook,
  CollectionConfig,
} from "payload";

import { isEditorOrAdmin, publishedOnlyOrPrivileged } from "../access/roles";
import { SUPPORTED_LOCALES } from "../types/locales";
import {
  createLocalizedFieldGroup,
  isLocalizedValueComplete,
} from "../utils/localizedFields";
import { triggerRevalidation } from "../utils/revalidation";

const assertUniqueSlugPerLocale: CollectionBeforeValidateHook = async ({
  data,
  req,
  operation,
  originalDoc,
}) => {
  const doc = data || {};
  const slug = (doc as Record<string, any>).slug || {};
  const currentId = operation === "update" ? originalDoc?.id : undefined;

  for (const locale of SUPPORTED_LOCALES) {
    const localeSlug = slug?.[locale];
    if (!localeSlug || typeof localeSlug !== "string") {
      continue;
    }

    const existing = await req.payload.find({
      collection: "blogPosts",
      where: {
        and: [
          {
            [`slug.${locale}`]: {
              equals: localeSlug,
            },
          },
          ...(currentId
            ? [
                {
                  id: {
                    not_equals: currentId,
                  },
                },
              ]
            : []),
        ],
      },
      depth: 0,
      limit: 1,
      overrideAccess: true,
    });

    if (existing.totalDocs > 0) {
      throw new Error(
        `Duplicate blog slug for locale ${locale}: ${localeSlug}`,
      );
    }
  }

  return data;
};

const validatePublishedSeo: CollectionBeforeValidateHook = async ({ data }) => {
  const doc = data as Record<string, any>;

  if (doc?.status !== "published") {
    return data;
  }

  const seo = doc?.seo;

  if (
    !isLocalizedValueComplete(seo?.metaTitle) ||
    !isLocalizedValueComplete(seo?.metaDescription)
  ) {
    throw new Error(
      "Published blog posts must include complete SEO fields for all locales.",
    );
  }

  return data;
};

const setPublishedAt: CollectionBeforeChangeHook = async ({ data }) => {
  const doc = data as Record<string, any>;

  if (doc?.status === "published" && !doc?.publishedAt) {
    doc.publishedAt = new Date().toISOString();
  }

  return doc;
};

export const BlogPosts: CollectionConfig = {
  slug: "blogPosts",
  admin: {
    useAsTitle: "authorName",
    defaultColumns: ["authorName", "status", "updatedAt"],
  },
  timestamps: true,
  access: {
    read: publishedOnlyOrPrivileged,
    create: isEditorOrAdmin,
    update: isEditorOrAdmin,
    delete: isEditorOrAdmin,
  },
  hooks: {
    beforeValidate: [assertUniqueSlugPerLocale, validatePublishedSeo],
    beforeChange: [setPublishedAt],
    afterChange: [
      async ({ doc, previousDoc }) => {
        const wasPublished = previousDoc?.status === "published";
        const isPublished = doc?.status === "published";

        if (!wasPublished && isPublished) {
          await triggerRevalidation("published", "blogPosts", doc?.slug?.es);
        }

        if (wasPublished && !isPublished) {
          await triggerRevalidation("unpublished", "blogPosts", doc?.slug?.es);
        }
      },
    ],
  },
  fields: [
    {
      name: "status",
      type: "select",
      required: true,
      defaultValue: "draft",
      options: [
        { label: "Draft", value: "draft" },
        { label: "Published", value: "published" },
      ],
    },
    createLocalizedFieldGroup("title", "Title", "text", true),
    {
      name: "slug",
      type: "group",
      required: true,
      fields: [
        { name: "es", type: "text", required: true, unique: true },
        { name: "en", type: "text", required: true, unique: true },
        { name: "ca", type: "text", required: true, unique: true },
      ],
    },
    createLocalizedFieldGroup("excerpt", "Excerpt", "textarea", true),
    createLocalizedFieldGroup("content", "Content", "richText", true),
    {
      name: "coverImage",
      type: "group",
      fields: [
        {
          name: "url",
          type: "upload",
          relationTo: "media",
          required: true,
        },
        {
          name: "alt",
          type: "group",
          fields: [
            { name: "es", type: "text", required: true },
            { name: "en", type: "text", required: true },
            { name: "ca", type: "text", required: true },
          ],
        },
      ],
    },
    {
      name: "tags",
      type: "array",
      fields: [
        {
          name: "value",
          type: "text",
          required: true,
        },
      ],
    },
    {
      name: "authorName",
      type: "text",
      required: true,
    },
    {
      name: "seo",
      type: "group",
      fields: [
        createLocalizedFieldGroup("metaTitle", "Meta Title", "text", true),
        createLocalizedFieldGroup(
          "metaDescription",
          "Meta Description",
          "textarea",
          true,
        ),
      ],
    },
    {
      name: "publishedAt",
      type: "date",
      admin: {
        readOnly: true,
      },
    },
  ],
};
