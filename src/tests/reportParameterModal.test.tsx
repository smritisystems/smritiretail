// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: ReportParameterModal & Active Filter Badge Pills Tests
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  ReportParameterModal,
  type ReportParameterPayload,
} from "../components/reports/modals/ReportParameterModal";
import {
  ReportViewerToolbar,
  type ActiveFilterBadge,
} from "../components/reports/views/ReportViewerToolbar";

describe("ReportParameterModal & Active Filter Badge Pills", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
  });

  const baseDefaults: ReportParameterPayload = {
    granularity: "detail",
    datePreset: "all",
    startDate: "2026-04-01",
    endDate: "2026-12-26",
    warehouseIds: [],
    categories: [],
    brands: [],
    paymentModes: [],
    statuses: [],
    displayLayout: "kpi_and_grid",
    stockFilter: "all",
    valuationBasis: "cost",
    includeVoid: false,
  };

  it("1. Supports granularity, date presets, multi-select Select All/Clear, display toggle, Reset & View Report", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const onApply = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root!.render(
        <ReportParameterModal
          isOpen={true}
          reportId="RPT-SAL-016"
          reportTitle="Daily Sales Book"
          reportCategory="Sales & POS"
          initialValues={baseDefaults}
          defaultValues={baseDefaults}
          warehouseOptions={[
            { value: "WH-MAIN", label: "Main Godown", meta: "MAIN" },
            { value: "WH-EAST", label: "East Store", meta: "EAST" },
          ]}
          categoryOptions={["Footwear", "Apparel", "Accessories"]}
          brandOptions={["SMRITI Pro", "Stride"]}
          paymentModeOptions={["CASH", "UPI", "CARD"]}
          statusOptions={["COMPLETED", "PENDING", "CANCELLED"]}
          onClose={onClose}
          onApply={onApply}
        />
      );
    });

    expect(container.querySelector("#report-parameter-modal")).not.toBeNull();

    // Select Summary View radio card
    const summaryBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Summary View")
    );
    expect(summaryBtn).toBeDefined();
    await act(async () => {
      summaryBtn!.click();
    });

    // Click Last 7 Days preset pill
    const weekBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Last 7 Days"
    );
    expect(weekBtn).toBeDefined();
    await act(async () => {
      weekBtn!.click();
    });

    // Open Category multi-select and click Select All
    const catDropdownBtn = container.querySelector("#param-categories-select") as HTMLButtonElement;
    expect(catDropdownBtn).not.toBeNull();
    await act(async () => {
      catDropdownBtn.click();
    });
    const selectAllBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Select All (3)")
    );
    expect(selectAllBtn).toBeDefined();
    await act(async () => {
      selectAllBtn!.click();
    });

    // Toggle Display Layout to Grid Only
    const gridOnlyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Grid Only")
    );
    expect(gridOnlyBtn).toBeDefined();
    await act(async () => {
      gridOnlyBtn!.click();
    });

    // Click View Report
    const submitBtn = container.querySelector("#report-parameter-submit-btn") as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    expect(onApply).toHaveBeenCalledTimes(1);
    const submitted: ReportParameterPayload = onApply.mock.calls[0][0];
    expect(submitted.granularity).toBe("summary");
    expect(submitted.datePreset).toBe("week");
    expect(submitted.categories).toEqual(["Footwear", "Apparel", "Accessories"]);
    expect(submitted.displayLayout).toBe("grid_only");

    // Test Reset to Defaults button resets selections before submitting again
    const resetBtn = container.querySelector("#report-parameter-reset-btn") as HTMLButtonElement;
    await act(async () => {
      resetBtn.click();
    });
    await act(async () => {
      submitBtn.click();
    });
    expect(onApply.mock.calls[1][0]).toEqual(baseDefaults);
  });

  it("2. Renders Active Filter Badge Pills with X removal and Modify Filters trigger in ReportViewerToolbar", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const badges: ActiveFilterBadge[] = [
      { key: "cat:Footwear", dimension: "category", value: "Footwear", label: "Category: Footwear" },
      { key: "pm:UPI", dimension: "paymentMode", value: "UPI", label: "Tender: UPI" },
    ];
    const onRemoveFilterBadge = vi.fn();
    const onOpenParameterModal = vi.fn();

    await act(async () => {
      root!.render(
        <ReportViewerToolbar
          selectedReport={{ id: "RPT-SAL-016", title: "Daily Sales Book", category: "Sales & POS" }}
          setSelectedReport={vi.fn()}
          setActiveView={vi.fn()}
          setShowFullCatalogTable={vi.fn()}
          setReportRefreshKey={vi.fn()}
          loadingReports={false}
          handleTriggerExport={vi.fn()}
          handleOpenInGoogleSheets={vi.fn()}
          setShareType={vi.fn()}
          setShowShareModal={vi.fn()}
          setShowScheduleModal={vi.fn()}
          showTechnicalDetails={false}
          setShowTechnicalDetails={vi.fn()}
          breadcrumbs={[{ title: "Daily Sales Book", level: 0, id: "RPT-SAL-016" }]}
          handleBreadcrumbClick={vi.fn()}
          drillLevel={0}
          drillFilter=""
          genericReportData={null}
          filters={{ startDate: "2026-12-01", endDate: "2026-12-26", paymentMode: "All" }}
          setFilters={vi.fn()}
          activeFilterBadges={badges}
          onRemoveFilterBadge={onRemoveFilterBadge}
          onOpenParameterModal={onOpenParameterModal}
          showNotification={vi.fn()}
        />
      );
    });

    const filterBar = container.querySelector("#report-active-filter-bar");
    expect(filterBar?.textContent).toContain("Category: Footwear");
    expect(filterBar?.textContent).toContain("Tender: UPI");

    const removeCatBtn = container.querySelector(
      'button[aria-label="Remove Category: Footwear"]'
    ) as HTMLButtonElement;
    expect(removeCatBtn).not.toBeNull();
    await act(async () => {
      removeCatBtn.click();
    });
    expect(onRemoveFilterBadge).toHaveBeenCalledWith(badges[0]);

    const modifyBtn = container.querySelector("#report-modify-filters-btn") as HTMLButtonElement;
    expect(modifyBtn).not.toBeNull();
    await act(async () => {
      modifyBtn.click();
    });
    const modalLinkBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Multi-Select Modal")
    );
    expect(modalLinkBtn).toBeDefined();
    await act(async () => {
      modalLinkBtn!.click();
    });
    expect(onOpenParameterModal).toHaveBeenCalledTimes(1);
  });
});
