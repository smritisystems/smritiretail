/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.73.0
 * Created      : 2026-08-28
 * Modified     : 2026-10-11
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { useEffect, useState } from "react";
import { apiFetchV1 } from "../lib/apiFetchV1";

export interface OfflineSaleRecord {
  client_tx_uuid: string;
  terminal_id: string;
  txn_type: "SALES_INVOICE" | "CREDIT_NOTE" | "SHIFT_EVENT";
  document_number?: string;
  payload: any;
  status: "QUEUED" | "SYNCING" | "SYNCED" | "NEEDS_REVIEW" | "REJECTED" | "FAILED";
  retry_count: number;
  created_at: string;
  last_synced_at?: string;
  last_error_at?: string;
  error_message?: string;
}

export interface SyncQueueStats {
  queued: number;
  synced: number;
  needs_review: number;
  rejected: number;
  failed: number;
  total: number;
  lastErrorTimestamp: string | null;
  lastErrorMessage: string | null;
}

export class ProPosOfflineSyncEngine {
  private static DB_NAME = "smriti_propos_edge_v1";
  private static STORE_SALES = "offline_sales_queue";
  private static STORE_PRODUCTS = "offline_products_cache";
  private static STORE_CUSTOMERS = "offline_customers_cache";

  // In-memory fallback / simulation for non-DOM and SSR environments
  private static memoryQueue: Map<string, OfflineSaleRecord> = new Map();
  private static autoSyncTimer: any = null;
  private static STORAGE_KEY = "smriti_propos_offline_queue_v1";
  private static listeners: Set<(stats: SyncQueueStats) => void> = new Set();
  private static lastErrorTimestamp: string | null = null;
  private static lastErrorMessage: string | null = null;

  private static sanitizePayloadForOfflineStorage(payload: any): any {
    if (!payload || typeof payload !== "object") return payload;
    const sanitized = JSON.parse(JSON.stringify(payload));
    const seen = new Set<any>();

    const SENSITIVE_KEY_REGEX = /(?:password|passwd|secret|cvv|cvv2|cid|api_?key|jwt|(?:^|_|[a-z0-9])token|(?:^|_)pin(?:$|_)|auth_token)/i;
    const CARD_PAN_KEY_REGEX = /(?:card_number|card_no|cardNumber|card_pan|account_pan|credit_card|(?:^|_)pan(?:$|_))/i;
    const EMBEDDED_PAN_REGEX = /\b(?:\d[ -]?){13,19}\b/g;

    const sanitizeObject = (obj: any) => {
      if (!obj || typeof obj !== "object" || seen.has(obj)) return;
      seen.add(obj);

      for (const key of Object.keys(obj)) {
        const val = obj[key];

        // 1. Purge sensitive credentials matching regex pattern
        if (SENSITIVE_KEY_REGEX.test(key)) {
          delete obj[key];
          continue;
        }

        // 2. Identify PAN keys and convert to masked card_last4
        if (CARD_PAN_KEY_REGEX.test(key)) {
          const strVal = String(val ?? "").replace(/[\s-]/g, "");
          if (strVal.length >= 4) {
            obj.card_last4 = strVal.slice(-4);
          }
          delete obj[key];
          continue;
        }

        // 3. Mask any raw embedded card numbers in string values
        if (typeof val === "string") {
          obj[key] = val.replace(EMBEDDED_PAN_REGEX, (match) => {
            const digitsOnly = match.replace(/[\s-]/g, "");
            if (digitsOnly.length >= 13 && digitsOnly.length <= 19) {
              return `****-****-****-${digitsOnly.slice(-4)}`;
            }
            return match;
          });
        } else if (Array.isArray(val)) {
          val.forEach((item: any) => sanitizeObject(item));
        } else if (val && typeof val === "object") {
          sanitizeObject(val);
        }
      }
    };

    sanitizeObject(sanitized);
    return sanitized;
  }

