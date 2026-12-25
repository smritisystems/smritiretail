/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Catalogue — Payment Modes & Tender Governance Studio (Shoper 9 POSPayModes Parity)
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CreditCard,
  Plus,
  RefreshCw,
  Check,
  Star,
  Trash2,
  ShieldCheck,
  SlidersHorizontal,
  Building2,
  Edit3,
  X,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1";
import { toFriendlyError } from "../../utils/userMessages";
import {
  paymentModeService,
  type PaymentModeRecord,
  type CaptureFieldRule,
} from "../../services/paymentModeService";
import { PageHeader } from "../ui/PageHeader";
import { SubNavTabs } from "../ui/SubNavTabs";
import { FilterBar } from "../ui/FilterBar";

export type PaymentModesTabId = "modes" | "rules" | "acquirers";

export interface PaymentModesStudioProps {
  initialTab?: PaymentModesTabId;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

const PARENT_TENDER_TYPES = [
  "CASH",
  "CARD",
  "UPI",
  "CHEQUE",
  "BANK_TRANSFER",
  "CREDIT_NOTE",
  "GIFT_VOUCHER",
  "LOYALTY",
  "ADVANCE_RECEIPT",
  "ON_ACCOUNT",
  "WALLET",
] as const;

const SHOPER_TYPE_LABELS: Record<number, string> = {
  1: "1 · Cash",
  2: "2 · Credit Card",
  3: "3 · Debit Card",
  4: "4 · Discount Card",
  5: "5 · Gift Coupon",
  6: "6 · Cheques",
  7: "7 · Advance Receipts",
  8: "8 · Credit Note",
  9: "9 · Reward Points",
  10: "10 · ON-ACC",
};

export const PaymentModesStudio: React.FC<PaymentModesStudioProps> = ({
  initialTab = "modes",
  onNotification,
}) => {
  const [activeTab, setActiveTab] = useState<PaymentModesTabId>(initialTab);
  const [modes, setModes] = useState<PaymentModeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ENABLED" | "DISABLED">("ALL");

  // Modal / Drawer editor state
  const [showEditor, setShowEditor] = useState(false);
  const [editingMode, setEditingMode] = useState<PaymentModeRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const [formCode, setFormCode] = useState("");
  const [formName, setFormName] = useState("");
  const [formParent, setFormParent] = useState<string>("CARD");
  const [formShoperType, setFormShoperType] = useState<string>("2");
  const [formSubCode, setFormSubCode] = useState("");
  const [formPos, setFormPos] = useState(true);
  const [formB2b, setFormB2b] = useState(true);
  const [formRefund, setFormRefund] = useState(true);
  const [formCashSale, setFormCashSale] = useState(false);
  const [formSerial, setFormSerial] = useState(false);
  const [formReqSub, setFormReqSub] = useState(false);
  const [formReqReal, setFormReqReal] = useState(false);
  const [formBillCap, setFormBillCap] = useState("");
  const [formMinAmt, setFormMinAmt] = useState("");
  const [formMaxAmt, setFormMaxAmt] = useState("");
  const [formMdr, setFormMdr] = useState("0");
  const [formAcquirer, setFormAcquirer] = useState("");
  const [formGlAcct, setFormGlAcct] = useState("");
  const [formMask, setFormMask] = useState("0");
  const [formSortOrder, setFormSortOrder] = useState("100");
  const [formCaptureFields, setFormCaptureFields] = useState<CaptureFieldRule[]>([]);

  const loadModes = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetchV1("/payment-modes");
      const list = Array.isArray(res) ? (res as PaymentModeRecord[]) : [];
      setModes(list);
      paymentModeService.invalidate();
    } catch (err) {
      onNotification?.(
        "Unable to Load Payment Modes",
        toFriendlyError(err, "We couldn't load your payment modes right now. Please try again."),
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void loadModes();
  }, [loadModes]);

  const stats = useMemo(() => {
    const enabled = modes.filter((m) => m.is_enabled).length;
    const defMode = modes.find((m) => m.is_default)?.name || "Cash";
    const clearedModes = modes.filter((m) => m.requires_submission || m.requires_realisation).length;
    return { total: modes.length, enabled, defMode, clearedModes };
  }, [modes]);

