/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.5.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Phase 3 Godowns Setup & Multi-Godown Matrix Tests
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildProductByGodownMatrix,
  type BatchStockEntry,
  type SizeMatrixProductSummary,
} from "../utils/stockTransferAllocation.ts";

describe("Phase 3 — Unified Stores & Godowns Setup + Multi-Godown Stock Matrix", () => {
  it("pivots BatchStock rows into Item x Godown matrix columns accurately", () => {
    const warehouses = [
      { id: "wh-1", code: "SHOP", name: "Shop Floor" },
      { id: "wh-2", code: "MAIN", name: "Back Godown" },
    ];
    const products = new Map<string, SizeMatrixProductSummary>([
      [
        "p-1",
        {
          id: "p-1",
          sku: "SHOE-42",
          name: "Runner Shoe",
          size: "42",
          purchase_price: 500,
        },
      ],
    ]);
    const batches: BatchStockEntry[] = [
      {
        id: "b1",
        warehouse_id: "wh-1",
        product_id: "p-1",
        batch_no: "B1",
        quantity: 6,
        reserved_quantity: 1,
        damaged_quantity: 0,
        available_quantity: 5,
        purchase_rate: 500,
      },
      {
        id: "b2",
        warehouse_id: "wh-2",
        product_id: "p-1",
        batch_no: "B2",
        quantity: 10,
        reserved_quantity: 0,
        damaged_quantity: 0,
        available_quantity: 10,
        purchase_rate: 500,
      },
    ];

    const rows = buildProductByGodownMatrix(batches, warehouses, products);
    expect(rows).toHaveLength(1);
    expect(rows[0].sku).toBe("SHOE-42");
    expect(rows[0].totalAvailable).toBe(15);
    expect(rows[0].byWarehouse).toEqual({ "wh-1": 5, "wh-2": 10 });
    expect(rows[0].totalValue).toBe(7500);
  });

  it("verifies StoreDirectoryWs, GodownManagementPanel, Menu, and RPT-INV-001 Phase 3 wiring", () => {
    const storeWsSrc = fs.readFileSync(
      path.resolve("src/components/store/StoreDirectoryWs.tsx"),
      "utf8"
    );
    expect(storeWsSrc).toContain("GodownManagementPanel");
    expect(storeWsSrc).toContain('"godowns"');

    const godownPanelSrc = fs.readFileSync(
      path.resolve("src/components/store/GodownManagementPanel.tsx"),
      "utf8"
    );
    expect(godownPanelSrc).toContain("is_default_for_branch");
    expect(godownPanelSrc).toContain("Default for Billing");

    const fetcherSrc = fs.readFileSync(
      path.resolve("src/components/reports/reportDataFetcher.ts"),
      "utf8"
    );
    expect(fetcherSrc).toContain("/inventory-reports/balance?zero_stock=true&include_locations=true");

    const invViewSrc = fs.readFileSync(
      path.resolve("src/components/reports/views/InventoryAndMatrixViews.tsx"),
      "utf8"
    );
    expect(invViewSrc).not.toContain("Single-Location Canonical");
    expect(invViewSrc).toContain("toggle-rpt-godown-matrix");
    expect(invViewSrc).toContain("PAGE_SIZE = 50");
    expect(invViewSrc).toContain(".slice(0, 10)");

    const navSrc = fs.readFileSync(
      path.resolve("src/components/shell/navigationAccess.ts"),
      "utf8"
    );
    expect(navSrc).toContain('"store-godowns"');
  });
});
