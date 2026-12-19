import type { Field } from "payload";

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
    { name: "duration", type: "text" },
    { name: "price", type: "text" },
    { name: "bookingUrl", type: "text" },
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
  { name: "displayOrder", type: "number", min: 0, index: true },
  {
    name: "badgeStyle",
    type: "select",
    options: [
      "yellow",
      "red",
      "blue",
      "green",
      "street-art",
      "street-art-2",
      "street-art-3",
      "purple",
    ],
  },
  { name: "image", type: "upload", relationTo: "media" },
  { name: "imageUrl", type: "text" },
  {
    name: "content",
    type: "group",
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
