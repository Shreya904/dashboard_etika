const CMS_BASE_URL = process.env.CMS_BASE_URL || "http://localhost:3000";

export const cmsFetch = async <T>(
  path: string,
  init?: RequestInit,
): Promise<T> => {
  const response = await fetch(`${CMS_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`CMS request failed (${response.status}): ${body}`);
  }

  return (await response.json()) as T;
};
