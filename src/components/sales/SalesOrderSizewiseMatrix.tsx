/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Sizewise Matrix & Visual Assortment Engine
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-27
 * Modified     : 2026-12-27
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useMemo, useState } from "react";
import {
  BarChart3,
  Calculator,
  Grid3X3,
  Image as ImageIcon,
  Plus,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Product } from "../../types.ts";
import { calculateLineTotal } from "../../services/sales/transactionCalculator.ts";
import {
  COLOR_SWATCHES,
  DEFAULT_SIZEWISE_SIZES,
  SIZE_SCALE_PRESETS,
  getNextMatrixFocusTarget,
  getShadeHex,
  getSimplifiedRatioString,
  recommendSizeAssortment,
} from "../purchase/poSizewiseHelpers.ts";
import {
  type ArticleCatalogIndex,
  type ArticleVariantItem,
  extractProductDimensions,
  normalizeKey,
  resolveVariantFromIndex,
} from "../purchase/articleFiltering.ts";
import type { SalesOrderFormData, SalesOrderItem } from "./salesOrderTypesAndHelpers.ts";
import { getSalesOrderSummary } from "./salesOrderTypesAndHelpers.ts";

export interface DraftSalesMatrixRow {
  id: string;
  articleNo: string;
  shade: string;
  rate?: number;
  discPercent?: number;
  taxPercent?: number;
}

export interface SalesMatrixGroup {
  groupKey: string;
  sNo: number;
  articleNo: string;
  style: string;
  shade: string;
  description: string;
  brand?: string;
  imageUrl?: string;
  mrp: number;
  rate: number;
  discPercent: number;
  taxPercent: number;
  totalQty: number;
  netValue: number;
  sizeQuantities: Record<string, number>;
  sizeAvailableStock: Record<string, number>;
  sizeRates: Record<string, number>;
  sizeItems: Record<string, SalesOrderItem>;
  memberItemIndices: number[];
  draftRowId?: string;
}

export interface SalesSizewiseSummaryTotals {
  perSizeTotals: Record<string, number>;
  sizePercents: Record<string, string>;
  ratioDisplay: string;
  totalStyles: number;
  totalItems: number;
  totalQuantity: number;
  grossValue: number;
  totalDiscount: number;
  totalTax: number;
  netAmount: number;
}

function findCatalogProductForItem(
  item: SalesOrderItem,
  catalogIndex: ArticleCatalogIndex,
  productById: Map<string, Product>,
): Product | ArticleVariantItem | undefined {
  if (item.productId && productById.has(String(item.productId))) {
    return productById.get(String(item.productId));
  }
  const barcode = normalizeKey(item.barcode);
  if (barcode && catalogIndex.barcodeMap.has(barcode)) {
    return catalogIndex.barcodeMap.get(barcode);
  }
  const sku = normalizeKey(item.stockNo);
  if (sku && catalogIndex.skuMap.has(sku)) {
    return catalogIndex.skuMap.get(sku);
  }
  return undefined;
}

