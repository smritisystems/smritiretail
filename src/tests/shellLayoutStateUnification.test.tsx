// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-14
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Phase 1 Session 3b — Unified Shell Layout State, Persistence, Kiosk Lock & Tablet Breakpoint Tests
 */

import React, { useEffect } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/shell/AppShell.tsx";
import { WorkspaceProvider, useWorkspace } from "../contexts/WorkspaceContext.tsx";
import { ThemeProvider } from "../contexts/ThemeContext.tsx";
import { NotificationProvider } from "../notifications/notification_store.tsx";
import { DrillDownProvider } from "../components/drilldown/drilldown_store.tsx";
import { ActiveFieldProvider } from "../context/ActiveFieldContext.tsx";
import { LayoutEngineProvider, useLayoutEngine } from "../layout_engine/layout_store.tsx";
import {
  BILLING_DEFAULT_LAYOUT,
  buildShellLayoutStorageKey,
  DEVICE_ID_STORAGE_KEY,
  STANDARD_DEFAULT_LAYOUT,
} from "../layout_engine/shellLayout.ts";

describe("Phase 1 Session 3b: Unified Shell Layout State, Scoped Persistence & Kiosk Lock", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalInnerWidth = 1024;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    originalInnerWidth = window.innerWidth;
    localStorage.clear();
    sessionStorage.clear();
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1440,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    vi.restoreAllMocks();
  });

  it("unifies LayoutEngine, WorkspaceContext.focusMode, and AppShell 3-state regions without remounting or blurring scan input", () => {
    let mountCount = 0;
    let unmountCount = 0;
    let latestLayoutEngine!: ReturnType<typeof useLayoutEngine>;
    let latestWorkspace!: ReturnType<typeof useWorkspace>;

    const ProbeHarness: React.FC = () => {
      latestLayoutEngine = useLayoutEngine();
      latestWorkspace = useWorkspace();

      useEffect(() => {
        mountCount += 1;
        return () => {
          unmountCount += 1;
        };
      }, []);

      return <input id="directStockNo" defaultValue="SCAN-001" />;
    };

    act(() => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialUserId="cashier-1" initialActiveTab="dashboard">
                  <WorkspaceProvider>
                    <AppShell
                      activeModuleId="dashboard"
                      activeModuleTitle="Executive Hub"
                      onSelectModule={vi.fn()}
                      onNavigateHome={vi.fn()}
                    >
                      <ProbeHarness />
                    </AppShell>
                  </WorkspaceProvider>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    const scanInput = container.querySelector<HTMLInputElement>("#directStockNo");
    expect(scanInput).not.toBeNull();
    act(() => {
      scanInput!.focus();
    });
    expect(document.activeElement).toBe(scanInput);
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
    expect(latestWorkspace.focusMode).toBe(false);
    expect(latestLayoutEngine.shellLayout).toEqual(STANDARD_DEFAULT_LAYOUT);

    // Toggling WorkspaceContext.toggleFocusMode hides all three shell regions via CSS + inert
    act(() => {
      latestWorkspace.toggleFocusMode();
    });

    expect(latestWorkspace.focusMode).toBe(true);
    expect(latestLayoutEngine.isFocusMode).toBe(true);
    expect(latestLayoutEngine.shellLayout).toEqual({
      sidebar: "hidden",
      topBar: "hidden",
      bottomBar: "hidden",
      statusStrip: "expanded",
    });

    const topRegion = container.querySelector<HTMLElement>('[data-shell-region="topBar"]');
    const railRegion = container.querySelector<HTMLElement>('[data-shell-region="rail"]');
    const bottomRegion = container.querySelector<HTMLElement>('[data-shell-region="bottomBar"]');

    expect(topRegion?.hasAttribute("inert")).toBe(true);
    expect(railRegion?.hasAttribute("inert")).toBe(true);
    expect(bottomRegion?.hasAttribute("inert")).toBe(true);
    expect(topRegion?.getAttribute("aria-hidden")).toBe("true");
    expect(railRegion?.getAttribute("aria-hidden")).toBe("true");
    expect(bottomRegion?.getAttribute("aria-hidden")).toBe("true");

    // Outside edge reveal handles exist with aria-expanded=false
    expect(container.querySelector('[data-shell-reveal="topBar"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-shell-reveal="sidebar"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-shell-reveal="bottomBar"]')?.getAttribute("aria-expanded")).toBe("false");

    // Child remained mounted once and kept focus
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
    expect(document.activeElement).toBe(scanInput);

    // Exiting focus mode restores expanded regions while keeping focus
    act(() => {
      latestWorkspace.toggleFocusMode();
    });
    expect(latestWorkspace.focusMode).toBe(false);
    expect(latestLayoutEngine.shellLayout).toEqual(STANDARD_DEFAULT_LAYOUT);
    expect(topRegion?.hasAttribute("inert")).toBe(false);
    expect(railRegion?.hasAttribute("inert")).toBe(false);
    expect(bottomRegion?.hasAttribute("inert")).toBe(false);

    // Cycle topBar expanded -> collapsed -> hidden -> expanded via header button without losing scan focus
    const topBarBtn = container.querySelector<HTMLButtonElement>('[data-shell-toggle="topBar"]');
    expect(topBarBtn?.getAttribute("aria-expanded")).toBe("true");
    act(() => {
      topBarBtn?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      topBarBtn?.click();
    });
    expect(latestLayoutEngine.shellLayout.topBar).toBe("collapsed");
    expect(container.querySelector("header")?.getAttribute("data-topbar-state")).toBe("collapsed");
    expect(topBarBtn?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(scanInput);

    // Cycle bottomBar expanded -> collapsed -> hidden
    const bottomBarBtn = container.querySelector<HTMLButtonElement>('[data-shell-toggle="bottomBar"]');
    expect(bottomBarBtn?.getAttribute("aria-expanded")).toBe("true");
    act(() => {
      bottomBarBtn?.click();
    });
    expect(latestLayoutEngine.shellLayout.bottomBar).toBe("collapsed");
    expect(container.querySelector("footer")?.getAttribute("data-bottombar-compact")).toBe("true");

    act(() => {
      bottomBarBtn?.click();
    });
    expect(latestLayoutEngine.shellLayout.bottomBar).toBe("hidden");
    expect(bottomRegion?.hasAttribute("inert")).toBe(true);
    expect(container.querySelector('[data-shell-reveal="bottomBar"]')?.getAttribute("aria-expanded")).toBe("false");

    // Reveal bottomBar via edge handle without losing scan focus
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-shell-reveal="bottomBar"]')?.click();
    });
    expect(latestLayoutEngine.shellLayout.bottomBar).toBe("expanded");
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
    expect(document.activeElement).toBe(scanInput);
  });

  it("persists layout independently by user + device + module across unmount/reload and user switches", () => {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, "dev-terminal-a");
    let capturedEngine!: ReturnType<typeof useLayoutEngine>;

    const Capture: React.FC = () => {
      capturedEngine = useLayoutEngine();
      return null;
    };

    const renderForUser = (userId: string) => {
      act(() => {
        root.render(
          <LayoutEngineProvider initialUserId={userId}>
            <Capture />
          </LayoutEngineProvider>,
        );
      });
    };

    // User A configures pos=collapsed and item-master=expanded
    renderForUser("user-a");
    act(() => {
      capturedEngine.setRegionState("sidebar", "collapsed", "pos");
      capturedEngine.setRegionState("sidebar", "expanded", "item-master");
    });

    const userAPosKey = buildShellLayoutStorageKey("user-a", "dev-terminal-a", "pos");
    const userAItemKey = buildShellLayoutStorageKey("user-a", "dev-terminal-a", "item-master");
    const altDeviceKey = buildShellLayoutStorageKey("user-a", "dev-terminal-b", "pos");

    expect(localStorage.getItem(userAPosKey)).not.toBeNull();
    expect(localStorage.getItem(userAItemKey)).not.toBeNull();
    expect(localStorage.getItem(altDeviceKey)).toBeNull();

    // Unmount and remount to simulate browser reload for User A
    act(() => {
      root.unmount();
    });
    root = createRoot(container);
    renderForUser("user-a");

    expect(capturedEngine.getShellLayoutForModule("pos").sidebar).toBe("collapsed");
    expect(capturedEngine.getShellLayoutForModule("item-master").sidebar).toBe("expanded");

    // Switch to User B -> gets clean module manifest defaults independently of User A
    renderForUser("user-b");
    expect(capturedEngine.getShellLayoutForModule("pos")).toEqual(BILLING_DEFAULT_LAYOUT);
    expect(capturedEngine.getShellLayoutForModule("item-master")).toEqual(STANDARD_DEFAULT_LAYOUT);

    // Modify User B and confirm User A remains untouched
    act(() => {
      capturedEngine.setRegionState("sidebar", "expanded", "pos");
    });
    expect(capturedEngine.getShellLayoutForModule("pos").sidebar).toBe("expanded");

    renderForUser("user-a");
    expect(capturedEngine.getShellLayoutForModule("pos").sidebar).toBe("collapsed");
  });

  it("enforces module manifest kioskLock so locked billing terminals cannot expose sidebar or hidden chrome", () => {
    let capturedEngine!: ReturnType<typeof useLayoutEngine>;

    const Probe: React.FC = () => {
      capturedEngine = useLayoutEngine();
      return <div data-testid="kiosk-canvas">Cashier Kiosk</div>;
    };

    act(() => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider
                  initialUserId="cashier-kiosk"
                  initialActiveTab="pos"
                  moduleManifestOverrides={{
                    pos: {
                      defaults: {
                        sidebar: "hidden",
                        topBar: "collapsed",
                        bottomBar: "hidden",
                        statusStrip: "collapsed",
                      },
                      kioskLock: {
                        locked: true,
                        allowedRegions: [],
                        lockNotice: "Locked to counter billing layout",
                      },
                    },
                  }}
                >
                  <WorkspaceProvider>
                    <AppShell
                      activeModuleId="pos"
                      activeModuleTitle="POS Billing"
                      onSelectModule={vi.fn()}
                      onNavigateHome={vi.fn()}
                    >
                      <Probe />
                    </AppShell>
                  </WorkspaceProvider>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    const shellRoot = container.querySelector<HTMLElement>('[data-shell-root="true"]');
    expect(shellRoot?.getAttribute("data-kiosk-locked")).toBe("true");
    expect(container.querySelector('[data-shell-region="rail"]')?.hasAttribute("inert")).toBe(true);
    expect(container.querySelector('[data-shell-region="bottomBar"]')?.hasAttribute("inert")).toBe(true);

    // Reveal handles & lockable toggles must NOT render when regions are kiosk-locked
    expect(container.querySelector('[data-shell-reveal="sidebar"]')).toBeNull();
    expect(container.querySelector('[data-shell-reveal="bottomBar"]')).toBeNull();
    expect(container.querySelector('[data-shell-toggle="topBar"]')).toBeNull();
    expect(container.querySelector('[data-shell-toggle="focus"]')).toBeNull();
    expect(container.querySelector('header button[aria-controls="workspace-navigation"]')).toBeNull();

    // Imperative calls cannot bypass kioskLock
    act(() => {
      capturedEngine.setRegionState("sidebar", "expanded", "pos");
      capturedEngine.cycleRegionState("topBar", "pos");
      capturedEngine.toggleSidebar();
      capturedEngine.toggleFocusMode("pos");
    });

    expect(capturedEngine.getShellLayoutForModule("pos")).toEqual({
      sidebar: "hidden",
      topBar: "collapsed",
      bottomBar: "hidden",
      statusStrip: "collapsed",
    });
    expect(container.querySelector('[data-shell-region="rail"]')?.hasAttribute("inert")).toBe(true);
  });

  it("switches sidebar into an overlay dialog drawer at tablet breakpoint (<= 1024px) and closes on Escape", () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 900,
    });

    act(() => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialUserId="tablet-mgr" initialActiveTab="dashboard">
                  <AppShell
                    activeModuleId="dashboard"
                    activeModuleTitle="Executive Hub"
                    onSelectModule={vi.fn()}
                    onNavigateHome={vi.fn()}
                  >
                    <input id="directStockNo" defaultValue="TAB-SCAN" />
                  </AppShell>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    const shellRoot = container.querySelector<HTMLElement>('[data-shell-root="true"]');
    expect(shellRoot?.getAttribute("data-viewport-mode")).toBe("compact");

    const menuButton = container.querySelector<HTMLButtonElement>('button[aria-controls="workspace-navigation"]');
    expect(menuButton?.getAttribute("aria-label")).toBe("Open navigation menu");
    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");

    const navDrawer = container.querySelector<HTMLElement>("#workspace-navigation");
    expect(navDrawer?.getAttribute("role")).toBeNull();

    act(() => {
      menuButton?.click();
    });

    expect(menuButton?.getAttribute("aria-expanded")).toBe("true");
    expect(navDrawer?.getAttribute("role")).toBe("dialog");
    expect(navDrawer?.getAttribute("aria-modal")).toBe("true");

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });

    expect(menuButton?.getAttribute("aria-expanded")).toBe("false");
    expect(navDrawer?.getAttribute("role")).toBeNull();
  });

  it("includes prefers-reduced-motion styles and reduced-motion classes for shell transitions", () => {
    const cssText = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
    expect(cssText).toContain("@media (prefers-reduced-motion: reduce)");

    act(() => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialActiveTab="dashboard">
                  <AppShell
                    activeModuleId="dashboard"
                    activeModuleTitle="Executive Hub"
                    onSelectModule={vi.fn()}
                    onNavigateHome={vi.fn()}
                  >
                    <div>Workspace</div>
                  </AppShell>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    expect(container.querySelector("header")?.className).toContain("motion-reduce:transition-none");
    expect(container.querySelector('aside[aria-label="Contextual navigation"]')?.className).toContain(
      "motion-reduce:transition-none",
    );
    expect(container.querySelector("footer")?.className).toContain("motion-reduce:transition-none");
  });
});
