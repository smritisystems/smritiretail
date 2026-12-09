/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability("PURCHASE", "PO_SIZEWISE_ENTRY")
 */

import type { Product } from "../../types.ts";
import type { ParsedGridRow, GridImportMode } from "../../services/gridInput/types.ts";
import { resolveFootwearAttributes } from "./POPrintPreviewModal.tsx";
import { extractItemMasterGs1Barcode } from "./articleFiltering.ts";

export const DEFAULT_SIZEWISE_SIZES = ["S", "M", "L", "XL", "XXL"];

export const SIZE_SCALE_PRESETS: Record<string, { label: string; category: string; sizes: string[] }> = {
  APPAREL_ALPHA: {
    label: "Apparel (S - XXL)",
    category: "Apparel",
    sizes: ["S", "M", "L", "XL", "XXL"],
  },
  FOOTWEAR_EU: {
    label: "Footwear EU (36 - 44)",
    category: "Footwear",
    sizes: ["36", "37", "38", "39", "40", "41", "42", "43", "44"],
  },
  FOOTWEAR_UK: {
    label: "Footwear UK (6 - 11)",
    category: "Footwear",
    sizes: ["6", "7", "8", "9", "10", "11"],
  },
};

/** Footwear statutory GST rate: 5% for purchase/sale rate <= 2500, 18% for > 2500 */
export const getFootwearGstRate = (rate: number): number => (rate <= 2500 ? 5 : 18);

/** True when a PO row/item has no valid numeric GST/Tax rate configured. */
export const isTaxRateMissing = (taxPercent: unknown): boolean => {
  if (taxPercent === undefined || taxPercent === null) return true;
  if (typeof taxPercent === "string" && taxPercent.trim() === "") return true;
  return !Number.isFinite(Number(taxPercent));
};

export function getNextMatrixFocusTarget(params: {
  key: string;
  rowIdx: number;
  sizeIdx: number;
  sizes: string[];
  rowCount: number;
  fieldType: "qty" | "rate";
}): string | null {
  const { key, rowIdx, sizeIdx, sizes, rowCount, fieldType } = params;
  if (!sizes.length) return null;
  if (key === "ArrowRight" || (key === "Enter" && fieldType === "qty")) {
    if (sizeIdx + 1 < sizes.length) {
      return `sw-${fieldType}-${rowIdx}-${sizes[sizeIdx + 1]}`;
    }
    if (fieldType === "qty") {
      return `sw-rate-${rowIdx}-${sizes[0]}`;
    }
    if (rowIdx + 1 < rowCount) {
      return `sw-qty-${rowIdx + 1}-${sizes[0]}`;
    }
  } else if (key === "ArrowLeft") {
    if (sizeIdx - 1 >= 0) {
      return `sw-${fieldType}-${rowIdx}-${sizes[sizeIdx - 1]}`;
    }
  } else if (key === "ArrowDown") {
    if (fieldType === "qty") {
      return `sw-rate-${rowIdx}-${sizes[sizeIdx]}`;
    }
    if (rowIdx + 1 < rowCount) {
      return `sw-qty-${rowIdx + 1}-${sizes[sizeIdx]}`;
    }
  } else if (key === "ArrowUp") {
    if (fieldType === "rate") {
      return `sw-qty-${rowIdx}-${sizes[sizeIdx]}`;
    }
    if (rowIdx - 1 >= 0) {
      return `sw-rate-${rowIdx - 1}-${sizes[sizeIdx]}`;
    }
  }
  return null;
}

export const isFootwearCatalogItem = (
  info?: {
    category?: string;
    unit?: string;
    product?: string;
    name?: string;
    department?: string;
    scaleKey?: string;
    originalProduct?: any;
  }
): boolean => {
  const cat = (info?.category || info?.originalProduct?.category || "").toLowerCase();
  const unit = (info?.unit || info?.originalProduct?.unit || "").toLowerCase();
  const name = (info?.product || info?.name || info?.originalProduct?.name || "").toLowerCase();
  const dept = (info?.department || "").toLowerCase();
  const scaleKey = info?.scaleKey || "";
  return (
    cat === "footwear" ||
    unit === "pair" ||
    dept === "footwear" ||
    scaleKey.startsWith("FOOTWEAR") ||
    /shoe|sneaker|slip-?on|sandal|boot|footwear|heel|loafer|chappal|flip.?flop|clog|moccasin|derby|oxford|slide/i.test(name) ||
    /shoe|sneaker|sandal|boot|footwear|slipper|chappal/i.test(cat)
  );
};

