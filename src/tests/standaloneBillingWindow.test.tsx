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
 * Classification: Verification Test Suite — Configurable Standalone Zero-Chrome Billing Window
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_BILLING_WINDOW_MODE,
  buildStandaloneTabUrl,
  getBillingSingletonWindowName,
  getResolvedBillingWindowMode,
  isBillingWindowTab,
  normalizeBillingWindowMode,
  openStandaloneExternalWindow,
  persistCachedBillingWindowMode,
  setUserBillingWindowModeOverride,
} from "../lib/billingWindowMode.ts";
import { StandaloneWindowView } from "../components/standalone/StandaloneWindowView.tsx";
import { AppShell } from "../components/shell/AppShell.tsx";
import { LayoutEngineProvider } from "../layout_engine/layout_store.tsx";
import { BillingProfileConfigModal } from "../components/billing/modals/BillingProfileConfigModal.tsx";

vi.mock("../lib/apiFetch.ts", () => ({
  apiFetchV1: vi.fn().mockResolvedValue({ items: [], total: 0 }),
}));

vi.mock("../lib/apiFetchV1.ts", () => ({
  apiFetchV1: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  clearAuthSession: vi.fn(),
  getTenantCompanyContext: vi.fn().mockReturnValue({
    companyId: "COMP-001",
    companyName: "SMRITI Retail",
  }),
}));

vi.mock("../components/shell/GlobalHeader", () => ({
  GlobalHeader: () => <div data-testid="mock-global-header">GlobalHeader</div>,
}));

vi.mock("../components/shell/NavRail", () => ({
  NavRail: () => <div data-testid="mock-nav-rail">NavRail</div>,
}));

vi.mock("../components/shell/WorkspaceStatusBar", () => ({
  WorkspaceStatusBar: () => <div data-testid="mock-status-bar">WorkspaceStatusBar</div>,
}));

function createMockStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

