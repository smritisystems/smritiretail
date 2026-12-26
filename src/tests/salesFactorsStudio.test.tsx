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
 * Classification: SMRITI Retail OS Sales Factors Parity, Scheduling, Unit Price Factors & Studio Tests
 */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SmritiSalesFactorService,
  type SmritiSalesFactor,
} from "../services/smritiSalesFactorService.ts";
import { SalesFactorsStudioTab } from "../components/pricing/SalesFactorsStudioTab.tsx";
import { ENTERPRISE_MENU_ITEMS, flattenMenuSearchCatalog } from "../components/shell/EnterpriseMenuBar.tsx";
import { mapModuleId } from "../components/shell/TabRenderer.tsx";
import * as apiFetchV1Module from "../lib/apiFetchV1.ts";

describe("SMRITI Retail OS Sales Factors Full Parity & Studio", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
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

  it("1. Enforces Validity Dates, Applicable Weekdays, Category/Brand filters, and Priority ordering", () => {
    const wednesday = new Date("2026-12-23T12:00:00Z"); // Wednesday
    const factors: SmritiSalesFactor[] = [
      {
        id: "f-late",
        code: "LATE_FEE",
        description: "Priority 20 Fee",
        factorType: "ADD_ON",
        factorCategory: "ALL_CUSTOMERS",
        priorityNo: 20,
        applicableCategories: ["Footwear"],
        applicableBrands: ["Campus"],
        computationTiming: "ABOVE_TAX",
        computedOn: "DISCOUNTED_VALUE",
        rateOrAmount: "AMOUNT",
        value: 30,
        isVariable: false,
        validFrom: "2026-12-01",
        validTo: "2026-12-31",
        applicableDays: ["WED"],
        isActive: true,
      },
      {
        id: "f-early",
        code: "EARLY_FEE",
        description: "Priority 10 Fee",
        factorType: "ADD_ON",
        factorCategory: "ALL_CUSTOMERS",
        priorityNo: 10,
        applicableCategories: ["Footwear"],
        applicableBrands: ["Campus"],
        computationTiming: "ABOVE_TAX",
        computedOn: "DISCOUNTED_VALUE",
        rateOrAmount: "AMOUNT",
        value: 20,
        isVariable: false,
        validFrom: "2026-12-01",
        validTo: "2026-12-31",
        applicableDays: ["WED"],
        isActive: true,
      },
      {
        id: "f-expired",
        code: "EXPIRED",
        description: "Expired Rule",
        factorType: "ADD_ON",
        factorCategory: "ALL_CUSTOMERS",
        applicableCategories: [],
        applicableBrands: [],
        computationTiming: "ABOVE_TAX",
        computedOn: "DISCOUNTED_VALUE",
        rateOrAmount: "AMOUNT",
        value: 500,
        isVariable: false,
        validTo: "2026-12-10",
        applicableDays: ["WED"],
        isActive: true,
      },
      {
        id: "f-wrong-day",
        code: "SUNDAY_ONLY",
        description: "Sunday Only",
        factorType: "ADD_ON",
        factorCategory: "ALL_CUSTOMERS",
        applicableCategories: [],
        applicableBrands: [],
        computationTiming: "ABOVE_TAX",
        computedOn: "DISCOUNTED_VALUE",
        rateOrAmount: "AMOUNT",
        value: 250,
        isVariable: false,
        applicableDays: ["SUN"],
        isActive: true,
      },
    ];

    const res = SmritiSalesFactorService.calculateBillFactors({
      baseSaleAmount: 1000,
      taxRatePercent: 5,
      evaluationDate: wednesday,
      cartCategories: ["Footwear"],
      cartBrands: ["Campus"],
      factors,
    });

    expect(res.aboveTaxAddons).toBe(50);
    expect(res.appliedFactorDetails.map((d) => d.code)).toEqual(["EARLY_FEE", "LATE_FEE"]);

    // Non-matching category skips EARLY_FEE and LATE_FEE
    const resOtherCat = SmritiSalesFactorService.calculateBillFactors({
      baseSaleAmount: 1000,
      taxRatePercent: 5,
      evaluationDate: wednesday,
      cartCategories: ["Apparel"],
      cartBrands: ["Other"],
      factors,
    });
    expect(resOtherCat.aboveTaxAddons).toBe(0);
  });

  it("2. Evaluates RETAIL_PRICE_FACTOR and PRICE_ROUND_OFF clamped by MRP ceiling", () => {
    const unitFactors: SmritiSalesFactor[] = [
      {
        id: "rpf-1",
        code: "VIP_MARKDOWN",
        description: "VIP 10% Price Factor",
        factorType: "RETAIL_PRICE_FACTOR",
        factorCategory: "PRICE_GROUP_SPECIFIC",
        priceGroupCode: "VIP",
        priorityNo: 1,
        applicableCategories: ["Footwear"],
        applicableBrands: [],
        computationTiming: "ABOVE_TAX",
        computedOn: "DISCOUNTED_VALUE",
        rateOrAmount: "RATE",
        value: -10, // 10% reduction
        isVariable: false,
        applicableDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
        isActive: true,
      },
      {
        id: "rpr-1",
        code: "ROUND_5",
        description: "Nearest ₹5 Unit Round-off",
        factorType: "PRICE_ROUND_OFF",
        factorCategory: "ALL_CUSTOMERS",
        priorityNo: 2,
        applicableCategories: [],
        applicableBrands: [],
        computationTiming: "BELOW_TAX",
        computedOn: "DISCOUNTED_VALUE",
        rateOrAmount: "AMOUNT",
        value: 5, // step 5
        isVariable: false,
        applicableDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
        isActive: true,
      },
    ];

    const out = SmritiSalesFactorService.evaluateUnitPriceFactors({
      baseUnitRate: 999,
      unitMrp: 999,
      category: "Footwear",
      priceGroupCode: "VIP",
      factors: unitFactors,
    });

    // 999 * 0.9 = 899.10 -> rounded to nearest 5 = 900
    expect(out.adjustedUnitRate).toBe(899.1);
    expect(out.roundedUnitRate).toBe(900);
    expect(out.appliedPriceFactors).toEqual(["VIP_MARKDOWN", "ROUND_5"]);
  });

  it("3. Supports Explicit SAC GST Rate Override on ABOVE_TAX add-ons", () => {
    const res = SmritiSalesFactorService.calculateBillFactors({
      baseSaleAmount: 1000,
      taxRatePercent: 5,
      factors: [
        {
          id: "sf-freight",
          code: "FREIGHT18",
          description: "Freight 18% SAC 9965",
          factorType: "ADD_ON",
          factorCategory: "ALL_CUSTOMERS",
          applicableCategories: [],
          applicableBrands: [],
          computationTiming: "ABOVE_TAX",
          computedOn: "DISCOUNTED_VALUE",
          rateOrAmount: "AMOUNT",
          value: 100,
          sacHsnCode: "996511",
          taxMode: "EXPLICIT_SLAB",
          gstRateOverride: 18,
          isVariable: true,
          applicableDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"],
          isActive: true,
        },
      ],
    });

    // 5% on ₹1000 = ₹50 + 18% on ₹100 freight = ₹18 => ₹68 tax
    expect(res.taxAmount).toBe(68);
    expect(res.netPayable).toBe(1168);
  });

  it("4. Renders SalesFactorsStudioTab with 3 tabs (Master, Simulator, SR216300 Listing) and wires EnterpriseMenuBar + TabRenderer", async () => {
    await act(async () => {
      root.render(<SalesFactorsStudioTab currentUser={{ role: "ADMIN", name: "Admin" }} />);
    });

    expect(container.textContent).toContain("Sales Factors & Price Modifiers Studio");
    expect(container.textContent).toContain("Live GST & Price Simulator");
    expect(container.textContent).toContain("Sales Factors Listing (SR216300)");
    expect(container.textContent).toContain("INS");

    expect(mapModuleId("sales-factors")).toBe("sales-factors");
    const entries = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(entries.some((e) => e.category === "Catalogue › Factors" && e.moduleId === "sales-factors" && e.label === "Sales Factors")).toBe(true);
    expect(entries.some((e) => e.category === "Catalogue › Listings" && e.moduleId === "sales-factors" && e.label === "Sales Factors")).toBe(true);
  });
});