export interface SizewisePOHeader {
  documentType: string;
  prefix: string;
  orderNumber: string;
  orderDate: string;
  supplierId: string;
  supplierName: string;
  deliveryDate: string;
  leadTimeDays: number;
  deliveryLocation: string;
  warehouseId?: string;
  commonTaxPercent: number;
  freightAmount: number;
  otherCharges: number;
  paymentTerms: string;
  freightCharges: string;
  deliveryTerms?: string;
  currency: string;
  buyer: string;
  department: string;
  supplierReference: string;
  specialInstructions: string;
  remarks: string;
  internalNotes: string;
  priceList: string;
  businessTerms?: string;
}

export interface SizewisePOLine {
  id: string;
  sNo: number;
  itemCode: string;
  articleNo?: string;
  barcode?: string;
  gs1Barcode?: string;
  product: string;
  brand: string;
  style: string;
  shade: string;
  unit: string;
  sizeQuantities: Record<string, number>;
  sizeRates?: Record<string, number>;
  totalQty: number;
  rate: number;
  stockOnHand: number;
  taxPercent?: number;
  netValue: number;
  deliveryDate: string;
  originalProduct?: Product;
  isNewArticle?: boolean;
  provisionalCategory?: string;
  provisionalHsnCode?: string;
  provisionalMrp?: number;
  provisionalMrpMarkupPercent?: number;
  provisionalMrpMarginBasis?: "markup_on_cost" | "gross_margin_on_sale";
  provisionalMrpRounding?: "none" | "nearest_1" | "nearest_10" | "ending_99";
  provisionalSize?: string;
  imageUrl?: string;
  heelType?: string;
  upperMaterial?: string;
  outsoleMaterial?: string;
}

/**
 * Grouped presentation model representing a single aggregated row per unique
 * Article No. + Color/Shade combination for live Purchase Studio grids.
 */
export interface GroupedSizewiseDisplayRow {
  id?: string;
  groupKey: string;
  sNo: number;
  articleNo: string;
  style: string;
  shade: string;
  itemCode: string;
  barcode?: string;
  gs1Barcode?: string;
  product: string;
  brand: string;
  unit: string;
  rate: number;
  provisionalMrp?: number;
  taxPercent?: number;
  deliveryDate: string;
  stockOnHand: number;
  imageUrl?: string;
  originalProduct?: Product;
  isNewArticle?: boolean;
  sizeQuantities: Record<string, number>;
  sizeRates?: Record<string, number>;
  totalQty: number;
  netValue: number;
  sizeToLineIndex: Record<string, number>;
  memberLineIndices: number[];
  primaryLineIndex: number;
  heelType?: string;
  upperMaterial?: string;
  outsoleMaterial?: string;
}

export function computeSizewiseLineNetValue(
  sizeQuantities: Record<string, number> = {},
  sizeRates: Record<string, number> | undefined,
  defaultRate: number = 0,
  sizes: string[] = []
): number {
  const keys = sizes.length > 0 ? sizes : Object.keys(sizeQuantities);
  if (keys.length === 0) return 0;
  return keys.reduce((sum, sz) => {
    const q = Number(sizeQuantities[sz]) || 0;
    if (q <= 0) return sum;
    const explicit = sizeRates?.[sz];
    const unitRate = explicit !== undefined && Number.isFinite(explicit) && explicit > 0 ? explicit : (Number(defaultRate) || 0);
    return sum + q * unitRate;
  }, 0);
}

/**
 * Pure function: Groups canonical SizewisePOLine items by Article + Color
 * while strictly preserving underlying variant records and mapping size cells
 * back to their origin lines.
 */
