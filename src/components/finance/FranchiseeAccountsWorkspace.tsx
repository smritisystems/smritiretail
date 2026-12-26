/**
 * Project      : SMRITI Retail OS
 * Module       : Franchisee Accounts, Remittances to HO & Pay-in Slip Generation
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
import { Building, CheckCircle2, Plus, RefreshCw } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";

interface OutstandingRow {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  chain_node_type: string;
  credit_limit?: number | null;
  gross_billed: number;
  verified_remitted: number;
  pending_verification: number;
  net_outstanding: number;
}

interface RemittanceRow {
  id: string;
  remittance_no: string;
  remittance_date: string;
  franchisee_branch_id: string;
  franchisee_name: string;
  payment_mode: string;
  reference_no?: string | null;
  amount: number;
  status: string;
}

interface PayinSlipRow {
  id: string;
  slip_no: string;
  deposit_date: string;
  franchisee_branch_id: string;
  franchisee_name: string;
  bank_name: string;
  cash_amount: number;
  cheque_amount: number;
  total_amount: number;
  cheque_count: number;
  status: string;
}

export interface FranchiseeAccountsWorkspaceProps {
  initialTab?: "OUTSTANDING" | "PAYMENTS_HO" | "PAYIN_SLIP";
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const FranchiseeAccountsWorkspace: React.FC<FranchiseeAccountsWorkspaceProps> = ({
  initialTab = "OUTSTANDING",
  onNotification,
}) => {
  const [tab, setTab] = useState<"OUTSTANDING" | "PAYMENTS_HO" | "PAYIN_SLIP">(initialTab);
  const [outstanding, setOutstanding] = useState<OutstandingRow[]>([]);
  const [remittances, setRemittances] = useState<RemittanceRow[]>([]);
  const [payins, setPayins] = useState<PayinSlipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [remitMode, setRemitMode] = useState("BANK_TRANSFER");
  const [remitRef, setRemitRef] = useState("");
  const [remitAmount, setRemitAmount] = useState("");

  const [slipBank, setSlipBank] = useState("HDFC Bank — Main Collection A/c");
  const [slipCash, setSlipCash] = useState("0");
  const [slipCheque, setSlipCheque] = useState("0");
  const [slipChequeCnt, setSlipChequeCnt] = useState("0");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [oRows, rRows, pRows] = await Promise.all([
        apiFetchV1<OutstandingRow[]>("/franchisee/outstanding"),
        apiFetchV1<RemittanceRow[]>("/franchisee/remittances"),
        apiFetchV1<PayinSlipRow[]>("/franchisee/payin-slips"),
      ]);
      const oList = Array.isArray(oRows) ? oRows : [];
      setOutstanding(oList);
      if (!selectedBranchId && oList[0]) setSelectedBranchId(oList[0].branch_id);
      setRemittances(Array.isArray(rRows) ? rRows : []);
      setPayins(Array.isArray(pRows) ? pRows : []);
    } catch (err) {
      onNotification?.("Load Failed", err instanceof Error ? err.message : "Could not load franchisee ledger.", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotification, selectedBranchId]);

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSubmitRemittance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranchId || Number(remitAmount) <= 0) {
      onNotification?.("Validation", "Select branch and enter remittance amount > 0.", "error");
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetchV1<RemittanceRow>("/franchisee/remittances", {
        method: "POST",
        body: JSON.stringify({
          franchisee_branch_id: selectedBranchId,
          payment_mode: remitMode,
          reference_no: remitRef.trim() || null,
          amount: Number(remitAmount),
        }),
      });
      onNotification?.("Remittance Recorded", `Submitted ${created.remittance_no} to HO.`, "success");
      setRemitAmount("");
      setRemitRef("");
      await loadAll();
    } catch (err) {
      onNotification?.("Submit Failed", err instanceof Error ? err.message : "Failed to save remittance.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyRemit = async (id: string, approve: boolean) => {
    try {
      await apiFetchV1(`/franchisee/remittances/${encodeURIComponent(id)}/verify`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      });
      onNotification?.("Remittance Updated", approve ? "Verified at HO." : "Rejected.", "info");
      await loadAll();
    } catch (err) {
      onNotification?.("Verify Failed", err instanceof Error ? err.message : "Could not verify remittance.", "error");
    }
  };

  const handleGeneratePayin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cash = Number(slipCash || 0);
    const chq = Number(slipCheque || 0);
    if (!selectedBranchId || cash + chq <= 0) {
      onNotification?.("Validation", "Select store and enter cash or cheque total > 0.", "error");
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetchV1<PayinSlipRow>("/franchisee/payin-slips", {
        method: "POST",
        body: JSON.stringify({
          franchisee_branch_id: selectedBranchId,
          bank_name: slipBank,
          cash_amount: cash,
          cheque_amount: chq,
          cheque_count: Number(slipChequeCnt || 0),
        }),
      });
      onNotification?.("Pay-in Slip Generated", `Slip ${created.slip_no} ready for deposit.`, "success");
      setSlipCash("0");
      setSlipCheque("0");
      await loadAll();
    } catch (err) {
      onNotification?.("Save Failed", err instanceof Error ? err.message : "Could not generate pay-in slip.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
            #FRAN-HO-001
          </span>
          <h1 className="flex items-center gap-1.5 text-[15px] font-bold text-slate-900">
            <Building className="h-4 w-4 text-indigo-600" />
            Franchisee Accounts, Payments to HO &amp; Pay-in Slips
          </h1>
          <div className="ml-2 flex gap-1 rounded border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {([
              { id: "OUTSTANDING", label: "Store Outstanding" },
              { id: "PAYMENTS_HO", label: "Payments to HO" },
              { id: "PAYIN_SLIP", label: "Pay-in Slips" },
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
          onClick={() => void loadAll()}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {tab === "OUTSTANDING" && (
          <div className="overflow-auto rounded-md border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Store / Branch</th>
                  <th className="px-3 py-2">Node Type</th>
                  <th className="px-3 py-2 text-right">Gross Billed</th>
                  <th className="px-3 py-2 text-right">Verified Remitted</th>
                  <th className="px-3 py-2 text-right">Pending Verification</th>
                  <th className="px-3 py-2 text-right">Net Receivable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {outstanding.map((o) => (
                  <tr key={o.branch_id} className="hover:bg-slate-50">
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{o.branch_name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{o.branch_code}</div>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">{o.chain_node_type}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatCurrency(o.gross_billed)}</td>
                    <td className="px-3 py-2 text-right font-mono text-emerald-700">{formatCurrency(o.verified_remitted)}</td>
                    <td className="px-3 py-2 text-right font-mono text-amber-700">{formatCurrency(o.pending_verification)}</td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{formatCurrency(o.net_outstanding)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "PAYMENTS_HO" && (
          <>
            <form onSubmit={(e) => void handleSubmitRemittance(e)} className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 bg-white p-3 md:grid-cols-6">
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="col-span-2 h-8 rounded border border-slate-300 px-2 text-xs"
              >
                {outstanding.map((o) => (
                  <option key={o.branch_id} value={o.branch_id}>
                    {o.branch_name} ({o.branch_code})
                  </option>
                ))}
              </select>
              <select value={remitMode} onChange={(e) => setRemitMode(e.target.value)} className="h-8 rounded border border-slate-300 px-2 text-xs">
                <option value="BANK_TRANSFER">NEFT / RTGS</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CASH">Cash Deposit</option>
              </select>
              <input
                type="text"
                value={remitRef}
                onChange={(e) => setRemitRef(e.target.value)}
                placeholder="UTR / Cheque #"
                className="h-8 rounded border border-slate-300 px-2 text-xs"
              />
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={remitAmount}
                onChange={(e) => setRemitAmount(e.target.value)}
                placeholder="Amount ₹"
                className="h-8 rounded border border-slate-300 px-2 text-right font-mono text-xs"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-8 items-center justify-center gap-1 rounded bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Submit to HO
              </button>
            </form>

            <div className="overflow-auto rounded-md border border-slate-200 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Remittance #</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Store</th>
                    <th className="px-3 py-2">Mode / Ref</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {remittances.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-indigo-700">{r.remittance_no}</td>
                      <td className="px-3 py-2 font-mono">{r.remittance_date}</td>
                      <td className="px-3 py-2 font-semibold">{r.franchisee_name}</td>
                      <td className="px-3 py-2">{r.payment_mode} {r.reference_no ? `· ${r.reference_no}` : ""}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{formatCurrency(r.amount)}</td>
                      <td className="px-3 py-2">
                        <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{r.status}</span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {r.status === "SUBMITTED" && (
                          <button
                            type="button"
                            onClick={() => void handleVerifyRemit(r.id, true)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Verify HO
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "PAYIN_SLIP" && (
          <>
            <form onSubmit={(e) => void handleGeneratePayin(e)} className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 bg-white p-3 md:grid-cols-6">
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="h-8 rounded border border-slate-300 px-2 text-xs"
              >
                {outstanding.map((o) => (
                  <option key={o.branch_id} value={o.branch_id}>
                    {o.branch_name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={slipBank}
                onChange={(e) => setSlipBank(e.target.value)}
                placeholder="Deposit Bank Account"
                className="col-span-2 h-8 rounded border border-slate-300 px-2 text-xs"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                value={slipCash}
                onChange={(e) => setSlipCash(e.target.value)}
                placeholder="Cash ₹"
                className="h-8 rounded border border-slate-300 px-2 text-right font-mono text-xs"
              />
              <input
                type="number"
                min="0"
                step="0.01"
                value={slipCheque}
                onChange={(e) => setSlipCheque(e.target.value)}
                placeholder="Cheque ₹"
                className="h-8 rounded border border-slate-300 px-2 text-right font-mono text-xs"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-8 items-center justify-center gap-1 rounded bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                Generate Slip
              </button>
            </form>

            <div className="overflow-auto rounded-md border border-slate-200 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Slip #</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Store</th>
                    <th className="px-3 py-2">Bank</th>
                    <th className="px-3 py-2 text-right">Cash</th>
                    <th className="px-3 py-2 text-right">Cheque</th>
                    <th className="px-3 py-2 text-right">Total</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {payins.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-indigo-700">{p.slip_no}</td>
                      <td className="px-3 py-2 font-mono">{p.deposit_date}</td>
                      <td className="px-3 py-2 font-semibold">{p.franchisee_name}</td>
                      <td className="px-3 py-2">{p.bank_name}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(p.cash_amount)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(p.cheque_amount)}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold">{formatCurrency(p.total_amount)}</td>
                      <td className="px-3 py-2 font-mono text-[11px]">{p.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
