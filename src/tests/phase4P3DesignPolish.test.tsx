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
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { act } from "react";
import fs from "node:fs";
import path from "node:path";

import {
  TableSkeleton,
  CardGridSkeleton,
  WorkspaceLoadingSkeleton,
} from "../components/ui";
import { TabLoadingFallback } from "../components/shell/TabRenderer";
import { VisualLabelDesigner } from "../components/barcode/VisualLabelDesign";

describe("Phase 4 P3 Design Polish, Skeletons & Label Designer Suite", () => {
  it("1. renders tokenized Skeleton primitives and upgraded TabLoadingFallback", () => {
    const html = renderToStaticMarkup(<TabLoadingFallback />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('aria-label="Loading workspace..."');
    expect(html).toContain("bg-theme-surface-1");
    expect(html).toContain("bg-theme-surface-2");
    expect(html).toContain("animate-pulse");

    const cardsHtml = renderToStaticMarkup(<CardGridSkeleton cards={3} />);
    expect(cardsHtml).toContain('aria-label="Loading cards"');
    const tableHtml = renderToStaticMarkup(<TableSkeleton rows={2} />);
    expect(tableHtml).toContain('aria-busy="true"');
    expect(typeof WorkspaceLoadingSkeleton).toBe("function");
  });

  it("2. defines motion-safe smritiFadeIn keyframe and applies it on TabRenderer panels", () => {
    const css = fs.readFileSync(path.resolve("src/index.css"), "utf8");
    expect(css).toContain("@keyframes smritiFadeIn");

    const tabRendererSrc = fs.readFileSync(
      path.resolve("src/components/shell/TabRenderer.tsx"),
      "utf8"
    );
    expect(tabRendererSrc).toContain("motion-safe:animate-[smritiFadeIn_160ms_ease-out]");
  });

  it("3. repairs VisualLabelDesigner color tokens and adds canvas zoom + mm grid controls", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<VisualLabelDesigner />);
      });
      const html = container.innerHTML;
      expect(html).toContain("bg-theme-primary");
      expect(html).not.toContain("bg-primary-500");
      expect(html).not.toContain("text-primary-500");
      expect(html).toContain("75%");
      expect(html).toContain("100%");
      expect(html).toContain("125%");
      expect(html).toContain("150%");
      expect(html).toContain("mm Grid: ON");

      const gridToggle = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "mm Grid: ON"
      );
      expect(gridToggle).toBeDefined();
      await act(async () => {
        gridToggle?.click();
      });
      expect(container.textContent).toContain("mm Grid: OFF");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("4. lazy-splits secondary PurchaseStudioTab sub-workspaces with Skeleton fallback", () => {
    const purchaseStudioSrc = fs.readFileSync(
      path.resolve("src/components/PurchaseStudioTab.tsx"),
      "utf8"
    );
    expect(purchaseStudioSrc).toContain("WorkspaceLoadingSkeleton");
    expect(purchaseStudioSrc).toContain('import("./purchase/PoGenerateTab.tsx")');
    expect(purchaseStudioSrc).toContain('import("./purchase/POWorkspaceTab.tsx")');
    expect(purchaseStudioSrc).toContain('import("./purchase/PurchaseRequisitionWorkspace.tsx")');
  });
});
