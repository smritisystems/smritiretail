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
 * Classification: Interactive Progressive Disclosure Top-Bar, Command Search & Home Shell Tests
 */

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/shell/AppShell.tsx";
import { FocusedHomeWorkspace } from "../components/dashboard/FocusedHomeWorkspace.tsx";
import { ThemeProvider } from "../contexts/ThemeContext.tsx";
import { NotificationProvider } from "../notifications/notification_store.tsx";
import { DrillDownProvider } from "../components/drilldown/drilldown_store.tsx";
import { ActiveFieldProvider } from "../context/ActiveFieldContext.tsx";
import { LayoutEngineProvider } from "../layout_engine/layout_store.tsx";
import { WorkspaceProvider } from "../contexts/WorkspaceContext.tsx";
import { ShortcutProvider } from "../contexts/ShortcutContext.tsx";
import * as apiFetchV1Module from "../lib/apiFetchV1.ts";

describe("Progressive Disclosure Top-Bar Shell (Interactive DOM)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1440 });
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    vi.spyOn(apiFetchV1Module, "hasAuthSession").mockReturnValue(true);
    vi.spyOn(apiFetchV1Module, "apiFetchV1").mockResolvedValue({});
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

  it("opens on-demand submenu via Alt+S and navigates items with ArrowDown and Enter", async () => {
    const onSelectModule = vi.fn();
    const onNavigateHome = vi.fn();

    await act(async () => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialActiveTab="dashboard">
                  <WorkspaceProvider>
                    <ShortcutProvider>
                      <AppShell
                        activeModuleId="dashboard"
                        activeModuleTitle="Dashboard"
                        onSelectModule={onSelectModule}
                        onNavigateHome={onNavigateHome}
                        userName="Admin"
                        userRole="ADMIN"
                      >
                        <FocusedHomeWorkspace
                          currentUser={{ name: "Admin", role: "ADMIN" }}
                          onNavigateTab={onSelectModule}
                        />
                      </AppShell>
                    </ShortcutProvider>
                  </WorkspaceProvider>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    // Sidebar is permanently removed across the shell for 100% full-width canvas
    expect(container.querySelector('[data-shell-region="rail"]')).toBeNull();
    expect(container.querySelector('aside[aria-label="Contextual navigation"]')).toBeNull();

    // Submenu hidden by default
    expect(document.body.querySelector('[data-testid="topbar-dropdown-sales-menu"]')).toBeNull();

    // Alt+S opens Sales dropdown
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", altKey: true, bubbles: true, cancelable: true }));
    });
    const dropdown = document.body.querySelector('[data-testid="topbar-dropdown-sales-menu"]') as HTMLElement;
    expect(dropdown).toBeTruthy();
    expect(dropdown.textContent).toContain("Billing & Sales");

    // ArrowDown moves to Credit Billing, Enter opens it and closes menu
    await act(async () => {
      dropdown.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
    });
    await act(async () => {
      dropdown.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(onSelectModule).toHaveBeenCalledWith("credit-billing");
    expect(document.body.querySelector('[data-testid="topbar-dropdown-sales-menu"]')).toBeNull();
  });

  it("focuses Search Menu Item on Ctrl+K, fuzzy-matches screens/reports, and opens Setup -> About / System Info modal", async () => {
    const onSelectModule = vi.fn();

    await act(async () => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialActiveTab="dashboard">
                  <WorkspaceProvider>
                    <ShortcutProvider>
                      <AppShell
                        activeModuleId="dashboard"
                        activeModuleTitle="Dashboard"
                        onSelectModule={onSelectModule}
                        onNavigateHome={vi.fn()}
                        userName="Admin"
                        userRole="ADMIN"
                      >
                        <div>Main</div>
                      </AppShell>
                    </ShortcutProvider>
                  </WorkspaceProvider>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    // Ctrl+K focuses right-side Search Menu Item input and shows list
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    const searchInput = container.querySelector('[data-testid="topbar-command-search-input"]') as HTMLInputElement;
    expect(document.activeElement).toBe(searchInput);

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(searchInput, "grn");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const resultsBox = container.querySelector('[data-testid="topbar-command-search-results"]') as HTMLElement;
    expect(resultsBox.textContent).toContain("Goods Inwards (GRN)");

    // Select first result with Enter -> navigates to grn-studio
    await act(async () => {
      searchInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(onSelectModule).toHaveBeenCalledWith("grn-studio");

    // Open Housekeeping menu (Alt+K)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", altKey: true, bubbles: true, cancelable: true }));
    });
    const hkDropdown = document.body.querySelector('[data-testid="topbar-dropdown-housekeeping-menu"]') as HTMLElement;
    expect(hkDropdown).toBeTruthy();
    expect(hkDropdown.textContent).toContain("Open Day / Close Day");
    expect(hkDropdown.textContent).toContain("Backup, Restore & Archive");

    // Open Setup menu (Alt+U) and click About / System Info
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "u", altKey: true, bubbles: true, cancelable: true }));
    });
    const setupDropdown = document.body.querySelector('[data-testid="topbar-dropdown-setup-menu"]') as HTMLElement;
    expect(setupDropdown).toBeTruthy();
    const aboutBtn = Array.from(setupDropdown.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("About / System Info"),
    ) as HTMLButtonElement;
    expect(aboutBtn).toBeTruthy();

    await act(async () => {
      aboutBtn.click();
    });
    const aboutModal = container.querySelector('[data-testid="about-system-info-modal"]') as HTMLElement;
    expect(aboutModal).toBeTruthy();
    expect(aboutModal.textContent).toContain("Release Version");
    expect(aboutModal.textContent).toContain("Serial Number");

    // Footer remains slim and hides version/serial info
    const footer = container.querySelector('[data-testid="compact-system-status-footer"]') as HTMLElement;
    expect(footer.textContent).toContain("Terminal:");
    expect(footer.textContent).toContain("User:");
    expect(footer.textContent).toContain("Financial Date:");
    expect(footer.textContent).not.toContain("v6.99");
  });

  it("navigates 4-level cascading flyouts via keyboard (Reports -> Analysis Reports -> Sales -> Bill-wise) and ArrowLeft unwinds", async () => {
    const onSelectModule = vi.fn();

    await act(async () => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialActiveTab="dashboard">
                  <WorkspaceProvider>
                    <ShortcutProvider>
                      <AppShell
                        activeModuleId="dashboard"
                        activeModuleTitle="Dashboard"
                        onSelectModule={onSelectModule}
                        onNavigateHome={vi.fn()}
                        userName="Admin"
                        userRole="ADMIN"
                      >
                        <div>Main</div>
                      </AppShell>
                    </ShortcutProvider>
                  </WorkspaceProvider>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    // Alt+R opens Reports dropdown (level 0)
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "r", altKey: true, bubbles: true, cancelable: true }));
    });
    const reportsPanel = document.body.querySelector('[data-testid="topbar-dropdown-reports-menu"]') as HTMLElement;
    expect(reportsPanel).toBeTruthy();

    // Reports items: [0=Sales, 1=Stock, 2=Stock Registers, 3=Cash, 4=MIS, 5=Analysis Reports]
    for (let step = 0; step < 5; step += 1) {
      await act(async () => {
        reportsPanel.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      });
    }
    // ArrowRight opens Analysis Reports flyout (level 1)
    await act(async () => {
      reportsPanel.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    });
    const analysisPanel = document.body.querySelector('[data-testid="topbar-submenu-reports-analysis-group"]') as HTMLElement;
    expect(analysisPanel).toBeTruthy();
    expect(analysisPanel.textContent).toContain("Report Designer");

    // ArrowRight again opens Analysis Reports -> Sales (level 2 flyout = 4th tree level!)
    await act(async () => {
      analysisPanel.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    });
    const analysisSalesPanel = document.body.querySelector('[data-testid="topbar-submenu-analysis-sales-group"]') as HTMLElement;
    expect(analysisSalesPanel).toBeTruthy();
    expect(analysisSalesPanel.textContent).toContain("Product + Brand-wise");

    // ArrowLeft closes deepest flyout cleanly without closing parent Analysis Reports panel
    await act(async () => {
      analysisSalesPanel.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    });
    expect(document.body.querySelector('[data-testid="topbar-submenu-analysis-sales-group"]')).toBeNull();
    expect(document.body.querySelector('[data-testid="topbar-submenu-reports-analysis-group"]')).toBeTruthy();

    // Re-open with ArrowRight and press Enter on Bill-wise -> opens visual-reports
    await act(async () => {
      analysisPanel.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    });
    const reopenedPanel = document.body.querySelector('[data-testid="topbar-submenu-analysis-sales-group"]') as HTMLElement;
    await act(async () => {
      reopenedPanel.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    expect(onSelectModule).toHaveBeenCalledWith("visual-reports");
    expect(document.body.querySelector('[data-testid="topbar-dropdown-reports-menu"]')).toBeNull();
  });
});