  const filteredModes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return modes.filter((m) => {
      if (statusFilter === "ENABLED" && !m.is_enabled) return false;
      if (statusFilter === "DISABLED" && m.is_enabled) return false;
      if (q) {
        const hay = `${m.code} ${m.name} ${m.parent_tender_type} ${m.acquirer_name || ""} ${m.sub_code || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [modes, searchQuery, statusFilter]);

  const openCreateEditor = () => {
    setEditingMode(null);
    setFormCode("");
    setFormName("");
    setFormParent("CARD");
    setFormShoperType("2");
    setFormSubCode("");
    setFormPos(true);
    setFormB2b(true);
    setFormRefund(true);
    setFormCashSale(false);
    setFormSerial(false);
    setFormReqSub(true);
    setFormReqReal(true);
    setFormBillCap("");
    setFormMinAmt("");
    setFormMaxAmt("");
    setFormMdr("1.50");
    setFormAcquirer("");
    setFormGlAcct("");
    setFormMask("4");
    setFormSortOrder("130");
    setFormCaptureFields([{ key: "ref_no", label: "Transaction Reference", field_type: "text", required: true }]);
    setShowEditor(true);
  };

  const openEditEditor = (m: PaymentModeRecord) => {
    setEditingMode(m);
    setFormCode(m.code);
    setFormName(m.name);
    setFormParent(m.parent_tender_type);
    setFormShoperType(m.shoper_pay_mode_type ? String(m.shoper_pay_mode_type) : "");
    setFormSubCode(m.sub_code || "");
    setFormPos(m.allow_in_pos);
    setFormB2b(m.allow_in_b2b);
    setFormRefund(m.allow_in_refund);
    setFormCashSale(m.count_as_cash_sale);
    setFormSerial(m.serial_no_applicable);
    setFormReqSub(m.requires_submission);
    setFormReqReal(m.requires_realisation);
    setFormBillCap(m.percentage_of_bill_cap != null ? String(m.percentage_of_bill_cap) : "");
    setFormMinAmt(m.min_amount != null ? String(m.min_amount) : "");
    setFormMaxAmt(m.max_amount != null ? String(m.max_amount) : "");
    setFormMdr(String(m.mdr_pct ?? 0));
    setFormAcquirer(m.acquirer_name || "");
    setFormGlAcct(m.settlement_account_id || "");
    setFormMask(String(m.mask_digits ?? 0));
    setFormSortOrder(String(m.sort_order ?? 0));
    setFormCaptureFields(m.capture_fields_json || []);
    setShowEditor(true);
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: formCode.trim().toUpperCase(),
        name: formName.trim(),
        parent_tender_type: formParent,
        shoper_pay_mode_type: formShoperType ? Number(formShoperType) : null,
        sub_code: formSubCode.trim() || null,
        allow_in_pos: formPos,
        allow_in_b2b: formB2b,
        allow_in_refund: formRefund,
        count_as_cash_sale: formCashSale,
        serial_no_applicable: formSerial,
        requires_submission: formReqSub,
        requires_realisation: formReqReal,
        percentage_of_bill_cap: formBillCap.trim() ? Number(formBillCap) : null,
        min_amount: formMinAmt.trim() ? Number(formMinAmt) : null,
        max_amount: formMaxAmt.trim() ? Number(formMaxAmt) : null,
        mdr_pct: Number(formMdr) || 0,
        acquirer_name: formAcquirer.trim() || null,
        settlement_account_id: formGlAcct.trim() || null,
        mask_digits: Number(formMask) || 0,
        sort_order: Number(formSortOrder) || 100,
        capture_fields_json: formCaptureFields,
      };
      if (editingMode) {
        await apiFetchV1(`/payment-modes/${encodeURIComponent(editingMode.id)}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onNotification?.("Payment Mode Updated", `${formName.trim()} settings saved.`, "success");
      } else {
        await apiFetchV1("/payment-modes", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onNotification?.("Payment Mode Created", `${formName.trim()} is ready at billing checkout.`, "success");
      }
      setShowEditor(false);
      await loadModes();
    } catch (err) {
      onNotification?.(
        "Could Not Save Payment Mode",
        toFriendlyError(err, "Please check the payment mode code, name, and numeric values."),
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (m: PaymentModeRecord) => {
    try {
      await apiFetchV1(`/payment-modes/${encodeURIComponent(m.id)}/toggle`, { method: "POST" });
      await loadModes();
      onNotification?.(
        m.is_enabled ? "Payment Mode Disabled" : "Payment Mode Enabled",
        `${m.name} is now ${m.is_enabled ? "hidden from" : "active at"} checkout.`,
        "info",
      );
    } catch (err) {
      onNotification?.("Action Failed", toFriendlyError(err, "Unable to change payment mode status."), "error");
    }
  };

  const handleSetDefault = async (m: PaymentModeRecord) => {
    try {
      await apiFetchV1(`/payment-modes/${encodeURIComponent(m.id)}`, {
        method: "PUT",
        body: JSON.stringify({ is_default: true, is_enabled: true }),
      });
      await loadModes();
      onNotification?.("Default Tender Updated", `${m.name} is now the default settlement mode.`, "success");
    } catch (err) {
      onNotification?.("Update Failed", toFriendlyError(err, "Could not update default payment mode."), "error");
    }
  };

  const handleDeleteMode = async (m: PaymentModeRecord) => {
    try {
      await apiFetchV1(`/payment-modes/${encodeURIComponent(m.id)}`, { method: "DELETE" });
      await loadModes();
      onNotification?.("Payment Mode Removed", `${m.name} has been removed.`, "info");
    } catch (err) {
      onNotification?.("Cannot Remove Mode", toFriendlyError(err, "This payment mode cannot be removed."), "error");
    }
  };

  return (
    <div className="h-full w-full max-w-none flex flex-col bg-[#F5F7FA] dark:bg-[#191c1e] text-[#0f172a] dark:text-slate-100 overflow-hidden font-sans">
      <PageHeader
        icon={<CreditCard size={18} className="text-amber-300" />}
        title="Payment Modes & Tender Governance"
        subtitle="Configure checkout tenders, POS/B2B channels, required reference fields, MDR charges, and submission/realisation rules."
        badge="Multi-Tender"
        kpis={[
          { label: "Total Modes", value: stats.total, tone: "neutral" },
          { label: "Enabled", value: stats.enabled, tone: "success" },
          { label: "Default Mode", value: stats.defMode, tone: "neutral" },
          { label: "Bank Clearing", value: stats.clearedModes, tone: "warning" },
        ]}
        secondaryActions={[
          {
            id: "refresh-payment-modes",
            label: "Refresh",
            icon: <RefreshCw size={13} className={loading ? "animate-spin" : ""} />,
            onClick: () => void loadModes(),
          },
        ]}
        primaryAction={{
          id: "new-payment-mode",
          label: "New Payment Mode",
          icon: <Plus size={14} />,
          onClick: openCreateEditor,
        }}
      />

      <SubNavTabs
        tabs={[
          { id: "modes", label: "Payment Modes & Channels", icon: <CreditCard size={13} /> },
          { id: "rules", label: "Capture Fields & Limits", icon: <SlidersHorizontal size={13} /> },
          { id: "acquirers", label: "Acquirers & MDR Charges", icon: <Building2 size={13} /> },
        ]}
        activeTabId={activeTab}
        onChange={(id) => setActiveTab(id as PaymentModesTabId)}
      />

      <div className="flex-1 min-h-0 overflow-y-auto w-full max-w-none px-4 lg:px-6 py-4 space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <FilterBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder="Search payment code, tender name, bank/acquirer... (/)"
              enableSlashShortcut={true}
              filterOptions={[
                { id: "ALL", label: `All (${modes.length})` },
                { id: "ENABLED", label: `Active (${stats.enabled})` },
                { id: "DISABLED", label: `Disabled (${modes.length - stats.enabled})` },
              ]}
              activeFilterId={statusFilter}
              onFilterChange={(id) => setStatusFilter(id as "ALL" | "ENABLED" | "DISABLED")}
              className="border-0 bg-transparent p-0 shadow-none"
            />
          </div>

          {activeTab === "modes" && (
            <div className="overflow-x-auto">
              <table className="w-full table-auto text-left text-xs border-collapse">
                <thead className="bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">Code</th>
                    <th className="px-3 py-2.5">Display Name</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Parent Bucket</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Legacy Type</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Allowed Channels</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Default</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Status</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredModes.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono font-bold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{m.code}</td>
                      <td className="px-3 py-2 font-semibold">{m.name}</td>
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">{m.parent_tender_type}</td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                        {m.shoper_pay_mode_type ? SHOPER_TYPE_LABELS[m.shoper_pay_mode_type] || m.shoper_pay_mode_type : "Digital / Modern"}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1">
                        {m.allow_in_pos && <span className="px-1.5 py-0.5 rounded bg-blue-50 text-[#0B2D6B] text-[10px] font-bold">POS</span>}
                        {m.allow_in_b2b && <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">B2B</span>}
                        {m.allow_in_refund && <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">Refund</span>}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(m)}
                          title={m.is_default ? "Current default mode" : "Set as default billing payment mode"}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                            m.is_default
                              ? "bg-[#0B2D6B] text-white"
                              : "border border-slate-200 text-slate-500 hover:border-[#0B2D6B]"
                          }`}
                        >
                          <Star size={10} />
                          <span>{m.is_default ? "Default" : "Set"}</span>
                        </button>
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleToggleEnabled(m)}
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                            m.is_enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {m.is_enabled ? "Active" : "Disabled"}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openEditEditor(m)}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:border-[#0B2D6B] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 size={11} /> Edit
                        </button>
                        {m.code !== "CASH" && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteMode(m)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                            title="Delete Payment Mode"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === "rules" && (
            <div className="overflow-x-auto">
              <table className="w-full table-auto text-left text-xs border-collapse">
                <thead className="bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase text-slate-500 font-bold">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">Payment Mode</th>
                    <th className="px-3 py-2.5">Required &amp; Optional Capture Fields</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Serial No.</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Mask Digits</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Max Bill % Cap</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount Limits (₹)</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredModes.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-semibold whitespace-nowrap">
                        <span className="font-mono text-[#0B2D6B] dark:text-blue-300 mr-2">{m.code}</span>
                        <span>{m.name}</span>
                      </td>
                      <td className="px-3 py-2">
                        {m.capture_fields_json.length === 0 ? (
                          <span className="text-slate-400">No extra reference fields needed</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {m.capture_fields_json.map((f) => (
                              <span
                                key={f.key}
                                className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                  f.required ? "bg-amber-100 text-amber-800 font-bold" : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {f.label}{f.required ? " *" : ""}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">{m.serial_no_applicable ? "Required" : "No"}</td>
                      <td className="px-3 py-2 text-center font-mono whitespace-nowrap">{m.mask_digits > 0 ? `Last ${m.mask_digits}` : "None"}</td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                        {m.percentage_of_bill_cap != null ? `${m.percentage_of_bill_cap}%` : "100%"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                        {m.min_amount != null || m.max_amount != null
                          ? `₹${m.min_amount ?? 0} – ${m.max_amount != null ? `₹${m.max_amount}` : "No Max"}`
                          : "Unrestricted"}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button type="button" onClick={() => openEditEditor(m)} className="px-2 py-1 rounded border border-slate-300 text-[11px] font-semibold cursor-pointer">
                          Configure
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === "acquirers" && (
            <div className="overflow-x-auto">
              <table className="w-full table-auto text-left text-xs border-collapse">
                <thead className="bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase text-slate-500 font-bold">
                  <tr>
                    <th className="px-3 py-2.5 whitespace-nowrap">Payment Mode</th>
                    <th className="px-3 py-2.5">Acquirer / Bank Agency</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">MDR / Comm %</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Settlement GL Account</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Submission / Realisation</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Cash Sale Bucket</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredModes.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2 font-semibold whitespace-nowrap">{m.name} ({m.code})</td>
                      <td className="px-3 py-2">{m.acquirer_name || "Store / Direct"}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">{Number(m.mdr_pct || 0).toFixed(2)}%</td>
                      <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{m.settlement_account_id || "Auto Ledger"}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap space-x-1">
                        {m.requires_submission && <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Submit</span>}
                        {m.requires_realisation && <span className="px-2 py-0.5 rounded bg-blue-100 text-[#0B2D6B] text-[10px] font-bold">Realise</span>}
                        {!m.requires_submission && !m.requires_realisation && <span className="text-slate-400">Instant</span>}
                      </td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        {m.count_as_cash_sale ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><ShieldCheck size={12} /> Cash Sale</span>
                        ) : "Non-Cash"}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button type="button" onClick={() => openEditEditor(m)} className="px-2 py-1 rounded border border-slate-300 text-[11px] font-semibold cursor-pointer">
                          Edit Acquirer
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Payment Mode Modal (max-w-2xl allowed strictly for modals per SEUIP-v1.0) */}
      {showEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSaveEditor}
            className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="bg-[#0B2D6B] text-white px-5 py-3 flex items-center justify-between">
              <h3 className="text-sm font-bold">{editingMode ? `Edit Payment Mode · ${editingMode.code}` : "Create New Payment Mode"}</h3>
              <button type="button" onClick={() => setShowEditor(false)} className="text-white/80 hover:text-white cursor-pointer" aria-label="Close modal">
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Code *</label>
                  <input type="text" required disabled={Boolean(editingMode)} value={formCode} onChange={(e) => setFormCode(e.target.value.toUpperCase())} placeholder="HDFC_EDC" className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800 disabled:bg-slate-100" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Display Name *</label>
                  <input type="text" required value={formName} onChange={(e) => setFormName(e.target.value)} placeholder="HDFC Bank Card EDC" className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Parent Bucket</label>
                  <select value={formParent} onChange={(e) => setFormParent(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800 font-semibold">
                    {PARENT_TENDER_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Acquirer / Bank</label>
                  <input type="text" value={formAcquirer} onChange={(e) => setFormAcquirer(e.target.value)} placeholder="HDFC / PhonePe" className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">MDR Comm %</label>
                  <input type="number" step="0.01" min="0" value={formMdr} onChange={(e) => setFormMdr(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Max Bill % Cap</label>
                  <input type="number" step="1" min="0" max="100" value={formBillCap} onChange={(e) => setFormBillCap(e.target.value)} placeholder="100" className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Sort Order</label>
                  <input type="number" min="0" value={formSortOrder} onChange={(e) => setFormSortOrder(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Min Amount (₹)</label>
                  <input type="number" step="0.01" min="0" value={formMinAmt} onChange={(e) => setFormMinAmt(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Max Amount (₹)</label>
                  <input type="number" step="0.01" min="0" value={formMaxAmt} onChange={(e) => setFormMaxAmt(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Mask Last Digits</label>
                  <input type="number" min="0" max="16" value={formMask} onChange={(e) => setFormMask(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">GL Account ID</label>
                  <input type="text" value={formGlAcct} onChange={(e) => setFormGlAcct(e.target.value)} placeholder="1010-BANK" className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formPos} onChange={(e) => setFormPos(e.target.checked)} /> POS Checkout</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formB2b} onChange={(e) => setFormB2b(e.target.checked)} /> B2B Invoices</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formRefund} onChange={(e) => setFormRefund(e.target.checked)} /> Allow Refunds</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formCashSale} onChange={(e) => setFormCashSale(e.target.checked)} /> Count in Cash Sales</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formSerial} onChange={(e) => setFormSerial(e.target.checked)} /> Serial Tracking</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formReqSub} onChange={(e) => setFormReqSub(e.target.checked)} /> Requires Submission</label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={formReqReal} onChange={(e) => setFormReqReal(e.target.checked)} /> Requires Realisation</label>
              </div>
            </div>

            <div className="px-5 py-3 bg-[#F5F7FA] dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-2">
              <button type="button" onClick={() => setShowEditor(false)} className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="px-4 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                <Check size={13} />
                <span>{saving ? "Saving..." : "Save Payment Mode"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default PaymentModesStudio;
