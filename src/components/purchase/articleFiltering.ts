/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.77.0
 * Created      : 2026-10-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal / Purchase Order & Item Grid Auto-Filtering Engine
 * Capability    : @SmritiCapability("PURCHASE", "ARTICLE_FILTERING")
 */

import type { Product } from "../../types.ts";

/**
 * Extracts explicit GST/Tax rate from an Item Master record or variant without
 * coercing blank/missing values to 0 or applying a silent default (e.g. 5%).
 * Preserves valid 0% tax rates when explicitly configured.
 */
export function extractItemMasterGstRate(record: unknown): number | undefined {
  if (!record || typeof record !== "object") return undefined;
  const candidate = record as Record<string, unknown>;
  const keys = [
    "gstPercentage",
    "gst_percentage",
    "gstRate",
    "gst_rate",
    "taxRate",
    "tax_rate",
    "taxPercent",
    "tax_percent",
  ];
  for (const key of keys) {
    const raw = candidate[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === "string" && raw.trim() === "") continue;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      return parsed;
    }
  }
  return undefined;
}

/**
 * Extracts ONLY a verified Item Master GS1 barcode (`classification_code === "GS1"`
 * or canonical `gs1Barcode` / `gs1_barcode` field).
 * Never falls back to generic `barcode`, `code`, `sku`, `EAN`, or `UNREGISTERED`.
 */
export function extractItemMasterGs1Barcode(record: unknown): string | undefined {
  if (!record || typeof record !== "object") return undefined;
  const candidate = record as Record<string, unknown>;
  for (const key of ["gs1Barcode", "gs1_barcode"]) {
    const raw = candidate[key];
    if (typeof raw === "string" && raw.trim() !== "") {
      return raw.trim();
    }
  }
  const barcodes = candidate.barcodes;
  if (Array.isArray(barcodes)) {
    for (const entry of barcodes) {
      if (!entry || typeof entry !== "object") continue;
      const b = entry as Record<string, unknown>;
      const isActive = b.isActive !== false && b.is_active !== false;
      const cls = String(b.classificationCode ?? b.classification_code ?? "").trim().toUpperCase();
      if (isActive && cls === "GS1" && typeof b.barcode === "string" && b.barcode.trim() !== "") {
        return b.barcode.trim();
      }
    }
  }
  return undefined;
}

export interface ArticleVariantItem {
  id: string;
  code: string;
  barcode: string;
  gs1Barcode?: string;
  name: string;
  article: string;
  color: string;
  size: string;
  costPrice: number;
  mrp: number;
  sellingPrice: number;
  brand?: string;
  category?: string;
  hsnCode?: string;
  gstPercentage?: number;
  unit?: string;
  imageUrl?: string;
  originalProduct: Product;
}

export interface ArticleGroupDetails {
  article: string;
  brand?: string;
  name?: string;
  category?: string;
  hsnCode?: string;
  gstPercentage?: number;
  costPrice?: number;
  mrp?: number;
  unit?: string;
  imageUrl?: string;
  gs1Barcode?: string;
  availableColors: string[];
  colorVariantMap: Record<
    string,
    {
      availableSizes: string[];
      variantsBySize: Record<string, ArticleVariantItem>;
    }
  >;
}

export interface ArticleCatalogIndex {
  articles: string[];
  articleMap: Map<string, ArticleGroupDetails>;
  barcodeMap: Map<string, ArticleVariantItem>;
  skuMap: Map<string, ArticleVariantItem>;
}

export interface ArticleMappingDraft {
  articleNo: string;
  productName: string;
  category: string;
  brand: string;
  hsnCode: string;
  gstRate: string;
  unit: string;
  rate: string;
  mrp: string;
  color: string;
  heelType: string;
  upperMaterial: string;
  outsoleMaterial: string;
  imageUrl: string;
}

export interface ArticleMappingOption {
  article: string;
  label: string;
  values: ArticleMappingDraft;
  fieldOptions: Partial<Record<keyof ArticleMappingDraft, string[]>>;
}

