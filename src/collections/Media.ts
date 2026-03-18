import type { CollectionConfig } from "payload";

import { isEditorOrAdmin } from "../access/roles";
import { deleteMediaBuffer, saveMediaBuffer } from "../utils/mediaGridFs";

export const Media: CollectionConfig = {
  slug: "media",
  admin: {
    useAsTitle: "filename",
    defaultColumns: ["filename", "type", "updatedAt"],
  },
  upload: {
    disableLocalStorage: true,
    mimeTypes: ["image/*", "video/*"],
  },
  timestamps: true,
  access: {
    read: () => true,
    create: isEditorOrAdmin,
    update: isEditorOrAdmin,
    delete: isEditorOrAdmin,
  },
  hooks: {
    afterRead: [
      async ({ doc }) => {
        if (!doc?.gridFsFileId) {
          return doc;
        }

        return {
          ...doc,
          url: `/api/media-file?id=${doc.gridFsFileId}`,
        };
      },
    ],
    beforeChange: [
      async ({ req, data, originalDoc }) => {
        const incomingFile = (req as any).file;
        const fileBuffer = incomingFile?.data || incomingFile?.buffer;

        if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
          return data;
        }

        if (originalDoc?.gridFsFileId) {
          await deleteMediaBuffer(String(originalDoc.gridFsFileId));
        }

        const fileId = await saveMediaBuffer({
          buffer: fileBuffer,
          filename: incomingFile?.name || incomingFile?.filename || "upload",
          contentType: incomingFile?.mimetype,
        });

        return {
          ...(data || {}),
          gridFsFileId: fileId,
          url: `/api/media-file?id=${fileId}`,
        };
      },
    ],
    afterDelete: [
      async ({ doc }) => {
        if (!doc?.gridFsFileId) {
          return;
        }

        await deleteMediaBuffer(String(doc.gridFsFileId));
      },
    ],
  },
  fields: [
    {
      name: "gridFsFileId",
      type: "text",
      admin: {
        hidden: true,
        readOnly: true,
      },
    },
    {
      name: "type",
      type: "select",
      required: true,
      options: [
        { label: "Hero Image", value: "HeroImage" },
        { label: "Hero Video", value: "HeroVideo" },
        { label: "Gallery", value: "Gallery" },
      ],
      validate: (value: any, { event }: any) => {
        if (event !== "submit") {
          return true;
        }

        if (!value) {
          return "Type is required.";
        }

        return true;
      },
    },
    {
      name: "alt",
      label: "Alt text",
      type: "group",
      required: true,
      validate: (value: any, { event }: any) => {
        if (event !== "submit") {
          return true;
        }

        const alt = (value || {}) as Record<string, unknown>;
        const es = typeof alt.es === "string" ? alt.es.trim() : "";
        const en = typeof alt.en === "string" ? alt.en.trim() : "";
        const ca = typeof alt.ca === "string" ? alt.ca.trim() : "";

        if (!es || !en || !ca) {
          return "Alt text is required in ES, EN and CA.";
        }

        return true;
      },
      fields: [
        { name: "es", type: "text", required: false },
        { name: "en", type: "text", required: false },
        { name: "ca", type: "text", required: false },
      ],
    },
  ],
};
