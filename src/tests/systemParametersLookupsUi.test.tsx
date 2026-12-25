// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — System Parameters Lookups, Display Order & Modified Filter Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import {
  SmritiSystemParametersStudio,
  isParameterModifiedFromDefault,
  resolveParameterOptions,
} from "../components/setup/SmritiSystemParametersStudio";
import {
  smritiSystemParameterService,
  SystemParameterDefinition,
} from "../services/smritiSystemParameterService";

const MOCK_PARAMS: SystemParameterDefinition[] = [
  {
    id: "SP-1",
    param_code: "AlphaSecondOrder",
    category: "11. Billing",
    category_name: "Billing Parameters",
    description: "Appears second due to display_order=2",
    data_type: "Boolean",
    mutability: "Variable",
    profile_type: "COMMON",
    effective_value: true,
    default_value: "false",
    display_order: 2,
    scope_level: "COMPANY",
    terminal_id: "COMMON",
    is_locked: false,
  },
  {
    id: "SP-2",
    param_code: "ModeOfSPAppInBilling",
    category: "11. Billing",
    category_name: "Billing Parameters",
    description: "Mode of Sales Promotion application in Billing",
    data_type: "Integer",
    mutability: "Variable",
    profile_type: "RETAIL",
    effective_value: 2,
    default_value: "1",
    display_order: 1,
    options_json: [
      { value: 1, label: "Auto Mode" },
      { value: 2, label: "Manual Mode" },
    ],
    scope_level: "COMPANY",
    terminal_id: "COMMON",
    is_locked: false,
  },
  {
    id: "SP-3",
    param_code: "DefaultUnchangedBillingParam",
    category: "11. Billing",
    category_name: "Billing Parameters",
    description: "Matches default value",
    data_type: "Text",
    mutability: "Variable",
    profile_type: "COMMON",
    effective_value: "MRP",
    default_value: "MRP",
    display_order: 3,
    scope_level: "COMPANY",
    terminal_id: "COMMON",
    is_locked: false,
  },
  {
    id: "SP-4",
    param_code: "CrossCategoryModified",
    category: "04. Item Master",
    category_name: "Item Master Parameters",
    description: "Customized item master setting",
    data_type: "Integer",
    mutability: "Variable",
    profile_type: "COMMON",
    effective_value: 5,
    default_value: "3",
    display_order: 1,
    scope_level: "COMPANY",
    terminal_id: "COMMON",
    is_locked: false,
  },
];

describe("SmritiSystemParametersStudio — Dynamic Lookups, Display Order & Modified Filter", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.spyOn(smritiSystemParameterService, "load").mockResolvedValue();
    vi.spyOn(smritiSystemParameterService, "listParameters").mockResolvedValue(MOCK_PARAMS);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it("renders dynamic options_json select dropdowns and preserves local fallback options", () => {
    const opts = resolveParameterOptions(MOCK_PARAMS[1]);
    expect(opts).toEqual([
      { value: 1, label: "Auto Mode" },
      { value: 2, label: "Manual Mode" },
    ]);

    const fallbackParam: SystemParameterDefinition = {
      ...MOCK_PARAMS[2],
      param_code: "StockOutActionInBill",
      data_type: "Integer",
      options_json: null,
    };
    const fallbackOpts = resolveParameterOptions(fallbackParam);
    expect(fallbackOpts?.length).toBe(3);
    expect(fallbackOpts?.[2].value).toBe(3);
  });

  it("detects modified vs unchanged defaults accurately across Boolean, Integer, and Text", () => {
    expect(isParameterModifiedFromDefault(MOCK_PARAMS[0])).toBe(true); // Boolean true != "false"
    expect(isParameterModifiedFromDefault(MOCK_PARAMS[1])).toBe(true); // Integer 2 != "1"
    expect(isParameterModifiedFromDefault(MOCK_PARAMS[2])).toBe(false); // Text "MRP" == "MRP"
  });

  it("renders parameters sorted by display_order, shows lookup dropdown, and filters Modified Only", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(<SmritiSystemParametersStudio isOpen={true} inline={true} />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Dynamic options_json select should be present with formatted option labels
    const selectEl = container.querySelector('select[aria-label="ModeOfSPAppInBilling"]') as HTMLSelectElement;
    expect(selectEl).toBeTruthy();
    expect(selectEl.value).toBe("2");
    const optionTexts = Array.from(selectEl.options).map((o) => o.textContent);
    expect(optionTexts).toEqual(["1 — Auto Mode", "2 — Manual Mode"]);

    // Display order sorting: ModeOfSPAppInBilling (order 1) must appear before AlphaSecondOrder (order 2)
    const renderedCodes = Array.from(container.querySelectorAll("span.font-mono.text-sm.font-bold")).map(
      (el) => el.textContent
    );
    expect(renderedCodes).toEqual([
      "ModeOfSPAppInBilling",
      "AlphaSecondOrder",
      "DefaultUnchangedBillingParam",
    ]);

    // Modified badge should show twice in 11. Billing (not for DefaultUnchangedBillingParam)
    const modifiedBadgesBefore = Array.from(container.querySelectorAll("span")).filter(
      (el) => el.textContent === "Modified"
    );
    expect(modifiedBadgesBefore.length).toBe(2);

    // Toggle "Modified Only" -> shows customized parameters across all categories, hides unchanged
    const modifiedCheckbox = Array.from(container.querySelectorAll("label"))
      .find((lbl) => lbl.textContent?.includes("Modified Only"))
      ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(modifiedCheckbox).toBeTruthy();

    await act(async () => {
      modifiedCheckbox.click();
    });

    const filteredCodes = Array.from(container.querySelectorAll("span.font-mono.text-sm.font-bold")).map(
      (el) => el.textContent
    );
    expect(filteredCodes).toEqual([
      "CrossCategoryModified",
      "ModeOfSPAppInBilling",
      "AlphaSecondOrder",
    ]);
    expect(filteredCodes).not.toContain("DefaultUnchangedBillingParam");

    await act(async () => {
      root.unmount();
    });
  });
});
