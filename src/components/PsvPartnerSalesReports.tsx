import React, { useEffect, useMemo, useState } from "react";
import {
  PSVPartnerSalesReport,
  PSVPartnerSalesReportInputLine,
  PSVPartnerSalesReportListResponse,
  PSVPartnerSalesReportPreview,
  PSVParty,
} from "../types";
import { apiFetchV1 } from "../lib/apiFetchV1";
import { parseCsv } from "../utils/csv";

interface PSVPartnerSalesReportWorkflowProps {
  parties: PSVParty[];
  initialPartyId?: string | null;
  revisionOfReport?: PSVPartnerSalesReport | null;
  isReadOnly: boolean;
  onClose: () => void;
  onSubmitted: (report: PSVPartnerSalesReport) => void;
}

interface PSVPartnerSalesReportsPanelProps {
  parties: PSVParty[];
  isManager: boolean;
  onCorrect: (report: PSVPartnerSalesReport) => void;
  onImport: () => void;
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseAmount(value: string): number {
  const amount = Number(value.replace(/,/g, "").trim());
  if (!Number.isFinite(amount)) throw new Error(`Invalid numeric value: "${value}".`);
  return amount;
}

function parseSalesReportCsv(text: string): PSVPartnerSalesReportInputLine[] {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("CSV must include a header and at least one sales row.");
  if (rows.length > 5001) throw new Error("A report can contain at most 5,000 rows.");
  const headers = rows[0].map((header) => header.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const barcodeIndex = headers.findIndex((header) => ["barcode", "bar_code", "ean"].includes(header));
  const quantityIndex = headers.findIndex((header) => ["quantity", "qty", "units_sold"].includes(header));
  const amountIndex = headers.findIndex((header) =>
    ["sales_amount", "amount", "reported_sales_amount", "sales_value"].includes(header),
  );
  if (barcodeIndex < 0 || quantityIndex < 0 || amountIndex < 0) {
    throw new Error("CSV needs barcode, quantity (or qty), and sales_amount (or amount) columns.");
  }

  return rows.slice(1).map((row, index) => {
    const barcode = row[barcodeIndex]?.trim() ?? "";
    if (!barcode) throw new Error(`Row ${index + 2}: barcode is required.`);
    const quantity = parseAmount(row[quantityIndex] ?? "");
    const reported_sales_amount = parseAmount(row[amountIndex] ?? "");
    if (quantity <= 0) throw new Error(`Row ${index + 2}: quantity must be greater than zero.`);
    if (reported_sales_amount < 0) throw new Error(`Row ${index + 2}: sales amount cannot be negative.`);
    return { barcode, quantity, reported_sales_amount };
  });
}

function formatQuantity(value: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 }).format(value);
}

function formatAmount(value: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value);
}

export function getPartnerSalesCsvTemplate(template: "blank" | "sample") {
  const fileName = template === "blank"
    ? "partner-sales-report-template.csv"
    : "partner-sales-report-sample.csv";
  const rows = [
    ["barcode", "quantity", "sales_amount"],
    ...(template === "sample" ? [["SAMPLE-BARCODE-REPLACE-ME", "2", "1999.00"]] : []),
  ];
  return {
    fileName,
    csvContent: `\uFEFF${rows.map((row) => row.join(",")).join("\r\n")}\r\n`,
  };
}