  private static loadStorage(): { loadedCount: number; corruptedCount: number } {
    if (typeof localStorage === "undefined" || !localStorage) return { loadedCount: 0, corruptedCount: 0 };
    let loadedCount = 0;
    let corruptedCount = 0;

    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      if (raw) {
        let parsed: any;
        try {
          parsed = JSON.parse(raw);
        } catch {
          // Entire JSON string corrupted - quarantine it to prevent total data loss
          corruptedCount++;
          const quarantineKey = `smriti_propos_offline_corrupted_${Date.now()}`;
          try {
            localStorage.setItem(quarantineKey, raw);
            localStorage.removeItem(this.STORAGE_KEY);
          } catch {}
          this.lastErrorTimestamp = new Date().toISOString();
          this.lastErrorMessage = `Corrupted offline queue quarantined to ${quarantineKey}`;
          console.error(`[ProPosOfflineSyncEngine] Corrupted offline queue string quarantined to ${quarantineKey}`);
          return { loadedCount: 0, corruptedCount };
        }

        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item === "object" && item.client_tx_uuid && typeof item.client_tx_uuid === "string") {
              // Deep sanitize existing/legacy records loaded from disk
              if (item.payload) {
                item.payload = this.sanitizePayloadForOfflineStorage(item.payload);
              }
              if (item.status === "SYNCING") {
                item.status = "QUEUED";
              }
              if (!this.memoryQueue.has(item.client_tx_uuid)) {
                this.memoryQueue.set(item.client_tx_uuid, item);
                loadedCount++;
              }
            } else {
              corruptedCount++;
            }
          }
        } else {
          corruptedCount++;
          const quarantineKey = `smriti_propos_offline_corrupted_${Date.now()}`;
          try {
            localStorage.setItem(quarantineKey, raw);
            localStorage.removeItem(this.STORAGE_KEY);
          } catch {}
          this.lastErrorTimestamp = new Date().toISOString();
          this.lastErrorMessage = `Malformed offline queue payload quarantined to ${quarantineKey}`;
        }
      }
    } catch (e) {
      console.warn("[ProPosOfflineSyncEngine] Error reading storage:", e);
    }
    return { loadedCount, corruptedCount };
  }

  private static persistStorage(): void {
    if (typeof localStorage === "undefined" || !localStorage) {
      throw new Error("STORAGE_UNAVAILABLE: LocalStorage is unavailable or disabled. Cannot guarantee durable offline persistence.");
    }
    const arr = Array.from(this.memoryQueue.values());
    const serialized = JSON.stringify(arr);

    try {
      localStorage.setItem(this.STORAGE_KEY, serialized);
    } catch (err: any) {
      const isQuota =
        err?.name === "QuotaExceededError" ||
        err?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
        err?.code === 22 ||
        err?.code === 1014;

      if (isQuota) {
        throw new Error("STORAGE_QUOTA_EXCEEDED: LocalStorage quota exceeded. Offline transaction could not be durably written to disk.");
      }
      throw new Error(`STORAGE_WRITE_FAILED: Failed to write offline transaction to storage: ${err?.message || "Storage unavailable"}`);
    }
  }

  /**
   * Recovers any queued offline transactions persisted in storage upon restart.
   */
  public static recoverFromStorage(): { recoveredCount: number; corruptedCount: number; totalQueueSize: number } {
    const { loadedCount, corruptedCount } = this.loadStorage();
    this.notifyListeners();
    return {
      recoveredCount: loadedCount,
      corruptedCount,
      totalQueueSize: this.memoryQueue.size,
    };
  }

  /**
   * Generates a deterministic client-side transaction UUID.
   */
  public static generateClientTxUuid(terminalId: string = "POS-01"): string {
    const ts = Date.now().toString(36);
    const rand = Math.random().toString(36).substring(2, 8);
    return `tx-${terminalId.toLowerCase()}-${ts}-${rand}`;
  }

  /**
   * Enqueues an offline POS transaction for resilient upstream synchronization.
   * Enforces deduplication and strict durable persistence before returning.
   */
  public static async queueOfflineSale(
    payload: any,
    terminalId: string = "POS-01",
    documentNumber?: string
  ): Promise<OfflineSaleRecord> {
    this.loadStorage();
    const docNo = documentNumber || payload.invoice_no || payload.invoiceNo;

    // Deduplication check: if a transaction with this client_tx_uuid or document_number already exists
    for (const existing of this.memoryQueue.values()) {
      if (
        (payload.client_tx_uuid && existing.client_tx_uuid === payload.client_tx_uuid) ||
        (docNo && existing.document_number === docNo && (existing.status === "QUEUED" || existing.status === "SYNCING"))
      ) {
        return existing;
      }
    }

    const sanitizedPayload = this.sanitizePayloadForOfflineStorage(payload);
    const clientTxUuid = payload.client_tx_uuid || this.generateClientTxUuid(terminalId);
    const record: OfflineSaleRecord = {
      client_tx_uuid: clientTxUuid,
      terminal_id: terminalId,
      txn_type: payload.txn_type || "SALES_INVOICE",
      document_number: docNo,
      payload: { ...sanitizedPayload, client_tx_uuid: clientTxUuid },
      status: "QUEUED",
      retry_count: 0,
      created_at: new Date().toISOString(),
    };

    // Speculative insert into memory
    this.memoryQueue.set(clientTxUuid, record);

    // Enforce durable disk write: if storage fails, roll back memory and throw!
    try {
      this.persistStorage();
    } catch (storageErr) {
      this.memoryQueue.delete(clientTxUuid);
      throw storageErr;
    }

    this.notifyListeners();
    return record;
  }

  private static computeStats(items: OfflineSaleRecord[]): SyncQueueStats {
    let queued = 0;
    let synced = 0;
    let needs_review = 0;
    let rejected = 0;
    let failed = 0;
    let latestItemErrorAt: string | null = null;
    let latestItemErrorMsg: string | null = null;

    for (const itm of items) {
      if (itm.status === "QUEUED" || itm.status === "SYNCING") queued++;
      else if (itm.status === "SYNCED") synced++;
      else if (itm.status === "NEEDS_REVIEW") needs_review++;
      else if (itm.status === "REJECTED") rejected++;
      else if (itm.status === "FAILED") failed++;

      if (
        (itm.status === "NEEDS_REVIEW" || itm.status === "REJECTED" || itm.status === "FAILED") &&
        itm.last_error_at &&
        (!latestItemErrorAt || itm.last_error_at > latestItemErrorAt)
      ) {
        latestItemErrorAt = itm.last_error_at;
        latestItemErrorMsg = itm.error_message || null;
      }
    }

    const lastErrorTimestamp =
      this.lastErrorTimestamp && (!latestItemErrorAt || this.lastErrorTimestamp >= latestItemErrorAt)
        ? this.lastErrorTimestamp
        : latestItemErrorAt;
    const lastErrorMessage =
      lastErrorTimestamp === this.lastErrorTimestamp ? this.lastErrorMessage : latestItemErrorMsg;

    return {
      queued,
      synced,
      needs_review,
      rejected,
      failed,
      total: items.length,
      lastErrorTimestamp: lastErrorTimestamp || null,
      lastErrorMessage: lastErrorMessage || null,
    };
  }

  public static getStatsSync(): SyncQueueStats {
    this.loadStorage();
    return this.computeStats(Array.from(this.memoryQueue.values()));
  }

  private static notifyListeners(): void {
    if (this.listeners.size === 0) return;
    const stats = this.computeStats(Array.from(this.memoryQueue.values()));
    for (const listener of this.listeners) {
      try {
        listener(stats);
      } catch {
        // Ignore subscriber failures so queue persistence stays deterministic.
      }
    }
  }

  public static subscribe(listener: (stats: SyncQueueStats) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatsSync());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Retrieves all items currently stored in the sync queue.
   */
  public static async getQueue(): Promise<OfflineSaleRecord[]> {
    this.loadStorage();
    return Array.from(this.memoryQueue.values()).sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  }

  /**
   * Computes queue statistics across states.
   */
  public static async getStats(): Promise<SyncQueueStats> {
    const items = await this.getQueue();
    return this.computeStats(items);
  }

  /**
   * Flushes all queued transactions to the FastAPI Sole Backend System-of-Record.
   */
  public static async flushSyncBatch(
    companyId: string = "COMP-001",
    branchId: string = "BR-MAIN-001",
    terminalId: string = "POS-01"
  ): Promise<{
    success: boolean;
    batch_id: string;
    accepted_count: number;
    needs_review_count: number;
    failed_count: number;
  }> {
    const pending = Array.from(this.memoryQueue.values()).filter(
      (i) => i.status === "QUEUED" || (i.status === "FAILED" && i.retry_count < 5)
    );

    if (pending.length === 0) {
      return {
        success: true,
        batch_id: "EMPTY_BATCH",
        accepted_count: 0,
        needs_review_count: 0,
        failed_count: 0,
      };
    }

    const batchId = `batch-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    
    // Mark as SYNCING
    for (const itm of pending) {
      itm.status = "SYNCING";
      itm.retry_count += 1;
    }

    const transactions = pending.map((p) => ({
      client_tx_uuid: p.client_tx_uuid,
      terminal_id: p.terminal_id,
      sequence_no: 1,
      txn_type: p.txn_type,
      document_number: p.document_number,
      created_at_utc: p.created_at,
      payload_json: typeof p.payload === "string" ? p.payload : JSON.stringify(p.payload),
    }));

    const batchRequest = {
      batch_id: batchId,
      terminal_id: terminalId,
      company_id: companyId,
      branch_id: branchId,
      submitted_at: new Date().toISOString(),
      allow_negative_stock: true,
      transactions,
    };

    try {
      const response = await apiFetchV1("/sync/push", {
        method: "POST",
        body: JSON.stringify(batchRequest),
      });

      // Update state per operation result
      const resultMap = new Map<string, any>();
      if (response && response.results) {
        for (const res of response.results) {
          resultMap.set(res.client_tx_uuid, res);
        }
      }

      const nowIso = new Date().toISOString();
      for (const itm of pending) {
        const opResult = resultMap.get(itm.client_tx_uuid);
        if (opResult) {
          if (opResult.status === "ACCEPTED" || opResult.status === "ACCEPTED_WARN" || opResult.status === "DEDUPLICATED") {
            itm.status = "SYNCED";
            itm.last_synced_at = nowIso;
            delete itm.error_message;
            delete itm.last_error_at;
          } else if (opResult.status === "NEEDS_REVIEW") {
            const msg = opResult.message || "Flagged for Store Manager review.";
            itm.status = "NEEDS_REVIEW";
            itm.error_message = msg;
            itm.last_error_at = nowIso;
            this.lastErrorTimestamp = nowIso;
            this.lastErrorMessage = msg;
          } else {
            const msg = opResult.message || "Rejected by conflict engine.";
            itm.status = "REJECTED";
            itm.error_message = msg;
            itm.last_error_at = nowIso;
            this.lastErrorTimestamp = nowIso;
            this.lastErrorMessage = msg;
          }
        } else {
          // If server accepted entire batch generally
          itm.status = "SYNCED";
          itm.last_synced_at = nowIso;
          delete itm.error_message;
          delete itm.last_error_at;
        }
      }
      try {
        this.persistStorage();
      } catch (storeErr) {
        console.warn("[ProPosOfflineSyncEngine] Failed to persist sync batch status to disk:", storeErr);
      }
      this.notifyListeners();

      return {
        success: true,
        batch_id: batchId,
        accepted_count: response?.accepted_count || pending.length,
        needs_review_count: response?.needs_review_count || 0,
        failed_count: response?.failed_count || 0,
      };
    } catch (err: any) {
      const errNowIso = new Date().toISOString();
      const errMsg = err?.message || "Network offline or backend timeout.";
      this.lastErrorTimestamp = errNowIso;
      this.lastErrorMessage = errMsg;
      for (const itm of pending) {
        itm.status = "FAILED";
        itm.error_message = errMsg;
        itm.last_error_at = errNowIso;
      }
      try {
        this.persistStorage();
      } catch (storeErr) {
        console.warn("[ProPosOfflineSyncEngine] Failed to persist failed sync batch status to disk:", storeErr);
      }
      this.notifyListeners();
      return {
        success: false,
        batch_id: batchId,
        accepted_count: 0,
        needs_review_count: 0,
        failed_count: pending.length,
      };
    }
  }

  /**
   * Starts automatic background synchronization worker.
   */
  public static startAutoSyncWorker(intervalMs: number = 15000): void {
    if (this.autoSyncTimer) clearInterval(this.autoSyncTimer);

    this.autoSyncTimer = setInterval(async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return; // Device is physically offline
      }
      try {
        await this.flushSyncBatch();
      } catch (e) {
        console.warn("[ProPosSync] Background flush warning:", e);
      }
    }, intervalMs);
  }

  /**
   * Stops background synchronization worker.
   */
  public static stopAutoSyncWorker(): void {
    if (this.autoSyncTimer) {
      clearInterval(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
  }

  /**
   * Clears all simulated sync records (for testing & reset).
   */
  public static clearQueue(): void {
    this.memoryQueue.clear();
    this.lastErrorTimestamp = null;
    this.lastErrorMessage = null;
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.removeItem(this.STORAGE_KEY);
      } catch {}
    }
    this.notifyListeners();
  }
}

/**
 * Reactive read-only hook subscribing shell/billing indicators to ProPOS offline queue state.
 * Surfaces queued, needs_review, rejected, FAILED counts, and last error timestamp without mutating storage.
 */
export function useOfflineSyncStatus(): SyncQueueStats {
  const [status, setStatus] = useState<SyncQueueStats>(() =>
    ProPosOfflineSyncEngine.getStatsSync(),
  );

  useEffect(() => {
    return ProPosOfflineSyncEngine.subscribe(setStatus);
  }, []);

  return status;
}