/**
 * Normalizes an article string for robust case-insensitive comparisons.
 */
export function normalizeKey(val?: string | null): string {
  return (val || "").trim().toUpperCase();
}

/**
 * Extracts normalized Article, Color, and Size from a Product entity.
 */
export function extractProductDimensions(p: Product): {
  article: string;
  color: string;
  size: string;
} {
  // 1. Article / Style extraction
  let article = (
    (p as any).styleCode ||
    (p as any).style_code ||
    (p as any).style ||
    (p as any).articleNo ||
    (p as any).article ||
    ""
  ).trim();

  // 2. Color extraction
  let color = ((p as any).color || (p as any).shade || "").trim();

  // 3. Size extraction
  let size = ((p as any).size || "").trim();

  const code = (p.code || "").trim();
  const name = (p.name || "").trim();

  // If article not found in explicit attributes, attempt SKU regex parsing (e.g., CH-13-C-BLACK-38)
  if (!article && code) {
    const parts = code.split("-");
    if (parts.length >= 3) {
      const last = parts[parts.length - 1];
      const secondLast = parts[parts.length - 2];
      if (/^(\d{1,3}|[X|S|M|L]+)$/i.test(last)) {
        if (!size) size = last;
        if (!color) color = secondLast;
        article = parts.slice(0, parts.length - 2).join("-");
      }
    } else if (parts.length === 2 && !size && /^(\d{1,3}|[X|S|M|L]+)$/i.test(parts[1])) {
      size = parts[1];
      article = parts[0];
    } else {
      article = parts[0];
    }
  }

  // If color not found, inspect name (e.g., "TATLD ETHNIC CHAPPAL, BRONZE, 38")
  if (!color && name.includes(",")) {
    const segments = name.split(",").map((s) => s.trim());
    if (segments.length >= 2) {
      color = segments[1];
      if (segments.length >= 3 && !size) {
        size = segments[2];
      }
    }
  }

  // If size not found, check trailing token in name
  if (!size && name) {
    const sizeMatch = name.match(/\b(\d{1,2}|XXL|XL|L|M|S|XS)\b$/i);
    if (sizeMatch) {
      size = sizeMatch[1];
    }
  }

  if (!article) {
    article = code || (name ? name.split(",")[0].trim() : "ITEM");
  }

  return {
    article: article.trim(),
    color: color.trim().toUpperCase() || "STANDARD",
    size: size.trim().toUpperCase(),
  };
}

/**
 * Builds a high-speed indexed Catalog for article-based filtering.
 */
