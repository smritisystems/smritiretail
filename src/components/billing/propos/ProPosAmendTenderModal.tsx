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
 * Classification: Track 1C — Supervised Post-Bill Change Payment Mode Modal
 */

import React, { useState } from "react";
import { AlertCircle, CheckCircle2, Lock, ShieldCheck, ArrowRightLeft, X } from "lucide-react";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../../utils/userMessages.ts";
import { ProPosSupervisorAuthModal, type SupervisorAuthResult } from "./ProPosSupervisorAuthModal.tsx";

export interface InvoiceTenderSummary {
  invoice_id: string;
  invoice_no: string;
  payment_mode: string;
  grand_total: number;
  customer_name?: string;
}

interface ProPosAmendTenderModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice?: InvoiceTenderSummary | null;
  onAmended?: (updated: { invoice_id: string; invoice_no: string; old_mode: string; new_mode: string }) => void;
  onNotification?: (title: string, msg: string, type: "success" | "error" | "info" | "warning") => void;
}

const ALLOWED_TENDERS = [
  { code: "CASH", label: "Cash" },
  { code: "CARD", label: "Card (EDC)" },
  { code: "UPI", label: "UPI / QR" },
  { code: "BANK_TRANSFER", label: "Bank Transfer (NEFT/IMPS)" },
  { code: "CHEQUE", label: "Cheque" },
] as const;