export function buildGroupedSizewiseLines(
  lines: SizewisePOLine[] = [],
  sizes: string[] = [],
  defaultTaxPercent?: number
): GroupedSizewiseDisplayRow[] {
  if (!Array.isArray(lines) || lines.length === 0) return [];

  const groupMap = new Map<string, GroupedSizewiseDisplayRow>();

  lines.forEach((line, idx) => {
    const art = (line.articleNo || line.style || "").trim() || (line.itemCode || "").trim();
    const col = (line.shade || "").trim();

    const isBlank = !art && !col && !line.itemCode?.trim() && (!line.totalQty || line.totalQty === 0);
    const groupKey = isBlank ? `__blank_${line.id || idx}` : `${art.toUpperCase()}:::${col.toUpperCase()}`;

    const fwAttrs = resolveFootwearAttributes(line);
    const resolvedHeel = line.heelType || (fwAttrs.heels !== "—" ? fwAttrs.heels : undefined);
    const resolvedUpper = line.upperMaterial || (fwAttrs.upperMaterial !== "—" ? fwAttrs.upperMaterial : undefined);
    const resolvedOutsole = line.outsoleMaterial || (fwAttrs.outsole !== "—" ? fwAttrs.outsole : undefined);

    if (!groupMap.has(groupKey)) {
      const initialSizeQtys: Record<string, number> = {};
      const initialSizeRates: Record<string, number> = {};
      const sizeToLineIndex: Record<string, number> = {};
      sizes.forEach(sz => {
        const q = Number(line.sizeQuantities?.[sz]) || 0;
        initialSizeQtys[sz] = q;
        const explicitRate = line.sizeRates?.[sz];
        if (explicitRate !== undefined && explicitRate > 0) {
          initialSizeRates[sz] = explicitRate;
        } else if (q > 0 && line.rate > 0) {
          initialSizeRates[sz] = line.rate;
        }
        sizeToLineIndex[sz] = idx;
      });

      groupMap.set(groupKey, {
        id: line.id || groupKey,
        groupKey,
        sNo: groupMap.size + 1,
        articleNo: art || line.articleNo || line.itemCode || "",
        style: art || line.style || line.articleNo || line.itemCode || "",
        shade: col || line.shade || "",
        itemCode: line.itemCode || "",
        barcode: line.barcode || "",
        gs1Barcode: line.gs1Barcode || "",
        product: line.product || "",
        brand: line.brand || "",
        unit: line.unit || "Pair",
        rate: line.rate || 0,
        provisionalMrp: line.provisionalMrp,
        taxPercent: line.taxPercent !== undefined ? line.taxPercent : defaultTaxPercent,
        deliveryDate: line.deliveryDate || "",
        stockOnHand: Number(line.stockOnHand || 0),
        imageUrl: line.imageUrl || "",
        originalProduct: line.originalProduct,
        isNewArticle: line.isNewArticle,
        heelType: resolvedHeel,
        upperMaterial: resolvedUpper,
        outsoleMaterial: resolvedOutsole,
        sizeQuantities: initialSizeQtys,
        sizeRates: initialSizeRates,
        totalQty: 0,
        netValue: 0,
        sizeToLineIndex,
        memberLineIndices: [idx],
        primaryLineIndex: idx,
      });
    } else {
      const existing = groupMap.get(groupKey)!;
      existing.memberLineIndices.push(idx);

      sizes.forEach(sz => {
        const q = Number(line.sizeQuantities?.[sz]) || 0;
        if (q > 0) {
          existing.sizeQuantities[sz] = (existing.sizeQuantities[sz] || 0) + q;
          existing.sizeToLineIndex[sz] = idx;
          const r = line.sizeRates?.[sz] ?? line.rate;
          if (r && r > 0) {
            existing.sizeRates = existing.sizeRates || {};
            existing.sizeRates[sz] = r;
          }
        } else if (existing.sizeToLineIndex[sz] === undefined) {
          existing.sizeToLineIndex[sz] = idx;
          if (line.sizeRates?.[sz] && line.sizeRates[sz] > 0) {
            existing.sizeRates = existing.sizeRates || {};
            existing.sizeRates[sz] = line.sizeRates[sz];
          }
        }
      });

      existing.stockOnHand = Math.max(existing.stockOnHand, Number(line.stockOnHand || 0));
      if (!existing.imageUrl && line.imageUrl) existing.imageUrl = line.imageUrl;
      if (!existing.brand && line.brand) existing.brand = line.brand;
      if (!existing.unit && line.unit) existing.unit = line.unit;
      if ((!existing.rate || existing.rate === 0) && line.rate) existing.rate = line.rate;
      if (!existing.provisionalMrp && line.provisionalMrp) existing.provisionalMrp = line.provisionalMrp;
      if (!existing.barcode && line.barcode) existing.barcode = line.barcode;
      if (!existing.gs1Barcode && line.gs1Barcode) existing.gs1Barcode = line.gs1Barcode;
      if (!existing.product && line.product) existing.product = line.product;
      if (!existing.originalProduct && line.originalProduct) existing.originalProduct = line.originalProduct;
      existing.isNewArticle = existing.isNewArticle || line.isNewArticle;
      if (!existing.heelType && resolvedHeel) existing.heelType = resolvedHeel;
      if (!existing.upperMaterial && resolvedUpper) existing.upperMaterial = resolvedUpper;
      if (!existing.outsoleMaterial && resolvedOutsole) existing.outsoleMaterial = resolvedOutsole;
      if (isTaxRateMissing(existing.taxPercent) && !isTaxRateMissing(line.taxPercent)) {
        existing.taxPercent = line.taxPercent;
      }
    }
  });

  const result = Array.from(groupMap.values());
  result.forEach((group, idx) => {
    group.sNo = idx + 1;
    const tQty = sizes.reduce((sum, sz) => sum + (group.sizeQuantities[sz] || 0), 0);
    group.totalQty = tQty;
    group.netValue = computeSizewiseLineNetValue(group.sizeQuantities, group.sizeRates, group.rate, sizes);
  });

  return result;
}

