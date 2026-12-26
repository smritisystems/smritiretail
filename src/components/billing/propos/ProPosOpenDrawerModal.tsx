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
 * Classification: POS Till Accountability — Audited No-Sale Drawer Kick Modal (Track 1B)
 */

import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Inbox, ShieldAlert, X } from "lucide-react";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../../utils/userMessages.ts";

export interface OpenDrawerAuditResult {
  event_id: string;
  register_id: string;
  shift_id: string;
  reason_code: string;
  reason_text: string;
  hardware_command_sent: boolean;
  escpos_pulse_base64: string;
  created_at: string;
}

interface ProPosOpenDrawerModalProps {
  isOpen: boolean;
  onClose: () => void;
  registerId?: string;
  shiftId?: string;
  onSuccess?: (result: OpenDrawerAuditResult) => void;
  onNotification?: (title: string, msg: string, type: "success" | "error" | "info" | "warning") => void;
}

const REASON_CODES = [
  { code: "CHANGE_MAKING", label: "Making Change / Loose Coin Swap" },
  { code: "CASH_COUNT_AUDIT", label: "Mid-Shift Cash Count / Verification" },
  { code: "BANK_DEPOSIT_PREP", label: "Preparing Safe Drop / Bank Deposit" },
  { code: "DRAWER_JAM_CHECK", label: "Drawer Jam / Hardware Check" },
  { code: "SUPERVISOR_INSPECTION", label: "Supervisor Audit Inspection" },
] as const;

export const ProPosOpenDrawerModal: React.FC<ProPosOpenDrawerModalProps> = ({
  isOpen,
  onClose,
  registerId: propRegisterId,
  shiftId: propShiftId,
  onSuccess,
  onNotification,
}) => {
  const [registers, setRegisters] = useState<Array<{ register_id: string; name: string; active_shift_id: string | null }>>([]);
  const [selectedRegisterId, setSelectedRegisterId] = useState<string>(propRegisterId || "");
  const [reasonCode, setReasonCode] = useState<string>("CHANGE_MAKING");
  const [reasonText, setReasonText] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastAudit, setLastAudit] = useState<OpenDrawerAuditResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setLastAudit(null);
    let active = true;
    void (async () => {
      try {
        const list = await apiFetchV1<Array<any>>("/pos/tills/registers/open");
        if (!active || !Array.isArray(list)) return;
        const openRegs = list.filter((r) => Boolean(r.active_shift_id));
        setRegisters(openRegs);
        if (propRegisterId) {
          setSelectedRegisterId(propRegisterId);
        } else if (openRegs.length > 0) {
          setSelectedRegisterId(openRegs[0].register_id);
        }
      } catch {
        // Non-fatal if register list fails; user may have propRegisterId
      }
    })();
    return () => {
      active = false;
    };
  }, [isOpen, propRegisterId]);

  if (!isOpen) return null;

  const activeReg = registers.find((r) => r.register_id === selectedRegisterId);
  const resolvedShiftId = propShiftId || activeReg?.active_shift_id || undefined;
  const resolvedRegisterId = selectedRegisterId || propRegisterId || "";

  const handleOpenDrawer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!resolvedRegisterId) {
      setErrorMessage("No cash register with an open shift is selected.");
      return;
    }
    if (!reasonText.trim()) {
      setErrorMessage("A clear operational reason description is mandatory before opening the drawer.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetchV1<OpenDrawerAuditResult>("/pos/tills/open-drawer", {
        method: "POST",
        body: {
          register_id: resolvedRegisterId,
          shift_id: resolvedShiftId,
          reason_code: reasonCode,
          reason_text: reasonText.trim(),
          hardware_command_sent: true,
        },
      });
      setLastAudit(res);
      onNotification?.(
        "Cash Drawer Logged",
        `Audit ID ${res.event_id} recorded (${res.reason_code}).`,
        "success",
      );
      onSuccess?.(res);
    } catch (err: any) {
      const friendly = toFriendlyError(err, "Unable to open cash drawer without an active open shift.");
      setErrorMessage(friendly);
      onNotification?.("Drawer Kick Blocked", friendly, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Open Cash Drawer (No Sale)"
        className="bg-white dark:bg-[#191c1e] text-[#191c1d] dark:text-[#eff1f3] w-full max-w-md rounded-xl border border-[#c4c5d5] dark:border-[#444653] shadow-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#c4c5d5] dark:border-[#444653] bg-[#f8f9fa] dark:bg-[#131b2e] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-[#00288e] text-white">
              <Inbox size={16} />
            </div>
            <div>
              <h3 className="text-sm font-bold">Open Cash Drawer (No Sale)</h3>
              <p className="text-[11px] text-[#565e74] dark:text-[#bec6e0]">
                Immutable audit event • Shortcut: Ctrl+Shift+O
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

        <form onSubmit={handleOpenDrawer} className="p-5 space-y-4 text-xs">
          {errorMessage && (
            <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {lastAudit && (
            <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold">Drawer Open Authorized &amp; Logged</div>
                <div className="font-mono text-[11px]">Event: {lastAudit.event_id}</div>
                <div className="font-mono text-[10px] opacity-80">
                  ESC/POS Pulse (b64): {lastAudit.escpos_pulse_base64}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0] mb-1">
              Register / Open Shift
            </label>
            {registers.length > 0 ? (
              <select
                value={resolvedRegisterId}
                onChange={(e) => setSelectedRegisterId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e] font-semibold"
              >
                {registers.map((r) => (
                  <option key={r.register_id} value={r.register_id}>
                    {r.name} ({r.register_id}) · Shift {r.active_shift_id}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 font-medium">
                {resolvedRegisterId
                  ? `${resolvedRegisterId}${resolvedShiftId ? ` · Shift ${resolvedShiftId}` : ""}`
                  : "No active OPEN shift detected. Open a cashier shift first."}
              </div>
            )}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0] mb-1">
              Reason Code *
            </label>
            <select
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e] font-semibold"
            >
              {REASON_CODES.map((rc) => (
                <option key={rc.code} value={rc.code}>
                  {rc.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0] mb-1">
              Mandatory Remarks *
            </label>
            <textarea
              rows={2}
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder="Explain why the drawer is being opened without a sale..."
              className="w-full px-3 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#131b2e]"
            />
          </div>

          <div className="p-2.5 rounded-lg bg-[#f8f9fa] dark:bg-[#131b2e] border border-[#eceef0] dark:border-[#2d3133] flex items-start gap-2 text-[11px] text-[#565e74] dark:text-[#bec6e0]">
            <ShieldAlert size={14} className="shrink-0 mt-0.5 text-[#00288e]" />
            <span>Every no-sale drawer open is permanently logged with cashier, terminal, shift, and timestamp.</span>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#eceef0] dark:border-[#2d3133]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#c4c5d5] dark:border-[#444653] font-bold hover:bg-slate-100 cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={submitting || !resolvedRegisterId || !reasonText.trim()}
              className="px-4 py-2 rounded-lg bg-[#00288e] hover:bg-[#1e40af] text-white font-bold disabled:opacity-40 cursor-pointer"
            >
              {submitting ? "Logging & Pulsing..." : "Open Drawer & Log"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProPosOpenDrawerModal;
