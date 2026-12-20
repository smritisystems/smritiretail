/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * @SmritiCapability({ entity: "ledger", capability: "ledger.helpers", role: "ADAPTER", canonicalOwner: "src/components/global/ledger/LedgerScreen.tsx" })
 */

import { LedgerColumn } from "./types.ts";
import { ExportColumnDefinition } from "../../export/types.ts";

export type LedgerDatePreset = "today" | "yesterday" | "this_month" | "last_30" | "clear";

export interface LedgerDateRange {
  startDate: string;
  endDate: string;
}

export interface LedgerKpiMetrics {
  totalInQty: number;
  totalOutQty: number;
  totalInVal: number;
  totalOutVal: number;
  totalMovementVal: number;
  totalMovedQty: number;
  netQty: number;
}

export function computeLedgerDatePresetRange(
  preset: LedgerDatePreset,
  now: Date = new Date(),
): LedgerDateRange {
  if (preset === "clear") {
    return { startDate: "", endDate: "" };
  }
  if (preset === "today") {
    const todayStr = now.toISOString().split("T")[0];
    return { startDate: todayStr, endDate: todayStr };
  }
  if (preset === "yesterday") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const yStr = y.toISOString().split("T")[0];
    return { startDate: yStr, endDate: yStr };
  }
  if (preset === "this_month") {
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return {
      startDate: startOfMonth.toISOString().split("T")[0],
      endDate: now.toISOString().split("T")[0],
    };
  }
  const past = new Date(now);
  past.setDate(past.getDate() - 30);
  return {
    startDate: past.toISOString().split("T")[0],
    endDate: now.toISOString().split("T")[0],
  };
}

export function extractLedgerDynamicAttributes<T extends Record<string, any>>(items: T[]) {
  const brands = new Set<string>();
  const colors = new Set<string>();
  const sizes = new Set<string>();

  items.forEach((item) => {
    if (item.brand && item.brand !== "—" && item.brand !== "-") brands.add(item.brand);
    if (item.color && item.color !== "—" && item.color !== "-") colors.add(item.color);
    if (item.size && item.size !== "—" && item.size !== "-") sizes.add(item.size);
  });

  return {
    brands: Array.from(brands).sort(),
    colors: Array.from(colors).sort(),
    sizes: Array.from(sizes).sort((a, b) => {
      const numA = parseFloat(a);
      const numB = parseFloat(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b);
    }),
  };
}

export function extractUniqueColumnValues<T extends Record<string, any>>(
  items: T[],
  colKey: string,
): Array<{ value: string; count: number }> {
  const counts: Record<string, number> = {};
  items.forEach((item) => {
    const raw = item[colKey];
    const valStr = raw !== undefined && raw !== null && String(raw).trim() !== "" ? String(raw) : "—";
    counts[valStr] = (counts[valStr] || 0) + 1;
  });

  return Object.keys(counts)
    .map((val) => ({ value: val, count: counts[val] }))
    .sort((a, b) => {
      const numA = parseFloat(a.value);
      const numB = parseFloat(b.value);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.value.localeCompare(b.value);
    });
}

export function buildLedgerSearchSuggestions<T extends Record<string, any>>(
  items: T[],
  searchQuery: string,
): Array<{ label: string; field: string; type: string }> {
  if (!searchQuery.trim() || searchQuery.trim().length < 2) return [];
  const q = searchQuery.toLowerCase().trim();
  const suggestions: { label: string; field: string; type: string }[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (suggestions.length >= 10) break;

    const candidates = [
      { val: item.barcode, type: "Barcode", field: "barcode" },
      { val: item.sku, type: "SKU", field: "sku" },
      { val: item.style_code, type: "Style", field: "style_code" },
      { val: item.product_name, type: "Product", field: "product_name" },
      { val: item.brand, type: "Brand", field: "brand" },
      { val: item.color, type: "Color", field: "color" },
      { val: item.size, type: "Size", field: "size" },
      { val: item.movement_type, type: "Transaction", field: "movement_type" },
      { val: item.reference_doc_no, type: "Ref Doc", field: "reference_doc_no" },
      { val: item.reference_doc_id, type: "Ref Doc ID", field: "reference_doc_id" },
      { val: item.date || (item.created_at ? String(item.created_at).split("T")[0] : undefined), type: "Date", field: "date" },
    ];

    for (const c of candidates) {
      if (c.val && typeof c.val === "string" && c.val !== "—" && c.val.toLowerCase().includes(q)) {
        const key = `${c.type}:${c.val}`;
        if (!seen.has(key)) {
          seen.add(key);
          suggestions.push({ label: c.val, type: c.type, field: c.field });
          if (suggestions.length >= 10) break;
        }
      }
    }
  }
  return suggestions;
}

