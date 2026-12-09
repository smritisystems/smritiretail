/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.15
 * Created      : 2026-08-23
 * Modified     : 2026-10-29 (v6.99.15 — Unified body portal & #root suppression print standard)
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { CashDenominations, POSZReportData } from "./types.ts";
import ProPosDenomination, { calculateDenominationTotal } from "./ProPosDenomination.tsx";
import ProPosShiftHandoverSlip from "./ProPosShiftHandoverSlip.tsx";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";
import { ConfirmDialog } from "../../ui/index.ts";
import { getRetailBusinessDate } from "../../../utils/formatters.ts";
import {
  Lock,
  Printer,
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Banknote,
  CreditCard,
  QrCode,
  ShieldAlert,
  ArrowRight,
  TrendingDown,
  TrendingUp,
  RotateCcw,
  Sparkles,
  Receipt
} from "lucide-react";

interface SmritiProPosShiftCloseModalProps {
  shiftId: string;
  registerId?: string;
  onShiftClosed: (zReport: POSZReportData) => void;
  onClose: () => void;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info") => void;
}

export const SmritiProPosShiftCloseModal: React.FC<SmritiProPosShiftCloseModalProps> = ({
  shiftId,
  registerId = "REG-01",
  onShiftClosed,
  onClose,
  onNotification,
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [closing, setClosing] = useState<boolean>(false);
  const [zReportData, setZReportData] = useState<POSZReportData | null>(null);
  const [closedResult, setClosedResult] = useState<POSZReportData | null>(null);
  const [showHandoverSlip, setShowHandoverSlip] = useState<boolean>(false);
  const [confirmZeroOpen, setConfirmZeroOpen] = useState<boolean>(false);

  // Denominations State
  const [denominations, setDenominations] = useState<CashDenominations>({
    notes_2000: 0,
    notes_500: 0,
    notes_200: 0,
    notes_100: 0,
    notes_50: 0,
    notes_20: 0,
    notes_10: 0,
    notes_5: 0,
    notes_2: 0,
    notes_1: 0,
    coins: 0,
  });

  const [actualCard, setActualCard] = useState<string>("");
  const [actualUpi, setActualUpi] = useState<string>("");
  const [closingNotes, setClosingNotes] = useState<string>("");

  // Fetch Authoritative Shift Z-Report Data
  useEffect(() => {
    let isMounted = true;
    const fetchShiftDetails = async () => {
      try {
        setLoading(true);
        const data = await apiFetchV1<POSZReportData>(`/pos/shifts/${shiftId}/z-report`);
        if (isMounted) {
          setZReportData(data);
          setActualCard(data.card_sales ? data.card_sales.toString() : "0.00");
          setActualUpi(data.upi_sales ? data.upi_sales.toString() : "0.00");
        }
      } catch (err: any) {
        console.error("Failed to load shift Z-Report:", err);
        if (isMounted) {
          setZReportData(null);
          onNotification?.("Day Close unavailable", "The live shift Z-Report could not be loaded. No sample totals are shown.", "error");
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchShiftDetails();
    return () => {
      isMounted = false;
    };
  }, [shiftId, registerId]);

  const countedCash = calculateDenominationTotal(denominations);
  const expectedCash = zReportData?.net_expected_cash ?? 0;
  const cashVariance = countedCash - expectedCash;

  const handleCloseShift = async () => {
    if (!zReportData || zReportData.status !== "OPEN") {
      onNotification?.("Day Close unavailable", "There is no live open shift available to close.", "error");
      return;
    }
    if (Math.abs(cashVariance) >= 0.01 && !closingNotes.trim()) {
      onNotification?.(
        "Variance explanation required",
        "Add a short explanation for the cash difference before closing.",
        "error",
      );
      return;
    }
    if (countedCash === 0 && expectedCash > 0) {
      setConfirmZeroOpen(true);
      return;
    }

    await executeCloseShift();
  };

  const executeCloseShift = async () => {
    setConfirmZeroOpen(false);
    setClosing(true);
    try {
      const backendDenominations = {
        notes_2000: denominations.notes_2000 || 0,
        notes_500: denominations.notes_500 || 0,
        notes_200: denominations.notes_200 || 0,
        notes_100: denominations.notes_100 || 0,
        notes_50: denominations.notes_50 || 0,
        notes_20: denominations.notes_20 || 0,
        notes_10: denominations.notes_10 || 0,
        notes_5: denominations.notes_5 || 0,
        notes_2: denominations.notes_2 || 0,
        notes_1: denominations.notes_1 || 0,
        coins_total: denominations.coins || 0,
      };

      const payload = {
        closing_balance: countedCash,
        closing_notes: closingNotes.trim() || undefined,
        denominations: backendDenominations,
      };

      const res = await apiFetchV1<any>(`/pos/shifts/close/${shiftId}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });

      let assignmentIssue: string | null = null;
      try {
        const branchId = zReportData?.branch_id;
        if (!branchId) {
          throw new Error("The shift report did not include its branch, so it could not be assigned.");
        }
        const businessDate = getRetailBusinessDate();
        const dayList = await apiFetchV1<Array<{ id: string; status: string }>>(
          `/pos/store-days?branch_id=${encodeURIComponent(branchId)}&business_date=${businessDate}`
        );
        if (!Array.isArray(dayList)) {
          throw new Error("The Store Day service returned an invalid response.");
        }
        const openDay = dayList.find((day) => day.status === "OPEN");
        if (!openDay) {
          assignmentIssue = `No open Store Day was found for ${businessDate}. This shift is closed but must be assigned before Store Day close.`;
        } else {
          await apiFetchV1(`/pos/store-days/${openDay.id}/assign-shift`, {
            method: "POST",
            body: JSON.stringify({ shift_id: shiftId }),
          });
        }
      } catch (assignmentError: any) {
        console.error("Shift closed but Store Day assignment failed:", assignmentError);
        assignmentIssue = assignmentError?.detail || assignmentError?.message
          || "The shift closed but could not be assigned to its Store Day.";
      }

      const updatedZReport: POSZReportData = {
        ...(zReportData || ({} as any)),
        shift_id: shiftId,
        shift_code: res.identity_code || res.shift_code || zReportData?.shift_code || shiftId,
        status: "CLOSED",
        end_time: res.closed_at || res.end_time || new Date().toISOString(),
        actual_cash_counted: res.closing_balance !== undefined ? Number(res.closing_balance) : countedCash,
        cash_variance: res.variance !== undefined ? Number(res.variance) : (res.cash_variance ?? cashVariance),
        denominations,
        closing_notes: res.closing_notes || closingNotes,
        shift_close_voucher_id: res.shift_close_voucher_id || "JV-BALANCED",
      };

      setClosedResult(updatedZReport);
      onShiftClosed(updatedZReport);
      if (assignmentIssue) {
        onNotification?.("Shift closed; Store Day assignment needed", assignmentIssue, "error");
      } else {
        onNotification?.(
          "Shift Closed & Z-Report Generated",
          `Register locked and assigned to the open Store Day. Balancing GL Voucher: ${res.shift_close_voucher_id || "Balanced"}`,
          "success"
        );
      }
    } catch (err: any) {
      console.error("Failed to close shift:", err);
      onNotification?.("Shift Closeout Failed", err?.message || "Failed to finalize shift closeout.", "error");
    } finally {
      setClosing(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P"))) {
        e.preventDefault();
        window.print();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handlePrintSlip = () => {
    window.print();
  };

  const modalContent = (
    <div
      className="propos-shift-close-modal-root fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in duration-150 overflow-y-auto font-sans print:static print:inset-auto print:h-auto print:w-full print:p-0 print:m-0 print:bg-white print:overflow-visible print:block"
      role="dialog"
      aria-modal="true"
      aria-label="Shift Reconciliation & Z-Report Closeout"
    >
      <style>{`
        @media print {
          @page {
            size: 80mm auto;
            margin: 0;
          }
          #root {
            display: none !important;
          }
          html, body {
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            overflow-x: visible !important;
            overflow-y: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
          }
          .propos-shift-close-modal-root {
            position: static !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: visible !important;
            background: white !important;
          }
          .propos-shift-close-toolbar,
          .no-print {
            display: none !important;
          }
          .propos-shift-close-sheet-wrapper {
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
            overflow: visible !important;
            background: white !important;
          }
          #thermal-handover-slip {
            display: block !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            visibility: visible !important;
            background: white !important;
            width: 100% !important;
          }
        }
      `}</style>
      <div className="propos-shift-close-sheet-wrapper bg-white dark:bg-[#1e232a] border border-[#c4c5d5] dark:border-[#444653] w-full max-w-4xl rounded-3xl shadow-2xl overflow-hidden flex flex-col my-8 print:my-0 print:max-w-none print:w-full print:shadow-none print:border-none print:block">
        
        {/* Modal Header */}
        <div className="propos-shift-close-toolbar flex justify-between items-center px-6 py-4 border-b border-[#e2e8f0] dark:border-[#334155] bg-[#f8faff] dark:bg-[#131b2e] print:hidden">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-[#00288e] text-white shadow-xs">
              <Lock size={20} />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#00288e] dark:text-[#a8b8ff] flex items-center gap-2">
                <span>Shift Reconciliation &amp; Z-Report Closeout</span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#dde1ff] dark:bg-[#1e40af] text-[#00288e] dark:text-white">
                  {zReportData?.shift_code || shiftId}
                </span>
              </h3>
              <p className="text-[11px] text-[#64748b] dark:text-[#94a3b8]">
                Physical Denomination Counting • Tender Reconciliation • Dual-Entry General Ledger Balancing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-[#64748b] hover:text-[#0f172a] dark:text-[#94a3b8] dark:hover:text-white rounded-xl hover:bg-[#e2e8f0] dark:hover:bg-[#334155] transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Closed Success Banner */}
        {closedResult ? (
          <div className="p-8 flex flex-col items-center justify-center space-y-6 text-center">
            <div className="w-16 h-16 rounded-full bg-[#dcfce7] dark:bg-[#14532d] text-[#16a34a] dark:text-[#86efac] flex items-center justify-center shadow-lg">
              <CheckCircle2 size={36} />
            </div>

            <div>
              <h2 className="text-xl font-bold text-[#1e293b] dark:text-white">
                Shift Successfully Closed &amp; Reconciled
              </h2>
              <p className="text-xs text-[#64748b] dark:text-[#94a3b8] mt-1">
                Z-Report has been committed to ledger. Dual-entry General Ledger balancing entries posted.
              </p>
            </div>

            {/* Quick Summary Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 w-full max-w-2xl bg-[#f8fafc] dark:bg-[#0f172a] p-4 rounded-2xl border border-[#e2e8f0] dark:border-[#334155]">
              <div className="text-left">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Total Sales</span>
                <div className="text-sm font-mono font-bold text-[#00288e] dark:text-[#a8b8ff]">
                  ₹{closedResult.total_sales?.toFixed(2)}
                </div>
              </div>
              <div className="text-left">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Counted Cash</span>
                <div className="text-sm font-mono font-bold text-[#16a34a]">
                  ₹{closedResult.actual_cash_counted?.toFixed(2)}
                </div>
              </div>
              <div className="text-left">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Cash Variance</span>
                <div className={`text-sm font-mono font-bold ${
                  Math.abs(closedResult.cash_variance || 0) < 0.01 ? "text-[#16a34a]" : "text-[#ba1a1a]"
                }`}>
                  ₹{closedResult.cash_variance?.toFixed(2)}
                </div>
              </div>
              <div className="text-left">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">GL Balancing Voucher</span>
                <div className="text-xs font-mono font-bold text-[#0f172a] dark:text-[#f8fafc] truncate">
                  {closedResult.shift_close_voucher_id || "BALANCED"}
                </div>
              </div>
            </div>

            {/* Handover Slip Modal / Drawer */}
            {showHandoverSlip ? (
              <div className="w-full">
                <ProPosShiftHandoverSlip
                  data={closedResult}
                  onClose={() => setShowHandoverSlip(false)}
                />
              </div>
            ) : (
              /* Actions */
              <div className="flex flex-wrap justify-center gap-4">
                <button
                  type="button"
                  onClick={() => setShowHandoverSlip(true)}
                  className="px-6 py-2.5 bg-[#00288e] hover:bg-[#1e40af] text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer"
                >
                  <Receipt size={15} />
                  <span>80mm Cashier Handover Slip</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintSlip}
                  className="px-6 py-2.5 bg-[#f1f5f9] dark:bg-[#334155] text-[#1e293b] dark:text-[#f8fafc] hover:bg-[#e2e8f0] text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-2 cursor-pointer"
                >
                  <Printer size={15} />
                  <span>Print Full Z-Report</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-6 py-2.5 bg-[#e2e8f0] dark:bg-[#1e293b] text-[#334155] dark:text-[#f8fafc] hover:bg-[#cbd5e1] text-xs font-bold rounded-xl transition cursor-pointer"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        ) : (
          /* Normal Reconciliation Flow */
          <div className="p-6 space-y-6 overflow-y-auto max-h-[75vh]">
            
            {/* KPI Cards: Shift Performance & Drawer Net Expected Cash */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="p-3 bg-[#f8fafc] dark:bg-[#0f172a] rounded-2xl border border-[#e2e8f0] dark:border-[#334155]">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Opening Float</span>
                <div className="text-sm font-mono font-bold text-[#0f172a] dark:text-[#f8fafc] mt-0.5">
                  ₹{(zReportData?.opening_float || 0).toFixed(2)}
                </div>
              </div>

              <div className="p-3 bg-[#f8fafc] dark:bg-[#0f172a] rounded-2xl border border-[#e2e8f0] dark:border-[#334155]">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Cash Sales (+)</span>
                <div className="text-sm font-mono font-bold text-[#16a34a] mt-0.5">
                  +₹{(zReportData?.cash_sales || 0).toFixed(2)}
                </div>
              </div>

              <div className="p-3 bg-[#f8fafc] dark:bg-[#0f172a] rounded-2xl border border-[#e2e8f0] dark:border-[#334155]">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Cash Drops (-)</span>
                <div className="text-sm font-mono font-bold text-[#ba1a1a] mt-0.5">
                  -₹{(zReportData?.cash_drops_total || 0).toFixed(2)}
                </div>
              </div>

              <div className="p-3 bg-[#f8fafc] dark:bg-[#0f172a] rounded-2xl border border-[#e2e8f0] dark:border-[#334155]">
                <span className="text-[10px] font-bold uppercase text-[#64748b]">Till Expenses (-)</span>
                <div className="text-sm font-mono font-bold text-[#ba1a1a] mt-0.5">
                  -₹{(zReportData?.till_expenses_total || 0).toFixed(2)}
                </div>
              </div>

              <div className="p-3 bg-[#dde1ff] dark:bg-[#1e40af]/30 rounded-2xl border border-[#00288e]/30 col-span-2 md:col-span-1">
                <span className="text-[10px] font-bold uppercase text-[#00288e] dark:text-[#a8b8ff]">Net Expected Cash</span>
                <div className="text-base font-mono font-bold text-[#00288e] dark:text-white mt-0.5">
                  ₹{expectedCash.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Step 1: Physical Denomination Counter */}
            <div>
              <ProPosDenomination
                denominations={denominations}
                onChange={(updated) => setDenominations(updated)}
                expectedCash={expectedCash}
              />
            </div>

            {/* Step 2: Non-Cash Tender Batch Settlements */}
            <div className="bg-white dark:bg-[#202427] border border-[#c4c5d5] dark:border-[#444653] rounded-2xl p-4 shadow-sm space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#191c1d] dark:text-white pb-2 border-b border-[#e2e8f0] dark:border-[#334155]">
                Non-Cash Tender Settlements (EDC / Gateway Reconcile)
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* EDC Card */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-[#e2e8f0] dark:border-[#334155] bg-[#fbfcfd] dark:bg-[#191c1e]">
                  <div className="flex items-center gap-2">
                    <CreditCard size={16} className="text-[#00288e] dark:text-[#a8b8ff]" />
                    <div>
                      <div className="text-xs font-bold text-[#1e293b] dark:text-[#f8fafc]">Card Machine Batch (EDC)</div>
                      <div className="text-[10px] text-[#64748b]">System: ₹{(zReportData?.card_sales || 0).toFixed(2)}</div>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={actualCard}
                    onChange={(e) => setActualCard(e.target.value)}
                    className="w-28 px-2 py-1 text-right font-mono font-bold text-xs rounded-lg border border-[#cbd5e1] dark:border-[#475569] bg-white dark:bg-[#0f172a] outline-none"
                  />
                </div>

                {/* UPI / QR */}
                <div className="flex items-center justify-between p-3 rounded-xl border border-[#e2e8f0] dark:border-[#334155] bg-[#fbfcfd] dark:bg-[#191c1e]">
                  <div className="flex items-center gap-2">
                    <QrCode size={16} className="text-[#00288e] dark:text-[#a8b8ff]" />
                    <div>
                      <div className="text-xs font-bold text-[#1e293b] dark:text-[#f8fafc]">UPI / Dynamic QR Batch</div>
                      <div className="text-[10px] text-[#64748b]">System: ₹{(zReportData?.upi_sales || 0).toFixed(2)}</div>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={actualUpi}
                    onChange={(e) => setActualUpi(e.target.value)}
                    className="w-28 px-2 py-1 text-right font-mono font-bold text-xs rounded-lg border border-[#cbd5e1] dark:border-[#475569] bg-white dark:bg-[#0f172a] outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Step 3: Shift Notes & Explanation if variance exists */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#cbd5e1] mb-1.5">
                Cashier Closing Remarks / Handover Notes {Math.abs(cashVariance) >= 0.01 ? "(Required for Variance Audit)" : "(Optional)"}
              </label>
              <textarea
                rows={2}
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
                aria-required={Math.abs(cashVariance) >= 0.01}
                aria-invalid={Math.abs(cashVariance) >= 0.01 && !closingNotes.trim()}
                placeholder="Enter shift handover notes, reason for any variance, or physical cash drop envelope reference..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#cbd5e1] dark:border-[#475569] bg-[#f8fafc] dark:bg-[#0f172a] text-[#0f172a] dark:text-[#f8fafc] focus:border-[#00288e] focus:ring-2 focus:ring-[#00288e]/20 outline-none transition"
              />
              {Math.abs(cashVariance) >= 0.01 && !closingNotes.trim() && (
                <div role="alert" className="mt-1 text-[11px] font-medium text-[#9a3412] dark:text-[#fdba74]">
                  Add a short explanation for the cash difference before closing.
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="flex justify-between items-center pt-4 border-t border-[#e2e8f0] dark:border-[#334155]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-[#64748b] dark:text-[#94a3b8] hover:bg-[#f1f5f9] dark:hover:bg-[#334155] rounded-xl transition"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={closing || loading || (Math.abs(cashVariance) >= 0.01 && !closingNotes.trim())}
                onClick={handleCloseShift}
                className="px-8 py-3 bg-[#00288e] hover:bg-[#1e40af] text-white text-xs font-bold rounded-2xl shadow-lg transition disabled:opacity-40 flex items-center gap-2"
              >
                {closing ? (
                  <span>Locking Register &amp; Balancing GL...</span>
                ) : (
                  <>
                    <Lock size={15} />
                    <span>Finalize Closeout &amp; Lock Register</span>
                  </>
                )}
              </button>
            </div>

          </div>
        )}

      </div>

      <ConfirmDialog
        isOpen={confirmZeroOpen}
        title="Zero Cash Count Warning"
        message={`Physical cash counted is ₹0.00 while expected cash is ₹${expectedCash.toFixed(2)}. Close the shift with this shortage?`}
        confirmLabel="Finalize Closeout"
        variant="danger"
        onConfirm={() => {
          void executeCloseShift();
        }}
        onCancel={() => setConfirmZeroOpen(false)}
      />
    </div>
  );

  if (typeof document === "undefined" || !document?.body || typeof (document.body as any).appendChild !== "function") {
    return modalContent;
  }

  return createPortal(modalContent, document.body);
};

export default SmritiProPosShiftCloseModal;