describe("Configurable Standalone Zero-Chrome Billing Window", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMockStorage());
    vi.stubGlobal("window", {
      location: new URL("http://localhost:3000/"),
      open: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      innerWidth: 1440,
      innerHeight: 900,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("1. defaults billing window mode to STANDALONE_POPUP and respects user override precedence", () => {
    expect(DEFAULT_BILLING_WINDOW_MODE).toBe("STANDALONE_POPUP");
    expect(getResolvedBillingWindowMode()).toBe("STANDALONE_POPUP");
    expect(normalizeBillingWindowMode("unexpected")).toBe("STANDALONE_POPUP");
    expect(normalizeBillingWindowMode("FOCUS_IN_TAB")).toBe("FOCUS_IN_TAB");

    persistCachedBillingWindowMode("FOCUS_IN_TAB");
    expect(getResolvedBillingWindowMode()).toBe("FOCUS_IN_TAB");

    setUserBillingWindowModeOverride("STANDALONE_POPUP");
    expect(getResolvedBillingWindowMode()).toBe("STANDALONE_POPUP");

    setUserBillingWindowModeOverride(null);
    expect(getResolvedBillingWindowMode()).toBe("FOCUS_IN_TAB");

    expect(isBillingWindowTab("billing-workspace")).toBe(true);
    expect(isBillingWindowTab("pos")).toBe(true);
    expect(isBillingWindowTab("credit-billing")).toBe(true);
    expect(isBillingWindowTab("report-designer")).toBe(false);
    expect(getBillingSingletonWindowName("COMP-001")).toBe("smriti_billing_singleton_COMP-001");
  });

  it("2. StandaloneWindowView renders pure zero-chrome shell without header/footer for billing-workspace", () => {
    (globalThis as any).window.location = new URL("http://localhost:3000/?standalone_tab=billing-workspace&chrome=none");

    const html = renderToStaticMarkup(
      <StandaloneWindowView
        registeredWorkspaces={[{ id: "billing-workspace", label: "Billing Workspace", icon: "point_of_sale" }]}
        renderTabSafe={(id) => <div data-testid="billing-content">Mounted:{id}</div>}
      />
    );

    expect(html).toContain('data-testid="standalone-zero-chrome-shell"');
    expect(html).toContain("Mounted:billing-workspace");
    expect(html).not.toContain("Isolated Window");
    expect(html).not.toContain("Dock Back");
  });

  it("3. StandaloneWindowView keeps Isolated Window header for non-billing tabs without chrome=none", () => {
    (globalThis as any).window.location = new URL("http://localhost:3000/?standalone_tab=report-designer");

    const html = renderToStaticMarkup(
      <StandaloneWindowView
        registeredWorkspaces={[{ id: "report-designer", label: "Report Designer", icon: "analytics" }]}
        renderTabSafe={(id) => <div data-testid="report-content">Mounted:{id}</div>}
      />
    );

    expect(html).not.toContain('data-testid="standalone-zero-chrome-shell"');
    expect(html).toContain("Isolated Window");
    expect(html).toContain("Dock Back");
  });

  it("4. openStandaloneExternalWindow launches singleton zero-chrome URL and returns false when popup is blocked", () => {
    const focusMock = vi.fn();
    const openMock = vi.fn().mockReturnValueOnce({ focus: focusMock }).mockReturnValueOnce(null);
    (globalThis as any).window.open = openMock;

    expect(buildStandaloneTabUrl("billing-workspace", { zeroChrome: true })).toBe(
      "http://localhost:3000/?standalone_tab=billing-workspace&chrome=none"
    );

    const opened = openStandaloneExternalWindow("billing-workspace", {
      zeroChrome: true,
      singletonKey: "smriti_billing_singleton_C1",
    });
    const blocked = openStandaloneExternalWindow("billing-workspace", {
      zeroChrome: true,
      singletonKey: "smriti_billing_singleton_C1",
    });

    expect(opened).toBe(true);
    expect(blocked).toBe(false);
    expect(openMock).toHaveBeenCalledWith(
      "http://localhost:3000/?standalone_tab=billing-workspace&chrome=none",
      "smriti_billing_singleton_C1",
      expect.stringContaining("popup=yes")
    );
    expect(focusMock).toHaveBeenCalledTimes(1);
  });

  it("5. AppShell zeroChromeFocus omits GlobalHeader, NavRail, and WorkspaceStatusBar completely", () => {
    const html = renderToStaticMarkup(
      <LayoutEngineProvider>
        <AppShell
          activeModuleId="billing-workspace"
          activeModuleTitle="Billing Workspace"
          onSelectModule={vi.fn()}
          onNavigateHome={vi.fn()}
          zeroChromeFocus={true}
        >
          <div data-testid="focus-billing-child">Standalone Focus Billing</div>
        </AppShell>
      </LayoutEngineProvider>
    );

    expect(html).toContain('data-testid="appshell-zero-chrome-focus"');
    expect(html).toContain("Standalone Focus Billing");
    expect(html).not.toContain('data-testid="mock-global-header"');
    expect(html).not.toContain('data-testid="mock-nav-rail"');
    expect(html).not.toContain('data-testid="mock-status-bar"');
  });

  it("6. BillingProfileConfigModal exposes Billing Window Launch Mode selector defaulting to STANDALONE_POPUP", () => {
    const html = renderToStaticMarkup(
      <BillingProfileConfigModal
        isOpen={true}
        onClose={vi.fn()}
        activeProfile="B2C_ONLY"
        effectiveConfig={{ billing_window_mode: "STANDALONE_POPUP" }}
        customOverrides={{}}
        history={[]}
        canManage={true}
        onConfigSaved={vi.fn()}
      />
    );

    expect(html).toContain('id="config-billing-window-mode-select"');
    expect(html).toContain('id="config-user-window-override-select"');
    expect(html).toContain("STANDALONE_POPUP");
    expect(html).toContain("FOCUS_IN_TAB");
  });
});
