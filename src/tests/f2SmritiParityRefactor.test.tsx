// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — SMRITI Retail OS F2 Parity & Dispatcher Strictness Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import fs from "node:fs";
import path from "node:path";
import {
  F2DispatcherProvider,
  useF2Screen,
  useF2Dispatcher,
} from "../context/F2DispatcherContext";
import { UniversalBrowseEngine } from "../components/drilldown/UniversalBrowseEngine";
import * as apiFetchV1Module from "../lib/apiFetchV1";

describe("SMRITI Retail OS F2 Parity & Strict Field Dispatch", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.spyOn(apiFetchV1Module, "hasAuthSession").mockReturnValue(true);
    vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(async (url: string) => {
      if (url.includes("/variants")) {
        return {
          items: [
            { id: "v1", sku: "SKU-LOW", barcode: "1001", name: "Alpha Shoe", stock: 2, selling_price: 599, mrp: 599 },
            { id: "v2", sku: "SKU-ZERO", barcode: "1002", name: "Out Of Stock Shoe", stock: 0, selling_price: 999, mrp: 999 },
            { id: "v3", sku: "SKU-HIGH", barcode: "1003", name: "Beta Shoe", stock: 15, selling_price: 1499, mrp: 1499 },
          ],
          page: 1,
          has_next: false,
        };
      }
      if (url.includes("/crm/customers")) {
        return [{ id: "c1", code: "001", name: "Jawahar R Mallah", phone: "9876543210" }];
      }
      return [];
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it("opens F2 only on explicit data-f2-entity fields and stays no-op on qty/rate/remarks when defaultEntity is 'general'", async () => {
    const root = createRoot(container);

    const Harness: React.FC = () => {
      useF2Screen({
        screenId: "StrictBillingHarness",
        defaultEntity: "general",
        adapter: () => {},
      });
      return (
        <div>
          <input data-testid="cust" data-f2-entity="customer" defaultValue="" />
          <input data-testid="stock" data-f2-entity="variant" defaultValue="" />
          <input data-testid="untagged-qty" defaultValue="1" />
          <input data-testid="untagged-rate" defaultValue="649" />
          <input data-testid="untagged-remarks" defaultValue="" />
        </div>
      );
    };

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <Harness />
            <UniversalBrowseEngine userRole="Admin" />
          </F2DispatcherProvider>
        );
      });

      const dispatchF2 = async (el: HTMLInputElement) => {
        el.focus();
        await act(async () => {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
        });
      };

      // 1. Untagged non-lookup fields (qty, rate, remarks) must remain strict no-ops
      for (const testId of ["untagged-qty", "untagged-rate", "untagged-remarks"]) {
        const input = container.querySelector(`[data-testid="${testId}"]`) as HTMLInputElement;
        await dispatchF2(input);
        expect(container.querySelector('[role="dialog"]')).toBeNull();
      }

      // 2. Customer input opens customer browse
      const custInput = container.querySelector('[data-testid="cust"]') as HTMLInputElement;
      await dispatchF2(custInput);
      expect(container.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toContain("customer");

      await act(async () => {
        (container.querySelector('[role="dialog"]') as HTMLElement).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        );
      });

      // 3. Stock input opens variant browse
      const stockInput = container.querySelector('[data-testid="stock"]') as HTMLInputElement;
      await dispatchF2(stockInput);
      expect(container.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toContain("variant");
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("supports header click sort (desc -> asc) and Qty > 0 toggle in UniversalBrowseEngine", async () => {
    const root = createRoot(container);

    const Launcher: React.FC = () => {
      const { openLookup } = useF2Dispatcher();
      return (
        <button type="button" data-testid="launch-variant" onClick={() => openLookup("variant", () => {})}>
          Open
        </button>
      );
    };

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <Launcher />
            <UniversalBrowseEngine userRole="Admin" />
          </F2DispatcherProvider>
        );
      });

      await act(async () => {
        (container.querySelector('[data-testid="launch-variant"]') as HTMLButtonElement).click();
      });

      const getBodySkus = () =>
        Array.from(container.querySelectorAll("tbody tr td:first-child")).map((td) => td.textContent?.trim());

      expect(getBodySkus()).toEqual(["SKU-LOW", "SKU-ZERO", "SKU-HIGH"]);

      // Click Avail Qty header -> sorts descending (15, 2, 0) like SMRITI Curr.Bal Qty ↓
      const availQtyHeader = Array.from(container.querySelectorAll("thead th")).find((th) =>
        th.textContent?.includes("Avail Qty")
      ) as HTMLElement;
      expect(availQtyHeader).toBeTruthy();

      await act(async () => {
        availQtyHeader.click();
      });
      expect(getBodySkus()).toEqual(["SKU-HIGH", "SKU-LOW", "SKU-ZERO"]);

      // Click again -> sorts ascending (0, 2, 15)
      await act(async () => {
        availQtyHeader.click();
      });
      expect(getBodySkus()).toEqual(["SKU-ZERO", "SKU-LOW", "SKU-HIGH"]);

      // Click Qty > 0 (Alt+Q) button -> excludes SKU-ZERO
      const stockBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Qty > 0 (Alt+Q)")
      ) as HTMLButtonElement;
      expect(stockBtn).toBeTruthy();

      await act(async () => {
        stockBtn.click();
      });
      expect(getBodySkus()).toEqual(["SKU-LOW", "SKU-HIGH"]);
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("hides cost columns from Cashier role even if custom saved layout includes cost_price", async () => {
    localStorage.setItem(
      "smriti_f2_v2_columns",
      JSON.stringify({
        variant: [
          { key: "sku", label: "Stock No", visible: true },
          { key: "cost_price", label: "Cost Price", visible: true },
          { key: "selling_price", label: "Rate", visible: true },
        ],
      })
    );

    const root = createRoot(container);
    const Launcher: React.FC = () => {
      const { openLookup } = useF2Dispatcher();
      return (
        <button type="button" data-testid="launch-variant" onClick={() => openLookup("variant", () => {})}>
          Open
        </button>
      );
    };

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <Launcher />
            <UniversalBrowseEngine userRole="Cashier" />
          </F2DispatcherProvider>
        );
      });

      await act(async () => {
        (container.querySelector('[data-testid="launch-variant"]') as HTMLButtonElement).click();
      });

      const headerText = container.querySelector("thead")?.textContent || "";
      expect(headerText).toContain("Stock No");
      expect(headerText).not.toContain("Cost Price");
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("confirms zero rogue F2 listeners remain in SmritiBillingStudio, GrnDesktopTerminal, or SalesOrderFormPremium", () => {
    const repoRoot = path.resolve(__dirname, "../..");
    const files = [
      "src/components/billing/SmritiBillingStudio.tsx",
      "src/components/purchase/GrnDesktopTerminal.tsx",
      "src/components/sales/SalesOrderFormPremium.tsx",
    ];

    for (const rel of files) {
      const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
      expect(content, `${rel} still contains direct e.key === "F2" listener`).not.toMatch(/e\.key\s*===\s*["']F2["']/);
      expect(content, `${rel} must register useF2Screen`).toContain("useF2Screen(");
    }
  });
});
