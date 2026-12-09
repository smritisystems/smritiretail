// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";

import { DataExchangeTab } from "../components/DataExchangeTab";

const mockApiFetchV1 = vi.hoisted(() => vi.fn());

vi.mock("../lib/apiFetch.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/apiFetch")>();
  return {
    ...actual,
    apiFetchV1: mockApiFetchV1,
  };
});

async function flushMicrotasks() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("DataExchangeTab", () => {
  beforeEach(() => {
    mockApiFetchV1.mockReset();
  });

  it("renders without crashing when /exchange/partners omits apiKey and isActive", async () => {
    mockApiFetchV1.mockImplementation(async (path: string) => {
      if (path === "/exchange/partners") {
        return [
          {
            id: "PRT-01",
            name: "Reliance Retail",
            code: "RELIANCE",
            type: "Mall",
            communication: "CSV",
            schedule: "Daily",
            ipAllowlist: "*",
            allowedBranches: ["MUM"],
            allowedFields: ["sku", "barcode", "quantity", "mrp", "sellingPrice"],
            expiryDate: "2027-12-31",
            lastSync: "2026-07-15T08:00:00Z",
          },
        ];
      }
      if (path === "/exchange/logs") {
        return [
          {
            id: "EXLOG-001",
            partnerId: "PRT-01",
            partnerName: "Reliance Retail",
            timestamp: "2026-07-15T10:30:00Z",
            direction: "Inbound",
            format: "CSV",
            fileName: "Reliance_POS_Daily_Sales.csv",
            rowCount: 4,
            successCount: 3,
            errorCount: 1,
            status: "Pending Approval",
            approvedBy: "-",
          },
        ];
      }
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<DataExchangeTab onNotification={vi.fn()} />);
      });
      await flushMicrotasks();

      expect(container.textContent).toContain("Reliance Retail");
      expect(container.textContent).toContain("Gateway Token (Masked)");
      expect(container.textContent).toContain("Active");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
