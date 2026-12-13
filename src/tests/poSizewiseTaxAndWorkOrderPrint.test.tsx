// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.38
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
import { renderToStaticMarkup } from "react-dom/server";

import {
  buildArticleCatalogIndex,
  extractItemMasterGstRate,
} from "../components/purchase/articleFiltering";
import { isTaxRateMissing } from "../components/purchase/poSizewiseHelpers";
import { PoSizewiseTab } from "../components/purchase/PoSizewiseTab";
import { POPrintPreviewModal } from "../components/purchase/POPrintPreviewModal";
import { F2DispatcherProvider } from "../context/F2DispatcherContext";
import { SupplierProductionWorkOrderA4 } from "../print_engine/templates/SupplierProductionWorkOrderA4";
import type { Product } from "../types";
import type {
  PurchaseOrderHeader,
  PurchaseOrderLineItem,
  PurchaseOrderSizePivotRow,
} from "../components/purchase/types";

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

describe("Size-wise PO Product Name removal, Item Master Tax Precedence & Work Order PO Print Layout", () => {
  beforeEach(() => {
    localStorage.clear();
    mockApiFetchV1.mockReset();
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.includes("/purchase/orders/next-number")) {
        return { suggested_order_no: "001" };
      }
      if (path.includes("/warehouses")) return [];
      if (path.includes("/purchase/orders")) return { id: "po-new-1", order_no: "PO-001", status: "DRAFT" };
      return [];
    });
  });

  it("1. extractItemMasterGstRate resolves all field aliases, preserves 0%, and returns undefined when missing", () => {
    expect(extractItemMasterGstRate({ gstPercentage: 12 })).toBe(12);
    expect(extractItemMasterGstRate({ gst_percentage: "18" })).toBe(18);
    expect(extractItemMasterGstRate({ gstRate: 0 })).toBe(0);
    expect(extractItemMasterGstRate({ tax_rate: 5 })).toBe(5);
    expect(extractItemMasterGstRate({ taxPercent: 28 })).toBe(28);
    expect(extractItemMasterGstRate({ gstPercentage: null, gst_rate: "" })).toBeUndefined();
    expect(extractItemMasterGstRate({})).toBeUndefined();

    expect(isTaxRateMissing(undefined)).toBe(true);
    expect(isTaxRateMissing(null)).toBe(true);
    expect(isTaxRateMissing("")).toBe(true);
    expect(isTaxRateMissing(NaN)).toBe(true);
    expect(isTaxRateMissing(0)).toBe(false);
    expect(isTaxRateMissing(12)).toBe(false);

    const catalogProducts = [
      {
        id: "v-12",
        code: "ART12-BLK-40",
        name: "Secret Product Alpha",
        price: 1500,
        costPrice: 800, // <= 2500 footwear, previously coerced to 5%
        stock: 0,
        category: "Footwear",
        unit: "Pair",
        color: "BLACK",
        size: "40",
        gstRate: 12,
      } as unknown as Product,
      {
        id: "v-miss",
        code: "ARTMISS-TAN-40",
        name: "Secret Missing Tax Product",
        price: 1200,
        costPrice: 600,
        stock: 0,
        category: "Footwear",
        unit: "Pair",
        color: "TAN",
        size: "40",
      } as unknown as Product,
    ];
    const index = buildArticleCatalogIndex(catalogProducts);
    expect(index.articleMap.get("ART12")?.gstPercentage).toBe(12);
    expect(index.articleMap.get("ARTMISS")?.gstPercentage).toBeUndefined();
  });

  it("2. Size-wise PO hides Product Name column, uses Item Master GST rate (no 5% override), flags missing rate, and preserves product_name on save", async () => {
    const products: Product[] = [
      {
        id: "prod-1",
        code: "WALK12-BLK-40",
        name: "UltraWalk Sneaker Hidden Name",
        price: 1499,
        costPrice: 850,
        stock: 0,
        category: "Footwear",
        unit: "Pair",
        color: "BLACK",
        size: "40",
        gst_rate: 12,
      } as unknown as Product,
      {
        id: "prod-miss",
        code: "NOTAX-TAN-40",
        name: "NoTax Sandal Hidden Name",
        price: 999,
        costPrice: 550,
        stock: 0,
        category: "Footwear",
        unit: "Pair",
        color: "TAN",
        size: "40",
      } as unknown as Product,
    ];

    const notifications: Array<{ title: string; message: string; type?: string }> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <PoSizewiseTab
              products={products}
              suppliers={[{ id: "sup-1", name: "Alpha Shoe Factory", payment_terms: "30 Days" }]}
              sizes={["40", "41"]}
              initialHeader={{ supplierId: "sup-1", supplierName: "Alpha Shoe Factory", orderNumber: "001" }}
              onClose={() => {}}
              onNotification={(title, message, type) => notifications.push({ title, message, type })}
            />
          </F2DispatcherProvider>
        );
      });

      const tableHeaderText = container.querySelector("#sw-items-grid thead")?.textContent || "";
      expect(tableHeaderText).not.toContain("Product Name");
      expect(container.querySelector("#sw-product-0")).toBeNull();

      // 1) Select WALK12 (cost <= 2500 footwear, Item Master gst_rate = 12%)
      const artInput = container.querySelector<HTMLInputElement>("#sw-article-0")!;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(artInput, "WALK12");
        artInput.dispatchEvent(new Event("input", { bubbles: true }));
        artInput.dispatchEvent(new Event("change", { bubbles: true }));
      });

      const taxInput = container.querySelector<HTMLInputElement>("#sw-tax-0")!;
      expect(taxInput.value).toBe("12");
      expect(container.querySelector('[data-testid="sw-tax-missing-0"]')).toBeNull();

      // Enter qty on size 40 -> must NOT overwrite 12% with 5%
      const qtyInput = container.querySelector<HTMLInputElement>("#sw-qty-0-40")!;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(qtyInput, "10");
        qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
        qtyInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.querySelector<HTMLInputElement>("#sw-tax-0")!.value).toBe("12");

      // Save Draft -> backend payload must keep product_name even though column is hidden
      const saveDraftBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Save Draft")
      )!;
      await act(async () => {
        saveDraftBtn.click();
      });

      const postCall = mockApiFetchV1.mock.calls.find(
        ([path, opts]) => path === "/purchase/orders/" && opts?.method === "POST"
      );
      expect(postCall).toBeDefined();
      const savedBody = JSON.parse(postCall![1].body);
      expect(savedBody.items[0].product_name).toBe("UltraWalk Sneaker Hidden Name");
      expect(savedBody.items[0].gst_rate).toBe(12);

      // 2) Switch article to NOTAX (Item Master GST rate missing)
      mockApiFetchV1.mockClear();
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(artInput, "NOTAX");
        artInput.dispatchEvent(new Event("input", { bubbles: true }));
        artInput.dispatchEvent(new Event("change", { bubbles: true }));
      });

      expect(container.querySelector<HTMLInputElement>("#sw-tax-0")!.value).toBe("");
      expect(container.querySelector('[data-testid="sw-tax-missing-0"]')).not.toBeNull();
      expect(container.querySelector("#sw-missing-tax-banner")?.textContent).toContain("Missing GST / Tax Rate");

      // Attempt save with missing GST -> blocked with notification, NOT defaulted to 5%
      await act(async () => {
        saveDraftBtn.click();
      });
      const unexpectedPost = mockApiFetchV1.mock.calls.find(([path]) => path === "/purchase/orders/");
      expect(unexpectedPost).toBeUndefined();
      expect(notifications.some((n) => n.title.includes("Missing GST / Tax Rate"))).toBe(true);
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("3. Size-wise PO print formats omit Product Name while preserving Standard PO print", async () => {
    const header: PurchaseOrderHeader = {
      documentType: "Purchase Order",
      prefix: "PO",
      orderNumber: "99",
      orderDate: "2026-12-09",
      supplierId: "SUP-1",
      supplierName: "Alpha Shoe Factory",
      billTo: "Main Store",
      deliveryDate: "2026-12-20",
      leadTimeDays: 11,
      deliveryLocation: "Main Warehouse",
      commonTaxPercent: 12,
      paymentTerms: "30 Days",
      freightCharges: "Paid by Supplier",
      specialInstructions: "",
    };
    const sizePivotRows: PurchaseOrderSizePivotRow[] = [
      {
        id: "r1",
        sNo: 1,
        articleNo: "ART-900",
        product: "HIDDEN_SIZEWISE_PRODUCT_NAME",
        brand: "SmritiWalk",
        style: "ART-900",
        color: "BLACK",
        sizeQuantities: { "40": 6, "41": 8 },
        totalQty: 14,
        gstPercent: 12,
        rate: 900,
        totalValue: 12600,
      },
    ];
    const standardLines: PurchaseOrderLineItem[] = [
      {
        id: "s1",
        sNo: 1,
        stockNo: "STD-1",
        barcode: "8901234567890",
        product: "VISIBLE_STANDARD_PRODUCT_NAME",
        brand: "Classic",
        style: "STD-1",
        shade: "BROWN",
        size: "42",
        fibre: "",
        colourBase: "BROWN",
        styling: "STD-1",
        rate: 1000,
        orderQty: 5,
        freeQty: 0,
        unit: "Pair",
        discountPercent: 0,
        discountAmount: 0,
        value: 5000,
        stockOnHand: 0,
        taxPercent: 12,
        taxAmount: 600,
        addOnPercent: 0,
        addOnAmount: 0,
        totalValue: 5600,
        deliveryDate: "2026-12-20",
      },
    ];

    const host = document.createElement("div");
    document.body.appendChild(host);
    const modalRoot = createRoot(host);
    try {
      for (const tpl of ["smriti-sizewise", "pivot", "footwear", "standard", "supplier-work-order"] as const) {
        await act(async () => {
          modalRoot.render(
            <POPrintPreviewModal
              isOpen
              onClose={() => {}}
              header={header}
              lineItems={[]}
              sizePivotRows={sizePivotRows}
              activeTab="pivot"
              initialTemplateId={tpl}
              vendor={{ id: "SUP-1", name: "Alpha Shoe Factory" }}
            />
          );
        });
        const html = document.body.innerHTML;
        expect(html).toContain("ART-900");
        expect(html).not.toContain("HIDDEN_SIZEWISE_PRODUCT_NAME");
      }

      // Standard PO screen print template keeps product name intact
      await act(async () => {
        modalRoot.render(
          <POPrintPreviewModal
            isOpen
            onClose={() => {}}
            header={header}
            lineItems={standardLines}
            sizePivotRows={[]}
            activeTab="generation"
            initialTemplateId="smriti-standard"
            vendor={{ id: "SUP-1", name: "Alpha Shoe Factory" }}
          />
        );
      });
      const stdHtml = document.body.innerHTML;
      expect(stdHtml).toContain("PRODUCT DESCRIPTION");
      expect(stdHtml).toContain("VISIBLE_STANDARD_PRODUCT_NAME");
    } finally {
      act(() => modalRoot.unmount());
      host.remove();
    }
  });

  it("4. Supplier Work Order A4 matches PO layout (company/supplier cards, sizewise grid, signatures) with zero pricing or Product Name", () => {
    const html = renderToStaticMarkup(
      <SupplierProductionWorkOrderA4
        data={{
          workOrderReference: "PO-77-WO",
          purchaseOrderNumber: "PO-77",
          issueDate: "09 Dec 2026",
          supplierName: "Alpha Shoe Factory",
          supplierCode: "SUP-77",
          supplierGstin: "27AAACA0000A1Z1",
          deliveryLocation: "Main Warehouse (MAIN)",
          deliveryDate: "22 Dec 2026",
          companyName: "Test Footwear Co.",
          companyAddress: "123 Market St, Mumbai",
          companyGstin: "27AAACT1234A1Z5",
          sizeSystem: "as configured in Item Master",
          status: "CONFIRMED",
          preparedByName: "Buyer Admin",
          preparedByDate: "09 Dec 2026",
          items: [
            {
              articleNo: "ART-770",
              productName: "DO_NOT_SHOW_PRODUCT_NAME",
              color: "TAN",
              sizeQuantities: { "40": 5, "41": 10, "42": 0 },
              totalQty: 15,
              specifications: { Upper: "Leather", Outsole: "TPR" },
            },
          ],
        }}
      />
    );

    expect(html).toContain("Test Footwear Co.");
    expect(html).toContain("SUPPLIER / MANUFACTURER");
    expect(html).toContain("ITEM DETAILS (SIZEWISE SCHEDULE)");
    expect(html).toContain("Prepared By");
    expect(html).toContain("Authorized Signatory");
    expect(html).toContain("Supplier Acknowledgement");
    expect(html).toContain("ART-770");
    expect(html).toContain("TAN");
    expect(html).toContain("Total pairs: 15");

    // Zero product name & zero pricing details
    expect(html).not.toContain("DO_NOT_SHOW_PRODUCT_NAME");
    expect(html).not.toContain("Rate");
    expect(html).not.toContain("MRP");
    expect(html).not.toContain("Amount");
    expect(html).not.toContain("Subtotal");
    expect(html).not.toContain("Grand Total");
    expect(html).not.toContain("₹");
  });

  it("5. PoSizewiseTab loadData preserves gst_percentage from /inventory/ fetch without false Missing GST warnings", async () => {
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.includes("/inventory/")) {
        return {
          items: [
            {
              id: "inv-ch28",
              code: "CH-28-BEIGE-40",
              name: "CH-28 Beige 40",
              style_code: "CH-28",
              color: "BEIGE",
              size: "40",
              price: "999.00",
              cost_price: "520.00",
              mrp: "999.00",
              gst_percentage: "5.00",
              hsn_code: "64032012",
              category: "Footwear",
            },
            {
              id: "inv-boot18",
              code: "BOOT18-BLK-40",
              name: "Boot 18 Black 40",
              style_code: "BOOT18",
              color: "BLACK",
              size: "40",
              price: "3499.00",
              cost_price: "1900.00",
              mrp: "3499.00",
              gst_percentage: "18.00",
              hsn_code: "6403",
              category: "Footwear",
            },
          ],
        };
      }
      if (path.includes("/purchase/orders/next-number")) return { suggested_order_no: "002" };
      if (path.includes("/warehouses")) return [];
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <PoSizewiseTab
              products={[]}
              suppliers={[{ id: "sup-1", name: "Alpha Shoe Factory", payment_terms: "30 Days" }]}
              sizes={["40", "41"]}
              initialHeader={{ supplierId: "sup-1", supplierName: "Alpha Shoe Factory", orderNumber: "002" }}
              onClose={() => {}}
            />
          </F2DispatcherProvider>
        );
      });

      const artInput = container.querySelector<HTMLInputElement>("#sw-article-0")!;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(artInput, "CH-28");
        artInput.dispatchEvent(new Event("input", { bubbles: true }));
        artInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.querySelector<HTMLInputElement>("#sw-tax-0")!.value).toBe("5");
      expect(container.querySelector("#sw-missing-tax-banner")).toBeNull();

      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        setter.call(artInput, "BOOT18");
        artInput.dispatchEvent(new Event("input", { bubbles: true }));
        artInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.querySelector<HTMLInputElement>("#sw-tax-0")!.value).toBe("18");
      expect(container.querySelector("#sw-missing-tax-banner")).toBeNull();
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("6. PoSizewiseTab restricts Color selector to configured Item Master colors and locks sizes for invalid colors", async () => {
    const ch20Products = [
      {
        id: "p-ch20-beige-36",
        code: "CH-20-F-BEIGE-36",
        sku: "CH-20-F-BEIGE-36",
        styleCode: "CH-20",
        name: "Chappal 20",
        category: "Footwear",
        color: "BEIGE",
        size: "36",
        price: 1299,
        mrp: 1299,
        costPrice: 500,
        gstPercentage: 5,
        stock: 0,
      },
      {
        id: "p-ch20-black-36",
        code: "CH-20-F-BLACK-36",
        sku: "CH-20-F-BLACK-36",
        styleCode: "CH-20",
        name: "Chappal 20",
        category: "Footwear",
        color: "BLACK",
        size: "36",
        price: 1299,
        mrp: 1299,
        costPrice: 500,
        gstPercentage: 5,
        stock: 0,
      },
    ];
    const onNotification = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <PoSizewiseTab
              products={ch20Products}
              suppliers={[{ id: "sup-1", name: "Alpha Shoe Factory", payment_terms: "30 Days" }]}
              sizes={["36", "37"]}
              initialHeader={{ supplierId: "sup-1", supplierName: "Alpha Shoe Factory", orderNumber: "003" }}
              initialLines={[
                {
                  sNo: 1,
                  itemCode: "CH-20",
                  style: "CH-20",
                  articleNo: "CH-20",
                  product: "Chappal 20",
                  shade: "GUNMETAL",
                  sizeQuantities: { "36": 5 },
                  totalQty: 5,
                  unit: "PRS",
                  rate: 500,
                  taxPercent: 5,
                  netValue: 2500,
                } as any,
              ]}
              onNotification={onNotification}
              onClose={() => {}}
            />
          </F2DispatcherProvider>
        );
      });

      const shadeSelect = container.querySelector<HTMLSelectElement>("#sw-shade-0");
      expect(shadeSelect).not.toBeNull();
      expect(shadeSelect!.tagName).toBe("SELECT");
      const optionVals = Array.from(shadeSelect!.options).map((o) => o.value);
      expect(optionVals).toContain("BEIGE");
      expect(optionVals).toContain("BLACK");

      const errHint = container.querySelector('[data-testid="sw-color-invalid-0"]');
      expect(errHint?.textContent).toContain("Only: BEIGE, BLACK");

      // Size 37 (zero qty) input is locked disabled for unconfigured CH-20 / GUNMETAL,
      // while stale qty=5 on unconfigured size 36 shows a clickable clear pill so user is not trapped
      const qty37 = container.querySelector<HTMLInputElement>("#sw-qty-0-37");
      expect(qty37?.disabled).toBe(true);
      const clearStale36 = container.querySelector<HTMLButtonElement>('button[aria-label="Clear unconfigured size 36 quantity"]');
      expect(clearStale36).not.toBeNull();

      const saveDraftBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Save Draft")
      )!;
      await act(async () => {
        saveDraftBtn.click();
      });
      expect(onNotification).toHaveBeenCalledWith(
        "Item Master Color Required",
        expect.stringContaining("Color 'GUNMETAL' is not configured for 'CH-20' in Item Master. Available colors: BEIGE, BLACK."),
        "error"
      );
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("5. Ratio assortment respects configured sizes and stale unconfigured size qtys clear cleanly", async () => {
    const ch33Products = [
      ...(["36", "37", "38", "39", "40", "41", "42"].map((sz) => ({
        id: `p-ch33-blk-${sz}`,
        code: `CH-33-BLACK-${sz}`,
        name: `Chappal 33 BLACK Size ${sz}`,
        articleNo: "CH-33",
        styleCode: "CH-33",
        color: "BLACK",
        size: sz,
        barcode: `89045510000${sz}`,
        gs1Barcode: `89045510000${sz}`,
        price: 999,
        costPrice: 450,
        gstPercentage: 5,
        stock: 0,
      }))),
    ];
    const onNotification = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <PoSizewiseTab
              products={ch33Products}
              suppliers={[{ id: "sup-1", name: "Sameer Bhai", payment_terms: "30 Days" }]}
              sizes={["36", "37", "38", "39", "40", "41", "42", "43", "44"]}
              initialHeader={{ supplierId: "sup-1", supplierName: "Sameer Bhai", orderNumber: "008" }}
              initialLines={[
                {
                  sNo: 1,
                  itemCode: "CH-33",
                  style: "CH-33",
                  articleNo: "CH-33",
                  product: "Chappal 33",
                  shade: "BLACK",
                  sizeQuantities: { "37": 1, "38": 2, "39": 2, "40": 2, "41": 2, "42": 2, "43": 1 },
                  totalQty: 12,
                  unit: "PRS",
                  rate: 450,
                  taxPercent: 5,
                  netValue: 5400,
                } as any,
              ]}
              onNotification={onNotification}
              onClose={() => {}}
            />
          </F2DispatcherProvider>
        );
      });

      // Stale qty=1 in unconfigured size 43 shows the clear button instead of being trapped in a disabled box
      const clearBtn43 = container.querySelector<HTMLButtonElement>('button[aria-label="Clear unconfigured size 43 quantity"]');
      expect(clearBtn43).not.toBeNull();
      await act(async () => {
        clearBtn43!.click();
      });
      expect(container.querySelector('button[aria-label="Clear unconfigured size 43 quantity"]')).toBeNull();
      const qty43AfterClear = container.querySelector<HTMLInputElement>("#sw-qty-0-43");
      expect(qty43AfterClear?.disabled).toBe(true);
      expect(qty43AfterClear?.value).toBe("");

      // Clicking row Ratio must distribute across 36..42 ONLY, never putting qty in 43 or 44
      const ratioBtn = container.querySelector<HTMLButtonElement>("#sw-row-recommend-0");
      expect(ratioBtn).not.toBeNull();
      await act(async () => {
        ratioBtn!.click();
      });
      const qty43AfterRatio = container.querySelector<HTMLInputElement>("#sw-qty-0-43");
      const qty44AfterRatio = container.querySelector<HTMLInputElement>("#sw-qty-0-44");
      expect(qty43AfterRatio?.disabled).toBe(true);
      expect(qty43AfterRatio?.value).toBe("");
      expect(qty44AfterRatio?.disabled).toBe(true);
      expect(qty44AfterRatio?.value).toBe("");
      const sumConfigured = ["36", "37", "38", "39", "40", "41", "42"].reduce(
        (sum, sz) => sum + (Number(container.querySelector<HTMLInputElement>(`#sw-qty-0-${sz}`)?.value || 0)),
        0
      );
      expect(sumConfigured).toBe(11);
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it("6. Order date is read-only (locked to today) by default, blocks backdated PO save, and Order No stays read-only from Bill Prefix", async () => {
    const ch33Products = [
      {
        id: "p-ch33-blk-36",
        code: "CH-33-BLACK-36",
        name: "Chappal 33 BLACK Size 36",
        articleNo: "CH-33",
        styleCode: "CH-33",
        color: "BLACK",
        size: "36",
        barcode: "8904551000036",
        gs1Barcode: "8904551000036",
        price: 999,
        costPrice: 500,
        gstPercentage: 5,
        stock: 0,
      },
    ];
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.includes("/purchase/purchasing-policy")) {
        return {
          strict_item_master_only: true,
          cost_tax_mode: "EXCLUSIVE",
          allow_backdated_po: false,
        };
      }
      if (path.includes("/purchase/orders/next-number")) {
        return {
          prefix: "TTPO",
          suggested_order_no: "TTPO/26-27/0015",
          next_number: 15,
        };
      }
      if (path.includes("/purchase/suppliers")) {
        return [{ id: "sup-1", name: "Sameer Bhai", payment_terms: "30 Days" }];
      }
      if (path.includes("/wms/warehouses")) {
        return [{ id: "wh-1", code: "WH-MAIN", name: "Main Warehouse", is_active: true, is_central_godown: true }];
      }
      return [];
    });

    const onNotification = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <PoSizewiseTab
              products={ch33Products}
              suppliers={[{ id: "sup-1", name: "Sameer Bhai", payment_terms: "30 Days" }]}
              sizes={["36", "37"]}
              initialHeader={{ supplierId: "sup-1", supplierName: "Sameer Bhai", orderDate: "2024-01-15" }}
              initialLines={[
                {
                  sNo: 1,
                  itemCode: "CH-33",
                  style: "CH-33",
                  articleNo: "CH-33",
                  product: "Chappal 33",
                  shade: "BLACK",
                  sizeQuantities: { "36": 4 },
                  totalQty: 4,
                  unit: "PRS",
                  rate: 500,
                  taxPercent: 5,
                  netValue: 2000,
                } as any,
              ]}
              onNotification={onNotification}
              onClose={() => {}}
            />
          </F2DispatcherProvider>
        );
      });
      await act(async () => {
        await Promise.resolve();
      });

      const headerToggle = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Header Details")
      );
      if (headerToggle) {
        await act(async () => {
          headerToggle.click();
        });
      }

      const dateInput = container.querySelector<HTMLInputElement>("#sw-po-order-date");
      expect(dateInput).not.toBeNull();
      expect(dateInput!.readOnly).toBe(true);

      const orderBadge = container.querySelector<HTMLElement>("#sw-po-order-number-badge");
      expect(orderBadge?.textContent).toContain("TTPO/26-27/0015");

      const saveDraftBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Save Draft")
      )!;
      await act(async () => {
        saveDraftBtn.click();
      });
      expect(onNotification).toHaveBeenCalledWith(
        "Backdated Purchase Order Not Allowed",
        expect.stringContaining("Purchase Order date must always be today's current date"),
        "error"
      );
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
