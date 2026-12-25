/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-08-22
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Target UI    : Customer Price Group Master Studio & Modal
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  X,
  Check,
  RotateCcw,
  Plus,
  Edit3,
  Trash2,
  LogOut,
  Layers,
  CheckCircle2,
  AlertCircle,
  Search,
  RefreshCw,
  Database,
  ArrowUpRight,
  Users,
  SlidersHorizontal
} from "lucide-react";
import { CustomerPriceGroup } from "./types.ts";
import {
  getCustomerPriceGroups,
  syncCustomerPriceGroupsFromBackend,
  upsertCustomerPriceGroupWithSync,
  deleteCustomerPriceGroupWithSync
} from "../../services/customerStore.ts";
import { ConfirmDialog } from "../ui/index.ts";
import { withCapability } from "../../types/architecture";

export interface SmritiCustomerPriceGroupModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedGroupCode?: string;
  onSelectGroup?: (group: CustomerPriceGroup) => void;
  onNavigateModule?: (moduleId: string) => void;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
}

export interface SmritiCustomerPriceGroupWorkspaceProps {
  onNavigateModule?: (moduleId: string) => void;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
}

const DEFAULT_FORM_STATE: CustomerPriceGroup = {
  id: "CPP",
  code: "CPP",
  description: "Platinum Privilege",
  paymentTerms: "PT",
  creditDays: 60,
  destTaxType: "Local",
  creditLimit: 500000,
  itemClassificationPriceFactorApplicable: true,
  allowCreditInvoice: true,
  allowCashInvoice: true,
  taxExclusiveInvoice: false,
  isTaxInclusive: true,
  allowMiscIssue: false,
  status: "Active"
};

export const PAYMENT_TERMS_OPTIONS = [
  { value: "PT", label: "PT (Standard Payment Terms)" },
  { value: "Net 15", label: "Net 15 (15 Days Credit)" },
  { value: "Net 30", label: "Net 30 (30 Days Credit)" },
  { value: "Net 45", label: "Net 45 (45 Days Credit)" },
  { value: "Net 60", label: "Net 60 (60 Days Credit)" },
  { value: "Net 90", label: "Net 90 (90 Days Credit)" },
  { value: "Immediate", label: "Immediate / Cash on Delivery (COD)" },
  { value: "PDC", label: "PDC (Post Dated Cheque)" },
  { value: "Advance", label: "100% Advance Payment" }
];

export const DEST_TAX_TYPE_OPTIONS = [
  { value: "Local", label: "Local (Intra-State GST)" },
  { value: "Interstate", label: "Interstate (Inter-State IGST)" },
  { value: "Export", label: "Export (Zero Rated with LUT)" },
  { value: "SEZ (With Tax)", label: "SEZ (With Payment of Tax)" },
  { value: "SEZ (Without Tax)", label: "SEZ (Without Payment of Tax)" },
  { value: "Exempt", label: "Exempt / Non-GST" }
];

interface CustomerPriceGroupCoreProps {
  variant: "workspace" | "modal";
  isActiveView: boolean;
  onClose?: () => void;
  selectedGroupCode?: string;
  onSelectGroup?: (group: CustomerPriceGroup) => void;
  onNavigateModule?: (moduleId: string) => void;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
}

