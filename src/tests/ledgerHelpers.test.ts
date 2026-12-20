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
 */

import { describe, it, expect } from "vitest";
import {
  buildLedgerExportColumns,
  buildLedgerSearchSuggestions,
  calculateLedgerTotals,
  computeLedgerDatePresetRange,
  computeLedgerKpiMetrics,
  extractLedgerDynamicAttributes,
  extractUniqueColumnValues,
  filterAndSortLedgerItems,
  resolveLedgerGrandTotals,
} from "../components/global/ledger/ledgerHelpers";

describe("MOD-08 ledgerHelpers", () => {
  const sampleRows = [
    {
      sku: "SKU-2",
      product_name: "Beta Shoe",
      brand: "Apex",
      color: "Black",
      size: "10",
      movement_type: "IN",
      in_qty: 5,
      out_qty: 0,
      in_value: 2500,
      out_value: 0,
      total_value: 2500,
      created_at: "2026-12-10T10:00:00Z",
    },
    {
      sku: "SKU-1",
      product_name: "Alpha Sandal",
      brand: "Bolt",
      color: "Brown",
      size: "8",
      movement_type: "OUT",
      in_qty: 0,
      out_qty: 2,
      in_value: 0,
      out_value: 1200,
      total_value: 1200,
      created_at: "2026-12-11T10:00:00Z",
    },
  ];

  it("extracts sorted dynamic attributes and numeric-aware unique column values", () => {
    const attrs = extractLedgerDynamicAttributes(sampleRows);
    expect(attrs.brands).toEqual(["Apex", "Bolt"]);
    expect(attrs.sizes).toEqual(["8", "10"]);

    const uniqueSizes = extractUniqueColumnValues(sampleRows, "size");
    expect(uniqueSizes.map((u) => u.value)).toEqual(["8", "10"]);
  });

  it("filters, searches, and sorts numerically and lexicographically", () => {
    const filtered = filterAndSortLedgerItems(sampleRows, {
      searchQuery: "",
      activeFilters: { movement_type: "ALL" },
      columnFilters: {},
      dateRange: { startDate: "", endDate: "" },
      sortField: "size",
      sortDirection: "asc",
    });
    expect(filtered.map((r) => r.sku)).toEqual(["SKU-1", "SKU-2"]);

    const onlyOut = filterAndSortLedgerItems(sampleRows, {
      searchQuery: "alpha",
      activeFilters: { movement_type: "OUT" },
      columnFilters: {},
      dateRange: { startDate: "2026-12-11", endDate: "2026-12-11" },
      sortField: null,
      sortDirection: null,
    });
    expect(onlyOut).toHaveLength(1);
    expect(onlyOut[0].sku).toBe("SKU-1");
  });

  it("computes page totals, server vs client grand totals, and KPI metrics", () => {
    const sums = calculateLedgerTotals(sampleRows);
    expect(sums.in_qty).toBe(5);
    expect(sums.out_qty).toBe(2);
    expect(sums.total_value).toBe(3700);

    const kpiLocal = computeLedgerKpiMetrics(sampleRows, null, {});
    expect(kpiLocal.netQty).toBe(3);
    expect(kpiLocal.totalMovedQty).toBe(7);
    expect(kpiLocal.totalMovementVal).toBe(3700);

    const serverTotals = {
      total_in_qty: 20,
      total_out_qty: 8,
      total_in_value: 10000,
      total_out_value: 4000,
      total_movement_value: 14000,
      total_moved_qty: 28,
      net_qty: 12,
    };
    const kpiServer = computeLedgerKpiMetrics(sampleRows, serverTotals, {});
    expect(kpiServer.totalInQty).toBe(20);
    expect(resolveLedgerGrandTotals(sampleRows, serverTotals, {}).total_value).toBe(14000);
    // Column filter falls back to local rows
    expect(resolveLedgerGrandTotals(sampleRows, serverTotals, { brand: ["Apex"] }).total_value).toBe(3700);
  });

  it("builds search suggestions, date presets, and export column definitions", () => {
    expect(buildLedgerSearchSuggestions(sampleRows, "alpha")[0].label).toBe("Alpha Sandal");
    expect(computeLedgerDatePresetRange("clear")).toEqual({ startDate: "", endDate: "" });
    const cols = buildLedgerExportColumns([
      { key: "total_amount", label: "Amount" },
      { key: "voucher_date", label: "Date" },
      { key: "in_qty", label: "In Qty" },
      { key: "gst_percentage", label: "GST %" },
    ]);
    expect(cols.map((c) => c.datatype)).toEqual(["currency", "datetime", "number", "percentage"]);
  });
});
