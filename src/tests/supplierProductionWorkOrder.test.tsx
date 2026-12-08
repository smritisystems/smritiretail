import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { POPrintPreviewModal } from "../components/purchase/POPrintPreviewModal";
import { SupplierProductionWorkOrderA4 } from "../print_engine/templates/SupplierProductionWorkOrderA4";
import type { PurchaseOrderHeader, PurchaseOrderSizePivotRow } from "../components/purchase/types";

describe("Supplier Production Work Order print", () => {
  it("prints Item Master size quantities and specs without PO prices or buyer barcode labels", () => {
    const html = renderToStaticMarkup(
      <SupplierProductionWorkOrderA4
        data={{
          workOrderReference: "PO-42-WO",
          purchaseOrderNumber: "PO-42",
          issueDate: "07 Dec 2026",
          supplierName: "Example Footwear Manufacturer",
          deliveryLocation: "Main Warehouse",
          deliveryDate: "21 Dec 2026",
          companyName: "Example Retail",
          sizeSystem: "as configured in Item Master",
          items: [
            {
              articleNo: "WALK-101",
              productName: "Walking Shoe",
              color: "Black",
              sizeQuantities: { "6": 10, "7": 12, "8": 0 },
              totalQty: 22,
              specifications: { Upper: "Leather", Outsole: "Rubber" },
            },
          ],
        }}
      />
    );

    expect(html).toContain("Supplier Production Work Order");
    expect(html).toContain("PO-42-WO");
    expect(html).toContain("Linked Purchase Order: PO-42");
    expect(html).toContain("WALK-101");
    expect(html).toContain("Upper: Leather");
    expect(html).toContain("Outsole: Rubber");
    expect(html).toContain("Total pairs: 22");
    expect(html).toContain("Do not apply the buyer&#x27;s registered GS1/barcode labels");
    expect(html).toContain("obtain written clarification from the buyer");
    expect(html).toContain("not a tax invoice");
    expect(html).not.toContain("Rate");
    expect(html).not.toContain("Amount");
    expect(html).not.toContain(">8<");
  });

  it("appends the supplier work order to footwear PO print preview by default", () => {
    const header: PurchaseOrderHeader = {
      documentType: "Purchase Order",
      prefix: "PO",
      orderNumber: "42",
      orderDate: "2026-12-07",
      supplierId: "SUP-1",
      supplierName: "Example Footwear Manufacturer",
      billTo: "Example Retail",
      deliveryDate: "2026-12-21",
      leadTimeDays: 14,
      deliveryLocation: "Main Warehouse",
      commonTaxPercent: 5,
      paymentTerms: "30 Days",
      freightCharges: "Paid by Supplier",
      specialInstructions: "",
    };
    const sizePivotRows: PurchaseOrderSizePivotRow[] = [
      {
        id: "line-1",
        sNo: 1,
        articleNo: "WALK-101",
        product: "Walking Shoe",
        brand: "Example",
        style: "WALK-101",
        color: "Black",
        sizeQuantities: { "6": 10, "7": 12 },
        totalQty: 22,
        gstPercent: 5,
        rate: 1050,
        totalValue: 23100,
      },
    ];

    const html = renderToStaticMarkup(
      <POPrintPreviewModal
        isOpen
        onClose={() => undefined}
        header={header}
        lineItems={[]}
        sizePivotRows={sizePivotRows}
        activeTab="pivot"
        vendor={{ id: "SUP-1", name: "Example Footwear Manufacturer" }}
      />
    );

    expect(html).toContain("po-preview-include-supplier-work-order");
    expect(html).toContain("Supplier Production Work Order");
    expect(html).toContain("PO-42-WO");
    expect(html).toContain("Do not apply the buyer&#x27;s registered GS1/barcode labels");
    expect(html).not.toContain("Please ensure all items are packed with size stickers and barcode labels.");
    expect(html.indexOf("PURCHASE ORDER")).toBeLessThan(
      html.indexOf("Supplier Production Work Order")
    );
  });

  it("does not print a work order for provisional articles that are not in Item Master", () => {
    const header = {
      documentType: "Purchase Order",
      prefix: "PO",
      orderNumber: "43",
      orderDate: "2026-12-07",
      supplierId: "SUP-1",
      supplierName: "Example Footwear Manufacturer",
      billTo: "Example Retail",
      deliveryDate: "2026-12-21",
      leadTimeDays: 14,
      deliveryLocation: "Main Warehouse",
      commonTaxPercent: 5,
      paymentTerms: "30 Days",
      freightCharges: "Paid by Supplier",
      specialInstructions: "",
    } satisfies PurchaseOrderHeader;
    const provisionalRow = {
      id: "line-1",
      sNo: 1,
      articleNo: "NEW-ARTICLE",
      product: "New Shoe",
      brand: "Example",
      style: "NEW-ARTICLE",
      color: "Black",
      sizeQuantities: { "6": 10 },
      totalQty: 10,
      gstPercent: 5,
      rate: 1050,
      totalValue: 10500,
      isNewArticle: true,
    } satisfies PurchaseOrderSizePivotRow;

    const html = renderToStaticMarkup(
      <POPrintPreviewModal
        isOpen
        onClose={() => undefined}
        header={header}
        lineItems={[]}
        sizePivotRows={[provisionalRow]}
        activeTab="pivot"
        vendor={{ id: "SUP-1", name: "Example Footwear Manufacturer" }}
      />
    );

    expect(html).toContain("Work Order print requires articles and variants saved in Item Master first.");
    expect(html).not.toContain("Supplier Production Work Order");
  });
});
