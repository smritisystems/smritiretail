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
 * Classification: Phase 3 Track 3B — Credit Sale Settlement, Clear Credit Note & Opening Balance
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  FileCheck2,
  Search,
  AlertCircle,
  CheckCircle2,
  Loader2,
  User,
  Receipt,
  Wallet,
  RefreshCw,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";

export interface CreditCustomerSummary {
  customer_id: string;
  code?: string | null;
  name: string;
  mobile?: string | null;
  outstanding: number;
  credit_limit: number;
}

export interface OpenCreditInvoiceItem {
  invoice_id: string;
  invoice_no: string;
  date: string;
  grand_total: number;
  paid_amount: number;
  balance_amount: number;
  payment_mode?: string | null;
  status: string;
}

export interface OpenCreditNoteItem {
  id: string;
  credit_note_no: string;
  sales_return_id: string;
  issued_amount: number;
  redeemed_amount: number;
  remaining_balance: number;
  status: string;
  reuse_allowed: boolean;
}

export interface CreditLedgerHistoryItem {
  id: string;
  entry_date: string;
  entry_type: string;
  amount: number;
  balance_after: number;
  reference_type: string;
  reference_id: string;
  notes?: string | null;
}

export interface CustomerCreditWorkspace {
  customer: CreditCustomerSummary;
  open_invoices: OpenCreditInvoiceItem[];
  open_credit_notes: OpenCreditNoteItem[];
  recent_ledger: CreditLedgerHistoryItem[];
}

export interface CreditSaleSettlementWorkspaceProps {
  initialTab?: "CLEAR_CN" | "OPENING_BALANCE";
  onNotification?: (title: string, msg: string, type: "success" | "error" | "info") => void;
}

