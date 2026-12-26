/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Phase 3 Track 3A — Credit Card Submission & Bank Realisation Studio
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  CreditCard,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  Landmark,
  Search,
  Lock,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";

export interface PendingCardTx {
  payment_tx_id: string;
  transaction_no: string;
  invoice_id: string;
  invoice_no?: string | null;
  invoice_date?: string | null;
  customer_name?: string | null;
  tender_type: string;
  amount: number;
  mdr_pct: number;
  estimated_mdr: number;
  estimated_net: number;
  acquirer_name?: string | null;
  gateway_reference?: string | null;
  captured_at?: string | null;
}

export interface PendingCardsSummary {
  items: PendingCardTx[];
  total_gross: number;
  total_estimated_mdr: number;
  total_estimated_net: number;
  acquirers: string[];
}

export interface CardBatchRecord {
  id: string;
  batch_no: string;
  acquirer_name: string;
  submission_date: string;
  total_gross_amount: number;
  expected_mdr_amount: number;
  expected_net_amount: number;
  realised_amount?: number | null;
  mdr_variance_amount: number;
  bank_reference_no?: string | null;
  realisation_date?: string | null;
  status: "SUBMITTED" | "REALISED" | "DISPUTED" | "CANCELLED";
  remarks?: string | null;
  item_count: number;
}

export interface CardClearingWorkspaceProps {
  initialTab?: "SUBMISSION" | "REALISATION";
  onNotification?: (title: string, msg: string, type: "success" | "error" | "info") => void;
}

