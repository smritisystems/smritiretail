// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: SMRITI Retail OS F9 Business Analysis Dashboard Frontend Tests
 */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { F9BusinessDashboardModal } from "../components/reports/F9BusinessDashboardModal.tsx";
import { WorkspaceStatusBar } from "../components/shell/WorkspaceStatusBar.tsx";
import * as apiFetchV1Module from "../lib/apiFetchV1.ts";

const SAMPLE_CATALOG = {
  reports: [
    { code: "CHART0", name: "None", group: "Control", supports_qty: false, supports_value: false, default_chart_type: "Column" },
    { code: "CHART1", name: "Last 7 Days Sales", group: "Period Sales", supports_qty: true, supports_value: true, default_chart_type: "Column" },
    { code: "CHART2", name: "Last 15 Days Sales", group: "Period Sales", supports_qty: true, supports_value: true, default_chart_type: "Column" },
    { code: "CHART4", name: "This Month Sales", group: "Period Sales", supports_qty: true, supports_value: true, default_chart_type: "Column" },
    { code: "CHART5", name: "Current Financial Year Sales", group: "Financial Year", supports_qty: true, supports_value: true, default_chart_type: "Column" },
    { code: "CHART7", name: "Current Quarter", group: "Period Sales", supports_qty: true, supports_value: true, default_chart_type: "Column" },
    { code: "CHART13", name: "Top 10 Styles", group: "Top Performers", supports_qty: true, supports_value: true, default_chart_type: "Column" },
    { code: "CHART20", name: "Gross Profit Monthly", group: "Profitability", supports_qty: false, supports_value: true, default_chart_type: "Column" },
    { code: "CHART22", name: "Discount Details (Top 20)", group: "Discounts", supports_qty: true, supports_value: true, default_chart_type: "Bar" },
    { code: "CHART24", name: "Monthly Comparison (Fin. Year)", group: "Comparison", supports_qty: true, supports_value: true, default_chart_type: "Column" },
  ],
  configs: [
    {
      id: "default",
      name: "<Default>",
      is_system: true,
      apply_to_all_users: true,
      is_default_for_user: true,
      financial_year_mode: "CURRENT",
      slots: [
        { area: "A", report_code: "CHART1", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
        { area: "B", report_code: "CHART2", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
        { area: "C", report_code: "CHART13", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
        { area: "D", report_code: "CHART4", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
        { area: "E", report_code: "CHART5", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
        { area: "F", report_code: "CHART7", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
      ],
    },
  ],
  active_default_config_id: "default",
  policy: { can_view_dashboard: true, can_view_summary: true, restricted_report_codes: [] },
};

describe("F9 Business Analysis Dashboard (SMRITI Retail OS)", () => {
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
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.spyOn(apiFetchV1Module, "hasAuthSession").mockReturnValue(true);
    vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(async (url: string, opts?: any) => {
      if (url.includes("/analytics/f9/catalog")) return SAMPLE_CATALOG;
      if (url.includes("/analytics/f9/query")) {
        const body = JSON.parse(opts?.body || "{}");
        const slots = body.slots || [];
        return {
          allowed: true,
          financial_year_label: body.financial_year_mode === "PREVIOUS" ? "2025-2026" : "2026-2027",
          charts: slots
            .filter((s: any) => s.report_code !== "CHART0")
            .map((s: any) => ({
              area: s.area,
              report_code: s.report_code,
              title: SAMPLE_CATALOG.reports.find((r) => r.code === s.report_code)?.name || s.report_code,
              chart_type: s.chart_type,
              value_type: s.value_type,
              display_type: s.display_type,
              show_values: s.show_values,
              x_label: "Period",
              y_label: s.value_type === "VALUE" ? "Value (₹)" : "Qty",
              points: [
                { label: "01/11/26", value: 281, qty: 281, amount: 140500 },
                { label: "02/11/26", value: 162, qty: 162, amount: 81000 },
              ],
              total_qty: 443,
              total_value: 221500,
            })),
        };
      }
      if (url.includes("/analytics/f9/summary")) {
        return {
          allowed: true,
          financial_year_label: "2026-2027",
          kpis: {
            bill_count: 140,
            total_qty: 443,
            net_sales: 221500,
            discount_total: 12500,
            tax_total: 11075,
            gross_profit: 74200,
            gross_margin_pct: 33.5,
          },
          payment_modes: [{ mode: "CASH", bills: 90, amount: 140000 }],
        };
      }
      if (url.includes("/analytics/f9/configs") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        return {
          id: "f9cfg_custom1",
          name: body.name,
          is_system: false,
          apply_to_all_users: body.apply_to_all_users,
          is_default_for_user: body.set_as_default,
          financial_year_mode: body.financial_year_mode,
          slots: body.slots,
        };
      }
      return {};
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders 6 preconfigured charts (A-F), auto-resizes when slot C is set to None, and opens Summary & Configure", async () => {
    await act(async () => {
      root.render(
        <F9BusinessDashboardModal
          isOpen={true}
          onClose={vi.fn()}
          userRole="ADMIN"
          onNotification={vi.fn()}
        />,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const dash = container.querySelector('[data-testid="f9-dashboard-modal"]') as HTMLElement;
    expect(dash).toBeTruthy();
    expect(dash.textContent).toContain("Dashboard for Current Financial Year 2026-2027");
    expect(dash.querySelectorAll('[data-testid^="f9-chart-card-"]').length).toBe(6);
    expect(dash.textContent).toContain("A. Last 7 Days Sales");
    expect(dash.textContent).toContain("C. Top 10 Styles");

    // Open Configure modal and set Area C to None (CHART0)
    await act(async () => {
      (dash.querySelector('[data-testid="f9-configure-btn"]') as HTMLButtonElement).click();
    });
    const cfgModal = dash.querySelector('[data-testid="f9-configure-modal"]') as HTMLElement;
    expect(cfgModal).toBeTruthy();

    const selectC = cfgModal.querySelector('select[aria-label="Chart Area C Report"]') as HTMLSelectElement;
    await act(async () => {
      selectC.value = "CHART0";
      selectC.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      (cfgModal.querySelector('[data-testid="f9-config-ok-btn"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 30));
    });

    // Slot C removed -> 5 charts remain cleanly resized
    expect(dash.querySelectorAll('[data-testid^="f9-chart-card-"]').length).toBe(5);
    expect(dash.querySelector('[data-testid="f9-chart-card-C"]')).toBeNull();

    // Open Summary Info modal
    await act(async () => {
      (dash.querySelector('[data-testid="f9-summary-btn"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 20));
    });
    const summaryModal = dash.querySelector('[data-testid="f9-summary-modal"]') as HTMLElement;
    expect(summaryModal).toBeTruthy();
    expect(summaryModal.textContent).toContain("Summary Info — FY 2026-2027");
    expect(summaryModal.textContent).toContain("33.5%");
  });

  it("saves a named F9 configuration with Set as Default and dispatches F9 event from Footer button", async () => {
    const f9Listener = vi.fn();
    window.addEventListener("smriti_open_f9_dashboard", f9Listener);

    await act(async () => {
      root.render(
        <div>
          <WorkspaceStatusBar activeModuleTitle="Dashboard" userName="Admin" userRole="ADMIN" />
          <F9BusinessDashboardModal isOpen={true} onClose={vi.fn()} userRole="ADMIN" />
        </div>,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const footerBtn = container.querySelector('[data-testid="footer-f9-dashboard-btn"]') as HTMLButtonElement;
    expect(footerBtn).toBeTruthy();
    act(() => {
      footerBtn.click();
    });
    expect(f9Listener).toHaveBeenCalledTimes(1);
    window.removeEventListener("smriti_open_f9_dashboard", f9Listener);

    const cfgBtn = container.querySelector('[data-testid="f9-configure-btn"]') as HTMLButtonElement;
    await act(async () => {
      cfgBtn.click();
    });

    const nameInput = container.querySelector('[data-testid="f9-config-name-input"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(nameInput, "Owner Margin View");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Save") as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });

    const selector = container.querySelector('[data-testid="f9-config-selector"]') as HTMLSelectElement;
    expect(selector.textContent).toContain("Owner Margin View");
  });
});
