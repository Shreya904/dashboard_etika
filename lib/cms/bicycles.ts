import { cmsFetch } from "./client";

type Locale = "es" | "en" | "ca";

type BicycleResult = Record<string, unknown>;

type BicycleListResult = {
  docs: BicycleResult[];
  totalDocs: number;
};

export const getBicycleBySlug = async (
  locale: Locale,
  slug: string,
): Promise<BicycleResult> => {
  const query = new URLSearchParams({
    locale,
    slug,
    status: "published",
  });

  return cmsFetch<BicycleResult>(`/bicycles?${query.toString()}`);
};

export const listPublishedBicycles = async (
  locale: Locale,
): Promise<BicycleListResult> => {
  const query = new URLSearchParams({
    locale,
    status: "published",
    sort: "order",
  });

  return cmsFetch<BicycleListResult>(`/bicycles?${query.toString()}`);
};
