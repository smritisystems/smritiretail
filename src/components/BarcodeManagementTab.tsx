/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.60.0
 * Created      : 2026-08-28
 * Modified     : 2026-10-03 (v6.60.0 — Integrated GridInputEngine RFC 4180 parsing and clipboard paste)
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpCircle, Barcode, CheckCircle2, Link2, Plus, RefreshCw, Search, ShieldCheck, XCircle } from "lucide-react";
import { apiFetchV1 } from "../lib/apiFetchV1.ts";
import { toFriendlyError } from "../utils/userMessages.ts";
import { CanonicalInlineInput } from "./global/CanonicalInlineInput.tsx";
import { GridInputEngine } from "../services/gridInput/gridInputEngine.ts";

type BarcodeRecord = {
  id: string;
  barcode: string;
  barcode_type: string;
  status: "UNASSIGNED" | "ASSIGNED" | "QUARANTINED" | "CONFLICT" | "RETIRED";
  source: string;
  item_code?: string | null;
  variant_sku?: string | null;
  item_name?: string | null;
  is_primary?: boolean | null;
};

type BarcodeMetrics = {
  total: number;
  assigned: number;
  waiting: number;
  needs_review: number;
  blocked: number;
  retired: number;
};

type DetectionHint = {
  detected: boolean;
  confidence: string;
  candidates: string[];
  reason: string;
};

type CsvRow = {
  barcode: string;
  sku: string;
  classificationCode?: string;
  state: "READY" | "INVALID" | "DUPLICATE" | "UNKNOWN_SKU" | "IMPORTED" | "ERROR";
  message?: string;
};

export interface ParsedBarcodeRow {
  barcode: string;
  sku: string;
  classificationCode?: string;
  state: "READY" | "INVALID";
}

export interface BulkPromotePreviewRow {
  barcode: string;
  barcode_id?: string | null;
  variant_id?: string | null;
  variant_sku?: string | null;
  item_name?: string | null;
  current_classification?: string | null;
  assignment_status?: string | null;
  is_primary?: boolean;
  stock_qty?: number;
  can_delete?: boolean;
  current_allow_print?: boolean | null;
  projected_allow_print?: boolean | null;
  print_effect?: string | null;
  state:
    | "READY"
    | "ALREADY_GS1"
    | "NOT_FOUND"
    | "SYNTHETIC_BLOCKED"
    | "INVALID_GS1_FORMAT"
    | "CONFLICT_VARIANT_HAS_GS1"
    | "PROMOTED";
  message: string;
  conflicting_gs1_barcode?: string | null;
}

export interface BulkPromotePreviewSummary {
  total_submitted: number;
  unique_count: number;
  duplicate_count: number;
  ready_count: number;
  already_gs1_count: number;
  blocked_count: number;
  rows: BulkPromotePreviewRow[];
}

export function extractBarcodesForBulkPromote(text: string): string[] {
  if (!text || !text.trim()) return [];
  const parsed = parseBarcodeDelimitedText(text);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of parsed) {
    const val = (row.barcode || "").trim();
    if (!val) continue;
    const key = val.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(val);
    }
  }
  return out;
}