export function buildArticleCatalogIndex(products: Product[]): ArticleCatalogIndex {
  const articleMap = new Map<string, ArticleGroupDetails>();
  const barcodeMap = new Map<string, ArticleVariantItem>();
  const skuMap = new Map<string, ArticleVariantItem>();
  const articleSet = new Set<string>();

  if (!products || products.length === 0) {
    return {
      articles: [],
      articleMap,
      barcodeMap,
      skuMap,
    };
  }

  for (const p of products) {
    if (!p) continue;
    const { article, color, size } = extractProductDimensions(p);
    if (!article) continue;

    const artKey = normalizeKey(article);
    const colKey = normalizeKey(color);
    const szKey = normalizeKey(size);

    articleSet.add(article);

    const costPrice =
      (p as any).costPrice !== undefined
        ? Number((p as any).costPrice)
        : (p as any).cost_price !== undefined
        ? Number((p as any).cost_price)
        : Number(p.price || 0);

    const mrp =
      (p as any).mrp !== undefined
        ? Number((p as any).mrp)
        : (p as any).price !== undefined
        ? Number((p as any).price)
        : costPrice * 1.3;

    const sellingPrice = Number(p.price || mrp);

    const variantItem: ArticleVariantItem = {
      id: p.id,
      code: p.code || "",
      barcode: p.barcode || p.code || "",
      gs1Barcode: extractItemMasterGs1Barcode(p),
      name: p.name || `${article} - ${color} ${size}`.trim(),
      article,
      color,
      size,
      costPrice,
      mrp,
      sellingPrice,
      brand: p.brand || undefined,
      category: p.category || undefined,
      hsnCode: (p as any).hsnCode || (p as any).hsn_code || undefined,
      gstPercentage: extractItemMasterGstRate(p),
      unit: (p as any).unit || "Pair",
      imageUrl: (p as any).primaryImageUrl || (p as any).primary_image_url || undefined,
      originalProduct: p,
    };

    // Index by barcode, secondary active barcodes, and SKU
    if (variantItem.barcode) {
      barcodeMap.set(normalizeKey(variantItem.barcode), variantItem);
    }
    if (Array.isArray(p.barcodes)) {
      for (const b of p.barcodes) {
        if (b && b.barcode && b.isActive !== false && (b as any).is_active !== false) {
          barcodeMap.set(normalizeKey(b.barcode), variantItem);
        }
      }
    }
    if (variantItem.code) {
      skuMap.set(normalizeKey(variantItem.code), variantItem);
    }

    // Index by article
    let artDetails = articleMap.get(artKey);
    if (!artDetails) {
      artDetails = {
        article,
        brand: variantItem.brand,
        name: variantItem.name.split(",")[0].trim(),
        category: variantItem.category,
        hsnCode: variantItem.hsnCode,
        gstPercentage: variantItem.gstPercentage,
        costPrice: variantItem.costPrice,
        mrp: variantItem.mrp,
        unit: variantItem.unit,
        imageUrl: variantItem.imageUrl,
        gs1Barcode: variantItem.gs1Barcode,
        availableColors: [],
        colorVariantMap: {},
      };
      articleMap.set(artKey, artDetails);
    } else {
      if (artDetails.gstPercentage === undefined && variantItem.gstPercentage !== undefined) {
        artDetails.gstPercentage = variantItem.gstPercentage;
      }
      if (artDetails.gs1Barcode === undefined && variantItem.gs1Barcode !== undefined) {
        artDetails.gs1Barcode = variantItem.gs1Barcode;
      }
    }

    // Register color
    if (!artDetails.availableColors.includes(color)) {
      artDetails.availableColors.push(color);
    }

    // Register size within color
    if (!artDetails.colorVariantMap[colKey]) {
      artDetails.colorVariantMap[colKey] = {
        availableSizes: [],
        variantsBySize: {},
      };
    }

    const colGroup = artDetails.colorVariantMap[colKey];
    if (size && !colGroup.availableSizes.includes(size)) {
      colGroup.availableSizes.push(size);
    }
    if (size) {
      colGroup.variantsBySize[szKey] = variantItem;
    }
  }

  // Sort available colors and sizes naturally
  for (const artDetails of articleMap.values()) {
    artDetails.availableColors.sort((a, b) => a.localeCompare(b));
    for (const colGroup of Object.values(artDetails.colorVariantMap)) {
      colGroup.availableSizes.sort((a, b) => {
        const numA = parseFloat(a);
        const numB = parseFloat(b);
        if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
        return a.localeCompare(b);
      });
    }
  }

  const sortedArticles = Array.from(articleSet).sort((a, b) => a.localeCompare(b));

  return {
    articles: sortedArticles,
    articleMap,
    barcodeMap,
    skuMap,
  };
}

/**
 * Returns all available Articles matching a search query.
 */
export function getAvailableArticles(
  index: ArticleCatalogIndex,
  query: string = ""
): string[] {
  if (!index || !index.articles) return [];
  if (!query || !query.trim()) return index.articles;
  const q = normalizeKey(query);
  return index.articles.filter((art) => normalizeKey(art).includes(q));
}

/**
 * Returns ONLY colors available for the selected Article.
 * If the article is not found, returns an empty array.
 */
export function getAvailableColorsForArticle(
  index: ArticleCatalogIndex,
  article: string
): string[] {
  if (!index || !article) return [];
  const artKey = normalizeKey(article);
  const details = index.articleMap.get(artKey);
  return details ? details.availableColors : [];
}

/**
 * Returns ONLY sizes available for the selected Article and Color.
 * If article or color is not found, returns an empty array.
 */
