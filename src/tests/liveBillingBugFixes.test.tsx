// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Live Billing Bug Regression Suite
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { calculateLineTotal } from "../services/sales/transactionCalculator";
import { StandardInvoiceA4 } from "../print_engine/templates/StandardInvoiceA4";
import { UniversalBrowseEngine } from "../components/drilldown/UniversalBrowseEngine";
import { F2DispatcherProvider, useF2Dispatcher } from "../context/F2DispatcherContext";
import * as apiFetchV1Module from "../lib/apiFetchV1";

describe("Live Billing Bug Fixes Regression Suite", () => {
  it("Bug 1: calculateLineTotal respects isTaxInclusive so POS retail row totals do not double-add GST", () => {
    const inclusiveLine = calculateLineTotal({
      id: "l1",
      itemDescription: "API Test Cotton Polo 095a",
      qty: 2,
      rate: 1299,
      value: 2598,
      discPercent: 0,
      discAmt: 0,
      taxPercent: 5,
      isTaxInclusive: true,
      total: 0,
    });

    expect(inclusiveLine.value).toBe(2598);
    expect(inclusiveLine.total).toBe(2598);
    expect(inclusiveLine.taxAmount).toBe(123.71);

    const exclusiveLine = calculateLineTotal({
      id: "l2",
      itemDescription: "B2B Polo",
      qty: 2,
      rate: 1000,
      value: 2000,
      discPercent: 0,
      discAmt: 0,
      taxPercent: 18,
      isTaxInclusive: false,
      total: 0,
    });

    expect(exclusiveLine.total).toBe(2360);
    expect(exclusiveLine.taxAmount).toBe(360);
  });

  it("Bug 2: StandardInvoiceA4 applies bill-level and line-level discounts to taxable value, GST, and grand total", () => {
    const htmlWithHeaderDiscount = renderToStaticMarkup(
      React.createElement(StandardInvoiceA4, {
        data: {
          companyName: "Tattly Threads",
          companyGst: "27AABCT1234F1Z5",
          invoiceNo: "TT2026-2027/303",
          customerName: "Walk-in Customer",
          items: [
            { name: "Polo 095a", quantity: 2, rate: 1299, gstRate: 5, discount: 43.69, taxableValue: 2432.68, tax: 121.63, amount: 2554.31 },
            { name: "Benchmark SKU", quantity: 1, rate: 450, gstRate: 18, discount: 7.57, taxableValue: 374.94, tax: 67.49, amount: 442.43 },
            { name: "Audit 16698A", quantity: 1, rate: 1899, gstRate: 18, discount: 31.93, taxableValue: 1582.26, tax: 284.81, amount: 1867.07 },
            { name: "Analytics Item", quantity: 1, rate: 1000, gstRate: 18, discount: 16.81, taxableValue: 833.21, tax: 149.98, amount: 983.19 },
          ],
          subtotal: 5947,
          discount: 100,
          tax: 623.91,
          roundOff: 0,
          total: 5847,
          isDraft: true,
        } as any,
      }),
    );

    expect(htmlWithHeaderDiscount).toContain("DISCOUNT:");
    expect(htmlWithHeaderDiscount).toContain("-₹100.00");
    expect(htmlWithHeaderDiscount).toContain("₹5223.09");
    expect(htmlWithHeaderDiscount).toContain("₹5847.00");
    expect(htmlWithHeaderDiscount).not.toContain("₹5947.00");
  });

  describe("Bug 5: UniversalBrowseEngine F2 pagination guard", () => {
    let container: HTMLDivElement;

    beforeEach(() => {
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
      container = document.createElement("div");
      document.body.appendChild(container);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      container.remove();
    });

    it("does not advance beyond totalPages when remote Load next yields only rows excluded by active filters", async () => {
      const root = createRoot(container);

      vi.spyOn(apiFetchV1Module, "hasAuthSession").mockReturnValue(true);
      vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(async (url: string) => {
        if (url.includes("page=1")) {
          return {
            items: Array.from({ length: 12 }, (_, i) => ({
              id: `v-${i + 1}`,
              sku: `SKU-${i + 1}`,
              name: `Variant ${i + 1}`,
              stock: 5,
              mrp: 100,
              selling_price: 100,
            })),
            page: 1,
            has_next: true,
          };
        }
        return {
          items: [
            { id: "v-oos", sku: "SKU-OOS", name: "Out Of Stock", stock: 0, mrp: 100, selling_price: 100 },
          ],
          page: 2,
          has_next: false,
        };
      });

      const Launcher: React.FC = () => {
        const { openLookup } = useF2Dispatcher();
        return React.createElement(
          "button",
          { type: "button", "data-testid": "open-f2", onClick: () => openLookup("variant", () => {}) },
          "Open F2",
        );
      };

      try {
        await act(async () => {
          root.render(
            React.createElement(
              F2DispatcherProvider,
              null,
              React.createElement(Launcher),
              React.createElement(UniversalBrowseEngine, { userRole: "Admin" }),
            ),
          );
        });

        await act(async () => {
          (container.querySelector('[data-testid="open-f2"]') as HTMLButtonElement).click();
        });

        expect(container.textContent).toContain("Page 1 of 1 (12 records)");

        // Apply Avail Qty > 0 filter in the left filter sidebar so remote stock=0 rows are excluded
        const filterSelects = Array.from(container.querySelectorAll<HTMLSelectElement>("aside select"));
        const filterInputs = Array.from(container.querySelectorAll<HTMLInputElement>("aside input[type='text'], aside input:not([type])"));
        const availSelect = filterSelects[filterSelects.length - 1];
        const availInput = filterInputs[filterInputs.length - 1];
        expect(availSelect).toBeTruthy();
        expect(availInput).toBeTruthy();

        await act(async () => {
          const setSelectValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
          setSelectValue?.call(availSelect, "Greater Than");
          availSelect.dispatchEvent(new Event("change", { bubbles: true }));

          const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
          setInputValue?.call(availInput, "0");
          availInput.dispatchEvent(new Event("input", { bubbles: true }));
          availInput.dispatchEvent(new Event("change", { bubbles: true }));
        });

        const nextBtn = Array.from(container.querySelectorAll("button")).find((b) =>
          b.textContent?.includes("Load next"),
        ) as HTMLButtonElement;
        expect(nextBtn).toBeTruthy();

        await act(async () => {
          nextBtn.click();
        });

        expect(container.textContent).toContain("Page 1 of 1 (12 records)");
        expect(container.textContent).not.toContain("Page 2 of 1");
      } finally {
        await act(async () => {
          root.unmount();
        });
      }
    });
  });
});
