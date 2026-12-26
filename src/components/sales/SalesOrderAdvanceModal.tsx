/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Advance Receipt Modal
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useEffect, useState } from "react";
import { X, Wallet, RotateCcw, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";
import type { SalesOrderAdvanceRecord, SalesOrderRecord } from "./SalesOrderSuiteTypes.ts";

interface Props {
  order: SalesOrderRecord | null;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
}

export const SalesOrderAdvanceModal: React.FC<Props> = ({ order, onClose, onUpdated }) => {
  const [advances, setAdvances] = useState<SalesOrderAdvanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [reasonCode, setReasonCode] = useState("ADV-RCPT");
  const [tenderType, setTenderType] = useState("UPI");
  const [amount, setAmount] = useState("");
  const [referenceNo, setReferenceNo] = useState("");
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAdvances = async (orderId: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetchV1<SalesOrderAdvanceRecord[]>(`/sales/orders/${encodeURIComponent(orderId)}/advances`);
      setAdvances(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load advance receipts.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!order) return;
    setSuccess(null);
    setError(null);
    setAmount("");
    setReferenceNo("");
    setRemarks("");
    void loadAdvances(order.id);
  }, [order?.id]);

  if (!order) return null;

  const grandTotal = Number(order.grand_total || 0);
  const paidTotal = Number(order.advance_paid_total || 0);
  const maxCollectible = Math.max(0, grandTotal - paidTotal);

  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Number(amount);
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      setError("Enter an advance amount greater than zero.");
      return;
    }
    if (grandTotal > 0 && numericAmt > maxCollectible + 0.001) {
      setError(`Advance amount exceeds remaining collectible order balance (${formatCurrency(maxCollectible)}).`);
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const created = await apiFetchV1<SalesOrderAdvanceRecord>(
        `/sales/orders/${encodeURIComponent(order.id)}/advances`,
        {
          method: "POST",
          body: JSON.stringify({
            reason_code: reasonCode,
            tender_type: tenderType,
            amount: numericAmt.toFixed(2),
            reference_no: referenceNo.trim() || null,
            remarks: remarks.trim() || null,
          }),
        },
      );
      setSuccess(`Recorded advance receipt ${created.receipt_no} (${formatCurrency(numericAmt)}).`);
      setAmount("");
      setReferenceNo("");
      setRemarks("");
      await loadAdvances(order.id);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record advance receipt.");
    } finally {
      setSaving(false);
    }
  };

  const handleRefund = async (adv: SalesOrderAdvanceRecord) => {
    setRefundingId(adv.id);
    setError(null);
    setSuccess(null);
    try {
      await apiFetchV1(
        `/sales/orders/${encodeURIComponent(order.id)}/advances/${encodeURIComponent(adv.id)}/refund`,
        {
          method: "POST",
          body: JSON.stringify({ reason: "Customer advance refunded from Sales Order console" }),
        },
      );
      setSuccess(`Refunded remaining balance on ${adv.receipt_no}.`);
      await loadAdvances(order.id);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refund could not be completed.");
    } finally {
      setRefundingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Collect Advance Receipt</h2>
              <p className="text-xs text-slate-500">
                {order.order_no} · {order.customer_name} · Order Value {formatCurrency(grandTotal)}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close advance modal">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <form onSubmit={handleCollect} className="rounded-md border border-slate-200 bg-slate-50/70 p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1" htmlFor="so-adv-reason">Reason Code</label>
                <select
                  id="so-adv-reason"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                  className="w-full h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                >
                  <option value="ADV-RCPT">ADV-RCPT · Booking Advance</option>
                  <option value="CUSTOM-ORD">CUSTOM-ORD · Custom / Fitting Deposit</option>
                  <option value="PART-DEP">PART-DEP · Partial Deposit</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1" htmlFor="so-adv-tender">Payment Mode</label>
                <select
                  id="so-adv-tender"
                  value={tenderType}
                  onChange={(e) => setTenderType(e.target.value)}
                  className="w-full h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash (Updates Open Shift Till)</option>
                  <option value="CARD">Card</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1" htmlFor="so-adv-amt">
                  Amount Received (Max {formatCurrency(maxCollectible)})
                </label>
                <input
                  id="so-adv-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-8 rounded border border-slate-300 bg-white px-2 text-xs font-mono text-slate-900"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-600 mb-1" htmlFor="so-adv-ref">UTR / Slip Reference</label>
                <input
                  id="so-adv-ref"
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="Transaction / Cheque ref"
                  className="w-full h-8 rounded border border-slate-300 bg-white px-2 text-xs font-mono text-slate-900"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional counter remarks..."
                className="flex-1 h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900"
              />
              <button
                type="submit"
                disabled={saving || maxCollectible <= 0}
                className="inline-flex items-center gap-1.5 h-8 rounded bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Record Advance Receipt
              </button>
            </div>
          </form>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">Recorded Advance Receipts</h3>
            {loading ? (
              <div className="py-6 text-center text-xs text-slate-500">Loading receipts...</div>
            ) : advances.length === 0 ? (
              <div className="rounded border border-slate-200 bg-slate-50 py-5 text-center text-xs text-slate-500">
                No advance receipts collected for this order yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-2.5 py-2">Receipt #</th>
                      <th className="px-2.5 py-2">Tender</th>
                      <th className="px-2.5 py-2 text-right">Amount</th>
                      <th className="px-2.5 py-2 text-right">Adjusted</th>
                      <th className="px-2.5 py-2">Status</th>
                      <th className="px-2.5 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {advances.map((adv) => {
                      const rem = Number(adv.amount || 0) - Number(adv.adjusted_amount || 0) - Number(adv.refunded_amount || 0);
                      return (
                        <tr key={adv.id} className="hover:bg-slate-50">
                          <td className="px-2.5 py-2 font-mono font-semibold text-slate-900">{adv.receipt_no}</td>
                          <td className="px-2.5 py-2">{adv.tender_type}{adv.reference_no ? ` · ${adv.reference_no}` : ""}</td>
                          <td className="px-2.5 py-2 text-right font-mono">{formatCurrency(Number(adv.amount || 0))}</td>
                          <td className="px-2.5 py-2 text-right font-mono text-emerald-700">{formatCurrency(Number(adv.adjusted_amount || 0))}</td>
                          <td className="px-2.5 py-2">
                            <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                              {adv.status}
                            </span>
                          </td>
                          <td className="px-2.5 py-2 text-right">
                            <button
                              type="button"
                              disabled={rem <= 0 || refundingId === adv.id}
                              onClick={() => void handleRefund(adv)}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Refund
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button type="button" onClick={onClose} className="h-8 rounded border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
