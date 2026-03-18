import type { CollectionConfig } from "payload";

import { isAdmin } from "../access/roles";

const adminFieldAccess: any = ({ req }: any) =>
  (req.user as any)?.role === "admin";

export const ContactSubmissions: CollectionConfig = {
  slug: "contactSubmissions",
  admin: {
    useAsTitle: "email",
    defaultColumns: ["name", "email", "locale", "status", "createdAt"],
  },
  timestamps: true,
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  fields: [
    {
      name: "name",
      type: "text",
      required: true,
    },
    {
      name: "email",
      type: "email",
      required: true,
    },
    {
      name: "phone",
      type: "text",
    },
    {
      name: "subject",
      type: "text",
    },
    {
      name: "message",
      type: "textarea",
      required: true,
    },
    {
      name: "locale",
      type: "select",
      required: true,
      options: [
        { label: "Spanish", value: "es" },
        { label: "English", value: "en" },
        { label: "Catalan", value: "ca" },
      ],
    },
    {
      name: "sourcePage",
      type: "text",
    },
    {
      name: "consentAccepted",
      type: "checkbox",
      required: true,
      validate: (value) => {
        if (!value) {
          return "Consent must be accepted.";
        }

        return true;
      },
    },
    {
      name: "status",
      type: "select",
      defaultValue: "new",
      options: [
        { label: "New", value: "new" },
        { label: "In Progress", value: "in-progress" },
        { label: "Resolved", value: "resolved" },
        { label: "Spam", value: "spam" },
      ],
    },
    {
      name: "notes",
      type: "textarea",
      access: {
        read: adminFieldAccess,
        update: adminFieldAccess,
      },
    },
  ],
};
