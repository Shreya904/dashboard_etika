import type { Field } from "payload";

/** Website catalogue and detail fields, grouped by language without CMS localization config. */
function languageFields(): Field[] {
  return [
    {
      name: "slug",
      type: "text",
      index: true,
      admin: { description: "Detail-page URL segment; preserve existing addresses." },
    },
    { name: "title", type: "text" },
    { name: "badge", type: "text" },
    { name: "shortDescription", type: "textarea" },
    {
      name: "duration",
      type: "text",
      admin: { description: "Display wording; durationMinutes remains the scheduling source." },
    },
    {
      name: "price",
      type: "text",
      admin: { description: "Catalogue price wording only; adultPrice remains the source used to charge customers." },
    },
    {
      name: "bookingUrl",
      type: "text",
      admin: { description: "Optional destination override for this tour." },
    },
    { name: "stops", type: "array", fields: [{ name: "label", type: "text", required: true }] },
    { name: "includes", type: "array", fields: [{ name: "label", type: "text", required: true }] },
    { name: "sitesIntro", type: "textarea" },
    {
      name: "keySites",
      type: "array",
      fields: [
        { name: "name", type: "text", required: true },
        { name: "description", type: "textarea", required: true },
      ],
    },
    { name: "closingNarrative", type: "textarea" },
    {
      name: "pillars",
      type: "array",
      fields: [
        { name: "title", type: "text", required: true },
        { name: "description", type: "textarea", required: true },
      ],
    },
    { name: "closingCta", type: "textarea" },
  ];
}

export const tourContentFields: Field[] = [
  {
    name: "category",
    type: "select",
    index: true,
    options: [
      { label: "City", value: "city" },
      { label: "Street art", value: "street-art" },
      { label: "Culinary", value: "culinary" },
    ],
  },
  {
    name: "displayOrder",
    type: "number",
    min: 0,
    index: true,
    admin: { description: "Catalogue, homepage preview and previous/next navigation order." },
  },
  {
    name: "badgeStyle",
    type: "select",
    admin: { description: "Website design variant, not an arbitrary CSS class." },
    options: ["yellow", "red", "blue", "green", "street-art", "street-art-2", "street-art-3", "purple"],
  },
  {
    name: "image",
    type: "upload",
    relationTo: "media",
    admin: { description: "Main catalogue/detail image. A selected upload takes precedence over imageUrl." },
  },
  {
    name: "imageUrl",
    type: "text",
    admin: { description: "Existing image URL; no re-upload is required." },
  },
  {
    name: "content",
    type: "group",
    admin: {
      description: "Tour-specific catalogue and detail content. General page labels remain in website translations.",
    },
    fields: [
      {
        type: "tabs",
        tabs: [
          { name: "en", label: "English", fields: languageFields() },
          { name: "es", label: "Español", fields: languageFields() },
          { name: "ca", label: "Català", fields: languageFields() },
        ],
      },
    ],
  },
];
