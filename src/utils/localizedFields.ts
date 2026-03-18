import type { Field } from "payload";
import { SUPPORTED_LOCALES } from "../types/locales";

type FieldType = "text" | "textarea" | "richText";

export const createLocalizedFieldGroup = (
  name: string,
  label: string,
  type: FieldType,
  required = true,
): Field => ({
  name,
  type: "group",
  required,
  fields: SUPPORTED_LOCALES.map((locale) => ({
    name: locale,
    type,
    required,
  })) as Field[],
});

export const isLocalizedValueComplete = (value: unknown): boolean => {
  if (!value || typeof value !== "object") {
    return false;
  }

  const localizedValue = value as Record<string, unknown>;

  return SUPPORTED_LOCALES.every((locale) => {
    const raw = localizedValue[locale];

    if (Array.isArray(raw)) {
      return raw.length > 0;
    }

    if (raw && typeof raw === "object") {
      return true;
    }

    return typeof raw === "string" && raw.trim().length > 0;
  });
};
