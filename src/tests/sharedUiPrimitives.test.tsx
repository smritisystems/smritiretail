// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Shared UI Primitives & Enterprise Layout Consistency Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

vi.mock("../lib/apiFetchV1", () => ({
  apiFetchV1: vi.fn(async () => ({ items: [] })),
  getTenantCompanyContext: vi.fn(() => ({ tenantId: "tenant-a01", companyCode: "A01" })),
  hasAuthSession: vi.fn(() => true),
}));

import {
  PageHeader,
  SubNavTabs,
  FilterBar,
  DataTableWrapper,
  CardGrid,
} from "../components/ui/index";
import { SmritiSalesPromotionsStudio } from "../components/promotions/SmritiSalesPromotionsStudio";

describe("Shared UI Primitives & Module Refactors", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    localStorage.clear();
  });

  it("1. PageHeader renders high-contrast KPIs, single primary CTA, and groups >4 secondary actions into More dropdown", async () => {
    const onPrimary = vi.fn();
    const actions = ["Sync", "Export", "Import", "Print", "Settings"].map((label) => ({
      label,
      onClick: vi.fn(),
    }));
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <PageHeader
          title="Catalogue Workspace"
          kpis={[{ label: "Active", value: 12, tone: "success" }]}
          secondaryActions={actions}
          primaryAction={{ label: "Create Item", onClick: onPrimary }}
        />,
      );
    });

    expect(container.textContent).toContain("Catalogue Workspace");
    expect(container.textContent).toContain("12");
    expect(container.textContent).toContain("Active");
    expect(container.textContent).toContain("Create Item");
    // 5 secondary actions -> first 3 inline + More button
    expect(container.textContent).toContain("Sync");
    expect(container.textContent).toContain("More");
    expect(container.textContent).not.toContain("Settings");

    const moreBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("More"),
    );
    await act(async () => {
      moreBtn?.click();
    });
    expect(container.textContent).toContain("Settings");

    await act(async () => {
      root.unmount();
    });
  });

  it("2. SubNavTabs enforces #0B2D6B active accent and groups >4 tools into More Tools", async () => {
    const onChange = vi.fn();
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SubNavTabs
          tabs={[
            { id: "list", label: "Catalog List" },
            { id: "sim", label: "Simulator" },
          ]}
          activeTabId="list"
          onChange={onChange}
          secondaryActions={["A", "B", "C", "D", "E"].map((label) => ({
            label,
            onClick: vi.fn(),
          }))}
        />,
      );
    });

    const activeTab = container.querySelector('[role="tab"][aria-selected="true"]');
    expect(activeTab?.className).toContain("bg-[#0B2D6B]");
    expect(container.textContent).toContain("More Tools");

    await act(async () => {
      root.unmount();
    });
  });

  it("3. FilterBar focuses input on '/' without hijacking Ctrl+F and renders #0B2D6B filter pills", async () => {
    const root = createRoot(container);
    const onSearch = vi.fn();
    const onFilter = vi.fn();

    await act(async () => {
      root.render(
        <FilterBar
          searchQuery=""
          onSearchChange={onSearch}
          filterOptions={[
            { id: "ALL", label: "All" },
            { id: "ACTIVE", label: "Active" },
          ]}
          activeFilterId="ALL"
          onFilterChange={onFilter}
        />,
      );
    });

    const input = container.querySelector("input") as HTMLInputElement;
    expect(input).not.toBeNull();

    // Ctrl+F must NOT focus input (leave defaultPrevented false)
    const ctrlFEvent = new KeyboardEvent("keydown", { key: "f", ctrlKey: true, cancelable: true, bubbles: true });
    window.dispatchEvent(ctrlFEvent);
    expect(ctrlFEvent.defaultPrevented).toBe(false);
    expect(document.activeElement).not.toBe(input);

    // '/' focuses input and prevents default
    const slashEvent = new KeyboardEvent("keydown", { key: "/", cancelable: true, bubbles: true });
    window.dispatchEvent(slashEvent);
    expect(slashEvent.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input);

    await act(async () => {
      root.unmount();
    });
  });

  it("4. DataTableWrapper & CardGrid render balanced symmetrical layout classes", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <div>
          <CardGrid layout="2x4">
            <div>Card 1</div>
          </CardGrid>
          <DataTableWrapper footer={<span>Footer</span>}>
            <table>
              <tbody>
                <tr><td>Row</td></tr>
              </tbody>
            </table>
          </DataTableWrapper>
        </div>,
      );
    });

    expect(container.innerHTML).toContain("lg:grid-cols-4");
    expect(container.textContent).toContain("Footer");

    await act(async () => {
      root.unmount();
    });
  });

  it("5. SmritiSalesPromotionsStudio collapses recipes by default, hides raw Formula codes, removes rose active tabs & Synced/Close header clutter", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(<SmritiSalesPromotionsStudio onClose={vi.fn()} />);
    });

    // Collapsed by default -> recipe details & Formula: leak are not rendered in initial DOM
    expect(container.textContent).toContain("Quick Retail Presets");
    expect(container.textContent).toContain("8 Ready Templates");
    expect(container.textContent).not.toContain("Formula:");

    // No competing Builder tab or Test Rules badge in SubNavTabs, no Synced/Close clutter in PageHeader
    expect(container.textContent).not.toContain("Visual Rule Builder");
    expect(container.textContent).not.toContain("Test Rules");
    expect(container.textContent).not.toContain("Sync POS");
    expect(container.querySelector('[title="Close Promotions Studio"]')).toBeNull();

    // Expand Quick Retail Presets accordion -> shows 8 balanced 2x4 cards (no 9th orphan)
    const toggleBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Quick Retail Presets"),
    );
    await act(async () => {
      toggleBtn?.click();
    });
    expect(container.textContent).toContain("Buy 2 Get 1 Free (BOGO)");
    expect(container.textContent).not.toContain("Reliance Retail Trade Concession (43.76% on MRP)");
    expect(container.textContent).not.toContain("Formula:");

    await act(async () => {
      root.unmount();
    });
  });
});
