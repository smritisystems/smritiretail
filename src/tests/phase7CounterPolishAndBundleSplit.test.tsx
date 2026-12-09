// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.36
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import fs from "node:fs";
import path from "node:path";

import { DrillDownProvider } from "../components/drilldown/drilldown_store.tsx";
import { LayoutEngineProvider } from "../layout_engine/layout_store.tsx";
import { WorkspaceProvider } from "../contexts/WorkspaceContext.tsx";
import { ShortcutProvider } from "../contexts/ShortcutContext.tsx";
import { ShortcutPalette } from "../components/ShortcutPalette.tsx";
import { FioriLaunchpad } from "../components/launchpad/FioriLaunchpad.tsx";
import { ScrollableGridShell } from "../components/ui/index.ts";

describe("Phase 7 — Shortcut Discovery, Express Hotkeys, Scroll Cues & Chunk Splitting", () => {
  beforeEach(() => {
    localStorage.clear();
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
  });

  it("1. toggles ShortcutPalette on bare '?' outside form inputs while ignoring inputs/selects", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <DrillDownProvider>
            <LayoutEngineProvider>
              <WorkspaceProvider>
                <ShortcutProvider>
                  <input data-testid="free-text" />
                  <ShortcutPalette />
                </ShortcutProvider>
              </WorkspaceProvider>
            </LayoutEngineProvider>
          </DrillDownProvider>
        );
      });

      const input = container.querySelector('input[data-testid="free-text"]') as HTMLInputElement;
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }));
      });
      expect(container.textContent).not.toContain("Open Command Palette / Help");

      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }));
      });
      expect(container.textContent).toContain("Open Command Palette / Help");
      expect(container.textContent).toContain("Alt+Space or ?");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("2. renders Express Counter Hotkeys strip in Express Store Mode and opens ShortcutPalette from All Shortcuts", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <DrillDownProvider>
            <LayoutEngineProvider>
              <WorkspaceProvider>
                <ShortcutProvider>
                  <FioriLaunchpad
                    currentUser={{ role: "ADMIN", name: "Counter Lead" }}
                    onSelectModule={() => {}}
                  />
                  <ShortcutPalette />
                </ShortcutProvider>
              </WorkspaceProvider>
            </LayoutEngineProvider>
          </DrillDownProvider>
        );
      });

      const toggleBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Switch to Express Mode")
      );
      expect(toggleBtn).toBeDefined();
      await act(async () => {
        toggleBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      const region = container.querySelector('[role="region"][aria-label="Express store keyboard shortcuts"]');
      expect(region).not.toBeNull();
      expect(region?.textContent).toContain("Express Counter Hotkeys");
      expect(region?.textContent).toContain("F2");
      expect(region?.textContent).toContain("F8");

      const allShortcutsBtn = Array.from(region!.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("All Shortcuts")
      );
      expect(allShortcutsBtn).toBeDefined();

      await act(async () => {
        allShortcutsBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(container.textContent).toContain("Open Command Palette / Help");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("3. ScrollableGridShell reveals horizontal scroll cue on overflowing tables and scrolls on click", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <ScrollableGridShell scrollClassName="overflow-x-auto">
            <table>
              <tbody>
                <tr>
                  <td>Wide Content</td>
                </tr>
              </tbody>
            </table>
          </ScrollableGridShell>
        );
      });

      const scroller = container.querySelector(".custom-scrollbar") as HTMLDivElement;
      expect(scroller).not.toBeNull();

      Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 400 });
      Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 1100 });
      Object.defineProperty(scroller, "scrollLeft", { configurable: true, writable: true, value: 0 });
      scroller.scrollBy = vi.fn(({ left }: ScrollToOptions = {}) => {
        scroller.scrollLeft += Number(left || 0);
      }) as typeof scroller.scrollBy;

      await act(async () => {
        window.dispatchEvent(new Event("resize"));
      });

      const cueBtn = container.querySelector('button[aria-label="Scroll columns right"]');
      expect(cueBtn).not.toBeNull();

      await act(async () => {
        cueBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(scroller.scrollBy).toHaveBeenCalledWith({ left: 260, behavior: "smooth" });
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("4. splits secondary Billing & GRN modals into on-demand React.lazy chunks", () => {
    const viteSrc = fs.readFileSync(path.resolve("vite.config.ts"), "utf8");
    expect(viteSrc).toContain('normalizedId.endsWith("/billing/BillingWorkspace.tsx")');
    expect(viteSrc).toContain('normalizedId.endsWith("/billing/BillingTerm.tsx")');
    expect(viteSrc).not.toContain('id.includes("/billing/")');

    const billingWsSrc = fs.readFileSync(path.resolve("src/components/billing/BillingWorkspace.tsx"), "utf8");
    const billingTermSrc = fs.readFileSync(path.resolve("src/components/billing/BillingTerm.tsx"), "utf8");
    const grnSrc = fs.readFileSync(path.resolve("src/components/purchase/GrnReceiptTab.tsx"), "utf8");

    expect(billingWsSrc).toContain("React.lazy");
    expect(billingTermSrc).toContain("React.lazy");
    expect(grnSrc).toContain("React.lazy");
    expect(grnSrc).toContain("<ScrollableGridShell");
  });
});
