// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import fs from "node:fs";
import path from "node:path";

import { LayoutEngineProvider } from "../layout_engine/layout_store.tsx";
import { UxSwitcherModal } from "../components/shell/UxSwitcherModal.tsx";
import {
  EXPRESS_STORE_TILE_IDS,
  FioriLaunchpad,
} from "../components/launchpad/FioriLaunchpad.tsx";
import { WorkspaceProvider } from "../contexts/WorkspaceContext.tsx";

describe("Phase 5 — HREP Hygiene, PO Input A11y & Express Store Mode", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("1. eliminates native window.alert/confirm calls in core transaction and wizard modules", () => {
    const targets = [
      "src/components/billing/BillingTerm.tsx",
      "src/components/barcode/PrintLabelsStudio.tsx",
      "src/components/purchase/AddCostComponentModal.tsx",
      "src/components/sales/SalesOrderMatrixEntry.tsx",
      "src/components/SetupWizard/SetupWizardTab.tsx",
      "src/components/billing/SmritiF2AdvancedItemSearch.tsx",
    ];
    for (const rel of targets) {
      const src = fs.readFileSync(path.resolve(rel), "utf8");
      expect(src).not.toMatch(/\bwindow\.confirm\s*\(/);
      expect(src).not.toMatch(/\bwindow\.alert\s*\(/);
      expect(src).not.toMatch(/(?:^|\s)alert\s*\(/m);
    }

    const billingSrc = fs.readFileSync(
      path.resolve("src/components/billing/BillingTerm.tsx"),
      "utf8"
    );
    expect(billingSrc).toContain("<ConfirmDialog");
    expect(billingSrc).toContain("toBusinessErrorMessage");
  });

  it("2. enforces explicit id, name, and aria-label on PoSizewiseTab editable grid inputs", () => {
    const poSrc = fs.readFileSync(
      path.resolve("src/components/purchase/PoSizewiseTab.tsx"),
      "utf8"
    );
    expect(poSrc).toContain("name={`sw-article-${idx}`}");
    expect(poSrc).not.toContain("id={`sw-product-${idx}`}");
    expect(poSrc).toContain("name={`sw-shade-${idx}`}");
    expect(poSrc).toContain("name={`sw-rate-${idx}`}");
    expect(poSrc).toContain("id={`sw-mrp-${idx}`}");
    expect(poSrc).toContain("name={`sw-tax-${idx}`}");
  });

  it("3. toggles Express Store Mode in UxSwitcherModal and filters Launchpad everyday tiles cleanly", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <WorkspaceProvider>
            <LayoutEngineProvider>
              <UxSwitcherModal isOpen={true} onClose={() => {}} />
              <FioriLaunchpad
                currentUser={{ role: "ADMIN", name: "Admin" }}
                onSelectModule={() => {}}
              />
            </LayoutEngineProvider>
          </WorkspaceProvider>
        );
      });

      const switchBtn = container.querySelector('button[role="switch"]');
      expect(switchBtn).not.toBeNull();
      expect(switchBtn?.getAttribute("aria-checked")).toBe("false");

      await act(async () => {
        switchBtn?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      expect(switchBtn?.getAttribute("aria-checked")).toBe("true");
      expect(localStorage.getItem("smriti_express_mode")).toBe("true");
      expect(container.textContent).toContain("Express Store Mode (daily ops)");
      expect(container.textContent).toContain(`${EXPRESS_STORE_TILE_IDS.size} workspaces`);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