export function getAvailableSizesForArticleAndColor(
  index: ArticleCatalogIndex,
  article: string,
  color: string
): string[] {
  if (!index || !article || !color) return [];
  const artKey = normalizeKey(article);
  const colKey = normalizeKey(color);
  const details = index.articleMap.get(artKey);
  if (!details) return [];
  const colGroup = details.colorVariantMap[colKey];
  return colGroup ? colGroup.availableSizes : [];
}

/**
 * Resolves the exact variant product for an Article, Color, and Size.
 */
export function resolveVariantFromIndex(
  index: ArticleCatalogIndex,
  article: string,
  color: string,
  size: string
): ArticleVariantItem | undefined {
  if (!index || !article || !color || !size) return undefined;
  const artKey = normalizeKey(article);
  const colKey = normalizeKey(color);
  const szKey = normalizeKey(size);

  const details = index.articleMap.get(artKey);
  if (!details) return undefined;
  const colGroup = details.colorVariantMap[colKey];
  if (!colGroup) return undefined;
  return colGroup.variantsBySize[szKey];
}

/**
 * Fast reverse-resolution: Given a Barcode or SKU, resolves the exact Article, Color, Size, and Details.
 */
export function resolveByBarcodeOrSkuFromIndex(
  index: ArticleCatalogIndex,
  barcodeOrSku: string
): ArticleVariantItem | undefined {
  if (!index || !barcodeOrSku) return undefined;
  const key = normalizeKey(barcodeOrSku);
  return index.barcodeMap.get(key) || index.skuMap.get(key);
}

/**
 * Gets high-level summary metadata for an Article (brand, category, default rates, image).
 */
export function getArticleSummaryFromIndex(
  index: ArticleCatalogIndex,
  article: string
): ArticleGroupDetails | undefined {
  if (!index || !article) return undefined;
  return index.articleMap.get(normalizeKey(article));
}

export function getArticleDisplayLabelFromIndex(
  index: ArticleCatalogIndex,
  article: string
): string {
  const name = getArticleSummaryFromIndex(index, article)?.name?.trim();
  return name ? `${name} · ${article}` : article;
}

export function recommendArticleUom(
  category: string,
  productName: string,
  sizeValues: string[] = []
): string {
  const categoryKey = normalizeKey(category);
  const nameKey = normalizeKey(productName);
  if (
    categoryKey.includes("FOOTWEAR") ||
    /\b(CHAPPALS?|SAND(?:AL|LE)S?|SHOES?|SLIPPERS?|BOOTS?|FOOTWEAR)\b/.test(nameKey)
  ) {
    return "Pair";
  }
  if (
    categoryKey.includes("APPAREL") ||
    categoryKey.includes("CLOTHING") ||
    /\b(APPAREL|CLOTHING|GARMENT|SHIRT|TROUSER|DRESS)\b/.test(nameKey)
  ) {
    return "Pcs";
  }
  if (sizeValues.length && sizeValues.every(size => /^[A-Z]+$/i.test(size.trim()))) {
    return "Pcs";
  }
  if (sizeValues.some(size => /^(?:[2-9]|1[0-5]|2[0-9]|3[0-9]|4[0-9]|50)$/.test(size.trim()))) {
    return "Pair";
  }
  return "";
}

export function recommendArticleCategory(productName: string, hsnCode = ""): string {
  const hsn = hsnCode.replace(/\D/g, "");
  if (hsn.length >= 4 && hsn.startsWith("64")) return "Footwear";
  if (hsn.length >= 4 && /^(61|62|63)/.test(hsn)) return "Apparel";
  const nameKey = normalizeKey(productName);
  if (/\b(CHAPPALS?|SAND(?:AL|LE)S?|SHOES?|SLIPPERS?|BOOTS?|FOOTWEAR)\b/.test(nameKey)) return "Footwear";
  if (/\b(APPAREL|CLOTHING|GARMENT|SHIRT|TROUSER|DRESS)\b/.test(nameKey)) return "Apparel";
  return "";
}

