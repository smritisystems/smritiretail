// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.21
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: SMRITI Retail OS Sales Promotions Verification Suite
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

vi.mock("../lib/apiFetchV1", () => ({
  apiFetchV1: vi.fn(async () => ({ items: [] })),
  getTenantCompanyContext: vi.fn(() => ({ tenantId: "tenant-a01", companyCode: "A01" })),
  hasAuthSession: vi.fn(() => true)
}));

import {
  SmritiSalesPromotionService,
  SmritiDefinedSalesPromotion,
  SimulatedCartLine,
  mapBackendSchemeToLocal,
  mapLocalSchemeToBackend
} from "../services/smritiSalesPromotionService";
import { SmritiSalesPromotionsStudio } from "../components/promotions/SmritiSalesPromotionsStudio";
import { SmritiF6PromotionalDiscountsModal } from "../components/billing/SmritiF6PromotionalDiscountsModal";
import { apiFetchV1 } from "../lib/apiFetchV1";

function makePromo(overrides: Partial<SmritiDefinedSalesPromotion>): SmritiDefinedSalesPromotion {
  return {
    id: "sp-test",
    code: "TEST01",
    name: "Test Scheme",
    description: "SMRITI Retail OS Test Scheme",
    level: "ITEM_LEVEL",
    category: "ITEM_DISCOUNT_PERCENT",
    priority: 1,
    discountValue: 10,
    validFrom: "2020-01-01",
    validTo: "2099-12-31",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides
  };
}