const CustomerPriceGroupCore: React.FC<CustomerPriceGroupCoreProps> = ({
  variant,
  isActiveView,
  onClose,
  selectedGroupCode,
  onSelectGroup,
  onNavigateModule,
  onNotification
}) => {
  const [groups, setGroups] = useState<CustomerPriceGroup[]>(() => getCustomerPriceGroups());
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>(() => {
    if (selectedGroupCode) return selectedGroupCode.split("#")[0].trim().toUpperCase();
    return getCustomerPriceGroups()[0]?.code || "CPP";
  });
  const [formData, setFormData] = useState<CustomerPriceGroup>(() => {
    const target = (selectedGroupCode || "CPP").split("#")[0].trim().toUpperCase();
    const current = getCustomerPriceGroups();
    return current.find(g => g.code.toUpperCase() === target) || current[0] || DEFAULT_FORM_STATE;
  });
  const [mode, setMode] = useState<"view" | "edit" | "add">("edit");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "Active" | "Inactive">("ALL");
  const [syncStatus, setSyncStatus] = useState<"IDLE" | "SYNCING" | "DATABASE" | "LOCAL_CACHE">("IDLE");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [showF2Browse, setShowF2Browse] = useState<boolean>(false);
  const [f2Query, setF2Query] = useState<string>("");
  const f2SearchInputRef = useRef<HTMLInputElement | null>(null);
  const codeInputRef = useRef<HTMLInputElement | null>(null);

  const runBackendSync = useCallback(async () => {
    setSyncStatus("SYNCING");
    const res = await syncCustomerPriceGroupsFromBackend();
    setGroups(res.groups);
    setSyncStatus(res.source);
  }, []);

  useEffect(() => {
    if (isActiveView) {
      void runBackendSync();
    }
  }, [isActiveView, runBackendSync]);

  useEffect(() => {
    const refresh = () => {
      setGroups(getCustomerPriceGroups());
    };
    window.addEventListener("smriti_customer_price_groups_updated", refresh);
    return () => window.removeEventListener("smriti_customer_price_groups_updated", refresh);
  }, []);

  useEffect(() => {
    if (selectedCode && mode !== "add") {
      const match = groups.find(g => g.code.toUpperCase() === selectedCode.toUpperCase());
      if (match) {
        setFormData(match);
        setErrorMessage(null);
      }
    }
  }, [selectedCode, groups, mode]);

  useEffect(() => {
    if (showF2Browse) {
      setTimeout(() => f2SearchInputRef.current?.focus(), 20);
    }
  }, [showF2Browse]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups.filter(g => {
      const gStatus = g.status === "Inactive" ? "Inactive" : "Active";
      if (statusFilter !== "ALL" && gStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        g.code.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.paymentTerms.toLowerCase().includes(q) ||
        g.destTaxType.toLowerCase().includes(q)
      );
    });
  }, [groups, searchQuery, statusFilter]);

  const f2Matches = useMemo(() => {
    const q = f2Query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      g =>
        g.code.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.paymentTerms.toLowerCase().includes(q) ||
        g.destTaxType.toLowerCase().includes(q)
    );
  }, [groups, f2Query]);

  const handleFieldChange = (field: keyof CustomerPriceGroup, value: any) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleNumericChange = (field: "creditDays" | "creditLimit", rawValue: string) => {
    const cleaned = rawValue.replace(/[^0-9.]/g, "");
    const num = parseFloat(cleaned);
    handleFieldChange(field, isNaN(num) ? 0 : num);
  };

  const handleStartAdd = useCallback(() => {
    const newGroup: CustomerPriceGroup = {
      id: "",
      code: "",
      description: "",
      paymentTerms: "PT",
      creditDays: 30,
      destTaxType: "Local",
      creditLimit: 100000,
      itemClassificationPriceFactorApplicable: false,
      allowCreditInvoice: true,
      allowCashInvoice: true,
      taxExclusiveInvoice: false,
      isTaxInclusive: true,
      allowMiscIssue: false,
      status: "Active"
    };
    setFormData(newGroup);
    setMode("add");
    setErrorMessage(null);
    setSuccessMessage(null);
    setTimeout(() => codeInputRef.current?.focus(), 20);
  }, []);

  const handleCancel = useCallback(() => {
    const match = groups.find(g => g.code.toUpperCase() === selectedCode.toUpperCase()) || groups[0] || DEFAULT_FORM_STATE;
    setFormData(match);
    setSelectedCode(match.code);
    setMode("edit");
    setErrorMessage(null);
    setSuccessMessage("Changes reverted.");
    setTimeout(() => setSuccessMessage(null), 2500);
  }, [groups, selectedCode]);

  const handleSave = useCallback(async () => {
    const trimmedCode = formData.code.trim().toUpperCase();
    const trimmedDesc = formData.description.trim();

    if (!trimmedCode) {
      setErrorMessage("Please enter a valid Customer Price Group Code.");
      return;
    }
    if (!trimmedDesc) {
      setErrorMessage("Please enter a meaningful Description for the entered code.");
      return;
    }

    const payload: CustomerPriceGroup = {
      ...formData,
      id: trimmedCode,
      code: trimmedCode,
      description: trimmedDesc,
      creditDays: Number(formData.creditDays) || 0,
      creditLimit: Number(formData.creditLimit) || 0,
      isTaxInclusive: !Boolean(formData.taxExclusiveInvoice),
      status: formData.status || "Active"
    };

    setIsSaving(true);
    try {
      const res = await upsertCustomerPriceGroupWithSync(payload);
      setGroups(res.groups);
      setSyncStatus(res.source);
      setSelectedCode(trimmedCode);
      setMode("edit");
      setErrorMessage(null);
      setSuccessMessage(`Customer Price Group [${trimmedCode}] saved successfully.`);

      if (onSelectGroup) {
        onSelectGroup(payload);
      }
      if (onNotification) {
        onNotification(
          "Customer Price Group Saved",
          `Price Group ${trimmedCode} - ${trimmedDesc} saved (${res.source === "DATABASE" ? "PostgreSQL" : "Local Cache"}).`,
          "success"
        );
      }
      setTimeout(() => setSuccessMessage(null), 3000);
    } finally {
      setIsSaving(false);
    }
  }, [formData, onNotification, onSelectGroup]);

  const executeDelete = async (codeToDelete: string) => {
    const res = await deleteCustomerPriceGroupWithSync(codeToDelete);
    setGroups(res.groups);
    setSyncStatus(res.source);
    const next = res.groups[0] || DEFAULT_FORM_STATE;
    setSelectedCode(next.code);
    setFormData(next);
    setMode("edit");
    setSuccessMessage(`Customer Price Group [${codeToDelete}] deleted.`);
    if (onNotification) {
      onNotification("Customer Price Group Deleted", `Price Group ${codeToDelete} removed from catalogue.`, "info");
    }
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleDelete = useCallback(() => {
    const target = (formData.code || selectedCode || "").trim().toUpperCase();
    if (!target) return;
    setConfirmDeleteCode(target);
  }, [formData.code, selectedCode]);

  const handleSelectFromBrowse = (grp: CustomerPriceGroup) => {
    setSelectedCode(grp.code);
    setFormData(grp);
    setMode("edit");
    setShowF2Browse(false);
    setF2Query("");
    setErrorMessage(null);
  };

  // Keyboard navigation & Shortcuts:
  // F2 = Browse Price Groups | F10 / Alt+O = Save | Alt+A = Add | Alt+E = Edit | Alt+D = Delete | Alt+C = Revert | Esc = Close
  useEffect(() => {
    if (!isActiveView) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        setShowF2Browse(true);
      } else if (e.key === "Escape") {
        if (showF2Browse) {
          e.preventDefault();
          setShowF2Browse(false);
        } else if (variant === "modal" && onClose) {
          e.preventDefault();
          onClose();
        }
      } else if (e.key === "F10" || (e.altKey && (e.key === "o" || e.key === "O"))) {
        e.preventDefault();
        void handleSave();
      } else if (e.altKey && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        handleCancel();
      } else if (e.altKey && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        handleStartAdd();
      } else if (e.altKey && (e.key === "e" || e.key === "E")) {
        e.preventDefault();
        setMode("edit");
      } else if (e.altKey && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        handleDelete();
      } else if (e.altKey && (e.key === "x" || e.key === "X") && onClose) {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isActiveView, showF2Browse, variant, onClose, handleSave, handleCancel, handleStartAdd, handleDelete]);

  const activeGroupsCount = groups.filter(g => g.status !== "Inactive").length;
  const factorEnabledCount = groups.filter(g => g.itemClassificationPriceFactorApplicable).length;
  const creditAllowedCount = groups.filter(g => g.allowCreditInvoice).length;

  const editorForm = (
    <div className="bg-white dark:bg-[#1e222d] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xs overflow-hidden flex flex-col">
      {/* Editor Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider rounded bg-[#0B2D6B] text-white">
            {mode === "add" ? "New Price Group" : mode === "view" ? "Read Only" : `Editing: ${formData.code || selectedCode}`}
          </span>
          {formData.linkedCustomerCount !== undefined && mode !== "add" && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded bg-blue-50 text-[#0B2D6B] border border-blue-200">
              <Users size={11} />
              {formData.linkedCustomerCount} Customer{formData.linkedCustomerCount === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="cpg-f2-browse-btn"
            onClick={() => setShowF2Browse(true)}
            className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0B2D6B] hover:text-[#0B2D6B] transition cursor-pointer flex items-center gap-1"
            title="Lookup Customer Price Group (F2)"
          >
            <Search size={12} />
            <span>F2 Browse</span>
          </button>
          <select
            aria-label="Price Group Status"
            value={formData.status || "Active"}
            onChange={e => handleFieldChange("status", e.target.value as "Active" | "Inactive")}
            disabled={mode === "view"}
            className="px-2.5 py-1 text-xs font-bold rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-[#0B2D6B]"
          >
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>
        </div>
      </div>

      {/* Banners */}
      {errorMessage && (
        <div className="bg-rose-50 dark:bg-rose-950/60 border-b border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 px-4 py-2 text-xs font-semibold flex items-center gap-1.5">
          <AlertCircle size={14} className="text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}
      {successMessage && (
        <div className="bg-emerald-50 dark:bg-emerald-950/60 border-b border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 px-4 py-2 text-xs font-semibold flex items-center gap-1.5">
          <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Fields Body */}
      <div className="p-4 space-y-4">
        {/* Code & Description */}
        <div className="grid grid-cols-12 gap-3 items-start">
          <div className="col-span-12 sm:col-span-4">
            <label htmlFor="cpg-code" className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Group <u>C</u>ode *
            </label>
            <div className="flex gap-1">
              <input
                ref={codeInputRef}
                id="cpg-code"
                type="text"
                maxLength={20}
                value={formData.code}
                onChange={e => handleFieldChange("code", e.target.value.toUpperCase())}
                placeholder="e.g. CPP"
                disabled={mode === "view"}
                className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono font-bold uppercase bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B] focus:ring-1 focus:ring-[#0B2D6B]"
              />
              <button
                type="button"
                onClick={() => setShowF2Browse(true)}
                className="px-2 py-1.5 text-[11px] font-mono font-bold rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[#0B2D6B] dark:text-blue-300 hover:bg-blue-50 cursor-pointer"
                title="Browse Code (F2)"
              >
                F2
              </button>
            </div>
          </div>

          <div className="col-span-12 sm:col-span-8">
            <label htmlFor="cpg-desc" className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              <u>D</u>escription *
            </label>
            <input
              id="cpg-desc"
              type="text"
              maxLength={120}
              value={formData.description}
              onChange={e => handleFieldChange("description", e.target.value)}
              placeholder="e.g. Platinum Privilege"
              disabled={mode === "view"}
              className="w-full px-3 py-1.5 text-xs font-semibold bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B] focus:ring-1 focus:ring-[#0B2D6B]"
            />
          </div>
        </div>

        {/* Commercial Policy Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="cpg-payment-terms" className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              <u>P</u>ayment Terms
            </label>
            <select
              id="cpg-payment-terms"
              value={formData.paymentTerms}
              onChange={e => handleFieldChange("paymentTerms", e.target.value)}
              disabled={mode === "view"}
              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B]"
            >
              {PAYMENT_TERMS_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cpg-credit-days" className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Credit Da<u>y</u>s
            </label>
            <input
              id="cpg-credit-days"
              type="number"
              min="0"
              step="1"
              value={formData.creditDays}
              onChange={e => handleNumericChange("creditDays", e.target.value)}
              disabled={mode === "view"}
              className="w-full px-3 py-1.5 text-xs font-mono font-bold text-right bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B]"
            />
          </div>

          <div>
            <label htmlFor="cpg-credit-limit" className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Credit <u>L</u>imit (₹)
            </label>
            <input
              id="cpg-credit-limit"
              type="number"
              min="0"
              step="1000"
              value={formData.creditLimit}
              onChange={e => handleNumericChange("creditLimit", e.target.value)}
              disabled={mode === "view"}
              className="w-full px-3 py-1.5 text-xs font-mono font-bold text-right bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B]"
            />
          </div>

          <div>
            <label htmlFor="cpg-dest-tax" className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Des<u>t</u>. Tax Type
            </label>
            <select
              id="cpg-dest-tax"
              value={formData.destTaxType}
              onChange={e => handleFieldChange("destTaxType", e.target.value)}
              disabled={mode === "view"}
              className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B]"
            >
              {DEST_TAX_TYPE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Item Classification Price Factor Toggle */}
        <div className="p-3 rounded-lg bg-blue-50/70 dark:bg-slate-800/60 border border-blue-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B2D6B] dark:text-blue-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={formData.itemClassificationPriceFactorApplicable}
              onChange={e => handleFieldChange("itemClassificationPriceFactorApplicable", e.target.checked)}
              disabled={mode === "view"}
              className="w-4 h-4 rounded border-slate-400 text-[#0B2D6B] focus:ring-[#0B2D6B]"
            />
            <span>Item Classification-wise Price Factor Applicable</span>
          </label>

          {formData.itemClassificationPriceFactorApplicable && onNavigateModule && (
            <button
              type="button"
              onClick={() => onNavigateModule("sales-factors")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-white dark:bg-slate-900 text-[#0B2D6B] dark:text-blue-300 border border-blue-300 dark:border-slate-600 hover:bg-blue-50 transition cursor-pointer"
            >
              <SlidersHorizontal size={11} />
              <span>Configure Sales Factors{formData.linkedFactorCount ? ` (${formData.linkedFactorCount})` : ""}</span>
              <ArrowUpRight size={11} />
            </button>
          )}
        </div>

        {/* Transactions Allowed Box */}
        <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 bg-slate-50/60 dark:bg-slate-900/40">
          <div className="text-[11px] font-bold text-[#0B2D6B] dark:text-blue-300 uppercase tracking-wider mb-2.5">
            Transactions Allowed
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.allowCreditInvoice}
                onChange={e => handleFieldChange("allowCreditInvoice", e.target.checked)}
                disabled={mode === "view"}
                className="w-4 h-4 rounded border-slate-400 text-[#0B2D6B]"
              />
              <span>C<u>r</u>edit Invoice</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.allowCashInvoice}
                onChange={e => handleFieldChange("allowCashInvoice", e.target.checked)}
                disabled={mode === "view"}
                className="w-4 h-4 rounded border-slate-400 text-[#0B2D6B]"
              />
              <span>Ca<u>s</u>h Invoice</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.taxExclusiveInvoice}
                onChange={e => handleFieldChange("taxExclusiveInvoice", e.target.checked)}
                disabled={mode === "view"}
                className="w-4 h-4 rounded border-slate-400 text-[#0B2D6B]"
              />
              <span><u>T</u>ax Exclusive Invoice</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.allowMiscIssue}
                onChange={e => handleFieldChange("allowMiscIssue", e.target.checked)}
                disabled={mode === "view"}
                className="w-4 h-4 rounded border-slate-400 text-[#0B2D6B]"
              />
              <span><u>M</u>isc. Issue (Without Invoicing)</span>
            </label>
          </div>
        </div>
      </div>

      {/* Editor Action Footer */}
      <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleStartAdd}
            className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-300 dark:border-slate-600 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
            title="Add New Price Group [Alt+A]"
          >
            <Plus size={13} className="text-[#0B2D6B] dark:text-blue-400" />
            <span><u>A</u>dd</span>
          </button>

          <button
            type="button"
            onClick={() => setMode("edit")}
            className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-300 dark:border-slate-600 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
            title="Edit Current [Alt+E]"
          >
            <Edit3 size={13} className="text-amber-600 dark:text-amber-400" />
            <span><u>E</u>dit</span>
          </button>

          <button
            type="button"
            onClick={handleDelete}
            className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-400 border border-slate-300 dark:border-slate-600 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
            title="Delete Current [Alt+D]"
          >
            <Trash2 size={13} />
            <span><u>D</u>elete</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
            title="Revert Changes [Alt+C]"
          >
            <RotateCcw size={13} />
            <span><u>C</u>ancel</span>
          </button>

          <button
            type="button"
            data-testid="cpg-save-btn"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className="px-4 py-1.5 bg-[#F16906] hover:bg-[#d95b00] disabled:opacity-60 text-white rounded-lg font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            title="Save Price Group [F10 / Alt+O]"
          >
            <Check size={14} />
            <span>{isSaving ? "Saving..." : variant === "workspace" ? "Save Price Group (F10)" : "Ok & Apply (F10)"}</span>
          </button>

          {variant === "modal" && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-white rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
              title="Exit Screen [Alt+X / Esc]"
            >
              <LogOut size={13} />
              <span>E<u>x</u>it</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const cataloguePanel = (
    <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white dark:bg-[#1e222d] shadow-xs flex flex-col">
      <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[#0B2D6B] dark:text-blue-300">
            Customer Price Groups ({filteredGroups.length})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search code, terms, tax type..."
              className="pl-7 pr-3 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B] w-48"
            />
          </div>
          <div className="flex rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-700">
            {(["ALL", "Active", "Inactive"] as const).map(st => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer transition ${
                  statusFilter === st
                    ? "bg-[#0B2D6B] text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                }`}
              >
                {st === "ALL" ? "All" : st}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={variant === "workspace" ? "max-h-[480px] overflow-y-auto" : "max-h-44 overflow-y-auto"}>
        <table className="w-full table-auto text-left text-xs border-collapse">
          <thead className="bg-slate-50 dark:bg-slate-900/60 text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase sticky top-0 border-b border-slate-200 dark:border-slate-700 whitespace-nowrap">
            <tr>
              <th className="px-3 py-2">Code</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Terms</th>
              <th className="px-3 py-2 text-right">Days</th>
              <th className="px-3 py-2 text-right">Credit Limit</th>
              <th className="px-3 py-2">Dest. Tax</th>
              <th className="px-3 py-2 text-center">Class Factor</th>
              <th className="px-3 py-2">Allowed Tx</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredGroups.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No Customer Price Groups match your search criteria.
                </td>
              </tr>
            ) : (
              filteredGroups.map(g => {
                const isSelected = g.code.toUpperCase() === selectedCode.toUpperCase() && mode !== "add";
                return (
                  <tr
                    key={g.code}
                    onClick={() => {
                      setSelectedCode(g.code);
                      setFormData(g);
                      setMode("edit");
                    }}
                    className={`cursor-pointer transition ${
                      isSelected
                        ? "bg-blue-50/90 dark:bg-blue-950/60 text-[#0B2D6B] dark:text-blue-200 font-semibold"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                      <span>{g.code}</span>
                      {g.status === "Inactive" && (
                        <span className="ml-1.5 px-1.5 py-0.2 rounded text-[9px] bg-slate-200 text-slate-600">
                          Off
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{g.description}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{g.paymentTerms}</td>
                    <td className="px-3 py-2 font-mono text-right whitespace-nowrap">{g.creditDays}d</td>
                    <td className="px-3 py-2 font-mono text-right whitespace-nowrap">
                      ₹{Number(g.creditLimit || 0).toLocaleString("en-IN")}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{g.destTaxType}</td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      {g.itemClassificationPriceFactorApplicable ? (
                        <span className="px-1.5 py-0.5 text-[10px] rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                          Yes
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">No</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {g.allowCreditInvoice && (
                          <span className="px-1.5 py-0.2 text-[9px] rounded bg-blue-50 text-blue-700 border border-blue-200">
                            Credit
                          </span>
                        )}
                        {g.allowCashInvoice && (
                          <span className="px-1.5 py-0.2 text-[9px] rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Cash
                          </span>
                        )}
                        {g.allowMiscIssue && (
                          <span className="px-1.5 py-0.2 text-[9px] rounded bg-amber-50 text-amber-700 border border-amber-200">
                            Misc
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  const f2BrowseModal = showF2Browse && (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-label="Browse Customer Price Groups"
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="bg-[#0B2D6B] text-white px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Search size={14} className="text-amber-300" />
            <span>Lookup Customer Price Group [F2]</span>
          </div>
          <button
            type="button"
            onClick={() => setShowF2Browse(false)}
            className="text-blue-100 hover:text-white cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
        <div className="p-3 border-b border-slate-200 dark:border-slate-700">
          <input
            ref={f2SearchInputRef}
            type="text"
            value={f2Query}
            onChange={e => setF2Query(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && f2Matches.length > 0) {
                e.preventDefault();
                handleSelectFromBrowse(f2Matches[0]);
              }
            }}
            placeholder="Filter by Code, Description, Payment Terms or Tax Type (Press Enter to select first)..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg outline-none focus:border-[#0B2D6B]"
          />
        </div>
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {f2Matches.map(g => (
            <button
              key={g.code}
              type="button"
              onClick={() => handleSelectFromBrowse(g)}
              className="w-full px-4 py-2.5 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer transition"
            >
              <div>
                <span className="font-mono font-bold text-[#0B2D6B] dark:text-blue-300 mr-2">{g.code}</span>
                <span className="font-semibold text-slate-900 dark:text-white">{g.description}</span>
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                {g.paymentTerms} · {g.creditDays}d · ₹{Number(g.creditLimit || 0).toLocaleString("en-IN")} · {g.destTaxType}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  if (variant === "workspace") {
    return (
      <div className="h-full w-full flex flex-col bg-[#F5F7FA] dark:bg-[#191c1e] text-slate-900 dark:text-slate-100 overflow-hidden font-sans">
        {/* Top Navy Header */}
        <header className="bg-[#0B2D6B] text-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
              <Layers size={20} className="text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight">Customer Price Groups</h1>
                <span className="px-2 py-0.5 rounded bg-white/15 text-[10px] font-mono uppercase">
                  Tier Credit &amp; Tax Policy
                </span>
                <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-mono flex items-center gap-1">
                  <Database size={10} />
                  {syncStatus === "DATABASE" ? "PostgreSQL Live" : syncStatus === "SYNCING" ? "Syncing..." : "Local Cache"}
                </span>
              </div>
              <p className="text-[11px] text-blue-100 mt-0.5">
                Configure pricing tiers, payment terms, credit ceilings, destination GST types &amp; billing permissions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 text-xs text-blue-100">
              <span><strong>{activeGroupsCount}</strong> Active</span>
              <span className="text-white/30">|</span>
              <span><strong>{factorEnabledCount}</strong> Class-Factor</span>
              <span className="text-white/30">|</span>
              <span><strong>{creditAllowedCount}</strong> Credit-Enabled</span>
            </div>

            <button
              type="button"
              onClick={() => void runBackendSync()}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition"
              title="Refresh from PostgreSQL"
            >
              <RefreshCw size={13} className={syncStatus === "SYNCING" ? "animate-spin text-amber-300" : ""} />
              <span>Sync</span>
            </button>

            <button
              type="button"
              onClick={handleStartAdd}
              className="px-3.5 py-1.5 rounded-lg bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
            >
              <Plus size={14} />
              <span>New Price Group (Alt+A)</span>
            </button>
          </div>
        </header>

        {/* Full-Width Two-Column Body */}
        <main className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-6">{cataloguePanel}</div>
            <div className="xl:col-span-6">{editorForm}</div>
          </div>
        </main>

        {f2BrowseModal}
        <ConfirmDialog
          isOpen={confirmDeleteCode !== null}
          title="Delete Customer Price Group"
          message={`Are you sure you want to delete Customer Price Group [${confirmDeleteCode ?? ""}]?`}
          confirmLabel="Delete Group"
          variant="danger"
          onConfirm={() => {
            const target = confirmDeleteCode;
            setConfirmDeleteCode(null);
            if (target) void executeDelete(target);
          }}
          onCancel={() => setConfirmDeleteCode(null)}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div
        className="w-full max-w-3xl bg-[#F5F7FA] dark:bg-[#1b222d] rounded-xl shadow-2xl border border-slate-300 dark:border-slate-700 flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 font-sans"
        role="dialog"
        aria-labelledby="customer-price-group-title"
      >
        <div className="bg-[#0B2D6B] text-white px-4 py-2.5 flex items-center justify-between select-none">
          <div className="flex items-center gap-2">
            <Layers size={16} className="text-amber-300" />
            <h2 id="customer-price-group-title" className="text-xs font-bold tracking-wide">
              Customer Price Group Master
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-blue-100 hover:text-white hover:bg-white/15 p-1 rounded transition cursor-pointer"
            title="Exit [Alt+X / Esc]"
            aria-label="Close dialog"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto max-h-[82vh]">
          {editorForm}
          {cataloguePanel}
        </div>
      </div>

      {f2BrowseModal}
      <ConfirmDialog
        isOpen={confirmDeleteCode !== null}
        title="Delete Customer Price Group"
        message={`Are you sure you want to delete Customer Price Group [${confirmDeleteCode ?? ""}]?`}
        confirmLabel="Delete Group"
        variant="danger"
        onConfirm={() => {
          const target = confirmDeleteCode;
          setConfirmDeleteCode(null);
          if (target) void executeDelete(target);
        }}
        onCancel={() => setConfirmDeleteCode(null)}
      />
    </div>
  );
};

export const SmritiCustomerPriceGroupModal: React.FC<SmritiCustomerPriceGroupModalProps> = ({
  isOpen,
  onClose,
  selectedGroupCode,
  onSelectGroup,
  onNavigateModule,
  onNotification
}) => {
  if (!isOpen) return null;
  return (
    <CustomerPriceGroupCore
      variant="modal"
      isActiveView={isOpen}
      onClose={onClose}
      selectedGroupCode={selectedGroupCode}
      onSelectGroup={onSelectGroup}
      onNavigateModule={onNavigateModule}
      onNotification={onNotification}
    />
  );
};

const SmritiCustomerPriceGroupWorkspaceBase: React.FC<SmritiCustomerPriceGroupWorkspaceProps> = ({
  onNavigateModule,
  onNotification
}) => (
  <CustomerPriceGroupCore
    variant="workspace"
    isActiveView
    onNavigateModule={onNavigateModule}
    onNotification={onNotification}
  />
);

export const SmritiCustomerPriceGroupWorkspace = withCapability(
  SmritiCustomerPriceGroupWorkspaceBase,
  {
    entity: "customer_price_group",
    capability: "customer.price_group",
    role: "SPECIALIZED_UI",
    canonicalOwner: "CustPriceGroupDlg.tsx",
    decisionId: "ADR-CRM-CPG-01",
  }
);
export default SmritiCustomerPriceGroupWorkspace;
