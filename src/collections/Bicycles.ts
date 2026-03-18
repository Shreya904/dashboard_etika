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

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const hasAllLocalizedStrings = (value: unknown): boolean => {
  if (!value || typeof value !== "object") {
    return false;
  }

  const localized = value as Record<string, unknown>;

  return SUPPORTED_LOCALES.every((locale) =>
    isNonEmptyString(localized[locale]),
  );
};

const hasAtLeastOneLocalizedString = (value: unknown): boolean => {
  if (!value || typeof value !== "object") {
    return false;
  }

  const localized = value as Record<string, unknown>;

  return SUPPORTED_LOCALES.some((locale) =>
    isNonEmptyString(localized[locale]),
  );
};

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
      collection: "bicycles",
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
      throw new Error(`Duplicate slug for locale ${locale}: ${localeSlug}`);
    }
  }

  return data;
};

const validatePublishedSeo: CollectionBeforeValidateHook = async ({ data }) => {
  const doc = data as Record<string, any>;

  if (doc?.status !== "published") {
    return data;
  }

  // Prototypes are publishable without full SEO — the frontend template
  // handles meta tags from title/description fields instead.
  if (doc?.category === "prototype") {
    return data;
  }

  const seo = doc?.seo;
  const metaTitleComplete = isLocalizedValueComplete(seo?.metaTitle);
  const metaDescriptionComplete = isLocalizedValueComplete(
    seo?.metaDescription,
  );
  const keywordsComplete = isLocalizedValueComplete(seo?.keywords);

  if (!metaTitleComplete || !metaDescriptionComplete || !keywordsComplete) {
    throw new Error(
      "Published bicycles must include complete SEO fields for all locales.",
    );
  }

  return data;
};

const validateUnderConstructionCardFields: CollectionBeforeValidateHook =
  async ({ data }) => {
    const doc = data as Record<string, any>;

    if (doc?.status !== "under-construction") {
      return data;
    }

    const hasTitle = hasAtLeastOneLocalizedString(doc?.title);
    const hasCategory = isNonEmptyString(doc?.category);
    const hasModelName = isNonEmptyString(doc?.modelName);

    if (!hasTitle || !hasCategory || !hasModelName) {
      throw new Error(
        "Under-construction bicycles require at least one localized title, category, and model name.",
      );
    }

    return data;
  };

