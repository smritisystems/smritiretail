// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.35
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import fs from "node:fs";
import path from "node:path";

import { ConfirmDialog } from "../components/ui/index.ts";
import { DataAccessView } from "../components/security/DataAccessView.tsx";
import { CertGenModal } from "../components/training/CertGenModal.tsx";
import { FieldExplorerTab } from "../components/FieldExplorerTab.tsx";

function walkComponentFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkComponentFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe("Phase 6 — Remaining HREP Native Dialog Sweep Regression Guard", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("1. enforces ZERO native confirm/alert/prompt calls across all src/components/**/*.ts(x)", () => {
    const rootDir = path.resolve("src/components");
    const files = walkComponentFiles(rootDir);
    expect(files.length).toBeGreaterThan(100);

    const violations: string[] = [];
    const nativeDialogPattern = /(?<![.\w])(?:window\.)?(?:confirm|alert|prompt)\s*\(/g;

    for (const file of files) {
      const raw = fs.readFileSync(file, "utf8");
      const stripped = raw
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|\s)\/\/.*$/gm, "$1");
      const matches = stripped.match(nativeDialogPattern);
      if (matches && matches.length > 0) {
        violations.push(`${path.relative(process.cwd(), file)}: ${matches.join(", ")}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("2. DataAccessView uses non-blocking ConfirmDialog instead of window.confirm", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockImplementation(() => true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<DataAccessView />);
      });

      const resetBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Reset to Default")
      );
      expect(resetBtn).toBeDefined();

      await act(async () => {
        resetBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      expect(confirmSpy).not.toHaveBeenCalled();
      const dialog = container.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain("Reset Data Access Rules");

      const confirmResetBtn = Array.from(dialog!.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Reset Rules")
      );
      expect(confirmResetBtn).toBeDefined();

      await act(async () => {
        confirmResetBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      expect(container.textContent).toContain("Rules reset to default values.");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("3. CertGenModal and FieldExplorerTab show inline status banners instead of window.alert", async () => {
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <>
            <CertGenModal
              isOpen={true}
              onClose={() => {}}
              sessionId="SES-TEST-01"
              traineeName="Asha"
            />
            <FieldExplorerTab fields={[]} />
          </>
        );
      });

      const printCertBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Print Verified PDF")
      );
      const printPrnBtn = Array.from(container.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Dispatch Print Test (.PRN)")
      );

      expect(printCertBtn).toBeDefined();
      expect(printPrnBtn).toBeDefined();

      await act(async () => {
        printCertBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        printPrnBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });

      expect(alertSpy).not.toHaveBeenCalled();
      const statuses = Array.from(container.querySelectorAll('[role="status"]')).map(
        (el) => el.textContent || ""
      );
      expect(statuses.some((t) => t.includes("ready for printing."))).toBe(true);
      expect(statuses.some((t) => t.includes("Simulated print payload dispatched"))).toBe(true);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("4. ConfirmDialog renders accessible dialog semantics and triggers onCancel on cancel button", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <ConfirmDialog
            isOpen={true}
            title="Test Confirm Title"
            message="Confirm this action?"
            confirmLabel="Proceed"
            onConfirm={onConfirm}
            onCancel={onCancel}
          />
        );
      });

      const dialog = container.querySelector('[role="dialog"]');
      expect(dialog?.getAttribute("aria-modal")).toBe("true");

      const cancelBtn = Array.from(dialog!.querySelectorAll("button")).find((b) =>
        b.textContent?.includes("Cancel")
      );
      await act(async () => {
        cancelBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onConfirm).not.toHaveBeenCalled();
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
