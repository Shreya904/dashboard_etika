export const triggerRevalidation = async (
  event: "published" | "unpublished",
  collection: string,
  slug?: string,
) => {
  const url = process.env.REVALIDATE_WEBHOOK_URL;
  if (!url) {
    return;
  }

  const secret = process.env.REVALIDATE_WEBHOOK_SECRET || "";

  await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-revalidate-secret": secret,
    },
    body: JSON.stringify({
      event,
      collection,
      slug,
      timestamp: new Date().toISOString(),
    }),
  });
};
