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

  // Marked it.fails as Session 1 expected failure: toggling zeroChromeFocus switches AppShell's
  // early-return tree (src/components/shell/AppShell.tsx:225-242 vs 244-358), unmounting children
  // and dropping scan-input focus to document.body. Remove `.fails` in Session 3 once single-tree renders.
  it.fails("preserves child mount identity and scan-input focus when toggling zeroChromeFocus", () => {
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

    // Toggling zeroChromeFocus switches AppShell from line 244 tree to line 225 early-return tree.
    renderShell(true);

    // Expected invariant after Session 3 single-tree fix (currently FAILS in v7.2.0):
    // AppShell remounts children (mountCount=2, unmountCount=1) and drops scan focus to document.body.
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
  });
});
