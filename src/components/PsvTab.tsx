/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 *
 * Founders
 *
 * * Pushpa Devi Jawahar Mallah
 *   * Founder & Chairperson
 *   * Phone: +91 9324117007
 *   * Email: founder@aitdl.com
 *
 * * Jawahar Ramkripal Mallah
 *   * Founder, Chief Executive Officer (CEO) & Chief Software Architect
 *   * Email: founder@aitdl.com
 *
 * * Websites: aitdl.com | erpnbook.com | smritibooks.com
 *
 * * Version    : 3.17.0
 * * Created    : 2026-07-10
 * * Modified   : 2026-10-19
 * * Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
 * * License    : Proprietary Commercial Software
 *
 * Author: Jawahar Ramkripal Mallah
 *
 * UX Revision 3.17.0 — PSV Sales Tax Invoice Quantity Reconciliation & Goods Receiving.
 * Integrates Document Qty, Physically Received Qty, Pending Approval Qty, Approved Qty,
 * Shortage Qty, Excess Qty, and Quality Rejections across Catalog Dimensions (Style/Article, Color, Size, Item).
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  Building2,
  ChevronDown,
  Factory,
  FileText,
  Search as SearchIcon,
  Store,
  Warehouse,
} from "lucide-react";
import {
  PSVParty,
  PSVPartySkuTracking,
  PSVQuantityReconciliationItem,
  PSVQuantityReconciliationSummary,
  PSVQuantityReconciliationResponse,
  PSVReceiptListResponse,
  PSVReceiptRecord,
  PSVPartnerSalesReport,
  PSVStockLookupResponse,
  PSVDailySaleResponse,
  PSVDailySaleCloseResponse,
  PSVCommissionSummaryResponse,
  PSVFloorVariant,
  PSVFloorLedgerEvent,
} from "../types";
import {
  computeSkuLyingWithPartner,
  computeSkuSellThrough,
} from "../services/partnerSellThru.ts";
import { recordAuditAction } from "../lib/apiFetch.ts";
import { apiFetchV1 } from "../lib/apiFetchV1.ts";
import { dispatchToQzTray } from "../utils/qzTrayClient.ts";
import { parseCsv } from "../utils/csv.ts";
import { ConfirmDialog } from "./ui";
import {
  PSVPartnerSalesReportWorkflow,
  PSVPartnerSalesReportsPanel,
} from "./PsvPartnerSalesReports";

/* ─────────────────────────────────────────────────────────
   PROP TYPES
───────────────────────────────────────────────────────── */
interface PsvTabProps {
  psvParties: PSVParty[];
  currentUser?: { id?: string; role: string; name: string } | null;
}

type PSVReceiptScan = { barcode: string; disposition: "accepted" | "rejected" };
const PSV_RECONCILIATION_INVOICE_PAGE_SIZE = 25;

interface PSVReceiptLineDraft {
  received_qty: number;
  rejected_qty: number;
  rejection_reason: string;
  sku_confirmation: string;
  scans: PSVReceiptScan[];
  prefilledBarcode: string;
  barcodePrefillConfirmed: boolean;
  hasScanCorrection: boolean;
  scanCorrectionReason: string;
}

interface PSVReceiptInvoiceLinePayload {
  invoice_line_id: string;
  sku: string;
  style_code?: string;
  color?: string;
  size?: string;
  received_qty: number;
  rejected_qty: number;
  rejection_reason?: string;
  scanned_barcode_counts: Record<string, number>;
  prefilled_barcode_counts: Record<string, number>;
}

interface StoredPsvReceiptDraft {
  clientIdempotencyKey: string;
  lineDrafts: Record<string, PSVReceiptLineDraft>;
  receiptReference?: string;
  remarks?: string;
}

function getPsvReceiptDraftStorageKey(invoiceId: string): string {
  const companyId = typeof window !== "undefined"
    ? window.localStorage.getItem("smriti_company_id") || "COMP-001"
    : "COMP-001";
  return `psv_draft:${companyId}:${invoiceId}`;
}

function createPsvReceiptIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `psv-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function emptyReceiptDraft(): PSVReceiptLineDraft {
  return {
    received_qty: 0,
    rejected_qty: 0,
    rejection_reason: "",
    sku_confirmation: "",
    scans: [],
    prefilledBarcode: "",
    barcodePrefillConfirmed: false,
    hasScanCorrection: false,
    scanCorrectionReason: "",
  };
}

type ReceiptQuantityDraft = Pick<PSVReceiptLineDraft, "received_qty" | "rejected_qty" | "scans"> &
  Partial<Pick<PSVReceiptLineDraft, "barcodePrefillConfirmed">>;

function getReceiptLineQuantity(draft: ReceiptQuantityDraft, disposition: "accepted" | "rejected") {
  return draft.barcodePrefillConfirmed
    ? disposition === "accepted" ? draft.received_qty : draft.rejected_qty
    : draft.scans.length > 0
    ? draft.scans.filter((scan) => scan.disposition === disposition).length
    : disposition === "accepted" ? draft.received_qty : draft.rejected_qty;
}

export function summarizePsvReceiptReview(
  items: ReadonlyArray<{ invoice_line_id: string }>,
  drafts: Record<string, ReceiptQuantityDraft>,
) {
  return items.reduce(
    (totals, item) => {
      const draft = drafts[item.invoice_line_id] ?? { received_qty: 0, rejected_qty: 0, scans: [] };
      const accepted = getReceiptLineQuantity(draft, "accepted");
      const rejected = getReceiptLineQuantity(draft, "rejected");
      return {
        lines: totals.lines + (accepted + rejected > 0 ? 1 : 0),
        accepted: totals.accepted + accepted,
        rejected: totals.rejected + rejected,
      };
    },
    { lines: 0, accepted: 0, rejected: 0 },
  );
}

export function createPsvReceiptLineDraft(
  barcodes: readonly string[] = [],
  expectedQty = 0,
  requireBarcodeScan = false,
) {
  const prefilledBarcode = barcodes[0] ?? "";
  const canPrefill = !requireBarcodeScan && expectedQty > 0 && Boolean(prefilledBarcode);
  return {
    ...emptyReceiptDraft(),
    received_qty: requireBarcodeScan ? 0 : expectedQty,
    prefilledBarcode,
    barcodePrefillConfirmed: canPrefill,
  };
}

export function getPsvReceiptStatus(expected: number, received: number, damaged: number) {
  if (damaged > 0) return "Damaged";
  if (received + damaged < expected) return "Short";
  if (received + damaged > expected) return "Extra";
  return "OK";
}

export function getPsvReconciliationEmptyMessage(search: string, totalFilteredItems: number): string {
  const query = search.trim();
  if (query) return `No invoice lines match "${query}".`;
  if (totalFilteredItems === 0) return "No invoice lines are available for this selection.";
  return "No invoice lines match the selected filters.";
}

export function getPsvReconciliationViewState({
  isLoading,
  hasError,
  visibleItemCount,
}: {
  isLoading: boolean;
  hasError: boolean;
  visibleItemCount: number;
}): "loading" | "error" | "empty" | "results" {
  if (isLoading) return "loading";
  if (hasError) return "error";
  return visibleItemCount === 0 ? "empty" : "results";
}

export function getPsvQuantityDifferenceLabels(
  item: Pick<
    PSVQuantityReconciliationItem,
    "short_qty" | "excess_qty" | "rejected_qty" | "pending_approval_qty" | "reconciliation_status"
  >,
): string[] {
  const labels: string[] = [];
  if (item.short_qty > 0) labels.push(`${item.short_qty} missing`);
  if (item.excess_qty > 0) labels.push(`${item.excess_qty} extra`);
  if (item.rejected_qty > 0) labels.push(`${item.rejected_qty} damaged`);
  if (item.pending_approval_qty > 0) labels.push(`${item.pending_approval_qty} awaiting approval`);
  if (labels.length === 0) {
    labels.push(item.reconciliation_status === "RECONCILED" ? "Matches invoice" : "See status");
  }
  return labels;
}

function getPsvItemDisplayName(item: PSVQuantityReconciliationItem | null | undefined): string {
  if (!item) return "Invoice item";
  const productName = item.product_name.trim();
  const itemCode = item.sku.trim();
  if (!itemCode || !productName.toUpperCase().endsWith(itemCode.toUpperCase())) {
    return productName || "Invoice item";
  }
  return productName.slice(0, -itemCode.length).replace(/[\s|·:–—-]+$/, "").trim() || "Invoice item";
}

function getPsvReceiptGroupKey(item: PSVQuantityReconciliationItem) {
  const productName = getPsvItemDisplayName(item);
  const articleCode = item.style_code?.trim() || (productName === "Invoice item" ? item.sku : productName);
  return [
    articleCode.toLocaleUpperCase(),
    (item.color?.trim() ?? "").toLocaleUpperCase(),
  ].join("\u001F");
}

export function groupPsvReceiptItemsBySize(items: readonly PSVQuantityReconciliationItem[]) {
  const groups = new Map<string, {
    key: string;
    productName: string;
    styleCode: string;
    color: string;
    itemsBySize: Map<string, PSVQuantityReconciliationItem[]>;
  }>();
  const sizeLabels = new Map<string, string>();
  const sizeCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  items.forEach((item) => {
    const productName = getPsvItemDisplayName(item);
    const groupName = productName === "Invoice item" ? item.sku : productName;
    const styleCode = item.style_code?.trim() ?? "";
    const color = item.color?.trim() ?? "";
    const groupKey = getPsvReceiptGroupKey(item);
    const sizeKey = item.size?.trim() ?? "";
    sizeLabels.set(sizeKey, sizeKey || "No size");

    let group = groups.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        productName: groupName,
        styleCode,
        color,
        itemsBySize: new Map(),
      };
      groups.set(groupKey, group);
    }

    const sizeItems = group.itemsBySize.get(sizeKey) ?? [];
    sizeItems.push(item);
    group.itemsBySize.set(sizeKey, sizeItems);
  });

  const sizes = Array.from(sizeLabels, ([key, label]) => ({ key, label })).sort((left, right) => {
    if (!left.key) return right.key ? 1 : 0;
    if (!right.key) return -1;
    return sizeCollator.compare(left.label, right.label);
  });

  return { groups: Array.from(groups.values()), sizes };
}

type PSVReceiptMode = "prefill" | "csv";
type PSVReceiptDisplayMode = "wide" | "fullscreen";
type PSVReconciliationDisplayMode = "cards" | "table";
type PSVOverviewDataView = "stores" | "articles" | "sizes" | "colors";
type PSVPartnerDetailTab = "overview" | "receiving" | "stock" | "ledger";
type PSVPartnerDirectoryFilter = "all" | "low_stock" | "within_range" | "no_stock";
type PSVPartnerDirectoryView = "cards" | "table";
type PSVPartnerDirectorySort = "action_stock" | "stock_desc" | "name";
const MAX_CSV_BARCODE_UNITS = 10000;
type PSVReceiptColumn = "article" | "color" | "size" | "scanned" | "rejected" | "reason" | "verification";

const getSkuSentQty = (sku: PSVPartySkuTracking) => sku.billedQty ?? sku.invoicedQty;
const getSkuSoldQty = (sku: PSVPartySkuTracking) => sku.soldQty ?? sku.confirmedSoldQty;
const getSkuReturnedQty = (sku: PSVPartySkuTracking) => sku.returnedStockQty ?? sku.returnedQty;
const getPartyCityState = (party: PSVParty) =>
  [party.city?.trim(), party.state?.trim()].filter(Boolean).join(", ") || "—";

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(filename: string, rows: Array<Array<string | number>>): void {
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/* ─────────────────────────────────────────────────────────
   HELPERS — Plain-language signals
───────────────────────────────────────────────────────── */

/** Returns an emoji + colour class for a party's health status */
function statusSignal(status: PSVParty["status"]) {
  switch (status) {
    case "Healthy":
      return { emoji: "🟢", label: "Within Range", cls: "text-emerald-400 bg-emerald-500/10 border-emerald-500/30" };
    case "Monitor":
      return { emoji: "🟡", label: "Review Soon", cls: "text-amber-400 bg-amber-500/10 border-amber-500/30" };
    case "Critical":
      return { emoji: "🔴", label: "Needs Review", cls: "text-rose-400 bg-rose-500/10 border-rose-500/30" };
    case "SOLD_OUT":
      return { emoji: "⚫", label: "No Stock Reported", cls: "text-gray-400 bg-gray-500/10 border-gray-500/30" };
    default:
      return { emoji: "🔵", label: "Check Stock", cls: "text-blue-400 bg-blue-500/10 border-blue-500/30" };
  }
}

/** Plain-language explanation of sell-through % */
function sellThroughMessage(pct: number): string {
  if (pct >= 80) return "Most sent units are reported sold; check the reporting period.";
  if (pct >= 50) return "More than half of sent units are reported sold.";
  if (pct >= 25) return "Less than half of sent units are reported sold.";
  return "Few sent units are reported sold; confirm partner reporting.";
}

/** Plain-language colour for sell-through badge */
function sellThroughColour(pct: number): string {
  if (pct >= 70) return "bg-emerald-500/20 text-emerald-400 border-emerald-500/40";
  if (pct >= 40) return "bg-amber-500/20 text-amber-400 border-amber-500/40";
  return "bg-rose-500/20 text-rose-400 border-rose-500/40";
}

/** Weeks of cover colour */
function weeksColour(weeks: number): string {
  if (weeks >= 4) return "text-emerald-400";
  if (weeks >= 2) return "text-amber-400";
  return "text-rose-400";
}

/** Visual pill for PSV quantity reconciliation status */
function reconStatusBadge(status: PSVQuantityReconciliationItem["reconciliation_status"]) {
  switch (status) {
    case "RECONCILED":
      return {
        emoji: "✅",
        label: "Reconciled",
        cls: "text-emerald-400 bg-emerald-500/15 border-emerald-500/30",
      };
    case "SHORTAGE":
      return {
        emoji: "⚠️",
        label: "Shortage",
        cls: "text-rose-400 bg-rose-500/15 border-rose-500/40 font-semibold",
      };
    case "EXCESS":
      return {
        emoji: "📦",
        label: "Excess",
        cls: "text-purple-400 bg-purple-500/15 border-purple-500/40",
      };
    case "PENDING_APPROVAL":
      return {
        emoji: "⏳",
        label: "Pending Approval",
        cls: "text-amber-300 bg-amber-500/20 border-amber-400/50 animate-pulse font-semibold",
      };
    case "UNRECEIVED":
      return {
        emoji: "🕒",
        label: "Not Received",
        cls: "text-slate-400 bg-slate-500/15 border-slate-500/30",
      };
    case "READY_FOR_RECEIVING":
      return {
        emoji: "📥",
        label: "Ready to receive",
        cls: "text-blue-700 bg-blue-100 border-blue-300 dark:text-blue-300 dark:bg-blue-500/10 dark:border-blue-500/30",
      };
    case "HAS_REJECTIONS":
      return {
        emoji: "🛑",
        label: "Rejections",
        cls: "text-rose-300 bg-rose-500/20 border-rose-500/50 font-semibold",
      };
    default:
      return {
        emoji: "⚪",
        label: status,
        cls: "text-theme-muted bg-theme-surface-3 border-theme-divider",
      };
  }
}

/** Plain-language guidance for the Tip card */
function tipForParty(p: PSVParty): { icon: string; title: string; body: string } {
  if (p.status === "Critical") {
    return {
      icon: "🚨",
      title: "Review Reported Slow-Moving Stock",
      body:
        "The latest report shows low movement. Confirm current stock and sales with the partner before deciding whether to discount or transfer goods.",
    };
  }
  if (p.status === "Monitor") {
    return {
      icon: "👀",
      title: "Check the Latest Partner Report",
      body:
        "Reported sales are below the configured range. Check when the partner last reported before changing replenishment.",
    };
  }
  if (p.status === "SOLD_OUT") {
    return {
      icon: "📦",
      title: "No Stock Reported",
      body:
        "The latest report shows no stock. Confirm the quantity with the partner before planning a new delivery.",
    };
  }
  return {
    icon: "✅",
    title: "Reported Stock Is Within Range",
    body:
      "Reported stock and sales are within configured ranges. Continue normal review; this estimate does not replace a physical count.",
  };
}

/* ─────────────────────────────────────────────────────────
   SUB-COMPONENT — Metric Tile (reusable)
───────────────────────────────────────────────────────── */
function MetricTile({
  icon,
  label,
  value,
  sub,
  valueClass = "text-theme-body",
  badge,
  badgeCls = "bg-blue-500/10 text-blue-400 border-blue-500/20",
}: {
  icon: string;
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
  badge?: string;
  badgeCls?: string;
}) {
  return (
    <div className="bg-theme-surface-3/50 rounded-xl p-4 border-2 border-slate-300 dark:border-slate-700 flex flex-col gap-1 shadow-md transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-lg">
      <div className="flex items-center justify-between">
        <span className="text-xl">{icon}</span>
        {badge && (
          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${badgeCls}`}>
            {badge}
          </span>
        )}
      </div>
      <span className="text-xs uppercase tracking-wider text-theme-muted font-semibold mt-1">
        {label}
      </span>
      <span className={`text-lg font-bold font-mono ${valueClass}`}>{value}</span>
      {sub && <span className="text-xs text-theme-muted leading-snug">{sub}</span>}
    </div>
  );
}

interface PSVCustomerDraftLine {
  sku: string;
  barcode?: string | null;
  productName: string;
  color?: string | null;
  size?: string | null;
  mrp: number;
  quantity: number;
  salesAmount: number;
}

interface PSVCustomerDraft {
  id: string;
  name: string;
  clientIdempotencyKey: string;
  lines: PSVCustomerDraftLine[];
}

function getLocalPsvDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function createPsvFloorKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `psv-floor-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getPsvDraftStorageKey(companyId: string, partyId: string, saleDate: string): string {
  return `psv_dsr_drafts:${companyId}:${partyId}:${saleDate}`;
}

const psvMoney = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number.isFinite(value) ? value : 0);

function PsvCommissionPanel({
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

function PsvFloorLedgerPanel({ partyId }: { partyId: string }) {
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

function PsvFloorSuite({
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
    <section aria-label="Partner promoter and store staff floor suite" className="mx-auto w-full max-w-7xl space-y-4 pb-20">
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

/* ─────────────────────────────────────────────────────────
   MAIN COMPONENT
───────────────────────────────────────────────────────── */
export const PsvTab: React.FC<PsvTabProps> = ({ psvParties, currentUser }) => {
  const isReadOnly =
    currentUser?.role === "Report User" || currentUser?.role === "REPORT_USER";

  const isManagerOrAdmin =
    currentUser?.role === "Manager" ||
    currentUser?.role === "MANAGER" ||
    currentUser?.role === "Admin" ||
    currentUser?.role === "ADMIN";

  // Direct invoice links continue to open receiving; regular visits start at the task home.
  const [activeSubTab, setActiveSubTab] = useState<"home" | "floorSuite" | "overview" | "reconciliation" | "receipts" | "salesReports">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("psv_receive_invoice")
      ? "reconciliation"
      : "home"
  );

  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [overviewDataView, setOverviewDataView] = useState<PSVOverviewDataView>("stores");
  const [partnerDetailTab, setPartnerDetailTab] = useState<PSVPartnerDetailTab>("overview");
  const [partnerDirectoryFilter, setPartnerDirectoryFilter] = useState<PSVPartnerDirectoryFilter>("all");
  const [partnerDirectoryView, setPartnerDirectoryView] = useState<PSVPartnerDirectoryView>("cards");
  const [partnerDirectorySort, setPartnerDirectorySort] = useState<PSVPartnerDirectorySort>("action_stock");
  const [hideZeroStockOutlets, setHideZeroStockOutlets] = useState(true);
  const [openInvoiceCounts, setOpenInvoiceCounts] = useState<Record<string, number | null>>({});
  const [pendingApprovalCounts, setPendingApprovalCounts] = useState<Record<string, number | null>>({});
  const [pendingApprovalCount, setPendingApprovalCount] = useState<number | null>(null);
  const [pendingApprovalCountError, setPendingApprovalCountError] = useState<string | null>(null);
  const [psvActionError, setPsvActionError] = useState<string | null>(null);
  const [partnerReceiptHistory, setPartnerReceiptHistory] = useState<PSVReceiptRecord[]>([]);
  const [partnerReceiptHistoryTotal, setPartnerReceiptHistoryTotal] = useState(0);
  const [partnerReceiptHistoryLoading, setPartnerReceiptHistoryLoading] = useState(false);
  const [partnerReceiptHistoryError, setPartnerReceiptHistoryError] = useState<string | null>(null);
  const [salesReportDialog, setSalesReportDialog] = useState<{
    partyId: string | null;
    revisionOfReport?: PSVPartnerSalesReport;
  } | null>(null);
  const [salesReportQueueRefresh, setSalesReportQueueRefresh] = useState(0);
  const hasMounted = useRef(false);

  // Reconciliation State
  const [reconData, setReconData] = useState<PSVQuantityReconciliationResponse | null>(null);
  const [loadingRecon, setLoadingRecon] = useState<boolean>(false);
  const [reconLoadingSlow, setReconLoadingSlow] = useState<boolean>(false);
  const [reconError, setReconError] = useState<string | null>(null);
  const [reconPartyFilter, setReconPartyFilter] = useState<string>("");
  const [reconSearch, setReconSearch] = useState<string>("");
  const [submittedReconSearch, setSubmittedReconSearch] = useState<string>("");
  const [reconInvoiceOffset, setReconInvoiceOffset] = useState(0);
  const [reconStatusFilter, setReconStatusFilter] = useState<string>("ALL");
  const [reconDiscrepancyOnly, setReconDiscrepancyOnly] = useState<boolean>(false);
  const [showReconQuantityDetails, setShowReconQuantityDetails] = useState(false);
  const [reconciliationDisplayMode, setReconciliationDisplayMode] = useState<PSVReconciliationDisplayMode>("cards");
  const [expandedReconInvoiceId, setExpandedReconInvoiceId] = useState<string | null>(null);
  const reconRequestIdRef = useRef(0);
  const reconRequestControllerRef = useRef<AbortController | null>(null);

  // Receive Modal State
  const [receiveModalOpen, setReceiveModalOpen] = useState<boolean>(false);
  const [receiveDisplayMode, setReceiveDisplayMode] = useState<PSVReceiptDisplayMode>("wide");
  const [receiveInvoiceItems, setReceiveInvoiceItems] = useState<PSVQuantityReconciliationItem[]>([]);
  const [requireBarcodeScan, setRequireBarcodeScan] = useState(false);
  const [receiptViewMode, setReceiptViewMode] = useState<"list" | "pivot">("list");
  const [showReceiptPricing, setShowReceiptPricing] = useState(false);
  const [activePivotCell, setActivePivotCell] = useState<{ groupKey: string; sizeKey: string } | null>(null);
  const [activeBarcodeGroupKey, setActiveBarcodeGroupKey] = useState<string | null>(null);
  const [lastScannedLineId, setLastScannedLineId] = useState<string | null>(null);
  const [barcodePrintMessage, setBarcodePrintMessage] = useState<string | null>(null);
  const [receiptLineSearch, setReceiptLineSearch] = useState("");
  const [isLoadingReceiveInvoice, setIsLoadingReceiveInvoice] = useState(false);
  const [selectedItemForReceive, setSelectedItemForReceive] = useState<PSVQuantityReconciliationItem | null>(null);
  const [isSubmittingReceipt, setIsSubmittingReceipt] = useState<boolean>(false);
  const [receiptSubmissionMessage, setReceiptSubmissionMessage] = useState<string | null>(null);
  const [receiptReviewReady, setReceiptReviewReady] = useState(false);
  const [approvingEventId, setApprovingEventId] = useState<string | null>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [barcodeScanError, setBarcodeScanError] = useState<string | null>(null);
  const [scannedBarcodeCounts, setScannedBarcodeCounts] = useState<Record<string, number>>({});
  const [hasBarcodeScanCorrection, setHasBarcodeScanCorrection] = useState(false);
  const [scanCorrectionReason, setScanCorrectionReason] = useState("");
  const [useBarcodeScanning, setUseBarcodeScanning] = useState(false);
  const [skuConfirmation, setSkuConfirmation] = useState("");
  const [receiptLineDrafts, setReceiptLineDrafts] = useState<Record<string, PSVReceiptLineDraft>>({});
  const [receiptClientIdempotencyKey, setReceiptClientIdempotencyKey] = useState("");
  const [receiptQueue, setReceiptQueue] = useState<PSVReceiptRecord[]>([]);
  const [selectedReceipt, setSelectedReceipt] = useState<PSVReceiptRecord | null>(null);
  const [receiptQueueStatus, setReceiptQueueStatus] = useState<"AWAITING_APPROVAL" | "APPROVED" | "RETURNED">("AWAITING_APPROVAL");
  const [receiptQueueLoading, setReceiptQueueLoading] = useState(false);
  const [receiptQueueError, setReceiptQueueError] = useState<string | null>(null);
  const [receiptReviewRemarks, setReceiptReviewRemarks] = useState("");
  const [isReviewingReceipt, setIsReviewingReceipt] = useState(false);
  const [revisionOfReceiptId, setRevisionOfReceiptId] = useState<string | null>(null);
  const [expandedBarcodeLineIds, setExpandedBarcodeLineIds] = useState<Record<string, boolean>>({});
  const [barcodeEntryValues, setBarcodeEntryValues] = useState<Record<string, string>>({});
  const [barcodeEntryErrors, setBarcodeEntryErrors] = useState<Record<string, string>>({});
  const [additionalScanRows, setAdditionalScanRows] = useState<string[]>([]);
  const [additionalScanValues, setAdditionalScanValues] = useState<Record<string, string>>({});
  const [additionalScanErrors, setAdditionalScanErrors] = useState<Record<string, string>>({});
  const [showReceiptColumnsMenu, setShowReceiptColumnsMenu] = useState(false);
  const [receiptColumnVisibility, setReceiptColumnVisibility] = useState<Record<PSVReceiptColumn, boolean>>({
    article: true,
    color: true,
    size: true,
    scanned: true,
    rejected: true,
    reason: true,
    verification: true,
  });
  const [shadowStockExpanded, setShadowStockExpanded] = useState(false);
  const additionalScanRowSequence = useRef(0);
  const [receiveMode, setReceiveMode] = useState<PSVReceiptMode>("prefill");
  const [scanDisposition, setScanDisposition] = useState<"accepted" | "rejected">("accepted");
  const [csvImportError, setCsvImportError] = useState<string | null>(null);
  const [csvImportSummary, setCsvImportSummary] = useState<string | null>(null);
  const [receiveValidationError, setReceiveValidationError] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const scanHighlightTimerRef = useRef<number | null>(null);
  const receiveFormContentRef = useRef<HTMLDivElement>(null);
  const popoutInvoiceId = useRef<string | null>(
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("psv_receive_invoice")
      : null
  );
  const popoutInvoiceHandled = useRef(false);

  // Form Fields for Receive Modal
  const [receiveForm, setReceiveForm] = useState({
    invoice_id: "",
    invoice_no: "",
    party_id: "",
    party_name: "",
    received_qty: 0,
    rejected_qty: 0,
    rejection_reason: "",
    receipt_reference: "",
    remarks: "",
    auto_approve: false,
  });
  const updateReceiveForm = (update: (form: typeof receiveForm) => typeof receiveForm) => {
    setReceiveForm(update);
    setReceiveValidationError(null);
    setReceiptReviewReady(false);
  };
  const showReceiveValidationError = (message: string) => {
    setReceiveValidationError(message);
    setReceiptReviewReady(false);
    requestAnimationFrame(() => receiveFormContentRef.current?.scrollTo({ top: 0, behavior: "smooth" }));
  };

  // F-10: flip hasMounted after first render so audit skips auto-selection
  useEffect(() => {
    hasMounted.current = true;
  }, []);

  useEffect(() => {
    if (receiveModalOpen && !isLoadingReceiveInvoice) {
      barcodeInputRef.current?.focus();
    }
  }, [receiveModalOpen, isLoadingReceiveInvoice]);

  useEffect(() => () => {
    if (scanHighlightTimerRef.current !== null) {
      window.clearTimeout(scanHighlightTimerRef.current);
    }
  }, []);

  const activeParty = psvParties.find((p) => p.id === selectedPartyId);

  const receivingParty = psvParties.find((party) => party.id === receiveForm.party_id);
  const receiveShadowStockRows = receiveInvoiceItems.map((item) => ({
    item,
    tracking: receivingParty?.skuTracking?.find(
      (row) => row.sku.trim().toUpperCase() === item.sku.trim().toUpperCase()
    ),
  }));
  const receiveShadowStockRowsWithData = receiveShadowStockRows.flatMap(({ item, tracking }) =>
    tracking ? [{ item, tracking }] : []
  );
  const visibleReceiveInvoiceItems = receiveInvoiceItems.filter((item) => {
    const query = receiptLineSearch.trim().toLowerCase();
    if (!query) return true;
    return [
      getPsvItemDisplayName(item),
      item.sku,
      item.style_code,
      item.color,
      item.size,
    ].some((value) => value?.toLowerCase().includes(query));
  });
  const receiveSizeGrid = useMemo(
    () => groupPsvReceiptItemsBySize(visibleReceiveInvoiceItems),
    [visibleReceiveInvoiceItems],
  );
  const receiveBarcodeGroups = useMemo(
    () => groupPsvReceiptItemsBySize(receiveInvoiceItems).groups,
    [receiveInvoiceItems],
  );
  const receiptColumnOptions: Array<{ key: PSVReceiptColumn; label: string }> = [
    { key: "article", label: "Article" },
    { key: "color", label: "Color" },
    { key: "size", label: "Size" },
    { key: "scanned", label: "Scanned" },
    { key: "rejected", label: "Rejected" },
    { key: "reason", label: "Rejection reason" },
    { key: "verification", label: "Verification" },
  ];
  const receiptTableColumnCount = 4 + Object.values(receiptColumnVisibility).filter(Boolean).length;
  const getReceiptDraft = (item: PSVQuantityReconciliationItem) =>
    receiptLineDrafts[item.invoice_line_id] ?? emptyReceiptDraft();
  const getScannedCounts = (draft: PSVReceiptLineDraft) =>
    draft.scans.reduce<Record<string, number>>((counts, scan) => {
      counts[scan.barcode] = (counts[scan.barcode] ?? 0) + 1;
      return counts;
    }, {});
  const getLineQuantity = getReceiptLineQuantity;
  const updateReceiptDraft = (
    lineId: string,
    update: (draft: PSVReceiptLineDraft) => PSVReceiptLineDraft
  ) => {
    setReceiptLineDrafts((drafts) => {
      const current = drafts[lineId] ?? emptyReceiptDraft();
      return { ...drafts, [lineId]: update(current) };
    });
    setReceiveValidationError(null);
    setReceiptReviewReady(false);
  };
  const handleReceiptGridNavigation = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const navigationKeys = ["Enter", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"];
    if (!navigationKeys.includes(event.key)) return;
    const cells = Array.from(
      receiveFormContentRef.current?.querySelectorAll<HTMLElement>('[data-receipt-grid-cell="true"]') ?? [],
    );
    const currentIndex = cells.indexOf(event.currentTarget);
    if (currentIndex < 0 || cells.length < 2) return;
    event.preventDefault();
    const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
    const nextIndex = (currentIndex + (backward ? cells.length - 1 : 1)) % cells.length;
    cells[nextIndex].focus();
    if (cells[nextIndex] instanceof HTMLInputElement && cells[nextIndex].type === "number") {
      cells[nextIndex].select();
    }
  };
  const getRemainingQty = (item: PSVQuantityReconciliationItem) =>
    Math.max(0, item.document_qty - (item.counted_qty ?? item.received_qty + item.rejected_qty));
  const selectedItemBarcodes = selectedItemForReceive?.barcodes ?? [];
  const totalScannedBarcodeQty = Object.values(scannedBarcodeCounts).reduce((total, count) => total + count, 0);
  const remainingInvoiceQty = selectedItemForReceive ? getRemainingQty(selectedItemForReceive) : 0;
  const hasReceiptQtyDiscrepancy = Boolean(
    selectedItemForReceive &&
    receiveForm.received_qty + receiveForm.rejected_qty > 0 &&
    receiveForm.received_qty + receiveForm.rejected_qty !== remainingInvoiceQty
  );
  const manualSkuConfirmed = Boolean(
    selectedItemForReceive &&
    skuConfirmation.trim().toUpperCase() === selectedItemForReceive.sku.trim().toUpperCase()
  );
  const receiveHasDiscrepancy = receiveInvoiceItems.some((item) => {
    const draft = getReceiptDraft(item);
    const enteredQty = getLineQuantity(draft, "accepted") + getLineQuantity(draft, "rejected");
    return enteredQty !== getRemainingQty(item) || getLineQuantity(draft, "rejected") > 0;
  });
  const receiveReviewTotals = summarizePsvReceiptReview(receiveInvoiceItems, receiptLineDrafts);
  const receiveExpectedTotal = receiveInvoiceItems.reduce(
    (total, item) => total + item.document_qty,
    0,
  );
  const receiveDueNowTotal = receiveInvoiceItems.reduce(
    (total, item) => total + getRemainingQty(item),
    0,
  );
  const receiveCountedTotal = receiveReviewTotals.accepted + receiveReviewTotals.rejected;
  const receiveRemainingTotal = Math.max(0, receiveDueNowTotal - receiveCountedTotal);
  const receiveOverageTotal = Math.max(0, receiveCountedTotal - receiveDueNowTotal);
  const receiveInvoiceDate = receiveInvoiceItems.find((item) => item.invoice_date)?.invoice_date;
  const receiveStoreCode = receiveInvoiceItems.find((item) => item.store_code)?.store_code
    || receivingParty?.storeCode;
  const getReceiptFinancials = (item: PSVQuantityReconciliationItem) => {
    const expected = Number(item.document_qty) || 0;
    const taxable = item.taxable_value == null
      ? (Number(item.unit_price) || 0) * expected
      : Number(item.taxable_value);
    const gstRate = Number(item.gst_rate) || 0;
    const tax = item.tax_amount == null ? taxable * gstRate / 100 : Number(item.tax_amount);
    const total = item.total_amount == null ? taxable + tax : Number(item.total_amount);
    const received = getLineQuantity(getReceiptDraft(item), "accepted") +
      getLineQuantity(getReceiptDraft(item), "rejected");
    const factor = expected > 0 ? received / expected : 0;
    return {
      unitPrice: Number(item.unit_price) || 0,
      gstRate,
      taxable: taxable * factor,
      tax: tax * factor,
      total: total * factor,
    };
  };
  const receivePricingTotals = receiveInvoiceItems.reduce(
    (totals, item) => {
      const line = getReceiptFinancials(item);
      return {
        taxable: totals.taxable + line.taxable,
        tax: totals.tax + line.tax,
        total: totals.total + line.total,
      };
    },
    { taxable: 0, tax: 0, total: 0 },
  );
  const formatInr = (amount: number) => new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

  // F-10: audit only on explicit user selection after mount
  useEffect(() => {
    if (hasMounted.current && activeParty) {
      recordAuditAction(
        "TRANSACTION_VIEW",
        "psv_parties",
        activeParty.id,
        `Viewed PSV partner details: ${activeParty.name}`
      );
    }
  }, [activeParty]);

  // Load Reconciliation Data from Backend
  const fetchReconciliation = useCallback(async (invoiceOffset = reconInvoiceOffset) => {
    const invoiceSearch = submittedReconSearch.trim();

    const requestId = ++reconRequestIdRef.current;
    reconRequestControllerRef.current?.abort();
    const controller = new AbortController();
    reconRequestControllerRef.current = controller;
    setReconData(null);
    setLoadingRecon(true);
    setReconLoadingSlow(false);
    setReconError(null);
    const slowTimer = window.setTimeout(() => {
      if (requestId === reconRequestIdRef.current && !controller.signal.aborted) {
        setReconLoadingSlow(true);
      }
    }, 10_000);
    try {
      const params: Record<string, any> = {};
      params.invoice_limit = PSV_RECONCILIATION_INVOICE_PAGE_SIZE;
      params.invoice_offset = invoiceOffset;
      if (reconPartyFilter) {
        params.party_id = reconPartyFilter;
      }
      if (reconStatusFilter && reconStatusFilter !== "ALL") {
        params.reconciliation_status = reconStatusFilter;
      }
      if (reconDiscrepancyOnly) {
        params.has_discrepancy = true;
      }
      if (invoiceSearch.length >= 4) {
        params.invoice_no = invoiceSearch;
      }
      const data = await apiFetchV1<PSVQuantityReconciliationResponse>("/psv/reconciliation", {
        params,
        signal: controller.signal,
      });
      if (requestId === reconRequestIdRef.current && !controller.signal.aborted) {
        setReconData(data);
      }
    } catch (err: any) {
      if (requestId !== reconRequestIdRef.current || controller.signal.aborted) return;
      console.error("[PSV] Failed to fetch quantity reconciliation:", err);
      setReconError("Your filters are unchanged. Try again, or contact your administrator if the problem continues.");
    } finally {
      window.clearTimeout(slowTimer);
      if (requestId === reconRequestIdRef.current) {
        setLoadingRecon(false);
        setReconLoadingSlow(false);
        reconRequestControllerRef.current = null;
      }
    }
  }, [reconPartyFilter, reconStatusFilter, reconDiscrepancyOnly, submittedReconSearch, reconInvoiceOffset]);

  const fetchReceiptQueue = useCallback(async () => {
    setReceiptQueueLoading(true);
    setReceiptQueueError(null);
    try {
      const response = await apiFetchV1<PSVReceiptListResponse>("/psv/receipts", {
        params: { status: receiptQueueStatus, limit: 100, offset: 0 },
      });
      setReceiptQueue(response.items);
      setSelectedReceipt((current) =>
        current ? response.items.find((receipt) => receipt.receipt_id === current.receipt_id) ?? current : null
      );
    } catch (error) {
      console.error("[PSV] Failed to load receipt queue:", error);
      setReceiptQueueError(error instanceof Error ? error.message : "Could not load receipt history.");
    } finally {
      setReceiptQueueLoading(false);
    }
  }, [receiptQueueStatus]);

  const reviewSelectedReceipt = async (action: "approve" | "return") => {
    if (!selectedReceipt || !isManagerOrAdmin || isReviewingReceipt) return;
    if (action === "return" && !receiptReviewRemarks.trim()) {
      setReceiptQueueError("Add a manager note before returning this receipt.");
      return;
    }
    setIsReviewingReceipt(true);
    setReceiptQueueError(null);
    try {
      const updated = await apiFetchV1<PSVReceiptRecord>(
        `/psv/receipts/${selectedReceipt.receipt_id}/${action}`,
        { method: "PATCH", body: { remarks: receiptReviewRemarks.trim() || undefined } },
      );
      setSelectedReceipt(updated);
      setReceiptReviewRemarks("");
      await fetchReceiptQueue();
      await fetchReconciliation();
    } catch (error) {
      console.error(`[PSV] Failed to ${action} receipt:`, error);
      setReceiptQueueError(error instanceof Error ? error.message : `Could not ${action} this receipt.`);
    } finally {
      setIsReviewingReceipt(false);
    }
  };

  const startReceiptRevision = async () => {
    if (!selectedReceipt || selectedReceipt.status !== "RETURNED") return;
    setReceiptQueueError(null);
    try {
      const reconciliation = await apiFetchV1<PSVQuantityReconciliationResponse>("/psv/reconciliation", {
        params: { invoice_id: selectedReceipt.invoice_id, limit: 1000 },
      });
      const invoiceLine = reconciliation.items.find((line) => line.invoice_id === selectedReceipt.invoice_id);
      if (!invoiceLine) throw new Error("The returned receipt's invoice is no longer available for correction.");
      await openReceiveModal(invoiceLine, selectedReceipt.receipt_id);
    } catch (error) {
      console.error("[PSV] Could not start receipt correction:", error);
      setReceiptQueueError(error instanceof Error ? error.message : "Could not open this receipt for correction.");
    }
  };

  useEffect(() => {
    if (activeSubTab === "receipts") void fetchReceiptQueue();
  }, [activeSubTab, fetchReceiptQueue]);

  useEffect(() => {
    if (activeSubTab !== "overview" || selectedPartyId !== null) return;

    const controller = new AbortController();
    setOpenInvoiceCounts({});
    setPendingApprovalCount(null);
    setPendingApprovalCounts({});
    setPendingApprovalCountError(null);

    void Promise.all(
      psvParties.map(async (party): Promise<[string, number | null]> => {
        try {
          const response = await apiFetchV1<PSVQuantityReconciliationResponse>("/psv/reconciliation", {
            params: {
              party_id: party.id,
              reconciliation_status: "UNRECEIVED",
              invoice_limit: 1,
              invoice_offset: 0,
            },
            signal: controller.signal,
          });
          if (!response.pagination) {
            throw new Error("The reconciliation response did not include invoice totals.");
          }
          return [party.id, response.pagination.total_invoices];
        } catch (error) {
          if (controller.signal.aborted) return [party.id, null];
          console.error(`[PSV] Failed to load open invoice count for partner ${party.id}:`, error);
          return [party.id, null];
        }
      }),
    ).then((results) => {
      if (controller.signal.aborted) return;
      setOpenInvoiceCounts(Object.fromEntries(results));
    });

    void (async () => {
      const pendingReceipts: PSVReceiptRecord[] = [];
      let total = 0;
      let offset = 0;
      do {
        const response = await apiFetchV1<PSVReceiptListResponse>("/psv/receipts", {
          params: { status: "AWAITING_APPROVAL", limit: 200, offset },
          signal: controller.signal,
        });
        total = response.total;
        pendingReceipts.push(...response.items);
        offset += response.items.length;
        if (response.items.length === 0 && offset < total) {
          throw new Error("The pending approval response did not include all receipt records.");
        }
      } while (offset < total);
      if (controller.signal.aborted) return;

      const counts = Object.fromEntries(psvParties.map((party) => [party.id, 0])) as Record<string, number>;
      for (const receipt of pendingReceipts) {
        counts[receipt.party_id] = (counts[receipt.party_id] ?? 0) + 1;
      }
      setPendingApprovalCount(total);
      setPendingApprovalCounts(counts);
    })().catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error("[PSV] Failed to load pending approval count:", error);
      setPendingApprovalCountError("Pending approval count is unavailable.");
      setPendingApprovalCounts(Object.fromEntries(psvParties.map((party) => [party.id, null])));
    });

    return () => controller.abort();
  }, [activeSubTab, selectedPartyId, psvParties]);

  useEffect(() => {
    if (activeSubTab !== "overview" || selectedPartyId === null || partnerDetailTab !== "ledger") return;

    const controller = new AbortController();
    setPartnerReceiptHistoryLoading(true);
    setPartnerReceiptHistoryError(null);
    setPartnerReceiptHistory([]);
    setPartnerReceiptHistoryTotal(0);
    void apiFetchV1<PSVReceiptListResponse>("/psv/receipts", {
      params: { party_id: selectedPartyId, limit: 200, offset: 0 },
      signal: controller.signal,
    }).then((response) => {
      if (controller.signal.aborted) return;
      setPartnerReceiptHistory(
        [...response.items].sort(
          (left, right) => new Date(right.submitted_at).getTime() - new Date(left.submitted_at).getTime(),
        ),
      );
      setPartnerReceiptHistoryTotal(response.total);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error("[PSV] Failed to load partner receipt history:", error);
      setPartnerReceiptHistoryError(error instanceof Error ? error.message : "Could not load receipt activity.");
    }).finally(() => {
      if (!controller.signal.aborted) setPartnerReceiptHistoryLoading(false);
    });

    return () => controller.abort();
  }, [activeSubTab, selectedPartyId, partnerDetailTab]);

  useEffect(() => {
    if (!receiveModalOpen || !receiptClientIdempotencyKey || !receiveForm.invoice_id || !receiveInvoiceItems.length) return;
    const storedDraft: StoredPsvReceiptDraft = {
      clientIdempotencyKey: receiptClientIdempotencyKey,
      lineDrafts: receiptLineDrafts,
      receiptReference: receiveForm.receipt_reference,
      remarks: receiveForm.remarks,
    };
    try {
      const storageKey = getPsvReceiptDraftStorageKey(receiveForm.invoice_id);
      window.localStorage.setItem(storageKey, JSON.stringify(storedDraft));
    } catch (error) {
      console.error("[PSV] Could not persist local receiving draft:", error);
      setReceiveValidationError("This draft could not be saved on this device. Keep this page open until the receipt is submitted.");
    }
  }, [
    receiveModalOpen,
    receiptClientIdempotencyKey,
    receiveForm.invoice_id,
    receiveForm.receipt_reference,
    receiveForm.remarks,
    receiveInvoiceItems.length,
    receiptLineDrafts,
  ]);

  // Trigger fetch when switching to reconciliation tab or changing query filters
  useEffect(() => {
    if (activeSubTab === "reconciliation") {
      fetchReconciliation();
    }
    return () => {
      reconRequestIdRef.current += 1;
      reconRequestControllerRef.current?.abort();
    };
  }, [activeSubTab, fetchReconciliation]);

  // Approve a pending stock event (Manager/Admin action)
  const handleApproveEvent = async (eventId: string, itemName: string) => {
    if (isReadOnly) return;
    try {
      setApprovingEventId(eventId);
      await apiFetchV1(`/psv/events/${eventId}/approve`, {
        method: "PATCH",
      });
      recordAuditAction(
        "APPROVE",
        "psv_stock_events",
        eventId,
        `Manager approved inward stock receipt event: ${eventId} for item: ${itemName}`
      );
      await fetchReconciliation();
    } catch (err: unknown) {
      const msg =
        err instanceof Error && !/\{|\}|exception|traceback/i.test(err.message)
          ? err.message
          : "Unable to complete receipt approval right now. Please try again.";
      setPsvActionError(msg);
    } finally {
      setApprovingEventId(null);
    }
  };

  // Open receiving for the entire invoice so all lines can be reconciled in one transaction.
  const openReceiveModal = async (item: PSVQuantityReconciliationItem, reviseReceiptId: string | null = null) => {
    setRevisionOfReceiptId(reviseReceiptId);
    setReceiveDisplayMode("wide");
    setRequireBarcodeScan(false);
    setReceiptViewMode("list");
    setShowReceiptPricing(false);
    setActivePivotCell(null);
    setActiveBarcodeGroupKey(null);
    setLastScannedLineId(null);
    setBarcodePrintMessage(null);
    setReceiptReviewReady(false);
    setReceiveForm({
      invoice_id: item.invoice_id,
      invoice_no: item.invoice_no,
      party_id: item.party_id,
      party_name: item.party_name,
      received_qty: 0,
      rejected_qty: 0,
      rejection_reason: "",
      receipt_reference: "",
      remarks: "",
      auto_approve: false,
    });
    setReceiveInvoiceItems([]);
    setReceiptLineSearch("");
    setReceiptLineDrafts({});
    setReceiptClientIdempotencyKey("");
    setExpandedBarcodeLineIds({});
    setBarcodeEntryValues({});
    setBarcodeEntryErrors({});
    setAdditionalScanRows([]);
    setAdditionalScanValues({});
    setAdditionalScanErrors({});
    setReceiptColumnVisibility({
      article: true,
      color: true,
      size: true,
      scanned: true,
      rejected: true,
      reason: true,
      verification: true,
    });
    setShadowStockExpanded(false);
    setShowReceiptColumnsMenu(false);
    setReceiveMode("prefill");
    setScanDisposition("accepted");
    setBarcodeInput("");
    setBarcodeScanError(null);
    setCsvImportError(null);
    setCsvImportSummary(null);
    setReceiveValidationError(null);
    setReceiveModalOpen(true);
    setIsLoadingReceiveInvoice(true);
    try {
      const response = await apiFetchV1<PSVQuantityReconciliationResponse>("/psv/reconciliation", {
        params: { invoice_id: item.invoice_id, limit: 1000 },
      });
      const invoiceItems = response.items.filter((line) => line.invoice_id === item.invoice_id);
      if (response.summary.total_items > invoiceItems.length) {
        throw new Error("This invoice has more than 1,000 lines. Receiving was stopped to avoid a partial invoice.");
      }
      if (!invoiceItems.length) {
        throw new Error("No invoice lines were returned for receiving.");
      }
      const storageKey = getPsvReceiptDraftStorageKey(item.invoice_id);
      const storedDraftValue = reviseReceiptId ? null : window.localStorage.getItem(storageKey);
      let storedDraft: StoredPsvReceiptDraft | null = null;
      if (storedDraftValue) {
        try {
          storedDraft = JSON.parse(storedDraftValue) as StoredPsvReceiptDraft;
        } catch {
          throw new Error("The saved receiving draft is unreadable. It remains on this device; export or inspect it before clearing browser storage.");
        }
        if (
          !storedDraft ||
          typeof storedDraft.clientIdempotencyKey !== "string" ||
          storedDraft.clientIdempotencyKey.length < 16 ||
          !storedDraft.lineDrafts ||
          typeof storedDraft.lineDrafts !== "object"
        ) {
          throw new Error("The saved receiving draft is incomplete. It remains on this device and was not replaced.");
        }
      }
      const clientIdempotencyKey = storedDraft?.clientIdempotencyKey || createPsvReceiptIdempotencyKey();
      setReceiveInvoiceItems(invoiceItems);
      setRequireBarcodeScan(response.require_barcode_scan === true);
      setReceiptClientIdempotencyKey(clientIdempotencyKey);
      if (storedDraft) {
        setReceiveForm((form) => ({
          ...form,
          receipt_reference: storedDraft?.receiptReference || "",
          remarks: storedDraft?.remarks || "",
        }));
      }
      const storedLines = storedDraft?.lineDrafts ?? {};
      setReceiptLineDrafts(Object.fromEntries(
        invoiceItems.map((line) => [
          line.invoice_line_id,
          {
            ...createPsvReceiptLineDraft(
            line.barcodes ?? [],
            getRemainingQty(line),
            response.require_barcode_scan === true,
            ),
            ...(storedLines[line.invoice_line_id] ?? {}),
          },
        ])
      ));
      const hasUsefulSizePivot = groupPsvReceiptItemsBySize(invoiceItems).groups.some(
        (group) => group.itemsBySize.size > 1 && Array.from(group.itemsBySize.keys()).some(Boolean),
      );
      setReceiptViewMode(hasUsefulSizePivot ? "pivot" : "list");
    } catch (error: any) {
      console.error("[PSV] Failed to load invoice lines for bulk receiving:", error);
      showReceiveValidationError(error.message || "Failed to load all invoice items.");
    } finally {
      setIsLoadingReceiveInvoice(false);
    }
  };

  const openReceiveInNewWindow = () => {
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set("tab", "psv");
    url.searchParams.set("psv_receive_invoice", receiveForm.invoice_id);
    const popup = window.open(
      url.toString(),
      "_blank",
      "popup,width=1440,height=960,resizable=yes,scrollbars=yes"
    );
    if (!popup) {
      setReceiveValidationError("The new window was blocked. Allow pop-ups for this site and try again.");
      return;
    }
    popup.focus();
  };

  useEffect(() => {
    const invoiceId = popoutInvoiceId.current;
    if (!invoiceId || popoutInvoiceHandled.current) return;
    popoutInvoiceHandled.current = true;

    const openInvoice = async () => {
      try {
        const response = await apiFetchV1<PSVQuantityReconciliationResponse>("/psv/reconciliation", {
          params: { invoice_id: invoiceId, limit: 1000 },
        });
        const item = response.items.find((line) => line.invoice_id === invoiceId);
        if (!item) throw new Error("The requested invoice could not be found for receiving.");
        await openReceiveModal(item);
      } catch (error: unknown) {
        console.error("[PSV] Failed to open invoice receiving in a new window:", error);
        setPsvActionError(
          error instanceof Error && !/\{|\}|exception|traceback/i.test(error.message)
            ? error.message
            : "We could not open the selected invoice for receiving."
        );
      } finally {
        const url = new URL(window.location.href);
        url.searchParams.delete("psv_receive_invoice");
        window.history.replaceState(window.history.state, "", url);
      }
    };

    void openInvoice();
  }, []);

  const recordInvoiceBarcodeScan = (value: string, preferredLineId?: string) => {
    const barcode = value.trim().toUpperCase();
    if (!barcode) return false;
    const matches = receiveInvoiceItems.filter((item) =>
      (!preferredLineId || item.invoice_line_id === preferredLineId) &&
      (item.barcodes ?? []).some((knownBarcode) => knownBarcode.trim().toUpperCase() === barcode)
    );
    const distinctSkus = new Set(matches.map((item) => item.sku.trim().toUpperCase()));
    if (matches.length === 0 || distinctSkus.size > 1) {
      setBarcodeScanError(
        preferredLineId
          ? "This barcode is not registered to this invoice item."
          : distinctSkus.size > 1
            ? "This barcode matches multiple invoice lines. Ask a manager to resolve the duplicate barcode."
            : "This barcode does not match an item on this invoice."
      );
      return false;
    }
    const scanEligibleMatches = requireBarcodeScan
      ? matches.filter((item) => !getReceiptDraft(item).barcodePrefillConfirmed)
      : matches;
    if (!scanEligibleMatches.length) {
      setBarcodeScanError("Clear the confirmed barcode prefill before scanning this item.");
      return false;
    }
    const matchedItem = scanEligibleMatches.find((candidate) => {
      const draft = getReceiptDraft(candidate);
      const counted = getLineQuantity(draft, "accepted") + getLineQuantity(draft, "rejected");
      return counted < getRemainingQty(candidate);
    });
    const highlightedItem = matchedItem ?? scanEligibleMatches[0];
    const highlightedDraft = getReceiptDraft(highlightedItem);
    if (matchedItem) {
      updateReceiptDraft(matchedItem.invoice_line_id, (draft) => {
        const prefilledCount = draft.barcodePrefillConfirmed;
        return {
          ...draft,
          ...(prefilledCount
            ? scanDisposition === "accepted"
              ? { received_qty: draft.received_qty + 1 }
              : { rejected_qty: draft.rejected_qty + 1 }
            : {}),
          scans: [...draft.scans, { barcode, disposition: scanDisposition }],
        };
      });
    } else if (
      !requireBarcodeScan &&
      highlightedDraft.barcodePrefillConfirmed &&
      highlightedDraft.scans.length <
        getLineQuantity(highlightedDraft, "accepted") + getLineQuantity(highlightedDraft, "rejected")
    ) {
      updateReceiptDraft(highlightedItem.invoice_line_id, (draft) => ({
        ...draft,
        ...(scanDisposition === "rejected"
          ? {
            received_qty: Math.max(0, draft.received_qty - 1),
            rejected_qty: draft.rejected_qty + 1,
          }
          : {}),
        scans: [...draft.scans, { barcode, disposition: scanDisposition }],
      }));
    }
    setLastScannedLineId(highlightedItem.invoice_line_id);
    if (scanHighlightTimerRef.current !== null) {
      window.clearTimeout(scanHighlightTimerRef.current);
    }
    scanHighlightTimerRef.current = window.setTimeout(() => {
      setLastScannedLineId((lineId) => lineId === highlightedItem.invoice_line_id ? null : lineId);
    }, 1200);
    setBarcodeScanError(null);
    setReceiveValidationError(null);
    requestAnimationFrame(() => barcodeInputRef.current?.focus());
    return true;
  };

  const handleBarcodeScan = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (recordInvoiceBarcodeScan(barcodeInput)) setBarcodeInput("");
    requestAnimationFrame(() => barcodeInputRef.current?.focus());
  };

  const handleLineBarcodeScan = (
    event: React.KeyboardEvent<HTMLInputElement>,
    item: PSVQuantityReconciliationItem
  ) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const value = barcodeEntryValues[item.invoice_line_id] ?? "";
    if (recordInvoiceBarcodeScan(value, item.invoice_line_id)) {
      setBarcodeEntryValues((values) => ({ ...values, [item.invoice_line_id]: "" }));
      setBarcodeEntryErrors((errors) => ({ ...errors, [item.invoice_line_id]: "" }));
    } else {
      setBarcodeEntryErrors((errors) => ({
        ...errors,
        [item.invoice_line_id]: "Code not registered to this item.",
      }));
    }
    requestAnimationFrame(() => barcodeInputRef.current?.focus());
  };

  const handleAdditionalBarcodeScan = (rowId: string, value: string) => {
    if (recordInvoiceBarcodeScan(value)) {
      setAdditionalScanValues((values) => ({ ...values, [rowId]: "" }));
      setAdditionalScanErrors((errors) => ({ ...errors, [rowId]: "" }));
    } else {
      setAdditionalScanErrors((errors) => ({
        ...errors,
        [rowId]: "Scan a barcode registered to an item on this invoice.",
      }));
    }
    requestAnimationFrame(() => barcodeInputRef.current?.focus());
  };

  const undoInvoiceBarcodeScan = (item: PSVQuantityReconciliationItem, barcode: string) => {
    updateReceiptDraft(item.invoice_line_id, (draft) => {
      let scanIndex = -1;
      for (let index = draft.scans.length - 1; index >= 0; index -= 1) {
        if (draft.scans[index].barcode === barcode) {
          scanIndex = index;
          break;
        }
      }
      if (scanIndex < 0) return draft;
      return {
        ...draft,
        scans: draft.scans.filter((_, index) => index !== scanIndex),
        hasScanCorrection: true,
      };
    });
  };

  const undoBarcodeScan = (barcode: string) => {
    if (!scannedBarcodeCounts[barcode]) return;
    setScannedBarcodeCounts((counts) => {
      const updated = { ...counts };
      if (updated[barcode] <= 1) delete updated[barcode];
      else updated[barcode] -= 1;
      return updated;
    });
    setHasBarcodeScanCorrection(true);
  };

  const setRejectedQty = (rejectedQty: number) => {
    setReceiveForm((form) => ({
      ...form,
      rejected_qty: rejectedQty,
      received_qty: useBarcodeScanning
        ? Math.max(0, totalScannedBarcodeQty - rejectedQty)
        : form.received_qty,
    }));
  };

  const prefillRemainingQuantities = () => {
    setReceiptLineDrafts((drafts) => Object.fromEntries(receiveInvoiceItems.map((item) => {
      const draft = drafts[item.invoice_line_id] ?? emptyReceiptDraft();
      const scannedAcceptedQty = draft.scans.filter((scan) => scan.disposition === "accepted").length;
      const registeredBarcodes = item.barcodes ?? [];
      const selectedBarcode = registeredBarcodes.some(
        (barcode) => barcode.trim().toUpperCase() === draft.prefilledBarcode.trim().toUpperCase()
      )
        ? draft.prefilledBarcode
        : registeredBarcodes[0] ?? "";
      return [item.invoice_line_id, {
        ...draft,
        received_qty: draft.scans.length > 0
          ? scannedAcceptedQty
          : Math.max(0, getRemainingQty(item) - draft.rejected_qty),
        prefilledBarcode: selectedBarcode,
        barcodePrefillConfirmed: !requireBarcodeScan &&
          registeredBarcodes.length > 0 &&
          draft.scans.length === 0,
      }];
    })));
    setReceiveValidationError(null);
    setReceiptReviewReady(false);
  };

  const markAllReceived = () => {
    setReceiptLineDrafts(Object.fromEntries(receiveInvoiceItems.map((item) => {
      const current = getReceiptDraft(item);
      const barcodes = item.barcodes ?? [];
      const prefilledBarcode = barcodes.some(
        (barcode) => barcode.trim().toUpperCase() === current.prefilledBarcode.trim().toUpperCase()
      )
        ? current.prefilledBarcode
        : barcodes[0] ?? "";
      return [item.invoice_line_id, {
        ...current,
        received_qty: getRemainingQty(item),
        rejected_qty: 0,
        rejection_reason: "",
        scans: [],
        prefilledBarcode,
        barcodePrefillConfirmed: !requireBarcodeScan && Boolean(prefilledBarcode),
        hasScanCorrection: false,
        scanCorrectionReason: "",
      }];
    })));
    setScanDisposition("accepted");
    setReceiveValidationError(null);
    setReceiptReviewReady(false);
  };

  const downloadReceiptCsvTemplate = () => {
    const headers = [
      "invoice_line_id",
      "sku",
      "sku_confirmation",
      "barcode",
      "qty",
      "disposition",
      "received_qty",
      "rejected_qty",
      "rejection_reason",
    ];
    const rows = receiveInvoiceItems.map((item) => [
      item.invoice_line_id,
      item.sku,
      "",
      "",
      "",
      (item.barcodes ?? []).length > 0 ? "" : getRemainingQty(item),
      "",
      "",
      "",
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${receiveForm.invoice_no || "PSV-invoice"}-receiving-template.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const importReceiptCsv = async (file: File) => {
    setCsvImportError(null);
    setCsvImportSummary(null);
    try {
      const rows = parseCsv(await file.text());
      if (rows.length < 2) throw new Error("CSV has no receipt rows.");
      const headers = rows[0].map((header) => header.trim().toLowerCase());
      if (new Set(headers).size !== headers.length) {
        throw new Error("CSV contains duplicate column names.");
      }
      const allowedHeaders = new Set([
        "invoice_line_id", "sku", "sku_confirmation", "barcode", "qty", "quantity",
        "disposition", "received_qty", "rejected_qty", "rejection_reason",
      ]);
      const unsupportedHeaders = headers.filter((header) => !allowedHeaders.has(header));
      if (unsupportedHeaders.length) {
        throw new Error(`Unsupported CSV columns: ${unsupportedHeaders.join(", ")}.`);
      }
      if (headers.includes("qty") && headers.includes("quantity")) {
        throw new Error('Use either "qty" or "quantity", not both.');
      }
      if (!headers.includes("barcode") &&
        !(headers.includes("invoice_line_id") && headers.includes("sku_confirmation"))) {
        throw new Error('CSV must include a "barcode" column or invoice_line_id with product-code confirmation for items without a registered barcode.');
      }
      const column = Object.fromEntries(headers.map((header, index) => [header, index]));
      const byLineId = new Map(receiveInvoiceItems.map((item) => [item.invoice_line_id, item]));
      const importedDrafts = Object.fromEntries(receiveInvoiceItems.map((item) => [
        item.invoice_line_id,
        emptyReceiptDraft(),
      ])) as Record<string, PSVReceiptLineDraft>;
      const seenManualLines = new Set<string>();
      const errors: string[] = [];
      let acceptedRows = 0;
      let importedBarcodeUnits = 0;
      const valueAt = (row: string[], key: string) => row[column[key]]?.trim() ?? "";
      const parseQuantity = (value: string, label: string) => {
        if (!value) return 0;
        const quantity = Number(value);
        if (!Number.isSafeInteger(quantity) || quantity < 0) {
          throw new Error(`${label} must be a whole number greater than or equal to zero.`);
        }
        return quantity;
      };

      rows.slice(1).forEach((row, index) => {
        const rowNumber = index + 2;
        try {
          if (row.every((value) => !value.trim())) return;
          const lineId = valueAt(row, "invoice_line_id");
          const barcode = valueAt(row, "barcode").toUpperCase();
          const sku = valueAt(row, "sku");
          let item = lineId ? byLineId.get(lineId) : undefined;
          if (lineId && !item) throw new Error(`Row ${rowNumber}: unknown invoice line ID.`);
          if (item && sku && sku.toUpperCase() !== item.sku.trim().toUpperCase()) {
            throw new Error(`Row ${rowNumber}: item code does not match the selected invoice line.`);
          }

          if (barcode) {
            const barcodeCandidates = item
              ? [item]
              : receiveInvoiceItems.filter((candidate) =>
                (candidate.barcodes ?? []).some((known) => known.trim().toUpperCase() === barcode)
              );
            const matchingCandidates = barcodeCandidates.filter((candidate) =>
              (candidate.barcodes ?? []).some((known) => known.trim().toUpperCase() === barcode)
            );
            const distinctSkus = new Set(matchingCandidates.map((candidate) => candidate.sku.trim().toUpperCase()));
            if (matchingCandidates.length === 0) {
              throw new Error(`Row ${rowNumber}: barcode is not registered to an invoice item.`);
            }
            if (distinctSkus.size > 1) {
              throw new Error(`Row ${rowNumber}: barcode matches multiple invoice items; include invoice_line_id after resolving the duplicate.`);
            }
            item = matchingCandidates.find((candidate) =>
              importedDrafts[candidate.invoice_line_id].scans.length < getRemainingQty(candidate)
            ) ?? matchingCandidates[0];
            if (!item) throw new Error(`Row ${rowNumber}: barcode could not be matched to an invoice line.`);
            if (sku && sku.toUpperCase() !== item.sku.trim().toUpperCase()) {
              throw new Error(`Row ${rowNumber}: item code does not match the registered barcode's invoice item.`);
            }
            if (valueAt(row, "received_qty") || valueAt(row, "rejected_qty")) {
              throw new Error(`Row ${rowNumber}: use qty with a barcode; received_qty/rejected_qty are only for items without registered barcodes.`);
            }
            const quantityHeader = headers.includes("qty") ? "qty" : "quantity";
            const quantityValue = valueAt(row, quantityHeader);
            const quantity = quantityValue
              ? parseQuantity(quantityValue, `Row ${rowNumber} ${quantityHeader}`)
              : 1;
            if (quantity < 1) {
              throw new Error(`Row ${rowNumber}: barcode qty must be at least 1.`);
            }
            if (importedBarcodeUnits + quantity > MAX_CSV_BARCODE_UNITS) {
              throw new Error(`CSV barcode quantity exceeds the ${MAX_CSV_BARCODE_UNITS.toLocaleString("en-IN")} unit import limit.`);
            }
            const dispositionValue = valueAt(row, "disposition").toLowerCase();
            const disposition = dispositionValue || "accepted";
            if (disposition !== "accepted" && disposition !== "rejected") {
              throw new Error(`Row ${rowNumber}: disposition must be "accepted" or "rejected".`);
            }
            if (disposition === "rejected") {
              const reason = valueAt(row, "rejection_reason");
              if (!reason) {
                throw new Error(`Row ${rowNumber}: rejection_reason is required for rejected barcode units.`);
              }
            }
            let quantityToAssign = quantity;
            const assignments: Array<{ candidate: PSVQuantityReconciliationItem; quantity: number }> = [];
            for (const candidate of matchingCandidates) {
              if (quantityToAssign === 0) break;
              const candidateDraft = importedDrafts[candidate.invoice_line_id];
              const availableQty = Math.max(0, getRemainingQty(candidate) - candidateDraft.scans.length);
              const assignedQty = lineId ? quantityToAssign : Math.min(quantityToAssign, availableQty);
              if (assignedQty > 0) {
                assignments.push({ candidate, quantity: assignedQty });
                quantityToAssign -= assignedQty;
              }
            }
            if (quantityToAssign > 0) {
              const excessCandidate = lineId
                ? matchingCandidates[0]
                : assignments[0]?.candidate ?? matchingCandidates[0];
              const existingAssignment = assignments.find((assignment) =>
                assignment.candidate.invoice_line_id === excessCandidate.invoice_line_id
              );
              if (existingAssignment) existingAssignment.quantity += quantityToAssign;
              else assignments.push({ candidate: excessCandidate, quantity: quantityToAssign });
            }
            for (const assignment of assignments) {
              const draft = importedDrafts[assignment.candidate.invoice_line_id];
              if (disposition === "rejected") {
                const reason = valueAt(row, "rejection_reason");
                if (draft.rejection_reason && draft.rejection_reason !== reason) {
                  throw new Error(`Row ${rowNumber}: use one rejection_reason per invoice line.`);
                }
                draft.rejection_reason = reason;
              }
              for (let unit = 0; unit < assignment.quantity; unit += 1) {
                draft.scans.push({ barcode, disposition });
              }
            }
            importedBarcodeUnits += quantity;
          } else {
            if (!item) throw new Error(`Row ${rowNumber}: invoice_line_id is required for an item without a registered barcode.`);
            if ((item.barcodes ?? []).length > 0) {
              if (valueAt(row, "received_qty") || valueAt(row, "rejected_qty") || valueAt(row, "qty") || valueAt(row, "quantity")) {
                throw new Error(`Row ${rowNumber}: barcode-enabled items require a registered barcode for each received unit.`);
              }
              return;
            }
            if (valueAt(row, "disposition")) {
              throw new Error(`Row ${rowNumber}: disposition is only used with a registered barcode.`);
            }
            if (valueAt(row, "qty") || valueAt(row, "quantity")) {
              throw new Error(`Row ${rowNumber}: qty is only used with a registered barcode.`);
            }
            const draft = importedDrafts[item.invoice_line_id];
            if (seenManualLines.has(lineId)) {
              throw new Error(`Row ${rowNumber}: items without a registered barcode must appear once in the CSV.`);
            }
            seenManualLines.add(lineId);
            if (valueAt(row, "sku_confirmation").toUpperCase() !== item.sku.trim().toUpperCase()) {
              throw new Error(`Row ${rowNumber}: enter the exact product code in sku_confirmation.`);
            }
            draft.sku_confirmation = valueAt(row, "sku_confirmation");
            draft.received_qty = parseQuantity(valueAt(row, "received_qty"), `Row ${rowNumber} received_qty`);
            draft.rejected_qty = parseQuantity(valueAt(row, "rejected_qty"), `Row ${rowNumber} rejected_qty`);
            draft.rejection_reason = valueAt(row, "rejection_reason");
            if (draft.rejected_qty > 0 && !draft.rejection_reason) {
              throw new Error(`Row ${rowNumber}: rejection_reason is required when rejected_qty is above zero.`);
            }
          }
          acceptedRows += 1;
        } catch (error: any) {
          errors.push(error.message || `Row ${rowNumber}: invalid data.`);
        }
      });

      if (errors.length) throw new Error(errors.slice(0, 8).join("\n"));
      receiveInvoiceItems.forEach((item) => {
        const draft = importedDrafts[item.invoice_line_id];
        if ((item.barcodes ?? []).length > 0 && draft.scans.length > 0) {
          draft.received_qty = draft.scans.filter((scan) => scan.disposition === "accepted").length;
        }
      });
      setReceiptLineDrafts(importedDrafts);
      setReceiptReviewReady(false);
      setCsvImportSummary(
        `Imported ${acceptedRows} CSV row${acceptedRows === 1 ? "" : "s"}${importedBarcodeUnits ? `, including ${importedBarcodeUnits} barcode-verified unit${importedBarcodeUnits === 1 ? "" : "s"}` : ""}. Review the receipt before saving.`
      );
      setReceiveValidationError(null);
    } catch (error: any) {
      console.error("[PSV] Receipt CSV import failed:", error);
      setCsvImportError(error.message || "Could not read the receiving CSV.");
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = "";
    }
  };

  // Submit every entered line in one invoice receipt request.
  const handleReceiveSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const payloadItems: PSVReceiptInvoiceLinePayload[] = [];
    const validationErrors: string[] = [];
    const correctionNotes: string[] = [];
    let hasQuantityDiscrepancy = false;
    let receivedTotal = 0;
    let rejectedTotal = 0;

    receiveInvoiceItems.forEach((item) => {
      const draft = getReceiptDraft(item);
      const registeredBarcodes = item.barcodes ?? [];
      const receivedQty = getLineQuantity(draft, "accepted");
      const rejectedQty = getLineQuantity(draft, "rejected");
      const totalQty = receivedQty + rejectedQty;
      if (totalQty !== getRemainingQty(item) || rejectedQty > 0) hasQuantityDiscrepancy = true;
      if (totalQty <= 0) return;
      if (registeredBarcodes.length > 0) {
        const invalidBarcode = draft.scans.find((scan) =>
          !registeredBarcodes.some((known) => known.trim().toUpperCase() === scan.barcode)
        );
        if (invalidBarcode) {
          validationErrors.push(`${getPsvItemDisplayName(item)}: a scanned barcode is not registered to this invoice item.`);
          return;
        }
        if (requireBarcodeScan && draft.barcodePrefillConfirmed) {
          validationErrors.push(`${getPsvItemDisplayName(item)}: physical barcode scans are required by the receiving setting.`);
          return;
        }
        if (draft.barcodePrefillConfirmed) {
          if (!registeredBarcodes.some(
            (barcode) => barcode.trim().toUpperCase() === draft.prefilledBarcode.trim().toUpperCase()
          )) {
            validationErrors.push(`${getPsvItemDisplayName(item)}: select a registered barcode before confirming its prefill.`);
            return;
          }
          if (draft.scans.length > totalQty) {
            validationErrors.push(`${getPsvItemDisplayName(item)}: barcode scans exceed the entered quantity.`);
            return;
          }
        } else if (draft.scans.length > 0) {
          const scannedAcceptedQty = draft.scans.filter((scan) => scan.disposition === "accepted").length;
          if (receivedQty !== scannedAcceptedQty) {
            validationErrors.push(`${getPsvItemDisplayName(item)}: accepted quantity must match the accepted barcode scans (${scannedAcceptedQty}).`);
            return;
          }
          const scannedRejectedQty = draft.scans.filter((scan) => scan.disposition === "rejected").length;
          if (rejectedQty !== scannedRejectedQty) {
            validationErrors.push(`${getPsvItemDisplayName(item)}: rejected quantity must match the rejected barcode scans (${scannedRejectedQty}).`);
            return;
          }
          if (draft.scans.length !== totalQty) {
            validationErrors.push(`${getPsvItemDisplayName(item)}: scan total must equal accepted plus rejected quantity.`);
            return;
          }
        } else {
          validationErrors.push(requireBarcodeScan
            ? `${getPsvItemDisplayName(item)}: scan the units; barcode prefill is disabled by the receiving setting.`
            : `${getPsvItemDisplayName(item)}: scan the units or confirm a registered barcode prefill.`);
          return;
        }
      } else if (draft.sku_confirmation.trim().toUpperCase() !== item.sku.trim().toUpperCase()) {
        validationErrors.push(`${getPsvItemDisplayName(item)}: confirm the product code before recording quantities.`);
        return;
      }
      if (draft.hasScanCorrection && !draft.scanCorrectionReason.trim()) {
        validationErrors.push(`${getPsvItemDisplayName(item)}: explain why a scan was undone.`);
        return;
      }
      if (rejectedQty > 0 && !draft.rejection_reason.trim()) {
        validationErrors.push(`${getPsvItemDisplayName(item)}: select a rejection reason.`);
        return;
      }
      const barcodeCounts = getScannedCounts(draft);
      const unscannedPrefillQty = draft.barcodePrefillConfirmed
        ? Math.max(0, totalQty - draft.scans.length)
        : 0;
      const prefilledBarcodeCounts = unscannedPrefillQty > 0
        ? { [draft.prefilledBarcode.trim().toUpperCase()]: unscannedPrefillQty }
        : {};
      if (draft.scanCorrectionReason.trim()) {
        correctionNotes.push(`${getPsvItemDisplayName(item)}: ${draft.scanCorrectionReason.trim()}`);
      }
      payloadItems.push({
        invoice_line_id: item.invoice_line_id,
        sku: item.sku,
        style_code: item.style_code || undefined,
        color: item.color || undefined,
        size: item.size || undefined,
        received_qty: receivedQty,
        rejected_qty: rejectedQty,
        rejection_reason: draft.rejection_reason || undefined,
        scanned_barcode_counts: barcodeCounts,
        prefilled_barcode_counts: prefilledBarcodeCounts,
      });
      receivedTotal += receivedQty;
      rejectedTotal += rejectedQty;
    });

    if (validationErrors.length) {
      showReceiveValidationError(validationErrors.slice(0, 8).join("\n"));
      return;
    }
    if (hasQuantityDiscrepancy && !receiveForm.remarks.trim()) {
      showReceiveValidationError("Add a receiving remark explaining the difference from the invoice balance.");
      return;
    }
    if ([receiveForm.remarks, ...correctionNotes].join("; ").length > 1000) {
      showReceiveValidationError("Receipt remarks and barcode correction notes must fit within 1,000 characters.");
      return;
    }
    if (!receiveForm.invoice_id) {
      showReceiveValidationError("Invoice ID is missing.");
      return;
    }

    setReceiveValidationError(null);
    setReceiptSubmissionMessage(null);
    if (!receiptReviewReady && (requireBarcodeScan || hasQuantityDiscrepancy)) {
      setReceiptReviewReady(true);
      return;
    }

    setIsSubmittingReceipt(true);
    try {
      const submission = await apiFetchV1<{ status: string; receipt_id?: string; receipt_number?: string }>("/psv/receive-invoice", {
        method: "POST",
        body: {
          invoice_id: receiveForm.invoice_id,
          client_idempotency_key: receiptClientIdempotencyKey,
          revision_of_receipt_id: revisionOfReceiptId || undefined,
          party_id: receiveForm.party_id || undefined,
          receipt_reference: receiveForm.receipt_reference || undefined,
          remarks: [
            receiveForm.remarks,
            correctionNotes.length ? `Barcode scan corrections: ${correctionNotes.join("; ")}` : "",
          ].filter(Boolean).join("; ") || undefined,
          auto_approve: receiveForm.auto_approve,
          items: payloadItems,
        },
      });
      recordAuditAction(
        "TRANSACTION_CREATE",
        "psv_stock_events",
        receiveForm.invoice_id,
        `Recorded bulk inward receipt for invoice ${receiveForm.invoice_no}: ${payloadItems.length} lines, accepted=${receivedTotal}, rejected=${rejectedTotal}`
      );
      setReceiptSubmissionMessage(
        `${submission.receipt_number || "Receipt"} recorded${receiveForm.auto_approve ? " and approved by a manager" : " and awaiting manager review"}.`,
      );
      setReceiveModalOpen(false);
      setReceiveInvoiceItems([]);
      setReceiptLineDrafts({});
      window.localStorage.removeItem(getPsvReceiptDraftStorageKey(receiveForm.invoice_id));
      setReceiptClientIdempotencyKey("");
      setRevisionOfReceiptId(null);
      setReceiptReviewReady(false);
      await fetchReconciliation();
    } catch (error: any) {
      console.error("[PSV] Inward receipt submission failed:", error);
      showReceiveValidationError(`Failed to record receipt: ${error.message || "Unknown error"}`);
    } finally {
      setIsSubmittingReceipt(false);
    }
  };

  const printBarcodeLabels = async (items: readonly PSVQuantityReconciliationItem[]) => {
    const labelsByBarcode = new Map<string, { item: PSVQuantityReconciliationItem; barcode: string }>();
    items.forEach((item) => (item.barcodes ?? []).forEach((barcode) => {
      const normalized = barcode.trim().toUpperCase();
      labelsByBarcode.set(normalized, { item, barcode: normalized });
    }));
    const labels = Array.from(labelsByBarcode.values());
    if (labels.length === 0) {
      setBarcodePrintMessage("No registered barcodes are available for this article and color.");
      return;
    }

    const safeZplText = (value: string) => value.replace(/[\^~\r\n]/g, " ").trim();
    const payload = labels.map(({ item, barcode }) => [
      "^XA",
      "^PW400",
      "^LL240",
      `^FO20,18^A0N,26,26^FD${safeZplText(getPsvItemDisplayName(item))}^FS`,
      `^FO20,50^A0N,20,20^FD${safeZplText(item.color || "")} ${safeZplText(item.size || "")}^FS`,
      "^FO35,82^BY2",
      `^BCN,80,Y,N,N^FD${safeZplText(barcode)}^FS`,
      "^XZ",
    ].join("\n")).join("\n");

    setBarcodePrintMessage(null);
    try {
      const result = await dispatchToQzTray({
        job_id: `psv-label-${Date.now()}`,
        payload,
        language: "zpl",
        encoding: "UTF-8",
      });
      setBarcodePrintMessage(result.success ? result.message : result.error || result.message);
    } catch (error) {
      setBarcodePrintMessage(error instanceof Error ? error.message : String(error));
    }
  };

  // The invoice search and reconciliation filters are applied by the backend.
  const filteredReconItems = reconData?.items ?? [];
  const reconciliationInvoiceGroupsById =
    filteredReconItems.reduce((groups, item) => {
      const group = groups.get(item.invoice_id) ?? {
        invoiceId: item.invoice_id,
        items: [] as PSVQuantityReconciliationItem[],
        expected: 0,
        good: 0,
        damaged: 0,
        counted: 0,
        short: 0,
        excess: 0,
        pendingApproval: 0,
        approved: 0,
      };
      group.items.push(item);
      group.expected += Number(item.document_qty || 0);
      group.good += Number(item.received_qty || 0);
      group.damaged += Number(item.rejected_qty || 0);
      group.counted += Number(item.counted_qty || 0);
      group.short += Number(item.short_qty || 0);
      group.excess += Number(item.excess_qty || 0);
      group.pendingApproval += Number(item.pending_approval_qty || 0);
      group.approved += Number(item.approved_qty || 0);
      groups.set(item.invoice_id, group);
      return groups;
    }, new Map<string, {
      invoiceId: string;
      items: PSVQuantityReconciliationItem[];
      expected: number;
      good: number;
      damaged: number;
      counted: number;
      short: number;
      excess: number;
      pendingApproval: number;
      approved: number;
    }>());
  const reconciliationInvoiceGroups = Array.from(reconciliationInvoiceGroupsById.values());

  const reconciliationViewState = getPsvReconciliationViewState({
    isLoading: loadingRecon,
    hasError: Boolean(reconError),
    visibleItemCount: filteredReconItems.length,
  });
  const reconPagination = reconData?.pagination;
  const reconInvoicePageStart = reconPagination && reconPagination.invoice_count > 0
    ? reconPagination.invoice_offset + 1
    : 0;
  const reconInvoicePageEnd = (reconPagination?.invoice_offset ?? 0) + (reconPagination?.invoice_count ?? 0);
  const reconTableColumnCount = showReconQuantityDetails ? 12 : 8;
  const hasServerReconFilters = Boolean(
    reconPartyFilter || reconStatusFilter !== "ALL" || reconDiscrepancyOnly || submittedReconSearch
  );
  const clearReconSearch = () => {
    setReconSearch("");
    setSubmittedReconSearch("");
    setReconInvoiceOffset(0);
    setReconData(null);
    setReconError(null);
  };
  const clearReconFilters = () => {
    setReconPartyFilter("");
    setReconStatusFilter("ALL");
    setReconDiscrepancyOnly(false);
    clearReconSearch();
  };

  const isLowStockPartner = (party: PSVParty) =>
    party.status === "Critical" ||
    party.status === "Reconciliation Required" ||
    (Number(party.weeksOfCover || 0) > 0 && Number(party.weeksOfCover || 0) < 2);

  const isNoStockPartner = (party: PSVParty) =>
    Number(party.stockCount || 0) <= 0 || party.status === "SOLD_OUT";

  const getPartnerDirectoryStatus = (party: PSVParty) => {
    if ((openInvoiceCounts[party.id] ?? 0) > 0 || (pendingApprovalCounts[party.id] ?? 0) > 0) {
      return { label: "Pending Receipt", cls: "text-amber-700 bg-amber-100 border-amber-300 dark:text-amber-300 dark:bg-amber-500/10 dark:border-amber-500/30" };
    }
    if (isNoStockPartner(party)) {
      return { label: "No Stock / Inactive", cls: "text-slate-600 bg-slate-100 border-slate-300 dark:text-slate-300 dark:bg-slate-500/10 dark:border-slate-500/30" };
    }
    if (isLowStockPartner(party)) {
      return { label: "Low Stock", cls: "text-rose-700 bg-rose-100 border-rose-300 dark:text-rose-300 dark:bg-rose-500/10 dark:border-rose-500/30" };
    }
    if (party.status === "Healthy") {
      return { label: "Within Range", cls: "text-emerald-700 bg-emerald-100 border-emerald-300 dark:text-emerald-300 dark:bg-emerald-500/10 dark:border-emerald-500/30" };
    }
    return statusSignal(party.status);
  };

  // Filtered & searched party list
  const filteredParties = useMemo(() => {
    if (!search.trim()) return psvParties;
    const q = search.toLowerCase();
    return psvParties.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.storeNameSnapshot ?? "").toLowerCase().includes(q) ||
        (p.city ?? "").toLowerCase().includes(q) ||
        (p.state ?? "").toLowerCase().includes(q) ||
        (p.storeCode ?? "").toLowerCase().includes(q)
    );
  }, [psvParties, search]);

  const directoryFilterCounts = {
    all: psvParties.length,
    low_stock: psvParties.filter((party) => !isNoStockPartner(party) && isLowStockPartner(party)).length,
    within_range: psvParties.filter((party) => party.status === "Healthy" && !isNoStockPartner(party)).length,
    no_stock: psvParties.filter(isNoStockPartner).length,
  };
  const totalPartnerStock = psvParties.reduce((total, party) => total + Number(party.stockCount || 0), 0);
  const totalPartnerMrpValue = psvParties.reduce((total, party) => total + Number(party.capitalLocked || 0), 0);

  const directoryParties = filteredParties
    .filter((party) => {
      if (partnerDirectoryFilter === "low_stock") return !isNoStockPartner(party) && isLowStockPartner(party);
      if (partnerDirectoryFilter === "within_range") return party.status === "Healthy" && !isNoStockPartner(party);
      if (partnerDirectoryFilter === "no_stock") return isNoStockPartner(party);
      return !hideZeroStockOutlets || isNoStockPartner(party) === false;
    })
    .sort((left, right) => {
      if (partnerDirectorySort === "name") {
        return (left.storeNameSnapshot || left.name).localeCompare(right.storeNameSnapshot || right.name);
      }
      const stockDifference = Number(right.stockCount || 0) - Number(left.stockCount || 0);
      if (partnerDirectorySort === "stock_desc") return stockDifference;

      const actionRank = (party: PSVParty) => {
        if ((pendingApprovalCounts[party.id] ?? 0) > 0) return 0;
        if ((openInvoiceCounts[party.id] ?? 0) > 0) return 1;
        if (isLowStockPartner(party)) return 2;
        if (isNoStockPartner(party)) return 3;
        return 4;
      };
      return actionRank(left) - actionRank(right) || stockDifference;
    });

  const openPartnerDirectory = () => {
    setSelectedPartyId(null);
    setPartnerDetailTab("overview");
    setActiveSubTab("overview");
  };

  const openPartnerDetails = (partyId: string) => {
    setSelectedPartyId(partyId);
    setPartnerDetailTab("overview");
    setOverviewDataView("stores");
    setActiveSubTab("overview");
  };

  const openPartnerReceiving = (partyId: string | null) => {
    setSelectedPartyId(partyId);
    if (partyId) setPartnerDetailTab("receiving");
    setReconPartyFilter(partyId ?? "");
    setReconStatusFilter("UNRECEIVED");
    setReconDiscrepancyOnly(false);
    clearReconSearch();
    setReconInvoiceOffset(0);
    setActiveSubTab("reconciliation");
  };

  const openPartnerSalesReport = (
    partyId: string | null,
    revisionOfReport?: PSVPartnerSalesReport,
  ) => {
    setSalesReportDialog({ partyId, revisionOfReport });
  };

  const selectPartnerDetailTab = (tab: PSVPartnerDetailTab) => {
    setPartnerDetailTab(tab);
    if (tab === "receiving") {
      setReconPartyFilter(selectedPartyId ?? "");
      setReconStatusFilter("UNRECEIVED");
      setReconDiscrepancyOnly(false);
      clearReconSearch();
      setReconInvoiceOffset(0);
      setActiveSubTab("reconciliation");
    } else {
      setActiveSubTab("overview");
    }
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val);

  const tip = activeParty ? tipForParty(activeParty) : null;
  const dimensionRows = useMemo(() => {
    const groups = new Map<string, {
      label: string;
      skuCount: Set<string>;
      stockQty: number;
      sentQty: number;
      soldQty: number;
      returnedQty: number;
    }>();
    for (const sku of activeParty?.skuTracking ?? []) {
      const label = (overviewDataView === "sizes" ? sku.size : sku.color)?.trim() || "Not specified";
      const group = groups.get(label) ?? {
        label,
        skuCount: new Set<string>(),
        stockQty: 0,
        sentQty: 0,
        soldQty: 0,
        returnedQty: 0,
      };
      group.skuCount.add(sku.sku);
      group.stockQty += computeSkuLyingWithPartner(sku);
      group.sentQty += Number(getSkuSentQty(sku) || 0);
      group.soldQty += Number(getSkuSoldQty(sku) || 0);
      group.returnedQty += Number(getSkuReturnedQty(sku) || 0);
      groups.set(label, group);
    }
    return [...groups.values()].map((group) => ({
      ...group,
      skuCount: group.skuCount.size,
    })).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [activeParty?.skuTracking, overviewDataView]);

  const exportPsvReport = () => {
    if (overviewDataView === "stores") {
      const headers = ["Outlet Code", "Outlet Name", "City", "State", "Estimated Stock (pcs)", "Sold Units", "Sold %", "Estimated Weeks of Stock", "Estimated Value (MRP)", "Status"];
      const rows = (activeParty ? [activeParty] : []).map((party) => [
        party.storeCode || "",
        party.storeNameSnapshot || party.name,
        party.city || "",
        party.state || "",
        Number(party.stockCount || 0),
        (party.skuTracking ?? []).reduce((total, sku) => total + Number(getSkuSoldQty(sku) || 0), 0),
        Number(party.sellThrough || 0).toFixed(1),
        Number(party.weeksOfCover || 0).toFixed(1),
        Number(party.capitalLocked || 0),
        party.status,
      ]);
      downloadCsv("psv-store-stock-report.csv", [headers, ...rows]);
      return;
    }
    if (overviewDataView === "articles") {
      const headers = ["Store Code", "Store Name", "Article", "Style Code", "Color", "Size", "SKU", "Stock Left", "Sent", "Sold", "Returned", "Sell Through %", "Sell-through Signal"];
      const rows = (activeParty?.skuTracking ?? []).map((sku) => {
        const sellThrough = computeSkuSellThrough(sku);
        return [
          activeParty?.storeCode || "",
          activeParty?.storeNameSnapshot || activeParty?.name || "",
          sku.productName,
          sku.styleCode || "",
          sku.color || "",
          sku.size || "",
          sku.sku,
          computeSkuLyingWithPartner(sku),
          getSkuSentQty(sku),
          getSkuSoldQty(sku),
          getSkuReturnedQty(sku),
          sellThrough.toFixed(1),
          getSkuSentQty(sku) <= 0 ? "No sales data" : sellThrough < 20 ? "Low sell-through" : sellThrough < 50 ? "Moderate sell-through" : "High sell-through",
        ];
      });
      downloadCsv("psv-article-stock-report.csv", [headers, ...rows]);
      return;
    }
    const dimensionLabel = overviewDataView === "sizes" ? "Size" : "Color";
    const headers = ["Store Code", "Store Name", dimensionLabel, "SKU Count", "Projected Stock", "Sent", "Sold", "Returned"];
    const rows = dimensionRows.map((row) => [
      activeParty?.storeCode || "",
      activeParty?.storeNameSnapshot || activeParty?.name || "",
      row.label,
      row.skuCount,
      row.stockQty,
      row.sentQty,
      row.soldQty,
      row.returnedQty,
    ]);
    downloadCsv(`psv-${overviewDataView}-stock-report.csv`, [headers, ...rows]);
  };

  return (
    <div className="space-y-4">
      {psvActionError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-200">
          <span>{psvActionError}</span>
          <button
            type="button"
            onClick={() => setPsvActionError(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ── READ-ONLY BANNER ── */}
      {isReadOnly && (
        <div className="bg-amber-950/40 border border-amber-500/30 rounded-xl px-4 py-3 flex items-center gap-2 text-amber-400 text-sm">
          <span className="text-lg">👁️</span>
          <span>
            <span className="font-bold">View-Only Mode.</span> You can see all
            data but cannot make any changes or approvals.
          </span>
        </div>
      )}

      {/* ── PAGE HEADER & NAVIGATION ── */}
      {activeSubTab === "overview" && selectedPartyId === null ? (
        <div className="grid gap-4 border-b border-theme-divider pb-4 xl:grid-cols-[minmax(220px,1fr)_minmax(420px,1.8fr)_auto] xl:items-center">
          <div className="min-w-0">
            <h3 className="font-display text-2xl font-bold text-theme-body">Partner Directory &amp; Stock Visibility</h3>
            <p className="mt-1 text-sm text-theme-muted">Find a partner, review reported stock, or record an invoice delivery.</p>
          </div>
          <div aria-label="Partner directory summary" className="grid grid-cols-3 gap-2">
            <div className="min-w-0 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2">
              <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-theme-muted">Total Partner Stock</span>
              <strong className="mt-1 block font-mono text-lg text-theme-body">
                {totalPartnerStock.toLocaleString("en-IN")} <span className="text-xs font-medium text-theme-muted">pcs</span>
              </strong>
            </div>
            <div className="min-w-0 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2">
              <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-theme-muted">Estimated MRP Value</span>
              <strong className="mt-1 block truncate font-mono text-lg text-theme-body">
                ₹{totalPartnerMrpValue.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
              </strong>
            </div>
            <button
              type="button"
              onClick={() => setActiveSubTab("receipts")}
              className="min-w-0 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:hover:bg-amber-500/20"
              title={pendingApprovalCountError ?? undefined}
            >
              <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">Awaiting Approvals</span>
              <strong className="mt-1 block font-mono text-lg text-amber-900 dark:text-amber-200">
                {pendingApprovalCount ?? "—"}
              </strong>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            <button
              type="button"
              onClick={() => openPartnerReceiving(null)}
              disabled={isReadOnly}
              className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Receive Delivery
            </button>
          </div>
        </div>
      ) : selectedPartyId !== null && activeParty &&
        (activeSubTab === "overview" || activeSubTab === "reconciliation") ? (
        <div className="space-y-4 border-b border-theme-divider pb-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <button
                type="button"
                onClick={openPartnerDirectory}
                className="mb-2 text-sm font-semibold text-blue-400 hover:text-blue-300"
              >
                ← Back to All Partners
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-2xl font-bold text-theme-body">{activeParty.name}</h3>
                <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${getPartnerDirectoryStatus(activeParty).cls}`}>
                  {getPartnerDirectoryStatus(activeParty).label}
                </span>
              </div>
              <p className="mt-1 text-sm text-theme-muted">
                {activeParty.storeCode ? `${activeParty.storeCode} · ` : ""}{getPartyCityState(activeParty)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => openPartnerReceiving(activeParty.id)}
                disabled={isReadOnly}
                className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                + Receive Delivery for This Partner
              </button>
              <button
                type="button"
                onClick={() => openPartnerSalesReport(activeParty.id)}
                disabled={isReadOnly}
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300"
              >
                Import Sales Report
              </button>
            </div>
          </div>
          <div role="tablist" aria-label="Partner detail sections" className="flex flex-wrap gap-2">
            {([
              ["overview", "Overview & KPIs"],
              ["receiving", "Receiving & Open Invoices"],
              ["stock", "Stock Breakdown"],
              ["ledger", "Ledger & Audit Log"],
            ] as const).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={partnerDetailTab === tab}
                onClick={() => selectPartnerDetailTab(tab)}
                className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                  partnerDetailTab === tab
                    ? "bg-blue-700 text-white"
                    : "border border-theme-divider bg-theme-surface-2 text-theme-body hover:bg-theme-surface-3"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4 border-b border-theme-divider pb-2 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-display text-2xl font-bold text-theme-body">
              Partner stock and deliveries
            </h3>
            <p className="mt-0.5 text-sm text-theme-muted">
              Receive deliveries, resolve differences, and view partner stock estimates.
            </p>
          </div>
          {activeSubTab !== "home" && (
            <div className="flex items-center gap-2 self-start rounded-xl border border-theme-divider bg-theme-surface-2 p-1 md:self-auto">
              <button
                type="button"
                onClick={() => {
                  setSelectedPartyId(null);
                  setActiveSubTab("home");
                }}
                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
              >
                Back to tasks
              </button>
              <button
                type="button"
                onClick={openPartnerDirectory}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeSubTab === "overview" ? "bg-blue-600 text-white shadow-sm shadow-blue-500/30" : "text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                }`}
              >
                <span>📊</span> Partner stock
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab("reconciliation")}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeSubTab === "reconciliation" ? "bg-blue-600 text-white shadow-sm shadow-blue-500/30" : "text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                }`}
              >
                <span>📑</span> Invoices &amp; receiving
                {reconData?.summary && reconData.summary.discrepancy_count > 0 && (
                  <span className="rounded-full bg-rose-500/30 px-1.5 py-0.2 text-[10px] font-bold text-rose-300">{reconData.summary.discrepancy_count}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab("receipts")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeSubTab === "receipts" ? "bg-blue-600 text-white shadow-sm shadow-blue-500/30" : "text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                }`}
              >
                Receipt approvals &amp; history
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab("salesReports")}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  activeSubTab === "salesReports" ? "bg-blue-600 text-white shadow-sm shadow-blue-500/30" : "text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                }`}
              >
                Partner sales reports
              </button>
            </div>
          )}
        </div>
      )}

      {receiptSubmissionMessage && (
        <p role="status" aria-live="polite" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {receiptSubmissionMessage}
        </p>
      )}

      {activeSubTab === "salesReports" && (
        <PSVPartnerSalesReportsPanel
          key={salesReportQueueRefresh}
          parties={psvParties}
          isManager={isManagerOrAdmin}
          onImport={() => openPartnerSalesReport(selectedPartyId)}
          onCorrect={(report) => openPartnerSalesReport(report.party_id, report)}
        />
      )}

      {salesReportDialog && (
        <PSVPartnerSalesReportWorkflow
          key={`${salesReportDialog.partyId ?? "any"}-${salesReportDialog.revisionOfReport?.report_id ?? "new"}`}
          parties={psvParties}
          initialPartyId={salesReportDialog.partyId}
          revisionOfReport={salesReportDialog.revisionOfReport}
          isReadOnly={isReadOnly}
          onClose={() => setSalesReportDialog(null)}
          onSubmitted={() => setSalesReportQueueRefresh((current) => current + 1)}
        />
      )}

      {activeSubTab === "receipts" && (
        <section className="space-y-4 rounded-xl border border-theme-divider bg-theme-surface-1 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="text-lg font-bold text-theme-body">Receipt approvals and history</h4>
              <p className="mt-1 text-sm text-theme-muted">Review complete receipts as one decision. Good units become available stock; damaged units remain recorded as rejected.</p>
            </div>
            {!isManagerOrAdmin && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-900 dark:text-amber-100">
                View-only: only a manager or administrator can approve or return a receipt.
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Receipt history filter">
            {([
              ["AWAITING_APPROVAL", "Needs review"],
              ["APPROVED", "Approved"],
              ["RETURNED", "Returned"],
            ] as const).map(([status, label]) => (
              <button
                key={status}
                type="button"
                aria-pressed={receiptQueueStatus === status}
                onClick={() => {
                  setReceiptQueueStatus(status);
                  setSelectedReceipt(null);
                }}
                className={`rounded-lg px-3 py-2 text-sm font-semibold ${
                  receiptQueueStatus === status ? "bg-blue-700 text-white" : "border border-theme-divider text-theme-body"
                }`}
              >
                {label}
              </button>
            ))}
            <button type="button" onClick={() => void fetchReceiptQueue()} className="ml-auto rounded-lg border border-theme-divider px-3 py-2 text-sm font-semibold text-theme-body">
              Refresh
            </button>
          </div>
          {receiptQueueError && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">{receiptQueueError}</p>}
          {receiptQueueLoading ? (
            <p role="status" className="py-8 text-center text-sm text-theme-muted">Loading receipts…</p>
          ) : receiptQueue.length === 0 ? (
            <p className="rounded-lg border border-dashed border-theme-divider p-8 text-center text-sm text-theme-muted">No receipts in this section.</p>
          ) : (
            <div className="grid gap-4 xl:grid-cols-[minmax(18rem,0.8fr)_minmax(0,1.5fr)]">
              <div className="space-y-2">
                {receiptQueue.map((receipt) => (
                  <button
                    key={receipt.receipt_id}
                    type="button"
                    onClick={() => {
                      setSelectedReceipt(receipt);
                      setReceiptReviewRemarks("");
                    }}
                    className={`w-full rounded-lg border p-3 text-left ${
                      selectedReceipt?.receipt_id === receipt.receipt_id
                        ? "border-blue-500 bg-blue-500/10"
                        : "border-theme-divider bg-theme-surface-2"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <strong className="font-mono text-sm text-theme-body">{receipt.receipt_number}</strong>
                      <span className="text-[10px] font-bold text-theme-muted">{receipt.status.replace(/_/g, " ")}</span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-theme-body">{receipt.party_name} · Invoice {receipt.invoice_no}</span>
                    <span className="mt-1 block text-xs text-theme-muted">
                      Expected {receipt.expected_qty} · Good {receipt.good_qty} · Damaged {receipt.damaged_qty} · Counted {receipt.counted_qty}
                    </span>
                  </button>
                ))}
              </div>
              {selectedReceipt ? (
                <article className="min-w-0 space-y-3 rounded-lg border border-theme-divider bg-theme-surface-2 p-3">
                  <header className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h5 className="font-bold text-theme-body">{selectedReceipt.receipt_number} · {selectedReceipt.party_name}</h5>
                      <p className="text-xs text-theme-muted">Invoice {selectedReceipt.invoice_no} · {new Date(selectedReceipt.submitted_at).toLocaleString("en-IN")}</p>
                    </div>
                    <span className="rounded-full bg-theme-surface-3 px-2 py-1 text-xs font-semibold text-theme-body">{selectedReceipt.status.replace(/_/g, " ")}</span>
                  </header>
                  <div className="overflow-x-auto rounded-lg border border-theme-divider">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="bg-theme-surface-3 text-theme-muted">
                        <tr>{["Item", "Expected", "Good", "Damaged", "Counted", "Short", "Excess"].map((heading) => <th key={heading} className="px-2 py-2">{heading}</th>)}</tr>
                      </thead>
                      <tbody className="divide-y divide-theme-divider">
                        {selectedReceipt.lines.map((line) => (
                          <tr key={line.invoice_line_id} className="text-theme-body">
                            <td className="px-2 py-2">{line.product_name}<span className="block font-mono text-[10px] text-theme-muted">{line.sku} · {line.color || "—"} {line.size || ""}</span></td>
                            {[line.expected_qty, line.good_qty, line.damaged_qty, line.counted_qty, line.short_qty, line.excess_qty].map((quantity, index) => (
                              <td key={`${line.invoice_line_id}-${index}`} className="px-2 py-2 font-mono">{quantity}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {selectedReceipt.review_remarks && <p className="text-sm text-theme-muted">Manager note: {selectedReceipt.review_remarks}</p>}
                  {selectedReceipt.status === "AWAITING_APPROVAL" && isManagerOrAdmin && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-theme-body">
                        Manager note <span className="font-normal text-theme-muted">(required when returning)</span>
                        <textarea value={receiptReviewRemarks} onChange={(event) => setReceiptReviewRemarks(event.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-theme-divider bg-theme-surface-1 p-2 text-sm text-theme-body" />
                      </label>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" disabled={isReviewingReceipt} onClick={() => void reviewSelectedReceipt("return")} className="rounded-lg border border-rose-500/50 px-3 py-2 text-sm font-semibold text-rose-700 disabled:opacity-50 dark:text-rose-300">Return for correction</button>
                        <button type="button" disabled={isReviewingReceipt} onClick={() => void reviewSelectedReceipt("approve")} className="rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">{isReviewingReceipt ? "Saving…" : "Approve receipt"}</button>
                      </div>
                    </div>
                  )}
                  {selectedReceipt.status === "RETURNED" && (
                    <button type="button" onClick={() => void startReceiptRevision()} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white">
                      Correct and resubmit
                    </button>
                  )}
                </article>
              ) : (
                <p className="rounded-lg border border-dashed border-theme-divider p-8 text-center text-sm text-theme-muted">Select a receipt to review its line-by-line quantities.</p>
              )}
            </div>
          )}
        </section>
      )}

      {receiveModalOpen && (
        <div className={`fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm ${receiveDisplayMode === "fullscreen" ? "p-0" : "p-2 sm:p-4"}`}>
          <div
            className={`bg-theme-surface-1 border border-theme-divider shadow-2xl overflow-hidden flex flex-col ${
              receiveDisplayMode === "fullscreen" ? "rounded-none" : "rounded-xl"
            }`}
            style={{
              width: receiveDisplayMode === "fullscreen"
                ? "100vw"
                : "min(98vw, 92rem)",
              height: receiveDisplayMode === "fullscreen"
                ? "100vh"
                : "min(94vh, 62rem)",
              minWidth: "min(20rem, 100vw)",
              minHeight: "min(18rem, 100vh)",
              maxWidth: "100vw",
              maxHeight: "100vh",
              resize: "none",
            }}
          >
            <div className="px-4 py-3 border-b border-theme-divider flex items-center justify-between gap-3 bg-theme-surface-2">
              <div>
                <h4 className="font-bold text-base text-theme-body flex items-center gap-2">
                  <span>📥</span> Receive delivery
                </h4>
                <p className="text-[11px] text-theme-muted mt-0.5">
                  {receiveForm.party_name && <>{receiveForm.party_name} · </>}
                  Invoice <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{receiveForm.invoice_no}</span>
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setReceiveDisplayMode(receiveDisplayMode === "fullscreen" ? "wide" : "fullscreen")}
                  className="rounded-md p-1.5 text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                  aria-label={receiveDisplayMode === "fullscreen" ? "Exit full screen" : "Expand receiving form"}
                  title={receiveDisplayMode === "fullscreen" ? "Exit full screen" : "Full screen"}
                >
                  {receiveDisplayMode === "fullscreen" ? "⊡" : "⛶"}
                </button>
                <button
                  type="button"
                  onClick={openReceiveInNewWindow}
                  className="rounded-md p-1.5 text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                  aria-label="Open receiving in a new window"
                  title="Open in a new window"
                >
                  ↗
                </button>
                <button
                  type="button"
                  onClick={() => setReceiveModalOpen(false)}
                  className="rounded-md p-1.5 text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                  aria-label="Close delivery receipt"
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>

            {isLoadingReceiveInvoice ? (
              <div className="flex-1 p-12 text-center text-sm text-theme-muted animate-pulse">Loading all invoice items…</div>
            ) : (
              <form onSubmit={handleReceiveSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div ref={receiveFormContentRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
                  {receiveValidationError && (
                    <section
                      role="alert"
                      aria-live="assertive"
                      className="rounded-xl border border-rose-400 bg-rose-50 p-4 text-rose-950 dark:border-rose-500/50 dark:bg-rose-950/30 dark:text-rose-100"
                    >
                      <h5 className="text-sm font-bold">
                        {receiveValidationError.includes("\n") ? "Fix these checks before continuing" : "Check this before continuing"}
                      </h5>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
                        {receiveValidationError.split(/\r?\n/).filter(Boolean).map((issue, index) => (
                          <li key={`${index}-${issue}`}>{issue}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {receiptReviewReady && (
                    <section
                      role="status"
                      aria-live="polite"
                      className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4"
                    >
                      <h5 className="text-sm font-bold text-emerald-900 dark:text-emerald-100">
                        Review this delivery before recording
                      </h5>
                      <p className="mt-1 text-sm text-theme-body">
                        Invoice expected {receiveExpectedTotal} · Due now {receiveDueNowTotal} · Good {receiveReviewTotals.accepted} · Damaged {receiveReviewTotals.rejected} · Counted {receiveCountedTotal} · Short {receiveRemainingTotal} · Excess {receiveOverageTotal}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-theme-muted">
                        The next step records these quantities against invoice {receiveForm.invoice_no}.
                      </p>
                    </section>
                  )}

                <section className="overflow-hidden rounded-2xl border border-theme-divider bg-theme-surface-2">
                  <div className="border-b border-theme-divider px-4 py-3">
                    <h5 className="text-sm font-semibold text-theme-body">Partner and document details</h5>
                    <p className="mt-0.5 text-xs text-theme-muted">Check the partner and invoice, then enter the delivery note reference before counting.</p>
                  </div>
                  <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-theme-muted">Partner / store</span>
                      <strong className="mt-1 block truncate text-sm text-theme-body">{receiveForm.party_name || "—"}</strong>
                      {receiveStoreCode && <span className="mt-0.5 block truncate text-xs text-theme-muted">ID: {receiveStoreCode}</span>}
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-theme-muted">Reference invoice</span>
                      <strong className="mt-1 block truncate font-mono text-sm text-theme-body">{receiveForm.invoice_no || "—"}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-theme-muted">Document date</span>
                      <strong className="mt-1 block text-sm text-theme-body">
                        {receiveInvoiceDate ? new Date(receiveInvoiceDate).toLocaleDateString("en-IN") : "—"}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-theme-muted">Expected units</span>
                      <strong className="mt-1 block text-sm text-theme-body">
                        {receiveExpectedTotal.toLocaleString("en-IN")} <span className="font-normal text-theme-muted">on invoice · {receiveDueNowTotal.toLocaleString("en-IN")} due now across {receiveInvoiceItems.length} lines</span>
                      </strong>
                    </div>
                    <label className="sm:col-span-2 lg:col-span-4">
                      <span className="mb-1 block text-xs font-semibold text-theme-body">
                        Delivery note / challan number <span className="font-normal text-theme-muted">(optional)</span>
                      </span>
                      <input
                        type="text"
                        value={receiveForm.receipt_reference}
                        onChange={(event) => updateReceiveForm((form) => ({ ...form, receipt_reference: event.target.value }))}
                        placeholder="Enter the number printed on the delivery note"
                        className="w-full rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2.5 text-sm text-theme-body"
                      />
                    </label>
                  </div>
                </section>

                <div className="flex justify-end">
                  <details className="w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 sm:w-auto">
                    <summary className="cursor-pointer text-sm font-semibold text-theme-body">
                      Advanced options
                    </summary>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-theme-divider pt-3">
                      <p className="w-full text-xs leading-relaxed text-theme-muted">
                        CSV is intended for prepared receiving files. Importing replaces this unsaved draft.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setReceiveMode("csv");
                          setReceiveValidationError(null);
                          setReceiptReviewReady(false);
                        }}
                        aria-pressed={receiveMode === "csv"}
                        className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                          receiveMode === "csv"
                            ? "bg-blue-600 text-white"
                            : "border border-theme-divider bg-theme-surface-1 text-theme-body hover:bg-theme-surface-3"
                        }`}
                      >
                        Import from CSV
                      </button>
                    </div>
                  </details>
                </div>

                {receiveMode === "csv" && (
                  <section className="rounded-xl border border-violet-500/30 bg-violet-950/10 p-3 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h5 className="text-xs font-semibold text-theme-body">Import receiving CSV</h5>
                        <p className="text-[10px] text-theme-muted mt-1">
                          Barcode-only: one code per row counts as one accepted unit. Add qty/quantity to count multiple units; disposition defaults to accepted. Rejected units need a reason. Items without a registered barcode need product-label confirmation and quantities.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={downloadReceiptCsvTemplate}
                          className="rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-[10px] font-semibold text-theme-body hover:bg-theme-surface-3"
                        >
                          Download CSV Template
                        </button>
                        <button
                          type="button"
                          onClick={() => csvInputRef.current?.click()}
                          className="rounded-lg bg-violet-600 px-3 py-2 text-[10px] font-semibold text-white hover:bg-violet-500"
                        >
                          Choose CSV
                        </button>
                        <input
                          ref={csvInputRef}
                          type="file"
                          accept=".csv,text/csv"
                          className="hidden"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void importReceiptCsv(file);
                          }}
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-theme-muted">
                      CSV import replaces the current draft. The template includes all invoice lines; leave barcode and qty blank for untouched barcode items. You may upload a barcode-only file, or use barcode plus qty/quantity for counted units.
                    </p>
                    {csvImportSummary && <p role="status" className="text-[11px] text-emerald-300">{csvImportSummary}</p>}
                    {csvImportError && <pre role="alert" className="whitespace-pre-wrap text-[11px] text-rose-300">{csvImportError}</pre>}
                  </section>
                )}

                <section className="sticky top-0 z-30 rounded-xl border border-slate-300 bg-white p-3 shadow-md dark:border-slate-600 dark:bg-slate-900">
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="min-w-[220px] flex-1">
                      <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Scan Barcode</span>
                      <input
                        ref={barcodeInputRef}
                        type="text"
                        inputMode="none"
                        autoComplete="off"
                        aria-label="Scan Barcode"
                        placeholder="Scan a barcode and press Enter"
                        value={barcodeInput}
                        onChange={(event) => setBarcodeInput(event.target.value)}
                        onKeyDown={handleBarcodeScan}
                        className="min-h-10 w-full rounded-md border border-slate-400 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-200 dark:border-slate-500 dark:bg-slate-950 dark:text-white"
                      />
                    </label>
                    <div>
                      <span className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">Scanned item condition</span>
                      <div role="group" aria-label="Condition of scanned item" className="flex rounded-md border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-950">
                        <button
                          type="button"
                          aria-pressed={scanDisposition === "accepted"}
                          onClick={() => setScanDisposition("accepted")}
                          className={`min-h-8 rounded px-3 text-xs font-semibold ${
                            scanDisposition === "accepted" ? "bg-emerald-700 text-white" : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          Good
                        </button>
                        <button
                          type="button"
                          aria-pressed={scanDisposition === "rejected"}
                          onClick={() => setScanDisposition("rejected")}
                          className={`min-h-8 rounded px-3 text-xs font-semibold ${
                            scanDisposition === "rejected" ? "bg-rose-700 text-white" : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          Damaged
                        </button>
                      </div>
                    </div>
                    <div role="group" aria-label="Receiving view" className="flex rounded-md border border-slate-300 bg-white p-1 dark:border-slate-600 dark:bg-slate-950">
                      {(["list", "pivot"] as const).map((view) => (
                        <button
                          key={view}
                          type="button"
                          aria-pressed={receiptViewMode === view}
                          onClick={() => setReceiptViewMode(view)}
                          className={`min-h-8 rounded px-3 text-xs font-semibold ${
                            receiptViewMode === view ? "bg-blue-700 text-white" : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          {view === "list" ? "List View" : "Size Pivot"}
                        </button>
                      ))}
                    </div>
                    <label className="flex min-h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100">
                      <input
                        type="checkbox"
                        checked={showReceiptPricing}
                        onChange={(event) => setShowReceiptPricing(event.target.checked)}
                      />
                      Show Pricing &amp; Tax (₹)
                    </label>
                    <button
                      type="button"
                      onClick={markAllReceived}
                      disabled={requireBarcodeScan || receiveInvoiceItems.length === 0}
                      title={requireBarcodeScan ? "Physical barcode scans are required by the receiving setting." : "Set all clean quantities to the remaining expected quantity."}
                      className="min-h-10 rounded-md bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      ✓ Mark All Received
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptLineDrafts(Object.fromEntries(receiveInvoiceItems.map((item) => [
                          item.invoice_line_id,
                          emptyReceiptDraft(),
                        ])));
                        setReceiveValidationError(null);
                        setReceiptReviewReady(false);
                      }}
                      disabled={receiveInvoiceItems.length === 0}
                      title="Clear draft counts only; this does not create physical scan evidence."
                      className="min-h-10 rounded-md border border-slate-400 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
                    >
                      Reset Draft Quantities
                    </button>
                  </div>
                  {requireBarcodeScan && (
                    <p className="mt-2 text-xs font-medium text-amber-800 dark:text-amber-200">
                      Physical barcode scans are required for registered items. Items without a barcode need an exact item-code confirmation.
                    </p>
                  )}
                  {barcodeScanError && <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{barcodeScanError}</p>}
                </section>

                <section className="space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h5 className="text-base font-semibold text-theme-body">Invoice item grid</h5>
                      <p className="mt-1 text-sm text-theme-muted">
                        One row per invoice item, colour and size. Record good and damaged units separately.
                      </p>
                    </div>
                    <label className="min-w-[240px] flex-1 sm:max-w-sm">
                      <span className="sr-only">Search invoice items</span>
                      <input
                        type="search"
                        value={receiptLineSearch}
                        onChange={(event) => setReceiptLineSearch(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.preventDefault();
                        }}
                        placeholder="Search item, code, colour or size"
                        aria-label="Search invoice items"
                        className="w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2.5 text-sm text-theme-body placeholder:text-theme-muted focus:border-blue-500 focus:outline-none"
                      />
                    </label>
                  </div>
                  {visibleReceiveInvoiceItems.length !== receiveInvoiceItems.length && (
                    <p role="status" className="rounded-lg border border-amber-400/40 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                      Showing {visibleReceiveInvoiceItems.length} of {receiveInvoiceItems.length} invoice lines. Hidden lines remain in this receipt and are included in totals.
                    </p>
                  )}

                  {receiptViewMode === "pivot" ? (
                    <div className="space-y-3">
                      <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900">
                        <table className="w-full min-w-max text-left text-sm">
                          <thead className="bg-slate-100 dark:bg-slate-800">
                            <tr className="border-b border-slate-300 dark:border-slate-600">
                              <th scope="col" className="sticky left-0 z-10 min-w-56 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">Article / Color</th>
                              {receiveSizeGrid.sizes.map(({ key, label }) => (
                                <th key={key} scope="col" className="min-w-24 px-3 py-2 text-center text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                            {receiveSizeGrid.groups.map((group) => (
                              <tr key={group.key}>
                                <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left dark:bg-slate-900">
                                  <button
                                    type="button"
                                    onClick={() => setActiveBarcodeGroupKey(group.key)}
                                    className="font-mono text-xs font-bold text-blue-800 underline decoration-dotted underline-offset-2 dark:text-blue-200"
                                  >
                                    {group.styleCode || group.productName}
                                  </button>
                                  <span className="mt-1 block text-xs font-normal text-slate-600 dark:text-slate-300">
                                    {group.productName} · {group.color || "No color"}
                                  </span>
                                </th>
                                {receiveSizeGrid.sizes.map(({ key, label }) => {
                                  const lines = group.itemsBySize.get(key) ?? [];
                                  if (!lines.length) {
                                    return <td key={key} className="px-3 py-2 text-center text-slate-300 dark:text-slate-700">—</td>;
                                  }
                                  const expected = lines.reduce((sum, line) => sum + getRemainingQty(line), 0);
                                  const received = lines.reduce((sum, line) => sum + getLineQuantity(getReceiptDraft(line), "accepted"), 0);
                                  const damaged = lines.reduce((sum, line) => sum + getLineQuantity(getReceiptDraft(line), "rejected"), 0);
                                  const status = getPsvReceiptStatus(expected, received, damaged);
                                  return (
                                    <td key={key} className="border-l border-slate-200 p-1 dark:border-slate-700">
                                      <button
                                        type="button"
                                        aria-label={`${group.styleCode || group.productName}, ${group.color || "no color"}, size ${label}: ${received} received of ${expected}, ${damaged} damaged`}
                                        aria-pressed={activePivotCell?.groupKey === group.key && activePivotCell.sizeKey === key}
                                        onClick={() => setActivePivotCell({ groupKey: group.key, sizeKey: key })}
                                        className={`min-h-12 w-full rounded-md border px-2 py-1 text-center font-mono text-xs font-semibold ${
                                          status === "OK"
                                            ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                                            : status === "Damaged"
                                              ? "border-rose-300 bg-rose-50 text-rose-900"
                                              : status === "Extra"
                                                ? "border-violet-300 bg-violet-50 text-violet-900"
                                                : "border-amber-300 bg-amber-50 text-amber-900"
                                        }`}
                                      >
                                        <span className="block">{received}/{expected}</span>
                                        {damaged > 0 && <span className="block text-[10px]">{damaged} damaged</span>}
                                      </button>
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                            {receiveSizeGrid.groups.length === 0 && (
                              <tr><td colSpan={Math.max(1, receiveSizeGrid.sizes.length + 1)} className="px-3 py-8 text-center text-sm text-slate-500">No invoice items match this search.</td></tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      {activePivotCell && (() => {
                        const group = receiveSizeGrid.groups.find((entry) => entry.key === activePivotCell.groupKey);
                        const lines = group?.itemsBySize.get(activePivotCell.sizeKey) ?? [];
                        if (!group || !lines.length) return null;
                        const sizeLabel = receiveSizeGrid.sizes.find(({ key }) => key === activePivotCell.sizeKey)?.label ?? activePivotCell.sizeKey;
                        return (
                          <section role="dialog" aria-label={`${group.styleCode || group.productName} size ${sizeLabel} quantities`} className="rounded-lg border border-blue-300 bg-blue-50 p-3 dark:border-blue-700 dark:bg-blue-950/40">
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <h6 className="text-sm font-bold text-slate-900 dark:text-white">
                                {group.styleCode || group.productName} · {group.color || "No color"} · Size {sizeLabel}
                              </h6>
                              <button type="button" onClick={() => setActivePivotCell(null)} aria-label="Close size details" className="rounded px-2 py-1 text-sm text-slate-600 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800">✕</button>
                            </div>
                            {lines.map((line, index) => {
                              const draft = getReceiptDraft(line);
                              const accepted = getLineQuantity(draft, "accepted");
                              const damaged = getLineQuantity(draft, "rejected");
                              const expected = getRemainingQty(line);
                              const editable = (!requireBarcodeScan || !(line.barcodes ?? []).length) &&
                                (draft.barcodePrefillConfirmed || draft.scans.length === 0);
                              return (
                                <div key={line.invoice_line_id} className="grid gap-2 border-t border-blue-200 py-2 first:border-t-0 sm:grid-cols-[minmax(10rem,1fr)_6rem_6rem_minmax(12rem,1fr)] sm:items-center dark:border-blue-800">
                                  <span className="min-w-0 truncate text-xs font-semibold text-slate-800 dark:text-slate-100" title={line.sku}>
                                    {line.sku}{lines.length > 1 ? ` · line ${index + 1}` : ""} <span className="font-normal text-slate-500">Expected {line.document_qty} · Due now {expected}</span>
                                  </span>
                                  <label className="text-xs text-slate-700 dark:text-slate-200">
                                    Good
                                    <input
                                      data-receipt-grid-cell="true"
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={accepted}
                                      disabled={!editable || (draft.scans.length > 0 && !draft.barcodePrefillConfirmed)}
                                      onKeyDown={handleReceiptGridNavigation}
                                      onChange={(event) => updateReceiptDraft(line.invoice_line_id, (current) => ({ ...current, received_qty: Math.max(0, Number(event.target.value) || 0) }))}
                                      className="mt-1 block min-h-9 w-full rounded border border-slate-400 bg-white px-2 text-right font-mono text-sm text-slate-900 disabled:opacity-60 dark:bg-slate-950 dark:text-white"
                                    />
                                  </label>
                                  <label className="text-xs text-slate-700 dark:text-slate-200">
                                    Damaged
                                    <input
                                      data-receipt-grid-cell="true"
                                      type="number"
                                      min="0"
                                      step="1"
                                      value={damaged}
                                      disabled={!editable || (draft.scans.length > 0 && !draft.barcodePrefillConfirmed)}
                                      onKeyDown={handleReceiptGridNavigation}
                                      onChange={(event) => updateReceiptDraft(line.invoice_line_id, (current) => ({ ...current, rejected_qty: Math.max(0, Number(event.target.value) || 0) }))}
                                      className="mt-1 block min-h-9 w-full rounded border border-rose-400 bg-white px-2 text-right font-mono text-sm text-rose-900 disabled:opacity-60 dark:bg-slate-950 dark:text-rose-200"
                                    />
                                  </label>
                                  <p className="text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:col-span-4">
                                    Counted {accepted + damaged} · Short {Math.max(0, expected - accepted - damaged)} · Excess {Math.max(0, accepted + damaged - expected)}
                                  </p>
                                  <div className="flex flex-wrap gap-1">
                                    {[
                                      { label: "Missing / Short", reason: "Short / missing delivery" },
                                      { label: "Damaged / Torn", reason: "Packaging Torn / Crushed" },
                                      { label: "Wrong Size / Color", reason: "Wrong Size / Color Variant Delivered" },
                                    ].map(({ label, reason }) => (
                                      <button
                                        key={label}
                                        type="button"
                                        disabled={!editable}
                                        onClick={() => {
                                          if (label === "Missing / Short") {
                                            updateReceiptDraft(line.invoice_line_id, (current) => ({
                                              ...current,
                                              received_qty: Math.max(0, expected - getLineQuantity(current, "rejected") - 1),
                                            }));
                                            updateReceiveForm((form) => ({
                                              ...form,
                                              remarks: form.remarks || "Short / missing items noted during receiving.",
                                            }));
                                          } else {
                                            updateReceiptDraft(line.invoice_line_id, (current) => {
                                              const newRejected = Math.max(1, getLineQuantity(current, "rejected"));
                                              return {
                                                ...current,
                                                received_qty: Math.max(0, expected - newRejected),
                                                rejected_qty: newRejected,
                                                rejection_reason: reason,
                                              };
                                            });
                                          }
                                        }}
                                        className="rounded-full border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                                      >
                                        {label}
                                      </button>
                                    ))}
                                    {damaged > 0 && (
                                      <select
                                        value={draft.rejection_reason}
                                        aria-label={`Reason for damaged ${line.sku}`}
                                        onChange={(event) => updateReceiptDraft(line.invoice_line_id, (current) => ({ ...current, rejection_reason: event.target.value }))}
                                        className="min-h-8 rounded border border-slate-400 bg-white px-2 text-xs text-slate-900 dark:bg-slate-950 dark:text-white"
                                      >
                                        <option value="">Choose damage reason</option>
                                        <option value="Packaging Torn / Crushed">Damaged / torn</option>
                                        <option value="Fabric Stained / Soiled">Stained / soiled</option>
                                        <option value="Stitching / Button Defect">Manufacturing defect</option>
                                        <option value="Wrong Size / Color Variant Delivered">Wrong size / color</option>
                                        <option value="Other / Audit Hold">Other</option>
                                      </select>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </section>
                        );
                      })()}
                    </div>
                  ) : (
                  <div className="overflow-x-auto rounded-xl border border-theme-divider bg-theme-surface-1">
                    <table className="w-full min-w-[1320px] text-left text-sm">
                      <thead className="bg-theme-surface-2">
                        <tr className="border-b border-theme-divider">
                          <th scope="col" className="w-12 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">#</th>
                          <th scope="col" className="min-w-32 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Article Code</th>
                          <th scope="col" className="min-w-48 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Article Name</th>
                          <th scope="col" className="min-w-28 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Color</th>
                          <th scope="col" className="min-w-20 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Size</th>
                          <th scope="col" className="min-w-36 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Barcode</th>
                          <th scope="col" className="min-w-24 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">Expected</th>
                          <th scope="col" className="min-w-24 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">Good</th>
                          <th scope="col" className="min-w-24 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">Damaged</th>
                          <th scope="col" className="min-w-48 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Reason / Action</th>
                          <th scope="col" className="min-w-32 px-3 py-3 text-xs font-semibold uppercase text-theme-muted">Status</th>
                          {showReceiptPricing && (
                            <>
                              <th scope="col" className="min-w-28 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">Invoice Price (₹)</th>
                              <th scope="col" className="min-w-20 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">GST %</th>
                              <th scope="col" className="min-w-28 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">Tax Amt (₹)</th>
                              <th scope="col" className="min-w-32 px-3 py-3 text-right text-xs font-semibold uppercase text-theme-muted">Line Total (₹)</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-theme-divider/60">
                        {visibleReceiveInvoiceItems.length === 0 ? (
                          <tr>
                            <td colSpan={11 + (showReceiptPricing ? 4 : 0)} className="px-3 py-8 text-center text-sm text-theme-muted">
                              No invoice items match this search. Clear the search to see all items.
                            </td>
                          </tr>
                        ) : visibleReceiveInvoiceItems.map((item, index) => {
                          const draft = getReceiptDraft(item);
                          const acceptedQty = getLineQuantity(draft, "accepted");
                          const rejectedQty = getLineQuantity(draft, "rejected");
                          const hasQuantity = acceptedQty + rejectedQty > 0;
                          const hasRegisteredBarcode = (item.barcodes ?? []).length > 0;
                          const prefillMatches = draft.barcodePrefillConfirmed &&
                            (item.barcodes ?? []).some((barcode) =>
                              barcode.trim().toUpperCase() === draft.prefilledBarcode.trim().toUpperCase()
                            );
                          const manualSkuMatches = draft.sku_confirmation.trim().toUpperCase() === item.sku.trim().toUpperCase();
                          const itemCheckStatus = hasRegisteredBarcode
                            ? prefillMatches
                              ? "Code confirmed, not scanned"
                              : draft.scans.length > 0
                                ? `${draft.scans.length} scanned`
                                : "Scan barcode"
                            : hasQuantity
                              ? manualSkuMatches ? "Item code confirmed" : "Confirm item code"
                              : "Enter quantities";
                          const quantityStatus = getPsvReceiptStatus(getRemainingQty(item), acceptedQty, rejectedQty);
                          const canEditBarcodeCounts = !requireBarcodeScan &&
                            (draft.barcodePrefillConfirmed || draft.scans.length === 0);
                          const financials = getReceiptFinancials(item);
                          const groupKey = getPsvReceiptGroupKey(item);

                          return (
                            <tr
                              key={item.invoice_line_id}
                              className={`align-top transition-colors ${
                                lastScannedLineId === item.invoice_line_id
                                  ? "bg-emerald-100 ring-2 ring-inset ring-emerald-500"
                                  : "hover:bg-theme-surface-2/50"
                              }`}
                            >
                              <td className="px-3 py-3 font-mono text-theme-muted">{index + 1}</td>
                              <th scope="row" className="px-3 py-3 text-left">
                                <button
                                  type="button"
                                  onClick={() => setActiveBarcodeGroupKey(groupKey)}
                                  className="rounded bg-blue-50 px-2 py-1 font-mono text-xs font-bold text-blue-800 underline decoration-dotted underline-offset-2 dark:bg-blue-950/40 dark:text-blue-200"
                                  aria-label={`Open barcode and size details for ${item.style_code || item.sku}`}
                                >
                                  {item.style_code || item.sku}
                                </button>
                              </th>
                              <td className="px-3 py-3 font-semibold text-theme-body">{getPsvItemDisplayName(item)}</td>
                              <td className="px-3 py-3 text-theme-body">{item.color || "—"}</td>
                              <td className="px-3 py-3 text-theme-body">{item.size || "—"}</td>
                              <td className="px-3 py-3">
                                <button
                                  type="button"
                                  onClick={() => setActiveBarcodeGroupKey(groupKey)}
                                  className="max-w-40 truncate font-mono text-xs text-blue-700 underline decoration-dotted underline-offset-2 dark:text-blue-300"
                                  aria-label={`Open barcode details for ${item.style_code || item.sku}`}
                                  title={(item.barcodes ?? []).join(", ") || "No registered barcode"}
                                >
                                  {(item.barcodes ?? [])[0] || "No barcode"}
                                  {(item.barcodes ?? []).length > 1 ? ` +${(item.barcodes ?? []).length - 1}` : ""}
                                </button>
                              </td>
                              <td className="px-3 py-3 text-right font-mono font-semibold text-theme-body">
                                {item.document_qty}
                                <span className="mt-1 block text-[10px] font-sans font-normal text-theme-muted">Due now {getRemainingQty(item)}</span>
                              </td>
                              <td className="px-3 py-3 text-right">
                                {hasRegisteredBarcode && !canEditBarcodeCounts ? (
                                  <output aria-label={`Good quantity for ${item.sku}`} className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                                    {acceptedQty}
                                  </output>
                                ) : (
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={draft.received_qty}
                                    data-receipt-grid-cell="true"
                                    onKeyDown={handleReceiptGridNavigation}
                                    onChange={(event) => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                      ...current,
                                      received_qty: Math.max(0, Number(event.target.value) || 0),
                                    }))}
                                    aria-label={`Good quantity for ${item.sku}`}
                                    className="min-h-10 w-20 rounded-md border border-emerald-500/30 bg-theme-surface-1 px-2 text-right font-mono text-base font-semibold text-emerald-800 dark:text-emerald-300"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-3 text-right">
                                {hasRegisteredBarcode && !canEditBarcodeCounts ? (
                                  <output aria-label={`Damaged quantity for ${item.sku}`} className="font-mono font-semibold text-rose-700 dark:text-rose-300">
                                    {rejectedQty}
                                  </output>
                                ) : (
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={draft.rejected_qty}
                                    data-receipt-grid-cell="true"
                                    onKeyDown={handleReceiptGridNavigation}
                                    onChange={(event) => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                      ...current,
                                      rejected_qty: Math.max(0, Number(event.target.value) || 0),
                                    }))}
                                    aria-label={`Damaged quantity for ${item.sku}`}
                                    className="min-h-10 w-20 rounded-md border border-rose-500/30 bg-theme-surface-1 px-2 text-right font-mono text-base font-semibold text-rose-800 dark:text-rose-300"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-3">
                                {rejectedQty > 0 ? (
                                  <select
                                    value={draft.rejection_reason}
                                    onChange={(event) => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                      ...current,
                                      rejection_reason: event.target.value,
                                    }))}
                                    aria-label={`Reason for damaged ${item.sku}`}
                                    className="min-h-10 w-full rounded-md border border-theme-divider bg-theme-surface-1 px-2 text-sm text-theme-body"
                                    required
                                  >
                                    <option value="">Choose a reason</option>
                                    <option value="Packaging Torn / Crushed">Transit damage</option>
                                    <option value="Fabric Stained / Soiled">Fabric stained / soiled</option>
                                    <option value="Stitching / Button Defect">Manufacturing defect</option>
                                    <option value="Barcode Label Missing / Unreadable">Barcode label issue</option>
                                    <option value="Wrong Size / Color Variant Delivered">Wrong size / colour</option>
                                    <option value="Other / Audit Hold">Other</option>
                                  </select>
                                ) : (
                                  <span className="text-theme-muted">—</span>
                                )}
                              </td>
                              <td className="px-3 py-3">
                                <span className={`mb-1 inline-flex rounded-full px-2 py-1 text-xs font-bold ${
                                  quantityStatus === "OK"
                                    ? "bg-emerald-100 text-emerald-900"
                                    : quantityStatus === "Damaged"
                                      ? "bg-rose-100 text-rose-900"
                                      : quantityStatus === "Extra"
                                        ? "bg-violet-100 text-violet-900"
                                        : "bg-amber-100 text-amber-900"
                                }`}>
                                  {quantityStatus}
                                </span>
                                <span className="mb-1 block text-[10px] text-theme-muted">
                                  Counted {acceptedQty + rejectedQty} · Short {Math.max(0, getRemainingQty(item) - acceptedQty - rejectedQty)} · Excess {Math.max(0, acceptedQty + rejectedQty - getRemainingQty(item))}
                                </span>
                                {hasRegisteredBarcode ? (
                                  <div className="space-y-1">
                                    <span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${
                                      prefillMatches || draft.scans.length > 0
                                        ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                                        : "bg-blue-500/10 text-blue-800 dark:text-blue-200"
                                    }`}>
                                      {itemCheckStatus}
                                    </span>
                                    {!prefillMatches && draft.scans.length === 0 && (
                                      <span className="block text-xs text-theme-muted">Use the scanner above</span>
                                    )}
                                  </div>
                                ) : hasQuantity || draft.sku_confirmation ? (
                                  <div className="space-y-1">
                                    <span className={`block text-xs font-semibold ${
                                      manualSkuMatches ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"
                                    }`}>
                                      {itemCheckStatus}
                                    </span>
                                    <input
                                      type="text"
                                      value={draft.sku_confirmation}
                                      data-receipt-grid-cell="true"
                                      onKeyDown={handleReceiptGridNavigation}
                                      onChange={(event) => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                        ...current,
                                        sku_confirmation: event.target.value,
                                      }))}
                                      placeholder="Type item code"
                                      aria-label={`Confirm item code for ${item.sku}`}
                                      autoComplete="off"
                                      autoCapitalize="characters"
                                      spellCheck={false}
                                      className="min-h-9 w-full rounded-md border border-theme-divider bg-theme-surface-1 px-2 font-mono text-sm text-theme-body"
                                    />
                                  </div>
                                ) : (
                                  <span className="text-xs text-theme-muted">{itemCheckStatus}</span>
                                )}
                              </td>
                              {showReceiptPricing && (
                                <>
                                  <td className="px-3 py-3 text-right font-mono text-xs text-theme-body">{formatInr(financials.unitPrice)}</td>
                                  <td className="px-3 py-3 text-right font-mono text-xs text-theme-body">{financials.gstRate.toFixed(2)}%</td>
                                  <td className="px-3 py-3 text-right font-mono text-xs text-theme-body">{formatInr(financials.tax)}</td>
                                  <td className="px-3 py-3 text-right font-mono text-xs text-theme-body">{formatInr(financials.total)}</td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  )}
                </section>

                <details className="rounded-xl border border-theme-divider bg-theme-surface-2 px-3 py-2">
                  <summary className="cursor-pointer text-sm font-semibold text-theme-body">
                  More barcode details (optional)
                  </summary>
                  <p className="mt-2 text-xs text-theme-muted">
                  Use these tools only if you need to inspect barcode choices, add scan entries, change columns, or correct counts after checking the goods.
                  </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-theme-divider pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      const rowId = `extra-scan-${additionalScanRowSequence.current++}`;
                      setAdditionalScanRows((rows) => [...rows, rowId]);
                      setAdditionalScanValues((values) => ({ ...values, [rowId]: "" }));
                      setReceiveMode("prefill");
                      setReceiveValidationError(null);
                      setReceiptReviewReady(false);
                    }}
                    className="min-h-9 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2 text-xs font-semibold text-theme-body hover:bg-theme-surface-3"
                  >
                    Add scan entry
                  </button>
                  <button
                    type="button"
                    onClick={prefillRemainingQuantities}
                    aria-label="Set remaining quantities to invoice quantities after physically checking the items"
                    title="Only use after physically checking every remaining item. This does not count as a barcode scan."
                    className="min-h-9 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2 text-xs font-semibold text-theme-body hover:bg-theme-surface-3"
                  >
                    Set remaining to expected (after check)
                  </button>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowReceiptColumnsMenu((show) => !show)}
                      aria-expanded={showReceiptColumnsMenu}
                      className="min-h-9 rounded-lg border border-theme-divider bg-theme-surface-1 px-3 py-2 text-xs font-semibold text-theme-body hover:bg-theme-surface-3"
                    >
                      Choose detail columns
                    </button>
                    {showReceiptColumnsMenu && (
                      <div className="absolute right-0 top-full z-20 mt-1 min-w-44 rounded-lg border border-theme-divider bg-theme-surface-1 p-2 shadow-xl">
                        {receiptColumnOptions.map(({ key, label }) => (
                          <label key={key} className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm text-theme-body hover:bg-theme-surface-2">
                            <input
                              type="checkbox"
                              checked={receiptColumnVisibility[key]}
                              onChange={(event) => setReceiptColumnVisibility((visibility) => ({
                                ...visibility,
                                [key]: event.target.checked,
                              }))}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-3 overflow-x-auto rounded-xl border border-theme-divider bg-theme-surface-1">
                  <table className="w-full min-w-[1040px] text-left text-[11px]">
                    <thead className="bg-theme-surface-2">
                      <tr className="border-b border-theme-divider">
                        <th scope="col" className="px-2 py-1.5 text-[10px] uppercase text-theme-muted">#</th>
                        <th scope="col" className="px-2 py-1.5 text-[10px] font-semibold text-theme-muted">Item check</th>
                        {receiptColumnVisibility.article && <th scope="col" className="px-2 py-1.5 text-[10px] font-semibold text-theme-muted">Product</th>}
                        {receiptColumnVisibility.color && <th scope="col" className="px-2 py-1.5 text-[10px] font-semibold text-theme-muted">Color</th>}
                        {receiptColumnVisibility.size && <th scope="col" className="px-2 py-1.5 text-[10px] font-semibold text-theme-muted">Size</th>}
                        <th scope="col" className="px-2 py-1.5 text-right text-[10px] font-semibold text-theme-muted">Expected</th>
                        {receiptColumnVisibility.scanned && <th scope="col" className="px-2 py-1.5 text-right text-[10px] font-semibold text-theme-muted">Scanned</th>}
                        <th scope="col" className="px-2 py-1.5 text-right text-[10px] font-semibold text-theme-muted">Accepted</th>
                        {receiptColumnVisibility.rejected && <th scope="col" className="px-2 py-1.5 text-right text-[10px] font-semibold text-theme-muted">Rejected</th>}
                        {receiptColumnVisibility.reason && <th scope="col" className="px-2 py-1.5 text-[10px] font-semibold text-theme-muted">Reason</th>}
                        {receiptColumnVisibility.verification && <th scope="col" className="px-2 py-1.5 text-[10px] font-semibold text-theme-muted">Status</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/50">
                      {visibleReceiveInvoiceItems.length === 0 ? (
                        <tr>
                          <td colSpan={receiptTableColumnCount} className="px-3 py-6 text-center text-sm text-theme-muted">
                            No invoice lines match that search. Clear the search to see all lines.
                          </td>
                        </tr>
                      ) : visibleReceiveInvoiceItems.map((item) => {
                        const draft = getReceiptDraft(item);
                        const barcodes = item.barcodes ?? [];
                        const acceptedQty = getLineQuantity(draft, "accepted");
                        const rejectedQty = getLineQuantity(draft, "rejected");
                        const barcodeCounts = getScannedCounts(draft);
                        const scannedAcceptedQty = draft.scans.filter((scan) => scan.disposition === "accepted").length;
                        const scannedRejectedQty = draft.scans.filter((scan) => scan.disposition === "rejected").length;
                        const prefillMatches = draft.barcodePrefillConfirmed && barcodes.some(
                          (barcode) => barcode.trim().toUpperCase() === draft.prefilledBarcode.trim().toUpperCase()
                        );
                        const verificationMatches = barcodes.length > 0
                          ? prefillMatches || (
                            draft.scans.length > 0 &&
                            draft.received_qty === scannedAcceptedQty &&
                            draft.rejected_qty === scannedRejectedQty
                          )
                          : draft.sku_confirmation.trim().toUpperCase() === item.sku.trim().toUpperCase();
                        return (
                          <tr key={item.invoice_line_id} className="align-middle">
                            <td className="px-2 py-1.5">
                              <span className="font-mono text-theme-muted">{receiveInvoiceItems.indexOf(item) + 1}</span>
                            </td>
                            <td className="px-2 py-1.5">
                              {barcodes.length > 0 ? (
                                <div className="min-w-32 space-y-1">
                                  <input
                                    type="text"
                                    inputMode="none"
                                    autoComplete="off"
                                    value={barcodeEntryValues[item.invoice_line_id] ?? ""}
                                    onChange={(event) => {
                                      setBarcodeEntryValues((values) => ({
                                        ...values,
                                        [item.invoice_line_id]: event.target.value,
                                      }));
                                      setBarcodeEntryErrors((errors) => ({
                                        ...errors,
                                        [item.invoice_line_id]: "",
                                      }));
                                    }}
                                    onKeyDown={(event) => handleLineBarcodeScan(event, item)}
                                    placeholder={draft.barcodePrefillConfirmed ? "Clear prefill to scan" : "Scan / Enter"}
                                    aria-label={`Scan barcode for ${getPsvItemDisplayName(item)}`}
                                    disabled={draft.barcodePrefillConfirmed}
                                    className="w-full rounded-md border border-theme-divider bg-theme-surface-2 px-2 py-1.5 font-mono text-[10px] text-theme-body focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                  />
                                  {barcodeEntryErrors[item.invoice_line_id] && (
                                    <span role="alert" className="block text-xs text-rose-700 dark:text-rose-300">
                                      {barcodeEntryErrors[item.invoice_line_id]}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedBarcodeLineIds((expanded) => ({
                                      ...expanded,
                                      [item.invoice_line_id]: !expanded[item.invoice_line_id],
                                    }))}
                                    aria-expanded={Boolean(expandedBarcodeLineIds[item.invoice_line_id])}
                                    className="block text-xs text-blue-700 underline underline-offset-2 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-200"
                                  >
                                    {expandedBarcodeLineIds[item.invoice_line_id]
                                      ? "Hide codes"
                                      : barcodes.length === 1 ? "View barcode" : "View barcode choices"}
                                  </button>
                                  <select
                                    value={draft.prefilledBarcode}
                                    disabled={draft.scans.length > 0}
                                    onChange={(event) => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                      ...current,
                                      prefilledBarcode: event.target.value,
                                      barcodePrefillConfirmed: false,
                                    }))}
                                    aria-label={`Choose barcode to prefill for ${getPsvItemDisplayName(item)}`}
                                    className="w-full rounded-md border border-theme-divider bg-theme-surface-2 px-2 py-1.5 font-mono text-[9px] text-theme-body disabled:opacity-50"
                                  >
                                    {barcodes.map((barcode, index) => (
                                      <option key={`${item.invoice_line_id}-prefill-${index}`} value={barcode}>
                                        {barcode}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    disabled={draft.scans.length > 0}
                                    onClick={() => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                      ...current,
                                      barcodePrefillConfirmed: !current.barcodePrefillConfirmed,
                                    }))}
                                    className={`rounded px-2 py-1 text-[9px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                                      draft.barcodePrefillConfirmed
                                        ? "border border-amber-500/30 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300"
                                        : "border border-blue-500/30 text-blue-800 hover:bg-blue-500/10 dark:text-blue-300"
                                    }`}
                                  >
                                    {draft.barcodePrefillConfirmed ? "Clear prefill" : "Confirm barcode prefill"}
                                  </button>
                                  {draft.barcodePrefillConfirmed && (
                                    <span className="block rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-900 dark:text-amber-200">
                                      Confirmed, not physically scanned
                                    </span>
                                  )}
                                  {expandedBarcodeLineIds[item.invoice_line_id] && (
                                    <div className="max-h-24 overflow-y-auto rounded border border-theme-divider bg-theme-surface-2 p-2">
                                      <div className="mb-1 text-[9px] text-theme-muted">
                                        Alternative registered codes for this item; select the code shown on the goods.
                                      </div>
                                      {barcodes.map((barcode, index) => {
                                        const normalizedBarcode = barcode.trim().toUpperCase();
                                        const scannedCount = barcodeCounts[normalizedBarcode] ?? 0;
                                        return (
                                          <div
                                            key={`${item.invoice_line_id}-${barcode}-${index}`}
                                            className="flex items-center justify-between gap-2 font-mono text-[10px] text-theme-body"
                                          >
                                            <span>{barcode}</span>
                                            {scannedCount > 0 && (
                                              <span className="shrink-0 text-emerald-700 dark:text-emerald-300">{scannedCount} scanned</span>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                  {draft.scans.length > 0 ? (
                                    <div className="max-w-[360px] space-y-1">
                                      {Object.entries(barcodeCounts).map(([barcode, count], index) => (
                                        <div key={`${item.invoice_line_id}-${index}`} className="flex items-center justify-between gap-2">
                                          <span className="text-[10px] text-theme-body">Barcode scan {index + 1} × {count}</span>
                                          <button
                                            type="button"
                                            onClick={() => undoInvoiceBarcodeScan(item, barcode)}
                                            className="rounded border border-rose-500/30 px-2 py-1 text-[10px] text-rose-700 hover:bg-rose-500/10 dark:text-rose-300"
                                            aria-label={`Undo one barcode scan for ${getPsvItemDisplayName(item)}`}
                                          >
                                            Undo one
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  ) : draft.barcodePrefillConfirmed ? (
                                    <span className="block text-[10px] text-amber-900 dark:text-amber-200">
                                      {draft.prefilledBarcode} × {acceptedQty + rejectedQty} · prefilled, not scanned
                                    </span>
                                  ) : (
                                    <span className="block text-[10px] text-theme-muted">No units scanned or prefilled</span>
                                  )}
                                  {draft.hasScanCorrection && (
                                    <input
                                      type="text"
                                      value={draft.scanCorrectionReason}
                                      onChange={(event) => updateReceiptDraft(item.invoice_line_id, (current) => ({
                                        ...current,
                                        scanCorrectionReason: event.target.value,
                                      }))}
                                      placeholder="Reason for undoing a scan (required)"
                                      maxLength={250}
                                      className="mt-1 w-full rounded border border-amber-500/30 bg-theme-surface-2 px-2 py-1 text-[10px] text-theme-body"
                                    />
                                  )}
                                </div>
                              ) : (
                                <div className="min-w-32 text-xs">
                                  <span className={verificationMatches
                                    ? "font-semibold text-emerald-800 dark:text-emerald-300"
                                    : "text-theme-muted"}>
                                    {verificationMatches ? "Item label confirmed in grid" : "Confirm item label in grid"}
                                  </span>
                                </div>
                              )}
                            </td>
                            {receiptColumnVisibility.article && (
                              <td className="px-2 py-1.5 font-mono text-[11px] text-theme-body">
                                {item.style_code && item.style_code.trim().toUpperCase() !== item.sku.trim().toUpperCase()
                                  ? item.style_code
                                  : getPsvItemDisplayName(item)}
                              </td>
                            )}
                            {receiptColumnVisibility.color && <td className="px-2 py-1.5 text-[11px] text-theme-body">{item.color || "—"}</td>}
                            {receiptColumnVisibility.size && <td className="px-2 py-1.5 text-[11px] text-theme-body">{item.size || "—"}</td>}
                            <td className="px-2 py-1.5 text-right font-mono text-xs text-theme-body">{getRemainingQty(item)}</td>
                            {receiptColumnVisibility.scanned && (
                              <td className={`px-2 py-1.5 text-right font-mono font-semibold ${draft.barcodePrefillConfirmed ? "text-amber-800 dark:text-amber-300" : "text-blue-800 dark:text-blue-300"}`}>
                                {barcodes.length > 0
                                  ? draft.scans.length > 0 ? draft.scans.length : draft.barcodePrefillConfirmed ? `${acceptedQty + rejectedQty} pref.` : "—"
                                  : "—"}
                              </td>
                            )}
                            <td className="px-2 py-1.5 text-right font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                              {acceptedQty}
                            </td>
                            {receiptColumnVisibility.rejected && (
                              <td className="px-2 py-1.5 text-right font-mono text-rose-800 dark:text-rose-300">
                                {rejectedQty}
                              </td>
                            )}
                            {receiptColumnVisibility.reason && (
                              <td className="px-2 py-1.5">
                                {rejectedQty > 0
                                  ? <span className="text-[10px] text-theme-body">{draft.rejection_reason || "Reason required in grid"}</span>
                                  : <span className="text-theme-muted">—</span>}
                              </td>
                            )}
                            {receiptColumnVisibility.verification && (
                              <td className="px-2 py-1.5">
                                {barcodes.length > 0 ? (
                                  <span className={`inline-flex items-center gap-1 text-xs font-semibold ${verificationMatches ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"}`}>
                                    <span>{verificationMatches ? "✓" : "!"}</span>
                                    <span>
                                      {prefillMatches
                                        ? "Prefilled · not scanned"
                                        : verificationMatches ? "Scanned" : draft.scans.length ? "Check counts" : "Barcode required"}
                                    </span>
                                  </span>
                                ) : (
                                  <span className={`inline-flex items-center gap-1 text-xs font-semibold ${verificationMatches ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300"}`}>
                                    <span>{verificationMatches ? "✓" : "!"}</span>
                                    <span>{verificationMatches ? "Label verified" : "Label check required"}</span>
                                  </span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {additionalScanRows.map((rowId) => (
                        <tr key={rowId} className="bg-blue-500/5">
                          <td className="px-2 py-1.5 text-[10px] text-theme-muted">+</td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              inputMode="none"
                              autoComplete="off"
                              value={additionalScanValues[rowId] ?? ""}
                              onChange={(event) => setAdditionalScanValues((values) => ({
                                ...values,
                                [rowId]: event.target.value,
                              }))}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                  event.preventDefault();
                                  handleAdditionalBarcodeScan(rowId, additionalScanValues[rowId] ?? "");
                                }
                              }}
                              placeholder="Scan / Enter barcode"
                              aria-label="Add barcode scan row"
                              className="w-full min-w-32 rounded-md border border-theme-divider bg-theme-surface-2 px-2 py-1.5 font-mono text-[10px] text-theme-body"
                            />
                            {additionalScanErrors[rowId] && (
                              <span role="alert" className="mt-1 block text-xs text-rose-700 dark:text-rose-300">{additionalScanErrors[rowId]}</span>
                            )}
                          </td>
                          <td colSpan={Math.max(1,
                            (receiptColumnVisibility.article ? 1 : 0) +
                            (receiptColumnVisibility.color ? 1 : 0) +
                            (receiptColumnVisibility.size ? 1 : 0) + 1 +
                            (receiptColumnVisibility.scanned ? 1 : 0) + 1 +
                            (receiptColumnVisibility.rejected ? 1 : 0) +
                            (receiptColumnVisibility.reason ? 1 : 0) +
                            (receiptColumnVisibility.verification ? 1 : 0)
                          )} className="px-2 py-1.5 text-[10px] text-theme-muted">
                            {additionalScanErrors[rowId] || "Barcode will be matched to its invoice item."}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </details>
                <aside className="mt-2 overflow-hidden rounded-lg border border-theme-divider bg-theme-surface-1">
                  <button
                    type="button"
                    onClick={() => setShadowStockExpanded((expanded) => !expanded)}
                    aria-expanded={shadowStockExpanded}
                    className="flex w-full items-center justify-between gap-3 bg-theme-surface-2 px-3 py-2 text-left hover:bg-theme-surface-3"
                  >
                    <span>
                      <span className="block text-sm font-semibold text-theme-body">Partner stock context <span className="font-normal text-theme-muted">(optional)</span></span>
                      <span className="mt-0.5 block text-xs text-theme-muted">
                        Available for {receiveShadowStockRowsWithData.length} of {receiveInvoiceItems.length} invoice lines
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-blue-700 dark:text-blue-300">
                      {shadowStockExpanded ? "Hide" : "Show"}
                    </span>
                  </button>
                  {shadowStockExpanded && (
                    <div className="space-y-3 border-t border-theme-divider p-3">
                      <p className="rounded-lg border border-blue-500/20 bg-blue-500/10 p-3 text-xs leading-relaxed text-blue-900 dark:text-blue-100">
                        This is reference information only. Record the quantity that physically arrived in the invoice lines.
                      </p>
                      {receiveShadowStockRowsWithData.length > 0 ? (
                        <div className="max-h-64 space-y-2 overflow-y-auto">
                          {receiveShadowStockRowsWithData.map(({ item, tracking }) => (
                            <div key={item.invoice_line_id} className="rounded-lg border border-theme-divider p-3">
                              <div className="mb-2 truncate text-xs font-semibold text-theme-body" title={getPsvItemDisplayName(item)}>
                                {getPsvItemDisplayName(item)}
                              </div>
                              <div className="grid grid-cols-3 gap-2 text-center">
                                <div>
                                  <div className="text-[10px] text-theme-muted">Invoiced</div>
                                  <div className="mt-1 font-mono text-xs text-theme-body">{tracking.invoicedQty}</div>
                                </div>
                                <div>
                                  <div className="text-[10px] text-theme-muted">Sold</div>
                                  <div className="mt-1 font-mono text-xs text-theme-body">{tracking.confirmedSoldQty}</div>
                                </div>
                                <div>
                                  <div className="text-[10px] text-theme-muted">Returned</div>
                                  <div className="mt-1 font-mono text-xs text-theme-body">{tracking.returnedQty}</div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-theme-muted">
                          No partner stock data is available for this invoice. You can still record the delivery.
                        </p>
                      )}
                    </div>
                  )}
                </aside>

                <div>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-theme-body">
                      {receiveHasDiscrepancy ? "Document remarks — explain the quantity difference" : "Document remarks"}
                      {receiveHasDiscrepancy && <span className="ml-1 text-rose-600 dark:text-rose-300">(required)</span>}
                    </span>
                    <input
                      type="text"
                      value={receiveForm.remarks}
                      onChange={(event) => updateReceiveForm((form) => ({ ...form, remarks: event.target.value }))}
                      placeholder={receiveHasDiscrepancy ? "Why is the received quantity different?" : "Add a remark if needed"}
                      maxLength={1000}
                      required={receiveHasDiscrepancy}
                      className="w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2.5 text-sm text-theme-body"
                    />
                  </label>
                </div>

                {isManagerOrAdmin && (
                  <label className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">
                    <input
                      type="checkbox"
                      checked={receiveForm.auto_approve}
                      onChange={(event) => updateReceiveForm((form) => ({ ...form, auto_approve: event.target.checked }))}
                      className="rounded border-theme-divider text-amber-500"
                    />
                    Approve this receipt immediately (manager sign-off)
                  </label>
                )}

                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-theme-divider bg-theme-surface-1 px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                    <span className="text-theme-muted">Expected <strong className="text-theme-body">{receiveExpectedTotal.toLocaleString("en-IN")}</strong></span>
                    <span className="text-theme-muted">Due now <strong className="text-theme-body">{receiveDueNowTotal.toLocaleString("en-IN")}</strong></span>
                    <span className="text-emerald-700 dark:text-emerald-300">Good <strong>{receiveReviewTotals.accepted}</strong></span>
                    <span className="text-rose-700 dark:text-rose-300">Damaged <strong>{receiveReviewTotals.rejected}</strong></span>
                    <span className="text-theme-muted">Counted <strong className="text-theme-body">{receiveCountedTotal}</strong></span>
                    <span className="text-amber-700 dark:text-amber-300">Short <strong>{receiveRemainingTotal}</strong></span>
                    <span className="text-orange-700 dark:text-orange-300">Excess <strong>{receiveOverageTotal}</strong></span>
                    <span className="text-theme-muted">
                      {receiveOverageTotal > 0 ? "Over expected" : "Left to count"}{" "}
                      <strong className="text-theme-body">
                        {receiveOverageTotal > 0 ? receiveOverageTotal : receiveRemainingTotal}
                      </strong>
                    </span>
                    <span className="text-theme-muted">Lines entered <strong className="text-theme-body">{receiveReviewTotals.lines}/{receiveInvoiceItems.length}</strong></span>
                    {showReceiptPricing && (
                      <>
                        <span className="text-theme-muted">Taxable <strong className="text-theme-body">{formatInr(receivePricingTotals.taxable)}</strong></span>
                        <span className="text-theme-muted">GST <strong className="text-theme-body">{formatInr(receivePricingTotals.tax)}</strong></span>
                        <span className="text-theme-muted">Grand Total <strong className="text-theme-body">{formatInr(receivePricingTotals.total)}</strong></span>
                      </>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => setReceiveModalOpen(false)}
                      className="rounded-xl px-4 py-2 text-xs font-medium text-theme-muted hover:bg-theme-surface-2"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isLoadingReceiveInvoice || isSubmittingReceipt || receiveInvoiceItems.length === 0}
                      className={`rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
                        receiptReviewReady
                          ? "bg-emerald-700 hover:bg-emerald-600"
                          : "bg-blue-700 hover:bg-blue-600"
                      }`}
                    >
                      {isSubmittingReceipt
                        ? "Recording delivery…"
                        : receiptReviewReady
                          ? "Confirm and record"
                          : requireBarcodeScan || receiveHasDiscrepancy
                            ? "Review exceptions"
                            : `Complete Receiving (${receiveCountedTotal} Pcs) →`}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {receiveModalOpen && activeBarcodeGroupKey && (() => {
        const group = receiveBarcodeGroups.find((entry) => entry.key === activeBarcodeGroupKey);
        if (!group) return null;
        const groupItems = Array.from(group.itemsBySize.values()).flat();
        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="psv-barcode-breakdown-title"
              className="max-h-[85vh] w-full max-w-4xl overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl dark:border-slate-600 dark:bg-slate-900"
            >
              <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
                <div>
                  <h5 id="psv-barcode-breakdown-title" className="text-base font-bold text-slate-900 dark:text-white">
                    Article Barcodes &amp; Size Breakdown — {group.styleCode || group.productName} ({group.color || "No color"})
                  </h5>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    Invoice {receiveForm.invoice_no}. Barcode labels are sent to the default QZ Tray printer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveBarcodeGroupKey(null);
                    setBarcodePrintMessage(null);
                  }}
                  aria-label="Close barcode breakdown"
                  className="rounded px-2 py-1 text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  ✕
                </button>
              </header>
              <div className="max-h-[68vh] overflow-auto p-4">
                {barcodePrintMessage && (
                  <p role="status" className="mb-3 rounded border border-blue-300 bg-blue-50 p-2 text-sm text-blue-900 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-100">
                    {barcodePrintMessage}
                  </p>
                )}
                <div className="overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-600">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-slate-100 dark:bg-slate-800">
                      <tr>
                        <th className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Size</th>
                        <th className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Variant Barcode</th>
                        <th className="px-3 py-2 text-right text-xs font-semibold text-slate-700 dark:text-slate-200">Expected</th>
                        <th className="px-3 py-2 text-right text-xs font-semibold text-slate-700 dark:text-slate-200">Received</th>
                        <th className="px-3 py-2 text-right text-xs font-semibold text-slate-700 dark:text-slate-200">Damaged</th>
                        <th className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Status</th>
                        <th className="px-3 py-2 text-right text-xs font-semibold text-slate-700 dark:text-slate-200">Labels</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                      {groupItems.map((line) => {
                        const draft = getReceiptDraft(line);
                        const received = getLineQuantity(draft, "accepted");
                        const damaged = getLineQuantity(draft, "rejected");
                        const expected = getRemainingQty(line);
                        return (
                          <tr key={line.invoice_line_id}>
                            <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100">{line.size || "No size"}</td>
                            <td className="px-3 py-2">
                              {(line.barcodes ?? []).length > 0
                                ? <div className="flex flex-wrap gap-1">{line.barcodes?.map((barcode) => <code key={barcode} className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-800 dark:bg-slate-800 dark:text-slate-100">{barcode}</code>)}</div>
                                : <span className="text-xs text-slate-500">No registered barcode</span>}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-800 dark:text-slate-100">{expected}</td>
                            <td className="px-3 py-2 text-right font-mono text-emerald-800 dark:text-emerald-200">{received}</td>
                            <td className="px-3 py-2 text-right font-mono text-rose-800 dark:text-rose-200">{damaged}</td>
                            <td className="px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100">{getPsvReceiptStatus(expected, received, damaged)}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                disabled={(line.barcodes ?? []).length === 0}
                                onClick={() => void printBarcodeLabels([line])}
                                className="rounded bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                Print Labels
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={!groupItems.some((line) => (line.barcodes ?? []).length > 0)}
                    onClick={() => void printBarcodeLabels(groupItems)}
                    className="rounded bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Print All Labels for This Article
                  </button>
                </div>
              </div>
            </section>
          </div>
        );
      })()}

      {activeSubTab === "home" && (
        <section aria-labelledby="psv-task-heading" className="space-y-4">
          <div>
            <h4 id="psv-task-heading" className="text-xl font-bold text-theme-body">
              What would you like to do?
            </h4>
            <p className="mt-1 text-sm text-theme-muted">
              Partner stock is an estimate. Record the quantity that physically arrived.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            <button
              type="button"
              onClick={() => setActiveSubTab("floorSuite")}
              disabled={isReadOnly}
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-5 text-left transition-colors hover:border-emerald-500 hover:bg-emerald-500/10 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="text-2xl" aria-hidden="true">🧾</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">Partner promoter floor suite</span>
              <span className="mt-1 block text-sm text-theme-muted">Park customer drafts, finalize printed bills, check MRP and stock, then close the day.</span>
              <span className="mt-4 block text-xs font-semibold text-emerald-600">{isReadOnly ? "View-only access" : "Open floor tools"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setReconPartyFilter("");
                setReconStatusFilter("UNRECEIVED");
                setReconDiscrepancyOnly(false);
                clearReconSearch();
                setReconInvoiceOffset(0);
                setActiveSubTab("reconciliation");
              }}
              disabled={isReadOnly}
              className="rounded-xl border border-theme-divider bg-theme-surface-1 p-5 text-left transition-colors hover:border-blue-500/50 hover:bg-theme-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="text-2xl" aria-hidden="true">📥</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">
                Receive a delivery
              </span>
              <span className="mt-1 block text-sm text-theme-muted">
                Find an invoice, then record what physically arrived.
              </span>
              <span className="mt-4 block text-xs font-semibold text-blue-400">
                {isReadOnly ? "View-only access" : "Find a delivery"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setReconPartyFilter("");
                setReconStatusFilter("ALL");
                setReconDiscrepancyOnly(true);
                clearReconSearch();
                setReconInvoiceOffset(0);
                setActiveSubTab("reconciliation");
              }}
              className="rounded-xl border border-theme-divider bg-theme-surface-1 p-5 text-left transition-colors hover:border-amber-500/50 hover:bg-theme-surface-2"
            >
              <span className="text-2xl" aria-hidden="true">⚠️</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">
                Review a difference
              </span>
              <span className="mt-1 block text-sm text-theme-muted">
                See shortages, extra items, or damaged goods.
              </span>
              <span className="mt-4 block text-xs font-semibold text-amber-400">
                Show differences
              </span>
            </button>

            <button
              type="button"
              onClick={openPartnerDirectory}
              className="rounded-xl border border-theme-divider bg-theme-surface-1 p-5 text-left transition-colors hover:border-emerald-500/50 hover:bg-theme-surface-2"
            >
              <span className="text-2xl" aria-hidden="true">📦</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">
                View partner stock
              </span>
              <span className="mt-1 block text-sm text-theme-muted">
                Review stock and sales by distributor or retail partner.
              </span>
              <span className="mt-4 block text-xs font-semibold text-emerald-400">
                View stock
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab("receipts")}
              className="rounded-xl border border-theme-divider bg-theme-surface-1 p-5 text-left transition-colors hover:border-violet-500/50 hover:bg-theme-surface-2"
            >
              <span className="text-2xl" aria-hidden="true">🧾</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">Receipt approvals &amp; history</span>
              <span className="mt-1 block text-sm text-theme-muted">Managers review submitted receipts; staff can view decisions and correction notes.</span>
              <span className="mt-4 block text-xs font-semibold text-violet-400">{isManagerOrAdmin ? "Open manager queue" : "View receipt history"}</span>
            </button>
            <button
              type="button"
              onClick={() => openPartnerSalesReport(null)}
              disabled={isReadOnly}
              className="rounded-xl border border-theme-divider bg-theme-surface-1 p-5 text-left transition-colors hover:border-emerald-500/50 hover:bg-theme-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="text-2xl" aria-hidden="true">📊</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">Import partner sales</span>
              <span className="mt-1 block text-sm text-theme-muted">Upload a barcode, quantity, and reported amount CSV; no invoice number needed.</span>
              <span className="mt-4 block text-xs font-semibold text-emerald-500">{isReadOnly ? "View-only access" : "Validate and submit"}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab("salesReports")}
              className="rounded-xl border border-theme-divider bg-theme-surface-1 p-5 text-left transition-colors hover:border-blue-500/50 hover:bg-theme-surface-2"
            >
              <span className="text-2xl" aria-hidden="true">✓</span>
              <span className="mt-3 block text-base font-semibold text-theme-body">Partner sales approvals &amp; history</span>
              <span className="mt-1 block text-sm text-theme-muted">Review submitted reports, stock checks, and manager decisions.</span>
              <span className="mt-4 block text-xs font-semibold text-blue-400">{isManagerOrAdmin ? "Open approval queue" : "View report history"}</span>
            </button>
          </div>
        </section>
      )}

      {activeSubTab === "floorSuite" && (
        <PsvFloorSuite
          psvParties={psvParties}
          currentUser={currentUser}
          onBack={() => setActiveSubTab("home")}
        />
      )}

      {activeSubTab === "overview" && selectedPartyId === null && (
        <section aria-label="Partner directory" className="space-y-4">
          {pendingApprovalCountError && (
            <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
              {pendingApprovalCountError}
            </p>
          )}
          <div className="space-y-3 rounded-xl border border-theme-divider bg-theme-surface-1 p-3 sm:p-4">
            <label className="relative block">
              <SearchIcon aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-theme-muted" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search partner, code, or city..."
                aria-label="Search partners by name, code, or city"
                className="w-full rounded-lg border border-theme-divider bg-theme-surface-2 py-2.5 pl-9 pr-3 text-sm text-theme-body placeholder:text-theme-muted focus:border-blue-500 focus:outline-none"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="group" aria-label="Partner status filter" className="flex flex-wrap gap-2">
                {([
                  ["all", "All Partners"],
                  ["low_stock", "Action / Low Stock"],
                  ["within_range", "Within Range"],
                  ["no_stock", "No Stock / Inactive"],
                ] as const).map(([filter, label]) => (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={partnerDirectoryFilter === filter}
                    onClick={() => setPartnerDirectoryFilter(filter)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                      partnerDirectoryFilter === filter
                        ? "border-blue-500 bg-blue-600 text-white"
                        : "border-theme-divider bg-theme-surface-2 text-theme-body hover:bg-theme-surface-3"
                    }`}
                  >
                    {label} <span className="ml-1 opacity-80">{directoryFilterCounts[filter]}</span>
                  </button>
                ))}
              </div>
              <div role="group" aria-label="Partner directory view" className="flex rounded-lg border border-theme-divider bg-theme-surface-2 p-1">
                {([
                  ["cards", "Cards"],
                  ["table", "Compact Table"],
                ] as const).map(([view, label]) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={partnerDirectoryView === view}
                    onClick={() => setPartnerDirectoryView(view)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                      partnerDirectoryView === view ? "bg-blue-700 text-white" : "text-theme-muted hover:text-theme-body"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-theme-divider pt-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-theme-muted">
                <input
                type="checkbox"
                checked={hideZeroStockOutlets}
                onChange={(event) => setHideZeroStockOutlets(event.target.checked)}
                className="h-4 w-4 rounded border-theme-divider accent-blue-600"
                />
                Hide 0-Stock Outlets <span>({directoryFilterCounts.no_stock})</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-theme-muted">
                Sort:
                <span className="relative">
                <select
                  value={partnerDirectorySort}
                  onChange={(event) => setPartnerDirectorySort(event.target.value as PSVPartnerDirectorySort)}
                  aria-label="Sort partners"
                  className="appearance-none rounded-lg border border-theme-divider bg-theme-surface-2 py-2 pl-3 pr-8 text-xs font-semibold text-theme-body focus:border-blue-500 focus:outline-none"
                >
                  <option value="action_stock">Action &amp; Stock First</option>
                  <option value="stock_desc">Highest Stock First</option>
                  <option value="name">Partner Name</option>
                </select>
                <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-theme-muted" />
                </span>
              </label>
            </div>
          </div>

          <p className="text-[11px] text-theme-muted">
            Stock figures are partner-reported totals; central-versus-outlet balances are not available in this data feed.
          </p>

          {directoryParties.length === 0 ? (
            <div className="rounded-xl border border-dashed border-theme-divider bg-theme-surface-1 p-10 text-center">
              <h4 className="font-semibold text-theme-body">
                {psvParties.length === 0
                  ? "No partners to show yet"
                : "No partners match these filters"}
              </h4>
              <p className="mt-1 text-sm text-theme-muted">
                {psvParties.length === 0
                  ? "Partner stock appears here after a partner has an associated PSV record."
                : "Change the search, status filter, or zero-stock setting to see other partners."}
              </p>
            </div>
          ) : partnerDirectoryView === "cards" ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {directoryParties.map((party) => {
                const status = getPartnerDirectoryStatus(party);
                const openInvoiceCount = openInvoiceCounts[party.id];
                const pendingCount = pendingApprovalCounts[party.id];
                const invoiceCountLabel = openInvoiceCount === undefined
                  ? "Loading…"
                  : openInvoiceCount === null
                    ? "Unavailable"
                    : openInvoiceCount.toLocaleString("en-IN");
                const pendingCountLabel = pendingCount === undefined
                ? "Loading…"
                : pendingCount === null
                  ? "Unavailable"
                  : pendingCount.toLocaleString("en-IN");
                const soldUnits = party.skuTracking?.reduce(
                (total, sku) => total + Number(getSkuSoldQty(sku) || 0),
                0,
                );
                const sellThrough = Number(party.sellThrough || 0);
                const Icon = party.stockModel === "OUTRIGHT_SALE"
                ? Store
                : party.stockModel === "CONSIGNMENT"
                  ? Warehouse
                  : party.stockModel === "STOCK_ON_APPROVAL"
                    ? Factory
                    : Building2;
                const cardEdgeClass = status.label === "Pending Receipt"
                ? "border-amber-300 dark:border-amber-700"
                : status.label === "Low Stock"
                  ? "border-rose-300 dark:border-rose-700"
                  : status.label === "No Stock / Inactive"
                    ? "border-slate-300 dark:border-slate-700"
                    : "border-emerald-300 dark:border-emerald-700";
                return (
                <article
                key={party.id}
                className={`rounded-xl border-2 ${cardEdgeClass} bg-theme-surface-1 p-4 shadow-md transition-all duration-200 hover:-translate-y-1 hover:border-blue-400 hover:shadow-xl focus-within:ring-2 focus-within:ring-blue-200 dark:focus-within:ring-blue-800`}
                >
                    <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300">
                        <Icon aria-hidden="true" className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <button
                          type="button"
                          aria-label={`View ${party.name} details`}
                          onClick={() => openPartnerDetails(party.id)}
                          className="block max-w-full truncate text-left text-base font-bold text-theme-body hover:text-blue-400"
                        >
                          {party.storeNameSnapshot || party.name}
                        </button>
                        <p className="mt-0.5 truncate text-xs text-theme-muted">
                          {party.storeCode ? `${party.storeCode} · ` : ""}{getPartyCityState(party)}
                        </p>
                      </div>
                      </div>
                    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${status.cls}`}>
                        {status.label}
                      </span>
                    </div>

                  <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                    <div className="min-w-0">
                      <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-theme-muted">On Hand</span>
                      <strong className="mt-1 block truncate font-mono text-base text-theme-body">
                        {Number(party.stockCount || 0).toLocaleString("en-IN")} <span className="text-[10px] font-medium text-theme-muted">pcs</span>
                      </strong>
                      </div>
                    <div className="min-w-0">
                      <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-theme-muted">MRP Value</span>
                      <strong className="mt-1 block truncate font-mono text-base text-theme-body">
                        ₹{Number(party.capitalLocked || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-theme-muted">Reported Sold</span>
                      <strong className="mt-1 block truncate font-mono text-base text-theme-body">
                        {soldUnits === undefined ? "—" : soldUnits.toLocaleString("en-IN")}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="block truncate text-[10px] font-bold uppercase tracking-wide text-theme-muted">Stock Cover</span>
                      <strong className="mt-1 block truncate font-mono text-base text-theme-body">
                        {Number(party.weeksOfCover || 0).toFixed(1)} <span className="text-[10px] font-medium text-theme-muted">wk</span>
                      </strong>
                      </div>
                    </div>

                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-theme-muted">Sell-through</span>
                      <strong className="font-mono text-theme-body">{sellThrough.toFixed(1)}%</strong>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${party.name} sell-through`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.max(0, Math.min(100, sellThrough))}
                      className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-theme-surface-3"
                    >
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.max(0, Math.min(100, sellThrough))}%` }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openPartnerReceiving(party.id)}
                    disabled={isReadOnly}
                    className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-left text-xs hover:bg-theme-surface-3 disabled:cursor-not-allowed disabled:opacity-60"
                    title={openInvoiceCount === null ? "Open invoice count is unavailable" : undefined}
                  >
                    <span className="flex min-w-0 items-center gap-2 text-theme-muted">
                      <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
                      <span><strong className="font-semibold text-theme-body">{invoiceCountLabel}</strong> Open Invoices</span>
                    </span>
                    <span className="shrink-0 text-theme-muted">
                      <strong className="font-semibold text-theme-body">{pendingCountLabel}</strong> Awaiting Approval
                    </span>
                  </button>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openPartnerReceiving(party.id)}
                      disabled={isReadOnly}
                      className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Receive
                    </button>
                    <button
                      type="button"
                      onClick={() => openPartnerDetails(party.id)}
                      className="rounded-lg border border-theme-divider px-3 py-2 text-sm font-semibold text-theme-body hover:bg-theme-surface-2"
                    >
                      Details
                    </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-theme-divider bg-theme-surface-1">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-theme-surface-2 text-[10px] uppercase tracking-wide text-theme-muted">
                  <tr>
                    <th className="px-3 py-3">Partner</th>
                    <th className="px-3 py-3">City</th>
                    <th className="px-3 py-3 text-right">On-Hand Stock</th>
                    <th className="px-3 py-3 text-right">MRP Value</th>
                    <th className="px-3 py-3 text-right">Reported Sold</th>
                    <th className="px-3 py-3 text-right">Open Invoices</th>
                    <th className="px-3 py-3 text-right">Awaiting Approval</th>
                    <th className="px-3 py-3 text-right">Sell-Through</th>
                    <th className="px-3 py-3 text-right">Weeks of Stock</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-divider/50">
                  {directoryParties.map((party) => {
                    const status = getPartnerDirectoryStatus(party);
                    const openInvoiceCount = openInvoiceCounts[party.id];
                    const pendingCount = pendingApprovalCounts[party.id];
                    const soldUnits = party.skuTracking?.reduce(
                      (total, sku) => total + Number(getSkuSoldQty(sku) || 0),
                      0,
                    );
                    return (
                      <tr key={party.id}>
                        <td className="px-3 py-3">
                          <strong className="block text-theme-body">{party.storeNameSnapshot || party.name}</strong>
                          <span className="text-xs text-theme-muted">{party.storeCode || "No store code"}</span>
                        </td>
                        <td className="px-3 py-3 text-theme-muted">{getPartyCityState(party)}</td>
                        <td className="px-3 py-3 text-right font-mono text-theme-body">{Number(party.stockCount || 0).toLocaleString("en-IN")} pcs</td>
                        <td className="px-3 py-3 text-right font-mono text-theme-body">₹{Number(party.capitalLocked || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                        <td className="px-3 py-3 text-right font-mono text-theme-body">{soldUnits === undefined ? "—" : soldUnits.toLocaleString("en-IN")}</td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openPartnerReceiving(party.id)}
                            disabled={isReadOnly}
                            className="font-semibold text-blue-300 hover:text-blue-200 disabled:opacity-50"
                          >
                            {openInvoiceCount === undefined ? "Loading…" : openInvoiceCount === null ? "Unavailable" : openInvoiceCount}
                          </button>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-theme-body">
                          {pendingCount === undefined ? "Loading…" : pendingCount === null ? "Unavailable" : pendingCount}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-theme-body">{Number(party.sellThrough || 0).toFixed(1)}%</td>
                        <td className="px-3 py-3 text-right font-mono text-theme-body">{Number(party.weeksOfCover || 0).toFixed(1)} wk</td>
                        <td className="px-3 py-3">
                          <span className={`rounded-full border px-2 py-1 text-[11px] font-semibold ${status.cls}`}>{status.label}</span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openPartnerDetails(party.id)}
                            className="font-semibold text-theme-body hover:text-blue-300"
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          PARTNER DIRECTORY — DETAIL WORKSPACE
      ══════════════════════════════════════════════════════════════════════ */}
      {activeSubTab === "overview" && selectedPartyId !== null && activeParty &&
        (partnerDetailTab === "overview" || partnerDetailTab === "stock") && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-5">

            {/* ── RIGHT PANEL: Active Distributor Details ── */}
            <div className="bg-theme-surface-1 rounded-xl border border-theme-divider">
              {!activeParty ? (
                <div className="h-full flex flex-col items-center justify-center py-20 text-center gap-3">
                  <span className="text-5xl">👈</span>
                  <p className="text-sm text-theme-muted">
                    Tap a distributor on the left to see their details.
                  </p>
                </div>
              ) : (
                <div className="p-5 space-y-6">

                  {partnerDetailTab === "overview" && (
                    <>

                  {/* 4 Metric Tiles */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <MetricTile
                      icon="📦"
                      label="Estimated Stock"
                      value={`${Number(activeParty.stockCount ?? (activeParty as any).stock_count ?? 0)} pcs`}
                      sub="Partner-reported total; central/outlet split is not in this feed"
                      valueClass="text-blue-400"
                    />
                    <MetricTile
                      icon="🛒"
                      label="Sell-Through %"
                      value={`${Number(activeParty.sellThrough ?? (activeParty as any).sell_through ?? 0)}%`}
                      sub={sellThroughMessage(Number(activeParty.sellThrough ?? (activeParty as any).sell_through ?? 0))}
                      valueClass={Number(activeParty.sellThrough ?? (activeParty as any).sell_through ?? 0) >= 50 ? "text-emerald-400" : "text-rose-400"}
                    />
                    <MetricTile
                      icon="⏳"
                      label="Estimated Weeks of Stock"
                      value={`${Number(activeParty.weeksOfCover ?? (activeParty as any).weeks_of_cover ?? 0)} weeks`}
                      sub={
                        Number(activeParty.weeksOfCover ?? (activeParty as any).weeks_of_cover ?? 0) >= 4
                          ? "Estimate; compare with your reorder policy"
                          : Number(activeParty.weeksOfCover ?? (activeParty as any).weeks_of_cover ?? 0) >= 2
                          ? "Estimate is lower; review your reorder policy"
                          : "Estimate is low; confirm stock before reordering"
                      }
                      valueClass={weeksColour(Number(activeParty.weeksOfCover ?? (activeParty as any).weeks_of_cover ?? 0))}
                    />
                    <MetricTile
                      icon="💸"
                      label="Estimated MRP Value"
                      value={formatCurrency(Number(activeParty.capitalLocked ?? (activeParty as any).capital_locked ?? 0))}
                      sub="Not necessarily cost or owned-stock value"
                      valueClass="text-rose-400"
                    />
                  </div>

                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                    <div className="mb-2 flex items-center gap-2 text-[11px] font-bold text-theme-body">
                      <span className="text-emerald-400">✦</span> Suggested Actions
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {Number(activeParty.stockCount || 0) > 0 && Number(activeParty.weeksOfCover || 0) < 2 && (
                        <button
                          type="button"
                          onClick={() => openPartnerReceiving(activeParty.id)}
                          className="rounded-lg border border-theme-divider bg-theme-surface-1 px-2.5 py-1.5 text-left text-[10px] text-theme-body hover:border-blue-500/40"
                        >
                          ↗ Review low estimated stock
                        </button>
                      )}
                      {(activeParty.skuTracking ?? []).some(
                        (sku) => getSkuSentQty(sku) > 0 && computeSkuSellThrough(sku) < 20 && computeSkuLyingWithPartner(sku) > 0
                      ) && (
                        <button
                          type="button"
                          onClick={() => {
                            setOverviewDataView("articles");
                            selectPartnerDetailTab("stock");
                          }}
                          className="rounded-lg border border-theme-divider bg-theme-surface-1 px-2.5 py-1.5 text-left text-[10px] text-theme-body hover:border-amber-500/40"
                        >
                          ◉ Review reported sales with the partner
                        </button>
                      )}
                      {Number(activeParty.sellThrough || 0) >= 50 && Number(activeParty.weeksOfCover || 0) >= 2 && (
                        <span className="rounded-lg border border-theme-divider bg-theme-surface-1 px-2.5 py-1.5 text-[10px] text-theme-muted">
                          Reported stock and sales are within configured ranges; continue regular review.
                        </span>
                      )}
                      {!activeParty.skuTracking?.length && Number(activeParty.stockCount || 0) <= 0 && (
                        <span className="text-[10px] text-theme-muted">No stock movement data yet to suggest an action.</span>
                      )}
                    </div>
                  </div>

                  {/* Explainer */}
                  <div className="bg-blue-950/30 border border-blue-500/20 rounded-xl p-4">
                    <div className="text-xs font-bold text-blue-300 uppercase tracking-wider mb-2">
                      ℹ️ How to read these numbers
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-theme-muted leading-relaxed">
                      <div>
                        <span className="text-theme-body font-medium">Estimated Stock</span> — Quantity reported in the PSV ledger; this is not a physical count.
                      </div>
                      <div>
                        <span className="text-theme-body font-medium">Reported Sell-Through</span> — Sent units reported sold by the partner; check the reporting period.
                      </div>
                      <div>
                        <span className="text-theme-body font-medium">Estimated Weeks of Stock</span> — Based on reported movement; use your reorder policy before acting.
                      </div>
                      <div>
                        <span className="text-theme-body font-medium">Estimated Value (MRP)</span> — Indicative MRP value, not an accounting valuation or proof of ownership.
                      </div>
                    </div>
                  </div>

                  {/* 4-Day Chart */}
                  {activeParty.history && activeParty.history.length > 0 ? (
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-semibold text-theme-body">
                          📈 Last 4 Days — Stock vs Sales
                        </h4>
                        <span className="text-[10px] text-theme-muted">
                          Blue = stock remaining · Green = daily sales
                        </span>
                      </div>
                      <div className="h-52 bg-theme-surface-3/40 p-4 rounded-xl border border-theme-divider">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart
                            data={activeParty.history}
                            margin={{ top: 5, right: 5, left: -20, bottom: 5 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#2a3a5c" />
                            <XAxis dataKey="date" stroke="#8892a4" fontSize={11} />
                            <YAxis stroke="#8892a4" fontSize={11} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#16213e",
                                borderColor: "#2a3a5c",
                                borderRadius: 8,
                                fontSize: 12,
                              }}
                              labelStyle={{ color: "white" }}
                              formatter={(value: number, name: string) => [
                                `${value} pcs`,
                                name === "stock" ? "📦 Stock Remaining" : "🛒 Daily Sales",
                              ]}
                            />
                            <Legend
                              formatter={(value) =>
                                value === "stock" ? "📦 Stock Remaining" : "🛒 Daily Sales"
                              }
                              wrapperStyle={{ fontSize: 11 }}
                            />
                            <Line
                              type="monotone"
                              dataKey="stock"
                              stroke="#2563EB"
                              strokeWidth={2}
                              activeDot={{ r: 5 }}
                              name="stock"
                            />
                            <Line
                              type="monotone"
                              dataKey="sales"
                              stroke="#22c55e"
                              strokeWidth={2}
                              name="sales"
                            />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-theme-surface-3/40 border border-theme-divider rounded-xl p-6 text-center text-sm text-theme-muted">
                      <span className="text-2xl block mb-2">📉</span>
                      No sales activity recorded yet for this distributor. Chart will appear once goods start moving.
                    </div>
                  )}
                    </>
                  )}

                  {partnerDetailTab === "stock" && (
                  <section className="space-y-3">
                    <h4 className="text-lg font-bold text-theme-body">Stock Breakdown</h4>
                    <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-100">
                      The current PSV feed provides total partner stock and SKU-level balances, but not central-versus-outlet node balances. No node split is inferred.
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1 rounded-lg bg-theme-surface-2 p-1">
                        {([
                          ["stores", "Outlet-wise"],
                          ["articles", "Article-wise Stock"],
                          ["sizes", "Size-wise Stock"],
                          ["colors", "Color-wise Stock"],
                        ] as const).map(([view, label]) => (
                          <button
                            key={view}
                            type="button"
                            aria-pressed={overviewDataView === view}
                            onClick={() => setOverviewDataView(view)}
                            className={`rounded-md px-2.5 py-1.5 text-[10px] font-semibold transition-colors ${
                              overviewDataView === view
                                ? "bg-blue-600 text-white shadow-sm"
                                : "text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => selectPartnerDetailTab("receiving")}
                          className="rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-1.5 text-[10px] font-semibold text-theme-body hover:bg-theme-surface-3"
                        >
                          Open Invoices
                        </button>
                        <button
                          type="button"
                          onClick={exportPsvReport}
                          className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-[10px] font-semibold text-blue-300 hover:bg-blue-500/20"
                        >
                          Export Visible CSV
                        </button>
                      </div>
                    </div>

                    {(overviewDataView === "sizes" || overviewDataView === "colors") && (
                      <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[10px] text-amber-200">
                        Projected partner stock is grouped using the size/color attributes registered on each tracked SKU. Stock follows the PSV visibility ledger and is not a physical count.
                      </p>
                    )}

                    {overviewDataView === "stores" && (
                      <div className="overflow-x-auto rounded-xl border border-theme-divider bg-theme-surface-3/40">
                        <table className="w-full min-w-[620px] border-collapse text-left">
                          <thead className="bg-theme-surface-2">
                            <tr className="border-b border-theme-divider">
                              {["Outlet Code", "Outlet", "City / State", "Estimated Stock (pcs)", "Central / Outlet Split"].map((heading) => (
                                <th key={heading} className="whitespace-nowrap px-2.5 py-2 text-[9px] font-bold uppercase tracking-wide text-theme-muted">{heading}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-theme-divider/50">
                            <tr>
                              <td className="px-2.5 py-2 font-mono text-[10px] font-semibold text-blue-400">{activeParty.storeCode || "—"}</td>
                              <td className="px-2.5 py-2 text-[10px] font-medium text-theme-body">{activeParty.storeNameSnapshot || activeParty.name}</td>
                              <td className="px-2.5 py-2 text-[10px] text-theme-muted">{getPartyCityState(activeParty)}</td>
                              <td className="px-2.5 py-2 text-right font-mono text-[10px] text-theme-body">{Number(activeParty.stockCount || 0)}</td>
                              <td className="px-2.5 py-2 text-[10px] text-theme-muted">Not provided by current PSV feed</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    )}

                    {overviewDataView === "articles" && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-theme-divider bg-theme-surface-2/60 px-3 py-2">
                          <span className="text-[10px] font-semibold text-theme-body">
                            Suggested actions for {activeParty.storeNameSnapshot || activeParty.name}
                          </span>
                          <span className="text-[10px] text-theme-muted">
                            {Number(activeParty.weeksOfCover || 0) < 2 && Number(activeParty.stockCount || 0) > 0
                              ? "Low cover: review replenishment."
                              : Number(activeParty.sellThrough || 0) < 25
                                ? "Slow sell-through: consider a promotion or store follow-up."
                                : "Review slow-moving articles below; replenish only where demand supports it."}
                          </span>
                        </div>
                        <p className="text-[9px] text-theme-muted">
                          Movement signals use cumulative sold ÷ sent quantities as a proxy; recency-based velocity is not available in the current PSV feed.
                        </p>
                        <div className="overflow-x-auto rounded-xl border border-theme-divider bg-theme-surface-3/40">
                          <table className="w-full min-w-[760px] border-collapse text-left">
                            <thead className="bg-theme-surface-2">
                              <tr className="border-b border-theme-divider">
                                {["Article / Product", "Style", "Color", "Size", "SKU", "Stock Left", "Sent", "Sold", "Returned", "Sell Through", "Sell-through Signal"].map((heading) => (
                                  <th key={heading} className="px-3 py-2 text-[9px] font-bold uppercase tracking-wide text-theme-muted">{heading}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-theme-divider/50">
                              {(activeParty.skuTracking ?? []).map((sku) => {
                                const soldPct = computeSkuSellThrough(sku);
                                const movement = getSkuSentQty(sku) <= 0
                                  ? "No sales data"
                                  : soldPct < 20 ? "Low sell-through" : soldPct < 50 ? "Moderate sell-through" : "High sell-through";
                                const movementClass = movement === "Low sell-through"
                                  ? "text-rose-300 bg-rose-500/10 border-rose-500/20"
                                  : movement === "High sell-through"
                                    ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/20"
                                    : "text-amber-300 bg-amber-500/10 border-amber-500/20";
                                return (
                                  <tr key={sku.sku} className="hover:bg-theme-surface-2/40">
                                    <td className="px-3 py-2 text-[10px] font-medium text-theme-body">{sku.productName || sku.sku}</td>
                                    <td className="px-3 py-2 font-mono text-[9px] text-theme-muted">{sku.styleCode || "—"}</td>
                                    <td className="px-3 py-2 text-[9px] text-theme-muted">{sku.color || "—"}</td>
                                    <td className="px-3 py-2 text-[9px] text-theme-muted">{sku.size || "—"}</td>
                                    <td className="px-3 py-2 font-mono text-[9px] text-theme-muted">{sku.sku}</td>
                                    <td className="px-3 py-2 text-right font-mono text-[10px] text-blue-300">{computeSkuLyingWithPartner(sku)}</td>
                                    <td className="px-3 py-2 text-right font-mono text-[10px] text-theme-body">{getSkuSentQty(sku)}</td>
                                    <td className="px-3 py-2 text-right font-mono text-[10px] text-emerald-300">{getSkuSoldQty(sku)}</td>
                                    <td className="px-3 py-2 text-right font-mono text-[10px] text-rose-300">{getSkuReturnedQty(sku)}</td>
                                    <td className="px-3 py-2 text-right font-mono text-[10px] text-theme-body">{soldPct.toFixed(0)}%</td>
                                    <td className="px-3 py-2"><span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[9px] font-semibold ${movementClass}`}>{movement}</span></td>
                                  </tr>
                                );
                              })}
                              {!activeParty.skuTracking?.length && (
                                <tr><td colSpan={11} className="p-6 text-center text-xs text-theme-muted">No article-level sales tracking is available for this store.</td></tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {(overviewDataView === "sizes" || overviewDataView === "colors") && (
                      <div className="overflow-x-auto rounded-xl border border-theme-divider bg-theme-surface-3/40">
                        <table className="w-full min-w-[680px] border-collapse text-left">
                          <thead className="bg-theme-surface-2">
                            <tr className="border-b border-theme-divider">
                              {[overviewDataView === "sizes" ? "Size" : "Color", "SKUs", "Projected Stock", "Sent", "Sold", "Returned"].map((heading) => (
                                <th key={heading} className="px-3 py-2 text-[9px] font-bold uppercase tracking-wide text-theme-muted">{heading}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-theme-divider/50">
                            {dimensionRows.map((row) => (
                              <tr key={row.label}>
                                <td className="px-3 py-2 text-[10px] font-semibold text-theme-body">{row.label}</td>
                                <td className="px-3 py-2 text-right text-[10px] text-theme-body">{row.skuCount}</td>
                                <td className="px-3 py-2 text-right font-mono text-[10px] text-blue-300">{row.stockQty}</td>
                                <td className="px-3 py-2 text-right font-mono text-[10px] text-theme-body">{row.sentQty}</td>
                                <td className="px-3 py-2 text-right font-mono text-[10px] text-emerald-300">{row.soldQty}</td>
                                <td className="px-3 py-2 text-right font-mono text-[10px] text-rose-300">{row.returnedQty}</td>
                              </tr>
                            ))}
                            {!dimensionRows.length && (
                              <tr><td colSpan={6} className="p-6 text-center text-xs text-theme-muted">No SKU stock tracking is available for this catalog dimension.</td></tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                  )}

                  {/* Tip Card */}
                  {partnerDetailTab === "overview" && tip && (
                    <div className="bg-theme-surface-3 rounded-xl p-4 border border-theme-divider flex items-start gap-3">
                      <span className="text-2xl shrink-0 mt-0.5">{tip.icon}</span>
                      <div>
                        <div className="font-bold text-sm text-theme-body mb-1">{tip.title}</div>
                        <p className="text-xs text-theme-muted leading-relaxed">{tip.body}</p>
                      </div>
                    </div>
                  )}

                </div>
              )}
            </div>
          </div>

          {/* Bottom Legend */}
          {partnerDetailTab === "overview" && <div className="flex flex-wrap gap-4 justify-center pt-2 pb-1">
            {[
              { emoji: "🟢", label: "All Good — selling well, no action needed" },
              { emoji: "🟡", label: "Keep Watch — sales slightly slow" },
              { emoji: "🔴", label: "Needs Action — goods not moving" },
              { emoji: "⚫", label: "Sold Out — nothing left, reorder if needed" },
            ].map((item) => (
              <span key={item.emoji} className="text-[11px] text-theme-muted flex items-center gap-1.5">
                <span>{item.emoji}</span> {item.label}
              </span>
            ))}
          </div>}
        </div>
      )}

      {activeSubTab === "overview" && selectedPartyId !== null && activeParty && partnerDetailTab === "ledger" && (
        <section aria-label="Partner ledger and audit log" className="space-y-4 rounded-xl border border-theme-divider bg-theme-surface-1 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="text-lg font-bold text-theme-body">Receipt activity</h4>
              <p className="mt-1 max-w-3xl text-sm text-theme-muted">
                Receipt decisions and finalized floor sales are recorded separately below for a clear audit trail.
              </p>
            </div>
            <button
              type="button"
              disabled={partnerReceiptHistoryLoading || partnerReceiptHistory.length === 0}
              onClick={() => downloadCsv(
                `psv-${activeParty.storeCode || activeParty.id}-receipt-history.csv`,
                [
                  ["Receipt", "Invoice", "Status", "Submitted At", "Expected", "Good", "Damaged", "Counted", "Short", "Excess", "Review Note"],
                  ...partnerReceiptHistory.map((receipt) => [
                    receipt.receipt_number,
                    receipt.invoice_no,
                    receipt.status,
                    receipt.submitted_at,
                    receipt.expected_qty,
                    receipt.good_qty,
                    receipt.damaged_qty,
                    receipt.counted_qty,
                    receipt.short_qty,
                    receipt.excess_qty,
                    receipt.review_remarks || "",
                  ]),
                ],
              )}
              className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-sm font-semibold text-blue-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Export CSV
            </button>
          </div>
          <p className="text-xs text-theme-muted">
            Showing {partnerReceiptHistory.length.toLocaleString("en-IN")} of {partnerReceiptHistoryTotal.toLocaleString("en-IN")} receipt records · newest first
          </p>
          {partnerReceiptHistoryError && (
            <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
              {partnerReceiptHistoryError}
            </p>
          )}
          {partnerReceiptHistoryLoading ? (
            <p role="status" className="py-8 text-center text-sm text-theme-muted">Loading receipt activity…</p>
          ) : partnerReceiptHistory.length === 0 ? (
            <p className="rounded-lg border border-dashed border-theme-divider p-8 text-center text-sm text-theme-muted">
              No receipt records are available for this partner.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-theme-divider">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-theme-surface-2 text-[10px] uppercase tracking-wide text-theme-muted">
                  <tr>
                    <th className="px-3 py-3">Receipt / Invoice</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Submitted</th>
                    <th className="px-3 py-3 text-right">Expected</th>
                    <th className="px-3 py-3 text-right">Good</th>
                    <th className="px-3 py-3 text-right">Damaged</th>
                    <th className="px-3 py-3 text-right">Counted</th>
                    <th className="px-3 py-3">Review Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-theme-divider/50">
                  {partnerReceiptHistory.map((receipt) => (
                    <tr key={receipt.receipt_id}>
                      <td className="px-3 py-3">
                        <strong className="block font-mono text-theme-body">{receipt.receipt_number}</strong>
                        <span className="text-xs text-theme-muted">Invoice {receipt.invoice_no}</span>
                      </td>
                      <td className="px-3 py-3 text-theme-body">{receipt.status.replace(/_/g, " ")}</td>
                      <td className="px-3 py-3 text-theme-muted">{new Date(receipt.submitted_at).toLocaleString("en-IN")}</td>
                      <td className="px-3 py-3 text-right font-mono">{receipt.expected_qty}</td>
                      <td className="px-3 py-3 text-right font-mono text-emerald-400">{receipt.good_qty}</td>
                      <td className="px-3 py-3 text-right font-mono text-rose-400">{receipt.damaged_qty}</td>
                      <td className="px-3 py-3 text-right font-mono">{receipt.counted_qty}</td>
                      <td className="px-3 py-3 text-theme-muted">{receipt.review_remarks || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {activeSubTab === "overview" && selectedPartyId !== null && activeParty && partnerDetailTab === "ledger" && (
        <>
          {isManagerOrAdmin && (
            <PsvCommissionPanel partyId={activeParty.id} currentUser={currentUser} />
          )}
          <PsvFloorLedgerPanel partyId={activeParty.id} />
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          VIEW 2: INVOICE & RECEIVING QUANTITY RECONCILIATION
      ══════════════════════════════════════════════════════════════════════ */}
      {activeSubTab === "reconciliation" && (
        <div className="space-y-5">

          {/* ── TOP CONTROL & FILTER BAR ── */}
          <div className="bg-theme-surface-1 border-2 border-slate-300 dark:border-slate-700 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-md">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              {/* Party Selector */}
              <div className="min-w-[200px]">
                <label className="block text-xs uppercase font-bold text-theme-muted mb-1">
                  Partner / store
                </label>
                <select
                  value={reconPartyFilter}
                  onChange={(e) => {
                    setReconInvoiceOffset(0);
                    setReconPartyFilter(e.target.value);
                  }}
                  className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-2 text-sm text-theme-body focus:outline-none focus:border-blue-500"
                >
                  <option value="">All partners and stores</option>
                  {psvParties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.storeCode ? `${p.storeCode} · ` : ""}{p.storeNameSnapshot || p.name} ({getPartyCityState(p)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div className="min-w-[150px]">
                <label className="block text-xs uppercase font-bold text-theme-muted mb-1">
                  Status
                </label>
                <select
                  value={reconStatusFilter}
                  onChange={(e) => {
                    setReconInvoiceOffset(0);
                    setReconStatusFilter(e.target.value);
                  }}
                  className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-2.5 py-2 text-sm text-theme-body focus:outline-none focus:border-blue-500"
                >
                  <option value="ALL">All statuses</option>
                  <option value="RECONCILED">Fully matched</option>
                  <option value="SHORTAGE">Missing items</option>
                  <option value="EXCESS">Extra received</option>
                  <option value="PENDING_APPROVAL">Waiting for approval</option>
                  <option value="UNRECEIVED">Not received</option>
                  <option value="HAS_REJECTIONS">Damaged or rejected</option>
                </select>
              </div>

              {/* Discrepancy Toggle Button */}
              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setReconInvoiceOffset(0);
                    setReconDiscrepancyOnly(!reconDiscrepancyOnly);
                  }}
                  aria-pressed={reconDiscrepancyOnly}
                  className={`px-3 py-2 rounded-lg text-sm font-semibold border transition-all flex items-center gap-1.5 ${
                    reconDiscrepancyOnly
                      ? "bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-sm shadow-rose-500/20"
                      : "bg-theme-surface-2 text-theme-muted border-theme-divider hover:text-theme-body hover:bg-theme-surface-3"
                  }`}
                >
                  Show differences only
                </button>
              </div>

              {/* Search Bar */}
              <form
                className="flex-1 min-w-[220px] pt-4 flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const invoiceSearch = reconSearch.trim();
                  if (invoiceSearch && invoiceSearch.length < 4) return;
                  setReconSearch(invoiceSearch);
                  setReconInvoiceOffset(0);
                  if (invoiceSearch === submittedReconSearch) {
                    if (reconInvoiceOffset === 0) fetchReconciliation(0);
                  } else {
                    setSubmittedReconSearch(invoiceSearch);
                  }
                }}
              >
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted text-xs">🔍</span>
                  <input
                    type="text"
                    placeholder="Search invoice number (optional)"
                    value={reconSearch}
                    onChange={(e) => setReconSearch(e.target.value)}
                    aria-label="Invoice number"
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg pl-8 pr-8 py-2 text-sm text-theme-body placeholder:text-theme-muted focus:outline-none focus:border-blue-500"
                  />
                  {reconSearch && (
                    <button
                      type="button"
                      onClick={clearReconSearch}
                      aria-label="Clear invoice search"
                      title="Clear search"
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-theme-muted hover:bg-theme-surface-3 hover:text-theme-body"
                    >
                      ✕
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={(Boolean(reconSearch.trim()) && reconSearch.trim().length < 4) || loadingRecon}
                  className="shrink-0 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {reconSearch.trim() ? "Search" : "Show all"}
                </button>
              </form>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2 pt-4 md:pt-0 self-end md:self-center">
              <button
                type="button"
                onClick={() => fetchReconciliation(reconInvoiceOffset)}
                disabled={loadingRecon && !reconLoadingSlow}
                className="bg-theme-surface-2 hover:bg-theme-surface-3 border border-theme-divider text-theme-body text-sm font-medium px-3 py-2 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <span className={loadingRecon && !reconLoadingSlow ? "animate-spin" : ""}>🔄</span>
                {loadingRecon
                  ? reconLoadingSlow ? "Try again" : "Loading…"
                  : "Refresh"}
              </button>
            </div>
          </div>

          {/* ── KPI RECONCILIATION SUMMARY TILES ── */}
          {reconData?.summary ? (
            <>
            <p className="rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-sm text-theme-muted">
              Totals reflect the current invoice page and selected filters. Use the page controls to browse all invoices.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <MetricTile
                icon="📄"
                label="Expected on invoice"
                value={`${reconData.summary.total_document_qty.toLocaleString("en-IN")} pcs`}
                sub="From sales invoices"
                valueClass="text-blue-400"
              />
              <MetricTile
                icon="🚚"
                label="Counted at delivery"
                value={`${reconData.summary.total_received_qty.toLocaleString("en-IN")} pcs`}
                sub="Reported as physically received"
                valueClass="text-emerald-400"
              />
              <MetricTile
                icon="⏳"
                label="Waiting for approval"
                value={`${reconData.summary.total_pending_approval_qty.toLocaleString("en-IN")} pcs`}
                sub="Not yet manager-approved"
                valueClass="text-amber-300"
                badge={reconData.summary.pending_approval_count > 0 ? `${reconData.summary.pending_approval_count} lines` : undefined}
                badgeCls="bg-amber-500/20 text-amber-300 border-amber-500/30"
              />
              <MetricTile
                icon="⚠️"
                label="Missing from delivery"
                value={`${reconData.summary.total_short_qty.toLocaleString("en-IN")} pcs`}
                sub="Expected but not received"
                valueClass={reconData.summary.total_short_qty > 0 ? "text-rose-400 font-bold" : "text-theme-muted"}
                badge={reconData.summary.total_short_qty > 0 ? "Discrepancy" : undefined}
                badgeCls="bg-rose-500/20 text-rose-300 border-rose-500/40"
              />
            </div>
            <details className="group rounded-lg border-2 border-slate-300 bg-theme-surface-2 shadow-sm dark:border-slate-700">
              <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium text-theme-muted [&::-webkit-details-marker]:hidden">
                <span>More quantity totals</span>
                <span className="ml-2 text-xs group-open:hidden">Show</span>
                <span className="ml-2 hidden text-xs group-open:inline">Hide</span>
              </summary>
              <div className="grid grid-cols-2 gap-3 border-t border-theme-divider p-3 sm:grid-cols-3">
                <MetricTile
                  icon="✅"
                  label="Approved quantity"
                  value={`${reconData.summary.total_approved_qty.toLocaleString("en-IN")} pcs`}
                  sub="Manager-approved receipts"
                  valueClass="text-emerald-300"
                />
                <MetricTile
                  icon="➕"
                  label="Extra received"
                  value={`${reconData.summary.total_excess_qty.toLocaleString("en-IN")} pcs`}
                  sub="More than expected"
                  valueClass={reconData.summary.total_excess_qty > 0 ? "text-purple-400" : "text-theme-muted"}
                />
                <MetricTile
                  icon="🛑"
                  label="Damaged / not accepted"
                  value={`${reconData.summary.total_rejected_qty.toLocaleString("en-IN")} pcs`}
                  sub="Rejected during checking"
                  valueClass={reconData.summary.total_rejected_qty > 0 ? "text-rose-300" : "text-theme-muted"}
                />
              </div>
            </details>
            </>
          ) : null}

          {/* ── GOVERNANCE / DISCREPANCY ALERT BANNER ── */}
          {reconData?.summary && (reconData.summary.total_pending_approval_qty > 0 || reconData.summary.total_short_qty > 0) && (
            <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm text-amber-950 shadow-sm dark:bg-amber-950/40 dark:border-amber-500/50 dark:text-amber-100">
              <div className="flex items-start gap-2.5">
                <span className="text-xl shrink-0">🛡️</span>
                <div>
                  <div className="font-bold text-amber-950 dark:text-amber-100">
                    Stock safeguards are active
                  </div>
                  <p className="mt-0.5 leading-relaxed text-amber-900 dark:text-amber-100">
                    {reconData.summary.total_pending_approval_qty > 0 && (
                      <span>
                        {reconData.summary.total_pending_approval_qty.toLocaleString("en-IN")} pieces are waiting for manager approval and are not included in approved stock.
                      </span>
                    )}
                    {reconData.summary.total_short_qty > 0 && (
                      <span className="block">
                        {reconData.summary.total_short_qty.toLocaleString("en-IN")} pieces are missing compared with the invoice.
                      </span>
                    )}
                  </p>
                </div>
              </div>
              {isManagerOrAdmin && reconData.summary.pending_approval_count > 0 && (
                <div className="text-right shrink-0">
                  <span className="text-xs text-amber-900 dark:text-amber-100 block mb-1">
                    Manager review required
                  </span>
                  <span className="text-xs bg-amber-100 text-amber-900 border border-amber-400 px-2 py-1 rounded dark:bg-amber-500/20 dark:text-amber-100 dark:border-amber-500/40">
                    Review lines below to approve
                  </span>
                </div>
              )}
            </div>
          )}

          {/* ── RECONCILIATION ERROR STATE ── */}
          {reconError && (
            <div
              role="alert"
              className="flex flex-col items-start justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-950 sm:flex-row sm:items-center dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-100"
            >
              <div>
                <h5 className="font-semibold">We couldn't load deliveries.</h5>
                <p className="mt-1">{reconError}</p>
              </div>
              <button
                type="button"
                onClick={() => fetchReconciliation(reconInvoiceOffset)}
                className="min-h-10 rounded-lg border border-rose-400 px-4 py-2 font-semibold hover:bg-rose-100 dark:border-rose-500/50 dark:hover:bg-rose-900/50"
              >
                Try again
              </button>
            </div>
          )}

          {/* ── AUTHORITATIVE RECONCILIATION DATA TABLE ── */}
          <div
            aria-busy={loadingRecon}
            className="bg-theme-surface-1 rounded-xl border-2 border-slate-300 dark:border-slate-700 overflow-hidden shadow-md"
          >
            <div className="p-4 border-b-2 border-slate-300 dark:border-slate-700 flex items-center justify-between">
              <div>
                <h4 className="font-semibold text-sm text-theme-body flex items-center gap-2">
                  <span>📋</span> Delivery reconciliation
                </h4>
                {reconciliationViewState === "results" || reconciliationViewState === "empty" ? (
                  <span className="text-[11px] text-theme-muted">
                    {filteredReconItems.length.toLocaleString("en-IN")} invoice lines on page · invoices {reconInvoicePageStart.toLocaleString("en-IN")}–{reconInvoicePageEnd.toLocaleString("en-IN")} of {(reconPagination?.total_invoices ?? 0).toLocaleString("en-IN")}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3 text-xs text-theme-muted">
                <div role="group" aria-label="Delivery reconciliation view" className="flex rounded-lg border border-slate-300 bg-theme-surface-2 p-1 dark:border-slate-700">
                  {(["cards", "table"] as const).map((view) => (
                    <button
                      key={view}
                      type="button"
                      aria-pressed={reconciliationDisplayMode === view}
                      onClick={() => setReconciliationDisplayMode(view)}
                      className={`rounded-md px-2.5 py-1.5 font-semibold capitalize transition-colors ${
                        reconciliationDisplayMode === view
                          ? "bg-blue-700 text-white shadow-sm"
                          : "text-theme-muted hover:text-theme-body"
                      }`}
                    >
                      {view}
                    </button>
                  ))}
                </div>
                {reconciliationDisplayMode === "table" && (
                  <button
                    type="button"
                    aria-expanded={showReconQuantityDetails}
                    onClick={() => setShowReconQuantityDetails((shown) => !shown)}
                    className="min-h-10 rounded-lg border border-slate-300 px-3 py-2 font-semibold text-theme-body hover:bg-theme-surface-2 dark:border-slate-700"
                  >
                    {showReconQuantityDetails ? "Hide quantity details" : "Show quantity details"}
                  </button>
                )}
                <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-400"></span> Reconciled</span>
                <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-400"></span> Pending</span>
                <span className="inline-flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-400"></span> Shortage</span>
              </div>
            </div>

            {reconciliationDisplayMode === "cards" ? (
              <div aria-label="Delivery reconciliation cards" className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 2xl:grid-cols-3">
                {reconciliationViewState === "loading" && (
                  <div role="status" aria-live="polite" className="col-span-full rounded-xl border-2 border-slate-300 bg-theme-surface-2 p-10 text-center text-theme-muted shadow-sm dark:border-slate-700">
                    <span className="mb-2 block animate-spin text-2xl" aria-hidden="true">⏳</span>
                    <span className="font-semibold text-theme-body">
                      {reconLoadingSlow ? "This is taking longer than expected." : "Loading deliveries…"}
                    </span>
                    {reconLoadingSlow && (
                      <span className="mt-1 block text-sm">Your filters are still applied. Use Try again if loading does not finish.</span>
                    )}
                  </div>
                )}
                {reconciliationViewState === "error" && (
                  <div className="col-span-full rounded-xl border-2 border-rose-300 bg-rose-50 p-8 text-center text-rose-950 shadow-sm dark:border-rose-700 dark:bg-rose-950/30 dark:text-rose-100">
                    <p className="font-semibold">Delivery results are unavailable.</p>
                    <p className="mt-1 text-sm">Try again to reload them.</p>
                    <button
                      type="button"
                      onClick={() => fetchReconciliation(reconInvoiceOffset)}
                      className="mt-4 rounded-lg border border-rose-400 px-4 py-2 text-sm font-semibold hover:bg-rose-100 dark:border-rose-500/50 dark:hover:bg-rose-900/50"
                    >
                      Try again
                    </button>
                  </div>
                )}
                {reconciliationViewState === "empty" && (
                  <div className="col-span-full rounded-xl border-2 border-slate-300 bg-theme-surface-2 p-8 text-center shadow-sm dark:border-slate-700">
                    <span className="mb-2 block text-3xl" aria-hidden="true">🔍</span>
                    <p className="font-semibold text-theme-body">
                      {getPsvReconciliationEmptyMessage(
                        submittedReconSearch,
                        reconPagination?.total_invoices ?? reconData?.summary.total_items ?? 0,
                      )}
                    </p>
                    {submittedReconSearch && (
                      <button
                        type="button"
                        onClick={clearReconSearch}
                        className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-theme-body hover:bg-theme-surface-1 dark:border-slate-700"
                      >
                        Clear search
                      </button>
                    )}
                    {hasServerReconFilters && (
                      <button
                        type="button"
                        onClick={clearReconFilters}
                        className="ml-2 mt-3 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600"
                      >
                        Clear all filters
                      </button>
                    )}
                  </div>
                )}
                {reconciliationViewState === "results" && reconciliationInvoiceGroups.map((group) => {
                  const item = group.items[0];
                  const invoiceStatus: PSVQuantityReconciliationItem["reconciliation_status"] =
                    group.pendingApproval > 0
                      ? "PENDING_APPROVAL"
                      : group.items.every((line) => line.reconciliation_status === "RECONCILED")
                        ? "RECONCILED"
                        : group.items.some((line) => line.reconciliation_status === "READY_FOR_RECEIVING")
                          ? "READY_FOR_RECEIVING"
                          : group.damaged > 0
                            ? "HAS_REJECTIONS"
                            : group.short > 0
                              ? "SHORTAGE"
                              : group.excess > 0
                                ? "EXCESS"
                                : item.reconciliation_status;
                  const badge = reconStatusBadge(invoiceStatus);
                  const hasDiscrepancy = group.short > 0 || group.excess > 0 || group.damaged > 0;
                  const cardEdgeClass = hasDiscrepancy
                    ? "border-rose-300 dark:border-rose-700"
                    : group.pendingApproval > 0
                      ? "border-amber-300 dark:border-amber-700"
                      : invoiceStatus === "RECONCILED"
                        ? "border-emerald-300 dark:border-emerald-700"
                        : "border-blue-300 dark:border-blue-700";
                  const quantityMetrics = [
                    { label: "Expected", value: group.expected, className: "bg-blue-50 text-blue-800 dark:bg-blue-500/10 dark:text-blue-300" },
                    { label: "Good", value: group.good, className: "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" },
                    { label: "Damaged", value: group.damaged, className: "bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300" },
                    { label: "Counted", value: group.counted, className: "bg-slate-100 text-slate-800 dark:bg-slate-700/50 dark:text-slate-200" },
                    { label: "Short", value: group.short, className: "bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-300" },
                    { label: "Excess", value: group.excess, className: "bg-violet-50 text-violet-800 dark:bg-violet-500/10 dark:text-violet-300" },
                  ];
                  const isExpanded = expandedReconInvoiceId === group.invoiceId;
                  const detailsId = `psv-reconciliation-invoice-${group.invoiceId}`;
                  const pendingReceiptIds = Array.from(new Set(
                    group.items.flatMap((line) => line.pending_receipt_ids ?? []),
                  ));
                  const pendingEvents = new Map<string, PSVQuantityReconciliationItem>();
                  group.items.forEach((line) => {
                    (line.pending_event_ids ?? []).forEach((eventId) => {
                      if (!pendingEvents.has(eventId)) pendingEvents.set(eventId, line);
                    });
                  });
                  const suggestedNextStep = group.pendingApproval > 0
                    ? "A manager needs to review this receipt."
                    : group.short > 0 || group.excess > 0 || group.damaged > 0
                      ? "Review the quantities and record or resolve the difference."
                      : "No further receiving action is needed.";
                  return (
                    <article
                      key={group.invoiceId}
                      aria-label={`Invoice ${item.invoice_no}`}
                      data-psv-invoice-card
                      className={`min-w-0 overflow-hidden rounded-xl border-2 ${cardEdgeClass} bg-theme-surface-1 shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={detailsId}
                        aria-label={`${isExpanded ? "Hide" : "Show"} invoice details for ${item.invoice_no}`}
                        onClick={() => setExpandedReconInvoiceId(isExpanded ? null : group.invoiceId)}
                        className="block w-full p-4 text-left hover:bg-theme-surface-2/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-theme-muted">Invoice</span>
                            <h5 className="truncate font-mono text-sm font-bold text-theme-body">{item.invoice_no}</h5>
                            <p className="mt-0.5 text-[11px] text-theme-muted">
                              {item.invoice_date ? new Date(item.invoice_date).toLocaleDateString("en-IN") : "—"}
                              {item.store_code ? ` · ${item.store_code}` : ""}
                              {" · "}{group.items.length.toLocaleString("en-IN")} {group.items.length === 1 ? "line" : "lines"}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${badge.cls}`}>
                              <span aria-hidden="true">{badge.emoji} </span>{badge.label}
                            </span>
                            <span className="text-lg text-theme-muted" aria-hidden="true">{isExpanded ? "▴" : "▾"}</span>
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
                          {quantityMetrics.map((metric) => (
                            <div key={metric.label} className={`rounded-lg border border-slate-200 p-2.5 dark:border-slate-700 ${metric.className}`}>
                              <span className="block text-[9px] font-bold uppercase tracking-wide opacity-80">{metric.label}</span>
                              <strong className="mt-1 block font-mono text-base">
                                {Number(metric.value || 0).toLocaleString("en-IN", { maximumFractionDigits: 4 })}
                                <span className="ml-1 text-[9px] font-medium">pcs</span>
                              </strong>
                            </div>
                          ))}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[10px] dark:border-slate-700">
                          <div className="flex flex-wrap gap-2">
                            <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                              Awaiting approval: <strong>{group.pendingApproval.toLocaleString("en-IN")}</strong>
                            </span>
                            <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                              Approved: <strong>{group.approved.toLocaleString("en-IN")}</strong>
                            </span>
                          </div>
                          <span className="font-semibold text-theme-muted">{isExpanded ? "Hide invoice details" : "View lines and actions"}</span>
                        </div>
                      </button>

                      {isExpanded && (
                        <div id={detailsId} aria-label={`Line details for ${item.invoice_no}`} className="border-t border-slate-200 p-4 dark:border-slate-700">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h6 className="text-sm font-bold text-theme-body">Invoice line details</h6>
                              <p className="text-xs text-theme-muted">{suggestedNextStep}</p>
                            </div>
                            <span className="text-xs text-theme-muted">
                              {group.items.length.toLocaleString("en-IN")} {group.items.length === 1 ? "line" : "lines"}
                            </span>
                          </div>

                          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                            <table aria-label={`Invoice line quantities ${item.invoice_no}`} className="w-full min-w-[780px] text-left text-xs">
                              <thead className="bg-theme-surface-2 text-[10px] uppercase text-theme-muted">
                                <tr>
                                  <th className="px-3 py-2">Item</th>
                                  <th className="px-2 py-2 text-right">Expected</th>
                                  <th className="px-2 py-2 text-right">Good</th>
                                  <th className="px-2 py-2 text-right">Damaged</th>
                                  <th className="px-2 py-2 text-right">Counted</th>
                                  <th className="px-2 py-2 text-right">Short</th>
                                  <th className="px-2 py-2 text-right">Excess</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                                {group.items.map((line) => (
                                  <tr key={line.invoice_line_id}>
                                    <td className="px-3 py-2">
                                      <span className="block font-semibold text-theme-body">{getPsvItemDisplayName(line)}</span>
                                      <span className="text-[10px] text-theme-muted">
                                        {line.sku}
                                        {line.color ? ` · ${line.color}` : ""}
                                        {line.size ? ` · Size ${line.size}` : ""}
                                      </span>
                                    </td>
                                    {[line.document_qty, line.received_qty, line.rejected_qty, line.counted_qty, line.short_qty, line.excess_qty].map((quantity, index) => (
                                      <td key={`${line.invoice_line_id}-quantity-${index}`} className="px-2 py-2 text-right font-mono">
                                        {Number(quantity || 0).toLocaleString("en-IN", { maximumFractionDigits: 4 })}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          <div className="mt-4 flex flex-wrap items-center gap-2">
                            {group.pendingApproval > 0 && isManagerOrAdmin && pendingReceiptIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReceiptQueueStatus("AWAITING_APPROVAL");
                                  setSelectedReceipt(null);
                                  setActiveSubTab("receipts");
                                }}
                                className="rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-200 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-200 dark:hover:bg-amber-500/30"
                                title="Open the receipt approval queue"
                              >
                                Review receipt
                              </button>
                            )}
                            {group.pendingApproval > 0 && isManagerOrAdmin && pendingReceiptIds.length === 0 && Array.from(pendingEvents.entries()).map(([eventId, line]) => (
                              <button
                                key={eventId}
                                type="button"
                                onClick={() => handleApproveEvent(eventId, line.product_name)}
                                disabled={approvingEventId === eventId}
                                className="rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-200 disabled:opacity-50 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-200 dark:hover:bg-amber-500/30"
                                title="Approve this inward delivery into active stock"
                              >
                                {approvingEventId === eventId ? "Approving…" : `Approve ${line.sku}`}
                              </button>
                            ))}
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() => openReceiveModal(item)}
                                className="ml-auto rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-600"
                                title={`Open a receipt for invoice ${item.invoice_no}`}
                              >
                                Receive delivery
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-theme-surface-2 border-b-2 border-slate-300 dark:border-slate-700">
                    <th className="px-3 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider">Invoice</th>
                    <th className="px-3 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider">Partner / store</th>
                    <th className="px-3 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider">Item</th>
                    <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Expected</th>
                    <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Counted</th>
                    {showReconQuantityDetails ? (
                      <>
                        <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Pending</th>
                        <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Approved</th>
                        <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Missing</th>
                        <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Extra</th>
                        <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-right">Damaged</th>
                      </>
                    ) : (
                      <th className="px-2.5 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider">Difference</th>
                    )}
                    <th className="px-3 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-center">Status</th>
                    <th className="px-3 py-3 text-[10px] font-bold uppercase text-theme-muted tracking-wider text-center">Next step</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {reconciliationViewState === "loading" ? (
                    <tr>
                      <td colSpan={reconTableColumnCount} role="status" aria-live="polite" className="px-4 py-12 text-center text-theme-muted">
                        <span className="text-2xl block mb-2 animate-spin" aria-hidden="true">⏳</span>
                        <span className="block font-medium text-theme-body">
                          {reconLoadingSlow
                            ? "This is taking longer than expected."
                            : "Loading deliveries…"}
                        </span>
                        {reconLoadingSlow && (
                          <span className="mt-1 block text-sm">
                            Your filters are still applied. Use Try again if loading does not finish.
                          </span>
                        )}
                      </td>
                    </tr>
                  ) : reconciliationViewState === "error" ? (
                    <tr>
                      <td colSpan={reconTableColumnCount} className="px-4 py-12 text-center text-theme-muted">
                        Delivery results are unavailable. Try again to reload them.
                      </td>
                    </tr>
                  ) : reconciliationViewState === "empty" ? (
                    <tr>
                      <td colSpan={reconTableColumnCount} className="px-4 py-12 text-center text-theme-muted">
                        <div className="mx-auto max-w-xl">
                          <span className="text-3xl block mb-2" aria-hidden="true">🔍</span>
                          <p className="text-base font-semibold text-theme-body">
                            {getPsvReconciliationEmptyMessage(
                              submittedReconSearch,
                              reconPagination?.total_invoices ?? reconData?.summary.total_items ?? 0,
                            )}
                          </p>
                          {submittedReconSearch && (
                            <p className="mt-1 text-sm text-theme-muted">
                              Check the invoice number and try again.
                            </p>
                          )}
                          <div className="mt-4 flex flex-wrap justify-center gap-2">
                            {submittedReconSearch && (
                              <button
                                type="button"
                                onClick={clearReconSearch}
                                className="min-h-10 rounded-lg border border-theme-divider px-4 py-2 text-sm font-semibold text-theme-body hover:bg-theme-surface-2"
                              >
                                Clear search
                              </button>
                            )}
                            {hasServerReconFilters && (
                              <button
                                type="button"
                                onClick={clearReconFilters}
                                className="min-h-10 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600"
                              >
                                Clear all filters
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredReconItems.map((item) => {
                      const badge = reconStatusBadge(item.reconciliation_status);
                      const hasDiscrepancy = item.short_qty > 0 || item.excess_qty > 0 || item.rejected_qty > 0;
                      return (
                        <tr
                          key={item.invoice_line_id}
                          className={`hover:bg-theme-surface-2/40 transition-colors ${
                            hasDiscrepancy ? "bg-rose-950/5" : ""
                          }`}
                        >
                          {/* Invoice Reference & Date */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="font-semibold text-theme-body font-mono text-xs">{item.invoice_no}</div>
                            <div className="text-[10px] text-theme-muted mt-0.5">
                              {item.invoice_date ? new Date(item.invoice_date).toLocaleDateString("en-IN") : "—"}
                            </div>
                          </td>

                          {/* Party / Store */}
                          <td className="px-3 py-3">
                            <div className="font-medium text-theme-body text-xs line-clamp-1">{item.party_name}</div>
                            {item.store_code && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-mono bg-blue-500/15 text-blue-400 border border-blue-500/30">
                                🏬 {item.store_code}
                              </span>
                            )}
                          </td>

                          {/* Product & Dimensions */}
                          <td className="px-3 py-3">
                            <div className="font-medium text-theme-body text-xs line-clamp-1">{getPsvItemDisplayName(item)}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              {item.style_code && item.style_code.trim().toUpperCase() !== item.sku.trim().toUpperCase() && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-theme-surface-3 text-indigo-300 border border-indigo-500/20">
                                  ART: {item.style_code}
                                </span>
                              )}
                              {item.color && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] bg-theme-surface-3 text-amber-300 border border-amber-500/20">
                                  🎨 {item.color}
                                </span>
                              )}
                              {item.size && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-theme-surface-3 text-emerald-300 border border-emerald-500/20">
                                  📐 {item.size}
                                </span>
                              )}
                              {item.barcodes?.length ? (
                                <span className="text-[10px] text-blue-300">Barcode verification</span>
                              ) : (
                                <span className="text-[10px] text-amber-300">Product label verification</span>
                              )}
                            </div>
                          </td>

                          {/* Document Qty */}
                          <td className="px-2.5 py-3 text-right font-mono font-bold text-blue-400">
                            {item.document_qty}
                          </td>

                          {/* Received Qty */}
                          <td className="px-2.5 py-3 text-right font-mono font-bold text-emerald-400">
                            {item.received_qty}
                          </td>

                          {showReconQuantityDetails ? (
                            <>
                              <td className="px-2.5 py-3 text-right font-mono">
                                {item.pending_approval_qty > 0 ? (
                                  <span className="text-amber-300 font-semibold px-1 py-0.5 rounded bg-amber-500/20 border border-amber-500/30">
                                    {item.pending_approval_qty}
                                  </span>
                                ) : <span className="text-theme-muted">0</span>}
                              </td>
                              <td className="px-2.5 py-3 text-right font-mono text-emerald-300">{item.approved_qty}</td>
                              <td className="px-2.5 py-3 text-right font-mono">
                                {item.short_qty > 0 ? (
                                  <span className="text-rose-400 font-bold px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/30">-{item.short_qty}</span>
                                ) : <span className="text-theme-muted">0</span>}
                              </td>
                              <td className="px-2.5 py-3 text-right font-mono">
                                {item.excess_qty > 0 ? (
                                  <span className="text-purple-400 font-bold px-1 py-0.5 rounded bg-purple-500/20">+{item.excess_qty}</span>
                                ) : <span className="text-theme-muted">0</span>}
                              </td>
                              <td className="px-2.5 py-3 text-right font-mono">
                                {item.rejected_qty > 0 ? (
                                  <span className="text-rose-400 font-bold px-1 py-0.5 rounded bg-rose-500/20">{item.rejected_qty}</span>
                                ) : <span className="text-theme-muted">0</span>}
                              </td>
                            </>
                          ) : (
                            <td className="px-2.5 py-3">
                              <div
                                aria-label={getPsvQuantityDifferenceLabels(item).join(", ")}
                                className="flex flex-wrap gap-1"
                              >
                                {getPsvQuantityDifferenceLabels(item).map((label) => {
                                  const tone = label.includes("missing") || label.includes("damaged")
                                    ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                                    : label.includes("awaiting approval")
                                      ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                                      : label.includes("extra")
                                        ? "border-purple-500/30 bg-purple-500/10 text-purple-300"
                                        : "border-theme-divider bg-theme-surface-2 text-theme-muted";
                                  return (
                                    <span key={label} className={`rounded border px-1.5 py-0.5 text-[10px] ${tone}`}>
                                      {label}
                                    </span>
                                  );
                                })}
                              </div>
                            </td>
                          )}

                          {/* Status Badge */}
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.cls}`}>
                              <span>{badge.emoji}</span> {badge.label}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              {/* Manager Approve Button for Pending Events */}
                              {item.pending_approval_qty > 0 && isManagerOrAdmin && item.pending_receipt_ids?.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReceiptQueueStatus("AWAITING_APPROVAL");
                                    setSelectedReceipt(null);
                                    setActiveSubTab("receipts");
                                  }}
                                  className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 font-semibold text-[10px] transition-colors"
                                  title="Open the receipt approval queue"
                                >
                                  Review receipt
                                </button>
                              )}
                              {item.pending_approval_qty > 0 && isManagerOrAdmin && !item.pending_receipt_ids?.length && item.pending_event_ids?.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleApproveEvent(item.pending_event_ids[0], item.product_name)}
                                  disabled={approvingEventId === item.pending_event_ids[0]}
                                  className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 font-semibold text-[10px] transition-colors flex items-center gap-1"
                                  title="Approve this inward delivery into active stock"
                                >
                                  {approvingEventId === item.pending_event_ids[0] ? (
                                    <span className="animate-spin">⏳</span>
                                  ) : (
                                    <span>✅ Approve</span>
                                  )}
                                </button>
                              )}

                              {/* Inward Receive Button */}
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  onClick={() => openReceiveModal(item)}
                                  className="px-2 py-1 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 font-semibold text-[10px] transition-colors flex items-center gap-1"
                                  title={`Open a receipt for invoice ${item.invoice_no}`}
                                >
                                  <span>Receive delivery</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            )}
            {reconPagination && (
              <div className="flex flex-col gap-3 border-t border-theme-divider px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-theme-muted">
                  {reconPagination.total_invoices === 0
                    ? "No invoices found"
                    : `Invoices ${reconInvoicePageStart.toLocaleString("en-IN")}–${reconInvoicePageEnd.toLocaleString("en-IN")} of ${reconPagination.total_invoices.toLocaleString("en-IN")}`}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setReconInvoiceOffset(Math.max(0, reconPagination.invoice_offset - reconPagination.invoice_limit))}
                    disabled={loadingRecon || reconPagination.invoice_offset === 0}
                    className="min-h-10 rounded-lg border border-theme-divider px-4 py-2 text-sm font-semibold text-theme-body hover:bg-theme-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setReconInvoiceOffset(reconPagination.invoice_offset + reconPagination.invoice_limit)}
                    disabled={loadingRecon || !reconPagination.has_more}
                    className="min-h-10 rounded-lg border border-theme-divider px-4 py-2 text-sm font-semibold text-theme-body hover:bg-theme-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          MODAL: RECORD INWARD PHYSICAL GOODS RECEIPT
      ══════════════════════════════════════════════════════════════════════ */}
      {selectedItemForReceive && receiveModalOpen && false && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-theme-surface-1 border border-theme-divider rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col my-8 animate-in fade-in duration-200">
            {/* Modal Header */}
            <div className="p-4 border-b border-theme-divider flex items-center justify-between bg-theme-surface-2">
              <div>
                <h4 className="font-bold text-sm text-theme-body flex items-center gap-2">
                  <span>📥</span> Record Inward Goods Receipt
                </h4>
                <p className="text-[11px] text-theme-muted mt-0.5">
                  Tax Invoice: <span className="font-mono text-blue-400 font-semibold">{receiveForm.invoice_no}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiveModalOpen(false)}
                className="text-theme-muted hover:text-theme-body p-1 rounded-lg hover:bg-theme-surface-3 text-sm"
              >
                ✕
              </button>
            </div>

            {/* Modal Body / Form */}
            <form onSubmit={handleReceiveSubmit} className="p-5 space-y-4">
              {/* Item Info Banner */}
              {selectedItemForReceive && (
                <div className="bg-theme-surface-3/50 border border-theme-divider rounded-xl p-3 text-xs space-y-1.5">
                  <div className="font-semibold text-theme-body text-sm">
                    {selectedItemForReceive ? getPsvItemDisplayName(selectedItemForReceive) : ""}
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {selectedItemForReceive?.style_code &&
                      selectedItemForReceive?.style_code?.trim().toUpperCase() !== selectedItemForReceive?.sku?.trim().toUpperCase() && (
                      <span className="text-indigo-300">ART: {selectedItemForReceive?.style_code}</span>
                    )}
                    {selectedItemForReceive?.color && (
                      <span className="text-amber-300">Color: {selectedItemForReceive?.color}</span>
                    )}
                    {selectedItemForReceive?.size && (
                      <span className="text-emerald-300">Size: {selectedItemForReceive?.size}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-1 border-t border-theme-divider/50 text-center font-mono text-[11px]">
                    <div>
                      <span className="text-theme-muted block text-[9px] uppercase">Invoice Qty</span>
                      <span className="font-bold text-blue-400">{selectedItemForReceive?.document_qty} pcs</span>
                    </div>
                    <div>
                      <span className="text-theme-muted block text-[9px] uppercase">Received</span>
                      <span className="font-bold text-emerald-400">{selectedItemForReceive?.received_qty} pcs</span>
                    </div>
                    <div>
                      <span className="text-theme-muted block text-[9px] uppercase">Pending Approval</span>
                      <span className="font-bold text-amber-300">{selectedItemForReceive?.pending_approval_qty} pcs</span>
                    </div>
                    <div>
                      <span className="text-theme-muted block text-[9px] uppercase">Approved</span>
                      <span className="font-bold text-emerald-300">{selectedItemForReceive?.approved_qty} pcs</span>
                    </div>
                    <div>
                      <span className="text-theme-muted block text-[9px] uppercase">Remaining Due</span>
                      <span className="font-bold text-rose-300">{remainingInvoiceQty} pcs</span>
                    </div>
                  </div>
                  <p className="text-[10px] text-theme-muted">
                    Pending and approved are previous receipt statuses; they are shown for reference, not added to this receipt.
                  </p>
                </div>
              )}

              {selectedItemForReceive && selectedItemBarcodes.length > 0 ? (
                <section className="rounded-xl border border-blue-500/30 bg-blue-950/15 p-3 space-y-3">
                  <div>
                    <div>
                      <h5 className="text-xs font-semibold text-theme-body">Verify items by barcode</h5>
                      <p className="mt-1 text-[10px] text-theme-muted">
                        Barcode scanning is required for this item. Scan each physical unit, including rejected pieces.
                      </p>
                    </div>
                  </div>
                  <input
                    ref={barcodeInputRef}
                    type="text"
                    autoFocus
                    inputMode="none"
                    autoComplete="off"
                    aria-label="Scan item barcode"
                    placeholder="Scan barcode and press Enter"
                    value={barcodeInput}
                    onChange={(event) => setBarcodeInput(event.target.value)}
                    onKeyDown={handleBarcodeScan}
                    className="w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-sm font-mono text-theme-body focus:border-blue-500 focus:outline-none"
                  />
                  {barcodeScanError && <p role="alert" className="text-[11px] text-rose-400">{barcodeScanError}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span className="text-theme-muted">
                      Scanned: <strong className="text-blue-300">{totalScannedBarcodeQty}</strong>
                      {" "}· Accepted: <strong className="text-emerald-300">{receiveForm.received_qty}</strong>
                      {" "}· Rejected: <strong className="text-rose-300">{receiveForm.rejected_qty}</strong>
                    </span>
                    <span className={
                      totalScannedBarcodeQty === remainingInvoiceQty && totalScannedBarcodeQty > 0
                        ? "text-emerald-300"
                        : totalScannedBarcodeQty === 0 && remainingInvoiceQty === 0
                          ? "text-theme-muted"
                          : "text-amber-300"
                    }>
                      {totalScannedBarcodeQty === remainingInvoiceQty && totalScannedBarcodeQty > 0
                        ? "Matches remaining invoice qty"
                        : totalScannedBarcodeQty === 0 && remainingInvoiceQty === 0
                          ? "No invoice balance due"
                          : `Invoice balance: ${remainingInvoiceQty} pcs — note any difference below`}
                    </span>
                  </div>
                  {Object.entries(scannedBarcodeCounts).length > 0 && (
                    <div className="space-y-1 border-t border-theme-divider/50 pt-2">
                      {Object.entries(scannedBarcodeCounts).map(([barcode, count], index) => (
                        <div key={barcode} className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="text-theme-body">Barcode scan {index + 1} × {count}</span>
                          <button
                            type="button"
                            onClick={() => undoBarcodeScan(barcode)}
                            className="rounded border border-rose-500/30 px-2 py-1 text-rose-300 hover:bg-rose-500/10"
                            aria-label={`Undo one barcode scan for ${selectedItemForReceive ? getPsvItemDisplayName(selectedItemForReceive) : "item"}`}
                          >
                            Undo one
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {hasBarcodeScanCorrection && (
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-semibold text-amber-200">
                        Why was a scan undone? <span className="text-rose-300">*</span>
                      </span>
                      <input
                        type="text"
                        value={scanCorrectionReason}
                        onChange={(event) => setScanCorrectionReason(event.target.value)}
                        placeholder="For example: duplicate scan or wrong label scanned"
                        className="w-full rounded-lg border border-amber-500/30 bg-theme-surface-2 px-3 py-2 text-xs text-theme-body focus:border-amber-500 focus:outline-none"
                        required
                      />
                    </label>
                  )}
                </section>
              ) : selectedItemForReceive ? (
                <section className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-3 space-y-2">
                  <p className="text-[11px] text-amber-200">
                    No barcode is registered. Verify the product label by scanning or entering its product code before quantity entry.
                  </p>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold text-theme-body">
                      Confirm product label code
                    </span>
                    <input
                      type="password"
                      autoComplete="off"
                      aria-label="Confirm product label code"
                      placeholder="Scan or enter product code from the label"
                      value={skuConfirmation}
                      onChange={(event) => setSkuConfirmation(event.target.value)}
                      className="w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-sm font-mono text-theme-body focus:border-amber-500 focus:outline-none"
                    />
                  </label>
                  {skuConfirmation && (
                    <p role={manualSkuConfirmed ? "status" : "alert"} className={`text-[10px] ${manualSkuConfirmed ? "text-emerald-300" : "text-rose-300"}`}>
                      {manualSkuConfirmed ? "Product label verified. Enter the manually counted quantities." : "Product label code does not match the invoice item."}
                    </p>
                  )}
                  {manualSkuConfirmed && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setReceiveForm((form) => ({ ...form, received_qty: remainingInvoiceQty }))}
                        className="rounded-lg border border-blue-500/30 px-3 py-1.5 text-[10px] font-semibold text-blue-300 hover:bg-blue-500/10"
                      >
                        Prefill remaining due ({remainingInvoiceQty})
                      </button>
                      <span className="text-[10px] text-theme-muted">
                        Prefill is editable. Enter the physical count if it differs.
                      </span>
                    </div>
                  )}
                </section>
              ) : null}

              {/* Quantities Grid */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-theme-body mb-1">
                    Accepted Quantity <span className="text-emerald-400">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={receiveForm.received_qty}
                    readOnly={useBarcodeScanning}
                    disabled={!useBarcodeScanning && !manualSkuConfirmed}
                    onChange={(e) => setReceiveForm({ ...receiveForm, received_qty: Number(e.target.value) })}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm font-mono text-emerald-400 font-bold focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-theme-muted block mt-0.5">
                    {useBarcodeScanning ? "Calculated from scans minus rejected units" : "Manually counted, saleable units"}
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-theme-body mb-1">
                    Damaged / Rejected Quantity
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    max={useBarcodeScanning ? totalScannedBarcodeQty : undefined}
                    value={receiveForm.rejected_qty}
                    disabled={!useBarcodeScanning && !manualSkuConfirmed}
                    onChange={(e) => {
                      const value = Number(e.target.value);
                      const scannedQty = totalScannedBarcodeQty;
                      setRejectedQty(useBarcodeScanning ? Math.min(value, scannedQty) : value);
                    }}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm font-mono text-rose-400 font-bold focus:outline-none focus:border-rose-500"
                  />
                  <span className="text-[10px] text-theme-muted block mt-0.5">
                    Defective, stained, or broken pieces
                  </span>
                </div>
              </div>

              {/* Rejection Reason (shown if rejected_qty > 0) */}
              {receiveForm.rejected_qty > 0 && (
                <div>
                  <label className="block text-[11px] font-semibold text-theme-body mb-1">
                    Inspection Rejection Reason <span className="text-rose-400">*</span>
                  </label>
                  <select
                    value={receiveForm.rejection_reason}
                    onChange={(e) => setReceiveForm({ ...receiveForm, rejection_reason: e.target.value })}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-xs text-theme-body focus:outline-none focus:border-rose-500 mb-1.5"
                    required
                  >
                    <option value="">Select failure cause…</option>
                    <option value="Packaging Torn / Crushed">Transit Damage — Packaging Torn / Crushed</option>
                    <option value="Fabric Stained / Soiled">Quality Defect — Fabric Stained / Soiled</option>
                    <option value="Stitching / Button Defect">Manufacturing Defect — Stitching / Button</option>
                    <option value="Barcode Label Missing / Unreadable">Labeling — Barcode Missing / Unreadable</option>
                    <option value="Wrong Size / Color Variant Delivered">Wrong Product — Variant Discrepancy</option>
                    <option value="Other / Audit Hold">Other — Audit Quarantine</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-theme-body mb-1">Receipt reference</label>
                <input
                  type="text"
                  placeholder="Optional delivery / challan reference"
                  value={receiveForm.receipt_reference}
                  onChange={(e) => setReceiveForm({ ...receiveForm, receipt_reference: e.target.value })}
                  className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-1.5 text-xs text-theme-body focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Receiving Remarks */}
              <div>
                <label className="block text-[11px] font-semibold text-theme-body mb-1">
                  Delivery / Inspection Remarks {hasReceiptQtyDiscrepancy && <span className="text-rose-400">*</span>}
                </label>
                <textarea
                  rows={2}
                  placeholder={
                    hasReceiptQtyDiscrepancy
                      ? "Required: explain the difference from the invoice balance…"
                      : "Notes from delivery gate or carton inspection…"
                  }
                  value={receiveForm.remarks}
                  onChange={(e) => setReceiveForm({ ...receiveForm, remarks: e.target.value })}
                  required={hasReceiptQtyDiscrepancy}
                  className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-1.5 text-xs text-theme-body focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Immediate Manager Approval Checkbox */}
              {isManagerOrAdmin && (
                <div className="bg-amber-950/20 border border-amber-500/30 rounded-xl p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="autoApproveToggle"
                      checked={receiveForm.auto_approve}
                      onChange={(e) => setReceiveForm({ ...receiveForm, auto_approve: e.target.checked })}
                      className="rounded border-theme-divider text-amber-500 focus:ring-amber-400"
                    />
                    <label htmlFor="autoApproveToggle" className="text-xs font-semibold text-amber-300 cursor-pointer">
                      Manager Sign-Off — Immediate Live Stock Credit
                    </label>
                  </div>
                  <span className="text-[10px] text-theme-muted">
                    {receiveForm.auto_approve ? "Skips quarantine" : "Will require manual review"}
                  </span>
                </div>
              )}

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-theme-divider">
                <button
                  type="button"
                  onClick={() => setReceiveModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-theme-muted hover:text-theme-body hover:bg-theme-surface-2 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingReceipt ||
                    (selectedItemBarcodes.length > 0
                      ? Object.keys(scannedBarcodeCounts).length === 0
                      : !manualSkuConfirmed)
                  }
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/30 transition-all flex items-center gap-1.5"
                >
                  {isSubmittingReceipt ? (
                    <>
                      <span className="animate-spin">⏳</span> Recording Receipt…
                    </>
                  ) : (
                    <>
                      <span>💾</span> Confirm & Record Inward
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
};