export const addDaysToDate = (dateStr: string, days: number): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !Number.isFinite(days)) return "";
  const [yearPart, monthPart, dayPart] = dateStr.split("-").map(Number);
  const d = new Date(Date.UTC(yearPart, monthPart - 1, dayPart + days));
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const calculateLeadTimeDays = (orderDate: string, deliveryDate: string): number => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(orderDate) || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) return 0;
  const order = Date.parse(`${orderDate}T00:00:00Z`);
  const delivery = Date.parse(`${deliveryDate}T00:00:00Z`);
  if (!Number.isFinite(order) || !Number.isFinite(delivery)) return 0;
  return Math.max(0, Math.round((delivery - order) / 86400000));
};

export const buildBlankLine = (
  idx: number,
  sizes: string[],
  deliveryDate: string,
  taxPercent?: number,
  imageUrl?: string
): SizewisePOLine => ({
  id: `sw-line-${idx + 1}`,
  sNo: idx + 1,
  itemCode: "",
  articleNo: "",
  barcode: "",
  product: "",
  brand: "",
  style: "",
  shade: "",
  unit: "Pcs",
  sizeQuantities: sizes.reduce<Record<string, number>>((acc, sz) => { acc[sz] = 0; return acc; }, {}),
  totalQty: 0,
  rate: 0,
  stockOnHand: 0,
  taxPercent,
  netValue: 0,
  deliveryDate,
  imageUrl: imageUrl || "",
});

export const SHADE_COLOR_MAP: Record<string, string> = {
  tan: "#78350f",
  brown: "#451a03",
  black: "#1c1917",
  camel: "#d97706",
  navy: "#1e3a8a",
  blue: "#2563eb",
  olive: "#3f6212",
  green: "#15803d",
  "l-green": "#86efac",
  "l-blue": "#93c5fd",
  cream: "#fef3c7",
  cherry: "#881337",
  burgundy: "#701a75",
  maroon: "#831843",
  red: "#dc2626",
  white: "#f8fafc",
  grey: "#64748b",
  gray: "#64748b",
  charcoal: "#334155",
  beige: "#d4d4d8",
  khaki: "#a1a1aa",
  yellow: "#eab308",
  mustard: "#ca8a04",
  orange: "#ea580c",
  pink: "#ec4899",
  gold: "#eab308",
  silver: "#94a3b8",
};

export const COLOR_SWATCHES = [
  { name: "Cream", hex: "#fef3c7" },
  { name: "Tan", hex: "#78350f" },
  { name: "Brown", hex: "#451a03" },
  { name: "Black", hex: "#1c1917" },
  { name: "Camel", hex: "#d97706" },
  { name: "Navy", hex: "#1e3a8a" },
  { name: "Olive", hex: "#3f6212" },
  { name: "Cherry", hex: "#881337" },
  { name: "White", hex: "#f1f5f9" },
];

export const COMMON_RETAIL_COLORS = [
  "BLACK",
  "CREAM",
  "WHITE",
  "BROWN",
  "TAN",
  "BEIGE",
  "NAVY",
  "BLUE",
  "RED",
  "MAROON",
  "GREEN",
  "OLIVE",
  "L-GREEN",
  "L-BLUE",
  "GREY",
  "GRAY",
  "YELLOW",
  "ORANGE",
  "PINK",
  "PURPLE",
  "GOLD",
  "SILVER",
  "CAMEL",
  "KHAKI",
  "CHARCOAL",
  "MULTI",
];

