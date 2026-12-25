// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";

import { Button, Badge, Card, ConfirmDialog, EmptyState } from "../components/ui";
import * as poTab from "../components/purchase/PoSizewiseTab";
import * as poHelpers from "../components/purchase/poSizewiseHelpers";
import { BillingMobileCartCards } from "../components/billing/BillingMobileCartCards";
import { GrnMobileReceivingCards } from "../components/purchase/GrnMobileReceivingCards";
import { BarcodeStudioTab } from "../components/BarcodeStudioTab";
import {
  BARCODE_STUDIO_TABS,
  getNextStudioTabId,
  normalizeBarcodePrintCount,
  formatBarcodeMrpTag,
} from "../components/barcode/barcodePrintHelpers";

describe("Phase 3 P2 Modular UI, Floor Cards & Barcode Unification Suite", () => {
  it("1. renders shared ui primitives using theme tokens and exports dialogs/empty states", () => {
    const html = renderToStaticMarkup(
      <Card>
        <Badge tone="success">OK</Badge>
        <Badge tone="warning">PPV</Badge>
        <Button variant="primary" loading>
          Save
        </Button>
      </Card>
    );

    expect(html).toContain("bg-theme-surface-1");
    expect(html).toContain("bg-theme-success-bg");
    expect(html).toContain("bg-theme-warning-bg");
    expect(html).toContain("bg-theme-primary");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Working...");
    expect(typeof ConfirmDialog).toBe("function");
    expect(typeof EmptyState).toBe("function");
  });

  it("2. extracts pure PoSizewise helpers with 100% re-export parity and sticky first columns", () => {
    expect(poTab.getFootwearGstRate).toBe(poHelpers.getFootwearGstRate);
    expect(poTab.getNextMatrixFocusTarget).toBe(poHelpers.getNextMatrixFocusTarget);
    expect(poTab.buildGroupedSizewiseLines).toBe(poHelpers.buildGroupedSizewiseLines);
    expect(poTab.calculateSizewiseSummaryTotals).toBe(poHelpers.calculateSizewiseSummaryTotals);

    const poSource = fs.readFileSync(
      path.resolve("src/components/purchase/PoSizewiseTab.tsx"),
      "utf8"
    );
    expect(poSource).toContain("md:sticky md:left-0");
    expect(poSource).toContain("md:sticky md:left-8");
    expect(poSource).toContain("min-w-[70px] w-[70px]");
    expect(poSource).toContain("bg-indigo-100 dark:bg-indigo-950 border-r");
  });

  it("3. renders BillingMobileCartCards below md and hides desktop BillingTerm table below md", () => {
    const html = renderToStaticMarkup(
      <BillingMobileCartCards
        items={[
          {
            id: "line-1",
            sNo: 1,
            stockNo: "FW-SHAHID-40",
            barcode: "890123456001",
            itemDescription: "Shahid Comfort Loafer",
            article: "ART-900",
            color: "Tan",
            size: "40",
            rate: 500,
            qty: 2,
            value: 1000,
            discPercent: 10,
            discAmt: 100,
            gstPercentage: 5,
            total: 945,
            priceLevel: "SELLING_PRICE",
            salesStaff: "Raju",
          },
        ]}
        selectedRowIndex={0}
        editingLineId={null}
        isReadOnlyView={false}
        visibleInvoiceColumns={["barcode", "article", "color", "size"]}
        salesStaffOptions={[{ value: "Raju", label: "S01 · Raju" }]}
        onSelectRow={() => {}}
        onDoubleClickRow={() => {}}
        onRemoveItem={() => {}}
        onChangeSalesperson={() => {}}
      />
    );

    expect(html).toContain('aria-label="Mobile invoice item cards"');
    expect(html).toContain("block md:hidden");
    expect(html).toContain("Shahid Comfort Loafer");
    expect(html).toContain("S01 · Raju");
    expect(html).toContain("col-span-2 sm:col-span-4");

    const billingSource = fs.readFileSync(
      path.resolve("src/components/billing/BillingTerm.tsx"),
      "utf8"
    );
    expect(billingSource).toContain("<BillingMobileCartCards");
    expect(billingSource).toContain("hidden md:block min-h-0 min-w-0 flex-1 overflow-auto");
  });

  it("4. renders touch-friendly GrnMobileReceivingCards with RMA & PPV badges", () => {
    const row = {
      rowId: "grn-1",
      product_id: "prod-1",
      item_id: "item-1",
      code: "FW-TAN-40",
      name: "Classic Formal Shoe",
      size: "40",
      color: "Tan",
      quantity_ordered: 10,
      quantity_received: 8,
      quantity_damaged: 1,
      cost_price: 500,
      invoice_rate: 525,
      trade_discount: 0,
      gst_rate: 5,
      mrp: 1499,
      warehouse_location_id: "BIN-A1",
    };

    const html = renderToStaticMarkup(
      <GrnMobileReceivingCards
        rows={[row]}
        allLines={[row]}
        lineMetrics={[{ accepted: 7 }]}
        lineAllocations={[{ landedCost: 540 }]}
        lastScannedRowId="grn-1"
        onAddProduct={() => {}}
        onUpdateLine={() => {}}
        onOpenWhyThisCost={() => {}}
        onOpenRma={() => {}}
        onRemoveLine={() => {}}
      />
    );

    expect(html).toContain('aria-label="Mobile GRN receiving cards"');
    expect(html).toContain("block md:hidden");
    expect(html).toContain("PPV");
    expect(html).toContain("Create RMA");
    expect(html).toContain('data-field-key="quantity_received"');
    expect(html).toContain('data-field-key="quantity_damaged"');
    expect(html).toContain('data-field-key="invoice_rate"');
    expect(html).toContain("Landed: ₹540.00");

    const grnSource = fs.readFileSync(
      path.resolve("src/components/purchase/GrnReceiptTab.tsx"),
      "utf8"
    );
    expect(grnSource).toContain("<GrnMobileReceivingCards");
    expect(grnSource).toContain("hidden md:block overflow-x-auto");
    expect(grnSource).toContain("flex-wrap items-center justify-between gap-2.5");
  });

  it("6. guards GlobalHeader brand/nav overflow, CtxInspectorHUD footer offset, and VisualLabelDesign policy list query", () => {
    const headerSrc = fs.readFileSync(
      path.resolve("src/components/shell/GlobalHeader.tsx"),
      "utf8"
    );
    expect(headerSrc).toContain("shrink-0 min-w-fit pr-2 border-r border-white/20 overflow-visible");
    const menuBarSrc = fs.readFileSync(
      path.resolve("src/components/shell/EnterpriseMenuBar.tsx"),
      "utf8"
    );
    expect(menuBarSrc).toContain("relative min-w-0 flex-1 mx-2");

    const hudSrc = fs.readFileSync(
      path.resolve("src/components/drilldown/CtxInspectorHUD.tsx"),
      "utf8"
    );
    expect(hudSrc).toContain("fixed bottom-28 right-4");

    const designerSrc = fs.readFileSync(
      path.resolve("src/components/barcode/VisualLabelDesign.tsx"),
      "utf8"
    );
    expect(designerSrc).toContain('"/api/v1/governed-logic/policies"');
    expect(designerSrc).not.toContain('"/api/v1/governed-logic/policies/POLICY_BARCODE_COST_MASK"');
  });

  it("5. unifies BarcodeStudioTab with WAI-ARIA tablist and shared barcode print helpers", () => {
    const html = renderToStaticMarkup(<BarcodeStudioTab products={[]} />);

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Barcode studio workspaces"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain("Print Labels Studio");
    expect(html).toContain("Visual Label Designer");
    expect(html).toContain("Batch Tag &amp; Barcode Printing");
    expect(html).toContain("PRN / ZPL Script Compiler");
    expect(BARCODE_STUDIO_TABS).toHaveLength(4);
    expect(getNextStudioTabId("print-studio", "ArrowRight")).toBe("visual-designer");
    expect(getNextStudioTabId("print-studio", "ArrowLeft")).toBe("script-compiler");
    expect(normalizeBarcodePrintCount(0)).toBe(1);
    expect(normalizeBarcodePrintCount(25)).toBe(25);
    expect(formatBarcodeMrpTag(999)).toBe("MRP: ₹999/- (Incl. of all taxes)");
  });
});