export function parseBarcodeDelimitedText(text: string): ParsedBarcodeRow[] {
  if (!text || !text.trim()) return [];
  const parsed = GridInputEngine.parseDelimitedText(text);
  const matrix = parsed.matrix;
  if (!matrix.length) return [];

  const BARCODE_ALIASES = new Set([
    "barcode",
    "barcodeno",
    "barcode_no",
    "bar_code",
    "ean",
    "ean13",
    "ean_13",
    "upc",
    "upca",
    "code",
    "itembarcode",
  ]);
  const SKU_ALIASES = new Set([
    "sku",
    "sku_code",
    "skucode",
    "item_code",
    "itemcode",
    "variant_sku",
    "product_code",
    "item_no",
    "itemno",
  ]);

  const CLASS_ALIASES = new Set([
    "classification",
    "classificationcode",
    "barcodeclassification",
    "barcodeclass",
    "type",
    "barcodetype",
  ]);

  const normalize = (val: string) => val.toLowerCase().replace(/[\s_\-]/g, "");

  const row0 = matrix[0] || [];
  let barcodeIndex = row0.findIndex((cell) => BARCODE_ALIASES.has(normalize(cell)));
  let skuIndex = row0.findIndex((cell) => SKU_ALIASES.has(normalize(cell)));
  let classIndex = row0.findIndex((cell) => CLASS_ALIASES.has(normalize(cell)));

  let dataRows: string[][];
  if (barcodeIndex >= 0) {
    // Row 0 has a recognized header
    dataRows = matrix.slice(1);
  } else {
    // Headerless fallback: col 0 is barcode, col 1 is sku (if exists), col 2 is classification
    barcodeIndex = 0;
    skuIndex = 1;
    classIndex = 2;
    dataRows = matrix;
  }

  const results: ParsedBarcodeRow[] = [];
  for (const row of dataRows) {
    const rawBarcode = (row[barcodeIndex] || "").trim();
    const rawSku = skuIndex >= 0 && skuIndex < row.length ? (row[skuIndex] || "").trim() : "";
    const rawCls = classIndex >= 0 && classIndex < row.length ? (row[classIndex] || "").trim() : "";
    const normCls = rawCls.toUpperCase();
    const classificationCode =
      normCls === "GS1"
        ? "GS1"
        : normCls === "EAN" || normCls === "EAN13" || normCls === "EAN-13"
          ? "EAN"
          : normCls === "UNREGISTERED" || normCls === "INTERNAL"
            ? "UNREGISTERED"
            : rawCls
              ? normCls
              : undefined;
    if (!rawBarcode && !rawSku) continue;
    results.push({
      barcode: rawBarcode,
      sku: rawSku,
      classificationCode,
      state: rawBarcode ? "READY" : "INVALID",
    });
  }
  return results;
}

const statusStyles: Record<BarcodeRecord["status"], string> = {
  UNASSIGNED: "text-amber-300 bg-amber-400/10 border-amber-400/20",
  ASSIGNED: "text-emerald-300 bg-emerald-400/10 border-emerald-400/20",
  QUARANTINED: "text-orange-300 bg-orange-400/10 border-orange-400/20",
  CONFLICT: "text-red-300 bg-red-400/10 border-red-400/20",
  RETIRED: "text-slate-300 bg-slate-400/10 border-slate-400/20",
};

const statusLabels: Record<BarcodeRecord["status"], string> = {
  UNASSIGNED: "Waiting for assignment",
  ASSIGNED: "Linked",
  QUARANTINED: "Blocked",
  CONFLICT: "Needs review",
  RETIRED: "Retired",
};