/** Groups flat variant-level SalesOrderItem[] lines into PO-Sizewise Article × Shade matrix rows. */
export function groupSalesOrderItemsForMatrix(
  items: SalesOrderItem[],
  draftRows: DraftSalesMatrixRow[],
  catalogIndex: ArticleCatalogIndex,
  products: Product[],
): SalesMatrixGroup[] {
  const productById = new Map<string, Product>();
  for (const p of products) {
    if (p.id) productById.set(String(p.id), p);
  }

  const groupMap = new Map<string, SalesMatrixGroup>();
  const orderedKeys: string[] = [];

  items.forEach((item, idx) => {
    const matched = findCatalogProductForItem(item, catalogIndex, productById);
    let articleNo = "";
    let shade = "";
    let size = "STD";
    let brand: string | undefined;
    let imageUrl: string | undefined;
    let mrp = Number(item.rate || 0);
    let stockAvail = item.availableStock;

    if (matched) {
      if ("originalProduct" in matched) {
        articleNo = matched.article || matched.code;
        shade = matched.color || "Standard";
        size = matched.size || "STD";
        brand = matched.brand;
        imageUrl = matched.imageUrl;
        mrp = Number(matched.mrp || item.rate || 0);
        if (stockAvail === undefined) {
          stockAvail = Number((matched.originalProduct as any)?.stock ?? 0);
        }
      } else {
        const dims = extractProductDimensions(matched);
        articleNo = dims.article || matched.code;
        shade = dims.color || "Standard";
        size = dims.size || "STD";
        brand = matched.brand;
        imageUrl = (matched as any).primaryImageUrl || (matched as any).imageUrl;
        mrp = Number((matched as any).mrp || matched.price || item.rate || 0);
        if (stockAvail === undefined) {
          stockAvail = Number((matched as any).stock ?? 0);
        }
      }
    } else {
      articleNo = item.stockNo || item.description || `LINE-${idx + 1}`;
      shade = "Standard";
    }

    const normArt = normalizeKey(articleNo);
    const normShade = normalizeKey(shade || "Standard");
    const groupKey = `${normArt}::${normShade}`;
    const szKey = String(size || "STD").trim() || "STD";

    if (!groupMap.has(groupKey)) {
      orderedKeys.push(groupKey);
      groupMap.set(groupKey, {
        groupKey,
        sNo: orderedKeys.length,
        articleNo,
        style: articleNo,
        shade: shade || "Standard",
        description: item.description || articleNo,
        brand,
        imageUrl,
        mrp,
        rate: Number(item.rate || 0),
        discPercent: Number(item.discPercent || 0),
        taxPercent: Number(item.taxPercent ?? item.gstRate ?? 18),
        totalQty: 0,
        netValue: 0,
        sizeQuantities: {},
        sizeAvailableStock: {},
        sizeRates: {},
        sizeItems: {},
        memberItemIndices: [],
      });
    }

    const grp = groupMap.get(groupKey)!;
    const qty = Number(item.quantity || 0);
    grp.sizeQuantities[szKey] = (grp.sizeQuantities[szKey] || 0) + qty;
    if (stockAvail !== undefined) {
      grp.sizeAvailableStock[szKey] = Number(stockAvail);
    }
    grp.sizeRates[szKey] = Number(item.rate || 0);
    grp.sizeItems[szKey] = item;
    grp.memberItemIndices.push(idx);
    grp.totalQty += qty;
    grp.netValue += Number(item.total || 0);
  });

  // Append draft/blank rows whose article::shade isn't already represented by real line items
  for (const draft of draftRows) {
    const normArt = normalizeKey(draft.articleNo);
    const normShade = normalizeKey(draft.shade || "Standard");
    const groupKey = draft.articleNo ? `${normArt}::${normShade}` : `DRAFT::${draft.id}`;
    if (draft.articleNo && groupMap.has(groupKey)) {
      const existing = groupMap.get(groupKey)!;
      existing.draftRowId = draft.id;
      continue;
    }
    orderedKeys.push(groupKey);
    const artDetails = draft.articleNo ? catalogIndex.articleMap.get(normArt) : undefined;
    groupMap.set(groupKey, {
      groupKey,
      sNo: orderedKeys.length,
      articleNo: draft.articleNo,
      style: draft.articleNo,
      shade: draft.shade || "",
      description: artDetails?.name || draft.articleNo || "",
      brand: artDetails?.brand,
      imageUrl: artDetails?.imageUrl,
      mrp: Number(artDetails?.mrp || draft.rate || 0),
      rate: Number(draft.rate ?? artDetails?.mrp ?? 0),
      discPercent: Number(draft.discPercent ?? 0),
      taxPercent: Number(draft.taxPercent ?? artDetails?.gstPercentage ?? 18),
      totalQty: 0,
      netValue: 0,
      sizeQuantities: {},
      sizeAvailableStock: {},
      sizeRates: {},
      sizeItems: {},
      memberItemIndices: [],
      draftRowId: draft.id,
    });
  }

  return orderedKeys.map((k, idx) => ({
    ...groupMap.get(k)!,
    sNo: idx + 1,
  }));
}

