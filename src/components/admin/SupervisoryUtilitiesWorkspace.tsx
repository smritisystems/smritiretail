/**
 * Project      : SMRITI Retail OS
 * Module       : Supervisory Admin Utilities (Re-Open Day, Reclassify, Tax Recompute, Cost Variance & Stock Rebuild)
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-27
 * Modified     : 2026-12-27
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert, Wrench } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";

export type SupervisoryToolTab =
  | "REOPEN_DAY"
  | "RECLASSIFY"
  | "TAX_RECOMPUTE"
  | "COST_VARIANCE"
  | "REBUILD_READINESS";

interface Props {
  initialTab?: SupervisoryToolTab;
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const SupervisoryUtilitiesWorkspace: React.FC<Props> = ({
  initialTab = "REOPEN_DAY",
  onNotification,
}) => {
  const [tab, setTab] = useState<SupervisoryToolTab>(initialTab);
  const [loading, setLoading] = useState(false);

  const [storeDays, setStoreDays] = useState<any[]>([]);
  const [reopenDate, setReopenDate] = useState("");
  const [reopenReason, setReopenReason] = useState("");

  const [srcCat, setSrcCat] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [tgtCat, setTgtCat] = useState("");
  const [tgtBrand, setTgtBrand] = useState("");
  const [tgtHsn, setTgtHsn] = useState("");
  const [reclassPreview, setReclassPreview] = useState<any | null>(null);

  const [taxCat, setTaxCat] = useState("Footwear");
  const [taxMode, setTaxMode] = useState<"FOOTWEAR_MRP_SLAB" | "UNIFORM_SLAB">("FOOTWEAR_MRP_SLAB");
  const [uniformGst, setUniformGst] = useState("18");
  const [taxPreview, setTaxPreview] = useState<any | null>(null);

  const [variances, setVariances] = useState<any | null>(null);
  const [readiness, setReadiness] = useState<any | null>(null);

  const loadTabStats = useCallback(async () => {
    setLoading(true);
    try {
      const [days, vars, ready] = await Promise.all([
        apiFetchV1<any[]>("/supervisory/store-days"),
        apiFetchV1<any>("/supervisory/cost-variances"),
        apiFetchV1<any>("/supervisory/period-readiness"),
      ]);
      setStoreDays(Array.isArray(days) ? days : []);
      setVariances(vars || null);
      setReadiness(ready || null);
    } catch (err) {
      onNotification?.("Load Error", err instanceof Error ? err.message : "Supervisory diagnostics unavailable.", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void loadTabStats();
  }, []);

  const handleReopenDay = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetchV1("/supervisory/reopen-day", {
        method: "POST",
        body: JSON.stringify({ business_date: reopenDate, reason: reopenReason }),
      });
      onNotification?.("Business Day Reopened", `Reopened ${reopenDate}.`, "success");
      setReopenReason("");
      await loadTabStats();
    } catch (err) {
      onNotification?.("Reopen Failed", err instanceof Error ? err.message : "Could not reopen store day.", "error");
    }
  };

  const handleReclassify = async (dryRun: boolean) => {
    try {
      const res = await apiFetchV1<any>("/supervisory/reclassify-items", {
        method: "POST",
        body: JSON.stringify({
          source_category: srcCat.trim() || null,
          search: searchTerm.trim() || null,
          target_category: tgtCat.trim() || null,
          target_brand: tgtBrand.trim() || null,
          target_hsn_code: tgtHsn.trim() || null,
          dry_run: dryRun,
        }),
      });
      setReclassPreview(res);
      if (!dryRun) {
        onNotification?.("Items Reclassified", `Updated ${res.matched_count} catalog items.`, "success");
      }
    } catch (err) {
      onNotification?.("Reclassify Failed", err instanceof Error ? err.message : "Reclassification failed.", "error");
    }
  };

  const handleTaxRecompute = async (dryRun: boolean) => {
    try {
      const res = await apiFetchV1<any>("/supervisory/recompute-tax", {
        method: "POST",
        body: JSON.stringify({
          category: taxCat.trim() || null,
          rule_mode: taxMode,
          target_gst_rate: taxMode === "UNIFORM_SLAB" ? Number(uniformGst) : null,
          dry_run: dryRun,
        }),
      });
      setTaxPreview(res);
      if (!dryRun) {
        onNotification?.("GST Slabs Recomputed", `Updated ${res.changed_count} item tax rates.`, "success");
      }
    } catch (err) {
      onNotification?.("Tax Recompute Failed", err instanceof Error ? err.message : "Tax recomputation failed.", "error");
    }
  };

  const handleStockRebuild = async () => {
    try {
      await apiFetchV1("/boundaries/stock/rebuild", { method: "POST", body: JSON.stringify({}) });
      onNotification?.("Stock Rebuild Completed", "Recomputed stock balances from immutable ledger.", "success");
    } catch (err) {
      onNotification?.("Rebuild Failed", err instanceof Error ? err.message : "Stock rebuild failed.", "error");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-800">
            #SUP-ADMIN
          </span>
          <h1 className="flex items-center gap-1.5 text-[15px] font-bold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-amber-600" />
            Supervisory Governance &amp; Batch Utilities
          </h1>
          <div className="ml-2 hidden lg:flex gap-1 rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {([
              { id: "REOPEN_DAY", label: "Re-Open Day" },
              { id: "RECLASSIFY", label: "Item Reclassification" },
              { id: "TAX_RECOMPUTE", label: "Tax Re-computation" },
              { id: "COST_VARIANCE", label: "Cost Variance Audit" },
              { id: "REBUILD_READINESS", label: "Stock Rebuild & Period Close" },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded px-2.5 py-1 font-semibold ${
                  tab === t.id ? "bg-white text-indigo-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadTabStats()}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {tab === "REOPEN_DAY" && (
          <>
            <form onSubmit={(e) => void handleReopenDay(e)} className="grid grid-cols-1 gap-2 rounded-md border border-slate-200 bg-white p-3 md:grid-cols-4">
              <input
                type="date"
                value={reopenDate}
                onChange={(e) => setReopenDate(e.target.value)}
                required
                className="h-8 rounded border border-slate-300 px-2"
              />
              <input
                type="text"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                required
                minLength={5}
                placeholder="Mandatory audit reason to reopen CLOSED store day..."
                className="md:col-span-2 h-8 rounded border border-slate-300 px-2"
              />
              <button type="submit" className="h-8 rounded bg-amber-600 px-3 font-bold text-white hover:bg-amber-700">
                Re-Open Closed Day (SYSADMIN)
              </button>
            </form>
            <div className="overflow-auto rounded-md border border-slate-200 bg-white">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Branch ID</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {storeDays.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2 font-mono font-bold">{d.business_date}</td>
                      <td className="px-3 py-2 font-mono">{d.branch_id || "DEFAULT"}</td>
                      <td className="px-3 py-2 font-bold">{d.status}</td>
                      <td className="px-3 py-2 text-slate-600">{d.sign_off_notes || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "RECLASSIFY" && (
          <div className="space-y-3 rounded-md border border-slate-200 bg-white p-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
              <input value={srcCat} onChange={(e) => setSrcCat(e.target.value)} placeholder="Filter Category" className="h-8 rounded border border-slate-300 px-2" />
              <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="SKU / Style Search" className="h-8 rounded border border-slate-300 px-2" />
              <input value={tgtCat} onChange={(e) => setTgtCat(e.target.value)} placeholder="New Category" className="h-8 rounded border border-slate-300 px-2" />
              <input value={tgtBrand} onChange={(e) => setTgtBrand(e.target.value)} placeholder="New Brand" className="h-8 rounded border border-slate-300 px-2" />
              <input value={tgtHsn} onChange={(e) => setTgtHsn(e.target.value)} placeholder="New HSN Code" className="h-8 rounded border border-slate-300 px-2 font-mono" />
              <div className="flex gap-1">
                <button type="button" onClick={() => void handleReclassify(true)} className="flex-1 rounded border border-slate-300 bg-white font-semibold hover:bg-slate-50">
                  Preview
                </button>
                <button type="button" onClick={() => void handleReclassify(false)} className="flex-1 rounded bg-indigo-600 font-bold text-white hover:bg-indigo-700">
                  Apply
                </button>
              </div>
            </div>
            {reclassPreview && (
              <div className="text-xs text-slate-700">
                Matched <strong>{reclassPreview.matched_count}</strong> products ({reclassPreview.dry_run ? "Dry Run" : "Committed"}).
              </div>
            )}
          </div>
        )}

        {tab === "TAX_RECOMPUTE" && (
          <div className="space-y-3 rounded-md border border-slate-200 bg-white p-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
              <input value={taxCat} onChange={(e) => setTaxCat(e.target.value)} placeholder="Category (e.g. Footwear)" className="h-8 rounded border border-slate-300 px-2" />
              <select value={taxMode} onChange={(e) => setTaxMode(e.target.value as any)} className="h-8 rounded border border-slate-300 px-2">
                <option value="FOOTWEAR_MRP_SLAB">Footwear Slab (≤₹2500 → 5%, &gt;₹2500 → 18%)</option>
                <option value="UNIFORM_SLAB">Uniform GST Rate</option>
              </select>
              {taxMode === "UNIFORM_SLAB" && (
                <input type="number" value={uniformGst} onChange={(e) => setUniformGst(e.target.value)} placeholder="GST %" className="h-8 rounded border border-slate-300 px-2 font-mono" />
              )}
              <button type="button" onClick={() => void handleTaxRecompute(true)} className="h-8 rounded border border-slate-300 bg-white font-semibold hover:bg-slate-50">
                Preview Changes
              </button>
              <button type="button" onClick={() => void handleTaxRecompute(false)} className="h-8 rounded bg-indigo-600 font-bold text-white hover:bg-indigo-700">
                Apply Tax Slab Update
              </button>
            </div>
            {taxPreview && (
              <div className="space-y-1">
                <div>Scanned: <strong>{taxPreview.scanned_count}</strong> · Needs Update: <strong>{taxPreview.changed_count}</strong></div>
              </div>
            )}
          </div>
        )}

        {tab === "COST_VARIANCE" && (
          <div className="rounded-md border border-slate-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-bold text-slate-800">
                Missing / Inverted Cost Anomalies: {variances?.anomaly_count ?? 0} of {variances?.total_scanned ?? 0} items
              </span>
            </div>
            <table className="w-full text-left">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-1.5">Code</th>
                  <th className="px-2 py-1.5">Name</th>
                  <th className="px-2 py-1.5 text-right">Cost</th>
                  <th className="px-2 py-1.5 text-right">Selling</th>
                  <th className="px-2 py-1.5">Flag</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(variances?.items || []).map((it: any) => (
                  <tr key={it.product_id}>
                    <td className="px-2 py-1.5 font-mono font-bold">{it.code}</td>
                    <td className="px-2 py-1.5">{it.name}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{formatCurrency(it.cost_price)}</td>
                    <td className="px-2 py-1.5 text-right font-mono">{formatCurrency(it.selling_price)}</td>
                    <td className="px-2 py-1.5 font-mono text-rose-700">{it.issue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "REBUILD_READINESS" && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-md border border-slate-200 bg-white p-3 space-y-2">
              <h3 className="font-bold text-slate-900">Period-End &amp; Archival Readiness Diagnostic</h3>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded bg-slate-50 p-2">Open Shifts: <strong>{readiness?.open_shifts ?? 0}</strong></div>
                <div className="rounded bg-slate-50 p-2">Open Store Days: <strong>{readiness?.open_business_days ?? 0}</strong></div>
                <div className="rounded bg-slate-50 p-2">Open Advice Slips: <strong>{readiness?.open_advice_slips ?? 0}</strong></div>
                <div className="rounded bg-slate-50 p-2">Active SO Locks: <strong>{readiness?.active_so_reservations ?? 0}</strong></div>
              </div>
            </div>
            <div className="rounded-md border border-slate-200 bg-white p-3 space-y-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                <Wrench className="h-4 w-4 text-indigo-600" />
                Verified Stock Ledger Rebuild
              </h3>
              <p className="text-slate-600">
                Reconciles cached product stock quantities from the immutable PostgreSQL stock movement ledger.
              </p>
              <button
                type="button"
                onClick={() => void handleStockRebuild()}
                className="rounded bg-indigo-600 px-3 py-1.5 font-bold text-white hover:bg-indigo-700"
              >
                Run Stock Balance Rebuild
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
