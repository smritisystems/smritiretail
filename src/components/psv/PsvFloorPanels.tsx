/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.37
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  PSVParty,
  PSVStockLookupResponse,
  PSVDailySaleResponse,
  PSVDailySaleCloseResponse,
  PSVCommissionSummaryResponse,
  PSVFloorVariant,
  PSVFloorLedgerEvent,
} from "../../types";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { ConfirmDialog } from "../ui";

export interface PSVCustomerDraftLine {
  sku: string;
  barcode?: string | null;
  productName: string;
  color?: string | null;
  size?: string | null;
  mrp: number;
  quantity: number;
  salesAmount: number;
}

export interface PSVCustomerDraft {
  id: string;
  name: string;
  clientIdempotencyKey: string;
  lines: PSVCustomerDraftLine[];
}

export function getLocalPsvDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function createPsvFloorKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `psv-floor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function getPsvDraftStorageKey(companyId: string, partyId: string, saleDate: string): string {
  return `psv_dsr_drafts:${companyId}:${partyId}:${saleDate}`;
}

export const psvMoney = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);

export function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>): void {
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function PsvCommissionPanel({
  partyId,
  currentUser,
}: {
  partyId?: string | null;
  currentUser?: { id?: string; role: string; name: string } | null;
}) {
  const isManager = ["MANAGER", "ADMIN", "SYSADMIN"].includes(
    (currentUser?.role || "").toUpperCase(),
  );
  const [summary, setSummary] = useState<PSVCommissionSummaryResponse | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<"CASH" | "UPI" | "BANK_TRANSFER" | "CHEQUE">("CASH");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (partyId) params.set("party_id", partyId);
      if (!isManager && currentUser?.id) params.set("staff_user_id", currentUser.id);
      const queryString = params.toString();
      const response = await apiFetchV1<PSVCommissionSummaryResponse>(
        `/psv/commissions/summary${queryString ? `?${queryString}` : ""}`,
        { cache: "no-store" },
      );
      if (!Array.isArray(response.staff)) {
        throw new Error("The commission summary response did not contain a staff list.");
      }
      setSummary(response);
      setSelectedStaffId((current) =>
        response.staff.some((staff) => staff.staff_user_id === current)
          ? current
          : response.staff[0]?.staff_user_id || "",
      );
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to load commission summary.");
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, isManager, partyId]);

  useEffect(() => {
    if (partyId || !isManager) void refresh();
  }, [partyId, isManager, refresh]);

  const selectedStaff = summary?.staff.find((staff) => staff.staff_user_id === selectedStaffId);
  const submitPayout = async () => {
    if (!partyId || !selectedStaff || !selectedStaffId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetchV1<{ amount: number; remaining_balance: number }>(
        "/psv/commissions/payouts",
        {
          method: "POST",
          body: JSON.stringify({
            party_id: partyId,
            staff_user_id: selectedStaffId,
            amount: amount.trim() ? Number(amount) : null,
            payment_mode: paymentMode,
            client_idempotency_key: createPsvFloorKey(),
            notes: notes.trim() || null,
          }),
        },
      );
      setNotice(`Payout recorded: ${psvMoney(result.amount)}. Balance: ${psvMoney(result.remaining_balance)}.`);
      setAmount("");
      setNotes("");
      await refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to record payout.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Commission and payout" className="space-y-3 rounded-xl border border-theme-divider bg-theme-surface-1 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-base font-bold text-theme-body">My Commission &amp; Payout Till Today</h4>
          <p className="mt-1 text-xs text-theme-muted">Accruals are created only when a printed bill is finalized.</p>
        </div>
        <button type="button" onClick={() => void refresh()} className="rounded-lg border border-theme-divider px-3 py-2 text-xs font-semibold text-theme-body">
          Refresh
        </button>
      </div>
      {isManager && summary?.staff && summary.staff.length > 1 && (
        <label className="block text-xs font-semibold text-theme-body">
          Staff member
          <select
            aria-label="Commission staff member"
            value={selectedStaffId}
            onChange={(event) => setSelectedStaffId(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2 text-sm sm:max-w-sm"
          >
            {summary.staff.map((staff) => (
              <option key={staff.staff_user_id} value={staff.staff_user_id}>{staff.staff_name}</option>
            ))}
          </select>
        </label>
      )}
      {error && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
      {loading ? (
        <p role="status" className="text-sm text-theme-muted">Loading commission activity…</p>
      ) : selectedStaff ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              ["Today Earned", selectedStaff.today_earned],
              ["MTD Cycle Earned", selectedStaff.mtd_cycle_earned],
              ["Already Paid Out", selectedStaff.already_paid_out],
              ["Balance Payable Till Today", selectedStaff.balance_payable],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-lg border border-theme-divider bg-theme-surface-2 p-3">
                <span className="block text-[10px] font-semibold uppercase text-theme-muted">{label}</span>
                <strong className="mt-1 block text-sm text-theme-body">{psvMoney(value)}</strong>
              </div>
            ))}
          </div>
          {isManager && partyId && (
            <div className="grid gap-2 rounded-lg border border-theme-divider p-3 sm:grid-cols-4">
              <label className="text-xs font-semibold text-theme-body">
                Payout amount (blank = full balance)
                <input aria-label="Payout amount" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm" />
              </label>
              <label className="text-xs font-semibold text-theme-body">
                Payment mode
                <select aria-label="Payout payment mode" value={paymentMode} onChange={(event) => setPaymentMode(event.target.value as typeof paymentMode)} className="mt-1 h-11 w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm">
                  <option value="CASH">Cash</option><option value="UPI">UPI</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CHEQUE">Cheque</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-theme-body sm:col-span-1">
                Notes
                <input aria-label="Payout notes" value={notes} onChange={(event) => setNotes(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm" />
              </label>
              <button type="button" disabled={saving || selectedStaff.balance_payable <= 0} onClick={() => void submitPayout()} className="min-h-11 self-end rounded-lg bg-emerald-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
                {saving ? "Recording…" : "Record payout"}
              </button>
            </div>
          )}
          <div>
            <h5 className="text-xs font-bold uppercase text-theme-muted">Payout history</h5>
            {selectedStaff.payout_history.length ? (
              <ul className="mt-2 divide-y divide-theme-divider">
                {selectedStaff.payout_history.map((payout) => (
                  <li key={payout.payout_id} className="flex flex-wrap justify-between gap-2 py-2 text-xs">
                    <span className="text-theme-body">{new Date(payout.paid_at).toLocaleString()} · {payout.payment_mode}</span>
                    <strong className="text-theme-body">{psvMoney(payout.amount)}</strong>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-xs text-theme-muted">No payouts recorded yet.</p>}
          </div>
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-theme-divider p-4 text-sm text-theme-muted">
          {partyId ? "No active staff placement or commission activity is available for this store." : "No assigned store is linked to this account."}
        </p>
      )}
    </section>
  );
}

export function PsvFloorLedgerPanel({ partyId }: { partyId: string }) {
  const [events, setEvents] = useState<PSVFloorLedgerEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetchV1<PSVFloorLedgerEvent[]>(
      `/psv/floor-ledger?party_id=${encodeURIComponent(partyId)}`,
      { cache: "no-store" },
    ).then((items) => {
      if (!Array.isArray(items)) throw new Error("The floor ledger response was not a list.");
      if (active) setEvents(items);
    }).catch((requestError) => {
      if (active) setError(requestError instanceof Error ? requestError.message : "Unable to load floor ledger.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [partyId]);

  const exportCsv = () => {
    const rows = events.map((event) => {
      let details: Record<string, unknown> = {};
      try {
        details = JSON.parse(event.approval_reason || "{}") as Record<string, unknown>;
      } catch {
        details = { remarks: event.approval_reason || "" };
      }
      return [
        event.event_date,
        event.source_document_type,
        event.source_document_id,
        event.sku,
        event.quantity,
        String(details.sales_amount || details.net_billed_sales || ""),
        String(details.remarks || ""),
      ];
    });
    downloadCsv(
      `psv-${partyId}-floor-ledger.csv`,
      [["Date", "Record type", "Record ID", "SKU", "Units", "Net sales", "Remarks"], ...rows],
    );
  };
  return (
    <section aria-label="Floor sales and day close ledger" className="space-y-3 rounded-xl border border-theme-divider bg-theme-surface-1 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-base font-bold text-theme-body">Final bills &amp; EOD closes</h4>
          <p className="mt-1 text-xs text-theme-muted">Immutable PSV floor events for this partner.</p>
        </div>
        <button type="button" disabled={!events.length} onClick={exportCsv} className="rounded-lg border border-theme-divider px-3 py-2 text-xs font-semibold disabled:opacity-50">Export CSV</button>
      </div>
      {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
      {loading ? <p role="status" className="text-sm text-theme-muted">Loading floor activity…</p> : events.length ? (
        <ul className="space-y-2">
          {events.map((event) => {
            let details: Record<string, unknown> = {};
            try { details = JSON.parse(event.approval_reason || "{}") as Record<string, unknown>; } catch { details = {}; }
            const isClose = event.source_document_type === "PSV_EOD_CLOSE";
            return (
              <li key={event.event_id} className="rounded-lg border border-theme-divider p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong className="text-sm text-theme-body">{isClose ? "DAY CLOSED" : "FINAL BILL"}</strong>
                  <span className="text-xs text-theme-muted">{new Date(event.event_date).toLocaleString()}</span>
                </div>
                <p className="mt-1 text-xs text-theme-muted">
                  {isClose
                    ? `${Number(details.finalized_bills || 0)} bills · ${Number(details.sold_units || 0)} units · ${psvMoney(Number(details.net_billed_sales || 0))}`
                    : `${event.sku} · ${event.quantity} units · ${psvMoney(Number(details.sales_amount || 0))}`}
                </p>
                {isClose && typeof details.remarks === "string" && details.remarks && <p className="mt-1 text-xs text-theme-muted">{details.remarks}</p>}
              </li>
            );
          })}
        </ul>
      ) : <p className="rounded-lg border border-dashed border-theme-divider p-4 text-sm text-theme-muted">No finalized floor sales or EOD close records.</p>}
    </section>
  );
}

export function PsvFloorSuite({
  psvParties,
  currentUser,
  onBack,
}: {
  psvParties: PSVParty[];
  currentUser?: { id?: string; role: string; name: string } | null;
  onBack: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"sales" | "stock" | "eod">("sales");
  const [saleDate] = useState(getLocalPsvDate);
  const [ownPartyId, setOwnPartyId] = useState<string | null>(null);
  const [selectedPartyId, setSelectedPartyId] = useState("");
  const [stockData, setStockData] = useState<PSVStockLookupResponse | null>(null);
  const [scope, setScope] = useState<"ALL_INDIA" | "SAME_CITY" | "IN_STOCK_ONLY">("ALL_INDIA");
  const [searchText, setSearchText] = useState("");
  const [barcodeText, setBarcodeText] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [drafts, setDrafts] = useState<PSVCustomerDraft[]>([]);
  const [activeDraftId, setActiveDraftId] = useState("");
  const [draftStorageKey, setDraftStorageKey] = useState<string | null>(null);
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [saleError, setSaleError] = useState<string | null>(null);
  const [saleNotice, setSaleNotice] = useState<string | null>(null);
  const [billNumber, setBillNumber] = useState("");
  const [savingSale, setSavingSale] = useState(false);
  const [nilSalesDay, setNilSalesDay] = useState(false);
  const [closeRemarks, setCloseRemarks] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);
  const [closeResult, setCloseResult] = useState<PSVDailySaleCloseResponse | null>(null);
  const [closingDay, setClosingDay] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [discardTarget, setDiscardTarget] = useState<PSVCustomerDraft | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const companyId = typeof window !== "undefined"
    ? window.localStorage.getItem("smriti_company_id") || psvParties[0]?.companyId || "COMP-001"
    : "COMP-001";
  const isManager = ["MANAGER", "ADMIN", "SYSADMIN"].includes((currentUser?.role || "").toUpperCase());
  const activePartyId = ownPartyId || selectedPartyId || (isManager ? psvParties[0]?.id : "") || "";
  const activeParty = psvParties.find((party) => party.id === activePartyId);
  const storageKey = activePartyId
    ? getPsvDraftStorageKey(companyId, activePartyId, saleDate)
    : null;
  const activeDraft = drafts.find((draft) => draft.id === activeDraftId) ?? drafts[0] ?? null;
  const selectedVariant = stockData?.variant_matrix.find((variant) => variant.sku === selectedSize)
    ?? stockData?.selected_variant
    ?? null;
  const displayStore = stockData?.own_store;
  const openDraftCount = drafts.length;
  const draftTotal = activeDraft?.lines.reduce((total, line) => total + line.salesAmount, 0) ?? 0;
  const draftUnits = activeDraft?.lines.reduce((total, line) => total + line.quantity, 0) ?? 0;

  const lookup = useCallback(async ({
    barcode,
    q,
    color,
    size,
    requestedScope,
  }: {
    barcode?: string;
    q?: string;
    color?: string;
    size?: string;
    requestedScope?: typeof scope;
  } = {}) => {
    setLookupError(null);
    const params = new URLSearchParams();
    if (barcode) params.set("barcode", barcode);
    if (q) params.set("q", q);
    if (color) params.set("color", color);
    if (size) params.set("size", size);
    params.set("scope", requestedScope || scope);
    const data = await apiFetchV1<PSVStockLookupResponse>(
      `/psv/stock-lookup?${params.toString()}`,
      { cache: "no-store" },
    );
    setStockData(data);
    setOwnPartyId((current) => current || data.own_party_id || null);
    setSelectedPartyId((current) => current || data.own_party_id || (isManager ? psvParties[0]?.id : "") || "");
    setSelectedColor(data.selected_variant?.color || "");
    setSelectedSize(data.selected_variant?.sku || "");
    return data;
  }, [isManager, psvParties, scope]);

  useEffect(() => {
    void lookup().catch((requestError) => {
      setLookupError(requestError instanceof Error ? requestError.message : "Unable to load assigned store.");
    });
  }, [lookup]);

  useEffect(() => {
    if (!searchText.trim()) return;
    const timer = window.setTimeout(() => {
      void lookup({ q: searchText.trim() }).catch((requestError) => {
        setLookupError(requestError instanceof Error ? requestError.message : "Stock search failed.");
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [lookup, searchText]);

  useEffect(() => {
    if (!activePartyId) return;
    setDraftStorageKey(storageKey);
  }, [activePartyId, storageKey]);

  useEffect(() => {
    if (!draftStorageKey || loadedStorageKey === draftStorageKey) return;
    try {
      const serialized = window.localStorage.getItem(draftStorageKey);
      const restored = serialized ? JSON.parse(serialized) as PSVCustomerDraft[] : [];
      if (!Array.isArray(restored) || restored.some((draft) => !draft.id || !Array.isArray(draft.lines))) {
        throw new Error("Stored customer drafts have an unexpected format.");
      }
      setDrafts(restored);
      setActiveDraftId(restored[0]?.id || "");
      setLoadedStorageKey(draftStorageKey);
      setDraftError(null);
    } catch (storageError) {
      setDraftError(storageError instanceof Error ? storageError.message : "Unable to restore saved drafts.");
      setLoadedStorageKey(null);
    }
  }, [draftStorageKey, loadedStorageKey]);

  useEffect(() => {
    if (!draftStorageKey || loadedStorageKey !== draftStorageKey || draftError) return;
    window.localStorage.setItem(draftStorageKey, JSON.stringify(drafts));
  }, [draftError, draftStorageKey, drafts, loadedStorageKey]);

  const mutateDraft = (update: (draft: PSVCustomerDraft) => PSVCustomerDraft) => {
    if (!activeDraft) return;
    setDrafts((existing) => existing.map((draft) => draft.id === activeDraft.id ? update(draft) : draft));
  };

  const addVariantToDraft = (variant: PSVFloorVariant | null) => {
    if (!variant) {
      setSaleError("Select a matched barcode or SKU before adding it to a customer draft.");
      return;
    }
    if (!activeDraft) {
      const next = {
        id: createPsvFloorKey(),
        name: `Customer #${drafts.length + 1}`,
        clientIdempotencyKey: createPsvFloorKey(),
        lines: [{
          sku: variant.sku,
          barcode: variant.barcode,
          productName: variant.product_name,
          color: variant.color,
          size: variant.size,
          mrp: variant.mrp,
          quantity: 1,
          salesAmount: variant.mrp,
        }],
      };
      setDrafts((existing) => [...existing, next]);
      setActiveDraftId(next.id);
      setSaleError(null);
      return;
    }
    mutateDraft((draft) => {
      const line = draft.lines.find((item) => item.sku === variant.sku);
      return {
        ...draft,
        lines: line
          ? draft.lines.map((item) => item.sku === variant.sku ? { ...item, quantity: item.quantity + 1 } : item)
          : [...draft.lines, {
              sku: variant.sku,
              barcode: variant.barcode,
              productName: variant.product_name,
              color: variant.color,
              size: variant.size,
              mrp: variant.mrp,
              quantity: 1,
              salesAmount: variant.mrp,
            }],
      };
    });
    setSaleError(null);
  };

  const handleBarcode = async (value: string) => {
    const barcode = value.trim();
    if (!barcode) return;
    setScanMessage(null);
    setSaleError(null);
    try {
      const result = await lookup({ barcode });
      if (!result.selected_variant) {
        setScanMessage(`No registered item matched ${barcode}. Search by style or SKU instead.`);
        return;
      }
      addVariantToDraft(result.selected_variant);
      setBarcodeText("");
      setSearchText("");
      setScanMessage(`${result.selected_variant.product_name} added to ${activeDraft?.name || "customer draft"}.`);
    } catch (requestError) {
      setSaleError(requestError instanceof Error ? requestError.message : "Barcode lookup failed.");
    }
  };

  const handleCapturedImage = async (file?: File) => {
    if (!file) return;
    type BarcodeResult = { rawValue: string };
    type BarcodeDetectorInstance = { detect: (source: ImageBitmap) => Promise<BarcodeResult[]> };
    type BarcodeDetectorConstructor = new (options?: { formats: string[] }) => BarcodeDetectorInstance;
    const Detector = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
    if (!Detector || typeof createImageBitmap !== "function") {
      setSaleError("This browser cannot decode barcodes from a camera image. Use the scanner or type the barcode.");
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const results = await new Detector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"],
      }).detect(bitmap);
      bitmap.close();
      if (!results[0]?.rawValue) {
        setSaleError("No barcode was detected. Try again or enter the barcode manually.");
        return;
      }
      if (activeTab === "stock") {
        setSearchText(results[0].rawValue);
        const result = await lookup({ barcode: results[0].rawValue });
        if (!result.selected_variant) setLookupError(`No product matched barcode ${results[0].rawValue}.`);
      } else {
        await handleBarcode(results[0].rawValue);
      }
    } catch (scanError) {
      setSaleError(scanError instanceof Error ? scanError.message : "Camera barcode scan failed.");
    }
  };

  const createDraft = () => {
    const next = {
      id: createPsvFloorKey(),
      name: `Customer #${drafts.length + 1}`,
      clientIdempotencyKey: createPsvFloorKey(),
      lines: [],
    };
    setDrafts((existing) => [...existing, next]);
    setActiveDraftId(next.id);
    setSaleError(null);
  };

  const executeDiscardDraft = (draft: PSVCustomerDraft) => {
    setDiscardTarget(null);
    const remaining = drafts.filter((item) => item.id !== draft.id);
    setDrafts(remaining);
    if (activeDraftId === draft.id) setActiveDraftId(remaining[0]?.id || "");
  };

  const discardDraft = (draft: PSVCustomerDraft) => {
    if (draft.lines.length) {
      setDiscardTarget(draft);
      return;
    }
    executeDiscardDraft(draft);
  };

  const finalizeSale = async () => {
    if (!activeDraft || !activePartyId || !activeDraft.lines.length) return;
    setSavingSale(true);
    setSaleError(null);
    setSaleNotice(null);
    try {
      const result = await apiFetchV1<PSVDailySaleResponse>("/psv/daily-sales", {
        method: "POST",
        body: JSON.stringify({
          party_id: activePartyId,
          sale_date: saleDate,
          pos_bill_number: billNumber.trim() || null,
          client_idempotency_key: activeDraft.clientIdempotencyKey,
          lines: activeDraft.lines.map((line) => ({
            sku: line.sku,
            barcode: line.barcode || undefined,
            sold_qty: line.quantity,
            sales_amount: line.salesAmount,
          })),
        }),
      });
      const overSold = result.over_sell_warnings.reduce((sum, warning) => sum + warning.oversold_qty, 0);
      setSaleNotice(
        overSold > 0
          ? `Final bill posted. ${overSold} unit(s) exceeded projected on-hand stock; the sale was not blocked.`
          : `Final bill posted: ${result.sold_units} units · ${psvMoney(result.sales_amount)}.`,
      );
      const remaining = drafts.filter((draft) => draft.id !== activeDraft.id);
      setDrafts(remaining);
      setActiveDraftId(remaining[0]?.id || "");
      setBillNumber("");
      setLoadedStorageKey(draftStorageKey);
      await lookup({ q: stockData?.style_code || searchText || undefined });
    } catch (requestError) {
      setSaleError(requestError instanceof Error ? requestError.message : "Unable to finalize this bill. The draft is retained for retry.");
    } finally {
      setSavingSale(false);
    }
  };

  const closeDay = async () => {
    if (!activePartyId) return;
    setClosingDay(true);
    setCloseError(null);
    try {
      const result = await apiFetchV1<PSVDailySaleCloseResponse>("/psv/daily-sales/close-day", {
        method: "POST",
        body: JSON.stringify({
          party_id: activePartyId,
          close_date: saleDate,
          client_idempotency_key: createPsvFloorKey(),
          open_draft_count: openDraftCount,
          close_as_nil_sales_day: nilSalesDay,
          remarks: closeRemarks.trim() || null,
        }),
      });
      setCloseResult(result);
    } catch (requestError) {
      setCloseError(requestError instanceof Error ? requestError.message : "Unable to close the business day.");
    } finally {
      setClosingDay(false);
    }
  };

  const familyColors = Array.from(new Set((stockData?.variant_matrix || []).map((variant) => variant.color).filter(Boolean))) as string[];
  const familySizes = (stockData?.variant_matrix || []).filter((variant) =>
    !selectedColor || variant.color?.toLowerCase() === selectedColor.toLowerCase()
  );

  return (
    <section aria-label="Partner promoter and store staff floor suite" className="w-full max-w-none px-4 lg:px-6 space-y-4 pb-20">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-white shadow-lg sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold sm:text-xl">SMRITI Retail OS · Floor Suite</h2>
            <p className="mt-1 text-xs text-slate-300">{activeParty?.name || displayStore?.name || "Select your assigned partner store"} · {saleDate}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {isManager && !ownPartyId && (
              <label className="text-xs font-semibold text-slate-200">
                Store
                <select aria-label="Floor suite store" value={selectedPartyId} onChange={(event) => setSelectedPartyId(event.target.value)} className="mt-1 block max-w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-sm">
                  <option value="">Select a partner store</option>
                  {psvParties.map((party) => <option key={party.id} value={party.id}>{party.name} ({party.storeCode || party.id})</option>)}
                </select>
              </label>
            )}
            <button type="button" onClick={onBack} className="min-h-11 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800">
              ← Back to PSV tasks
            </button>
          </div>
        </div>
        <div role="tablist" aria-label="Floor suite sections" className="mt-4 flex overflow-x-auto border-y border-slate-700 text-sm">
          {([
            ["sales", `Floor Sales${drafts.length ? ` (${drafts.length} Draft${drafts.length === 1 ? "" : "s"})` : ""}`],
            ["stock", "Check Stock & MRP"],
            ["eod", "EOD Close & Payout"],
          ] as const).map(([tab, label]) => (
            <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)} className={`min-h-12 shrink-0 border-b-2 px-4 font-semibold ${activeTab === tab ? "border-white text-white" : "border-transparent text-slate-400"}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {lookupError && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700">{lookupError}</p>}
      {draftError && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700">{draftError}</p>}
      {activeTab === "stock" && saleError && <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-700">{saleError}</p>}
      <input ref={imageInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(event) => void handleCapturedImage(event.currentTarget.files?.[0])} />

      {activeTab === "sales" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,0.7fr)]">
          <div className="space-y-4 rounded-2xl border border-theme-divider bg-theme-surface-1 p-3 shadow-sm sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-theme-body">Customer drafts</h3>
              <button type="button" onClick={createDraft} className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white">+ New Draft</button>
            </div>
            <div role="tablist" aria-label="Customer drafts" className="flex gap-2 overflow-x-auto pb-1">
              {drafts.map((draft) => (
                <button key={draft.id} type="button" role="tab" aria-selected={activeDraft?.id === draft.id} onClick={() => setActiveDraftId(draft.id)} className={`min-h-11 shrink-0 rounded-lg border px-3 text-sm font-semibold ${activeDraft?.id === draft.id ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-theme-divider text-theme-body"}`}>
                  {draft.name} {draft.lines.length ? `· ${draft.lines.length}` : ""}
                </button>
              ))}
            </div>
            {activeDraft ? (
              <>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <label className="text-xs font-semibold text-theme-body">
                    Scan barcode or search SKU
                    <div className="mt-1 flex gap-2">
                      <input
                        aria-label="Scan barcode or search SKU"
                        inputMode="numeric"
                        autoComplete="off"
                        list="psv-floor-sku-options"
                        value={barcodeText}
                        onChange={(event) => {
                          setBarcodeText(event.target.value);
                          setSearchText(event.target.value);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            void handleBarcode(barcodeText);
                          }
                        }}
                        placeholder="Scan barcode or type article / SKU"
                        className="h-12 min-w-0 flex-1 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm"
                      />
                      <datalist id="psv-floor-sku-options">
                        {(stockData?.variants || []).map((variant) => <option key={variant.sku} value={variant.sku}>{variant.product_name}</option>)}
                      </datalist>
                      <button type="button" onClick={() => imageInputRef.current?.click()} aria-label="Open camera barcode scanner" className="h-12 w-12 shrink-0 rounded-lg border border-theme-divider text-xl">▦</button>
                    </div>
                  </label>
                  <button type="button" onClick={() => void handleBarcode(barcodeText)} className="min-h-11 self-end rounded-lg border border-theme-divider px-4 py-2 text-sm font-semibold">Add item</button>
                </div>
                {scanMessage && <p role="status" className="text-xs text-emerald-700">{scanMessage}</p>}
                {saleError && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{saleError}</p>}
                {saleNotice && <p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{saleNotice}</p>}
                <div className="space-y-2">
                  {activeDraft.lines.length ? activeDraft.lines.map((line) => (
                    <article key={line.sku} className="grid gap-3 rounded-xl border border-theme-divider bg-theme-surface-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                      <div className="min-w-0">
                        <strong className="block truncate text-sm text-theme-body">{line.productName}</strong>
                        <span className="text-xs text-theme-muted">{line.sku}{line.color ? ` · ${line.color}` : ""}{line.size ? ` · ${line.size}` : ""}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" aria-label={`Decrease ${line.sku} quantity`} onClick={() => mutateDraft((draft) => ({ ...draft, lines: draft.lines.map((item) => item.sku === line.sku ? { ...item, quantity: Math.max(1, item.quantity - 1) } : item) }))} className="h-12 w-12 rounded-lg border border-theme-divider text-lg">−</button>
                        <output aria-label={`${line.sku} quantity`} className="w-10 text-center font-bold">{line.quantity}</output>
                        <button type="button" aria-label={`Increase ${line.sku} quantity`} onClick={() => mutateDraft((draft) => ({ ...draft, lines: draft.lines.map((item) => item.sku === line.sku ? { ...item, quantity: item.quantity + 1 } : item) }))} className="h-12 w-12 rounded-lg border border-theme-divider text-lg">+</button>
                      </div>
                      <label className="text-xs font-semibold text-theme-muted">
                        Sales Amount (₹)
                        <input aria-label={`${line.sku} sales amount`} type="number" min="0" step="0.01" value={line.salesAmount} onChange={(event) => mutateDraft((draft) => ({ ...draft, lines: draft.lines.map((item) => item.sku === line.sku ? { ...item, salesAmount: Math.max(0, Number(event.target.value) || 0) } : item) }))} className="mt-1 h-12 w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm sm:w-36" />
                      </label>
                    </article>
                  )) : <p className="rounded-xl border border-dashed border-theme-divider p-6 text-center text-sm text-theme-muted">Scan a barcode or search a SKU to add the first item. This draft does not affect stock.</p>}
                </div>
                <label className="block text-xs font-semibold text-theme-body">
                  Printed POS bill number (optional)
                  <input aria-label="POS bill number" value={billNumber} onChange={(event) => setBillNumber(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm sm:max-w-sm" />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-theme-divider pt-3">
                  <div className="text-sm text-theme-body"><strong>{draftUnits}</strong> units · <strong>{psvMoney(draftTotal)}</strong></div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => discardDraft(activeDraft)} className="min-h-11 rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700">Discard Draft</button>
                    <button type="button" disabled={savingSale || !activeDraft.lines.length || !activePartyId} onClick={() => void finalizeSale()} className="min-h-11 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                      {savingSale ? "Finalizing…" : "Bill Printed → Final Sale"}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <p className="rounded-xl border border-dashed border-theme-divider p-6 text-center text-sm text-theme-muted">Create a customer draft to start scanning items.</p>
            )}
          </div>
          <aside className="space-y-3 rounded-2xl border border-theme-divider bg-theme-surface-1 p-4 shadow-sm">
            <div>
              <h3 className="font-bold text-theme-body">Drafts stay local until the bill is printed</h3>
              <p className="mt-1 text-sm text-theme-muted">Each customer cart is saved on this device. No stock movement is posted while a draft is parked.</p>
            </div>
            <div className="rounded-xl border border-theme-divider bg-theme-surface-2 p-3 text-sm text-theme-body">
              <span className="block text-xs text-theme-muted">Assigned store</span>
              <strong>{displayStore?.name || activeParty?.name || "No assigned store found"}</strong>
              <span className="block text-xs text-theme-muted">{displayStore?.code || activeParty?.storeCode || ""}</span>
            </div>
          </aside>
        </div>
      )}

      {activeTab === "stock" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            <section className="space-y-4 rounded-2xl border border-theme-divider bg-theme-surface-1 p-3 shadow-sm sm:p-5">
              <label className="block text-xs font-semibold text-theme-body">
                Scan barcode or search article / SKU
                <div className="mt-1 flex gap-2">
                  <input aria-label="Search stock and MRP" inputMode="numeric" list="psv-stock-sku-options" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Barcode, article, style, or SKU" className="h-12 min-w-0 flex-1 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 text-sm" />
                  <button type="button" onClick={() => imageInputRef.current?.click()} aria-label="Scan stock barcode with camera" className="h-12 w-12 rounded-lg border border-theme-divider text-xl">▦</button>
                </div>
              </label>
              <datalist id="psv-stock-sku-options">{(stockData?.variants || []).map((variant) => <option key={variant.sku} value={variant.sku}>{variant.product_name}</option>)}</datalist>
              <div className="flex flex-wrap gap-2">
                {familyColors.map((color) => (
                  <button key={color} type="button" aria-pressed={selectedColor === color} onClick={() => {
                    setSelectedColor(color);
                    void lookup({ q: stockData?.style_code || searchText, color, size: selectedSize || undefined });
                  }} className={`min-h-10 rounded-full border px-3 text-sm ${selectedColor === color ? "border-slate-900 bg-slate-900 text-white" : "border-theme-divider text-theme-body"}`}>{color}</button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {familySizes.map((variant) => (
                  <button key={variant.sku} type="button" aria-pressed={selectedSize === variant.sku} onClick={() => {
                    setSelectedSize(variant.sku);
                    void lookup({ q: stockData?.style_code || searchText, color: selectedColor || variant.color || undefined, size: variant.size || undefined });
                  }} className={`min-h-11 rounded-lg border px-2 text-xs font-semibold ${selectedSize === variant.sku ? "border-slate-900 bg-slate-100 text-slate-950" : "border-theme-divider text-theme-body"}`}>
                    {variant.size || variant.sku}: {variant.total_pan_india_qty} · {psvMoney(variant.mrp)}
                  </button>
                ))}
              </div>
              {selectedVariant && <p className="text-xs text-theme-muted">{stockData?.product_name || selectedVariant.product_name} · MRP {psvMoney(selectedVariant.mrp)} · Pan-India {stockData?.total_pan_india_qty ?? selectedVariant.total_pan_india_qty} pcs</p>}
            </section>
            {displayStore && (
              <section className="relative space-y-3 rounded-2xl border-2 border-emerald-700 bg-theme-surface-1 p-4 pt-6 shadow-md">
                <span className="absolute -top-3 left-4 rounded-full bg-emerald-700 px-3 py-1 text-xs font-bold text-white">📍 YOUR STORE</span>
                <div>
                  <h3 className="text-lg font-bold text-theme-body">{displayStore.name}</h3>
                  <p className="text-sm text-theme-muted">{displayStore.code} · {displayStore.city}{displayStore.state ? `, ${displayStore.state}` : ""}</p>
                </div>
                <p className="text-sm text-theme-body">On-Hand: <strong>{displayStore.available_qty} pcs</strong> <span className="mx-1 text-theme-muted">|</span> In-Transit: <strong>{displayStore.in_transit_qty || 0} pcs</strong></p>
                <p className="text-sm text-theme-body">MRP: <strong>{psvMoney(displayStore.mrp)}</strong></p>
                <button type="button" disabled={!selectedVariant} onClick={() => addVariantToDraft(selectedVariant)} className="min-h-12 w-full rounded-lg bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">+ Add to Customer Draft</button>
              </section>
            )}
          </div>
          <section className="space-y-3">
            <div>
              <h3 className="font-bold text-theme-body">Pan-India Store &amp; Warehouse Availability <span className="font-normal text-sm text-theme-muted">({stockData?.total_pan_india_qty || 0} pcs across {stockData?.location_count || 0} locations)</span></h3>
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {([
                ["ALL_INDIA", `All India (${stockData?.location_count || 0})`],
                ["SAME_CITY", `Same City: ${displayStore?.city || "—"} (${stockData?.same_city_count || 0})`],
                ["IN_STOCK_ONLY", "In-Stock Only"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={scope === value} onClick={() => {
                  setScope(value);
                  void lookup({ q: stockData?.style_code || searchText || undefined, color: selectedColor || undefined, size: selectedSize || undefined, requestedScope: value });
                }} className={`min-h-10 shrink-0 rounded-lg border px-3 text-sm ${scope === value ? "border-slate-800 bg-slate-100 font-semibold text-slate-950" : "border-theme-divider text-theme-body"}`}>{label}</button>
              ))}
            </div>
            {stockData?.locations.length ? (
              <ol className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {stockData.locations.map((location, index) => (
                  <li key={`${location.location_type || "PARTNER_STORE"}:${location.location_id || location.party_id || location.code || location.name}`} className="rounded-xl border border-theme-divider bg-theme-surface-1 p-4 shadow-sm">
                    <strong className="block text-sm text-theme-body">{index + 1}. {location.name}</strong>
                    <span className="text-xs text-theme-muted">{location.location_type === "WAREHOUSE" ? "Warehouse · " : "Partner store · "}({location.code || location.party_id || location.location_id} · {location.city || "Location not set"}{location.state ? `, ${location.state}` : ""})</span>
                    <p className="mt-2 text-sm text-theme-body">{location.available_qty} pcs · MRP <strong>{psvMoney(location.mrp)}</strong></p>
                  </li>
                ))}
              </ol>
            ) : <p className="rounded-xl border border-dashed border-theme-divider p-6 text-center text-sm text-theme-muted">Search an article, barcode, or SKU to view pan-India availability.</p>}
          </section>
        </div>
      )}

      {activeTab === "eod" && (
        <div className="space-y-4">
          <PsvCommissionPanel partyId={activePartyId || null} currentUser={currentUser} />
          <section className="space-y-3 rounded-2xl border border-theme-divider bg-theme-surface-1 p-4 shadow-sm sm:p-5">
            <div>
              <h3 className="text-lg font-bold text-theme-body">End-of-Day Close</h3>
              <p className="mt-1 text-sm text-theme-muted">Review final bills, units, net sales, commission, and projected stock before closing.</p>
            </div>
            {openDraftCount > 0 && <p role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">{openDraftCount} open customer draft(s) must be finalized or discarded before closing.</p>}
            <label className="flex min-h-11 items-center gap-3 text-sm text-theme-body">
              <input type="checkbox" checked={nilSalesDay} onChange={(event) => setNilSalesDay(event.target.checked)} />
              Close as Nil Sales Day
            </label>
            <label className="block text-xs font-semibold text-theme-body">
              Remarks
              <textarea aria-label="EOD close remarks" value={closeRemarks} onChange={(event) => setCloseRemarks(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-theme-divider bg-theme-surface-1 p-3 text-sm" />
            </label>
            {closeError && <p role="alert" className="text-sm text-rose-700">{closeError}</p>}
            <button type="button" disabled={closingDay || !activePartyId || openDraftCount > 0} onClick={() => void closeDay()} className="min-h-12 rounded-lg bg-slate-900 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{closingDay ? "Closing…" : "Close business day"}</button>
            {closeResult && (
              <div role="status" className="grid grid-cols-2 gap-2 rounded-xl border border-emerald-600/30 bg-emerald-500/5 p-3 sm:grid-cols-4">
                <span className="text-xs text-theme-body">Finalized Bills <strong className="block text-base">{closeResult.finalized_bills}</strong></span>
                <span className="text-xs text-theme-body">Sold Units <strong className="block text-base">{closeResult.sold_units}</strong></span>
                <span className="text-xs text-theme-body">Net Billed Sales <strong className="block text-base">{psvMoney(closeResult.net_billed_sales)}</strong></span>
                <span className="text-xs text-theme-body">Today's Commission <strong className="block text-base">{psvMoney(closeResult.commission_earned)}</strong></span>
                <span className="text-xs text-theme-body">Opening Stock <strong className="block text-base">{closeResult.opening_stock}</strong></span>
                <span className="text-xs text-theme-body">Closing Stock <strong className="block text-base">{closeResult.closing_stock}</strong></span>
                <span className="col-span-2 text-xs text-theme-muted">Close ID: {closeResult.close_id}</span>
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(discardTarget)}
        title="Discard Customer Draft?"
        message={
          discardTarget
            ? `Discard ${discardTarget.name}? Draft items have not changed store stock.`
            : ""
        }
        confirmLabel="Discard Draft"
        variant="warning"
        onConfirm={() => {
          if (discardTarget) executeDiscardDraft(discardTarget);
        }}
        onCancel={() => setDiscardTarget(null)}
      />
    </section>
  );
}
