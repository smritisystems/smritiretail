// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Duties & Taxes Studio Multi-Tab & Persistence Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { GstTaxMappingStudio } from "../components/catalogue/GstTaxMappingStudio";
import * as apiFetchModule from "../lib/apiFetchV1";
import type { Product } from "../types";

const TEST_PRODUCTS: Product[] = [
  {
    id: "prod-1",
    code: "SKU-BEV-01",
    sku: "SKU-BEV-01",
    name: "Aerated Fizz Drink 500ml",
    category: "Beverages",
    brand: "FizzCo",
    price: 40,
    mrp: 40,
    stock: 25,
    barcode: "8901234500011",
    hsnCode: "22021010",
    gstPercentage: 28,
    cessRate: 12,
    taxInclusive: true,
    purchaseTaxRate: 28,
    itcEligibility: "ELIGIBLE",
    taxExempt: false,
  },
];

describe("GstTaxMappingStudio — Multi-Tab Taxes & Duties Parity", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(async (path: string, opts?: any) => {
      if (path === "/tax-management/slabs") {
        return [{ id: "tax_40", tax_type: "GST", code: "GST_40", name: "GST 40% (Luxury / Demerit)", rate: 40, cgst_rate: 20, sgst_rate: 20, igst_rate: 40, is_active: true }];
      }
      if (path === "/tax-management/hsn") {
        return [{ id: "hsn_1", code: "22021010", code_type: "HSN", description: "Aerated Beverage", gst_rate: 28, compensation_cess_rate: 12, is_active: true }];
      }
      if (path === "/tax-management/hsn-rules") {
        return [{ id: "hrule_1", rule_name: "Beverage Default", category: "Beverages", brand: null, hsn_code: "22021010", gst_rate: 28, cess_rate: 12, purchase_tax_rate: 28, itc_eligibility: "ELIGIBLE", tax_inclusive: true, priority: 10 }];
      }
      if (path === "/tax-management/revisions") {
        return [{ id: "trev_1", revision_code: "TREV-001", title: "GST 2.0 Revision", target_scope: "CATEGORY", scope_value: "Footwear", old_gst_rate: 12, new_gst_rate: 5, new_cess_rate: 0, effective_date: "2026-12-31", status: "SCHEDULED", affected_count: 0 }];
      }
      if (path.startsWith("/products/") && opts?.method === "PUT") {
        return { success: true };
      }
      return {};
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it("persists cess_rate, tax_inclusive, purchase_tax_rate, itc_eligibility, and tax_exempt on inline Save (F10)", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(<GstTaxMappingStudio products={TEST_PRODUCTS} />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const editBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Edit GST"))!;
    await act(async () => {
      editBtn.click();
    });

    const cessInput = container.querySelector('input[aria-label="Edit Cess Rate"]') as HTMLInputElement;
    expect(cessInput.value).toBe("12");

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Save (F10)"))!;
    await act(async () => {
      saveBtn.click();
    });

    const putCall = vi.mocked(apiFetchModule.apiFetchV1).mock.calls.find(
      ([path, opts]) => path === "/products/prod-1" && opts?.method === "PUT",
    );
    expect(putCall).toBeTruthy();
    const sentBody = JSON.parse(String(putCall![1]?.body));
    expect(sentBody).toMatchObject({
      hsn_code: "22021010",
      gst_percentage: 28,
      cess_rate: 12,
      tax_inclusive: true,
      purchase_tax_rate: 28,
      itc_eligibility: "ELIGIBLE",
      tax_exempt: false,
    });

    await act(async () => {
      root.unmount();
    });
  });

  it("deep-links cleanly into HSN Rules, Purchase ITC, and Scheduled Revisions tabs", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(<GstTaxMappingStudio products={TEST_PRODUCTS} initialTab="masters" />);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain("GST_40");
    expect(container.textContent).toContain("Beverage Default");

    const purchaseTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Purchase GST & ITC"),
    ) as HTMLButtonElement;
    await act(async () => {
      purchaseTab.click();
    });
    expect(container.textContent).toContain("Purchase Input Tax Credit (ITC)");
    expect(container.textContent).toContain("Eligible Input Credit (100%)");

    const revTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Tax Revisions"),
    ) as HTMLButtonElement;
    await act(async () => {
      revTab.click();
    });
    expect(container.textContent).toContain("TREV-001");
    expect(container.textContent).toContain("Apply Now");

    await act(async () => {
      root.unmount();
    });
  });
});