export const CardClearingWorkspace: React.FC<CardClearingWorkspaceProps> = ({
  initialTab = "SUBMISSION",
  onNotification,
}) => {
  const [activeTab, setActiveTab] = useState<"SUBMISSION" | "REALISATION">(initialTab);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Pending submission state
  const [pendingData, setPendingData] = useState<PendingCardsSummary | null>(null);
  const [selectedTxIds, setSelectedTxIds] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [tenderFilter, setTenderFilter] = useState<string>("ALL");
  const [acquirerName, setAcquirerName] = useState<string>("HDFC EDC Acquirer");
  const [batchRemarks, setBatchRemarks] = useState<string>("");

  // Batch history & realisation state
  const [batches, setBatches] = useState<CardBatchRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [realisingBatch, setRealisingBatch] = useState<CardBatchRecord | null>(null);
  const [realisedAmountInput, setRealisedAmountInput] = useState<string>("");
  const [bankRefInput, setBankRefInput] = useState<string>("");
  const [markDisputed, setMarkDisputed] = useState<boolean>(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pendingRes, batchRes] = await Promise.all([
        apiFetchV1<PendingCardsSummary>("/clearing/cards/pending"),
        apiFetchV1<CardBatchRecord[]>("/clearing/cards/batches"),
      ]);
      setPendingData(pendingRes);
      setBatches(batchRes || []);
      if (pendingRes?.acquirers?.length > 0 && acquirerName === "HDFC EDC Acquirer") {
        setAcquirerName(pendingRes.acquirers[0]);
      }
    } catch (err: any) {
      setError(err?.message || "Unable to load card clearing workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredPending = useMemo(() => {
    const rows = pendingData?.items || [];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (tenderFilter !== "ALL" && r.tender_type.toUpperCase() !== tenderFilter) return false;
      if (!q) return true;
      return (
        r.transaction_no.toLowerCase().includes(q) ||
        (r.invoice_no || "").toLowerCase().includes(q) ||
        (r.customer_name || "").toLowerCase().includes(q) ||
        (r.gateway_reference || "").toLowerCase().includes(q)
      );
    });
  }, [pendingData, searchQuery, tenderFilter]);

  const selectedRows = useMemo(
    () => filteredPending.filter((r) => selectedTxIds[r.payment_tx_id]),
    [filteredPending, selectedTxIds]
  );

  const selectedTotals = useMemo(() => {
    return selectedRows.reduce(
      (acc, r) => ({
        gross: acc.gross + Number(r.amount || 0),
        mdr: acc.mdr + Number(r.estimated_mdr || 0),
        net: acc.net + Number(r.estimated_net || 0),
      }),
      { gross: 0, mdr: 0, net: 0 }
    );
  }, [selectedRows]);

  const toggleAllFiltered = () => {
    if (filteredPending.length === 0) return;
    const allSelected = filteredPending.every((r) => selectedTxIds[r.payment_tx_id]);
    const next = { ...selectedTxIds };
    for (const r of filteredPending) {
      next[r.payment_tx_id] = !allSelected;
    }
    setSelectedTxIds(next);
  };

  const handleSubmitBatch = async () => {
    if (selectedRows.length === 0) {
      setError("Select at least one unsettled card slip to submit.");
      return;
    }
    if (!acquirerName.trim()) {
      setError("Enter Acquirer / EDC Bank name before submitting.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await apiFetchV1<CardBatchRecord>("/clearing/cards/batches/submit", {
        method: "POST",
        body: JSON.stringify({
          acquirer_name: acquirerName.trim(),
          transaction_ids: selectedRows.map((r) => r.payment_tx_id),
          remarks: batchRemarks.trim() || undefined,
        }),
      });
      onNotification?.(
        "Card Batch Submitted",
        `Batch ${created.batch_no} submitted (${created.item_count} slips, ₹${created.total_gross_amount.toFixed(2)}).`,
        "success"
      );
      setSelectedTxIds({});
      setBatchRemarks("");
      await loadData();
      setActiveTab("REALISATION");
    } catch (err: any) {
      setError(err?.message || "Failed to submit card clearing batch.");
    } finally {
      setSubmitting(false);
    }
  };

  const openRealisePanel = (batch: CardBatchRecord) => {
    setRealisingBatch(batch);
    setRealisedAmountInput(batch.expected_net_amount.toFixed(2));
    setBankRefInput("");
    setMarkDisputed(false);
    setError(null);
  };

  const handleConfirmRealisation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!realisingBatch) return;
    const amt = parseFloat(realisedAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid positive realised amount credited by bank.");
      return;
    }
    if (bankRefInput.trim().length < 2) {
      setError("Bank UTR / Settlement Reference is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await apiFetchV1<CardBatchRecord>(
        `/clearing/cards/batches/${realisingBatch.id}/realise`,
        {
          method: "POST",
          body: JSON.stringify({
            realised_amount: Number(amt.toFixed(2)),
            bank_reference_no: bankRefInput.trim(),
            mark_disputed: markDisputed,
          }),
        }
      );
      onNotification?.(
        "Settlement Reconciled",
        `Batch ${updated.batch_no} marked ${updated.status} (UTR ${updated.bank_reference_no}).`,
        "success"
      );
      setRealisingBatch(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || "Failed to realise batch settlement.");
    } finally {
      setSubmitting(false);
    }
  };

  const visibleBatches = useMemo(() => {
    if (statusFilter === "ALL") return batches;
    return batches.filter((b) => b.status === statusFilter);
  }, [batches, statusFilter]);

  return (
    <div className="h-full flex flex-col bg-[#f8f9fa] dark:bg-[#121517] text-[#191c1e] dark:text-[#eff1f3] overflow-hidden">
      {/* Header Toolbar */}
      <div className="px-6 py-3.5 bg-white dark:bg-[#191c1e] border-b border-[#c4c5d5] dark:border-[#444653] flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-[#dde1ff] dark:bg-[#1e2c52] text-[#00288e] dark:text-[#a8b8ff]">
            <CreditCard size={18} />
          </div>
          <div>
            <h1 className="text-base font-bold">Credit Card Acquirer Clearing &amp; Realisation</h1>
            <p className="text-xs text-[#565e74] dark:text-[#bec6e0]">
              Batch unsettled POS card/UPI slips for bank submission and reconcile net MDR credits.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex bg-[#e7e8e9] dark:bg-[#2d3133] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab("SUBMISSION")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                activeTab === "SUBMISSION"
                  ? "bg-white dark:bg-[#131b2e] text-[#00288e] dark:text-[#a8b8ff] shadow-xs"
                  : "text-[#565e74] dark:text-[#bec6e0]"
              }`}
            >
              1. Submission ({pendingData?.items.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("REALISATION")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                activeTab === "REALISATION"
                  ? "bg-white dark:bg-[#131b2e] text-[#00288e] dark:text-[#a8b8ff] shadow-xs"
                  : "text-[#565e74] dark:text-[#bec6e0]"
              }`}
            >
              2. Realisation &amp; Settlement ({batches.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="px-3 py-1.5 border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#2d3133] rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-[#e7e8e9] transition"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="px-6 py-2.5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 shrink-0">
          <AlertCircle size={15} className="shrink-0" />
          <span className="font-medium">{error}</span>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-hidden p-5 flex flex-col gap-4">
        {activeTab === "SUBMISSION" ? (
          <>
            {/* Filter & Batch Action Bar */}
            <div className="bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end shrink-0">
              <div className="md:col-span-3">
                <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                  Search Slip / Invoice
                </label>
                <div className="relative">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#757684]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tx No, Invoice No, Auth Ref..."
                    className="w-full pl-8 pr-3 py-1.5 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#121517] text-xs outline-none"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                  Tender
                </label>
                <select
                  value={tenderFilter}
                  onChange={(e) => setTenderFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#121517] text-xs outline-none"
                >
                  <option value="ALL">All Card / UPI</option>
                  <option value="CARD">CARD</option>
                  <option value="UPI">UPI</option>
                  <option value="CREDIT_CARD">CREDIT CARD</option>
                  <option value="DEBIT_CARD">DEBIT CARD</option>
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                  Target Acquirer / EDC Bank
                </label>
                <input
                  type="text"
                  value={acquirerName}
                  onChange={(e) => setAcquirerName(e.target.value)}
                  placeholder="HDFC EDC / Pine Labs..."
                  className="w-full px-3 py-1.5 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#121517] text-xs font-semibold outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                  Selected ({selectedRows.length})
                </label>
                <div className="text-xs font-mono font-bold text-[#00288e]">
                  ₹{selectedTotals.gross.toFixed(2)} (Net ₹{selectedTotals.net.toFixed(2)})
                </div>
              </div>

              <div className="md:col-span-2 flex justify-end">
                <button
                  type="button"
                  disabled={submitting || selectedRows.length === 0}
                  onClick={() => void handleSubmitBatch()}
                  className="w-full px-4 py-2 bg-[#00288e] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                  <span>Submit Batch</span>
                </button>
              </div>
            </div>

            {/* Pending Slips Grid */}
            <div className="flex-1 bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl overflow-hidden flex flex-col">
              <div className="overflow-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#edeeef] dark:bg-[#131b2e] sticky top-0 text-[10px] font-bold uppercase text-[#565e74] border-b border-[#c4c5d5] dark:border-[#444653]">
                    <tr>
                      <th className="px-3 py-2.5 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredPending.length > 0 &&
                            filteredPending.every((r) => selectedTxIds[r.payment_tx_id])
                          }
                          onChange={toggleAllFiltered}
                        />
                      </th>
                      <th className="px-3 py-2.5">Tx No</th>
                      <th className="px-3 py-2.5">Invoice</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Tender</th>
                      <th className="px-3 py-2.5">Auth / Gateway Ref</th>
                      <th className="px-3 py-2.5 text-right">Gross (₹)</th>
                      <th className="px-3 py-2.5 text-right">Est. MDR</th>
                      <th className="px-3 py-2.5 text-right">Est. Net (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eceef0] dark:divide-[#2d3133]">
                    {filteredPending.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="px-6 py-12 text-center text-[#757684]">
                          {loading ? "Loading unsettled card slips..." : "No unsettled card/UPI slips pending submission."}
                        </td>
                      </tr>
                    ) : (
                      filteredPending.map((row) => {
                        const checked = Boolean(selectedTxIds[row.payment_tx_id]);
                        return (
                          <tr
                            key={row.payment_tx_id}
                            className={`cursor-pointer ${
                              checked ? "bg-[#f0f4ff] dark:bg-[#1a233b]" : "hover:bg-[#f8f9fa] dark:hover:bg-[#22262a]"
                            }`}
                            onClick={() =>
                              setSelectedTxIds((prev) => ({
                                ...prev,
                                [row.payment_tx_id]: !prev[row.payment_tx_id],
                              }))
                            }
                          >
                            <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedTxIds((prev) => ({
                                    ...prev,
                                    [row.payment_tx_id]: e.target.checked,
                                  }))
                                }
                              />
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-[#00288e]">{row.transaction_no}</td>
                            <td className="px-3 py-2 font-mono">{row.invoice_no || row.invoice_id}</td>
                            <td className="px-3 py-2">{row.invoice_date || "-"}</td>
                            <td className="px-3 py-2">{row.customer_name || "Counter Customer"}</td>
                            <td className="px-3 py-2 font-semibold">{row.tender_type}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-[#565e74]">
                              {row.gateway_reference || "-"}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              ₹{row.amount.toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-amber-700">
                              ₹{row.estimated_mdr.toFixed(2)} ({row.mdr_pct.toFixed(2)}%)
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">
                              ₹{row.estimated_net.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Batch Realisation Filter + Modal Bar */}
            <div className="bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold uppercase text-[10px] text-[#565e74]">Status Filter:</span>
                {["ALL", "SUBMITTED", "REALISED", "DISPUTED"].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                      statusFilter === st
                        ? "bg-[#00288e] text-white"
                        : "bg-[#f1f3f5] dark:bg-[#2d3133] text-[#565e74]"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[#565e74] flex items-center gap-1">
                <Lock size={11} /> Submitted slips are automatically locked from post-bill payment amendment.
              </span>
            </div>

            {realisingBatch && (
              <form
                onSubmit={(e) => void handleConfirmRealisation(e)}
                className="bg-[#f0f4ff] dark:bg-[#1a233b] border border-[#00288e]/40 rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end shrink-0"
              >
                <div className="md:col-span-3">
                  <div className="text-[10px] font-bold uppercase text-[#00288e]">Reconciling Batch</div>
                  <div className="text-xs font-mono font-bold mt-0.5">
                    {realisingBatch.batch_no} • Expected Net ₹{realisingBatch.expected_net_amount.toFixed(2)}
                  </div>
                </div>
                <div className="md:col-span-3">
                  <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                    Bank UTR / Ref No
                  </label>
                  <input
                    type="text"
                    required
                    value={bankRefInput}
                    onChange={(e) => setBankRefInput(e.target.value)}
                    placeholder="UTR26122690123"
                    className="w-full px-3 py-1.5 border border-[#c4c5d5] rounded-lg bg-white dark:bg-[#191c1e] text-xs font-mono outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                    Realised Amount (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={realisedAmountInput}
                    onChange={(e) => setRealisedAmountInput(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#c4c5d5] rounded-lg bg-white dark:bg-[#191c1e] text-xs font-mono font-bold outline-none"
                  />
                </div>
                <div className="md:col-span-2 flex items-center gap-2 pb-1.5">
                  <input
                    id="mark-disputed-chk"
                    type="checkbox"
                    checked={markDisputed}
                    onChange={(e) => setMarkDisputed(e.target.checked)}
                  />
                  <label htmlFor="mark-disputed-chk" className="text-xs font-semibold">
                    Flag Variance Dispute
                  </label>
                </div>
                <div className="md:col-span-2 flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setRealisingBatch(null)}
                    className="px-3 py-1.5 border border-[#c4c5d5] bg-white rounded-lg text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold flex items-center gap-1"
                  >
                    <Landmark size={13} /> Confirm
                  </button>
                </div>
              </form>
            )}

            <div className="flex-1 bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl overflow-hidden flex flex-col">
              <div className="overflow-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#edeeef] dark:bg-[#131b2e] sticky top-0 text-[10px] font-bold uppercase text-[#565e74] border-b border-[#c4c5d5] dark:border-[#444653]">
                    <tr>
                      <th className="px-3 py-2.5">Batch No</th>
                      <th className="px-3 py-2.5">Acquirer</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5 text-center">Slips</th>
                      <th className="px-3 py-2.5 text-right">Gross (₹)</th>
                      <th className="px-3 py-2.5 text-right">Expected Net (₹)</th>
                      <th className="px-3 py-2.5 text-right">Realised (₹)</th>
                      <th className="px-3 py-2.5 text-right">Variance (₹)</th>
                      <th className="px-3 py-2.5">Bank UTR</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eceef0] dark:divide-[#2d3133]">
                    {visibleBatches.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-6 py-12 text-center text-[#757684]">
                          No card clearing batches recorded yet.
                        </td>
                      </tr>
                    ) : (
                      visibleBatches.map((b) => (
                        <tr key={b.id} className="hover:bg-[#f8f9fa] dark:hover:bg-[#22262a]">
                          <td className="px-3 py-2 font-mono font-bold text-[#00288e]">{b.batch_no}</td>
                          <td className="px-3 py-2 font-semibold">{b.acquirer_name}</td>
                          <td className="px-3 py-2">{b.submission_date}</td>
                          <td className="px-3 py-2 text-center font-mono">{b.item_count}</td>
                          <td className="px-3 py-2 text-right font-mono">₹{b.total_gross_amount.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-mono">₹{b.expected_net_amount.toFixed(2)}</td>
                          <td className="px-3 py-2 text-right font-mono font-bold">
                            {b.realised_amount != null ? `₹${b.realised_amount.toFixed(2)}` : "-"}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">
                            {b.mdr_variance_amount !== 0 ? `₹${b.mdr_variance_amount.toFixed(2)}` : "₹0.00"}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px]">{b.bank_reference_no || "-"}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                b.status === "REALISED"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : b.status === "DISPUTED"
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {b.status}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {b.status === "SUBMITTED" ? (
                              <button
                                type="button"
                                onClick={() => openRealisePanel(b)}
                                className="px-2.5 py-1 bg-[#00288e] text-white rounded-lg text-[11px] font-bold hover:bg-[#1e40af]"
                              >
                                Realise
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                                <CheckCircle2 size={12} /> Settled
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default CardClearingWorkspace;
