import type { Field, FieldAccess } from "payload";

/** Workflow fields change only through booking actions and verified payment events. */
export const systemOnly: { create: FieldAccess; update: FieldAccess } = {
  create: () => false,
  update: () => false,
};

export const readOnlyAdmin = { readOnly: true } as const;

export const demoFlag: Field = {
  name: "isDemo",
  type: "checkbox",
  label: "Demo record",
  defaultValue: false,
  access: systemOnly,
  admin: {
    position: "sidebar",
    readOnly: true,
    description: "Created for testing. Removed by the demo reset.",
  },
};

export const dateText = (name: string, label: string, extra: Partial<Field> = {}): Field =>
  ({
    name,
    type: "text",
    label,
    admin: { placeholder: "YYYY-MM-DD" },
    validate: (value: unknown) =>
      !value || /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? true : "Use the format YYYY-MM-DD.",
    ...extra,
  }) as Field;

export const timeText = (name: string, label: string, extra: Partial<Field> = {}): Field =>
  ({
    name,
    type: "text",
    label,
    admin: { placeholder: "HH:mm" },
    validate: (value: unknown) =>
      !value || /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value)) ? true : "Use the 24-hour format HH:mm.",
    ...extra,
  }) as Field;
