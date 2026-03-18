import { SUPPORTED_LOCALES, type Locale } from "../types/locales";

const isLocaleObject = (value: unknown): value is Record<Locale, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const keys = Object.keys(value);
  return SUPPORTED_LOCALES.every((locale) => keys.includes(locale));
};

export const projectDocumentToLocale = (
  value: unknown,
  locale: Locale,
): unknown => {
  if (Array.isArray(value)) {
    return value.map((entry) => projectDocumentToLocale(entry, locale));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  if (isLocaleObject(value)) {
    return value[locale];
  }

  const objectValue = value as Record<string, unknown>;
  const projected: Record<string, unknown> = {};

  for (const [key, nestedValue] of Object.entries(objectValue)) {
    projected[key] = projectDocumentToLocale(nestedValue, locale);
  }

  return projected;
};
