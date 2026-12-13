// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.1.0
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";

import { HeaderMappingEngine } from "../lib/headerMapping/HeaderMappingEngine";
import { SMRITI_ITEM_MASTER_FIELDS } from "../lib/headerMapping/HeaderAliasRegistry";
import { parseBarcodeDelimitedText } from "../components/BarcodeManagementTab";
import { ItemCatalogGrid } from "../components/itemMaster/ItemCatalogGrid";
import {
  buildArticleCatalogIndex,
  extractItemMasterGs1Barcode,
} from "../components/purchase/articleFiltering";
import { PoSizewiseTab } from "../components/purchase/PoSizewiseTab";
import { POPrintPreviewModal } from "../components/purchase/POPrintPreviewModal";
import { F2DispatcherProvider } from "../context/F2DispatcherContext";
import type { Product } from "../types";

const mockApiFetchV1 = vi.hoisted(() => vi.fn());

vi.mock("../lib/apiFetchV1.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/apiFetchV1")>();
  return {
    ...actual,
    apiFetchV1: mockApiFetchV1,
    getTenantCompanyContext: () => ({
      companyName: "Test Footwear Co.",
      companyAddress: "123 Market St, Mumbai",
      companyGstin: "27AAACT1234A1Z5",
      companyEmail: "ops@testfootwear.example",
      companyPhone: "9999999999",
      companyLogoUrl: null,
    }),
  };
});