export function extractArticleAndColor(
  code: string = "",
  name: string = "",
  explicitStyle?: string,
  explicitColor?: string
): { article: string; color: string } {
  let article = (explicitStyle || "").trim();
  let color = (explicitColor || "").trim();

  if (article && color) {
    return { article, color };
  }

  const cleanCode = code.trim();
  if (cleanCode) {
    const upperCode = cleanCode.toUpperCase();
    for (const c of COMMON_RETAIL_COLORS) {
      const escapedC = c.replace("-", "\\-");
      const regex = new RegExp(`^(.*?)-(${escapedC})(?:-([A-Za-z0-9]+))?$`, "i");
      const match = upperCode.match(regex);
      if (match) {
        if (!article) article = match[1];
        if (!color) color = match[2];
        return { article, color };
      }
    }

    const parts = cleanCode.split("-");
    if (parts.length >= 3) {
      const last = parts[parts.length - 1];
      const secondLast = parts[parts.length - 2];
      if (/^(\d{1,3}|[X|S|M|L]+)$/i.test(last)) {
        if (!color) color = secondLast;
        if (!article) article = parts.slice(0, parts.length - 2).join("-");
        return { article, color };
      }
    }
  }

  if (!color && name) {
    const upperName = name.toUpperCase();
    for (const c of COMMON_RETAIL_COLORS) {
      if (upperName.includes(c)) {
        color = c;
        break;
      }
    }
  }

  if (!article) {
    const strippedCode = cleanCode.replace(/-([A-Za-z0-9]+)$/, "");
    article = strippedCode || cleanCode || (name ? name.split(",")[0].trim() : "Article");
  }

  return { article, color: color || "Standard" };
}

export function getShadeHex(shade?: string): string {
  if (!shade) return "#94a3b8";
  const lower = shade.trim().toLowerCase();
  for (const [key, hex] of Object.entries(SHADE_COLOR_MAP)) {
    if (lower.includes(key)) return hex;
  }
  return "#94a3b8";
}

export function resolveLineImage(
  line: {
    imageUrl?: string;
    articleNo?: string;
    shade?: string;
    itemCode?: string;
    [key: string]: any;
  },
  articleImageMap: Record<string, string>
): string {
  if (line.imageUrl) return line.imageUrl;
  const article = (line.articleNo || "").trim();
  const shade = (line.shade || "").trim().toLowerCase();
  if (article && shade && articleImageMap[`${article}::${shade}`]) {
    return articleImageMap[`${article}::${shade}`];
  }
  if (article && articleImageMap[article]) {
    return articleImageMap[article];
  }
  if (line.itemCode && articleImageMap[line.itemCode]) {
    return articleImageMap[line.itemCode];
  }
  return "";
}

export interface FilenameMatchResult {
  lineIndex: number;
  articleNo: string;
  shade: string;
  confidence: "exact_composite" | "article_only" | "color_only" | "none";
}

export interface BatchUploadItem {
  id: string;
  file: File;
  previewUrl: string;
  lineIndex: number;
  articleNo: string;
  shade: string;
  confidence: "exact_composite" | "article_only" | "color_only" | "none";
  status: "ready" | "optimizing" | "uploaded" | "failed";
  serverUrl?: string;
  error?: string;
}

export interface BatchUploadState {
  isOpen: boolean;
  isDragging: boolean;
  items: BatchUploadItem[];
  isProcessing: boolean;
  progressPercent: number;
}

export function normalizeFilenameSegment(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, " ").replace(/\s+/g, " ").trim();
}

