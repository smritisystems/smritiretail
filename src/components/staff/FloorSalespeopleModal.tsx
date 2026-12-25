/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Source Module: Staff 360 — Floor Salespeople Catalogue (No Login Required)
 */

import React, { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, UserPlus, X } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";

export interface FloorPersonnelRecord {
  id: string;
  code?: string | null;
  person_name: string;
  user_id?: string | null;
  mobile?: string | null;
  roles: string[];
  allow_in_billing: boolean;
  status: string;
  is_active: boolean;
}

interface FloorSalespeopleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
}

export const FloorSalespeopleModal: React.FC<FloorSalespeopleModalProps> = ({
  isOpen,
  onClose,
  onNotification,
}) => {
  const [rows, setRows] = useState<FloorPersonnelRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [mobileInput, setMobileInput] = useState("");
  const [allowInBillingInput, setAllowInBillingInput] = useState(true);

  const loadRows = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetchV1<FloorPersonnelRecord[]>("/staff/personnel?active_only=false");
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(toFriendlyError(err, "We couldn't load floor salespeople right now. Try refreshing."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadRows();
    }
  }, [isOpen, loadRows]);

  if (!isOpen) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    if (!cleanName) {
      setErrorMsg("Please enter the salesperson's name.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetchV1("/staff/personnel", {
        method: "POST",
        body: {
          person_name: cleanName,
          code: codeInput.trim().toUpperCase() || undefined,
          mobile: mobileInput.trim() || undefined,
          roles: ["SALESPERSON"],
          allow_in_billing: allowInBillingInput,
        },
      });
      setNameInput("");
      setCodeInput("");
      setMobileInput("");
      setAllowInBillingInput(true);
      onNotification?.("Salesperson Added", `${cleanName} can now be tagged on bills.`, "success");
      await loadRows();
    } catch (err) {
      const msg = toFriendlyError(err, "We couldn't add that salesperson. Check the code and try again.");
      setErrorMsg(msg);
    } finally {
      setSaving(false);
    }
  };

  const toggleField = async (
    row: FloorPersonnelRecord,
    field: "allow_in_billing" | "is_active",
    nextVal: boolean
  ) => {
    try {
      await apiFetchV1(`/staff/personnel/${row.id}`, {
        method: "PATCH",
        body: { [field]: nextVal },
      });
      setRows((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? {
                ...item,
                [field]: nextVal,
                ...(field === "is_active" ? { status: nextVal ? "Active" : "Inactive" } : {}),
              }
            : item
        )
      );
      onNotification?.("Updated", `${row.person_name} settings saved.`, "success");
    } catch (err) {
      const msg = toFriendlyError(err, "We couldn't update that salesperson right now.");
      setErrorMsg(msg);
      onNotification?.("Update Failed", msg, "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-4 bg-[#0B2D6B] text-white shrink-0">
          <div className="flex items-center gap-2.5">
            <UserPlus size={18} />
            <div>
              <h2 className="text-sm font-bold leading-tight">Floor Salespeople (No Software Login)</h2>
              <p className="text-[11px] text-slate-200">
                Add sales staff and brand promoters for POS billing tags &amp; commissions without creating login accounts.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadRows()}
              title="Refresh list"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10 hover:text-white transition"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Close"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10 hover:text-white transition"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleCreate} className="border-b border-slate-200 bg-slate-50 px-5 py-4 shrink-0 space-y-3">
          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Short Code</label>
              <input
                type="text"
                data-field-key="personnel_code"
                maxLength={16}
                placeholder="e.g. S01"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono uppercase focus:outline-none focus:border-[#0B2D6B]"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Salesperson Name *</label>
              <input
                type="text"
                data-field-key="personnel_name"
                required
                placeholder="e.g. Arjun Verma"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:outline-none focus:border-[#0B2D6B]"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Mobile (Optional)</label>
              <input
                type="tel"
                data-field-key="personnel_mobile"
                maxLength={20}
                placeholder="e.g. 9876543210"
                value={mobileInput}
                onChange={(e) => setMobileInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:outline-none focus:border-[#0B2D6B]"
              />
            </div>
            <div className="sm:col-span-3 flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowInBillingInput}
                  onChange={(e) => setAllowInBillingInput(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#0B2D6B]"
                />
                Show in POS
              </label>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-lg bg-[#F16906] hover:bg-[#d95b04] px-3 py-2 text-xs font-bold text-white transition disabled:opacity-50 whitespace-nowrap"
              >
                <Plus size={14} />
                {saving ? "Adding..." : "Add Staff"}
              </button>
            </div>
          </div>
        </form>

        <div className="flex-1 overflow-auto p-5">
          <table className="w-full table-auto border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2.5 whitespace-nowrap">Code</th>
                <th className="px-3 py-2.5">Name</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Mobile</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Show in Billing</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    Loading floor salespeople...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    No floor salespeople added yet. Use the form above to add one in seconds.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-bold text-[#0B2D6B] whitespace-nowrap">
                      {row.code || "—"}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {row.person_name}
                      {row.user_id && (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                          Linked Login
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                      {row.mobile || "—"}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={row.allow_in_billing}
                          onChange={(e) => void toggleField(row, "allow_in_billing", e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#0B2D6B]"
                        />
                        <span className={row.allow_in_billing ? "text-emerald-700 font-semibold" : "text-slate-400"}>
                          {row.allow_in_billing ? "Enabled" : "Hidden"}
                        </span>
                      </label>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void toggleField(row, "is_active", !row.is_active)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                          row.is_active
                            ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {row.is_active ? "Active" : "Inactive"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default FloorSalespeopleModal;
