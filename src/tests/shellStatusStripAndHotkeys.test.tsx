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
 * Classification: Phase 1 Session 3c — SharedStatusStrip Telemetry, Force-Expand, Live Shift/Register & Hotkey Allowlist Tests
 */

import React, { useEffect } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "../components/shell/AppShell.tsx";
import { SharedStatusStrip } from "../components/shell/SharedStatusStrip.tsx";
import { StandaloneWindowView } from "../components/standalone/StandaloneWindowView.tsx";
import { ThemeProvider } from "../contexts/ThemeContext.tsx";
import { NotificationProvider } from "../notifications/notification_store.tsx";
import { DrillDownProvider } from "../components/drilldown/drilldown_store.tsx";
import { ActiveFieldProvider } from "../context/ActiveFieldContext.tsx";
import { LayoutEngineProvider, useLayoutEngine } from "../layout_engine/layout_store.tsx";
import { WorkspaceProvider, useWorkspace } from "../contexts/WorkspaceContext.tsx";
import {
  CHROME_INPUT_ALLOWLIST,
  isAllowlistedChromeChord,
  ShortcutProvider,
  useShortcuts,
} from "../contexts/ShortcutContext.tsx";
import { ShortcutPalette } from "../components/ShortcutPalette.tsx";
import { ProPosOfflineSyncEngine } from "../sync/ProPosOfflineSyncEngine.ts";
import {
  resetShellTelemetrySnapshot,
  resolveLiveShiftRegisterState,
  setShellTelemetrySnapshot,
} from "../layout_engine/shellTelemetry.ts";
import type { POSProfile, Shift } from "../types.js";

const SAMPLE_PROFILES: Array<POSProfile & { code?: string }> = [
  {
    id: "prof-live-4",
    code: "CNTR-LIVE-04",
    name: "Main Counter 04",
    cashier: "Asha",
    warehouse: "WH-01",
    branch: "BR-01",
    isLocked: false,
    isArchived: false,
  },
];

const SAMPLE_SHIFTS: Array<Shift & { shift_code?: string }> = [
  {
    id: "shift-402",
    shift_code: "SH-402",
    profileId: "prof-live-4",
    openedAt: "2026-12-14T09:00:00Z",
    closedAt: null,
    openingBalance: 1000,
    closingBalance: null,
    salesCount: 4,
    salesValue: 3250,
    status: "Open",
  },
];