export function matchImageFilenameToLines(
  filename: string,
  lines: Array<{ articleNo?: string; itemCode?: string; shade?: string }>
): FilenameMatchResult {
  if (!lines || lines.length === 0) {
    return {
      lineIndex: -1,
      articleNo: "",
      shade: "",
      confidence: "none",
    };
  }

  const baseName = filename.replace(/\.[^/.]+$/, "");
  const normalizedFile = normalizeFilenameSegment(baseName);
  const rawLower = baseName.toLowerCase();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const art = (l.articleNo || "").trim();
    const code = (l.itemCode || "").trim();
    const shd = (l.shade || "").trim();
    if ((!art && !code) || !shd) continue;

    const normArt = art ? normalizeFilenameSegment(art) : "";
    const normCode = code ? normalizeFilenameSegment(code) : "";
    const normShd = normalizeFilenameSegment(shd);

    const artMatch = (normArt && (normalizedFile.includes(normArt) || rawLower.includes(art.toLowerCase()))) ||
                     (normCode && (normalizedFile.includes(normCode) || rawLower.includes(code.toLowerCase())));
    const shdMatch = normShd && (normalizedFile.includes(normShd) || rawLower.includes(shd.toLowerCase()));

    if (artMatch && shdMatch) {
      return {
        lineIndex: i,
        articleNo: l.articleNo || l.itemCode || "",
        shade: l.shade || "",
        confidence: "exact_composite",
      };
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const art = (l.articleNo || "").trim();
    const code = (l.itemCode || "").trim();
    if ((!art || art.length < 2) && (!code || code.length < 2)) continue;

    const normArt = art.length >= 2 ? normalizeFilenameSegment(art) : "";
    const normCode = code.length >= 2 ? normalizeFilenameSegment(code) : "";
    const artMatch = (normArt && (normalizedFile.includes(normArt) || rawLower.includes(art.toLowerCase()))) ||
                     (normCode && (normalizedFile.includes(normCode) || rawLower.includes(code.toLowerCase())));

    if (artMatch) {
      return {
        lineIndex: i,
        articleNo: l.articleNo || l.itemCode || "",
        shade: l.shade || "",
        confidence: "article_only",
      };
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const shd = (l.shade || "").trim();
    if (!shd || shd.length < 3) continue;

    const normShd = normalizeFilenameSegment(shd);
    const shdMatch = normShd && (normalizedFile.includes(normShd) || rawLower.includes(shd.toLowerCase()));

    if (shdMatch) {
      return {
        lineIndex: i,
        articleNo: l.articleNo || l.itemCode || "",
        shade: l.shade || "",
        confidence: "color_only",
      };
    }
  }

  const defaultIdx = Math.max(0, lines.findIndex(l => Boolean(l.articleNo || l.itemCode)));
  const targetLine = lines[defaultIdx] || lines[0];

  return {
    lineIndex: defaultIdx >= 0 ? defaultIdx : 0,
    articleNo: targetLine?.articleNo || targetLine?.itemCode || "",
    shade: targetLine?.shade || "",
    confidence: "none",
  };
}

export function recommendSizeAssortment(
  sizes: string[],
  totalTargetQty: number,
  curveType: "bell" | "core" | "uniform" = "bell"
): Record<string, number> {
  const safeSizes = Array.isArray(sizes) ? sizes : [];
  if (safeSizes.length === 0 || !Number.isFinite(totalTargetQty) || totalTargetQty <= 0) {
    return safeSizes.reduce((acc, s) => ({ ...acc, [s]: 0 }), {});
  }

  const n = safeSizes.length;
  let rawWeights: number[] = [];

  if (curveType === "uniform") {
    rawWeights = safeSizes.map(() => 1);
  } else if (curveType === "core") {
    const midStart = Math.floor(n * 0.25);
    const midEnd = Math.ceil(n * 0.75);
    rawWeights = safeSizes.map((_, i) => (i >= midStart && i < midEnd ? 3 : 1));
  } else {
    const mean = (n - 1) / 2;
    const sigma = Math.max(0.8, (n - 1) / 3.5);
    rawWeights = safeSizes.map((_, i) => {
      const diff = i - mean;
      return Math.exp(-(diff * diff) / (2 * sigma * sigma));
    });
  }

  const weightSum = rawWeights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) {
    return safeSizes.reduce((acc, s) => ({ ...acc, [s]: 0 }), {});
  }

  const roundedTarget = Math.round(totalTargetQty);
  const fractions: { index: number; remainder: number }[] = [];
  let allocatedSum = 0;
  const allocations: number[] = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const exact = (rawWeights[i] / weightSum) * roundedTarget;
    const floorVal = Math.floor(exact);
    allocations[i] = floorVal;
    allocatedSum += floorVal;
    fractions.push({ index: i, remainder: exact - floorVal });
  }

  const remainder = roundedTarget - allocatedSum;
  fractions.sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remainder; i++) {
    allocations[fractions[i % n].index] += 1;
  }

  const result: Record<string, number> = {};
  safeSizes.forEach((s, i) => {
    result[s] = allocations[i];
  });
  return result;
}

export function getSimplifiedRatioString(sizes: string[], perSizeTotals: Record<string, number>): string {
  const safeSizes = Array.isArray(sizes) ? sizes : [];
  if (safeSizes.length === 0) return "—";
  const qtys = safeSizes.map(sz => perSizeTotals[sz] || 0);
  const total = qtys.reduce((a, b) => a + b, 0);
  if (total === 0) return "—";

  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const nonZeros = qtys.filter(q => q > 0);
  if (nonZeros.length === 0) return "—";

  const overallGcd = nonZeros.reduce((acc, val) => gcd(acc, val), nonZeros[0]);
  if (overallGcd > 1) {
    return qtys.map(q => Math.round(q / overallGcd)).join(" : ");
  }

  const minPos = Math.min(...nonZeros);
  if (minPos > 1 && total > 24) {
    const approx = qtys.map(q => (q === 0 ? 0 : Math.max(1, Math.round(q / minPos))));
    return approx.join(" : ");
  }

  return qtys.join(" : ");
}