async function flushMicrotasks() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("System Lookup Barcode Classification & Size-wise PO Strict GS1 Isolation", () => {
  beforeEach(() => {
    localStorage.clear();
    mockApiFetchV1.mockReset();
    mockApiFetchV1.mockImplementation(async (path: string, opts?: any) => {
      if (path.includes("/masters/lookup/barcode_classification/values")) {
        return {
          master_type_code: "barcode_classification",
          values: [
            { id: "mv-gs1", code: "GS1", name: "GS1" },
            { id: "mv-unreg", code: "UNREGISTERED", name: "Unregistered" },
            { id: "mv-ean", code: "EAN", name: "EAN" },
          ],
        };
      }
      if (path.includes("/attributes/definitions")) return [];
      if (path.includes("/purchase/orders/next-number")) return { suggested_order_no: "001" };
      if (path.includes("/warehouses")) return [];
      if (path.includes("/purchase/orders") && opts?.method === "POST") {
        return { id: "po-gs1-test", order_no: "PO-001", status: "DRAFT" };
      }
      return [];
    });
  });

  it("1. extractItemMasterGs1Barcode strictly reads verified GS1 and rejects EAN/UNREGISTERED/code fallback", () => {
    expect(
      extractItemMasterGs1Barcode({
        code: "ART-EAN-40",
        barcode: "4006381333931",
        barcodes: [
          { id: "b1", barcode: "4006381333931", classificationCode: "EAN", isActive: true },
          { id: "b2", barcode: "INT-001", classificationCode: "UNREGISTERED", isActive: true },
        ],
      })
    ).toBeUndefined();

    expect(
      extractItemMasterGs1Barcode({
        code: "ART-INACTIVE-40",
        barcode: "8901234567890",
        barcodes: [
          { id: "b1", barcode: "8901234567890", classificationCode: "GS1", isActive: false },
        ],
      })
    ).toBeUndefined();

    expect(
      extractItemMasterGs1Barcode({
        code: "ART-GS1-40",
        barcode: "INT-001",
        barcodes: [
          { id: "b1", barcode: "INT-001", classificationCode: "UNREGISTERED", isActive: true },
          { id: "b2", barcode: "8901234567890", classificationCode: "gs1", isActive: true },
        ],
      })
    ).toBe("8901234567890");

    expect(
      extractItemMasterGs1Barcode({
        code: "ART-GS1-PROP",
        barcode: "4006381333931",
        gs1Barcode: "8909998887771",
      })
    ).toBe("8909998887771");
  });

  it("2. HeaderMappingEngine & parseBarcodeDelimitedText map 3-column and single-column + type inputs", () => {
    const engine = new HeaderMappingEngine(SMRITI_ITEM_MASTER_FIELDS);
    const wideRes = engine.mapHeaders(
      ["StyleCode", "ProductName", "GS1", "Unregistered", "EAN"],
      "ITEM_MASTER"
    );
    expect(wideRes.columns.find((c) => c.sourceHeader === "GS1")?.mappedFieldKey).toBe("gs1_barcode");
    expect(wideRes.columns.find((c) => c.sourceHeader === "Unregistered")?.mappedFieldKey).toBe("unregistered_barcode");
    expect(wideRes.columns.find((c) => c.sourceHeader === "EAN")?.mappedFieldKey).toBe("ean_barcode");

    const singleRes = engine.mapHeaders(
      ["StyleCode", "ProductName", "Barcode", "Barcode_Classification"],
      "ITEM_MASTER"
    );
    expect(singleRes.columns.find((c) => c.sourceHeader === "Barcode")?.mappedFieldKey).toBe("barcode");
    expect(singleRes.columns.find((c) => c.sourceHeader === "Barcode_Classification")?.mappedFieldKey).toBe(
      "barcode_classification"
    );

    const parsed = parseBarcodeDelimitedText(
      "Barcode\tSKU\tClassification\n8901234567890\tSKU-1\tgs1\nINT-99\tSKU-2\tunregistered\n4006381333931\tSKU-3\tEan"
    );
    expect(parsed).toEqual([
      { barcode: "8901234567890", sku: "SKU-1", classificationCode: "GS1", state: "READY" },
      { barcode: "INT-99", sku: "SKU-2", classificationCode: "UNREGISTERED", state: "READY" },
      { barcode: "4006381333931", sku: "SKU-3", classificationCode: "EAN", state: "READY" },
    ]);
  });

  it("3. ItemCatalogGrid displays classification badge + '+N more' pill and opens SkuBarcodesModal to add/delete barcodes", async () => {
    const variantBarcodes = [
      { id: "bc-gs1", barcode: "8901234567890", classificationCode: "GS1", isActive: true, isPrimary: true },
      { id: "bc-ean", barcode: "4006381333931", classificationCode: "EAN", isActive: true, isPrimary: false },
      { id: "bc-unreg", barcode: "INT-101", classificationCode: "UNREGISTERED", isActive: true, isPrimary: false },
    ];
    mockApiFetchV1.mockImplementation(async (path: string, opts?: any) => {
      if (path.includes("/masters/lookup/barcode_classification/values")) {
        return {
          values: [
            { id: "mv-gs1", code: "GS1", name: "GS1" },
            { id: "mv-unreg", code: "UNREGISTERED", name: "Unregistered" },
            { id: "mv-ean", code: "EAN", name: "EAN" },
          ],
        };
      }
      if (path.includes("/item-domain/item-variants/var-1/barcodes") && (!opts || !opts.method || opts.method === "GET")) {
        return [...variantBarcodes];
      }
      if (path.includes("/item-domain/item-barcodes") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        const created = {
          id: "bc-ean-2",
          barcode: body.barcode,
          classification_code: body.classification_code,
          is_active: true,
        };
        variantBarcodes.push({
          id: "bc-ean-2",
          barcode: body.barcode,
          classificationCode: body.classification_code,
          isActive: true,
          isPrimary: false,
        });
        return created;
      }
      if (path.includes("/item-domain/item-barcodes/bc-unreg") && opts?.method === "DELETE") {
        return { status: "deleted", barcode_id: "bc-unreg" };
      }
      return [];
    });

    const products: Product[] = [
      {
        id: "prod-1",
        code: "ART10-BLK-40",
        name: "Derby Classic Black 40",
        price: 2499,
        costPrice: 1200,
        mrp: 2999,
        stock: 10,
        barcode: "8901234567890",
        gs1Barcode: "8901234567890",
        item_variant_id: "var-1",
        barcodes: [...variantBarcodes],
        category: "Footwear",
        brand: "SMRITI",
        color: "BLACK",
        size: "40",
        styleCode: "ART10",
      } as any,
    ];

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<ItemCatalogGrid products={products} />);
    });
    await flushMicrotasks();

    // Primary barcode + GS1 badge + "+2 more" pill visible
    expect(container.textContent).toContain("8901234567890");
    expect(container.textContent).toContain("GS1");
    const moreBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("+2 more")
    );
    expect(moreBtn).toBeDefined();

    // Open modal
    await act(async () => {
      moreBtn!.click();
    });
    await flushMicrotasks();

    expect(container.textContent).toContain("SKU Barcodes — ART10-BLK-40");
    expect(container.textContent).toContain("4006381333931");
    expect(container.textContent).toContain("INT-101");

    // Verify 1-GS1 guard blocks adding a second active GS1 barcode via inline dialog message
    const selectEl = container.querySelector('select[aria-label="Barcode classification"]') as HTMLSelectElement;
    const barcodeInput = container.querySelector('input[aria-label="New barcode value"]') as HTMLInputElement;
    expect(selectEl).toBeTruthy();
    expect(barcodeInput).toBeTruthy();

    await act(async () => {
      const selectSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      selectSetter?.call(selectEl, "GS1");
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      inputSetter?.call(barcodeInput, "8901234567999");
      barcodeInput.dispatchEvent(new Event("input", { bubbles: true }));
      barcodeInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const addBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.getAttribute("type") === "submit" && b.textContent?.trim() === "Add"
    );
    expect(addBtn).toBeDefined();
    await act(async () => {
      addBtn!.click();
    });
    await flushMicrotasks();
    expect(container.textContent).toContain("Only one active GS1 barcode is allowed per SKU");

    // Add another EAN barcode
    await act(async () => {
      const selectSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      selectSetter?.call(selectEl, "EAN");
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      inputSetter?.call(barcodeInput, "4006381999999");
      barcodeInput.dispatchEvent(new Event("input", { bubbles: true }));
      barcodeInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await act(async () => {
      addBtn!.click();
    });
    await flushMicrotasks();

    expect(
      mockApiFetchV1.mock.calls.some(
        ([p, o]) => p === "/item-domain/item-barcodes" && o?.method === "POST"
      )
    ).toBe(true);

    // Delete unregistered barcode
    const removeBtn = container.querySelector('button[aria-label="Remove barcode INT-101"]') as HTMLButtonElement;
    expect(removeBtn).toBeTruthy();
    await act(async () => {
      removeBtn.click();
    });
    await flushMicrotasks();

    expect(
      mockApiFetchV1.mock.calls.some(
        ([p, o]) => p.includes("/item-domain/item-barcodes/bc-unreg") && o?.method === "DELETE"
      )
    ).toBe(true);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("4. PoSizewiseTab shows GS1 when verified, shows '—' when absent without fallback or save blocking", async () => {
    let savedPayload: any = null;
    const products: Product[] = [
      {
        id: "p-ean",
        code: "ART-EAN-40",
        name: "EAN Only Article",
        price: 1500,
        costPrice: 800,
        mrp: 1500,
        stock: 0,
        barcode: "4006381333931",
        gs1Barcode: undefined,
        barcodes: [
          { id: "b-ean", barcode: "4006381333931", classificationCode: "EAN", isActive: true },
          { id: "b-unreg", barcode: "INT-777", classificationCode: "UNREGISTERED", isActive: true },
        ],
        category: "Footwear",
        unit: "Pair",
        styleCode: "ART-EAN",
        color: "BLACK",
        size: "40",
        gstPercentage: 12,
      } as any,
      {
        id: "p-gs1",
        code: "ART-GS1-40",
        name: "GS1 Registered Article",
        price: 1800,
        costPrice: 950,
        mrp: 1800,
        stock: 0,
        barcode: "INT-888",
        gs1Barcode: "8901234567890",
        barcodes: [
          { id: "b-gs1", barcode: "8901234567890", classificationCode: "GS1", isActive: true },
          { id: "b-unreg-2", barcode: "INT-888", classificationCode: "UNREGISTERED", isActive: true },
        ],
        category: "Footwear",
        unit: "Pair",
        styleCode: "ART-GS1",
        color: "BLACK",
        size: "40",
        gstPercentage: 12,
      } as any,
    ];

    const index = buildArticleCatalogIndex(products);
    expect(index.articleMap.get("ART-EAN")?.gs1Barcode).toBeUndefined();
    expect(index.articleMap.get("ART-GS1")?.gs1Barcode).toBe("8901234567890");

    mockApiFetchV1.mockImplementation(async (path: string, opts?: any) => {
      if (path.includes("/inventory/")) {
        return {
          items: products.map((p: any) => ({
            ...p,
            style_code: p.styleCode,
            gst_rate: p.gstPercentage,
            gst_percentage: p.gstPercentage,
            gs1_barcode: p.gs1Barcode,
            cost_price: p.costPrice,
          })),
        };
      }
      if (path.includes("/vendors") || path.includes("/suppliers")) {
        return [{ id: "sup-1", name: "Acme Footwear Supplier" }];
      }
      if (path.includes("/purchase/orders/next-number")) return { suggested_order_no: "001" };
      if (path.includes("/warehouses")) return [];
      if (path.includes("/purchase/orders") && opts?.method === "POST") {
        savedPayload = JSON.parse(opts.body);
        return { id: "po-saved-gs1", order_no: "PO-001", status: "DRAFT" };
      }
      return [];
    });

    const notifications: Array<{ title: string; message: string; type?: string }> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <F2DispatcherProvider>
          <PoSizewiseTab
            products={products}
            suppliers={[{ id: "sup-1", name: "Acme Footwear Supplier" } as any]}
            sizes={["40", "41"]}
            initialHeader={{ supplierId: "sup-1", supplierName: "Acme Footwear Supplier", orderNumber: "001" }}
            onClose={() => {}}
            onNotification={(title, message, type) => notifications.push({ title, message, type })}
            initialLines={[
              {
                id: "line-ean",
                sNo: 1,
                itemCode: "ART-EAN-40",
                articleNo: "ART-EAN",
                barcode: "4006381333931",
                gs1Barcode: undefined,
                product: "EAN Only Article",
                brand: "SMRITI",
                style: "ART-EAN",
                shade: "BLACK",
                unit: "Pair",
                sizeQuantities: { "40": 3, "41": 0 },
                totalQty: 3,
                rate: 800,
                stockOnHand: 0,
                taxPercent: 12,
                netValue: 2400,
                deliveryDate: "2026-12-15",
                originalProduct: products[0],
              },
              {
                id: "line-gs1",
                sNo: 2,
                itemCode: "ART-GS1-40",
                articleNo: "ART-GS1",
                barcode: "INT-888",
                gs1Barcode: "8901234567890",
                product: "GS1 Registered Article",
                brand: "SMRITI",
                style: "ART-GS1",
                shade: "BLACK",
                unit: "Pair",
                sizeQuantities: { "40": 2, "41": 0 },
                totalQty: 2,
                rate: 950,
                stockOnHand: 0,
                taxPercent: 12,
                netValue: 1900,
                deliveryDate: "2026-12-15",
                originalProduct: products[1],
              },
            ]}
          />
        </F2DispatcherProvider>
      );
    });
    await flushMicrotasks();

    // UI shows GS1: — for ART-EAN and GS1: 8901234567890 for ART-GS1, and never falls back to 4006381333931 or INT-888
    expect(container.textContent).toContain("GS1: —");
    expect(container.textContent).toContain("GS1: 8901234567890");
    expect(container.textContent).not.toContain("4006381333931");
    expect(container.textContent).not.toContain("INT-888");

    // Save Draft succeeds (not blocked by missing GS1 on line 1)
    const saveDraftBtn = container.querySelector<HTMLButtonElement>("#sw-save-draft-btn");
    expect(saveDraftBtn).not.toBeNull();
    await act(async () => {
      saveDraftBtn!.click();
    });
    await flushMicrotasks();

    expect({ savedPayload, notifications }).toSatisfy((v: any) => v.savedPayload !== null);
    expect(savedPayload.items).toHaveLength(2);
    const eanSaved = savedPayload.items.find((i: any) => i.article_no === "ART-EAN");
    const gs1Saved = savedPayload.items.find((i: any) => i.article_no === "ART-GS1");
    expect(eanSaved.gs1_barcode).toBeUndefined();
    expect(eanSaved.barcode).toBeUndefined();
    expect(gs1Saved.gs1_barcode).toBe("8901234567890");
    expect(gs1Saved.barcode).toBe("8901234567890");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("5. POPrintPreviewModal Supplier Work Order remains free of buyer GS1 and non-GS1 barcodes", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <POPrintPreviewModal
          isOpen={true}
          onClose={() => {}}
          activeTab="pivot"
          initialTemplateId="supplier-work-order"
          header={{
            documentType: "Purchase Order",
            prefix: "PO",
            orderNumber: "777",
            orderDate: "2026-12-09",
            supplierId: "sup-1",
            supplierName: "Acme Footwear Factory",
            billTo: "Main Store",
            deliveryDate: "2026-12-20",
            leadTimeDays: 11,
            deliveryLocation: "Main Warehouse",
            commonTaxPercent: 12,
            paymentTerms: "30 Days",
            freightCharges: "Paid by Supplier",
            specialInstructions: "",
          }}
          lineItems={[
            {
              id: "wo-l1",
              sNo: 1,
              stockNo: "ART-WO-GS1",
              barcode: "8901234567890",
              product: "Hidden Name",
              brand: "SMRITI",
              style: "ART-WO-GS1",
              shade: "BLACK",
              size: "40",
              fibre: "",
              colourBase: "BLACK",
              styling: "ART-WO-GS1",
              rate: 950,
              orderQty: 6,
              freeQty: 0,
              unit: "Pair",
              discountPercent: 0,
              discountAmount: 0,
              value: 5700,
              stockOnHand: 0,
              taxPercent: 12,
              taxAmount: 684,
              addOnPercent: 0,
              addOnAmount: 0,
              totalValue: 6384,
              deliveryDate: "2026-12-20",
            },
          ]}
          sizePivotRows={[
            {
              id: "wo-r1",
              sNo: 1,
              articleNo: "ART-WO-GS1",
              product: "Hidden Name",
              brand: "SMRITI",
              style: "ART-WO-GS1",
              color: "BLACK",
              sizeQuantities: { "40": 6 },
              totalQty: 6,
              gstPercent: 12,
              rate: 950,
              totalValue: 5700,
            },
          ]}
        />
      );
    });
    await flushMicrotasks();

    const modalText = document.body.textContent || "";
    expect(modalText).toContain("Supplier Production Work Order");
    expect(modalText).toContain("ART-WO-GS1");
    expect(modalText).not.toContain("8901234567890");
    expect(modalText).not.toContain("4006381333931");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("6. PoSizewiseTab replaces single barcode with multi-size GS1 pill and opens popout showing all sizes", async () => {
    const products: Product[] = [
      {
        id: "p-m36",
        code: "CH-MULTI-BEIGE-36",
        name: "Multi Sandal Beige 36",
        price: 1500,
        costPrice: 700,
        mrp: 1500,
        stock: 0,
        barcode: "8901111111116",
        gs1Barcode: "8901111111116",
        barcodes: [{ id: "b36", barcode: "8901111111116", classificationCode: "GS1", isActive: true }],
        category: "Footwear",
        unit: "Pair",
        styleCode: "CH-MULTI",
        color: "BEIGE",
        size: "36",
        gstPercentage: 5,
      } as any,
      {
        id: "p-m37",
        code: "CH-MULTI-BEIGE-37",
        name: "Multi Sandal Beige 37",
        price: 1500,
        costPrice: 700,
        mrp: 1500,
        stock: 0,
        barcode: "8902222222223",
        gs1Barcode: "8902222222223",
        barcodes: [{ id: "b37", barcode: "8902222222223", classificationCode: "GS1", isActive: true }],
        category: "Footwear",
        unit: "Pair",
        styleCode: "CH-MULTI",
        color: "BEIGE",
        size: "37",
        gstPercentage: 5,
      } as any,
      {
        id: "p-m38",
        code: "CH-MULTI-BEIGE-38",
        name: "Multi Sandal Beige 38",
        price: 1500,
        costPrice: 700,
        mrp: 1500,
        stock: 0,
        barcode: "4006381333999",
        gs1Barcode: undefined,
        barcodes: [{ id: "b38", barcode: "4006381333999", classificationCode: "EAN", isActive: true }],
        category: "Footwear",
        unit: "Pair",
        styleCode: "CH-MULTI",
        color: "BEIGE",
        size: "38",
        gstPercentage: 5,
      } as any,
    ];

    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.includes("/inventory/")) {
        return {
          items: products.map((p: any) => ({
            ...p,
            style_code: p.styleCode,
            gst_rate: p.gstPercentage,
            gst_percentage: p.gstPercentage,
            gs1_barcode: p.gs1Barcode,
            cost_price: p.costPrice,
          })),
        };
      }
      if (path.includes("/vendors") || path.includes("/suppliers")) {
        return [{ id: "sup-1", name: "Acme Footwear Supplier" }];
      }
      if (path.includes("/purchase/orders/next-number")) return { suggested_order_no: "002" };
      if (path.includes("/warehouses")) return [];
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <F2DispatcherProvider>
          <PoSizewiseTab
            products={products}
            suppliers={[{ id: "sup-1", name: "Acme Footwear Supplier" } as any]}
            sizes={["36", "37", "38"]}
            initialHeader={{ supplierId: "sup-1", supplierName: "Acme Footwear Supplier", orderNumber: "002" }}
            onClose={() => {}}
            onNotification={() => {}}
            initialLines={[
              {
                id: "line-multi",
                sNo: 1,
                itemCode: "CH-MULTI-BEIGE-36",
                articleNo: "CH-MULTI",
                barcode: "8901111111116",
                gs1Barcode: "8901111111116",
                product: "Multi Sandal Beige",
                brand: "SMRITI",
                style: "CH-MULTI",
                shade: "BEIGE",
                unit: "Pair",
                sizeQuantities: { "36": 4, "37": 6, "38": 0 },
                totalQty: 10,
                rate: 700,
                stockOnHand: 0,
                taxPercent: 5,
                netValue: 7000,
                deliveryDate: "2026-12-15",
                originalProduct: products[0],
              },
            ]}
          />
        </F2DispatcherProvider>
      );
    });
    await flushMicrotasks();

    // Multi-size row displays summary count instead of a single raw barcode
    expect(container.textContent).toContain("GS1 (2/3 sizes)");
    expect(container.textContent).not.toContain("GS1: 8901111111116");
    expect(container.textContent).not.toContain("4006381333999");

    // Clicking pill opens the popout modal listing every size's SKU and barcode
    const pillBtn = container.querySelector(
      'button[aria-label="View size-wise barcodes for CH-MULTI BEIGE"]'
    ) as HTMLButtonElement;
    expect(pillBtn).toBeTruthy();

    await act(async () => {
      pillBtn.click();
    });
    await flushMicrotasks();

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain("Size-wise Barcodes — CH-MULTI / BEIGE");
    expect(dialog.textContent).toContain("2 of 3 variants have verified GS1 barcodes");
    expect(dialog.textContent).toContain("CH-MULTI-BEIGE-36");
    expect(dialog.textContent).toContain("8901111111116");
    expect(dialog.textContent).toContain("CH-MULTI-BEIGE-37");
    expect(dialog.textContent).toContain("8902222222223");
    expect(dialog.textContent).toContain("CH-MULTI-BEIGE-38");
    expect(dialog.textContent).toContain("— Missing");
    expect(dialog.textContent).toContain("EAN:4006381333999");

    // Close modal cleanly
    const closeBtn = dialog.querySelector('button[aria-label="Close barcode popout"]') as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    await flushMicrotasks();
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("7. SkuBarcodesModal enforces role & transaction lock status cleanly", async () => {
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.includes("/item-domain/lookups")) {
        return {
          dimensions: {
            barcode_classification: [
              { code: "GS1", name: "GS1 (Verified)" },
              { code: "UNREGISTERED", name: "Unregistered" },
              { code: "EAN", name: "EAN" },
            ],
          },
        };
      }
      if (path.includes("/item-domain/item-barcodes")) {
        return [
          {
            id: "bc-locked",
            barcode: "8901234567890",
            classification_code: "GS1",
            is_primary: true,
            is_active: true,
            can_delete: false,
            delete_blocked_reason: "Locked by 2 Sales Invoice item(s)",
          },
          {
            id: "bc-free",
            barcode: "INT-FREE-1",
            classification_code: "UNREGISTERED",
            is_primary: false,
            is_active: true,
            can_delete: true,
            delete_blocked_reason: null,
          },
        ];
      }
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const product = {
      id: "prod-lock-1",
      code: "ART-LOCK-40",
      name: "Locked Article 40",
      price: 1500,
      mrp: 1500,
      stock: 5,
      barcode: "8901234567890",
      item_variant_id: "var-lock-1",
      barcodes: [],
      category: "Footwear",
    } as any;

    // 1) Manager sees locked primary GS1 + removable secondary alias + Add form
    await act(async () => {
      root.render(<ItemCatalogGrid products={[product]} currentUser={{ role: "MANAGER", name: "Store Mgr" }} />);
    });
    await flushMicrotasks();

    const manageBtn = container.querySelector('button[data-testid="sku-barcode-manage-ART-LOCK-40"]') as HTMLButtonElement;
    expect(manageBtn).toBeTruthy();
    await act(async () => {
      manageBtn.click();
    });
    await flushMicrotasks();

    expect(container.textContent).toContain("Locked");
    expect(container.querySelector('button[aria-label="Barcode 8901234567890 locked"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Remove barcode INT-FREE-1"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="New barcode value"]')).toBeTruthy();

    await act(async () => {
      root.unmount();
    });

    // 2) Cashier cannot delete or add barcodes
    const root2 = createRoot(container);
    await act(async () => {
      root2.render(<ItemCatalogGrid products={[product]} currentUser={{ role: "CASHIER", name: "Counter Cashier" }} />);
    });
    await flushMicrotasks();
    const manageBtn2 = container.querySelector('button[data-testid="sku-barcode-manage-ART-LOCK-40"]') as HTMLButtonElement;
    await act(async () => {
      manageBtn2.click();
    });
    await flushMicrotasks();

    expect(container.querySelector('button[aria-label="Remove barcode INT-FREE-1"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Barcode INT-FREE-1 locked"]')).toBeTruthy();
    expect(container.querySelector('input[aria-label="New barcode value"]')).toBeNull();
    expect(container.textContent).toContain("Only Inventory Manager, Manager, or Admin roles can add or remove barcodes.");

    await act(async () => {
      root2.unmount();
    });
    container.remove();
  });

  it("8. SkuBarcodesModal enforces multi-level tri-state Print Permission (Inherit / Yes / No)", async () => {
    let customRule: boolean | null = null;
    mockApiFetchV1.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path.includes("/item-domain/lookups")) {
        return {
          dimensions: {
            barcode_classification: [
              { code: "GS1", name: "GS1 (Verified)" },
              { code: "UNREGISTERED", name: "Unregistered" },
            ],
          },
        };
      }
      if (path.includes("/print-permission") && opts?.method === "PATCH") {
        const body = JSON.parse(String(opts.body || "{}"));
        customRule = body.allow_barcode_print === undefined ? null : body.allow_barcode_print;
        const effAllow = customRule === null ? false : Boolean(customRule);
        return {
          id: "bc-nong-1",
          barcode: "INT-888-NOGS1",
          classification_code: "UNREGISTERED",
          allow_barcode_print: customRule,
          allow_non_gs1_print: effAllow,
          allow_print: effAllow,
          resolved_print_source: customRule === null ? "SYSTEM_DEFAULT" : "BARCODE",
        };
      }
      if (path.includes("/item-domain/item-barcodes")) {
        const effAllow = customRule === null ? false : Boolean(customRule);
        return [
          {
            id: "bc-gs1-1",
            barcode: "8901234567890",
            classification_code: "GS1",
            is_primary: true,
            is_active: true,
            allow_barcode_print: null,
            allow_non_gs1_print: false,
            allow_print: true,
            resolved_print_source: "GS1_DEFAULT",
          },
          {
            id: "bc-nong-1",
            barcode: "INT-888-NOGS1",
            classification_code: "UNREGISTERED",
            is_primary: false,
            is_active: true,
            allow_barcode_print: customRule,
            allow_non_gs1_print: effAllow,
            allow_print: effAllow,
            resolved_print_source: customRule === null ? "SYSTEM_DEFAULT" : "BARCODE",
          },
        ];
      }
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const product = {
      id: "prod-perm-1",
      code: "ART-PERM-40",
      name: "Print Perm Sandal 40",
      price: 1500,
      mrp: 1500,
      stock: 5,
      barcode: "8901234567890",
      item_variant_id: "var-perm-1",
      barcodes: [],
      category: "Footwear",
    } as any;

    await act(async () => {
      root.render(<ItemCatalogGrid products={[product]} currentUser={{ role: "MANAGER", name: "Store Mgr" }} />);
    });
    await flushMicrotasks();

    const manageBtn = container.querySelector('button[data-testid="sku-barcode-manage-ART-PERM-40"]') as HTMLButtonElement;
    await act(async () => {
      manageBtn.click();
    });
    await flushMicrotasks();

    // GS1 defaults to Inherit (Print: Yes); UNREGISTERED defaults to Inherit (Print: No)
    const gs1Select = container.querySelector('select[aria-label="Print permission for 8901234567890"]') as HTMLSelectElement;
    const nonGs1Select = container.querySelector('select[aria-label="Print permission for INT-888-NOGS1"]') as HTMLSelectElement;
    expect(gs1Select).toBeTruthy();
    expect(nonGs1Select).toBeTruthy();
    expect(gs1Select.value).toBe("INHERIT");
    expect(nonGs1Select.value).toBe("INHERIT");
    expect(nonGs1Select.options[0].textContent).toContain("Inherit (Print: No)");

    // Manager switches Non-GS1 to YES -> PATCH allow_barcode_print: true
    await act(async () => {
      nonGs1Select.value = "YES";
      nonGs1Select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flushMicrotasks();

    expect(mockApiFetchV1).toHaveBeenCalledWith(
      "/item-domain/item-barcodes/bc-nong-1/print-permission",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ allow_barcode_print: true }),
      })
    );
    expect(nonGs1Select.value).toBe("YES");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