describe("SMRITI Retail OS 13-Type Sales Promotions", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    vi.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    localStorage.clear();
  });

  it("1. computes ITEM_ADDITIONAL_ITEM (Buy 1 Get 2nd at 50% Off) in simulateCart and resolveBestItemPromo", async () => {
    const promo = makePromo({
      id: "sp-add-50",
      code: "B1G2_50",
      name: "Buy 1 Get 2nd at 50% Off",
      category: "ITEM_ADDITIONAL_ITEM",
      buyQty: 1,
      discountValue: 50,
      applicableCategories: ["Footwear"]
    });

    const lines: SimulatedCartLine[] = [
      { id: "l1", sku: "SHOE-01", name: "Runner Shoe", category: "Footwear", brand: "Nike", qty: 2, unitPrice: 1000 }
    ];

    const sim = SmritiSalesPromotionService.simulateCart(lines, promo);
    expect(sim.isEligible).toBe(true);
    expect(sim.originalTotal).toBe(2000);
    expect(sim.discountTotal).toBe(500);
    expect(sim.finalTotal).toBe(1500);
    expect(SmritiSalesPromotionService.formatPromotionAsSentence(promo)).toContain("50% OFF on each additional unit");

    await SmritiSalesPromotionService.saveScheme(promo);
    const resolved = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: "SHOE-01",
      category: "Footwear",
      brand: "Nike",
      rate: 1000,
      qty: 2,
      customerGroup: "ALL"
    });
    expect(resolved.applied).toBe(true);
    expect(resolved.promoCode).toBe("B1G2_50");
    expect(resolved.discountAmt).toBe(500);
    expect(resolved.discountPct).toBe(25);
  });

  it("2. computes ITEM_DISCOUNTED_RATE (Fixed Offer Price ₹699 on ₹999 MRP) in simulateCart and resolveBestItemPromo", async () => {
    const promo = makePromo({
      id: "sp-rate-699",
      code: "RATE699",
      name: "Flat Offer Rate ₹699",
      category: "ITEM_DISCOUNTED_RATE",
      discountValue: 699,
      applicableCategories: ["Shirts"]
    });

    const lines: SimulatedCartLine[] = [
      { id: "l1", sku: "SHIRT-999", name: "Polo Shirt", category: "Shirts", brand: "USPA", qty: 2, unitPrice: 999 }
    ];

    const sim = SmritiSalesPromotionService.simulateCart(lines, promo);
    expect(sim.isEligible).toBe(true);
    expect(sim.originalTotal).toBe(1998);
    expect(sim.discountTotal).toBe(600);
    expect(sim.finalTotal).toBe(1398);
    expect(SmritiSalesPromotionService.formatPromotionAsSentence(promo)).toContain("discounted selling rate of ₹699");

    await SmritiSalesPromotionService.saveScheme(promo);
    const resolved = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: "SHIRT-999",
      category: "Shirts",
      brand: "USPA",
      rate: 999,
      qty: 1
    });
    expect(resolved.applied).toBe(true);
    expect(resolved.promoCode).toBe("RATE699");
    expect(resolved.discountAmt).toBe(300);
  });

  it("3. computes ITEM_OFFER_DIFFERENT_ITEM (Buy trigger category, get free reward category item) in simulateCart", () => {
    const promo = makePromo({
      id: "sp-cross-1",
      code: "SHOE_FREE_SOCK",
      name: "Buy Shoes Get Socks Free",
      category: "ITEM_OFFER_DIFFERENT_ITEM",
      buyQty: 1,
      freeQty: 1,
      applicableCategories: ["Footwear"],
      freeItemCategory: "Accessories"
    });

    const lines: SimulatedCartLine[] = [
      { id: "l1", sku: "BOOT-01", name: "Derby Shoe", category: "Footwear", brand: "Bata", qty: 1, unitPrice: 2499 },
      { id: "l2", sku: "SOCK-01", name: "Cotton Socks", category: "Accessories", brand: "Bata", qty: 1, unitPrice: 299 }
    ];

    const sim = SmritiSalesPromotionService.simulateCart(lines, promo);
    expect(sim.isEligible).toBe(true);
    expect(sim.discountTotal).toBe(299);
    expect(sim.finalTotal).toBe(2499);
    expect(sim.lines.find(l => l.sku === "SOCK-01")?.isFreeItem).toBe(true);
    expect(SmritiSalesPromotionService.formatPromotionAsSentence(promo)).toContain("Accessories");
  });

  it("4. enforces applicableSkus / applicableBarcodes matching and round-trips fixedOrVariable DTO fields", async () => {
    const promo = makePromo({
      id: "sp-sku-exact",
      code: "SKU_ONLY_20",
      name: "Target Barcode 20% Off",
      category: "ITEM_DISCOUNT_PERCENT",
      discountValue: 20,
      applicableSkus: ["SKU-TARGET-01"],
      applicableBarcodes: ["8901234567890"],
      fixedOrVariable: "VARIABLE",
      freeItemCategory: "GiftBox"
    });

    const dto = mapLocalSchemeToBackend(promo);
    expect(dto.applicable_skus).toEqual(["SKU-TARGET-01"]);
    expect(dto.applicable_barcodes).toEqual(["8901234567890"]);
    expect(dto.fixed_or_variable).toBe("VARIABLE");
    expect(dto.free_item_category).toBe("GiftBox");

    const back = mapBackendSchemeToLocal(dto);
    expect(back.applicableSkus).toEqual(["SKU-TARGET-01"]);
    expect(back.applicableBarcodes).toEqual(["8901234567890"]);
    expect(back.fixedOrVariable).toBe("VARIABLE");
    expect(back.freeItemCategory).toBe("GiftBox");

    await SmritiSalesPromotionService.saveScheme(promo);

    // Non-matching SKU should NOT qualify for SKU_ONLY_20
    const nonMatch = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: "OTHER-SKU",
      barcode: "0000000000000",
      category: "Apparel",
      rate: 1000,
      qty: 1
    });
    expect(nonMatch.promoCode).not.toBe("SKU_ONLY_20");

    // Matching by barcode should qualify
    const barcodeMatch = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: "ANY-ALIAS",
      barcode: "8901234567890",
      category: "Uncategorized",
      rate: 1000,
      qty: 1
    });
    expect(barcodeMatch.applied).toBe(true);
    expect(barcodeMatch.promoCode).toBe("SKU_ONLY_20");
    expect(barcodeMatch.discountAmt).toBe(200);
  });

  it("5. renders #0B2D6B navy header, clones via Copy From Scheme, exposes 13-type options, and saves on F10", async () => {
    const onNotification = vi.fn();
    const root = createRoot(container);

    await act(async () => {
      root.render(<SmritiSalesPromotionsStudio onNotification={onNotification} />);
    });

    // Verify SMRITI #0B2D6B Navy header & 13 Promotion Types badge
    expect(container.innerHTML).toContain("bg-[#0B2D6B]");
    expect(container.textContent).toContain("Enterprise Promotion Engine (13 Types)");

    // Find and click "Copy From Scheme (Clone Rule)" button
    const copyBtn = container.querySelector('button[title="Copy From Scheme (Clone Rule)"]') as HTMLButtonElement | null;
    expect(copyBtn).not.toBeNull();

    await act(async () => {
      copyBtn!.click();
    });

    // Cloned notification and Builder opened
    expect(onNotification).toHaveBeenCalledWith(
      "Copied Scheme",
      expect.stringContaining("set a new code and save (F10)"),
      "info"
    );

    // Step 1 shows SMRITI deal types including Discounted Offer Rate & On Additional Item
    expect(container.textContent).toContain("Discounted Offer Rate");
    expect(container.textContent).toContain("On Additional Item");
    expect(container.textContent).toContain("Offer on Different Item");

    // Navigate to Step 4 to verify the Save & Deploy (F10) button label
    const step4Btn = Array.from(container.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Schedule & Scope")
    );
    expect(step4Btn).toBeDefined();
    await act(async () => {
      step4Btn!.click();
    });
    expect(container.textContent).toContain("Save & Deploy Scheme to POS (F10)");

    // Trigger F10 inside Builder root wrapper to save the cloned promotion
    const workspaceRoot = container.firstElementChild as HTMLElement;
    await act(async () => {
      workspaceRoot.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", bubbles: true, cancelable: true }));
    });

    expect(onNotification).toHaveBeenCalledWith(
      "Promotion Saved",
      expect.stringContaining("active across checkout terminals"),
      "success"
    );

    const savedList = SmritiSalesPromotionService.getAllDefinedPromotions();
    expect(savedList.some(p => p.code.endsWith("_COPY"))).toBe(true);

    await act(async () => {
      root.unmount();
    });
  });

  it("6. maps applicableStores & isArchived round-trip and excludes archived schemes from active POS resolution", async () => {
    const promo = makePromo({
      id: "sp-store-arch",
      code: "STORE_ONLY",
      name: "Store Specific Archived Test",
      applicableStores: ["A01", "A02"],
      isArchived: true
    });

    const dto = mapLocalSchemeToBackend(promo);
    expect(dto.applicable_stores).toEqual(["A01", "A02"]);
    expect(dto.is_archived).toBe(true);

    const roundTripped = mapBackendSchemeToLocal(dto);
    expect(roundTripped.applicableStores).toEqual(["A01", "A02"]);
    expect(roundTripped.isArchived).toBe(true);

    // Save non-archived, then bulk-archive, bulk-extend, bulk-priority, and restore
    const activePromo = makePromo({
      id: "sp-bulk-1",
      code: "BULK01",
      name: "Bulk Lifecycle Test",
      isArchived: false,
      isActive: true
    });
    await SmritiSalesPromotionService.saveScheme(activePromo);
    expect(SmritiSalesPromotionService.getActivePromotionsByLevel("ITEM_LEVEL").some(p => p.id === "sp-bulk-1")).toBe(true);

    await SmritiSalesPromotionService.applyBulkAction(["sp-bulk-1"], "ARCHIVE");
    expect(SmritiSalesPromotionService.getActivePromotionsByLevel("ITEM_LEVEL").some(p => p.id === "sp-bulk-1")).toBe(false);
    expect(apiFetchV1).toHaveBeenCalledWith(
      "/promotions/schemes/bulk-action",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({ scheme_ids: ["sp-bulk-1"], action: "ARCHIVE" })
      })
    );

    await SmritiSalesPromotionService.applyBulkAction(["sp-bulk-1"], "UNARCHIVE");
    await SmritiSalesPromotionService.applyBulkAction(["sp-bulk-1"], "ACTIVATE");
    await SmritiSalesPromotionService.applyBulkAction(["sp-bulk-1"], "SET_PRIORITY", { priority: 2 });
    const restored = SmritiSalesPromotionService.getAllDefinedPromotions().find(p => p.id === "sp-bulk-1");
    expect(restored?.isArchived).toBe(false);
    expect(restored?.isActive).toBe(true);
    expect(restored?.priority).toBe(2);
  });

  it("7. loads live customer price groups and stores in Builder Step 4, filters Archived tab, and navigates QuickReports", async () => {
    (apiFetchV1 as any).mockImplementation(async (url: string) => {
      if (url.startsWith("/customer-price-groups")) {
        return [{ code: "GOLD_VIP", name: "Gold Tier Members", is_active: true }];
      }
      if (url.startsWith("/masters/stores")) {
        return [{ code: "B02", name: "Bandra Flagship" }];
      }
      if (url === "/promotions/schemes") {
        return [];
      }
      return { items: [] };
    });

    await SmritiSalesPromotionService.saveScheme(
      makePromo({ id: "sp-arch-ui", code: "OLD_SCHEME", name: "Old Sunset Deal", isArchived: true, isActive: false })
    );

    const onNavigateModule = vi.fn();
    const root = createRoot(container);

    await act(async () => {
      root.render(<SmritiSalesPromotionsStudio onNavigateModule={onNavigateModule} />);
    });

    // Click QuickReports -> routes cleanly to visual-reports module
    const quickReportsBtn = container.querySelector("#promotions-quickreports-btn") as HTMLButtonElement | null;
    expect(quickReportsBtn).not.toBeNull();
    await act(async () => {
      quickReportsBtn!.click();
    });
    expect(onNavigateModule).toHaveBeenCalledWith("visual-reports");

    // Archived scheme should not be visible under default All tab, and should appear under Archived tab
    expect(container.textContent).not.toContain("Old Sunset Deal");
    const archivedBtn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Archived"));
    expect(archivedBtn).toBeDefined();
    await act(async () => {
      archivedBtn!.click();
    });
    expect(container.textContent).toContain("Old Sunset Deal");

    // Open Builder -> Step 4 to verify live customer price group & store chips
    const createBtn = container.querySelector('button[aria-label="Create new promotion rule"]') as HTMLButtonElement | null;
    expect(createBtn).not.toBeNull();
    await act(async () => {
      createBtn!.click();
    });
    const step4Btn = Array.from(container.querySelectorAll("button")).find(b => b.textContent?.includes("Schedule & Scope"));
    await act(async () => {
      step4Btn!.click();
    });
    expect(container.textContent).toContain("Gold Tier Members (GOLD_VIP)");
    expect(container.textContent).toContain("Bandra Flagship (B02)");

    await act(async () => {
      root.unmount();
    });
  });

  it("8. renders F6 Promotional Discounts modal in AUTO vs MANUAL mode and triggers live backend sync on open", async () => {
    const root = createRoot(container);
    const items = [
      { id: "line-1", sku: "SKU1", name: "Sample Item", rate: 1000, qty: 1, discPct: 0, discAmt: 0 }
    ];

    await act(async () => {
      root.render(
        <SmritiF6PromotionalDiscountsModal
          isOpen={true}
          onClose={vi.fn()}
          items={items}
          subtotal={1000}
          activeMode="AUTO"
          billLevelPromo={{ code: "NONE", promoPercent: 0, promoAmount: 0, manualPercent: 0, manualAmount: 0 }}
          onApplyPromos={vi.fn()}
        />
      );
    });

    expect(container.textContent).toContain("AUTO Mode");
    expect(apiFetchV1).toHaveBeenCalledWith("/promotions/schemes");

    await act(async () => {
      root.unmount();
    });
  });
});