export interface SizewiseSummaryTotals {
  perSizeTotals: Record<string, number>;
  grandTotalQty: number;
  grossValue: number;
  totalTax: number;
  netOrderValue: number;
  totalItems: number;
  sizePercents: Record<string, string>;
}

export function calculateSizewiseSummaryTotals(
  lines: SizewisePOLine[] = [],
  sizes: string[] = [],
  freightAmount: number = 0,
  otherCharges: number = 0
): SizewiseSummaryTotals {
  const safeLines = Array.isArray(lines) ? lines : [];
  const safeSizes = Array.isArray(sizes) ? sizes : [];
  const safeFreight = Number.isFinite(freightAmount) ? Math.max(0, freightAmount) : 0;
  const safeOther = Number.isFinite(otherCharges) ? Math.max(0, otherCharges) : 0;

  const activeLines = safeLines.filter(
    l => Boolean(l && (l.itemCode || l.articleNo) && Number.isFinite(l.totalQty) && l.totalQty > 0)
  );
  const populatedLines = safeLines.filter(
    l => Boolean(l && (l.itemCode?.trim() || l.articleNo?.trim()))
  );

  const perSizeTotals = safeSizes.reduce<Record<string, number>>((acc, sz) => {
    acc[sz] = activeLines.reduce((s, l) => {
      const q = l.sizeQuantities?.[sz];
      return s + (Number.isFinite(q) ? Math.max(0, q) : 0);
    }, 0);
    return acc;
  }, {});

  const grandTotalQty = activeLines.reduce((s, l) => s + (Number.isFinite(l.totalQty) ? l.totalQty : 0), 0);
  const grossValue = activeLines.reduce((s, l) => s + (Number.isFinite(l.netValue) ? l.netValue : 0), 0);
  const totalTax = activeLines.reduce((s, l) => {
    const nv = Number.isFinite(l.netValue) ? l.netValue : 0;
    const tp = !isTaxRateMissing(l.taxPercent) ? Number(l.taxPercent) : 0;
    return s + (nv * tp) / 100;
  }, 0);

  const rawNet = grossValue + totalTax + safeFreight + safeOther;
  const netOrderValue = Number.isFinite(rawNet) ? rawNet : 0;
  const totalItems = populatedLines.length;

  const sizePercents = safeSizes.reduce<Record<string, string>>((acc, sz) => {
    const qty = perSizeTotals[sz] || 0;
    acc[sz] =
      grandTotalQty > 0 && Number.isFinite(qty)
        ? ((qty / grandTotalQty) * 100).toFixed(2) + "%"
        : "0.00%";
    return acc;
  }, {});

  return {
    perSizeTotals,
    grandTotalQty,
    grossValue,
    totalTax,
    netOrderValue,
    totalItems,
    sizePercents,
  };
}

