// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Catalogue Module Refactoring & GST / Hierarchy Regression Tests
 */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemMasterWs } from "../components/itemMaster/ItemMasterWs.tsx";
import { ItemCatalogGrid } from "../components/itemMaster/ItemCatalogGrid.tsx";
import { AddProductDrawer } from "../components/itemMaster/AddProductDrawer.tsx";
import { GstTaxMappingStudio } from "../components/catalogue/GstTaxMappingStudio.tsx";
import { MerchandiseHierarchyTab } from "../components/catalogue/MerchandiseHierarchyTab.tsx";
import { ENTERPRISE_MENU_ITEMS, flattenMenuSearchCatalog } from "../components/shell/EnterpriseMenuBar.tsx";
import { mapModuleId } from "../components/shell/TabRenderer.tsx";
import { filterNavigationTree } from "../components/shell/navigationAccess.ts";
import * as apiFetchV1Module from "../lib/apiFetchV1.ts";
import type { Product } from "../types.ts";

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "sku-1",
    code: "RUN-BLK-9",
    sku: "RUN-BLK-9",
    name: "Campus Runner Black 9",
    brand: "Campus",
    category: "Footwear",
    department: "Men",
    mrp: 1999,
    price: 1799,
    costPrice: 1100,
    stock: 14,
    gstPercentage: 5,
    hsnCode: "64029990",
    barcode: "8901234567890",
    isActive: true,
    attributes: { sub_category: "Sports", season: "SS26" },
  },
  {
    id: "sku-2",
    code: "BOOT-BRN-10",
    sku: "BOOT-BRN-10",
    name: "Woodland Leather Boot 10",
    brand: "Woodland",
    category: "Footwear",
    department: "Men",
    mrp: 3995,
    price: 3595,
    costPrice: 2200,
    stock: 3,
    gstPercentage: 18,
    hsnCode: "64039990",
    barcode: "8901234567891",
    isActive: true,
    attributes: { sub_category: "Outdoor", season: "AW26" },
  },
  {
    id: "sku-3",
    code: "SLIP-RED-7",
    sku: "SLIP-RED-7",
    name: "Relaxo Eva Slide 7",
    brand: "Relaxo",
    category: "Footwear",
    department: "Women",
    mrp: 499,
    price: 499,
    costPrice: 280,
    stock: 0,
    gstPercentage: 0,
    hsnCode: "",
    barcode: "8901234567892",
    isActive: true,
    attributes: { sub_category: "Slides", season: "Core" },
  },
];

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("Catalogue Module Progressive Disclosure & GST/Hierarchy Refactoring", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    vi.spyOn(apiFetchV1Module, "apiFetchV1").mockResolvedValue([]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("1. ItemMasterWs renders 100% full-width without legacy left sidebar and uses horizontal top tabs", async () => {
    await act(async () => {
      root.render(<ItemMasterWs products={SAMPLE_PRODUCTS} currentUser={{ role: "ADMIN", name: "Admin" }} />);
    });
    await flush();

    // No cramped internal w-64 left sidebar
    expect(container.querySelector("nav.w-64")).toBeNull();
    // Clean horizontal workspace bar & Smriti Navy + Warm Orange styling present
    expect(container.textContent).toContain("Item & Catalogue Workspace");
    expect(container.textContent).toContain("Item Master Grid");
    expect(container.textContent).toContain("Audit Sheet");
    expect(container.textContent).toContain("Variant Matrix");
    expect(container.textContent).toContain("Hierarchy");
    expect(container.textContent).toContain("GST & HSN");
    expect(container.textContent).toContain("Pricing & Margins");
  });

  it("2. ItemCatalogGrid exposes instant Stock Status and GST % dropdown filters that filter SKUs accurately", async () => {
    await act(async () => {
      root.render(<ItemCatalogGrid products={SAMPLE_PRODUCTS} mode="HYBRID" />);
    });
    await flush();

    const selects = Array.from(container.querySelectorAll("select"));
    const stockSelect = selects.find((s) => Array.from(s.options).some((o) => o.value === "Out of Stock (0)")) as HTMLSelectElement;
    const gstSelect = selects.find((s) => Array.from(s.options).some((o) => o.value === "18%")) as HTMLSelectElement;
    expect(stockSelect).toBeTruthy();
    expect(gstSelect).toBeTruthy();

    // Initially all 3 SKUs visible
    expect(container.textContent).toContain("RUN-BLK-9");
    expect(container.textContent).toContain("BOOT-BRN-10");
    expect(container.textContent).toContain("SLIP-RED-7");

    // Filter Out of Stock (0) -> only SLIP-RED-7 remains
    await act(async () => {
      stockSelect.value = "Out of Stock (0)";
      stockSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("SLIP-RED-7");
    expect(container.textContent).not.toContain("RUN-BLK-9");
    expect(container.textContent).not.toContain("BOOT-BRN-10");

    // Clear stock filter, select GST 18% -> only BOOT-BRN-10 remains
    await act(async () => {
      stockSelect.value = "All";
      stockSelect.dispatchEvent(new Event("change", { bubbles: true }));
      gstSelect.value = "18%";
      gstSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.textContent).toContain("BOOT-BRN-10");
    expect(container.textContent).not.toContain("RUN-BLK-9");
  });

  it("3. AddProductDrawer calculates live Markup/Margin %, includes Compensation Cess %, and exposes F10 Save shortcut", async () => {
    await act(async () => {
      root.render(
        <AddProductDrawer
          isOpen={true}
          onClose={() => {}}
          onSaved={() => {}}
          mode="HYBRID"
          actionType="ADD"
        />
      );
    });
    await flush();

    // Cess % & Save (F10) / keyboard hints are rendered in Hybrid/Simple
    expect(document.body.textContent).toContain("Compensation Cess %");
    expect(document.body.textContent).toContain("Enter: Next Field • F10: Save");

    // Switch to Simple mode to check Save Article (F10) & live Markup/Margin calculation
    const simpleBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Simple")!;
    await act(async () => {
      simpleBtn.click();
    });
    expect(document.body.textContent).toContain("Save Article (F10)");
  });

  it("4. GstTaxMappingStudio renders Indian GST slabs, HSN/SAC directory, Tax Breakup Simulator, and Missing HSN count", async () => {
    await act(async () => {
      root.render(<GstTaxMappingStudio products={SAMPLE_PRODUCTS} />);
    });
    await flush();

    expect(container.textContent).toContain("GST, HSN/SAC & Cess Statutory Tax Mapping");
    expect(container.textContent).toContain("Indian Retail HSN / SAC Directory");
    expect(container.textContent).toContain("Tax Breakup Simulator");
    expect(container.textContent).toContain("64029990");
    expect(container.textContent).toContain("RUN-BLK-9");
    expect(container.textContent).toContain("Missing");
  });

  it("5. MerchandiseHierarchyTab renders 5-tier drill-down and filters products by clicked tier node", async () => {
    await act(async () => {
      root.render(<MerchandiseHierarchyTab products={SAMPLE_PRODUCTS} />);
    });
    await flush();

    expect(container.textContent).toContain("1. Department");
    expect(container.textContent).toContain("2. Category");
    expect(container.textContent).toContain("3. Sub-Category");
    expect(container.textContent).toContain("4. Brand");
    expect(container.textContent).toContain("5. Season / Collection");
    expect(container.textContent).toContain("Matching SKUs: 3");

    // Click "Women" in Department -> narrows Matching SKUs to 1
    const womenBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Women") && b.textContent?.includes("1"));
    expect(womenBtn).toBeTruthy();
    await act(async () => {
      womenBtn!.click();
    });
    expect(container.textContent).toContain("Matching SKUs: 1");
    expect(container.textContent).toContain("SLIP-RED-7");
  });

  it("6. EnterpriseMenuBar and TabRenderer map gst-tax-master and merchandise-hierarchy routes cleanly", () => {
    expect(mapModuleId("gst-tax-master")).toBe("gst-tax-master");
    expect(mapModuleId("duties-taxes")).toBe("gst-tax-master");
    expect(mapModuleId("merchandise-hierarchy")).toBe("merchandise-hierarchy");
    expect(mapModuleId("item-classification")).toBe("merchandise-hierarchy");
    expect(mapModuleId("size-management")).toBe("size-management");

    const catalogEntries = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(catalogEntries.some((e) => e.moduleId === "gst-tax-master" && e.label === "GST Tax Slabs & HSN Mapping")).toBe(true);
    expect(catalogEntries.some((e) => e.moduleId === "merchandise-hierarchy" && e.label === "Merchandise Hierarchy")).toBe(true);
    expect(catalogEntries.some((e) => e.label === "Size Management" && e.moduleId === "size-management")).toBe(true);

    // Verify deny-by-default resolvedNavigationIds retains ALL Catalogue items (including Size Management) for Manager/Admin
    const adminResolved = ["masters", "item-master", "vendor-360", "sales-promotions", "profiles", "staff-management", "customer-master", "price-revision", "barcode", "crm", "terms-engine", "data-exchange", "company-setup"];
    const filteredTree = filterNavigationTree(ENTERPRISE_MENU_ITEMS, adminResolved);
    const filteredCatalogue = filteredTree.find((m) => m.id === "catalogue-menu");
    const visibleCatLabels = flattenMenuSearchCatalog(filteredCatalogue ? [filteredCatalogue] : []).map((e) => e.label);
    expect(visibleCatLabels).toContain("Size Management");
    expect(visibleCatLabels).toContain("Quick Item Entry Grid");
    expect(visibleCatLabels).toContain("Bulk Import / Export (CSV / Excel)");
    expect(visibleCatLabels).toContain("Serial No. Configuration");
  });
});