export const CreditSaleSettlementWorkspace: React.FC<CreditSaleSettlementWorkspaceProps> = ({
  initialTab = "CLEAR_CN",
  onNotification,
}) => {
  const [activeTab, setActiveTab] = useState<"CLEAR_CN" | "OPENING_BALANCE">(initialTab);
  const [customerSearch, setCustomerSearch] = useState<string>("");
  const [customers, setCustomers] = useState<CreditCustomerSummary[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<CustomerCreditWorkspace | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Clear CN form state
  const [selectedCnNo, setSelectedCnNo] = useState<string>("");
  const [allocInputs, setAllocInputs] = useState<Record<string, string>>({});
  const [clearNotes, setClearNotes] = useState<string>("");

  // Opening balance form state
  const [openRefNo, setOpenRefNo] = useState<string>("");
  const [openEntryType, setOpenEntryType] = useState<"DEBIT" | "CREDIT">("DEBIT");
  const [openAmount, setOpenAmount] = useState<string>("");
  const [openNotes, setOpenNotes] = useState<string>("");

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = customerSearch.trim() ? `?q=${encodeURIComponent(customerSearch.trim())}` : "";
      const rows = await apiFetchV1<CreditCustomerSummary[]>(`/credit-settlements/customers${qs}`);
      setCustomers(rows || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load credit customers.");
    } finally {
      setLoading(false);
    }
  }, [customerSearch]);

  const loadWorkspace = useCallback(async (custId: string) => {
    setLoading(true);
    setError(null);
    try {
      const ws = await apiFetchV1<CustomerCreditWorkspace>(
        `/credit-settlements/customers/${encodeURIComponent(custId)}/workspace`
      );
      setWorkspace(ws);
      setSelectedCnNo(ws.open_credit_notes?.[0]?.credit_note_no || "");
      setAllocInputs({});
    } catch (err: any) {
      setError(err?.message || "Failed to load customer credit workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchCustomers();
  }, [fetchCustomers]);

  const selectedCn = useMemo(
    () => workspace?.open_credit_notes.find((cn) => cn.credit_note_no === selectedCnNo) || null,
    [workspace, selectedCnNo]
  );

  const totalAllocated = useMemo(() => {
    return Object.values(allocInputs).reduce((sum, raw) => {
      const n = parseFloat(raw);
      return sum + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
  }, [allocInputs]);

  const handleAutoAllocateFifo = () => {
    if (!workspace || !selectedCn) return;
    let remaining = Number(selectedCn.remaining_balance || 0);
    const next: Record<string, string> = {};
    for (const inv of workspace.open_invoices) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, Number(inv.balance_amount || 0));
      if (take > 0) {
        next[inv.invoice_id] = take.toFixed(2);
        remaining = Math.round((remaining - take) * 100) / 100;
      }
    }
    setAllocInputs(next);
  };

  const handleClearCreditNote = async () => {
    if (!workspace || !selectedCn) {
      setError("Select a customer and an open Credit Note.");
      return;
    }
    const allocations = Object.entries(allocInputs)
      .map(([invoice_id, raw]) => ({ invoice_id, amount: Number((parseFloat(raw) || 0).toFixed(2)) }))
      .filter((a) => a.amount > 0);
    if (allocations.length === 0) {
      setError("Allocate a positive amount to at least one open invoice.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetchV1<any>("/credit-settlements/clear-credit-note", {
        method: "POST",
        body: JSON.stringify({
          customer_id: workspace.customer.customer_id,
          credit_note_no: selectedCn.credit_note_no,
          allocations,
          notes: clearNotes.trim() || undefined,
        }),
      });
      onNotification?.(
        "Credit Note Cleared",
        `Applied ₹${Number(res.total_applied || 0).toFixed(2)} from ${res.credit_note_no}.`,
        "success"
      );
      setClearNotes("");
      await loadWorkspace(workspace.customer.customer_id);
      await fetchCustomers();
    } catch (err: any) {
      setError(err?.message || "Failed to clear Credit Note against invoices.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) {
      setError("Select a customer first.");
      return;
    }
    const amt = parseFloat(openAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid positive opening amount.");
      return;
    }
    if (openRefNo.trim().length < 2) {
      setError("Reference / Legacy Ledger Number is required.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetchV1<any>("/credit-settlements/opening-balance", {
        method: "POST",
        body: JSON.stringify({
          customer_id: workspace.customer.customer_id,
          amount: Number(amt.toFixed(2)),
          reference_no: openRefNo.trim(),
          entry_type: openEntryType,
          notes: openNotes.trim() || undefined,
        }),
      });
      onNotification?.(
        "Opening Balance Posted",
        `Customer balance updated to ₹${Number(res.balance_after || 0).toFixed(2)}.`,
        "success"
      );
      setOpenRefNo("");
      setOpenAmount("");
      setOpenNotes("");
      await loadWorkspace(workspace.customer.customer_id);
      await fetchCustomers();
    } catch (err: any) {
      setError(err?.message || "Failed to post opening balance.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#f8f9fa] dark:bg-[#121517] text-[#191c1e] dark:text-[#eff1f3] overflow-hidden">
      {/* Header */}
      <div className="px-6 py-3.5 bg-white dark:bg-[#191c1e] border-b border-[#c4c5d5] dark:border-[#444653] flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-[#dde1ff] dark:bg-[#1e2c52] text-[#00288e] dark:text-[#a8b8ff]">
            <FileCheck2 size={18} />
          </div>
          <div>
            <h1 className="text-base font-bold">Credit Sale Settlement &amp; Clear Credit Note</h1>
            <p className="text-xs text-[#565e74] dark:text-[#bec6e0]">
              Knock off open return Credit Notes against unpaid customer credit bills or seed audited opening dues.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex bg-[#e7e8e9] dark:bg-[#2d3133] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab("CLEAR_CN")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                activeTab === "CLEAR_CN"
                  ? "bg-white dark:bg-[#131b2e] text-[#00288e] dark:text-[#a8b8ff] shadow-xs"
                  : "text-[#565e74]"
              }`}
            >
              Clear Credit Note
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("OPENING_BALANCE")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                activeTab === "OPENING_BALANCE"
                  ? "bg-white dark:bg-[#131b2e] text-[#00288e] dark:text-[#a8b8ff] shadow-xs"
                  : "text-[#565e74]"
              }`}
            >
              Set Opening Balance
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              void fetchCustomers();
              if (selectedCustomerId) void loadWorkspace(selectedCustomerId);
            }}
            className="px-3 py-1.5 border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#2d3133] rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="px-6 py-2.5 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 flex items-center gap-2 text-xs text-rose-700 shrink-0">
          <AlertCircle size={15} className="shrink-0" />
          <span className="font-medium">{error}</span>
        </div>
      )}

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left Customer List */}
        <div className="lg:col-span-4 border-r border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#191c1e] flex flex-col overflow-hidden">
          <div className="p-3 border-b border-[#eceef0] dark:border-[#2d3133]">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#757684]" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Filter customer name, code, mobile..."
                className="w-full pl-8 pr-3 py-1.5 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-[#f8f9fa] dark:bg-[#121517] text-xs outline-none"
              />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#eceef0] dark:divide-[#2d3133]">
            {customers.map((c) => {
              const active = selectedCustomerId === c.customer_id;
              return (
                <button
                  key={c.customer_id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(c.customer_id);
                    void loadWorkspace(c.customer_id);
                  }}
                  className={`w-full px-4 py-3 text-left flex justify-between items-center text-xs transition ${
                    active ? "bg-[#f0f4ff] dark:bg-[#1a233b]" : "hover:bg-[#f8f9fa] dark:hover:bg-[#22262a]"
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="font-bold truncate">{c.name}</div>
                    <div className="text-[11px] text-[#565e74] font-mono">
                      {c.code || "-"} • {c.mobile || "-"}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-[#ba1a1a]">
                      ₹{Number(c.outstanding || 0).toFixed(2)}
                    </div>
                    <div className="text-[10px] text-[#565e74]">Due</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Detail Workspace */}
        <div className="lg:col-span-8 flex flex-col overflow-auto p-5 gap-4">
          {!workspace ? (
            <div className="h-full flex flex-col items-center justify-center text-xs text-[#757684] gap-2">
              <User size={28} />
              <span>Select a customer from the left directory to manage credit settlements.</span>
            </div>
          ) : (
            <>
              <div className="bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl p-4 flex flex-wrap justify-between items-center gap-4">
                <div>
                  <div className="text-sm font-bold">{workspace.customer.name}</div>
                  <div className="text-xs text-[#565e74] font-mono">
                    {workspace.customer.code || workspace.customer.customer_id} • Limit ₹
                    {workspace.customer.credit_limit.toFixed(2)}
                  </div>
                </div>
                <div className="flex items-center gap-6">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[#565e74]">Total Outstanding</div>
                    <div className="text-lg font-mono font-bold text-[#ba1a1a]">
                      ₹{workspace.customer.outstanding.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-[#565e74]">Open CNs</div>
                    <div className="text-lg font-mono font-bold text-[#00288e]">
                      {workspace.open_credit_notes.length}
                    </div>
                  </div>
                </div>
              </div>

              {activeTab === "CLEAR_CN" ? (
                <div className="bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl p-4 space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="flex-1 min-w-[240px]">
                      <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                        Select Open Credit Note
                      </label>
                      <select
                        value={selectedCnNo}
                        onChange={(e) => {
                          setSelectedCnNo(e.target.value);
                          setAllocInputs({});
                        }}
                        className="w-full px-3 py-2 border border-[#c4c5d5] rounded-lg bg-white dark:bg-[#121517] text-xs font-mono font-bold outline-none"
                      >
                        {workspace.open_credit_notes.length === 0 ? (
                          <option value="">No open Credit Notes for this customer</option>
                        ) : (
                          workspace.open_credit_notes.map((cn) => (
                            <option key={cn.id} value={cn.credit_note_no}>
                              {cn.credit_note_no} — Avail ₹{cn.remaining_balance.toFixed(2)} ({cn.status})
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={!selectedCn || workspace.open_invoices.length === 0}
                      onClick={handleAutoAllocateFifo}
                      className="px-3.5 py-2 border border-[#00288e] text-[#00288e] rounded-lg text-xs font-bold disabled:opacity-40"
                    >
                      Auto-Allocate FIFO
                    </button>
                  </div>

                  <div className="border border-[#eceef0] dark:border-[#2d3133] rounded-xl overflow-hidden">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[#edeeef] dark:bg-[#131b2e] text-[10px] font-bold uppercase text-[#565e74]">
                        <tr>
                          <th className="px-3 py-2">Invoice No</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2 text-right">Net Total</th>
                          <th className="px-3 py-2 text-right">Balance Due</th>
                          <th className="px-3 py-2 text-right w-36">Apply From CN (₹)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eceef0] dark:divide-[#2d3133]">
                        {workspace.open_invoices.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-6 text-center text-[#757684]">
                              No unpaid credit invoices pending for this customer.
                            </td>
                          </tr>
                        ) : (
                          workspace.open_invoices.map((inv) => (
                            <tr key={inv.invoice_id}>
                              <td className="px-3 py-2 font-mono font-bold text-[#00288e]">{inv.invoice_no}</td>
                              <td className="px-3 py-2">{inv.date}</td>
                              <td className="px-3 py-2 text-right font-mono">₹{inv.grand_total.toFixed(2)}</td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-[#ba1a1a]">
                                ₹{inv.balance_amount.toFixed(2)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  max={inv.balance_amount}
                                  step="0.01"
                                  value={allocInputs[inv.invoice_id] || ""}
                                  onChange={(e) =>
                                    setAllocInputs((prev) => ({
                                      ...prev,
                                      [inv.invoice_id]: e.target.value,
                                    }))
                                  }
                                  placeholder="0.00"
                                  className="w-28 px-2 py-1 border border-[#c4c5d5] rounded text-right font-mono font-bold text-xs outline-none"
                                />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="text-xs font-mono">
                      Total Applied: <strong className="text-[#00288e]">₹{totalAllocated.toFixed(2)}</strong>
                      {selectedCn ? ` / ₹${selectedCn.remaining_balance.toFixed(2)} CN Balance` : ""}
                    </div>
                    <button
                      type="button"
                      disabled={submitting || !selectedCn || totalAllocated <= 0}
                      onClick={() => void handleClearCreditNote()}
                      className="px-5 py-2 bg-[#00288e] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      {submitting ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                      Clear Credit Note Against Selected Bills
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handlePostOpeningBalance(e)}
                  className="bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
                >
                  <div className="md:col-span-3">
                    <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                      Reference No
                    </label>
                    <input
                      type="text"
                      required
                      value={openRefNo}
                      onChange={(e) => setOpenRefNo(e.target.value)}
                      placeholder="OB-2026-001"
                      className="w-full px-3 py-1.5 border border-[#c4c5d5] rounded-lg text-xs font-mono outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                      Type
                    </label>
                    <select
                      value={openEntryType}
                      onChange={(e) => setOpenEntryType(e.target.value as "DEBIT" | "CREDIT")}
                      className="w-full px-2.5 py-1.5 border border-[#c4c5d5] rounded-lg text-xs font-bold outline-none"
                    >
                      <option value="DEBIT">DEBIT (Due)</option>
                      <option value="CREDIT">CREDIT (Advance)</option>
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                      Amount (₹)
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="0.01"
                      required
                      value={openAmount}
                      onChange={(e) => setOpenAmount(e.target.value)}
                      placeholder="2500.00"
                      className="w-full px-3 py-1.5 border border-[#c4c5d5] rounded-lg text-xs font-mono font-bold outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">
                      Notes
                    </label>
                    <input
                      type="text"
                      value={openNotes}
                      onChange={(e) => setOpenNotes(e.target.value)}
                      placeholder="Legacy carry-forward"
                      className="w-full px-3 py-1.5 border border-[#c4c5d5] rounded-lg text-xs outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full px-4 py-2 bg-[#00288e] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Wallet size={13} /> Post Entry
                    </button>
                  </div>
                </form>
              )}

              {/* Customer Credit Audit Ledger */}
              <div className="bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#edeeef] dark:bg-[#131b2e] border-b border-[#c4c5d5] dark:border-[#444653] text-[10px] font-bold uppercase text-[#565e74] flex items-center gap-1.5">
                  <Receipt size={12} /> Recent Credit Ledger Entries
                </div>
                <div className="overflow-x-auto max-h-56">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="border-b border-[#eceef0] text-[10px] uppercase text-[#565e74]">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Ref Type / ID</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2 text-right">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eceef0] dark:divide-[#2d3133]">
                      {workspace.recent_ledger.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-4 text-center text-[#757684]">
                            No ledger movements recorded yet.
                          </td>
                        </tr>
                      ) : (
                        workspace.recent_ledger.map((le) => (
                          <tr key={le.id}>
                            <td className="px-3 py-1.5 text-[11px]">{le.entry_date.slice(0, 10)}</td>
                            <td className="px-3 py-1.5 font-bold">{le.entry_type}</td>
                            <td className="px-3 py-1.5 font-mono text-[11px]">
                              {le.reference_type}: {le.reference_id}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono">₹{le.amount.toFixed(2)}</td>
                            <td className="px-3 py-1.5 text-right font-mono font-bold">
                              ₹{le.balance_after.toFixed(2)}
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
    </div>
  );
};

export default CreditSaleSettlementWorkspace;
