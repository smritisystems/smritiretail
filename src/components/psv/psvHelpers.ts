/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * @SmritiCapability({ entity: "warehouse", capability: "warehouse.wave_planning", role: "ADAPTER", canonicalOwner: "src/components/PsvTab.tsx" })
 */

import {
  PSVParty,
  PSVPartySkuTracking,
  PSVQuantityReconciliationItem,
} from "../../types.ts";

export type PSVReceiptScan = { barcode: string; disposition: "accepted" | "rejected" };
export const PSV_RECONCILIATION_INVOICE_PAGE_SIZE = 25;

export interface PSVReceiptLineDraft {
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

export interface PSVReceiptInvoiceLinePayload {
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

export interface StoredPsvReceiptDraft {
  clientIdempotencyKey: string;
  lineDrafts: Record<string, PSVReceiptLineDraft>;
  receiptReference?: string;
  remarks?: string;
}

export function getPsvReceiptDraftStorageKey(invoiceId: string): string {
  const companyId = typeof window !== "undefined"
    ? window.localStorage.getItem("smriti_company_id") || "COMP-001"
    : "COMP-001";
  return `psv_draft:${companyId}:${invoiceId}`;
}

export function createPsvReceiptIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `psv-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function emptyReceiptDraft(): PSVReceiptLineDraft {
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

export type ReceiptQuantityDraft = Pick<PSVReceiptLineDraft, "received_qty" | "rejected_qty" | "scans"> &
  Partial<Pick<PSVReceiptLineDraft, "barcodePrefillConfirmed">>;

export function getReceiptLineQuantity(draft: ReceiptQuantityDraft, disposition: "accepted" | "rejected") {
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

export function getPsvItemDisplayName(item: PSVQuantityReconciliationItem | null | undefined): string {
  if (!item) return "Invoice item";
  const productName = item.product_name.trim();
  const itemCode = item.sku.trim();
  if (!itemCode || !productName.toUpperCase().endsWith(itemCode.toUpperCase())) {
    return productName || "Invoice item";
  }
  return productName.slice(0, -itemCode.length).replace(/[\s|·:–—-]+$/, "").trim() || "Invoice item";
}

export function getPsvReceiptGroupKey(item: PSVQuantityReconciliationItem) {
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

export type PSVReceiptMode = "prefill" | "csv";
export type PSVReceiptDisplayMode = "wide" | "fullscreen";
export type PSVReconciliationDisplayMode = "cards" | "table";
export type PSVOverviewDataView = "stores" | "articles" | "sizes" | "colors";
export type PSVPartnerDetailTab = "overview" | "receiving" | "stock" | "ledger";
export type PSVPartnerDirectoryFilter = "all" | "low_stock" | "within_range" | "no_stock";
export type PSVPartnerDirectoryView = "cards" | "table";
export type PSVPartnerDirectorySort = "action_stock" | "stock_desc" | "name";
export const MAX_CSV_BARCODE_UNITS = 10000;
export type PSVReceiptColumn = "article" | "color" | "size" | "scanned" | "rejected" | "reason" | "verification";

export const getSkuSentQty = (sku: PSVPartySkuTracking) => sku.billedQty ?? sku.invoicedQty;
export const getSkuSoldQty = (sku: PSVPartySkuTracking) => sku.soldQty ?? sku.confirmedSoldQty;
export const getSkuReturnedQty = (sku: PSVPartySkuTracking) => sku.returnedStockQty ?? sku.returnedQty;
export const getPartyCityState = (party: PSVParty) =>
  [party.city?.trim(), party.state?.trim()].filter(Boolean).join(", ") || "—";

/* ─────────────────────────────────────────────────────────
   HELPERS — Plain-language signals
───────────────────────────────────────────────────────── */

/** Returns an emoji + colour class for a party's health status */
export function statusSignal(status: PSVParty["status"]) {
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
export function sellThroughMessage(pct: number): string {
  if (pct >= 80) return "Most sent units are reported sold; check the reporting period.";
  if (pct >= 50) return "More than half of sent units are reported sold.";
  if (pct >= 25) return "Less than half of sent units are reported sold.";
  return "Few sent units are reported sold; confirm partner reporting.";
}

/** Plain-language colour for sell-through badge */
export function sellThroughColour(pct: number): string {
  if (pct >= 70) return "bg-emerald-500/20 text-emerald-400 border-emerald-500/40";
  if (pct >= 40) return "bg-amber-500/20 text-amber-400 border-amber-500/40";
  return "bg-rose-500/20 text-rose-400 border-rose-500/40";
}

/** Weeks of cover colour */
export function weeksColour(weeks: number): string {
  if (weeks >= 4) return "text-emerald-400";
  if (weeks >= 2) return "text-amber-400";
  return "text-rose-400";
}

/** Visual pill for PSV quantity reconciliation status */
export function reconStatusBadge(status: PSVQuantityReconciliationItem["reconciliation_status"]) {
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
export function tipForParty(p: PSVParty): { icon: string; title: string; body: string } {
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