export function recommendArticleGstRate(
  hsnCode: string,
  category: string,
  productName: string,
  mrp: string | number,
  hsnMasterRate?: number
): number | undefined {
  const effectiveCategory = category || recommendArticleCategory(productName, hsnCode);
  const categoryKey = normalizeKey(effectiveCategory);
  const isPriceTiered = categoryKey.includes("FOOTWEAR") ||
    categoryKey.includes("APPAREL") ||
    categoryKey.includes("CLOTHING");
  const mrpValue = Number(mrp);
  if (isPriceTiered && Number.isFinite(mrpValue) && mrpValue > 0) {
    return mrpValue <= 2500 ? 5 : 18;
  }
  return hsnMasterRate;
}

export function getArticleMappingOptions(
  index: ArticleCatalogIndex,
  productName = ""
): ArticleMappingOption[] {
  const query = normalizeKey(productName);

  return index.articles.flatMap(article => {
    const summary = getArticleSummaryFromIndex(index, article);
    if (!summary?.name || (
      query &&
      !normalizeKey(summary.name).includes(query) &&
      !normalizeKey(article).includes(query)
    )) return [];

    const firstColor = summary.availableColors[0] || "";
    const colorGroup = summary.colorVariantMap[normalizeKey(firstColor)];
    const firstSize = colorGroup?.availableSizes[0] || "";
    const firstVariant = firstSize
      ? colorGroup?.variantsBySize[normalizeKey(firstSize)]
      : undefined;
    const variants = Object.values(summary.colorVariantMap)
      .flatMap(group => Object.values(group.variantsBySize));
    const products = variants.map(variant =>
      variant.originalProduct as Product & Record<string, unknown>
    );
    const valuesFor = (read: (product: Product & Record<string, unknown>) => unknown) => {
      const unique = new Map<string, string>();
      for (const product of products) {
        const value = read(product);
        const text = value == null ? "" : String(value).trim();
        if (text) unique.set(normalizeKey(text), text);
      }
      return [...unique.values()].sort((a, b) => a.localeCompare(b));
    };
    const attributeValues = (...keys: string[]) => valuesFor(product => {
      const direct = keys
        .map(key => product[key])
        .find(value => typeof value === "string" && value.trim());
      if (direct) return direct;
      const attributes = product.attributes || {};
      const entry = Object.entries(attributes).find(([key, value]) =>
        keys.some(candidate => normalizeKey(key).includes(normalizeKey(candidate))) &&
        typeof value === "string" && value.trim()
      );
      return entry?.[1];
    });
    const firstAttributeValue = (...keys: string[]) => attributeValues(...keys)[0] || "";

    return [{
      article: summary.article,
      label: `${summary.name} · ${summary.article}`,
      values: {
        articleNo: summary.article,
        productName: summary.name,
        category: summary.category || "",
        brand: summary.brand || "",
        hsnCode: summary.hsnCode || "",
        gstRate: summary.gstPercentage == null ? "" : String(summary.gstPercentage),
        unit: summary.unit || "Pair",
        rate: summary.costPrice == null ? "" : String(summary.costPrice),
        mrp: summary.mrp == null ? "" : String(summary.mrp),
        color: firstColor,
        heelType: firstAttributeValue("heelType", "heel_type", "heel"),
        upperMaterial: firstAttributeValue("upperMaterial", "upper_material", "upper"),
        outsoleMaterial: firstAttributeValue("outsoleMaterial", "outsole_material", "outsole"),
        imageUrl: summary.imageUrl || "",
      },
      fieldOptions: {
        articleNo: [summary.article],
        productName: [summary.name],
        category: valuesFor(product => product.category),
        brand: valuesFor(product => product.brand),
        hsnCode: valuesFor(product => product.hsnCode || product.hsn_code),
        gstRate: valuesFor(product => extractItemMasterGstRate(product)),
        unit: valuesFor(product => product.unit || product.uom),
        rate: valuesFor(product => product.costPrice ?? product.cost_price),
        mrp: valuesFor(product => product.mrp),
        color: summary.availableColors,
        heelType: attributeValues("heelType", "heel_type", "heel"),
        upperMaterial: attributeValues("upperMaterial", "upper_material", "upper"),
        outsoleMaterial: attributeValues("outsoleMaterial", "outsole_material", "outsole"),
        imageUrl: valuesFor(product =>
          product.primaryImageUrl || product.primary_image_url || product.image_url
        ),
      },
    }];
  }).sort((a, b) => {
    const aExact = normalizeKey(a.values.productName) === query ? 0 : 1;
    const bExact = normalizeKey(b.values.productName) === query ? 0 : 1;
    return aExact - bExact || a.label.localeCompare(b.label);
  });
}

