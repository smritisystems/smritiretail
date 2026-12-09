// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.37
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import fs from "node:fs";
import path from "node:path";

import { PoSizewiseSummaryPanels } from "../components/purchase/PoSizewiseSummaryPanels.tsx";
import { PsvCommissionPanel } from "../components/psv/PsvFloorPanels.tsx";

describe("Phase 8 — Shell Token Unification & Monolith Sub-View Extraction", () => {
  it("1. removes legacy hardcoded hex chrome and Material symbol spans from GlobalHeader & NavRail", () => {
    const headerSrc = fs.readFileSync(
      path.resolve("src/components/shell/GlobalHeader.tsx"),
      "utf8"
    );
    expect(headerSrc).not.toContain("material-symbols-outlined");
    expect(headerSrc).not.toMatch(/#(?:24389c|3f51b5|abf4ac|0b1c30|f8f9ff|eff4ff|ba1a1a)\b/i);
    expect(headerSrc).toContain("bg-theme-primary-active");
    expect(headerSrc).toContain("bg-theme-surface-1");

    const navRailSrc = fs.readFileSync(
      path.resolve("src/components/shell/NavRail.tsx"),
      "utf8"
    );
    expect(navRailSrc).not.toMatch(/#(?:24389c|3f51b5|abf4ac|0b1c30|f8f9ff|c5c5d4)\b/i);
    expect(navRailSrc).toContain("bg-theme-surface-2");
    expect(navRailSrc).toContain("bg-theme-primary");
  });

  it("2. extracts PsvFloorPanels and PoSizewiseSummaryPanels cleanly from their monoliths", () => {
    const psvSrc = fs.readFileSync(path.resolve("src/components/PsvTab.tsx"), "utf8");
    const poSrc = fs.readFileSync(
      path.resolve("src/components/purchase/PoSizewiseTab.tsx"),
      "utf8"
    );

    expect(psvSrc).toContain('from "./psv/PsvFloorPanels.tsx"');
    expect(psvSrc).not.toContain("interface PSVCustomerDraftLine");
    expect(poSrc).toContain("<PoSizewiseSummaryPanels");
    expect(poSrc).not.toContain("Size-wise Summary (All Items)");
  });

  it("3. renders PoSizewiseSummaryPanels breakdown and fires assortment ratio callbacks", async () => {
    const onToggle = vi.fn();
    const onRecommend = vi.fn();
    const onAttach = vi.fn();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <PoSizewiseSummaryPanels
            sizes={["6", "7", "8"]}
            perSizeTotals={{ "6": 10, "7": 20, "8": 10 }}
            sizePercents={{ "6": "25%", "7": "50%", "8": "25%" }}
            totalItems={2}
            grandTotalQty={40}
            grossValue={40000}
            totalTax={2000}
            netOrderValue={42000}
            activeLineCount={2}
            showSizeBreakdown={true}
            onToggleSizeBreakdown={onToggle}
            ratioDisplay="1:2:1"
            onApplyBatchRecommendation={onRecommend}
            onOpenAttachmentsInfo={onAttach}
          />
        );
      });

      expect(container.textContent).toContain("Size-wise Summary (All Items)");
      expect(container.textContent).toContain("Live Ratio: 1:2:1");

      const bellBtn = container.querySelector("#sw-footer-ratio-bell-btn");
      expect(bellBtn).not.toBeNull();
      await act(async () => {
        bellBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(onRecommend).toHaveBeenCalledWith("bell");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("4. renders PsvCommissionPanel cleanly when no assigned party is active", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <PsvCommissionPanel
            partyId={null}
            currentUser={{ id: "u-1", role: "ADMIN", name: "Admin" }}
          />
        );
      });

      expect(container.textContent).toContain("My Commission & Payout Till Today");
      expect(container.textContent).toContain("No assigned store is linked to this account.");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
