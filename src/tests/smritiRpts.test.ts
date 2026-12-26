/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 8.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: SMRITI Retail OS Reports Refactor Test Suite
 */

import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  SMRITI_MENU_TO_REPORT_MAP,
  SMRITI_REPORT_SPECS,
  resolveReportIdFromMenu,
  getSmritiReportSpec,
  dispatchSmritiReportLaunch,
  consumePendingSmritiReportLaunch,
} from "../components/reports/smritiReportRegistry";

describe("SMRITI Retail OS Reports Refactor — Deep-Link Registry, Live Hub & Criteria UX", () => {
  beforeEach(() => {
    consumePendingSmritiReportLaunch();
  });

  it("1. Maps every Reports menu leaf in SMRITI_MENU_TO_REPORT_MAP to a valid report ID or Hub", () => {
    const entries = Object.entries(SMRITI_MENU_TO_REPORT_MAP);
    expect(entries.length).toBeGreaterThanOrEqual(45);
    for (const [menuId, reportId] of entries) {
      expect(resolveReportIdFromMenu(menuId)).toBe(reportId);
      if (reportId !== "__HUB__") {
        expect(typeof reportId).toBe("string");
        expect(reportId.startsWith("RPT-")).toBe(true);
      }
    }
  });

  it("2. Defines core SMRITI Retail OS report specs across Sales, Stock, Cash, Purchase, Tax & MIS", () => {
    const requiredIds = [
      "RPT-SAL-016",
      "RPT-TAX-002",
      "RPT-TAX-003",
      "RPT-TAX-001",
      "RPT-TAX-005",
      "RPT-INV-001",
      "RPT-INV-002",
      "RPT-INV-005",
      "RPT-INV-006",
      "RPT-CSH-001",
      "RPT-CSH-002",
      "RPT-CSH-003",
      "RPT-CSH-004",
      "RPT-CSH-005",
      "RPT-CSH-006",
      "RPT-MIS-001",
      "RPT-MIS-002",
      "RPT-MIS-003",
      "RPT-MIS-004",
      "RPT-MIS-006",
      "RPT-MIS-007",
      "RPT-MRC-002",
    ];
    for (const id of requiredIds) {
      const spec = getSmritiReportSpec(id);
      expect(spec).not.toBeNull();
      expect(spec?.menuPath.length).toBeGreaterThan(0);
      expect(SMRITI_REPORT_SPECS[id]).toBeDefined();
    }
  });

  it("3. Stores and consumes pending deep-link launch payload cleanly across unmounted/mounted switches", () => {
    const dispatched = dispatchSmritiReportLaunch("rep-sales-daily-book", "Daily Sales Book");
    expect(dispatched).toBe("RPT-SAL-016");
    const firstRead = consumePendingSmritiReportLaunch();
    expect(firstRead).toEqual({
      menuItemId: "rep-sales-daily-book",
      reportId: "RPT-SAL-016",
      label: "Daily Sales Book",
    });
    expect(consumePendingSmritiReportLaunch()).toBeNull();
  });

  it("4. Wires EnterpriseMenuBar, ReportViewerToolbar, reportDataFetcher & SmritiReportEngine cleanly", () => {
    const menuSrc = fs.readFileSync(path.resolve("src/components/shell/EnterpriseMenuBar.tsx"), "utf8");
    expect(menuSrc).toContain("dispatchSmritiReportLaunch");

    const fetcherSrc = fs.readFileSync(path.resolve("src/components/reports/reportDataFetcher.ts"), "utf8");
    expect(fetcherSrc).toContain("/sales-reports/daily-sales-book");
    expect(fetcherSrc).toContain("/finance/cash-transactions");
    expect(fetcherSrc).toContain("/finance/till-status");
    expect(fetcherSrc).toContain("/sales-reports/gross-margin");
    expect(fetcherSrc).toContain("/inventory-reports/non-moving");
    expect(fetcherSrc).toContain("stock_filter=");
    expect(fetcherSrc).toContain("valuation_basis=");

    const headerSrc = fs.readFileSync(path.resolve("src/components/reports/ReportHeader.tsx"), "utf8");
    expect(headerSrc).toContain("report-viewer-run-f8-btn");
    expect(headerSrc).toContain("By Cost Price");
    expect(headerSrc).toContain("By Selling Price");
    expect(headerSrc).toContain("Include Void / Cancelled");
    expect(headerSrc).toContain("min-h-[52px]");

    const layoutSrc = fs.readFileSync(path.resolve("src/components/reports/ReportLayout.tsx"), "utf8");
    expect(layoutSrc).toContain("ReportHeader");
    expect(layoutSrc).toContain("activeFilterBadges.length > 0");

    const toolbarSrc = fs.readFileSync(path.resolve("src/components/reports/views/ReportViewerToolbar.tsx"), "utf8");
    expect(toolbarSrc).toContain("ReportHeader");

    const engineSrc = fs.readFileSync(path.resolve("src/components/reports/SmritiReportEngine.tsx"), "utf8");
    expect(engineSrc).toContain("PAGE_SIZE = 50");
    expect(engineSrc).toContain("paginatedData");
    expect(engineSrc).not.toContain("bg-slate-950 text-slate-400 font-mono text-[10px]");
  });
});