/** Updates, inserts, or removes a variant line item inside items[] for a specific (article, shade, size). */
export function mergeSalesMatrixSizeQty(params: {
  items: SalesOrderItem[];
  group: SalesMatrixGroup;
  size: string;
  qty: number;
  variant?: ArticleVariantItem;
  overrideRate?: number;
  overrideDiscPercent?: number;
  overrideTaxPercent?: number;
}): SalesOrderItem[] {
  const { items, group, size, qty, variant, overrideRate, overrideDiscPercent, overrideTaxPercent } = params;
  const cleanQty = Math.max(0, Math.floor(Number(qty) || 0));
  const existingItem = group.sizeItems[size];
  const nextItems = [...items];

  if (cleanQty <= 0) {
    if (!existingItem) return nextItems;
    return nextItems.filter((it) => it.id !== existingItem.id);
  }

  const rate = Number(
    overrideRate ??
      existingItem?.rate ??
      variant?.sellingPrice ??
      variant?.mrp ??
      group.rate ??
      0,
  );
  const discPercent = Number(overrideDiscPercent ?? existingItem?.discPercent ?? group.discPercent ?? 0);
  const taxPercent = Number(
    overrideTaxPercent ?? existingItem?.taxPercent ?? variant?.gstPercentage ?? group.taxPercent ?? 18,
  );
  const lineId = existingItem?.id || `item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const calc = calculateLineTotal({
    id: lineId,
    productId: existingItem?.productId || variant?.id || "",
    stockNo: existingItem?.stockNo || variant?.code || group.articleNo,
    barcode: existingItem?.barcode || variant?.barcode || variant?.code || group.articleNo,
    itemDescription:
      existingItem?.description ||
      variant?.name ||
      `${group.articleNo} ${group.shade} ${size}`.trim(),
    qty: cleanQty,
    rate,
    value: cleanQty * rate,
    discPercent,
    discAmt: 0,
    taxPercent,
    taxAmount: 0,
    total: 0,
  });

  const built: SalesOrderItem = {
    ...(existingItem || {}),
    id: lineId,
    productId: existingItem?.productId || variant?.id || undefined,
    itemId: existingItem?.itemId || variant?.id || undefined,
    stockNo: existingItem?.stockNo || variant?.code || group.articleNo,
    barcode: existingItem?.barcode || variant?.barcode || variant?.code || group.articleNo,
    description:
      existingItem?.description ||
      variant?.name ||
      `${group.articleNo} (${group.shade || "STD"}, ${size})`,
    hsn: existingItem?.hsn || variant?.hsnCode,
    uom: existingItem?.uom || variant?.unit,
    rate,
    quantity: cleanQty,
    value: calc.value,
    discPercent,
    discAmount: calc.discAmt,
    taxPercent,
    taxAmount: calc.taxAmount,
    total: calc.total,
    gstRate: taxPercent,
    availableStock:
      existingItem?.availableStock ??
      (variant ? Number((variant.originalProduct as any)?.stock ?? 0) : undefined),
  };

  if (existingItem) {
    const idx = nextItems.findIndex((it) => it.id === existingItem.id);
    if (idx >= 0) {
      nextItems[idx] = built;
      return nextItems;
    }
  }
  return [...nextItems, built];
}

/** Computes per-size column sums, percentages, ratio label, and financial order totals. */
export function computeSalesSizewiseTotals(
  items: SalesOrderItem[],
  groups: SalesMatrixGroup[],
  sizes: string[],
  formData: Partial<SalesOrderFormData>,
): SalesSizewiseSummaryTotals {
  const perSizeTotals: Record<string, number> = {};
  for (const sz of sizes) {
    perSizeTotals[sz] = 0;
  }

  for (const grp of groups) {
    for (const sz of sizes) {
      perSizeTotals[sz] = (perSizeTotals[sz] || 0) + (grp.sizeQuantities[sz] || 0);
    }
  }

  const orderSummary = getSalesOrderSummary(items, formData);
  const grandQty = Object.values(perSizeTotals).reduce((sum, n) => sum + n, 0) || orderSummary.totalQuantity;
  const sizePercents: Record<string, string> = {};
  for (const sz of sizes) {
    const pct = grandQty > 0 ? ((perSizeTotals[sz] || 0) / grandQty) * 100 : 0;
    sizePercents[sz] = `${pct.toFixed(1)}%`;
  }

  const activeGroups = groups.filter((g) => g.totalQty > 0 || Boolean(g.articleNo));

  return {
    perSizeTotals,
    sizePercents,
    ratioDisplay: getSimplifiedRatioString(sizes, perSizeTotals),
    totalStyles: activeGroups.length,
    totalItems: orderSummary.totalItems,
    totalQuantity: orderSummary.totalQuantity,
    grossValue: orderSummary.totalSalesValue,
    totalDiscount: orderSummary.totalDiscount,
    totalTax: orderSummary.totalTax,
    netAmount: orderSummary.netAmount,
  };
}

export interface SalesOrderSizewiseGridProps {
  mode: "matrix" | "visual";
  groups: SalesMatrixGroup[];
  sizes: string[];
  totals: SalesSizewiseSummaryTotals;
  catalogIndex: ArticleCatalogIndex;
  allowRateOverride: boolean;
  allowDiscountOverride: boolean;
  readOnly?: boolean;
  activeGroupKey: string | null;
  onSelectGroup: (groupKey: string) => void;
  onArticleChange: (group: SalesMatrixGroup, nextArticle: string) => void;
  onColorChange: (group: SalesMatrixGroup, nextColor: string) => void;
  onSizeQtyChange: (group: SalesMatrixGroup, size: string, qty: number) => void;
  onSizeRateChange: (group: SalesMatrixGroup, size: string, rate: number) => void;
  onGroupRateChange: (group: SalesMatrixGroup, rate: number) => void;
  onGroupDiscChange: (group: SalesMatrixGroup, discPercent: number) => void;
  onGroupTaxChange: (group: SalesMatrixGroup, taxPercent: number) => void;
  onDeleteGroup: (group: SalesMatrixGroup) => void;
  onAddBlankRow: () => void;
  onApplyRatioToGroup: (group: SalesMatrixGroup, strategy: "bell" | "core" | "uniform") => void;
  onOpenBrowseForGroup?: (group: SalesMatrixGroup) => void;
}

export const SalesOrderSizewiseGrid: React.FC<SalesOrderSizewiseGridProps> = ({
  mode,
  groups,
  sizes,
  totals,
  catalogIndex,
  allowRateOverride,
  allowDiscountOverride,
  readOnly = false,
  activeGroupKey,
  onSelectGroup,
  onArticleChange,
  onColorChange,
  onSizeQtyChange,
  onSizeRateChange,
  onGroupRateChange,
  onGroupDiscChange,
  onGroupTaxChange,
  onDeleteGroup,
  onAddBlankRow,
  onApplyRatioToGroup,
  onOpenBrowseForGroup,
}) => {
  const [cardAssortmentIdx, setCardAssortmentIdx] = useState<number | null>(null);

  const resolveAvailability = (articleNo: string, shade: string) => {
    const artGroup = catalogIndex.articleMap.get(normalizeKey(articleNo));
    if (!artGroup) {
      return {
        configuredColors: [] as string[],
        hasConfiguredColors: false,
        checkSize: (sz: string) => ({
          available: true,
          variant: undefined as ArticleVariantItem | undefined,
        }),
      };
    }

    const configuredColors = artGroup.availableColors;
    const shadeKey = normalizeKey(shade || configuredColors[0] || "Standard");
    const colorMap =
      artGroup.colorVariantMap[shadeKey] ||
      (configuredColors.length === 1 ? artGroup.colorVariantMap[normalizeKey(configuredColors[0])] : undefined);

    return {
      configuredColors,
      hasConfiguredColors: configuredColors.length > 0,
      checkSize: (sz: string) => {
        if (!colorMap) {
          return { available: configuredColors.length === 0, variant: undefined };
        }
        const v = resolveVariantFromIndex(catalogIndex, articleNo, shade || configuredColors[0], sz);
        return { available: Boolean(v), variant: v };
      },
    };
  };

  if (mode === "visual") {
    const visibleCards = groups.filter((g) => g.articleNo || g.totalQty > 0);
    return (
      <div className="flex-1 overflow-y-auto bg-slate-50 p-3">
        {visibleCards.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white py-14 text-center">
            <ImageIcon className="mb-2 h-8 w-8 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">No articles added to this Sales Order yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Scan a barcode above, click Item Finder, or add an Article row in Sizewise Matrix.
            </p>
            {!readOnly && (
              <button
                type="button"
                onClick={onAddBlankRow}
                className="mt-3 inline-flex items-center gap-1 rounded bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Article Row
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {visibleCards.map((grp, groupIdx) => {
              const avail = resolveAvailability(grp.articleNo, grp.shade);
              const allowedSwatches = avail.hasConfiguredColors
                ? COLOR_SWATCHES.filter((sw) =>
                    avail.configuredColors.some((c) => c.toUpperCase() === sw.name.toUpperCase()),
                  )
                : COLOR_SWATCHES;

              return (
                <div
                  key={grp.groupKey}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-3 shadow-2xs"
                >
                  <div className="mb-2.5 flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-[10px] text-slate-400">ARTICLE</div>
                      <div className="font-mono text-sm font-black text-indigo-900">{grp.articleNo}</div>
                      <h4 className="text-xs font-bold text-slate-800">{grp.description}</h4>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full border border-amber-400"
                            style={{ backgroundColor: getShadeHex(grp.shade) }}
                          />
                          {grp.shade || "Standard"}
                        </span>
                        {grp.brand && (
                          <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                            {grp.brand}
                          </span>
                        )}
                      </div>
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => onDeleteGroup(grp)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Remove article from Sales Order"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="flex w-full shrink-0 flex-col items-center sm:w-36">
                      <div className="flex h-28 w-full items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
                        {grp.imageUrl ? (
                          <img src={grp.imageUrl} alt={grp.description} className="h-full w-full object-cover" />
                        ) : (
                          <span className="text-[11px] font-medium text-slate-400">No Image</span>
                        )}
                      </div>
                      {allowedSwatches.length > 0 && !readOnly && (
                        <div className="mt-1.5 flex flex-wrap justify-center gap-1">
                          {allowedSwatches.map((sw) => (
                            <button
                              key={sw.name}
                              type="button"
                              title={`Switch shade to ${sw.name}`}
                              onClick={() => onColorChange(grp, sw.name)}
                              className={`h-3.5 w-3.5 rounded-full border border-slate-300 ${
                                grp.shade.toLowerCase() === sw.name.toLowerCase()
                                  ? "ring-2 ring-indigo-600 ring-offset-1"
                                  : ""
                              }`}
                              style={{ backgroundColor: sw.hex }}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="overflow-x-auto rounded border border-slate-200">
                        <table className="w-full border-collapse text-center text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-500">
                              <th className="border-r border-slate-200 px-1.5 py-1 text-left">Size</th>
                              {sizes.map((sz) => (
                                <th key={sz} className="border-r border-slate-200 px-1 py-1 font-mono text-indigo-800">
                                  {sz}
                                </th>
                              ))}
                              <th className="bg-indigo-50 px-1.5 py-1 text-indigo-800">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td className="border-r border-slate-200 px-1.5 py-1 text-left text-[10px] font-bold text-slate-600">
                                Qty
                              </td>
                              {sizes.map((sz) => {
                                const info = avail.checkSize(sz);
                                const val = grp.sizeQuantities[sz] || 0;
                                return (
                                  <td key={sz} className="border-r border-slate-200 p-0.5">
                                    <input
                                      type="number"
                                      min="0"
                                      disabled={readOnly || !info.available}
                                      value={info.available ? (val || "") : ""}
                                      placeholder={info.available ? "0" : "✕"}
                                      onChange={(e) => onSizeQtyChange(grp, sz, parseInt(e.target.value, 10) || 0)}
                                      className={`h-6 w-9 rounded border text-center font-mono text-xs font-bold outline-none ${
                                        !info.available
                                          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-300"
                                          : "border-slate-200 bg-white text-slate-900 focus:border-indigo-500"
                                      }`}
                                    />
                                  </td>
                                );
                              })}
                              <td className="bg-indigo-50 px-1.5 py-1 font-mono font-black text-indigo-700">
                                {grp.totalQty}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        {!readOnly && (
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => setCardAssortmentIdx(cardAssortmentIdx === groupIdx ? null : groupIdx)}
                              className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                            >
                              <Sparkles className="h-3 w-3 text-amber-600" />
                              Recommend Ratio
                            </button>
                            {cardAssortmentIdx === groupIdx && (
                              <div className="absolute left-0 bottom-full z-20 mb-1 flex gap-1 rounded border border-slate-200 bg-white p-1.5 shadow-md">
                                {(["bell", "core", "uniform"] as const).map((strategy) => (
                                  <button
                                    key={strategy}
                                    type="button"
                                    onClick={() => {
                                      onApplyRatioToGroup(grp, strategy);
                                      setCardAssortmentIdx(null);
                                    }}
                                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold capitalize text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                                  >
                                    {strategy}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="ml-auto font-mono font-bold text-slate-900">
                          Net: ₹{grp.netValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Primary Mode: Horizontal PO-Sizewise Matrix Grid
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
      <div className="min-h-0 flex-1 overflow-auto">
        <datalist id="so-sw-articles-datalist">
          {catalogIndex.articles.map((art) => (
            <option key={art} value={art} />
          ))}
        </datalist>

        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-20 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-600">
            <tr className="border-b border-slate-200">
              <th className="sticky left-0 z-30 w-8 min-w-[32px] border-r border-slate-200 bg-slate-100 px-2 py-1.5 text-center">
                #
              </th>
              <th className="sticky left-8 z-30 min-w-[185px] border-r border-slate-200 bg-slate-100 px-2 py-1.5">
                Article / Style (F2)
              </th>
              <th className="min-w-[125px] border-r border-slate-200 bg-slate-100 px-2 py-1.5">
                Color / Shade
              </th>
              <th
                colSpan={sizes.length + 1}
                className="border-r border-slate-200 bg-indigo-50/70 px-2 py-1 text-center text-indigo-900"
              >
                Sizewise Order Quantities (Arrows / Enter Navigate · Stk &amp; Rate Below)
              </th>
              <th className="w-20 min-w-[78px] border-r border-slate-200 px-2 py-1.5 text-right">
                Rate (₹)
              </th>
              <th className="w-16 min-w-[64px] border-r border-slate-200 px-2 py-1.5 text-right">
                Disc %
              </th>
              <th className="w-16 min-w-[64px] border-r border-slate-200 px-2 py-1.5 text-right">
                GST %
              </th>
              <th className="w-24 min-w-[96px] border-r border-slate-200 px-2 py-1.5 text-right">
                Net Value (₹)
              </th>
              <th className="w-16 min-w-[68px] px-2 py-1.5 text-center">Action</th>
            </tr>
            <tr className="border-b border-slate-200 bg-indigo-50">
              <td className="sticky left-0 z-30 border-r border-slate-200 bg-slate-200" />
              <td className="sticky left-8 z-30 border-r border-slate-200 bg-indigo-50 px-2 py-0.5 text-[9px] font-medium normal-case text-indigo-700">
                Select or press F2
              </td>
              <td className="border-r border-slate-200" />
              {sizes.map((sz) => (
                <th
                  key={sz}
                  className="min-w-[68px] w-[68px] border-r border-slate-200 px-1 py-0.5 text-center font-mono text-[11px] font-bold text-indigo-800"
                >
                  {sz}
                </th>
              ))}
              <th className="min-w-[54px] border-r border-slate-200 bg-indigo-100 px-1.5 py-0.5 text-center text-[11px] font-bold text-indigo-900">
                Total
              </th>
              <td className="border-r border-slate-200" />
              <td className="border-r border-slate-200" />
              <td className="border-r border-slate-200" />
              <td className="border-r border-slate-200 bg-slate-50" />
              <td />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-200 bg-white">
            {groups.map((grp, rowIdx) => {
              const isActive = activeGroupKey === grp.groupKey;
              const avail = resolveAvailability(grp.articleNo, grp.shade);

              return (
                <tr
                  key={grp.groupKey}
                  onClick={() => onSelectGroup(grp.groupKey)}
                  className={isActive ? "bg-indigo-50/50" : "hover:bg-slate-50"}
                >
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 px-2 py-1.5 text-center font-mono text-[11px] text-slate-500">
                    {grp.sNo}
                  </td>

                  <td
                    className={`sticky left-8 z-10 border-r border-slate-200 p-1 ${
                      isActive ? "bg-indigo-50" : "bg-white"
                    }`}
                  >
                    <input
                      type="text"
                      id={`so-sw-article-${rowIdx}`}
                      list="so-sw-articles-datalist"
                      data-f2-entity="variant"
                      data-matrix-group={grp.groupKey}
                      aria-label={`Article or code for line ${rowIdx + 1}`}
                      value={grp.articleNo}
                      readOnly={readOnly}
                      disabled={readOnly}
                      placeholder="Article / Style (F2)"
                      onFocus={() => onSelectGroup(grp.groupKey)}
                      onChange={(e) => onArticleChange(grp, e.target.value)}
                      className="h-7 w-full rounded border border-transparent bg-transparent px-1.5 font-mono text-xs font-bold text-slate-900 hover:border-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                    {grp.description && grp.description !== grp.articleNo && (
                      <div className="truncate px-1.5 text-[10px] text-slate-500" title={grp.description}>
                        {grp.description}
                      </div>
                    )}
                  </td>

                  <td className="border-r border-slate-200 p-1">
                    <div className="flex items-center gap-1">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-slate-300"
                        style={{ backgroundColor: getShadeHex(grp.shade) }}
                      />
                      {avail.hasConfiguredColors && !readOnly ? (
                        <select
                          aria-label={`Color or shade for line ${rowIdx + 1}`}
                          value={grp.shade}
                          onFocus={() => onSelectGroup(grp.groupKey)}
                          onChange={(e) => onColorChange(grp, e.target.value)}
                          className="h-7 w-full rounded border border-transparent bg-transparent px-1 text-xs font-semibold uppercase text-slate-800 hover:border-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none"
                        >
                          <option value="">Select Color...</option>
                          {avail.configuredColors.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          aria-label={`Color or shade for line ${rowIdx + 1}`}
                          value={grp.shade}
                          readOnly={readOnly}
                          disabled={readOnly}
                          placeholder="Shade"
                          onFocus={() => onSelectGroup(grp.groupKey)}
                          onChange={(e) => onColorChange(grp, e.target.value)}
                          className="h-7 w-full rounded border border-transparent bg-transparent px-1 text-xs uppercase text-slate-800 hover:border-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none"
                        />
                      )}
                    </div>
                  </td>

                  {sizes.map((sz, sizeIdx) => {
                    const info = avail.checkSize(sz);
                    const szQty = grp.sizeQuantities[sz] || 0;
                    const szRate =
                      grp.sizeRates[sz] ?? info.variant?.sellingPrice ?? info.variant?.mrp ?? grp.rate ?? 0;
                    const szStock =
                      grp.sizeAvailableStock[sz] ??
                      (info.variant ? Number((info.variant.originalProduct as any)?.stock ?? 0) : undefined);

                    const focusMatrixTarget = (key: string, fieldType: "qty" | "rate") => {
                      const targetId = getNextMatrixFocusTarget({
                        key,
                        rowIdx,
                        sizeIdx,
                        sizes,
                        rowCount: groups.length,
                        fieldType,
                      });
                      if (!targetId) return false;
                      const el = document.getElementById(targetId) as HTMLInputElement | null;
                      if (el && !el.disabled) {
                        el.focus();
                        el.select?.();
                        return true;
                      }
                      return false;
                    };

                    return (
                      <td
                        key={sz}
                        className="min-w-[68px] w-[68px] border-r border-slate-200 p-0.5 text-center align-top"
                      >
                        <input
                          type="number"
                          min="0"
                          id={`sw-qty-${rowIdx}-${sz}`}
                          aria-label={`Quantity for ${grp.articleNo || `row ${rowIdx + 1}`} size ${sz}`}
                          value={szQty || ""}
                          placeholder={info.available ? "–" : "✕"}
                          disabled={readOnly || !info.available}
                          title={
                            !info.available
                              ? `Size ${sz} is not available in Item Master for ${grp.articleNo} (${grp.shade})`
                              : `${info.variant?.code || grp.articleNo} · Rate ₹${szRate}${
                                  szStock !== undefined ? ` · Stock: ${szStock}` : ""
                                }`
                          }
                          onFocus={() => onSelectGroup(grp.groupKey)}
                          onKeyDown={(e) => {
                            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
                              if (focusMatrixTarget(e.key, "qty")) {
                                e.preventDefault();
                              }
                            }
                          }}
                          onChange={(e) => onSizeQtyChange(grp, sz, parseInt(e.target.value, 10) || 0)}
                          className={`h-6 w-full border-none text-center font-mono text-xs font-bold outline-none ${
                            !info.available
                              ? "cursor-not-allowed bg-slate-100 text-slate-300 select-none"
                              : szQty > 0
                                ? "bg-indigo-50/70 text-indigo-700 focus:bg-indigo-100"
                                : "bg-transparent text-slate-500 focus:bg-indigo-50"
                          }`}
                        />
                        {info.available && (
                          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-1 py-0.5 text-[9px] font-mono">
                            {szStock !== undefined ? (
                              <span
                                className={szStock > 0 ? "text-emerald-700 font-semibold" : "text-amber-600"}
                                title="Available branch stock"
                              >
                                {szStock}
                              </span>
                            ) : (
                              <span className="text-slate-300">–</span>
                            )}
                            {allowRateOverride && !readOnly ? (
                              <input
                                type="number"
                                min="0"
                                id={`sw-rate-${rowIdx}-${sz}`}
                                tabIndex={-1}
                                value={szRate || ""}
                                onKeyDown={(e) => {
                                  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
                                    if (focusMatrixTarget(e.key, "rate")) {
                                      e.preventDefault();
                                    }
                                  }
                                }}
                                onChange={(e) => onSizeRateChange(grp, sz, parseFloat(e.target.value) || 0)}
                                className="w-10 bg-transparent text-right text-[9px] text-slate-700 outline-none focus:bg-amber-50"
                              />
                            ) : (
                              <span className="text-slate-500">₹{Math.round(szRate)}</span>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}

                  <td className="border-r border-slate-200 bg-indigo-50/40 px-1.5 py-1 text-center font-mono text-xs font-extrabold text-indigo-800">
                    {grp.totalQty}
                  </td>

                  <td className="border-r border-slate-200 p-1">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={grp.rate || ""}
                      disabled={readOnly || !allowRateOverride}
                      onChange={(e) => onGroupRateChange(grp, parseFloat(e.target.value) || 0)}
                      className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right font-mono text-xs tabular-nums text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
                    />
                  </td>

                  <td className="border-r border-slate-200 p-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={grp.discPercent || ""}
                      disabled={readOnly || !allowDiscountOverride}
                      onChange={(e) => onGroupDiscChange(grp, parseFloat(e.target.value) || 0)}
                      className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right font-mono text-xs tabular-nums text-slate-800 disabled:bg-slate-50 disabled:text-slate-600"
                    />
                  </td>

                  <td className="border-r border-slate-200 p-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={grp.taxPercent ?? 18}
                      disabled={readOnly}
                      onChange={(e) => onGroupTaxChange(grp, parseFloat(e.target.value) || 0)}
                      className="h-7 w-full rounded border border-slate-200 bg-white px-1.5 text-right font-mono text-xs tabular-nums text-slate-800 disabled:bg-slate-50"
                    />
                  </td>

                  <td className="border-r border-slate-200 bg-slate-50/60 px-2 py-1 text-right font-mono text-xs font-bold tabular-nums text-slate-900">
                    ₹{grp.netValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>

                  <td className="px-1.5 py-1 text-center">
                    {!readOnly && (
                      <div className="flex items-center justify-center gap-1">
                        {onOpenBrowseForGroup && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenBrowseForGroup(grp);
                            }}
                            title="Pick Article from Catalog"
                            className="rounded border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-50"
                          >
                            Pick
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteGroup(grp);
                          }}
                          title="Delete row"
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>

          <tfoot className="sticky bottom-0 z-10 border-t-2 border-slate-300 bg-slate-100 text-xs font-bold text-slate-900">
            <tr>
              <td className="sticky left-0 z-20 border-r border-slate-200 bg-slate-100 px-2 py-1.5 text-center">
                Σ
              </td>
              <td className="sticky left-8 z-20 border-r border-slate-200 bg-slate-100 px-2 py-1.5">
                {totals.totalStyles} Style{totals.totalStyles === 1 ? "" : "s"}
              </td>
              <td className="border-r border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-500">
                Totals
              </td>
              {sizes.map((sz) => (
                <td key={sz} className="border-r border-slate-200 px-1 py-1.5 text-center font-mono text-indigo-800">
                  {totals.perSizeTotals[sz] || 0}
                </td>
              ))}
              <td className="border-r border-slate-200 bg-indigo-100 px-1.5 py-1.5 text-center font-mono text-indigo-900">
                {totals.totalQuantity}
              </td>
              <td colSpan={3} className="border-r border-slate-200 px-2 py-1.5 text-right text-[11px] text-slate-600">
                Gross ₹{totals.grossValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td className="border-r border-slate-200 px-2 py-1.5 text-right font-mono text-slate-900">
                ₹{totals.netAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td className="px-2 py-1.5 text-center">
                {!readOnly && (
                  <button
                    type="button"
                    onClick={onAddBlankRow}
                    className="inline-flex items-center gap-0.5 rounded bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3 w-3" /> Row
                  </button>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};

export interface SalesOrderSizewiseSummaryPanelProps {
  sizes: string[];
  totals: SalesSizewiseSummaryTotals;
  showSizeBreakdown: boolean;
  onToggleSizeBreakdown: () => void;
  onApplyBatchRecommendation: (strategy: "bell" | "core" | "uniform") => void;
  formData: Partial<SalesOrderFormData>;
  onFieldChange: (field: string, value: any) => void;
  existingAdvanceTotal: number;
  onOpenAdvanceModal?: () => void;
  readOnly?: boolean;
}

export const SalesOrderSizewiseSummaryPanel: React.FC<SalesOrderSizewiseSummaryPanelProps> = ({
  sizes,
  totals,
  showSizeBreakdown,
  onToggleSizeBreakdown,
  onApplyBatchRecommendation,
  formData,
  onFieldChange,
  existingAdvanceTotal,
  onOpenAdvanceModal,
  readOnly = false,
}) => {
  const advanceHeld = formData.id
    ? Number(existingAdvanceTotal || 0)
    : Math.max(0, Number(formData.initialAdvanceAmount || 0));
  const balanceDue = Math.max(0, totals.netAmount - advanceHeld);

  return (
    <div className="shrink-0 border-t border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Styles <strong>{totals.totalStyles}</strong>
          </span>
          <span>
            Lines <strong>{totals.totalItems}</strong>
          </span>
          <span>
            Total Qty <strong>{totals.totalQuantity}</strong>
          </span>
          <span>
            Gross <strong>₹{totals.grossValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span>
            Disc <strong className="text-amber-700">-₹{totals.totalDiscount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span>
            GST <strong>₹{totals.totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span className="text-indigo-700">
            Net Order Value <strong>₹{totals.netAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span className="text-emerald-700">
            Advance <strong>₹{advanceHeld.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
          <span className="text-slate-900">
            Bal Due <strong>₹{balanceDue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
        </div>

        <button
          type="button"
          aria-expanded={showSizeBreakdown}
          onClick={onToggleSizeBreakdown}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Grid3X3 className="h-3.5 w-3.5 text-indigo-600" />
          Size Breakdown &amp; Advance Details {showSizeBreakdown ? "▾" : "▴"}
        </button>
      </div>

      {showSizeBreakdown && (
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
            {/* Left: PO Sizewise identical Size Distribution & Assortment Curve Presets */}
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="mb-2 flex items-center gap-2 border-b border-slate-100 pb-1.5">
                <BarChart3 className="h-4 w-4 text-indigo-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  Size-wise Summary (All Items)
                </h3>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="font-semibold text-slate-500">
                      <td className="py-1">Size</td>
                      {sizes.map((sz) => (
                        <td key={sz} className="py-1 text-center font-mono font-bold text-indigo-700">
                          {sz}
                        </td>
                      ))}
                      <td className="py-1 text-center font-bold text-slate-700">Total</td>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-slate-100">
                      <td className="py-1 font-medium text-slate-500">Total Qty</td>
                      {sizes.map((sz) => (
                        <td key={sz} className="py-1 text-center font-mono font-bold text-slate-800">
                          {totals.perSizeTotals[sz] || 0}
                        </td>
                      ))}
                      <td className="py-1 text-center font-mono text-sm font-extrabold text-indigo-700">
                        {totals.totalQuantity}
                      </td>
                    </tr>
                    <tr className="border-t border-slate-100">
                      <td className="py-1 align-top font-medium text-slate-500">% of Total</td>
                      {sizes.map((sz) => {
                        const pctNum = parseFloat(totals.sizePercents[sz]) || 0;
                        return (
                          <td key={sz} className="py-1 text-center align-top font-mono text-[11px] text-slate-600">
                            <div>{totals.sizePercents[sz]}</div>
                            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-indigo-500 transition-all duration-200"
                                style={{ width: `${Math.min(100, pctNum)}%` }}
                              />
                            </div>
                          </td>
                        );
                      })}
                      <td className="py-1 text-center align-top font-mono font-bold text-slate-700">
                        <div>100%</div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full w-full rounded-full bg-slate-400" />
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {!readOnly && (
                <div className="mt-2.5 border-t border-slate-100 pt-2">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <Sliders className="h-3 w-3 text-indigo-500" />
                      Assortment Ratio Presets
                    </span>
                    <span className="rounded border border-indigo-100 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                      Live Ratio: {totals.totalQuantity > 0 ? totals.ratioDisplay : "—"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onApplyBatchRecommendation("bell")}
                      className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
                      Bell Curve (Standard)
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyBatchRecommendation("core")}
                      className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Core Sizes Focus
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyBatchRecommendation("uniform")}
                      className="flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      Even Run (Flat)
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Order Financial Breakdown, Advance Deposit & Order Remarks */}
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-indigo-600" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Advance Deposit &amp; Terms
                  </h3>
                </div>
                {formData.id && onOpenAdvanceModal && !readOnly && (
                  <button
                    type="button"
                    onClick={onOpenAdvanceModal}
                    className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    Collect / Manage Advance
                  </button>
                )}
              </div>

              {!formData.id ? (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                      Booking Advance (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={readOnly}
                      value={formData.initialAdvanceAmount ?? 0}
                      onChange={(e) => onFieldChange("initialAdvanceAmount", Number(e.target.value || 0))}
                      className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-right font-mono text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                      Payment Mode
                    </label>
                    <select
                      disabled={readOnly}
                      value={formData.initialAdvanceMode || "CASH"}
                      onChange={(e) => onFieldChange("initialAdvanceMode", e.target.value)}
                      className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="CREDIT_CARD">Credit Card</option>
                      <option value="DEBIT_CARD">Debit Card</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                      Reference / UTR #
                    </label>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={formData.initialAdvanceRef || ""}
                      onChange={(e) => onFieldChange("initialAdvanceRef", e.target.value)}
                      placeholder="Receipt / UTR..."
                      className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <span className="text-slate-600">Advance Held on Order</span>
                  <span className="font-mono font-bold text-emerald-700">
                    ₹{advanceHeld.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              )}

              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                    Delivery Terms
                  </label>
                  <select
                    disabled={readOnly}
                    value={formData.deliveryTerms || "Door Delivery"}
                    onChange={(e) => onFieldChange("deliveryTerms", e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                  >
                    <option value="Door Delivery">Door Delivery</option>
                    <option value="Store Pickup">Store Pickup</option>
                    <option value="Ex-Works">Ex-Works</option>
                    <option value="Courier / Transport">Courier / Transport</option>
                  </select>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-slate-500">
                    Payment Terms
                  </label>
                  <select
                    disabled={readOnly}
                    value={formData.paymentTerms || "Net 30"}
                    onChange={(e) => onFieldChange("paymentTerms", e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                  >
                    <option value="Immediate / Cash">Immediate / Cash</option>
                    <option value="Against Delivery">Against Delivery</option>
                    <option value="Net 15">Net 15</option>
                    <option value="Net 30">Net 30</option>
                    <option value="Net 45">Net 45</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export { DEFAULT_SIZEWISE_SIZES, SIZE_SCALE_PRESETS, recommendSizeAssortment };
