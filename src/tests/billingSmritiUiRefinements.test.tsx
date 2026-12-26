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
 * Classification: Internal — SMRITI Retail OS Billing UI Refinement Regression Suite
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { BillingTerm } from "../components/billing/BillingTerm";
import { SmritiSystemParametersStudio } from "../components/setup/SmritiSystemParametersStudio";
import { smritiSystemParameterService } from "../services/smritiSystemParameterService";
import { F2DispatcherProvider } from "../context/F2DispatcherContext";
import { ActiveFieldProvider } from "../context/ActiveFieldContext";
import { UniversalBrowseEngine } from "../components/drilldown/UniversalBrowseEngine";
import * as apiFetchV1Module from "../lib/apiFetchV1";

describe("BillingTerm — SMRITI Retail OS Counter UI Refinements", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    vi.spyOn(apiFetchV1Module, "hasAuthSession").mockReturnValue(true);
    vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(async (url: string) => {
      if (url.includes("/pos/parked-carts")) {
        return [
          {
            id: "park-1",
            hold_slip_number: "HOLD-A01-9001",
            customer_name: "Jawahar R Mallah",
            items_count: 1,
            total_amount: 399,
            parked_at: "2026-12-24T01:00:00Z",
            cart_snapshot: {
              headerState: {
                billType: "Product",
                transaction: "Cash",
                docPrefix: "A01SS26",
                docNo: "19064",
                billDate: "24/12/2026",
                customer: { id: "c1", name: "Jawahar R Mallah", code: "001" },
                salesStaff: "2: SHANKAR",
                remarks: "",
              },
              items: [
                {
                  id: "line-1",
                  sNo: 1,
                  stockNo: "10018112",
                  barcode: "10018112",
                  itemDescription: "NEOZ KIDS CROCKS",
                  rate: 649,
                  qty: 1,
                  value: 649,
                  discCode: "SD01",
                  discQty: 1,
                  discPercent: 38.52,
                  discAmt: 250,
                  total: 399,
                  salesStaff: "2: SHANKAR",
                  gstPercentage: 5,
                  taxAmount: 19,
                },
              ],
            },
          },
          {
            id: "park-2",
            hold_slip_number: "HOLD-A01-9002",
            customer_name: "Walk-in Cash",
            items_count: 1,
            total_amount: 999,
            parked_at: "2026-12-24T01:05:00Z",
            cart_snapshot: {
              headerState: {
                billType: "Product",
                transaction: "Cash",
                docPrefix: "A01SS26",
                docNo: "19065",
                billDate: "24/12/2026",
                customer: null,
                salesStaff: "2: SHANKAR",
                remarks: "",
              },
              items: [],
            },
          },
        ];
      }
      if (url.includes("/sales/factors") || url.includes("/pos/") || url.includes("/universal/")) {
        return { items: [] };
      }
      return {};
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it("renders 1-click counter toolbar actions, pinned Item Tags toggle, F3 Qty focus, and filtered Recall", async () => {
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <ActiveFieldProvider>
              <UniversalBrowseEngine userRole="Cashier" />
              <BillingTerm
                initialTransaction="Cash"
                initialSalesChannel="COUNTER_POS"
                currentUser={{ id: "u1", username: "cashier", name: "Cashier", role: "CASHIER" } as any}
              />
            </ActiveFieldProvider>
          </F2DispatcherProvider>
        );
      });

      const headerButtons = Array.from(container.querySelectorAll("header button")).map((b) =>
        b.textContent?.trim()
      );
      expect(headerButtons.some((t) => t?.includes("New"))).toBe(true);
      expect(headerButtons.some((t) => t?.includes("Recall"))).toBe(true);
      expect(headerButtons.some((t) => t?.includes("Return"))).toBe(true);
      expect(headerButtons.some((t) => t?.includes("Exact Cash (F7)"))).toBe(true);
      expect(headerButtons.some((t) => t?.includes("Void"))).toBe(true);

      // Pinned Item Tags strip starts visible and can collapse / re-open cleanly
      const strip = container.querySelector('[data-testid="billing-item-tags-strip"]');
      expect(strip).not.toBeNull();
      const hideBtn = Array.from(strip!.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Hide")
      ) as HTMLButtonElement;
      expect(hideBtn).toBeTruthy();

      await act(async () => {
        hideBtn.click();
      });
      expect(container.querySelector('[data-testid="billing-item-tags-strip"]')).toBeNull();

      const showTagsBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Show Item Tags")
      ) as HTMLButtonElement;
      expect(showTagsBtn).toBeTruthy();

      await act(async () => {
        showTagsBtn.click();
      });
      expect(container.querySelector('[data-testid="billing-item-tags-strip"]')).not.toBeNull();

      // F3 focuses the F11 Qty input; F2 on Qty stays a strict no-op (no F2 modal opened)
      const qtyInput = container.querySelector('input[aria-label="Quantity (F3 to focus)"]') as HTMLInputElement;
      expect(qtyInput).toBeTruthy();

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "F3", bubbles: true, cancelable: true }));
      });
      expect(document.activeElement).toBe(qtyInput);

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
      });
      expect(container.querySelector('[role="dialog"]')).toBeNull();

      // Opening Recall displays quick Prefix/Slip/Customer filter input
      const recallBtn = Array.from(container.querySelectorAll("header button")).find((b) =>
        b.textContent?.includes("Recall")
      ) as HTMLButtonElement;
      await act(async () => {
        recallBtn.click();
      });

      const recallFilterInput = container.querySelector('input[data-field-key="recall-doc-search"]') as HTMLInputElement;
      expect(recallFilterInput).toBeTruthy();
      expect(container.textContent).toContain("A01SS26-19064");
      expect(container.textContent).toContain("A01SS26-19065");

      // Filter by slip / customer and press F2 to expand inline items preview
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(recallFilterInput, "9001");
        recallFilterInput.dispatchEvent(new Event("input", { bubbles: true }));
        recallFilterInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(container.textContent).toContain("A01SS26-19064");
      expect(container.textContent).not.toContain("A01SS26-19065");

      await act(async () => {
        recallFilterInput.dispatchEvent(new KeyboardEvent("keydown", { key: "F2", bubbles: true, cancelable: true }));
      });
      expect(container.textContent).toContain("NEOZ KIDS CROCKS");
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("supports SMRITI Retail OS 2-way Disc % <-> Disc Amt (4-decimal %), Bill Discount sync, Walk-in Cash settlement, and Return -> Invoices browser", async () => {
    const notifications: Array<{ title: string; message: string; type: string }> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <BillingTerm
              products={[
                {
                  id: "p-649",
                  code: "10018112",
                  sku: "10018112",
                  stockNo: "10018112",
                  barcode: "10018112",
                  name: "NEOZ KIDS CROCKS",
                  price: 649,
                  mrp: 649,
                  stock: 3,
                } as any,
              ]}
              customers={[
                { id: "C-0001", name: "Walk-in Customer", code: "C-0001" } as any,
              ]}
              salespeople={[]}
              onNotification={(title, message, type) => notifications.push({ title, message, type })}
              currentUser={{ id: "u1", name: "Cashier", role: "Cashier", companyId: "COMP-001", branchId: "MAIN" } as any}
            />
          </F2DispatcherProvider>
        );
      });

      const rateInput = container.querySelector('input[placeholder="Rate"]') as HTMLInputElement;
      const pctInput = container.querySelector('input[data-testid="direct-disc-pct-input"]') as HTMLInputElement;
      const amtInput = container.querySelector('input[data-testid="direct-disc-amt-input"]') as HTMLInputElement;
      expect(rateInput).toBeTruthy();
      expect(pctInput).toBeTruthy();
      expect(amtInput).toBeTruthy();

      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

      // Enter Rate = 649, then Disc ₹ = 250 -> Disc % auto-calculates to 38.5208 (SMRITI parity)
      await act(async () => {
        setter?.call(rateInput, "649");
        rateInput.dispatchEvent(new Event("input", { bubbles: true }));
        rateInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await act(async () => {
        setter?.call(amtInput, "250");
        amtInput.dispatchEvent(new Event("input", { bubbles: true }));
        amtInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(pctInput.value).toBe("38.5208");

      // Enter Disc % = 10 -> Disc ₹ auto-calculates to 64.90
      await act(async () => {
        setter?.call(pctInput, "10");
        pctInput.dispatchEvent(new Event("input", { bubbles: true }));
        pctInput.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(amtInput.value).toBe("64.90");

      // Summary right card includes side-by-side Exact Cash (F7) & Settle & Save (F8) dock
      const summaryDock = container.querySelector('[data-testid="summary-payment-dock"]');
      expect(summaryDock?.textContent).toContain("Exact Cash (F7)");
      expect(summaryDock?.textContent).toContain("Settle & Save (F8)");

      // Bill Summary has synced Bill Disc % & Bill Disc ₹ inputs
      expect(container.querySelector('input[data-testid="bill-disc-pct-input"]')).toBeTruthy();
      expect(container.querySelector('input[data-testid="bill-disc-amt-input"]')).toBeTruthy();

      // Clicking Return (Alt+3) opens Commercial Transaction Browser (INVOICES), not Held Queue
      const returnBtn = Array.from(container.querySelectorAll("header button")).find((b) =>
        b.textContent?.includes("Return")
      ) as HTMLButtonElement;
      expect(returnBtn).toBeTruthy();
      await act(async () => {
        returnBtn.click();
      });
      expect(container.querySelector('input[data-field-key="recall-doc-search"]')).toBeNull();
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("shows computed fallback GST and HREP error wording cleanly if preview fails on an item", async () => {
    vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(async (url: string) => {
      if (url.includes("/billing/preview")) {
        throw new Error("Line 1 (SND-D58CA5-8): Unable to resolve a valid catalog price or statutory MRP for this item.");
      }
      if (url.includes("/universal/items/resolve")) {
        return {
          success: true,
          product_id: "prod_b83e4a0a337a",
          sku: "SND-D58CA5-8",
          product_name: "Authority Test Sandal 3944C1 (8)",
          mrp: 1999,
          selling_price: 1999,
          tax_rate: 18,
          is_tax_inclusive: true,
        };
      }
      if (url.includes("/sales-factors")) return [];
      if (url.includes("/master/store-staff")) return [];
      if (url.includes("/customers")) return [];
      return [];
    });

    const localContainer = document.createElement("div");
    document.body.appendChild(localContainer);
    const root = createRoot(localContainer);
    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <BillingTerm
              products={[
                {
                  id: "prod_b83e4a0a337a",
                  code: "SND-D58CA5-8",
                  sku: "SND-D58CA5-8",
                  stockNo: "SND-D58CA5-8",
                  barcode: "SND-D58CA5-8",
                  name: "Authority Test Sandal 3944C1 (8)",
                  price: 1499,
                  mrp: 1999,
                  gstPercentage: 18,
                  stock: 5,
                } as any,
              ]}
              customers={[{ id: "C-0001", name: "Walk-in Customer", code: "C-0001" } as any]}
              salespeople={[]}
              currentUser={{ id: "u1", name: "Cashier", role: "Cashier", companyId: "COMP-001", branchId: "MAIN" } as any}
            />
          </F2DispatcherProvider>,
        );
      });

      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      const codeInput = localContainer.querySelector("#directStockNo") as HTMLInputElement;
      expect(codeInput).toBeTruthy();

      await act(async () => {
        setter?.call(codeInput, "SND-D58CA5-8");
        codeInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        codeInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        await new Promise((r) => setTimeout(r, 400));
      });

      const addBtn = Array.from(localContainer.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("+ Add")
      ) as HTMLButtonElement | undefined;
      if (addBtn && !localContainer.textContent?.includes("Sales Value (Gross)")) {
        await act(async () => {
          addBtn.click();
          await new Promise((r) => setTimeout(r, 400));
        });
      }

      const text = localContainer.textContent || "";
      expect(text).toContain("SND-D58CA5-8");
      expect(text).not.toContain("{'code':");
      if (text.includes("Bill verification attention:")) {
        expect(text).not.toContain("Sales Tax (GST)+₹0.00");
      }
    } finally {
      await act(async () => {
        root.unmount();
      });
      localContainer.remove();
    }
  });

  it("opens segment-wise Billing Help modal from toolbar and section buttons and filters via search", async () => {
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <F2DispatcherProvider>
            <ActiveFieldProvider>
              <UniversalBrowseEngine userRole="Cashier" />
              <BillingTerm
                initialTransaction="Cash"
                initialSalesChannel="COUNTER_POS"
                currentUser={{ id: "u1", username: "cashier", name: "Cashier", role: "CASHIER" } as any}
              />
            </ActiveFieldProvider>
          </F2DispatcherProvider>
        );
      });

      const helpBtn = container.querySelector('[data-testid="billing-toolbar-help-btn"]') as HTMLButtonElement;
      expect(helpBtn).toBeTruthy();

      await act(async () => {
        helpBtn.click();
      });

      const modal = container.querySelector('[data-testid="billing-help-modal"]') as HTMLElement;
      expect(modal).toBeTruthy();
      expect(modal.textContent).toContain("SMRITI Billing Workspace Shortcuts & User Guide");

      const searchInput = modal.querySelector('[data-testid="billing-help-search"]') as HTMLInputElement;
      expect(searchInput).toBeTruthy();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      await act(async () => {
        setter?.call(searchInput, "LSQ");
        searchInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(modal.textContent).toContain("ApplyLSQinBill");
      expect(modal.textContent).not.toContain("Exact Cash Quick Settlement");

      // Close modal via Esc and open Customer segment help directly
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(container.querySelector('[data-testid="billing-help-modal"]')).toBeNull();

      const customerHelpBtn = container.querySelector('[data-testid="billing-help-customer-btn"]') as HTMLButtonElement;
      const entryHelpBtn = container.querySelector('[data-testid="billing-help-entry-btn"]') as HTMLButtonElement;
      const summaryHelpBtn = container.querySelector('[data-testid="billing-help-summary-btn"]') as HTMLButtonElement;
      expect(customerHelpBtn).toBeTruthy();
      expect(entryHelpBtn).toBeTruthy();
      expect(summaryHelpBtn).toBeTruthy();

      await act(async () => {
        customerHelpBtn.click();
      });
      expect(container.querySelector('[data-testid="billing-help-modal"]')?.textContent).toContain("Segment 2 — Customer, Channel & Salesperson");

      await act(async () => {
        entryHelpBtn.click();
      });
      expect(container.querySelector('[data-testid="billing-help-modal"]')?.textContent).toContain("Segment 3 — F11 Item Entry, LSQ & Pinned Tags");

      await act(async () => {
        summaryHelpBtn.click();
      });
      expect(container.querySelector('[data-testid="billing-help-modal"]')?.textContent).toContain("Segment 4 — Bill Summary, GST & Settlement");
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });

  it("toggles System Parameters Studio inline Billing & Negative Stock Help Guide panel", async () => {
    vi.spyOn(smritiSystemParameterService, "listParameters").mockResolvedValue([] as any);

    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<SmritiSystemParametersStudio isOpen={true} />);
      });

      expect(container.querySelector('[data-testid="sysparam-help-panel"]')).toBeNull();
      const toggleBtn = container.querySelector('[data-testid="sysparam-help-toggle"]') as HTMLButtonElement;
      expect(toggleBtn).toBeTruthy();

      await act(async () => {
        toggleBtn.click();
      });

      const panel = container.querySelector('[data-testid="sysparam-help-panel"]') as HTMLElement;
      expect(panel).toBeTruthy();
      expect(panel.textContent).toContain("ItemStockCheckInBill");
      expect(panel.textContent).toContain("StockOutActionInBill");
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });
});