describe("Phase 1 Session 3c: SharedStatusStrip, Live Telemetry & Input-Safe Hotkeys", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalLocation = window.location;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    if (typeof globalThis.ResizeObserver === "undefined") {
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    localStorage.clear();
    sessionStorage.clear();
    ProPosOfflineSyncEngine.clearQueue();
    resetShellTelemetrySnapshot();
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      writable: true,
      value: true,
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
    ProPosOfflineSyncEngine.clearQueue();
    resetShellTelemetrySnapshot();
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
    vi.restoreAllMocks();
  });

  it("renders SharedStatusStrip in both AppShell and StandaloneWindowView and never allows hiding", () => {
    setShellTelemetrySnapshot({
      shifts: SAMPLE_SHIFTS,
      profiles: SAMPLE_PROFILES,
      sessionWarningOpen: false,
      sessionExpired: false,
      isAuthenticated: true,
    });

    let layoutEngine!: ReturnType<typeof useLayoutEngine>;
    const Capture: React.FC = () => {
      layoutEngine = useLayoutEngine();
      return <div data-testid="canvas">POS Canvas</div>;
    };

    act(() => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialActiveTab="pos" initialUserId="cashier-9">
                  <AppShell
                    activeModuleId="pos"
                    activeModuleTitle="POS Billing"
                    onSelectModule={vi.fn()}
                    onNavigateHome={vi.fn()}
                  >
                    <Capture />
                  </AppShell>
                </LayoutEngineProvider>
              </ActiveFieldProvider>
            </DrillDownProvider>
          </NotificationProvider>
        </ThemeProvider>,
      );
    });

    const strip = container.querySelector<HTMLElement>('[data-testid="shared-status-strip"]');
    expect(strip).not.toBeNull();
    expect(strip?.getAttribute("data-strip-source")).toBe("shell");
    expect(strip?.getAttribute("data-strip-state")).toBe("collapsed");
    expect(strip?.getAttribute("data-critical-lock")).toBe("false");
    expect(container.querySelector('[data-testid="status-strip-shift-register"]')?.textContent).toContain("CNTR-LIVE-04");
    expect(container.querySelector('[data-testid="status-strip-shift-register"]')?.textContent).toContain("SH-402");
    expect(strip?.textContent).not.toContain("REG-01");

    // Even when Focus Mode hides sidebar/topBar/bottomBar, SharedStatusStrip remains mounted & visible
    act(() => {
      layoutEngine.setFocusMode(true, "pos");
    });
    expect(container.querySelector('[data-testid="shared-status-strip"]')).not.toBeNull();

    // Expand <-> collapse toggle works when healthy
    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-testid="status-strip-toggle"]');
    expect(toggleBtn?.disabled).toBe(false);
    act(() => {
      toggleBtn?.click();
    });
    expect(container.querySelector('[data-testid="shared-status-strip"]')?.getAttribute("data-strip-state")).toBe("expanded");

    // Also mounted in StandaloneWindowView (both chrome=none billing and standard standalone window)
    Object.defineProperty(window, "location", {
      configurable: true,
      writable: true,
      value: new URL("http://localhost:3000/?standalone_tab=billing-workspace&chrome=none"),
    });
    act(() => {
      root.render(
        <StandaloneWindowView
          registeredWorkspaces={[{ id: "billing-workspace", label: "Billing Workspace", icon: "receipt_long" }]}
          renderTabSafe={(id) => <div>Standalone:{id}</div>}
        />,
      );
    });

    const standaloneStrip = container.querySelector<HTMLElement>('[data-testid="shared-status-strip"]');
    expect(standaloneStrip).not.toBeNull();
    expect(standaloneStrip?.getAttribute("data-strip-source")).toBe("standalone");
    expect(standaloneStrip?.textContent).toContain("CNTR-LIVE-04");
  });

  it("displays 'unknown' and force-expands SharedStatusStrip when shift/register data is unavailable, then unlocks on live resolution", () => {
    act(() => {
      root.render(
        <LayoutEngineProvider initialActiveTab="pos">
          <SharedStatusStrip activeModuleId="pos" />
        </LayoutEngineProvider>,
      );
    });

    const strip = container.querySelector<HTMLElement>('[data-testid="shared-status-strip"]');
    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-testid="status-strip-toggle"]');
    const shiftBadge = container.querySelector<HTMLElement>('[data-testid="status-strip-shift-register"]');

    expect(shiftBadge?.textContent).toContain("unknown");
    expect(shiftBadge?.textContent).not.toContain("REG-01");
    expect(strip?.getAttribute("data-critical-lock")).toBe("true");
    expect(strip?.getAttribute("data-strip-state")).toBe("expanded");
    expect(toggleBtn?.disabled).toBe(true);
    expect(toggleBtn?.getAttribute("aria-disabled")).toBe("true");

    // Clicking disabled collapse control leaves it force-expanded
    act(() => {
      toggleBtn?.click();
    });
    expect(strip?.getAttribute("data-strip-state")).toBe("expanded");

    // Populate real shift & register data -> resolves and unlocks collapse
    act(() => {
      setShellTelemetrySnapshot({
        shifts: SAMPLE_SHIFTS,
        profiles: SAMPLE_PROFILES,
        isAuthenticated: true,
      });
    });

    expect(shiftBadge?.textContent).toContain("CNTR-LIVE-04");
    expect(shiftBadge?.textContent).toContain("SH-402");
    expect(strip?.getAttribute("data-critical-lock")).toBe("false");
    expect(strip?.getAttribute("data-strip-state")).toBe("collapsed");
    expect(toggleBtn?.disabled).toBe(false);
  });

  it("force-expands and locks SharedStatusStrip on offline event, session expiry warning, and stalled ProPosOfflineSyncEngine items", async () => {
    setShellTelemetrySnapshot({
      shifts: SAMPLE_SHIFTS,
      profiles: SAMPLE_PROFILES,
      sessionWarningOpen: false,
      sessionExpired: false,
      isAuthenticated: true,
    });

    act(() => {
      root.render(
        <LayoutEngineProvider initialActiveTab="pos">
          <SharedStatusStrip activeModuleId="pos" />
        </LayoutEngineProvider>,
      );
    });

    const strip = container.querySelector<HTMLElement>('[data-testid="shared-status-strip"]');
    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-testid="status-strip-toggle"]');
    expect(strip?.getAttribute("data-strip-state")).toBe("collapsed");
    expect(strip?.getAttribute("data-critical-lock")).toBe("false");

    // 1. Offline event force-expands & disables collapse until online resumes
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(strip?.getAttribute("data-strip-state")).toBe("expanded");
    expect(strip?.getAttribute("data-critical-lock")).toBe("true");
    expect(toggleBtn?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="status-strip-connectivity"]')?.textContent).toContain("OFFLINE");

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(strip?.getAttribute("data-critical-lock")).toBe("false");
    expect(strip?.getAttribute("data-strip-state")).toBe("collapsed");
    expect(toggleBtn?.disabled).toBe(false);

    // 2. Session expiry warning force-expands & disables collapse until cleared
    act(() => {
      setShellTelemetrySnapshot({
        sessionWarningOpen: true,
        sessionRemainingSeconds: 28,
      });
    });
    expect(strip?.getAttribute("data-strip-state")).toBe("expanded");
    expect(strip?.getAttribute("data-critical-lock")).toBe("true");
    expect(toggleBtn?.disabled).toBe(true);
    expect(container.querySelector('[data-testid="status-strip-session"]')?.textContent).toContain("Expiring (28s)");

    act(() => {
      setShellTelemetrySnapshot({
        sessionWarningOpen: false,
        sessionRemainingSeconds: 0,
      });
    });
    expect(strip?.getAttribute("data-critical-lock")).toBe("false");
    expect(toggleBtn?.disabled).toBe(false);

    // 3. Stalled sync queue item (NEEDS_REVIEW / FAILED) force-expands and locks until queue resolves
    await act(async () => {
      await ProPosOfflineSyncEngine.queueOfflineSale(
        { client_tx_uuid: "tx-stalled-1", invoice_no: "INV-OFF-900" },
        "CNTR-LIVE-04",
        "INV-OFF-900",
      );
      await ProPosOfflineSyncEngine.flushSyncBatch();
    });

    expect(strip?.getAttribute("data-strip-state")).toBe("expanded");
    expect(strip?.getAttribute("data-critical-lock")).toBe("true");
    expect(toggleBtn?.disabled).toBe(true);
    const syncQueueBadge = container.querySelector('[data-testid="status-strip-sync-queue"]');
    expect(syncQueueBadge?.textContent).toContain("stalled");
    expect(syncQueueBadge?.getAttribute("data-last-error-at")).toBeTruthy();
    expect(container.querySelector('[data-testid="status-strip-alerts"]')?.textContent).toContain("Last error");
    expect(container.querySelector('[data-testid="status-strip-retry-sync"]')).not.toBeNull();

    // Clearing stalled items unlocks strip again
    act(() => {
      ProPosOfflineSyncEngine.clearQueue();
    });
    expect(strip?.getAttribute("data-critical-lock")).toBe("false");
    expect(toggleBtn?.disabled).toBe(false);
  });

  it("handles allowlisted Ctrl+B, Ctrl+Shift+H, and Alt+Escape with focus inside scan input while ignoring F11, digits, and bare '?'", () => {
    setShellTelemetrySnapshot({
      shifts: SAMPLE_SHIFTS,
      profiles: SAMPLE_PROFILES,
      isAuthenticated: true,
    });

    let layoutEngine!: ReturnType<typeof useLayoutEngine>;
    let workspace!: ReturnType<typeof useWorkspace>;
    let shortcutCtx!: ReturnType<typeof useShortcuts>;
    let mountCount = 0;

    const ScanProbe: React.FC = () => {
      layoutEngine = useLayoutEngine();
      workspace = useWorkspace();
      shortcutCtx = useShortcuts();

      useEffect(() => {
        mountCount += 1;
      }, []);

      return <input id="directStockNo" defaultValue="89012345" />;
    };

    act(() => {
      root.render(
        <ThemeProvider>
          <NotificationProvider>
            <DrillDownProvider>
              <ActiveFieldProvider>
                <LayoutEngineProvider initialActiveTab="dashboard" initialUserId="mgr-1">
                  <WorkspaceProvider>
                    <ShortcutProvider>
                      <AppShell
                        activeModuleId="dashboard"
                        activeModuleTitle="Executive Hub"
                        onSelectModule={vi.fn()}
                        onNavigateHome={vi.fn()}
                      >
                        <ScanProbe />
                      </AppShell>
                      <ShortcutPalette />
                    </ShortcutProvider>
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
    expect(layoutEngine.shellLayout.sidebar).toBe("expanded");
    expect(workspace.focusMode).toBe(false);

    // Ctrl+B inside #directStockNo toggles sidebar while keeping focus & value untouched
    const ctrlB = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true, cancelable: true });
    expect(isAllowlistedChromeChord(ctrlB)).toBe(true);
    act(() => {
      scanInput!.dispatchEvent(ctrlB);
    });
    expect(layoutEngine.shellLayout.sidebar).toBe("collapsed");
    expect(document.activeElement).toBe(scanInput);
    expect(scanInput?.value).toBe("89012345");

    // Ctrl+Shift+H inside #directStockNo toggles Focus Mode ON while keeping scan focus & SharedStatusStrip visible
    const ctrlShiftH = new KeyboardEvent("keydown", {
      key: "H",
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    expect(isAllowlistedChromeChord(ctrlShiftH)).toBe(true);
    act(() => {
      scanInput!.dispatchEvent(ctrlShiftH);
    });
    expect(workspace.focusMode).toBe(true);
    expect(layoutEngine.shellLayout.topBar).toBe("hidden");
    expect(layoutEngine.shellLayout.sidebar).toBe("hidden");
    expect(layoutEngine.shellLayout.bottomBar).toBe("hidden");
    expect(container.querySelector('[data-testid="shared-status-strip"]')).not.toBeNull();
    expect(document.activeElement).toBe(scanInput);

    // Alt+Escape exits Focus Mode cleanly without stealing scan input focus
    act(() => {
      scanInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", altKey: true, bubbles: true, cancelable: true }),
      );
    });
    expect(workspace.focusMode).toBe(false);
    expect(document.activeElement).toBe(scanInput);

    // Non-allowlisted keys inside #directStockNo (F11, bare '?', digits) do NOT trigger shell focus or palette
    const f11 = new KeyboardEvent("keydown", { key: "F11", bubbles: true, cancelable: true });
    const bareQuestion = new KeyboardEvent("keydown", { key: "?", bubbles: true, cancelable: true });
    const scannerDigit = new KeyboardEvent("keydown", { key: "5", bubbles: true, cancelable: true });
    expect(isAllowlistedChromeChord(f11)).toBe(false);
    expect(isAllowlistedChromeChord(bareQuestion)).toBe(false);
    expect(isAllowlistedChromeChord(scannerDigit)).toBe(false);

    act(() => {
      scanInput!.dispatchEvent(f11);
      scanInput!.dispatchEvent(bareQuestion);
      scanInput!.dispatchEvent(scannerDigit);
    });
    expect(workspace.focusMode).toBe(false);
    expect(shortcutCtx.paletteOpen).toBe(false);
    expect(mountCount).toBe(1);

    // Alt+Space inside input opens Command Palette listing Ctrl+B & Ctrl+Shift+H
    act(() => {
      scanInput!.dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", altKey: true, bubbles: true, cancelable: true }),
      );
    });
    expect(shortcutCtx.paletteOpen).toBe(true);
    expect(container.textContent).toContain("Toggle Navigation Sidebar (Ctrl+B)");
    expect(container.textContent).toContain("Toggle Focus Mode (Ctrl+Shift+H)");

    // Allowlist contains the 6 documented chords only
    expect(CHROME_INPUT_ALLOWLIST).toHaveLength(6);
  });

  it("removes hardcoded REG-01 fallback from resolveLiveShiftRegisterState and BillingTerm", () => {
    expect(resolveLiveShiftRegisterState([], [])).toEqual({
      registerLabel: "unknown",
      shiftLabel: "unknown",
      isShiftOpen: false,
      isUnavailable: true,
    });

    expect(resolveLiveShiftRegisterState(SAMPLE_SHIFTS, SAMPLE_PROFILES)).toEqual({
      registerLabel: "CNTR-LIVE-04",
      shiftLabel: "SH-402",
      isShiftOpen: true,
      isUnavailable: false,
    });

    const billingTermSource = readFileSync(
      resolve(process.cwd(), "src/components/billing/BillingTerm.tsx"),
      "utf8",
    );
    expect(billingTermSource).not.toContain("REG-01 · Shift Active");
  });
});