export function mapParsedGridRowsToSizewiseLines(
  rows: ParsedGridRow[],
  sizes: string[],
  defaultDeliveryDate: string,
  commonTaxPercent?: number,
  startIndex: number = 0
): SizewisePOLine[] {
  return rows.map((r, i) => {
    const resolved = r.resolvedProduct;
    const itemCode =
      resolved?.sku ||
      (resolved as any)?.model_code ||
      resolved?.itemId ||
      r.mappedValues?.itemCode ||
      r.mappedValues?.productId ||
      (r.identifierType !== "BARCODE" ? r.identifier : "") ||
      (r as any).productId ||
      (r as any).barcode ||
      r.identifier ||
      `ITEM-${startIndex + i + 1}`;
    const barcode =
      (r as any).barcode ||
      (r.identifierType === "BARCODE" ? r.identifier : "") ||
      resolved?.barcode ||
      "";
    const gs1Barcode =
      (r as any).gs1Barcode ||
      (r as any).gs1_barcode ||
      extractItemMasterGs1Barcode(resolved) ||
      "";
    const product =
      resolved?.name ||
      r.mappedValues?.productName ||
      r.mappedValues?.product ||
      (r as any).productName ||
      "Imported Article";
    const brand = (resolved as any)?.brand || r.mappedValues?.brand || "";
    const style = (resolved as any)?.style || r.mappedValues?.style || "";
    const shade = (resolved as any)?.shade || (resolved as any)?.color || r.mappedValues?.shade || "";
    const rate = Number(
      (r as any).unitCost ||
        r.costPrice ||
        r.rate ||
        r.mappedValues?.costPrice ||
        r.mappedValues?.rate ||
        (resolved as any)?.costPrice ||
        (resolved as any)?.purchase_price ||
        0
    );

    let hasExplicitSizes = false;
    const explicitQtys: Record<string, number> = {};
    for (const sz of sizes) {
      const rawVal =
        r.rawValues?.[sz] ??
        r.rawValues?.[sz.toLowerCase()] ??
        r.rawValues?.[sz.toUpperCase()];
      if (rawVal !== undefined && rawVal !== "") {
        const parsed = parseInt(String(rawVal).trim(), 10);
        if (!isNaN(parsed) && parsed >= 0) {
          explicitQtys[sz] = parsed;
          hasExplicitSizes = true;
        }
      }
    }

    let finalSizeQtys: Record<string, number>;
    let totalQty: number;

    if (hasExplicitSizes) {
      finalSizeQtys = sizes.reduce<Record<string, number>>((acc, sz) => {
        acc[sz] = explicitQtys[sz] || 0;
        return acc;
      }, {});
      const explicitSum = sizes.reduce((sum, sz) => sum + (finalSizeQtys[sz] || 0), 0);
      totalQty = explicitSum > 0 ? explicitSum : (r.quantity && r.quantity > 0 ? r.quantity : 1);
      if (explicitSum === 0) {
        finalSizeQtys = recommendSizeAssortment(sizes, totalQty, "bell");
      }
    } else {
      totalQty = r.quantity && r.quantity > 0 ? r.quantity : 1;
      finalSizeQtys = recommendSizeAssortment(sizes, totalQty, "bell");
    }

    return {
      id: `sw-imp-${Date.now()}-${startIndex + i + 1}`,
      sNo: startIndex + i + 1,
      itemCode,
      barcode,
      gs1Barcode,
      product,
      brand,
      style,
      shade,
      unit: r.uom || (resolved as any)?.uom || "Pcs",
      sizeQuantities: finalSizeQtys,
      totalQty,
      rate,
      stockOnHand: 0,
      taxPercent:
        r.taxRate != null && String(r.taxRate).trim() !== "" && Number.isFinite(Number(r.taxRate))
          ? Number(r.taxRate)
          : (resolved ? (() => {
              const cand = (resolved as any).gstPercentage ?? (resolved as any).gst_percentage ?? (resolved as any).gstRate ?? (resolved as any).gst_rate ?? (resolved as any).taxRate ?? (resolved as any).tax_rate;
              return cand != null && Number.isFinite(Number(cand)) ? Number(cand) : commonTaxPercent;
            })() : commonTaxPercent),
      netValue: Number((totalQty * rate).toFixed(2)),
      deliveryDate: defaultDeliveryDate,
    };
  });
}

export function mergeSizewisePOLines(
  existing: SizewisePOLine[],
  incoming: SizewisePOLine[],
  mode: GridImportMode,
  sizes: string[]
): SizewisePOLine[] {
  if (mode === "REPLACE") {
    return incoming.map((l, i) => ({ ...l, sNo: i + 1 }));
  }

  const filledExisting = existing.filter((l) => l.itemCode);

  if (mode === "MERGE") {
    const copy = [...filledExisting];
    for (const inc of incoming) {
      const matchIndex = copy.findIndex(
        (c) =>
          (inc.barcode && c.barcode && c.barcode === inc.barcode) ||
          (inc.itemCode && c.itemCode === inc.itemCode)
      );
      if (matchIndex >= 0) {
        const target = copy[matchIndex];
        const newSizeQtys: Record<string, number> = {};
        for (const sz of sizes) {
          newSizeQtys[sz] = (target.sizeQuantities[sz] || 0) + (inc.sizeQuantities[sz] || 0);
        }
        const newTotalQty = sizes.reduce((sum, sz) => sum + (newSizeQtys[sz] || 0), 0);
        const effectiveRate = inc.rate > 0 ? inc.rate : target.rate;
        copy[matchIndex] = {
          ...target,
          sizeQuantities: newSizeQtys,
          totalQty: newTotalQty,
          rate: effectiveRate,
          netValue: Number((newTotalQty * effectiveRate).toFixed(2)),
        };
      } else {
        copy.push(inc);
      }
    }
    return copy.map((l, i) => ({ ...l, sNo: i + 1 }));
  }

  return [...filledExisting, ...incoming].map((l, i) => ({ ...l, sNo: i + 1 }));
}