export function filterAndSortLedgerItems<T extends Record<string, any>>(
  items: T[],
  opts: {
    searchQuery: string;
    activeFilters: Record<string, string>;
    columnFilters: Record<string, string[]>;
    dateRange: LedgerDateRange;
    searchFields?: (keyof T | string)[];
    sortField: string | null;
    sortDirection: "asc" | "desc" | null;
  },
): T[] {
  const { searchQuery, activeFilters, columnFilters, dateRange, searchFields, sortField, sortDirection } = opts;

  const filtered = items.filter((item) => {
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const fields = searchFields || Object.keys(item);
      const matches = fields.some((field) => {
        const val = item[field as keyof T];
        return val !== undefined && val !== null && String(val).toLowerCase().includes(q);
      });
      if (!matches) return false;
    }

    for (const [key, val] of Object.entries(activeFilters)) {
      if (val !== "ALL" && val !== "") {
        const itemVal = item[key];
        if (String(itemVal || "").toLowerCase() !== String(val).toLowerCase()) {
          return false;
        }
      }
    }

    for (const [colKey, allowedVals] of Object.entries(columnFilters)) {
      if (allowedVals && allowedVals.length > 0) {
        const raw = item[colKey];
        const valStr = raw !== undefined && raw !== null && String(raw).trim() !== "" ? String(raw) : "—";
        if (!allowedVals.includes(valStr)) {
          return false;
        }
      }
    }

    if (dateRange.startDate) {
      const itemDate = item.created_at || item.timestamp || item.date;
      if (itemDate && new Date(itemDate) < new Date(dateRange.startDate)) {
        return false;
      }
    }
    if (dateRange.endDate) {
      const itemDate = item.created_at || item.timestamp || item.date;
      if (itemDate && new Date(itemDate) > new Date(dateRange.endDate + "T23:59:59")) {
        return false;
      }
    }

    return true;
  });

  if (sortField && sortDirection) {
    filtered.sort((a, b) => {
      const valA = a[sortField];
      const valB = b[sortField];

      if (valA === valB) return 0;
      if (valA === null || valA === undefined || valA === "—") return 1;
      if (valB === null || valB === undefined || valB === "—") return -1;

      const numA = typeof valA === "number" ? valA : parseFloat(String(valA));
      const numB = typeof valB === "number" ? valB : parseFloat(String(valB));

      if (!isNaN(numA) && !isNaN(numB)) {
        return sortDirection === "asc" ? numA - numB : numB - numA;
      }

      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      return sortDirection === "asc" ? strA.localeCompare(strB) : strB.localeCompare(strA);
    });
  }

  return filtered;
}

export function calculateLedgerTotals<T extends Record<string, any>>(rows: T[]): Record<string, number> {
  const sums: Record<string, number> = {};
  rows.forEach((row) => {
    Object.keys(row).forEach((k) => {
      const raw = row[k];
      const num = typeof raw === "number" ? raw : parseFloat(String(raw));
      if (!isNaN(num)) {
        sums[k] = (sums[k] || 0) + num;
      }
    });
  });
  return sums;
}

export function resolveLedgerGrandTotals<T extends Record<string, any>>(
  filteredItems: T[],
  serverTotals: Record<string, number> | null,
  columnFilters: Record<string, string[]>,
): Record<string, number> {
  if (serverTotals && Object.keys(columnFilters).length === 0) {
    return {
      ...serverTotals,
      in_qty: serverTotals.total_in_qty || 0,
      out_qty: serverTotals.total_out_qty || 0,
      total_value: serverTotals.total_movement_value || 0,
      in_value: serverTotals.total_in_value || 0,
      out_value: serverTotals.total_out_value || 0,
    };
  }
  return calculateLedgerTotals(filteredItems);
}

export function computeLedgerKpiMetrics<T extends Record<string, any>>(
  filteredItems: T[],
  serverTotals: Record<string, number> | null,
  columnFilters: Record<string, string[]>,
): LedgerKpiMetrics {
  if (serverTotals && Object.keys(columnFilters).length === 0) {
    return {
      totalInQty: serverTotals.total_in_qty || 0,
      totalOutQty: serverTotals.total_out_qty || 0,
      totalInVal: serverTotals.total_in_value || 0,
      totalOutVal: serverTotals.total_out_value || 0,
      totalMovementVal: serverTotals.total_movement_value || 0,
      totalMovedQty: serverTotals.total_moved_qty || 0,
      netQty: serverTotals.net_qty || 0,
    };
  }

  let totalInQty = 0;
  let totalOutQty = 0;
  let totalInVal = 0;
  let totalOutVal = 0;
  let totalMovementVal = 0;

  filteredItems.forEach((item: any) => {
    totalInQty += parseFloat(item.in_qty) || 0;
    totalOutQty += parseFloat(item.out_qty) || 0;
    totalInVal += parseFloat(item.in_value) || 0;
    totalOutVal += parseFloat(item.out_value) || 0;
    totalMovementVal += parseFloat(item.total_value) || 0;
  });

  return {
    totalInQty,
    totalOutQty,
    totalInVal,
    totalOutVal,
    totalMovementVal,
    totalMovedQty: totalInQty + totalOutQty,
    netQty: totalInQty - totalOutQty,
  };
}

export function buildLedgerExportColumns<T>(
  visibleColumns: LedgerColumn<T>[],
): ExportColumnDefinition[] {
  return visibleColumns.map((c) => {
    const lower = c.key.toLowerCase();
    let dt: any = "text";
    if (
      lower.includes("amount") ||
      lower.includes("balance") ||
      lower.includes("rate") ||
      lower.includes("price") ||
      lower.includes("total") ||
      lower.includes("val")
    ) {
      dt = "currency";
    } else if (lower.includes("date") || lower.includes("time") || lower.includes("timestamp")) {
      dt = "datetime";
    } else if (lower.includes("qty") || lower.includes("quantity") || lower.includes("count") || lower.includes("stock")) {
      dt = "number";
    } else if (lower.includes("percentage") || lower.includes("tax_rate") || lower.includes("taxrate")) {
      dt = "percentage";
    }
    return {
      key: c.key,
      label: c.label,
      align: c.align,
      datatype: dt,
      isSummary: dt === "currency" || dt === "number",
      isVisible: true,
    };
  });
}