function downloadPartnerSalesCsvTemplate(template: "blank" | "sample") {
  const { fileName, csvContent } = getPartnerSalesCsvTemplate(template);
  const url = URL.createObjectURL(new Blob([csvContent], { type: "text/csv;charset=utf-8;" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function PSVPartnerSalesReportWorkflow({
  parties,
  initialPartyId,
  revisionOfReport,
  isReadOnly,
  onClose,
  onSubmitted,
}: PSVPartnerSalesReportWorkflowProps) {
  const today = localDateString(new Date());
  const [partyId, setPartyId] = useState(initialPartyId ?? "");
  const [periodStart, setPeriodStart] = useState(revisionOfReport?.period_start ?? today);
  const [periodEnd, setPeriodEnd] = useState(revisionOfReport?.period_end ?? today);
  const [lines, setLines] = useState<PSVPartnerSalesReportInputLine[]>([]);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<PSVPartnerSalesReportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [submittedReport, setSubmittedReport] = useState<PSVPartnerSalesReport | null>(null);

  const selectedParty = parties.find((party) => party.id === partyId);
  const requestBody = useMemo(() => ({
    party_id: partyId,
    period_start: periodStart,
    period_end: periodEnd,
    rows: lines,
    ...(revisionOfReport ? { revision_of_report_id: revisionOfReport.report_id } : {}),
  }), [partyId, periodStart, periodEnd, lines, revisionOfReport]);

  const handleFile = async (file?: File) => {
    setError(null);
    setPreview(null);
    setSubmittedReport(null);
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error("CSV must be 5 MB or smaller.");
      const parsed = parseSalesReportCsv(await file.text());
      setLines(parsed);
      setFileName(file.name);
    } catch (reason) {
      setLines([]);
      setFileName("");
      setError(reason instanceof Error ? reason.message : "Could not read the CSV file.");
    }
  };

  const validateReport = async () => {
    setError(null);
    setPreview(null);
    setIsLoading(true);
    try {
      const result = await apiFetchV1<PSVPartnerSalesReportPreview>("/psv/sales-reports/preview", {
        method: "POST",
        body: requestBody,
      });
      setPreview(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not validate this sales report.");
    } finally {
      setIsLoading(false);
    }
  };

  const submitReport = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const report = await apiFetchV1<PSVPartnerSalesReport>("/psv/sales-reports", {
        method: "POST",
        body: requestBody,
      });
      setSubmittedReport(report);
      onSubmitted(report);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit this sales report.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 p-3 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="psv-sales-report-title"
        className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-2xl border-2 border-slate-300 bg-theme-surface-1 p-4 shadow-2xl dark:border-slate-700 sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-blue-500">Partner Stock Visibility</p>
            <h2 id="psv-sales-report-title" className="mt-1 text-xl font-bold text-theme-body">
              Import partner sales report
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-theme-muted">
              Upload the partner’s barcode, quantity, and sales amount CSV. No invoice number is required.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border border-theme-divider px-3 py-1.5 text-sm text-theme-muted hover:text-theme-body">
            Close
          </button>
        </div>

        {submittedReport ? (
          <div role="status" className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5">
            <h3 className="text-lg font-bold text-emerald-700 dark:text-emerald-300">Report sent for manager approval</h3>
            <p className="mt-1 text-sm text-theme-body">
              {submittedReport.party_name} · {submittedReport.period_start} to {submittedReport.period_end} · {formatQuantity(submittedReport.total_quantity)} units
            </p>
            <p className="mt-2 text-xs text-theme-muted">
              PSV stock will change only after approval. Partner-reported sales amounts are retained with this report and are not posted to the stock-event ledger.
            </p>
            <button type="button" onClick={onClose} className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600">
              Done
            </button>
          </div>
        ) : (
          <>
            <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
              <label className="text-xs font-semibold text-theme-body">
                Partner
                <select
                  aria-label="Sales report partner"
                  value={partyId}
                  onChange={(event) => {
                    setPartyId(event.target.value);
                    setPreview(null);
                  }}
                  disabled={Boolean(initialPartyId || revisionOfReport)}
                  className="mt-1 block w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-sm"
                >
                  <option value="">Select a partner</option>
                  {parties.map((party) => <option key={party.id} value={party.id}>{party.name} {party.storeCode ? `(${party.storeCode})` : ""}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-theme-body">
                Sales period from
                <input
                  aria-label="Sales period start"
                  type="date"
                  value={periodStart}
                  onChange={(event) => {
                    setPeriodStart(event.target.value);
                    setPreview(null);
                  }}
                  disabled={Boolean(revisionOfReport)}
                  className="mt-1 block w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-semibold text-theme-body">
                Sales period to
                <input
                  aria-label="Sales period end"
                  type="date"
                  value={periodEnd}
                  onChange={(event) => {
                    setPeriodEnd(event.target.value);
                    setPreview(null);
                  }}
                  disabled={Boolean(revisionOfReport)}
                  className="mt-1 block w-full rounded-lg border border-theme-divider bg-theme-surface-2 px-3 py-2 text-sm"
                />
              </label>
            </div>
            {revisionOfReport && (
              <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
                Correcting returned report {revisionOfReport.report_id}. Its partner and reporting period are locked.
              </p>
            )}

            <div className="mt-4 rounded-xl border border-dashed border-slate-400 bg-theme-surface-2/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <label className="block text-sm font-semibold text-theme-body" htmlFor="psv-sales-report-file">Partner sales CSV</label>
                  <p className="mt-1 text-xs text-theme-muted">Required columns: barcode, quantity (or qty), sales_amount (or amount). Maximum 5 MB and 5,000 rows.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadPartnerSalesCsvTemplate("blank")}
                    className="rounded-lg border border-theme-divider px-3 py-2 text-xs font-semibold text-theme-body hover:border-blue-500"
                  >
                    Download blank template
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadPartnerSalesCsvTemplate("sample")}
                    className="rounded-lg border border-theme-divider px-3 py-2 text-xs font-semibold text-theme-body hover:border-blue-500"
                  >
                    Download sample template
                  </button>
                </div>
              </div>
              <p className="mt-2 text-xs text-theme-muted">The sample barcode is a placeholder; replace it with a barcode registered to this partner before validation.</p>
              <input
                id="psv-sales-report-file"
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => void handleFile(event.currentTarget.files?.[0])}
                className="mt-3 block w-full text-sm text-theme-body file:mr-3 file:rounded-lg file:border-0 file:bg-blue-700 file:px-3 file:py-2 file:font-semibold file:text-white"
              />
              {fileName && <p className="mt-2 text-xs text-theme-muted">{fileName} · {lines.length} CSV rows</p>}
            </div>

            {lines.length > 0 && (
              <div className="mt-4 overflow-x-auto rounded-xl border border-theme-divider">
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="bg-theme-surface-2 text-theme-muted">
                    <tr><th className="px-3 py-2">Barcode</th><th className="px-3 py-2 text-right">Quantity</th><th className="px-3 py-2 text-right">Reported sales amount</th></tr>
                  </thead>
                  <tbody className="divide-y divide-theme-divider">
                    {lines.slice(0, 100).map((line, index) => (
                      <tr key={`${line.barcode}-${index}`}>
                        <td className="px-3 py-2 font-mono">{line.barcode}</td>
                        <td className="px-3 py-2 text-right">{formatQuantity(line.quantity)}</td>
                        <td className="px-3 py-2 text-right">{formatAmount(line.reported_sales_amount)}</td>
                      </tr>
                    ))}
                    {lines.length > 100 && <tr><td colSpan={3} className="px-3 py-2 text-center text-theme-muted">Showing the first 100 rows; all {lines.length} rows will be checked.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {preview && (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-theme-divider p-3"><span className="block text-[10px] uppercase text-theme-muted">Rows / barcodes</span><strong>{preview.lines.length}</strong></div>
                  <div className="rounded-lg border border-theme-divider p-3"><span className="block text-[10px] uppercase text-theme-muted">Units reported sold</span><strong>{formatQuantity(preview.total_quantity)}</strong></div>
                  <div className="rounded-lg border border-theme-divider p-3"><span className="block text-[10px] uppercase text-theme-muted">Partner-reported amount</span><strong>{formatAmount(preview.total_reported_sales_amount)}</strong></div>
                  <div className={`rounded-lg border p-3 ${preview.can_submit ? "border-emerald-500/30" : "border-amber-500/30"}`}><span className="block text-[10px] uppercase text-theme-muted">Validation</span><strong>{preview.can_submit ? "Ready to submit" : "Needs attention"}</strong></div>
                </div>
                {preview.is_duplicate && <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">This exact report was already submitted ({preview.duplicate_report_id}). No duplicate stock movement will be created.</p>}
                {preview.period_conflict_report_id && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs">This partner already has a report covering this period ({preview.period_conflict_report_id}). A manager must return it before a correction can be submitted.</p>}
                <div className="overflow-x-auto rounded-xl border border-theme-divider">
                  <table className="w-full min-w-[720px] text-left text-xs">
                    <thead className="bg-theme-surface-2 text-theme-muted"><tr><th className="px-3 py-2">Barcode</th><th className="px-3 py-2">Resolved SKU</th><th className="px-3 py-2 text-right">Qty sold</th><th className="px-3 py-2 text-right">Reported amount</th><th className="px-3 py-2 text-right">PSV projected stock</th><th className="px-3 py-2">Check</th></tr></thead>
                    <tbody className="divide-y divide-theme-divider">
                      {preview.lines.map((line) => (
                        <tr key={line.barcode}>
                          <td className="px-3 py-2 font-mono">{line.barcode}</td>
                          <td className="px-3 py-2">{line.sku ?? "—"}</td>
                          <td className="px-3 py-2 text-right">{formatQuantity(line.quantity)}</td>
                          <td className="px-3 py-2 text-right">{formatAmount(line.reported_sales_amount)}</td>
                          <td className="px-3 py-2 text-right">{formatQuantity(line.available_qty)}</td>
                          <td className={`px-3 py-2 font-semibold ${line.resolution_status === "MATCHED" && !line.stock_warning ? "text-emerald-600" : "text-rose-500"}`}>
                            {line.resolution_status === "UNMATCHED" ? "Barcode not found" : line.resolution_status === "AMBIGUOUS" ? "Barcode needs mapping" : line.stock_warning ? "Qty exceeds projected stock" : "Matched"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-theme-muted">
                  Stock warnings are rechecked at approval. Approval records an auditable sale movement; it does not change ERP inventory or create an invoice.
                </p>
              </div>
            )}

            {error && <p role="alert" className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded-lg border border-theme-divider px-4 py-2 text-sm font-semibold text-theme-body">Cancel</button>
              <button
                type="button"
                onClick={() => void validateReport()}
                disabled={isLoading || isReadOnly || !partyId || !periodStart || !periodEnd || lines.length === 0 || periodStart > periodEnd}
                className="rounded-lg border border-blue-600 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-950"
              >
                {isLoading ? "Checking…" : "Validate report"}
              </button>
              <button
                type="button"
                onClick={() => void submitReport()}
                disabled={isLoading || isReadOnly || !preview?.can_submit || !selectedParty}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isLoading ? "Submitting…" : "Submit for approval"}
              </button>
            </div>
            {isReadOnly && <p className="mt-2 text-right text-xs text-amber-700 dark:text-amber-300">View-only access: you can inspect reports but cannot submit one.</p>}
          </>
        )}
      </section>
    </div>
  );
}

export function PSVPartnerSalesReportsPanel({
  parties,
  isManager,
  onCorrect,
  onImport,
}: PSVPartnerSalesReportsPanelProps) {
  const [reports, setReports] = useState<PSVPartnerSalesReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [remarks, setRemarks] = useState("");
  const [isReviewing, setIsReviewing] = useState(false);
  const selectedReport = reports.find((report) => report.report_id === selectedReportId) ?? null;

  const loadReports = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await apiFetchV1<PSVPartnerSalesReportListResponse>("/psv/sales-reports", {
        params: { limit: 100, offset: 0 },
      });
      setReports(response.items);
      setSelectedReportId((current) =>
        current && response.items.some((report) => report.report_id === current)
          ? current
          : response.items[0]?.report_id ?? null,
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load partner sales reports.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadReports();
  }, []);

  const review = async (action: "approve" | "return") => {
    if (!selectedReport) return;
    if (action === "return" && !remarks.trim()) {
      setError("Enter a reason before returning this report.");
      return;
    }
    setIsReviewing(true);
    setError(null);
    try {
      const updated = await apiFetchV1<PSVPartnerSalesReport>(
        `/psv/sales-reports/${selectedReport.report_id}/${action}`,
        { method: "PATCH", body: { remarks: remarks.trim() || undefined } },
      );
      setReports((current) => current.map((report) => report.report_id === updated.report_id ? updated : report));
      setRemarks("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not review this sales report.");
    } finally {
      setIsReviewing(false);
    }
  };

  return (
    <section aria-label="Partner sales report approvals and history" className="space-y-4 rounded-xl border border-theme-divider bg-theme-surface-1 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-theme-body">Partner sales reports</h2>
          <p className="mt-1 text-sm text-theme-muted">No invoice is required. Approved quantities reduce projected partner stock; reported amounts remain report-only.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onImport} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-600">Import report</button>
          <button type="button" onClick={() => void loadReports()} disabled={isLoading} className="rounded-lg border border-theme-divider px-3 py-2 text-xs font-semibold text-theme-body disabled:opacity-50">Refresh</button>
        </div>
      </div>
      {!isManager && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-100">
          View-only access. A Manager or Admin must approve or return submitted reports.
        </p>
      )}
      {error && <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {isLoading ? (
        <p role="status" className="py-8 text-center text-sm text-theme-muted">Loading partner sales reports…</p>
      ) : reports.length === 0 ? (
        <p className="rounded-lg border border-dashed border-theme-divider p-8 text-center text-sm text-theme-muted">No partner sales reports have been submitted yet.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(240px,0.8fr)_minmax(0,1.4fr)]">
          <div className="space-y-2">
            {reports.map((report) => (
              <button
                key={report.report_id}
                type="button"
                aria-pressed={selectedReportId === report.report_id}
                onClick={() => {
                  setSelectedReportId(report.report_id);
                  setRemarks("");
                  setError(null);
                }}
                className={`w-full rounded-xl border p-3 text-left transition-colors ${selectedReportId === report.report_id ? "border-blue-500 bg-blue-500/10" : "border-theme-divider bg-theme-surface-2 hover:border-blue-400"}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <strong className="truncate text-sm text-theme-body">{report.party_name}</strong>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${report.status === "AWAITING_APPROVAL" ? "border-amber-500/40 text-amber-600" : report.status === "APPROVED" ? "border-emerald-500/40 text-emerald-600" : "border-rose-500/40 text-rose-600"}`}>{report.status.replaceAll("_", " ")}</span>
                </span>
                <span className="mt-1 block text-xs text-theme-muted">{report.period_start} → {report.period_end} · {formatQuantity(report.total_quantity)} units</span>
              </button>
            ))}
          </div>
          {selectedReport && (
            <div className="space-y-3 rounded-xl border border-theme-divider bg-theme-surface-2/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-theme-body">{selectedReport.party_name}</h3>
                  <p className="text-xs text-theme-muted">{selectedReport.period_start} to {selectedReport.period_end} · {selectedReport.report_id}</p>
                </div>
                <span className="text-xs text-theme-muted">Partner-reported amount: {formatAmount(selectedReport.total_reported_sales_amount)}</span>
              </div>
              <div className="overflow-x-auto rounded-lg border border-theme-divider">
                <table className="w-full min-w-[500px] text-left text-xs">
                  <thead className="bg-theme-surface-2 text-theme-muted"><tr><th className="px-3 py-2">Barcode / SKU</th><th className="px-3 py-2 text-right">Qty sold</th><th className="px-3 py-2 text-right">Reported amount</th></tr></thead>
                  <tbody className="divide-y divide-theme-divider">
                    {selectedReport.lines.map((line) => <tr key={line.line_id}><td className="px-3 py-2"><span className="block font-mono">{line.barcode}</span><span className="text-theme-muted">{line.sku}</span></td><td className="px-3 py-2 text-right">{formatQuantity(line.quantity)}</td><td className="px-3 py-2 text-right">{formatAmount(line.reported_sales_amount)}</td></tr>)}
                  </tbody>
                </table>
              </div>
              {selectedReport.review_remarks && <p className="rounded-lg border border-theme-divider px-3 py-2 text-xs text-theme-muted">Manager note: {selectedReport.review_remarks}</p>}
              {selectedReport.status === "AWAITING_APPROVAL" && isManager && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-theme-body" htmlFor="psv-sales-review-note">Review note (required to return)</label>
                  <textarea id="psv-sales-review-note" value={remarks} onChange={(event) => setRemarks(event.target.value)} rows={2} className="w-full rounded-lg border border-theme-divider bg-theme-surface-1 p-2 text-sm" />
                  <div className="flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => void review("return")} disabled={isReviewing || !remarks.trim()} className="rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-600 disabled:opacity-50">{isReviewing ? "Saving…" : "Return for correction"}</button>
                    <button type="button" onClick={() => void review("approve")} disabled={isReviewing} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{isReviewing ? "Approving…" : "Approve & reduce PSV stock"}</button>
                  </div>
                </div>
              )}
              {selectedReport.status === "RETURNED" && (
                <button
                  type="button"
                  onClick={() => onCorrect(selectedReport)}
                  disabled={!parties.some((party) => party.id === selectedReport.party_id)}
                  className="rounded-lg border border-blue-500/40 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950"
                >
                  Upload corrected report
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
