// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-14
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Characterization Tests for ReportDesignerTab & ProcurementVisualReportsTab
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const mockApiFetchV1 = vi.fn();

vi.mock("../lib/apiFetchV1", () => ({
  apiFetchV1: (...args: any[]) => mockApiFetchV1(...args),
  recordAuditAction: vi.fn(),
}));

vi.mock("../lib/apiFetchV1.ts", () => ({
  apiFetchV1: (...args: any[]) => mockApiFetchV1(...args),
  recordAuditAction: vi.fn(),
}));

vi.mock("../services/globalExportService.ts", () => ({
  GlobalExportService: {
    exportDataset: vi.fn().mockResolvedValue({ success: true, filename: "test.xlsx" }),
    openInGoogleSheets: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("recharts", () => {
  const Stub: React.FC<any> = ({ children }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Stub,
    AreaChart: Stub,
    Area: Stub,
    BarChart: Stub,
    Bar: Stub,
    LineChart: Stub,
    Line: Stub,
    PieChart: Stub,
    Pie: Stub,
    Cell: Stub,
    ComposedChart: Stub,
    ScatterChart: Stub,
    Scatter: Stub,
    ZAxis: Stub,
    XAxis: Stub,
    YAxis: Stub,
    Tooltip: Stub,
    CartesianGrid: Stub,
    Legend: Stub,
  };
});

import { ReportDesignerTab } from "../components/ReportDesignerTab";
import { ProcurementVisualReportsTab } from "../components/procurement/ProcurementVisualReportsTab";

describe("MOD-11 Characterization: ReportDesignerTab & ProcurementVisualReportsTab", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    mockApiFetchV1.mockReset();
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path.startsWith("/reports/studios")) {
        return {
          studios: {
            sales_studio: {
              id: "sales_studio",
              title: "Sales & POS",
              reports: [
                {
                  id: "RPT-TAX-005",
                  code: "RPT-TAX-005",
                  title: "Daily Sales Register (Bill & Item Detail)",
                  category: "Sales Detail",
                  format: "Grid",
                  drillDownEnabled: true,
                },
              ],
            },
          },
        };
      }
      if (path.startsWith("/reports/schedules")) return [];
      if (path.startsWith("/reports/bill-wise-items")) {
        return {
          lines: [
            {
              invoice_number: "INV-1001",
              invoice_date: "2026-08-01",
              customer_name: "Walk-in",
              product_code: "SKU-01",
              product_name: "Sample Item",
              quantity: 2,
              unit_price: 500,
              tax_amount: 120,
              net_amount: 1120,
            },
          ],
          summary: { total_bills: 1, total_qty: 2, total_net: 1120 },
        };
      }
      if (path.startsWith("/reports/procurement-dashboard/summary")) {
        return {
          company_name: "SMRITI Test Corp",
          store_location_name: "All Locations",
          date_range_label: "01 Apr 2026 - 31 Mar 2027",
          kpi_cards: [
            {
              id: "purchase_orders",
              title: "Purchase Orders",
              value: "12",
              numeric_value: 12,
              subtext: "Open: 12 Closed: 0",
              trend_direction: "up",
              trend_percentage: "12 active",
              color: "sky",
              icon_name: "shopping_cart",
            },
          ],
          spend_trend: [],
          workflow_stages: [],
          top_suppliers: [],
          po_status_breakdown: [],
          total_pos_for_status: 12,
          reorder_alerts: [],
          supplier_performance: [],
          open_pos_and_receipts: [],
          fulfillment_stream: [
            {
              id: "po-01",
              doc_type: "PO",
              doc_no: "PO-T-101",
              date: "28 Aug 2026",
              supplier: "APEX FOOTWEAR",
              item_sku: "SKU-01",
              qty: 100,
              unit: "Pairs",
              value: 50000,
              formatted_value: "50,000",
              status: "Received",
              status_badge: "green",
              next_action: null,
              next_action_label: null,
              updated_by: "Tester",
              updated_on: "28 Aug 2026 12:00",
            },
          ],
          stream_counts: { all: 1, purchase_orders: 1, goods_receipts: 0, supplier_invoices: 0 },
          active_filters_count: 0,
          article_spend: [],
          color_spend: [],
          size_breakdown: [],
          attribute_reorder_alerts: [],
          article_color_heatmap: { columns: [], rows: [] },
          supplier_lead_time_scatter: [],
          filter_options: { suppliers: [], stores: [], brands: [], categories: [], statuses: [] },
          config: {
            layout_mode: "standard",
            kpi_cards_visible: {},
            charts_visible: {},
            chart_types: {},
            tables_visible: {},
            data_display: {},
            color_theme: "system",
          },
        };
      }
      if (path.startsWith("/reports/procurement-dashboard/config")) {
        return { config_json: {} };
      }
      return {};
    });

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("mounts ReportingCenterHub, toggles full catalog, and launches a report viewer", async () => {
    await act(async () => {
      root.render(<ReportDesignerTab currentUser={{ role: "Admin", name: "Tester" }} />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockApiFetchV1).toHaveBeenCalledWith("/reports/studios");
    expect(container.textContent).toContain("Daily Sales Register");

    const viewAllBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("View All Reports"),
    );
    expect(viewAllBtn).toBeDefined();

    await act(async () => {
      viewAllBtn!.click();
    });

    const backBtn = container.querySelector("#report-catalog-back-to-hub-btn") as HTMLButtonElement | null;
    expect(backBtn).not.toBeNull();
    expect(container.textContent).toContain("SMRITI BI & Reporting Center");

    await act(async () => {
      backBtn!.click();
    });

    expect(container.querySelector("#report-catalog-back-to-hub-btn")).toBeNull();
  });

  it("renders ProcurementVisualReportsTab and loads procurement dashboard summary", async () => {
    await act(async () => {
      root.render(<ProcurementVisualReportsTab />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockApiFetchV1).toHaveBeenCalledWith(expect.stringContaining("/reports/procurement-dashboard/summary"));
    expect(container.textContent).toContain("Purchase Orders");
    expect(container.textContent).toContain("12");
  });
});