export interface SizeBarcodeEntry {
  color: string;
  size: string;
  sku: string;
  gs1Barcode?: string;
  otherBarcodes: Array<{ barcode: string; classificationCode: string }>;
}

export interface ArticleColorBarcodeSummary {
  entries: SizeBarcodeEntry[];
  gs1Count: number;
  totalVariants: number;
  singleGs1Barcode?: string;
}

/**
 * Collects all size-level GS1 (and reference non-GS1) barcodes for an Article + Color
 * from the indexed catalog. Never promotes non-GS1 barcodes into `gs1Barcode`.
 */
export function getBarcodesForArticleColor(
  index: ArticleCatalogIndex,
  articleRaw: string,
  shadeRaw: string,
  fallbackGs1?: string
): ArticleColorBarcodeSummary {
  const article = (articleRaw || "").trim();
  const shade = (shadeRaw || "").trim();
  const details = article && index ? index.articleMap.get(normalizeKey(article)) : undefined;

  const entries: SizeBarcodeEntry[] = [];
  if (details) {
    const colorKeys = shade
      ? (details.colorVariantMap[normalizeKey(shade)] ? [normalizeKey(shade)] : [])
      : details.availableColors.map((c) => normalizeKey(c));

    for (const cKey of colorKeys) {
      const colGroup = details.colorVariantMap[cKey];
      if (!colGroup) continue;
      for (const sz of colGroup.availableSizes) {
        const variant = colGroup.variantsBySize[normalizeKey(sz)];
        if (!variant) continue;
        const gs1 = (variant.gs1Barcode || extractItemMasterGs1Barcode(variant.originalProduct) || "").trim() || undefined;
        const seenOther = new Set<string>();
        const otherBarcodes: Array<{ barcode: string; classificationCode: string }> = [];
        const rawBarcodes = (variant.originalProduct as any)?.barcodes;
        if (Array.isArray(rawBarcodes)) {
          for (const b of rawBarcodes) {
            if (!b || typeof b !== "object") continue;
            const isActive = b.isActive !== false && b.is_active !== false;
            const cls = String(b.classificationCode ?? b.classification_code ?? "UNREGISTERED").trim().toUpperCase() || "UNREGISTERED";
            const codeVal = typeof b.barcode === "string" ? b.barcode.trim() : "";
            if (!isActive || !codeVal || cls === "GS1") continue;
            const dedupKey = `${cls}:${codeVal.toUpperCase()}`;
            if (!seenOther.has(dedupKey)) {
              seenOther.add(dedupKey);
              otherBarcodes.push({ barcode: codeVal, classificationCode: cls });
            }
          }
        }
        entries.push({
          color: variant.color,
          size: variant.size || sz,
          sku: variant.code,
          gs1Barcode: gs1,
          otherBarcodes,
        });
      }
    }
  }

  const trimmedFallback = (fallbackGs1 || "").trim() || undefined;
  if (entries.length === 0 && trimmedFallback) {
    entries.push({
      color: shade,
      size: "",
      sku: "",
      gs1Barcode: trimmedFallback,
      otherBarcodes: [],
    });
  }

  const gs1Count = entries.filter((e) => Boolean(e.gs1Barcode)).length;
  const singleGs1Barcode = entries.length === 1 ? entries[0].gs1Barcode : undefined;

  return {
    entries,
    gs1Count,
    totalVariants: entries.length,
    singleGs1Barcode,
  };
}