export const ProPosAmendTenderModal: React.FC<ProPosAmendTenderModalProps> = ({
  isOpen,
  onClose,
  invoice,
  onAmended,
  onNotification,
}) => {
  const [lookupNo, setLookupNo] = useState<string>("");
  const [targetInv, setTargetInv] = useState<InvoiceTenderSummary | null>(invoice || null);
  const [newModeCode, setNewModeCode] = useState<string>("CARD");
  const [reason, setReason] = useState<string>("");
  const [referenceNo, setReferenceNo] = useState<string>("");
  const [loadingLookup, setLoadingLookup] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSupervisorModal, setShowSupervisorModal] = useState<boolean>(false);

  React.useEffect(() => {
    if (isOpen) {
      setTargetInv(invoice || null);
      setErrorMsg(null);
      if (invoice) {
        const current = (invoice.payment_mode || "CASH").toUpperCase();
        setNewModeCode(current === "CASH" ? "CARD" : "CASH");
      }
    }
  }, [isOpen, invoice]);

  if (!isOpen) return null;

  const handleLookupInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupNo.trim()) return;
    setLoadingLookup(true);
    setErrorMsg(null);
    try {
      const res = await apiFetchV1<any>(
        `/sales/invoices/by-number/${encodeURIComponent(lookupNo.trim())}`,
      );
      if (!res || !res.id) {
        setErrorMsg("Invoice not found.");
        return;
      }
      const found: InvoiceTenderSummary = {
        invoice_id: res.id,
        invoice_no: res.invoice_no,
        payment_mode: (res.payment_mode || "CASH").toUpperCase(),
        grand_total: Number(res.grand_total || 0),
        customer_name: res.customer_name || "Walk-in Customer",
      };
      setTargetInv(found);
      setNewModeCode(found.payment_mode === "CASH" ? "CARD" : "CASH");
    } catch (err: any) {
      setErrorMsg(toFriendlyError(err, "Unable to locate invoice by number."));
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleOpenSupervisorStep = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!targetInv) {
      setErrorMsg("Select or look up an invoice first.");
      return;
    }
    if (targetInv.payment_mode.toUpperCase() === newModeCode.toUpperCase()) {
      setErrorMsg("Target payment mode must differ from the current payment mode.");
      return;
    }
    if (!reason.trim() || reason.trim().length < 4) {
      setErrorMsg("Enter a valid reason (minimum 4 characters) for amending the tender.");
      return;
    }
    setShowSupervisorModal(true);
  };

  const handleSupervisorAuthorized = async (auth: SupervisorAuthResult) => {
    setShowSupervisorModal(false);
    if (!targetInv) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiFetchV1<any>(
        `/sales/invoices/${encodeURIComponent(targetInv.invoice_id)}/change-payment-mode`,
        {
          method: "POST",
          body: {
            new_payment_mode_code: newModeCode,
            reason: reason.trim(),
            reference_no: referenceNo.trim() || undefined,
            supervisor_auth_token: auth.auth_token,
          },
        },
      );
      onNotification?.(
        "Payment Mode Amended",
        `Invoice ${targetInv.invoice_no} tender changed from ${targetInv.payment_mode} to ${newModeCode}.`,
        "success",
      );
      onAmended?.({
        invoice_id: targetInv.invoice_id,
        invoice_no: targetInv.invoice_no,
        old_mode: res?.old_payment_mode || targetInv.payment_mode,
        new_mode: res?.new_payment_mode || newModeCode,
      });
      onClose();
    } catch (err: any) {
      const friendly = toFriendlyError(err, "Payment mode amendment blocked by accounting or business day locks.");
      setErrorMsg(friendly);
      onNotification?.("Amendment Rejected", friendly, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Amend Payment Mode"
          className="bg-white dark:bg-[#191c1e] text-[#191c1d] dark:text-[#eff1f3] w-full max-w-lg rounded-xl border border-[#c4c5d5] dark:border-[#444653] shadow-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-[#c4c5d5] dark:border-[#444653] bg-[#f8f9fa] dark:bg-[#131b2e] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-[#00288e] text-white">
                <ArrowRightLeft size={16} />
              </div>
              <div>
                <h3 className="text-sm font-bold">Post-Bill Change Payment Mode</h3>
                <p className="text-[11px] text-[#565e74] dark:text-[#bec6e0]">
                  Supervisor PIN gated · Creates compensating reversal + new tender
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#565e74] hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="p-5 space-y-4 text-xs">
            {errorMsg && (
              <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {!invoice && (
              <form onSubmit={handleLookupInvoice} className="flex gap-2 items-end">
                <div className="flex-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#565e74] mb-1">
                    Find Invoice Number
                  </label>
                  <input
                    type="text"
                    value={lookupNo}
                    onChange={(e) => setLookupNo(e.target.value)}
                    placeholder="e.g. INV-000123"
                    className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e] font-mono"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loadingLookup || !lookupNo.trim()}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white font-bold disabled:opacity-40 cursor-pointer"
                >
                  {loadingLookup ? "Searching..." : "Load"}
                </button>
              </form>
            )}

            {targetInv && (
              <div className="p-3 rounded-lg bg-[#f8f9fa] dark:bg-[#131b2e] border border-[#eceef0] dark:border-[#2d3133] flex items-center justify-between">
                <div>
                  <div className="font-mono font-bold text-sm">{targetInv.invoice_no}</div>
                  <div className="text-[11px] text-[#565e74]">
                    {targetInv.customer_name || "Counter Customer"} · Current Mode:{" "}
                    <span className="font-bold text-[#00288e]">{targetInv.payment_mode}</span>
                  </div>
                </div>
                <div className="text-right font-mono font-bold text-sm">
                  ₹{targetInv.grand_total.toFixed(2)}
                </div>
              </div>
            )}

            <form onSubmit={handleOpenSupervisorStep} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#565e74] mb-1">
                    New Payment Mode *
                  </label>
                  <select
                    value={newModeCode}
                    onChange={(e) => setNewModeCode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e] font-semibold"
                  >
                    {ALLOWED_TENDERS.map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#565e74] mb-1">
                    New Tender Reference (Opt.)
                  </label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="Auth code / UTR / Chq #"
                    className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e] font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-[#565e74] mb-1">
                  Reason for Amendment *
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Customer paid via UPI after cash shortage"
                  className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e]"
                />
              </div>

              <div className="p-2.5 rounded-lg border border-[#eceef0] bg-[#f8f9fa] dark:bg-[#131b2e] flex items-start gap-2 text-[11px] text-[#565e74]">
                <Lock size={14} className="shrink-0 mt-0.5 text-[#00288e]" />
                <span>
                  Blocked automatically if the store business day is closed/locked, GL synced, or card batch already submitted.
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#eceef0] dark:border-[#2d3133]">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-[#c4c5d5] font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !targetInv || !reason.trim()}
                  className="px-4 py-2 rounded-lg bg-[#00288e] hover:bg-[#1e40af] text-white font-bold disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck size={14} />
                  <span>{submitting ? "Amending..." : "Authorize & Amend Tender"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <ProPosSupervisorAuthModal
        isOpen={showSupervisorModal}
        onClose={() => setShowSupervisorModal(false)}
        actionType="CHANGE_PAYMENT_MODE"
        actionTitle="Authorize Payment Mode Amendment"
        actionDescription={
          targetInv
            ? `Change ${targetInv.invoice_no} from ${targetInv.payment_mode} to ${newModeCode} (₹${targetInv.grand_total.toFixed(2)})`
            : undefined
        }
        referenceId={targetInv?.invoice_id}
        maxAmount={targetInv?.grand_total}
        onAuthorized={handleSupervisorAuthorized}
        onNotification={(t, m, ty) => onNotification?.(t, m, ty)}
      />
    </>
  );
};

export default ProPosAmendTenderModal;