const validatePublishedRequiredFields: CollectionBeforeValidateHook = async ({
  data,
}) => {
  const doc = data as Record<string, any>;

  if (doc?.status !== "published") {
    return data;
  }

  if (!hasAllLocalizedStrings(doc?.slug)) {
    throw new Error(
      "Published bicycles must include slug values for all locales.",
    );
  }

  if (!isLocalizedValueComplete(doc?.title)) {
    throw new Error(
      "Published bicycles must include title values for all locales.",
    );
  }

  if (!isNonEmptyString(doc?.category) || !isNonEmptyString(doc?.modelName)) {
    throw new Error("Published bicycles must include category and model name.");
  }

  if (!doc?.heroImage?.url || !isLocalizedValueComplete(doc?.heroImage?.alt)) {
    throw new Error(
      "Published bicycles must include a hero image and alt text for all locales.",
    );
  }

  if (!isLocalizedValueComplete(doc?.description)) {
    throw new Error(
      "Published bicycles must include description content for all locales.",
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

export const Bicycles: CollectionConfig = {
  slug: "bicycles",
  admin: {
    useAsTitle: "internalName",
    defaultColumns: [
      "internalName",
      "status",
      "category",
      "modelName",
      "updatedAt",
    ],
    description:
      "\n**Field requirements by status:**\n\n- **Draft:** No fields are required.\n- **Under Construction:** At least one localized title, plus category and model name. Other fields can be empty.\n- **Published:** All fields must be complete for all locales, including slug, title, category, model name, hero image, alt text, description, and SEO (except for prototypes, which skip SEO).\n\n\n**Asterisks:** Field-level asterisks only show for 'status'. All other requirements are enforced by custom validation hooks. See docs/api-endpoints.md for full details.\n",
  },
  timestamps: true,
  access: {
    read: publishedOnlyOrPrivileged,
    create: isEditorOrAdmin,
    update: isEditorOrAdmin,
    delete: isEditorOrAdmin,
  },
  hooks: {
    beforeValidate: [
      assertUniqueSlugPerLocale,
      validateUnderConstructionCardFields,
      validatePublishedRequiredFields,
      validatePublishedSeo,
    ],
    beforeChange: [setPublishedAt],
    afterChange: [
      async ({ doc, previousDoc }) => {
        const liveStatuses = ["published", "under-construction"];
        const wasPublished = liveStatuses.includes(previousDoc?.status);
        const isPublished = liveStatuses.includes(doc?.status);

        if (!wasPublished && isPublished) {
          await triggerRevalidation("published", "bicycles", doc?.slug?.es);
        }

        if (wasPublished && !isPublished) {
          await triggerRevalidation("unpublished", "bicycles", doc?.slug?.es);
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
        { label: "Under Construction", value: "under-construction" },
      ],
    },
    {
      name: "internalName",
      type: "text",
      required: false,
    },
    {
      name: "slug",
      type: "group",
      required: false,
      fields: [
        { name: "es", type: "text", required: false },
        { name: "en", type: "text", required: false },
        { name: "ca", type: "text", required: false },
      ],
    },
    createLocalizedFieldGroup("title", "Title", "text", false),
    {
      name: "category",
      type: "select",
      required: false,
      options: [
        { label: "E-Bike", value: "ebike" },
        { label: "Classic", value: "classic" },
        { label: "Prototype", value: "prototype" },
      ],
    },
    {
      name: "modelName",
      type: "text",
      required: false,
    },
    {
      name: "heroImage",
      type: "group",
      required: false,
      fields: [
        {
          name: "url",
          type: "upload",
          relationTo: "media",
          required: false,
        },
        {
          name: "alt",
          type: "group",
          required: false,
          fields: [
            { name: "es", type: "text", required: false },
            { name: "en", type: "text", required: false },
            { name: "ca", type: "text", required: false },
          ],
        },
      ],
    },
    {
      name: "gallery",
      type: "array",
      fields: [
        {
          name: "url",
          type: "upload",
          relationTo: "media",
          required: false,
        },
        {
          name: "alt",
          type: "group",
          required: false,
          fields: [
            { name: "es", type: "text", required: false },
            { name: "en", type: "text", required: false },
            { name: "ca", type: "text", required: false },
          ],
        },
        {
          name: "order",
          type: "number",
        },
      ],
    },
    createLocalizedFieldGroup("description", "Description", "richText", false),
    {
      name: "specifications",
      type: "array",
      fields: [
        createLocalizedFieldGroup("key", "Key", "text", false),
        {
          name: "value",
          type: "group",
          required: false,
          fields: [
            { name: "es", type: "text", required: false },
            { name: "en", type: "text", required: false },
            { name: "ca", type: "text", required: false },
          ],
        },
        {
          name: "order",
          type: "number",
        },
      ],
    },
    {
      name: "priceInfo",
      type: "group",
      fields: [
        {
          name: "label",
          type: "group",
          fields: [
            { name: "es", type: "text", required: false },
            { name: "en", type: "text", required: false },
            { name: "ca", type: "text", required: false },
          ],
        },
        {
          name: "amount",
          type: "number",
        },
        {
          name: "currency",
          type: "text",
          defaultValue: "EUR",
        },
      ],
    },
    {
      name: "isAvailable",
      type: "checkbox",
      defaultValue: true,
    },
    {
      name: "order",
      type: "number",
    },
    {
      name: "seo",
      type: "group",
      required: false,
      fields: [
        createLocalizedFieldGroup("metaTitle", "Meta Title", "text", false),
        createLocalizedFieldGroup(
          "metaDescription",
          "Meta Description",
          "textarea",
          false,
        ),
        {
          name: "keywords",
          type: "group",
          required: false,
          fields: [
            {
              name: "es",
              type: "array",
              required: false,
              fields: [{ name: "value", type: "text", required: false }],
            },
            {
              name: "en",
              type: "array",
              required: false,
              fields: [{ name: "value", type: "text", required: false }],
            },
            {
              name: "ca",
              type: "array",
              required: false,
              fields: [{ name: "value", type: "text", required: false }],
            },
          ],
        },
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
