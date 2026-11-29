import { apiFetchV1 } from "../../lib/apiFetchV1.ts";

export interface ArticleCreationProfile {
  id: string;
  name: string;
  description?: string | null;
  product_name?: string | null;
  category?: string | null;
  brand?: string | null;
  hsn_code?: string | null;
  gst_rate?: number | string | null;
  tax_category?: string | null;
  uom?: string | null;
  size_scale_key?: string | null;
  size_values?: string[];
  heel_type?: string | null;
  upper_material?: string | null;
  outsole_material?: string | null;
  specifications?: Record<string, unknown>;
  mrp_markup_percent?: number | string | null;
  mrp_margin_basis?: "markup_on_cost" | "gross_margin_on_sale";
  mrp_rounding?: "none" | "nearest_1" | "nearest_10" | "ending_99";
  is_default: boolean;
}

export type ArticleCreationProfileInput = Omit<ArticleCreationProfile, "id" | "name" | "is_default">;

export function calculateProfileMrp(
  cost: number,
  percent: number,
  basis: ArticleCreationProfile["mrp_margin_basis"] = "markup_on_cost",
  rounding: NonNullable<ArticleCreationProfile["mrp_rounding"]> = "none"
): number | undefined {
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(percent) || percent < 0) return undefined;
  if (basis === "gross_margin_on_sale" && percent >= 100) return undefined;
  const raw = basis === "gross_margin_on_sale"
    ? cost / (1 - percent / 100)
    : cost * (1 + percent / 100);
  const rounded = rounding === "nearest_10"
    ? Math.round(raw / 10) * 10
    : rounding === "nearest_1"
      ? Math.round(raw)
      : raw;
  return rounding === "ending_99" ? Math.ceil(rounded / 100) * 100 - 1 : rounded;
}

export async function fetchArticleCreationProfiles(): Promise<ArticleCreationProfile[]> {
  return apiFetchV1("/article-profiles");
}

export async function saveArticleCreationProfile(
  name: string,
  isDefault: boolean,
  values: ArticleCreationProfileInput
): Promise<ArticleCreationProfile> {
  return apiFetchV1("/article-profiles", {
    method: "POST",
    body: JSON.stringify({ ...values, name, is_default: isDefault }),
  });
}
