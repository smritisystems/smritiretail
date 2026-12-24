// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.1-session1
 * Created      : 2026-12-14
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Phase 1 Session 1 — AppShell Remount & Focus-Loss Characterization Test
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { AppShell } from "../components/shell/AppShell.tsx";
import { LayoutEngineProvider } from "../layout_engine/layout_store.tsx";

vi.mock("../lib/apiFetch.ts", () => ({
  apiFetchV1: vi.fn().mockResolvedValue({}),
}));

vi.mock("../lib/apiFetchV1.ts", () => ({
  apiFetchV1: vi.fn().mockResolvedValue({}),
  hasAuthSession: vi.fn().mockReturnValue(false),
}));

vi.mock("../components/shell/GlobalHeader", () => ({
  GlobalHeader: () => <div data-testid="mock-global-header">GlobalHeader</div>,
}));

vi.mock("../components/shell/NavRail", () => ({
  NavRail: () => <aside data-testid="mock-nav-rail">NavRail</aside>,
}));

vi.mock("../components/shell/WorkspaceStatusBar", () => ({
  WorkspaceStatusBar: () => <footer data-testid="mock-status-bar">WorkspaceStatusBar</footer>,
}));

describe("Phase 1 Session 1: AppShell zeroChromeFocus remount & focus-loss characterization", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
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

  // Session 3a: single-tree AppShell preserves child mount identity and scan-input focus.
  it("preserves child mount identity and scan-input focus when toggling zeroChromeFocus", () => {
    let mountCount = 0;
    let unmountCount = 0;

    const ProbeBillingChild: React.FC = () => {
      useEffect(() => {
        mountCount += 1;
        return () => {
          unmountCount += 1;
        };
      }, []);
      return <input id="directStockNo" data-testid="billing-scan-input" defaultValue="SKU-1001" />;
    };

    const renderShell = (zeroChromeFocus: boolean) => {
      act(() => {
        root.render(
          <LayoutEngineProvider>
            <AppShell
              activeModuleId="billing-workspace"
              activeModuleTitle="Billing Workspace"
              onSelectModule={vi.fn()}
              onNavigateHome={vi.fn()}
              zeroChromeFocus={zeroChromeFocus}
            >
              <ProbeBillingChild />
            </AppShell>
          </LayoutEngineProvider>
        );
      });
    };

    renderShell(false);

    const initialInput = container.querySelector<HTMLInputElement>("#directStockNo");
    expect(initialInput).not.toBeNull();
    act(() => {
      initialInput!.focus();
    });
    expect(document.activeElement).toBe(initialInput);
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);

    // Toggling zeroChromeFocus hides chrome via CSS + inert without unmounting children.
    renderShell(true);

    expect({
      mountCount,
      unmountCount,
      initialInputConnected: initialInput!.isConnected,
      sameFocusedElement: document.activeElement === initialInput,
      activeTag: document.activeElement?.tagName,
    }).toEqual({
      mountCount: 1,
      unmountCount: 0,
      initialInputConnected: true,
      sameFocusedElement: true,
      activeTag: "INPUT",
    });

    // Toggling back to standard chrome also preserves child identity and scan focus.
    renderShell(false);
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
    expect(document.activeElement).toBe(initialInput);
  });

  it("keeps scan-input focus and mounts children once with real unmocked GlobalHeader, NavRail, and WorkspaceStatusBar", async () => {
    vi.resetModules();
    vi.doUnmock("../components/shell/GlobalHeader");
    vi.doUnmock("../components/shell/NavRail");
    vi.doUnmock("../components/shell/WorkspaceStatusBar");
    vi.doMock("../lib/apiFetch.ts", () => ({
      apiFetchV1: vi.fn().mockResolvedValue({}),
    }));
    vi.doMock("../lib/apiFetchV1.ts", () => ({
      apiFetchV1: vi.fn().mockResolvedValue({}),
      hasAuthSession: vi.fn().mockReturnValue(false),
      getTenantCompanyContext: vi.fn().mockReturnValue({ companyId: "CMP-1", companyName: "Test Co" }),
    }));

    const [
      { AppShell: RealAppShell },
      { LayoutEngineProvider: RealLayoutEngineProvider },
      { ThemeProvider },
      { DrillDownProvider },
      { ActiveFieldProvider },
      { NotificationProvider },
    ] = await Promise.all([
      import("../components/shell/AppShell.tsx"),
      import("../layout_engine/layout_store.tsx"),
      import("../contexts/ThemeContext.tsx"),
      import("../components/drilldown/drilldown_store.tsx"),
      import("../context/ActiveFieldContext.tsx"),
      import("../notifications/notification_store.tsx"),
    ]);

    let mountCount = 0;
    let unmountCount = 0;

    const RealChromeProbeChild: React.FC = () => {
      useEffect(() => {
        mountCount += 1;
        return () => {
          unmountCount += 1;
        };
      }, []);
      return <input id="directStockNo" data-testid="real-chrome-scan-input" defaultValue="BARCODE-99" />;
    };

    const renderRealShell = (zeroChromeFocus: boolean) => {
      act(() => {
        root.render(
          <ThemeProvider>
            <NotificationProvider>
              <DrillDownProvider>
                <ActiveFieldProvider>
                  <RealLayoutEngineProvider>
                    <RealAppShell
                      activeModuleId="billing-workspace"
                      activeModuleTitle="Billing Workspace"
                      onSelectModule={vi.fn()}
                      onNavigateHome={vi.fn()}
                      userName="Cashier One"
                      userRole="CASHIER"
                      zeroChromeFocus={zeroChromeFocus}
                    >
                      <RealChromeProbeChild />
                    </RealAppShell>
                  </RealLayoutEngineProvider>
                </ActiveFieldProvider>
              </DrillDownProvider>
            </NotificationProvider>
          </ThemeProvider>
        );
      });
    };

    renderRealShell(false);

    // Real unmocked chrome elements must exist in DOM (with sidebar permanently removed)
    expect(container.querySelector("header")).not.toBeNull();
    expect(container.querySelector('aside[aria-label="Contextual navigation"]')).toBeNull();
    expect(container.querySelector("footer")).not.toBeNull();

    const scanInput = container.querySelector<HTMLInputElement>("#directStockNo");
    expect(scanInput).not.toBeNull();
    act(() => {
      scanInput!.focus();
    });
    expect(document.activeElement).toBe(scanInput);

    // Toggle zeroChromeFocus ON -> chrome unmounts inside single wrapper, <main> keeps identity & focus
    renderRealShell(true);

    expect(container.querySelector("header")).toBeNull();
    expect(container.querySelector('aside[aria-label="Contextual navigation"]')).toBeNull();
    expect(container.querySelector("footer")).toBeNull();
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
    expect(scanInput!.isConnected).toBe(true);
    expect(document.activeElement).toBe(scanInput);

    // Toggle zeroChromeFocus OFF -> chrome remounts around <main>, child never remounted, scan input still focused
    renderRealShell(false);
    expect(container.querySelector("header")).not.toBeNull();
    expect(container.querySelector('aside[aria-label="Contextual navigation"]')).toBeNull();
    expect(container.querySelector("footer")).not.toBeNull();
    expect(mountCount).toBe(1);
    expect(unmountCount).toBe(0);
    expect(document.activeElement).toBe(scanInput);
  });

  it("registers no chrome listeners, intervals, or fetches in zeroChromeFocus mode", async () => {
    vi.resetModules();
    vi.doUnmock("../components/shell/GlobalHeader");
    vi.doUnmock("../components/shell/NavRail");
    vi.doUnmock("../components/shell/WorkspaceStatusBar");

    const apiFetchSpy = vi.fn().mockResolvedValue({});
    vi.doMock("../lib/apiFetch.ts", () => ({
      apiFetchV1: apiFetchSpy,
    }));
    vi.doMock("../lib/apiFetchV1.ts", () => ({
      apiFetchV1: apiFetchSpy,
      hasAuthSession: vi.fn().mockReturnValue(true),
      getTenantCompanyContext: vi.fn().mockReturnValue({ companyId: "CMP-1", companyName: "Test Co" }),
    }));

    const windowAddSpy = vi.spyOn(window, "addEventListener");
    const setIntervalSpy = vi.spyOn(window, "setInterval");

    const [
      { AppShell: RealAppShell },
      { LayoutEngineProvider: RealLayoutEngineProvider },
      { ThemeProvider },
      { DrillDownProvider },
      { ActiveFieldProvider },
      { NotificationProvider },
    ] = await Promise.all([
      import("../components/shell/AppShell.tsx"),
      import("../layout_engine/layout_store.tsx"),
      import("../contexts/ThemeContext.tsx"),
      import("../components/drilldown/drilldown_store.tsx"),
      import("../context/ActiveFieldContext.tsx"),
      import("../notifications/notification_store.tsx"),
    ]);

    const chromeEvents = [
      "online",
      "offline",
      "smriti_company_context_updated",
      "smriti_tenant_context_updated",
      "storage",
    ];

    // 1. Mount directly in zeroChromeFocus=true
    await act(async () => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <RealLayoutEngineProvider>
                  <RealAppShell
                    activeModuleId="billing-workspace"
                    activeModuleTitle="Billing Workspace"
                    onSelectModule={vi.fn()}
                    onNavigateHome={vi.fn()}
                    zeroChromeFocus={true}
                  >
                    <input id="directStockNo" defaultValue="SCAN" />
                  </RealAppShell>
                </RealLayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>
      );
      await Promise.resolve();
    });

    const addedInZeroChrome = windowAddSpy.mock.calls.map((c) => String(c[0]));
    for (const ev of chromeEvents) {
      expect(addedInZeroChrome).not.toContain(ev);
    }
    expect(setIntervalSpy).not.toHaveBeenCalled();
    // Chrome-only endpoints (/auth/me from WorkspaceStatusBar/CompanySelector, /auth/tenants from CompanySelector)
    // must NOT be called (LayoutEngineProvider calls /layout/preferences once on mount).
    const chromeApiCallsZero = apiFetchSpy.mock.calls.filter(
      (c) => c[0] === "/auth/me" || c[0] === "/auth/tenants"
    );
    expect(chromeApiCallsZero).toEqual([]);

    // 2. Contrast: switching to standard chrome (zeroChromeFocus=false) mounts GlobalHeader/CompanySelector + WorkspaceStatusBar,
    // which immediately register chrome listeners, 60s interval, and /auth/me + /auth/tenants fetches.
    await act(async () => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <RealLayoutEngineProvider>
                  <RealAppShell
                    activeModuleId="billing-workspace"
                    activeModuleTitle="Billing Workspace"
                    onSelectModule={vi.fn()}
                    onNavigateHome={vi.fn()}
                    zeroChromeFocus={false}
                  >
                    <input id="directStockNo" defaultValue="SCAN" />
                  </RealAppShell>
                </RealLayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>
      );
      await Promise.resolve();
    });

    const addedInStandard = windowAddSpy.mock.calls.map((c) => String(c[0]));
    expect(addedInStandard).toContain("online");
    expect(addedInStandard).toContain("offline");
    expect(addedInStandard).toContain("smriti_company_context_updated");
    expect(setIntervalSpy).toHaveBeenCalled();
    expect(apiFetchSpy).toHaveBeenCalledWith("/auth/me");
    expect(apiFetchSpy).toHaveBeenCalledWith("/auth/tenants");
  });
});