export const BarcodeManagementTab: React.FC = () => {
  const [records, setRecords] = useState<BarcodeRecord[]>([]);
  const [metrics, setMetrics] = useState<BarcodeMetrics>({ total: 0, assigned: 0, waiting: 0, needs_review: 0, blocked: 0, retired: 0 });
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [barcode, setBarcode] = useState("");
  const [barcodeSource, setBarcodeSource] = useState("GS1 / Supplier-issued");
  const [classificationCode, setClassificationCode] = useState("GS1");
  const [classificationOptions, setClassificationOptions] = useState<Array<{ code: string; name: string }>>([
    { code: "GS1", name: "GS1" },
    { code: "UNREGISTERED", name: "Unregistered" },
    { code: "EAN", name: "EAN" },
  ]);
  const [barcodeType, setBarcodeType] = useState("EAN13");
  const [barcodePurpose, setBarcodePurpose] = useState("RETAIL");
  const [encodingStandard, setEncodingStandard] = useState("NONE");
  const [variantSku, setVariantSku] = useState("");
  const [itemCode, setItemCode] = useState("");
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [detectionHint, setDetectionHint] = useState<DetectionHint | null>(null);
  const [csvRows, setCsvRows] = useState<CsvRow[]>([]);
  const [approvalReason, setApprovalReason] = useState("Approved GS1 registry import");
  const [promoteInputText, setPromoteInputText] = useState("");
  const [promoteReason, setPromoteReason] = useState("Verified vendor GS1 GTIN batch");
  const [promoteToPrimary, setPromoteToPrimary] = useState(true);
  const [promotePreview, setPromotePreview] = useState<BulkPromotePreviewSummary | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  const loadRecords = async () => {
    const params = new URLSearchParams({ limit: "500" });
    if (query.trim()) params.set("q", query.trim());
    if (status) params.set("status", status);
    const [data, metricData] = await Promise.all([
      apiFetchV1(`/barcode-registry?${params.toString()}`),
      apiFetchV1("/barcode-registry/metrics"),
    ]);
    setRecords(Array.isArray(data) ? data : []);
    if (metricData && typeof metricData === "object") setMetrics(metricData as BarcodeMetrics);
  };

  useEffect(() => {
    void loadRecords().catch((error: Error) => setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't load barcodes right now. Please try again.") }));
  }, [query, status]);

  useEffect(() => {
    apiFetchV1("/masters/lookup/barcode_classification/values?activeOnly=true")
      .then((res) => {
        if (Array.isArray(res) && res.length > 0) {
          setClassificationOptions(res.map((v: any) => ({ code: String(v.code).toUpperCase(), name: String(v.name || v.code) })));
        }
      })
      .catch(() => {});
  }, []);

  const intake = async () => {
    if (!barcode.trim()) return;
    setBusy(true);
    try {
      const detection = await apiFetchV1(`/barcode-registry/detect?q=${encodeURIComponent(barcode.trim())}`);
      if (detection && typeof detection === "object") setDetectionHint(detection as DetectionHint);
      await apiFetchV1("/barcode-registry/intake", {
        method: "POST",
        body: JSON.stringify({
          barcode: barcode.trim(),
          barcode_type: barcodeType,
          barcode_purpose: barcodePurpose,
          encoding_standard: classificationCode === "GS1" ? "GS1" : encodingStandard,
          classification_code: classificationCode,
          source: barcodeSource === "GS1 / Supplier-issued" ? "GS1_IMPORT" : barcodeSource === "My business / Internal" ? "INTERNAL" : "OTHER",
        }),
      });
      setBarcode("");
      setNotice({ kind: "success", text: "Barcode added to the unassigned queue." });
      await loadRecords();
    } catch (error) {
      setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't add that barcode right now. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const scanNext = () => {
    setBarcode("");
    setDetectionHint(null);
    setNotice(null);
    window.requestAnimationFrame(() => barcodeInputRef.current?.focus());
  };

  const processDelimitedBarcodeText = async (text: string) => {
    const parsedRows = parseBarcodeDelimitedText(text);
    if (!parsedRows.length) {
      setCsvRows([]);
      setNotice({ kind: "error", text: "Import contains no valid barcode data." });
      return;
    }
    setBusy(true);
    try {
      const preview = await apiFetchV1("/barcode-registry/bulk/preview", {
        method: "POST",
        body: JSON.stringify({
          rows: parsedRows.map((row) => ({
            barcode: row.barcode,
            sku: row.sku || undefined,
            barcode_type: "EAN13",
            barcode_purpose: "RETAIL",
            encoding_standard: (row.classificationCode || classificationCode) === "GS1" ? "GS1" : "NONE",
            classification_code: row.classificationCode || classificationCode,
            source: (row.classificationCode || classificationCode) === "GS1" ? "GS1_IMPORT" : "MANUAL",
          })),
        }),
      });
      const previewRows = Array.isArray(preview?.rows) ? preview.rows : [];
      setCsvRows(
        previewRows.map((row: { barcode: string; sku?: string | null; state: CsvRow["state"]; message?: string }, idx: number) => ({
          barcode: row.barcode,
          sku: row.sku || "",
          classificationCode: parsedRows[idx]?.classificationCode || classificationCode,
          state: row.state,
          message: row.message,
        }))
      );
      setNotice({
        kind: "success",
        text: `${preview?.ready || 0} row${preview?.ready === 1 ? "" : "s"} ready; review rejected rows before committing.`,
      });
    } catch (error) {
      setCsvRows([]);
      setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't preview this barcode file. Check the format and try again.") });
    } finally {
      setBusy(false);
    }
  };

  const handleCsvFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await processDelimitedBarcodeText(text);
    event.target.value = "";
  };

  const handleImportPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const clipboardData = event.clipboardData.getData("text/plain");
    if (!clipboardData || !clipboardData.trim()) return;
    if (clipboardData.includes("\n") || clipboardData.includes("\t") || clipboardData.includes(",")) {
      event.preventDefault();
      void processDelimitedBarcodeText(clipboardData);
    }
  };

  const importCsv = async () => {
    const readyRows = csvRows.filter((row) => row.state === "READY");
    if (!readyRows.length || !approvalReason.trim()) return;
    setBusy(true);
    try {
      const result = await apiFetchV1("/barcode-registry/bulk/commit", {
        method: "POST",
        body: JSON.stringify({
          rows: readyRows.map((row) => ({
            barcode: row.barcode,
            sku: row.sku || undefined,
            barcode_type: "EAN13",
            barcode_purpose: "RETAIL",
            encoding_standard: (row.classificationCode || classificationCode) === "GS1" ? "GS1" : "NONE",
            classification_code: row.classificationCode || classificationCode,
            source: (row.classificationCode || classificationCode) === "GS1" ? "GS1_IMPORT" : "MANUAL",
          })),
          approval_reason: approvalReason.trim(),
        }),
      });
      setCsvRows(csvRows.map((row) => row.state === "READY" ? { ...row, state: "IMPORTED", message: "Imported successfully" } : row));
      setNotice({ kind: "success", text: `${result?.imported || readyRows.length} barcode${readyRows.length === 1 ? "" : "s"} committed after approval.` });
      await loadRecords();
    } catch (error) {
      setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't save these barcodes right now. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const previewBulkPromoteGs1 = async () => {
    const barcodes = extractBarcodesForBulkPromote(promoteInputText);
    if (!barcodes.length) {
      setPromotePreview(null);
      setNotice({ kind: "error", text: "Paste one or more barcodes to validate for GS1 promotion." });
      return;
    }
    setBusy(true);
    try {
      const preview = await apiFetchV1("/item-domain/item-barcodes/bulk-reclassify/preview", {
        method: "POST",
        body: JSON.stringify({
          barcodes,
          classification_code: "GS1",
        }),
      });
      setPromotePreview(preview as BulkPromotePreviewSummary);
      setNotice({
        kind: "success",
        text: `GS1 check complete: ${preview?.ready_count || 0} ready, ${preview?.blocked_count || 0} blocked, ${preview?.already_gs1_count || 0} already GS1.`,
      });
    } catch (error) {
      setPromotePreview(null);
      setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't check these barcodes right now. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const commitBulkPromoteGs1 = async () => {
    const readyBarcodes = (promotePreview?.rows || [])
      .filter((r) => r.state === "READY")
      .map((r) => r.barcode);
    if (!readyBarcodes.length) {
      setNotice({ kind: "error", text: "No READY barcodes to promote. Run validation preview first." });
      return;
    }
    if (promoteReason.trim().length < 3) {
      setNotice({ kind: "error", text: "Enter a governance reason (at least 3 characters) before committing." });
      return;
    }
    setBusy(true);
    try {
      const result: any = await apiFetchV1("/item-domain/item-barcodes/bulk-reclassify/commit", {
        method: "POST",
        body: JSON.stringify({
          barcodes: readyBarcodes,
          classification_code: "GS1",
          reason: promoteReason.trim(),
          promote_to_primary: promoteToPrimary,
        }),
      });
      const promotedSet = new Set<string>(
        Array.isArray(result?.promoted_barcodes) ? result.promoted_barcodes : readyBarcodes
      );
      setPromotePreview((prev) =>
        prev
          ? {
              ...prev,
              ready_count: 0,
              rows: prev.rows.map((r) =>
                promotedSet.has(r.barcode) ? { ...r, state: "PROMOTED", message: "Promoted to GS1" } : r
              ),
            }
          : null
      );
      setNotice({
        kind: "success",
        text: `${result?.promoted_count ?? readyBarcodes.length} barcode(s) promoted to GS1 with WORM audit.`,
      });
      await loadRecords();
    } catch (error) {
      setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't update those barcodes right now. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const handleBarcodeKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void intake();
    }
  };

  const assign = async () => {
    if (!selectedId || (!variantSku.trim() && !itemCode.trim()) || (variantSku.trim() && itemCode.trim())) return;
    setBusy(true);
    try {
      await apiFetchV1(`/barcode-registry/${selectedId}/assign`, {
        method: "POST",
        body: JSON.stringify({
          variant_sku: variantSku.trim() || undefined,
          item_code: itemCode.trim() || undefined,
          reason: "GS1 barcode linked from Barcode Management",
        }),
      });
      setSelectedId("");
      setVariantSku("");
      setItemCode("");
      setNotice({ kind: "success", text: "Barcode assigned permanently to the selected stock identity." });
      await loadRecords();
    } catch (error) {
      setNotice({ kind: "error", text: toFriendlyError(error, "We couldn't link this barcode to the item. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const selected = records.find((record) => record.id === selectedId);
  const metricValues: Record<BarcodeRecord["status"], number> = {
    UNASSIGNED: metrics.waiting,
    ASSIGNED: metrics.assigned,
    CONFLICT: metrics.needs_review,
    QUARANTINED: metrics.blocked,
    RETIRED: metrics.retired,
  };

  return (
    <div className="h-full overflow-auto bg-theme-base text-theme-body p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-theme-body">
            <Barcode size={22} className="text-emerald-400" />
            <h1 className="text-xl font-bold">Barcode Management</h1>
          </div>
          <p className="text-xs text-theme-muted mt-1">Register GS1 barcodes and link them to canonical stock identities.</p>
        </div>
        <button type="button" onClick={() => void loadRecords()} className="p-2 rounded-lg border border-theme-divider hover:bg-theme-surface-2" title="Refresh registry">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {(["UNASSIGNED", "ASSIGNED", "CONFLICT", "QUARANTINED", "RETIRED"] as const).map((key) => (
          <button key={key} type="button" onClick={() => setStatus(status === key ? "" : key)} className={`text-left border rounded-lg p-3 ${status === key ? "border-emerald-400/50" : "border-theme-divider"} bg-theme-surface-1`}>
            <div className="text-[10px] text-theme-muted uppercase">{key}</div>
            <div className="text-2xl font-bold mt-1">{metricValues[key]}</div>
          </button>
        ))}
      </div>

      {notice && (
        <div className={`flex items-center gap-2 text-xs px-3 py-2 rounded-lg border ${notice.kind === "success" ? "text-emerald-300 border-emerald-400/20 bg-emerald-400/10" : "text-red-300 border-red-400/20 bg-red-400/10"}`}>
          {notice.kind === "success" ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          {notice.text}
          <button type="button" className="ml-auto" onClick={() => setNotice(null)}><XCircle size={15} /></button>
        </div>
      )}

      {detectionHint && (
        <div className="border border-sky-400/20 bg-sky-400/10 rounded-lg px-3 py-2 text-xs text-sky-200">
          <span className="font-semibold">Barcode check:</span> {detectionHint.candidates.join(" / ")} ({detectionHint.confidence.toLowerCase()} confidence). {detectionHint.reason}
        </div>
      )}

      <div className="grid xl:grid-cols-[1fr_360px] gap-5">
        <section className="border border-theme-divider rounded-xl bg-theme-surface-1 overflow-hidden">
          <div className="p-3 border-b border-theme-divider flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted" />
              {/* EXC-0001 RETIRED: barcode_registry_search -> CanonicalInlineInput */}
              <CanonicalInlineInput
                fieldId="product.barcode"
                canonicalKey="barcode"
                fallbackLabel="Search barcode registry"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search GS1 barcode..."
                className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select data-field-key="barcode_registry_status" aria-label="Barcode status" value={status} onChange={(event) => setStatus(event.target.value)} className="bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm">
              <option value="">All statuses</option>
              <option value="UNASSIGNED">Unassigned</option>
              <option value="ASSIGNED">Assigned</option>
              <option value="CONFLICT">Conflict</option>
              <option value="QUARANTINED">Quarantined</option>
              <option value="RETIRED">Retired</option>
            </select>
          </div>
          <div className="overflow-auto max-h-[560px]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-theme-surface-2 text-theme-muted uppercase"><tr><th className="p-3">Barcode</th><th className="p-3">Stock identity</th><th className="p-3">Source</th><th className="p-3">Status</th></tr></thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id} onClick={() => record.status === "UNASSIGNED" && setSelectedId(record.id)} className={`border-t border-theme-divider ${record.status === "UNASSIGNED" ? "cursor-pointer hover:bg-theme-surface-2" : ""} ${selectedId === record.id ? "bg-emerald-400/10" : ""}`}>
                    <td className="p-3 font-mono">
                      <div className="flex items-center gap-1.5">
                        <span>{record.barcode}</span>
                        {record.is_primary ? (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">PRIMARY</span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[9px] bg-theme-surface-3 text-theme-muted border border-theme-divider">ADDITIONAL</span>
                        )}
                      </div>
                    </td>
                    <td className="p-3"><div>{record.variant_sku || record.item_code || "Unassigned"}</div><div className="text-[10px] text-theme-muted">{record.item_name || "Awaiting assignment"}</div></td>
                    <td className="p-3 text-theme-muted">{record.source}</td>
                    <td className="p-3"><span className={`inline-flex px-2 py-1 rounded border text-[10px] ${statusStyles[record.status]}`}>{statusLabels[record.status]}</span></td>
                  </tr>
                ))}
                {!records.length && <tr><td colSpan={4} className="p-10 text-center text-theme-muted">No barcode records found.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="space-y-4">
          <section className="border border-theme-divider rounded-xl bg-theme-surface-1 p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold"><Plus size={16} className="text-emerald-400" /> GS1 intake</div>
            <label className="block text-xs text-theme-muted">Where did this barcode come from?</label>
            <select data-field-key="barcode_registry_source" aria-label="Barcode source" value={barcodeSource} onChange={(event) => setBarcodeSource(event.target.value)} className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm">
              <option>GS1 / Supplier-issued</option>
              <option>My business / Internal</option>
              <option>Other</option>
            </select>
            <label className="block text-xs text-theme-muted">Barcode classification</label>
            <select
              data-field-key="barcode_registry_classification"
              aria-label="Barcode classification"
              value={classificationCode}
              onChange={(event) => setClassificationCode(event.target.value)}
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm"
            >
              {classificationOptions.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.code === "GS1" ? "GS1" : opt.code === "EAN" ? "EAN" : opt.code === "UNREGISTERED" ? "Unregistered" : opt.name}
                </option>
              ))}
            </select>
            <details className="border border-theme-divider rounded-lg px-3 py-2">
              <summary className="cursor-pointer text-xs text-theme-muted">Advanced barcode classification</summary>
              <div className="pt-3 space-y-3">
            <select data-field-key="barcode_registry_type" aria-label="Barcode symbology" value={barcodeType} onChange={(event) => setBarcodeType(event.target.value)} className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm">
              {[
                ["EAN13", "EAN-13 - Retail unit"], ["EAN8", "EAN-8 - Small retail pack"], ["UPCA", "UPC-A - North American retail"], ["UPCE", "UPC-E - Compact retail"], ["ITF14", "ITF-14 - Carton or case"],
                ["GS1_128", "GS1-128 - Logistics traceability"], ["GS1_DATAMATRIX", "GS1 DataMatrix - Serialized or regulated"], ["CODE128", "Code 128 - Internal stock"], ["CODE39", "Code 39 - Legacy warehouse"], ["CODE93", "Code 93 - Internal asset"], ["QR", "QR - Consumer information"], ["DATAMATRIX", "DataMatrix - Compact asset"], ["PDF417", "PDF417 - High-density document"],
              ].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select data-field-key="barcode_registry_purpose" aria-label="Barcode business purpose" value={barcodePurpose} onChange={(event) => setBarcodePurpose(event.target.value)} className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm">
              {[['RETAIL', 'Retail'], ['INTERNAL', 'Internal'], ['LOGISTICS', 'Logistics'], ['SERIALIZED', 'Serialized'], ['LOT', 'Lot'], ['CASE', 'Case'], ['ASSET', 'Asset'], ['DOCUMENT', 'Document']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select data-field-key="barcode_registry_standard" aria-label="Encoding standard" value={encodingStandard} onChange={(event) => setEncodingStandard(event.target.value)} className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm">
              <option value="NONE">No structured standard</option>
              <option value="GS1">GS1 structured data</option>
              <option value="CUSTOM">Custom / internal encoding</option>
            </select>
              </div>
            </details>
            {/* EXC-0002 RETIRED: barcode_registry_value -> CanonicalInlineInput */}
            <CanonicalInlineInput
              ref={barcodeInputRef}
              fieldId="product.barcode"
              canonicalKey="barcode"
              fallbackLabel="Barcode value"
              value={barcode}
              onChange={(event) => setBarcode(event.target.value)}
              onKeyDown={handleBarcodeKeyDown}
              placeholder="Scan or paste barcode value"
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm font-mono"
            />
            <button type="button" disabled={busy || !barcode.trim()} onClick={() => void intake()} className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-semibold"><Plus size={15} /> Add to unassigned queue</button>
            <button type="button" onClick={scanNext} className="w-full border border-theme-divider hover:bg-theme-surface-2 rounded-lg py-2 text-sm">Scan next</button>
          </section>
          <section
            onPaste={handleImportPaste}
            tabIndex={0}
            className="border border-theme-divider rounded-xl bg-theme-surface-1 p-4 space-y-3 focus:outline-none focus:ring-1 focus:ring-amber-500/50"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold">
                <Barcode size={16} className="text-amber-300" /> Bulk barcode import
              </div>
              <span className="text-[10px] bg-theme-surface-2 px-2 py-0.5 rounded text-theme-muted border border-theme-divider">
                Paste or Upload
              </span>
            </div>
            <p className="text-[11px] text-theme-muted">
              Use <span className="font-mono">barcode</span> alone to assign later, or add an optional <span className="font-mono">sku</span> reference. Paste clipboard rows directly or select a file.
            </p>
            <input
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
              onChange={(event) => void handleCsvFile(event)}
              className="w-full text-xs text-theme-muted file:mr-2 file:rounded file:border-0 file:bg-theme-surface-2 file:px-2 file:py-1.5 file:text-theme-body"
            />
            {csvRows.length > 0 && (
              <div className="border border-theme-divider rounded-lg max-h-32 overflow-auto text-[11px]">
                {csvRows.slice(0, 50).map((row, index) => (
                  <div key={`${row.barcode}-${index}`} className="flex justify-between gap-2 px-2 py-1 border-b border-theme-divider">
                    <span className="font-mono">{row.barcode || "Missing barcode"}</span>
                    <span>{row.sku || "Assign later"}</span>
                    <span className={row.state === "READY" ? "text-emerald-300" : row.state === "IMPORTED" ? "text-sky-300" : "text-red-300"}>
                      {row.state === "READY" && !row.sku ? "UNASSIGNED" : row.state}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={busy || !csvRows.some((row) => row.state === "READY")}
              onClick={() => void importCsv()}
              className="w-full bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-semibold"
            >
              Import ready rows
            </button>
          </section>
          <section className="border border-emerald-500/30 rounded-xl bg-theme-surface-1 p-4 space-y-3" data-testid="bulk-promote-gs1-panel">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <ArrowUpCircle size={16} className="text-emerald-400" /> Bulk Promote to GS1
              </div>
              <span className="text-[10px] bg-emerald-500/10 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/30">
                Strict Mod-10
              </span>
            </div>
            <p className="text-[11px] text-theme-muted">
              Promote existing <span className="font-mono">UNREGISTERED</span> or <span className="font-mono">EAN</span> barcodes to <span className="font-mono">GS1</span> in place (works even when stock/GRN locks delete). Variant GS1 conflicts are blocked for manual SKU resolution.
            </p>
            <textarea
              aria-label="Barcodes to promote to GS1"
              data-field-key="bulk_promote_barcodes"
              rows={4}
              value={promoteInputText}
              onChange={(e) => {
                setPromoteInputText(e.target.value);
                setPromotePreview(null);
              }}
              placeholder={"Paste barcodes (one per line or Excel column):\n8904551008800\n8904551008794"}
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-xs font-mono"
            />
            <input
              type="text"
              aria-label="GS1 promotion audit reason"
              data-field-key="bulk_promote_reason"
              value={promoteReason}
              onChange={(e) => setPromoteReason(e.target.value)}
              placeholder="Mandatory governance reason (min 3 chars)"
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-xs"
            />
            <label className="flex items-center gap-2 text-[11px] text-theme-muted cursor-pointer">
              <input
                type="checkbox"
                checked={promoteToPrimary}
                onChange={(e) => setPromoteToPrimary(e.target.checked)}
                className="rounded border-theme-divider"
              />
              Set promoted GS1 barcode as Primary on assigned SKU
            </label>
            <button
              type="button"
              disabled={busy || !promoteInputText.trim()}
              onClick={() => void previewBulkPromoteGs1()}
              data-testid="bulk-promote-preview-btn"
              className="w-full border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-emerald-300 rounded-lg py-2 text-xs font-semibold"
            >
              Validate & Preview GS1
            </button>
            {promotePreview && (
              <div className="space-y-2" data-testid="bulk-promote-preview-results">
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    Ready: {promotePreview.ready_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-500/15 text-slate-300 border border-slate-500/30">
                    Already GS1: {promotePreview.already_gs1_count}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
                    Blocked: {promotePreview.blocked_count}
                  </span>
                  {promotePreview.duplicate_count > 0 && (
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      Dupes skipped: {promotePreview.duplicate_count}
                    </span>
                  )}
                </div>
                <div className="border border-theme-divider rounded-lg max-h-48 overflow-auto text-[11px] divide-y divide-theme-divider">
                  {promotePreview.rows.map((r) => (
                    <div key={r.barcode} className="px-2.5 py-1.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold">{r.barcode}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            r.state === "READY"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : r.state === "PROMOTED"
                              ? "bg-sky-500/20 text-sky-300"
                              : r.state === "ALREADY_GS1"
                              ? "bg-slate-500/20 text-slate-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {r.state}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-theme-muted">
                        <span>
                          {r.variant_sku || r.assignment_status || "-"}
                          {r.can_delete === false ? " • Delete-Locked" : ""}
                          {typeof r.stock_qty === "number" && r.stock_qty > 0 ? ` • Stock ${r.stock_qty}` : ""}
                        </span>
                        {r.print_effect === "NO_TO_YES" && (
                          <span className="text-amber-300 font-medium">Print: No -&gt; Yes</span>
                        )}
                      </div>
                      <div className="text-[10px] text-theme-muted">{r.message}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <button
              type="button"
              disabled={busy || !(promotePreview && promotePreview.ready_count > 0) || promoteReason.trim().length < 3}
              onClick={() => void commitBulkPromoteGs1()}
              data-testid="bulk-promote-commit-btn"
              className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-semibold"
            >
              Promote Ready Rows to GS1
            </button>
          </section>
          <section className="border border-theme-divider rounded-xl bg-theme-surface-1 p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold"><Link2 size={16} className="text-sky-400" /> Assign to stock identity</div>
            <div className="text-[11px] text-theme-muted">{selected ? `Selected barcode: ${selected.barcode}` : "Select an unassigned barcode"}</div>
            {/* EXC-0003 RETIRED: barcode_registry_variant_sku -> CanonicalInlineInput */}
            <CanonicalInlineInput
              fieldId="product.sku"
              canonicalKey="sku"
              fallbackLabel="Variant SKU or stock number"
              value={variantSku}
              onChange={(event) => { setVariantSku(event.target.value); setItemCode(""); }}
              placeholder="Variant SKU / stock no"
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm font-mono"
            />
            <div className="text-center text-[10px] text-theme-muted">or</div>
            {/* EXC-0004 RETIRED: barcode_registry_item_code -> CanonicalInlineInput */}
            <CanonicalInlineInput
              fieldId="item.item_code"
              canonicalKey="item_code"
              fallbackLabel="Parent item code"
              value={itemCode}
              onChange={(event) => { setItemCode(event.target.value); setVariantSku(""); }}
              placeholder="Parent item code"
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-sm font-mono"
            />
            <button type="button" disabled={busy || !selectedId || (!variantSku.trim() && !itemCode.trim())} onClick={() => void assign()} className="w-full flex items-center justify-center gap-2 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded-lg py-2 text-sm font-semibold"><ShieldCheck size={15} /> Confirm permanent link</button>
          </section>
        </aside>
      </div>
    </div>
  );
};

export default BarcodeManagementTab;