// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.73.0
 * Created      : 2026-08-28
 * Modified     : 2026-08-28
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { ProPosOfflineSyncEngine, useOfflineSyncStatus, type SyncQueueStats } from "../sync/ProPosOfflineSyncEngine";
import * as apiFetchModule from "../lib/apiFetchV1";

// Lightweight localStorage stub — satisfies ProPosOfflineSyncEngine.persistStorage()
// which guards against `typeof localStorage === "undefined"`.
function makeLocalStorageStub() {
  const store: Record<string, string> = {};
  return {
    getItem:    (k: string) => store[k] ?? null,
    setItem:    (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
    clear:      () => { Object.keys(store).forEach((k) => delete store[k]); },
    get length() { return Object.keys(store).length; },
    key:        (i: number) => Object.keys(store)[i] ?? null,
  };
}

describe("ProPOS Offline-First Sync Engine & Edge Resiliency", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeLocalStorageStub());
    ProPosOfflineSyncEngine.clearQueue();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("STEP 1: should generate deterministic client transaction UUIDs", () => {
    const uuid1 = ProPosOfflineSyncEngine.generateClientTxUuid("POS-01");
    const uuid2 = ProPosOfflineSyncEngine.generateClientTxUuid("POS-02");

    expect(uuid1).toMatch(/^tx-pos-01-[a-z0-9]+-[a-z0-9]+$/);
    expect(uuid2).toMatch(/^tx-pos-02-[a-z0-9]+-[a-z0-9]+$/);
    expect(uuid1).not.toBe(uuid2);
  });

  it("STEP 2: should queue offline sales invoices with pending status", async () => {
    const payload = {
      invoiceNo: "OFF-INV-001",
      customerName: "Walk-in Retail Buyer",
      grandTotal: 3450.0,
      items: [{ itemCode: "SKU-99", qty: 2, rate: 1725.0 }],
    };

    const record = await ProPosOfflineSyncEngine.queueOfflineSale(payload, "POS-01", "OFF-INV-001");
    expect(record.client_tx_uuid).toBeDefined();
    expect(record.status).toBe("QUEUED");
    expect(record.retry_count).toBe(0);
    expect(record.document_number).toBe("OFF-INV-001");

    const queue = await ProPosOfflineSyncEngine.getQueue();
    expect(queue.length).toBe(1);
    expect(queue[0].client_tx_uuid).toBe(record.client_tx_uuid);

    const stats = await ProPosOfflineSyncEngine.getStats();
    expect(stats.queued).toBe(1);
    expect(stats.synced).toBe(0);
    expect(stats.total).toBe(1);
  });

  it("STEP 3: should flush sync batch to FastAPI backend successfully", async () => {
    // Mock apiFetchV1 returning ACCEPTED result
    const spy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      batch_id: "batch-test-1",
      company_id: "COMP-001",
      accepted_count: 2,
      needs_review_count: 0,
      failed_count: 0,
      results: [
        { client_tx_uuid: "tx-1", status: "ACCEPTED" },
        { client_tx_uuid: "tx-2", status: "ACCEPTED_WARN" },
      ],
    });

    await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-1", invoiceNo: "INV-1" });
    await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-2", invoiceNo: "INV-2" });

    const flushResult = await ProPosOfflineSyncEngine.flushSyncBatch("COMP-001", "BR-MAIN-001");
    expect(flushResult.success).toBe(true);
    expect(flushResult.accepted_count).toBe(2);

    const stats = await ProPosOfflineSyncEngine.getStats();
    expect(stats.synced).toBe(2);
    expect(stats.queued).toBe(0);
    expect(stats.total).toBe(2);
  });

  it("STEP 4: should handle conflict resolution classifications (NEEDS_REVIEW)", async () => {
    vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      batch_id: "batch-test-2",
      accepted_count: 1,
      needs_review_count: 1,
      failed_count: 0,
      results: [
        { client_tx_uuid: "tx-ok", status: "ACCEPTED" },
        { client_tx_uuid: "tx-drift", status: "NEEDS_REVIEW", message: "Stock variance detected" },
      ],
    });

    await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-ok", invoiceNo: "INV-OK" });
    await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-drift", invoiceNo: "INV-DRIFT" });

    const flushResult = await ProPosOfflineSyncEngine.flushSyncBatch();
    expect(flushResult.success).toBe(true);

    const stats = await ProPosOfflineSyncEngine.getStats();
    expect(stats.synced).toBe(1);
    expect(stats.needs_review).toBe(1);
    expect(stats.queued).toBe(0);

    const queue = await ProPosOfflineSyncEngine.getQueue();
    const driftItem = queue.find((q) => q.client_tx_uuid === "tx-drift");
    expect(driftItem?.status).toBe("NEEDS_REVIEW");
    expect(driftItem?.error_message).toContain("Stock variance detected");
  });

  it("STEP 5: should handle network failure and preserve queue for retry", async () => {
    vi.spyOn(apiFetchModule, "apiFetchV1").mockRejectedValue(new Error("Offline network failure"));

    await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-net-1", invoiceNo: "INV-NET-1" });

    const flushResult = await ProPosOfflineSyncEngine.flushSyncBatch();
    expect(flushResult.success).toBe(false);

    const queue = await ProPosOfflineSyncEngine.getQueue();
    expect(queue[0].status).toBe("FAILED");
    expect(queue[0].retry_count).toBe(1);
    expect(queue[0].error_message).toContain("Offline network failure");

    const stats = await ProPosOfflineSyncEngine.getStats();
    expect(stats.failed).toBe(1);
    expect(stats.rejected).toBe(0);
    expect(stats.lastErrorTimestamp).toBeTruthy();
    expect(stats.lastErrorMessage).toContain("Offline network failure");
  });

  it("STEP 6: should quarantine corrupted JSON and malformed non-array storage payloads", () => {
    const storageKey = "smriti_propos_offline_queue_v1";
    localStorage.setItem(storageKey, "{corrupted-json");

    const corruptResult = ProPosOfflineSyncEngine.recoverFromStorage();
    expect(corruptResult.recoveredCount).toBe(0);
    expect(corruptResult.corruptedCount).toBe(1);
    expect(localStorage.getItem(storageKey)).toBeNull();
    const quarantinedKeys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(
      (k) => k?.startsWith("smriti_propos_offline_corrupted_"),
    );
    expect(quarantinedKeys.length).toBe(1);

    const statsAfterCorrupt = ProPosOfflineSyncEngine.getStatsSync();
    expect(statsAfterCorrupt.lastErrorTimestamp).toBeTruthy();
    expect(statsAfterCorrupt.lastErrorMessage).toContain("Corrupted offline queue quarantined");

    ProPosOfflineSyncEngine.clearQueue();
    localStorage.setItem(storageKey, JSON.stringify({ unexpected: "object" }));
    const nonArrayResult = ProPosOfflineSyncEngine.recoverFromStorage();
    expect(nonArrayResult.recoveredCount).toBe(0);
    expect(nonArrayResult.corruptedCount).toBe(1);
    expect(ProPosOfflineSyncEngine.getStatsSync().lastErrorMessage).toContain("Malformed offline queue");
  });

  it("STEP 7: should recover stuck SYNCING records to QUEUED, skip corrupt entries, and stop retrying after 5 failures", async () => {
    const storageKey = "smriti_propos_offline_queue_v1";
    const stored = [
      {
        client_tx_uuid: "tx-interrupted",
        terminal_id: "POS-01",
        txn_type: "SALES_INVOICE",
        document_number: "INV-INT-1",
        payload: { invoice_no: "INV-INT-1" },
        status: "SYNCING",
        retry_count: 1,
        created_at: new Date().toISOString(),
      },
      {
        client_tx_uuid: "tx-exhausted",
        terminal_id: "POS-01",
        txn_type: "SALES_INVOICE",
        document_number: "INV-EXH-1",
        payload: { invoice_no: "INV-EXH-1" },
        status: "FAILED",
        retry_count: 5,
        created_at: new Date().toISOString(),
        last_error_at: "2026-12-14T10:00:00.000Z",
        error_message: "Max retries reached",
      },
      { broken: true },
    ];
    localStorage.setItem(storageKey, JSON.stringify(stored));

    const recovery = ProPosOfflineSyncEngine.recoverFromStorage();
    expect(recovery.recoveredCount).toBe(2);
    expect(recovery.corruptedCount).toBe(1);

    const recoveredQueue = await ProPosOfflineSyncEngine.getQueue();
    expect(recoveredQueue.find((r) => r.client_tx_uuid === "tx-interrupted")?.status).toBe("QUEUED");
    expect(recoveredQueue.find((r) => r.client_tx_uuid === "tx-exhausted")?.status).toBe("FAILED");

    const fetchSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      results: [{ client_tx_uuid: "tx-interrupted", status: "ACCEPTED" }],
    });

    await ProPosOfflineSyncEngine.flushSyncBatch();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchSpy.mock.calls[0][1] as any).body);
    expect(body.transactions.map((t: any) => t.client_tx_uuid)).toEqual(["tx-interrupted"]);

    const postStats = ProPosOfflineSyncEngine.getStatsSync();
    expect(postStats.synced).toBe(1);
    expect(postStats.failed).toBe(1);
    expect(postStats.lastErrorTimestamp).toBe("2026-12-14T10:00:00.000Z");
  });

  it("STEP 8: useOfflineSyncStatus hook reactively surfaces queued, needs_review, rejected, failed, and lastErrorTimestamp", async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    let latestStatus!: SyncQueueStats;
    const StatusProbe: React.FC = () => {
      latestStatus = useOfflineSyncStatus();
      return React.createElement(
        "div",
        { "data-testid": "sync-hook-probe" },
        `q=${latestStatus.queued},r=${latestStatus.needs_review},rej=${latestStatus.rejected},f=${latestStatus.failed},err=${latestStatus.lastErrorTimestamp ?? "none"}`,
      );
    };

    try {
      await act(async () => {
        root.render(React.createElement(StatusProbe));
      });
      expect(latestStatus.queued).toBe(0);
      expect(latestStatus.failed).toBe(0);
      expect(latestStatus.lastErrorTimestamp).toBeNull();

      await act(async () => {
        await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-h1" }, "POS-01", "INV-H1");
        await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-h2" }, "POS-01", "INV-H2");
        await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-h3" }, "POS-01", "INV-H3");
      });
      expect(latestStatus.queued).toBe(3);

      vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValueOnce({
        results: [
          { client_tx_uuid: "tx-h1", status: "NEEDS_REVIEW", message: "Stock drift" },
          { client_tx_uuid: "tx-h2", status: "REJECTED", message: "Duplicate bill" },
          { client_tx_uuid: "tx-h3", status: "ACCEPTED" },
        ],
      });
      await act(async () => {
        await ProPosOfflineSyncEngine.flushSyncBatch();
      });

      expect(latestStatus.queued).toBe(0);
      expect(latestStatus.synced).toBe(1);
      expect(latestStatus.needs_review).toBe(1);
      expect(latestStatus.rejected).toBe(1);
      expect(latestStatus.failed).toBe(0);
      expect(latestStatus.lastErrorTimestamp).toBeTruthy();

      // Subsequent network error increments failed count without clobbering existing review/rejected counts
      vi.spyOn(apiFetchModule, "apiFetchV1").mockRejectedValueOnce(new Error("Gateway timeout"));
      await act(async () => {
        await ProPosOfflineSyncEngine.queueOfflineSale({ client_tx_uuid: "tx-h4" }, "POS-01", "INV-H4");
        await ProPosOfflineSyncEngine.flushSyncBatch();
      });
      expect(latestStatus.failed).toBe(1);
      expect(latestStatus.rejected).toBe(1);
      expect(latestStatus.needs_review).toBe(1);
      expect(latestStatus.lastErrorMessage).toContain("Gateway timeout");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});
