/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-08
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildGroupedSizewiseLines,
  computeSizewiseLineNetValue,
  getFootwearGstRate,
  isFootwearCatalogItem,
} from "../components/purchase/PoSizewiseTab";
import { ArticleMappingReviewDialog } from "../components/purchase/ArticleMappingReviewDialog";
import { POPrintPreviewModal } from "../components/purchase/POPrintPreviewModal";
import { PrintLabelsStudio } from "../components/barcode/PrintLabelsStudio";
import type { PurchaseOrderHeader, PurchaseOrderSizePivotRow, SizewisePOLine } from "../components/purchase/types";

describe("Footwear PO -> Work Order -> GRN Barcode Governance Suite", () => {
  it("1. computes per-size basic costs accurately when sizes have distinct rates", () => {
    const sizeQuantities = { "36": 10, "37": 12, "38": 8 };
    const sizeRates = { "36": 500, "37": 525, "38": 550 };

    // 10 * 500 (5,000) + 12 * 525 (6,300) + 8 * 550 (4,400) = 15,700 (Excl. GST)
    const netValue = computeSizewiseLineNetValue(sizeQuantities, sizeRates, 500, ["36", "37", "38"]);
    expect(netValue).toBe(15700);

    const line: SizewisePOLine = {
      id: "line-1",
      sNo: 1,
      itemCode: "WALK-101-BLK",
      articleNo: "WALK-101",
      product: "Walk Comfort",
      brand: "Tattly",
      style: "WALK-101",
      shade: "BLACK",
      unit: "Pair",
      sizeQuantities,
      sizeRates,
      totalQty: 30,
      rate: 500,
      stockOnHand: 0,
      taxPercent: 5,
      netValue,
      deliveryDate: "2026-12-15",
    };

    const grouped = buildGroupedSizewiseLines([line], ["36", "37", "38"], 5);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].totalQty).toBe(30);
    expect(grouped[0].netValue).toBe(15700);
    expect(grouped[0].sizeRates).toEqual(sizeRates);
  });

  it("2. renders standalone Supplier Work Order without commercial pricing", () => {
    const header: PurchaseOrderHeader = {
      documentType: "Purchase Order",
      prefix: "PO",
      orderNumber: "2026-001",
      orderDate: "2026-12-08",
      supplierId: "SUP-1",
      supplierName: "Apex Footwear Makers",
      billTo: "Main Store",
      deliveryDate: "2026-12-20",
      leadTimeDays: 12,
      deliveryLocation: "Mumbai Warehouse",
      commonTaxPercent: 5,
      paymentTerms: "90 Days",
      freightCharges: "Paid by Supplier",
      specialInstructions: "Pack pair-wise without barcode labels",
    };
    const rows: PurchaseOrderSizePivotRow[] = [
      {
        id: "r-1",
        sNo: 1,
        articleNo: "WALK-101",
        product: "Walk Comfort",
        brand: "Tattly",
        style: "WALK-101",
        color: "BLACK",
        sizeQuantities: { "36": 10, "37": 12 },
        sizeRates: { "36": 500, "37": 525 },
        totalQty: 22,
        gstPercent: 5,
        rate: 500,
        totalValue: 11300,
        heelType: "Block 1.5in",
        upperMaterial: "Vegan Leather",
        outsoleMaterial: "TPR",
      },
    ];

    const html = renderToStaticMarkup(
      <POPrintPreviewModal
        isOpen={true}
        onClose={() => {}}
        header={header}
        lineItems={[]}
        sizePivotRows={rows}
        activeTab="pivot"
        initialTemplateId="supplier-work-order"
        customCompanyProfile={{ name: "Tattly Threads" }}
      />
    );

    expect(html).toContain("Supplier Work Order Only (Price-Free A4)");
    expect(html).toContain("WALK-101");
    expect(html).toContain("BLACK");
    expect(html).not.toContain("11,300");
  });

  it("3. locks PrintLabelsStudio to Posted GRN gate by default without bypass controls", () => {
    const html = renderToStaticMarkup(<PrintLabelsStudio />);
    expect(html).toContain("Posted GRN Gate Active");
    expect(html).toContain("print-studio-grn-select");
    expect(html).not.toContain("Add Custom Item");
    expect(html).not.toContain("Import CSV / Text");
    expect(html).not.toContain("Load Variants");
  });

  it("4. applies GST-Exclusive 5% footwear slab at ₹500 rate", () => {
    expect(isFootwearCatalogItem({ unit: "Pair", product: "Classic Sandal" })).toBe(true);
    expect(getFootwearGstRate(500)).toBe(5);
    expect(getFootwearGstRate(550)).toBe(5);
    expect(getFootwearGstRate(2501)).toBe(18);
  });

  it("5. disables provisional/custom article creation in ArticleMappingReviewDialog under strict Item Master mode", () => {
    const html = renderToStaticMarkup(
      <ArticleMappingReviewDialog
        isOpen={true}
        strictItemMasterOnly={true}
        initialValue={{
          articleNo: "SND-18",
          productName: "Classic Sandal",
          category: "Footwear",
          brand: "Tattly",
          hsnCode: "6402",
          gstRate: "5",
          unit: "Pair",
          rate: "500",
          mrp: "1299",
          color: "BLACK",
          heelType: "Flat",
          upperMaterial: "Synthetic",
          outsoleMaterial: "TPR",
          imageUrl: "",
        }}
        options={[]}
        onClose={() => {}}
        onApply={() => {}}
      />
    );
    expect(html).toContain("Creating new items or custom fields inside a PO is disabled.");
    expect(html).not.toContain("custom values are allowed");
    expect(html).not.toContain("provisional PO article");
    expect(html).not.toContain("Add provisional PO line");
    expect(html).toContain("Apply existing match");
  });
});
