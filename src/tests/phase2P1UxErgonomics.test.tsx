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
import { getNextMatrixFocusTarget } from "../components/purchase/PoSizewiseTab";
import { VendorMasterWs } from "../components/vendor/VendorMasterWs";
import fs from "node:fs";
import path from "node:path";

describe("Phase 2 P1 UI Ergonomics & Accessibility Suite", () => {
  it("1. navigates sizewise PO matrix horizontally and vertically like a spreadsheet", () => {
    const sizes = ["36", "37", "38", "39"];

    // ArrowRight & Enter advance horizontally across size Qty cells
    expect(
      getNextMatrixFocusTarget({
        key: "ArrowRight",
        rowIdx: 0,
        sizeIdx: 1,
        sizes,
        rowCount: 2,
        fieldType: "qty",
      })
    ).toBe("sw-qty-0-38");

    expect(
      getNextMatrixFocusTarget({
        key: "Enter",
        rowIdx: 0,
        sizeIdx: 3,
        sizes,
        rowCount: 2,
        fieldType: "qty",
      })
    ).toBe("sw-rate-0-36");

    // ArrowDown jumps from Qty -> Cost in same size, then Cost -> next row Qty
    expect(
      getNextMatrixFocusTarget({
        key: "ArrowDown",
        rowIdx: 0,
        sizeIdx: 2,
        sizes,
        rowCount: 2,
        fieldType: "qty",
      })
    ).toBe("sw-rate-0-38");

    expect(
      getNextMatrixFocusTarget({
        key: "ArrowDown",
        rowIdx: 0,
        sizeIdx: 2,
        sizes,
        rowCount: 2,
        fieldType: "rate",
      })
    ).toBe("sw-qty-1-38");

    // ArrowUp reverses cleanly back to previous row's Cost cell
    expect(
      getNextMatrixFocusTarget({
        key: "ArrowUp",
        rowIdx: 1,
        sizeIdx: 2,
        sizes,
        rowCount: 2,
        fieldType: "qty",
      })
    ).toBe("sw-rate-0-38");
  });

  it("2. makes custom-scrollbar visible by default instead of hiding overflow cues", () => {
    const css = fs.readFileSync(path.resolve("src/smriti_scroll.css"), "utf8");
    const customSection = css.slice(css.indexOf(".custom-scrollbar"));
    expect(customSection).toContain("scrollbar-width: thin;");
    expect(customSection).toContain("color-mix(in srgb, var(--c-theme-primary) 26%, transparent)");
  });

  it("3. renders VendorMasterWs with responsive layout and accessible sidebar landmark", () => {
    const html = renderToStaticMarkup(<VendorMasterWs />);
    expect(html).toContain('aria-label="Vendor directory"');
    expect(html).toContain('aria-label="Search vendor directory"');
    expect(html).toContain("flex-col md:flex-row");
  });
});
