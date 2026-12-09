// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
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

import { AddProductDrawer } from "../components/itemMaster/AddProductDrawer";
import { ItemCatalogGrid } from "../components/itemMaster/ItemCatalogGrid";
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

describe("Item Master GST Governance (No Blank Tax, 5% Default, Bulk Fix Tool)", () => {
  beforeEach(() => {
    mockApiFetchV1.mockReset();
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.includes("/item-domain/lookups")) {
        return { dimensions: {} };
      }
      if (path.includes("profile") || path.includes("system-params") || path.includes("mandatory")) {
        return path.includes("profile") ? [] : { mandatory_fields: {} };
      }
      if (path.includes("/item-domain/bulk-update-gst")) {
        return {
          mode: "AUTO_FIX_MISSING_ZERO",
          items_updated: 1,
          variants_updated: 1,
          products_updated: 1,
          tax_profiles_updated: 0,
          skipped_quarantine: 0,
          rate_breakdown: { "5%": 1 },
        };
      }
      return [];
    });
  });

  it("AddProductDrawer defaults new items to 5% GST and renders GST 2.0 slabs", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <AddProductDrawer
          isOpen={true}
          onClose={() => {}}
          onSaved={() => {}}
          actionType="ADD"
        />
      );
    });
    await flushMicrotasks();

    const gstSelect = container.querySelector("#im-field-gst_rate") as HTMLSelectElement | null;
    expect(gstSelect).not.toBeNull();
    expect(gstSelect!.value).toBe("5");

    const optionValues = Array.from(gstSelect!.options).map((o) => o.value);
    expect(optionValues).toEqual(["5", "18", "40", "0"]);
    expect(optionValues).not.toContain("12");
    expect(optionValues).not.toContain("28");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("ItemCatalogGrid surfaces 0%/Blank GST filter pill and triggers bulk GST remediation API", async () => {
    const sampleProducts: Product[] = [
      {
        id: "prod-zero-1",
        code: "CH-ZERO-40",
        sku: "CH-ZERO-40",
        name: "Zero GST Chappal",
        category: "Footwear",
        price: 1499,
        mrp: 1499,
        stock: 5,
        gstPercentage: 0,
        isActive: true,
      },
      {
        id: "prod-ok-1",
        code: "CH-OK-40",
        sku: "CH-OK-40",
        name: "Configured Chappal",
        category: "Footwear",
        price: 1799,
        mrp: 1799,
        stock: 8,
        gstPercentage: 5,
        isActive: true,
      },
    ];

    const onRefreshProducts = vi.fn().mockResolvedValue(undefined);
    const onNotification = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <ItemCatalogGrid
          products={sampleProducts}
          onRefreshProducts={onRefreshProducts}
          onNotification={onNotification}
        />
      );
    });
    await flushMicrotasks();

    const fixBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Fix 1 Zero/Blank GST")
    );
    expect(fixBtn).toBeTruthy();

    await act(async () => {
      fixBtn!.click();
    });
    await flushMicrotasks();

    expect(mockApiFetchV1).toHaveBeenCalledWith(
      "/item-domain/bulk-update-gst",
      expect.objectContaining({
        method: "POST",
      })
    );
    expect(onRefreshProducts).toHaveBeenCalled();
    expect(onNotification).toHaveBeenCalledWith(
      "GST Auto-Remediated",
      expect.stringContaining("1 SKU(s)"),
      "success"
    );

    // Filter to 0% / Blank GST and verify only CH-ZERO-40 remains visible
    const zeroPill = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("0% / Blank GST")
    );
    expect(zeroPill).toBeTruthy();
    await act(async () => {
      zeroPill!.click();
    });
    await flushMicrotasks();

    expect(container.textContent).toContain("Zero GST Chappal");
    expect(container.textContent).not.toContain("Configured Chappal");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
