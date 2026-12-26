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
 * Classification: Internal — Phase 2 Stock Shifting, Size Matrix & WMS Mode Tests
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  allocateBatchesForTransfer,
  getAvailableQtyForProductInWarehouse,
  groupSizeMatrixVariants,
  type BatchStockEntry,
  type SizeMatrixProductSummary,
} from "../utils/stockTransferAllocation.ts";

describe("Phase 2 — SMRITI Retail OS Stock Shifting & Size-wise Goods Outwards", () => {
  const sampleBatches: BatchStockEntry[] = [
    {
      id: "bs-late",
      warehouse_id: "wh-main",
      product_id: "prod-1",
      batch_no: "BATCH-DEC",
      expiry_date: "2027-12-31",
      quantity: 10,
      reserved_quantity: 2,
      damaged_quantity: 1,
      available_quantity: 7,
      purchase_rate: 450,
    },
    {
      id: "bs-early",
      warehouse_id: "wh-main",
      product_id: "prod-1",
      batch_no: "BATCH-OCT",
      expiry_date: "2027-10-01",
      quantity: 5,
      reserved_quantity: 0,
      damaged_quantity: 0,
      available_quantity: 5,
      purchase_rate: 440,
    },
    {
      id: "bs-other-wh",
      warehouse_id: "wh-floor",
      product_id: "prod-1",
      batch_no: "BATCH-FLR",
      expiry_date: "2027-05-01",
      quantity: 20,
      reserved_quantity: 0,
      damaged_quantity: 0,
      available_quantity: 20,
      purchase_rate: 450,
    },
  ];

  it("auto-allocates requested quantity across FEFO batches without manual batch typing", () => {
    expect(getAvailableQtyForProductInWarehouse("prod-1", "wh-main", sampleBatches)).toBe(12);

    const res = allocateBatchesForTransfer("prod-1", "wh-main", 9, sampleBatches);
    expect(res.shortfall).toBe(0);
    expect(res.allocatedQty).toBe(9);
    expect(res.lines).toEqual([
      { product_id: "prod-1", batch_no: "BATCH-OCT", quantity: 5, unit_cost: 440 },
      { product_id: "prod-1", batch_no: "BATCH-DEC", quantity: 4, unit_cost: 450 },
    ]);
  });

  it("reports exact shortfall when requested qty exceeds source godown balance", () => {
    const res = allocateBatchesForTransfer("prod-1", "wh-main", 15, sampleBatches);
    expect(res.totalAvailable).toBe(12);
    expect(res.allocatedQty).toBe(12);
    expect(res.shortfall).toBe(3);
  });

  it("groups style and shade variants into sorted Size Matrix columns", () => {
    const catalog: SizeMatrixProductSummary[] = [
      { id: "p-42", sku: "SNK-42", name: "Sport Sneaker", brand: "Nike", style_code: "SNK-01", color: "Black", size: "42" },
      { id: "p-39", sku: "SNK-39", name: "Sport Sneaker", brand: "Nike", style_code: "SNK-01", color: "Black", size: "39" },
      { id: "p-40", sku: "SNK-40", name: "Sport Sneaker", brand: "Nike", style_code: "SNK-01", color: "Black", size: "40" },
      { id: "p-white", sku: "SNK-40W", name: "Sport Sneaker", brand: "Nike", style_code: "SNK-01", color: "White", size: "40" },
    ];

    const groups = groupSizeMatrixVariants(catalog, "SNK-01");
    expect(groups).toHaveLength(2);
    const blackGroup = groups.find((g) => g.color === "Black")!;
    expect(blackGroup.variants.map((v) => v.sizeLabel)).toEqual(["39", "40", "42"]);
  });

  it("verifies WmsStudioTab, MenuBar, TabRenderer, BillingTerm, and StockTransferStudioModal Phase 2 wiring", () => {
    const wmsSrc = fs.readFileSync(path.resolve("src/components/wms/WmsStudioTab.tsx"), "utf8");
    expect(wmsSrc).toContain("SimpleStockShiftingWorkspace");
    expect(wmsSrc).toContain("locationUi.wmsAdvancedMode");
    expect(wmsSrc).toContain("back-to-simple-mode-btn");

    const menuSrc = fs.readFileSync(path.resolve("src/components/shell/EnterpriseMenuBar.tsx"), "utf8");
    expect(menuSrc).toContain('moduleId: "goods-outwards"');
    expect(menuSrc).toContain('moduleId: "goods-outwards-sizewise"');
    expect(menuSrc).toContain('moduleId: "stock-shifting"');

    const tabSrc = fs.readFileSync(path.resolve("src/components/shell/TabRenderer.tsx"), "utf8");
    expect(tabSrc).toContain('case "stock-shifting":');
    expect(tabSrc).toContain('initialMode="outwards-sizewise"');

    const billingSrc = fs.readFileSync(path.resolve("src/components/billing/BillingTerm.tsx"), "utf8");
    expect(billingSrc).toContain("dispatch-warehouse-badge");
    expect(billingSrc).toContain("shouldAllowDispatchOverride");

    const modalSrc = fs.readFileSync(path.resolve("src/components/inventory/StockTransferStudioModal.tsx"), "utf8");
    expect(modalSrc).toContain("allocateBatchesForTransfer");
    expect(modalSrc).toContain('t.status === "IN_TRANSIT"');

    const navSrc = fs.readFileSync(path.resolve("src/components/shell/navigationAccess.ts"), "utf8");
    expect(navSrc).toContain('"stock-shifting":');
    expect(navSrc).toContain('"goods-outwards":');
    expect(navSrc).toContain('"goods-outwards-sizewise":');
  });
});
