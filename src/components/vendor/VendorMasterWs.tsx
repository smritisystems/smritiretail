/**
 * Project      : SMRITI Retail OS
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.16.3
 * Created      : 2026-09-11
 * Modified     : 2026-09-29
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Target UI    : Vendor 360 Workspace (Universal Party System of Record)
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { 
  Building2, 
  Search, 
  Plus, 
  Save, 
  RotateCcw, 
  GitMerge, 
  ShieldCheck, 
  CreditCard, 
  Users, 
  MapPin, 
  Clock, 
  Award, 
  Package, 
  DollarSign, 
  CheckCircle2, 
  AlertCircle,
  TrendingUp,
  Filter,
  Printer,
  FileText,
  FileSpreadsheet,
  ChevronDown,
  Archive,
  ArchiveRestore,
  Ban,
  AlertTriangle,
  Loader2,
  RefreshCw,
  PackagePlus,
  X,
  Tag,
  Lock
} from "lucide-react";
import { 
  VendorSummary, 
  VendorDetail, 
  VendorStatus, 
  CommercialClassification,
  VendorAddress,
  VendorContact,
  VendorBankAccount 
} from "../../types/vendor";
import { apiFetchV1 } from "../../lib/apiFetchV1";
import { withCapability } from "../../types/architecture";
import { VendorOverviewTab } from "./tabs/VendorOverviewTab";
import { VendorIdentityTab } from "./tabs/VendorIdentityTab";
import { VendorAddressTab } from "./tabs/VendorAddressTab";
import { VendorContactTab } from "./tabs/VendorContactTab";
import { VendorCommercialTab } from "./tabs/VendorCommercialTab";
import { VendorBankingTab } from "./tabs/VendorBankingTab";
import { VendorProcurementTab } from "./tabs/VendorProcurementTab";
import { VendorPayablesTab } from "./tabs/VendorPayablesTab";
import { VendorScorecardTab } from "./tabs/VendorScorecardTab";
import { VendorMergeModal } from "./tabs/VendorMergeModal";
import { VendorPrintModal } from "./VendorPrintModal";
import { VariantTplSec } from "../VariantTemplateSec";

export interface VendorMasterWsProps {
  currentUser?: { role: string; name: string } | null;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
}

type TabKey = 
  | "overview" 
  | "identity" 
  | "addresses" 
  | "contacts" 
  | "commercial" 
  | "banking" 
  | "procurement" 
  | "payables" 
  | "scorecard"
  | "articles";

const STATUS_CHIPS: Record<VendorStatus, { bg: string; text: string; border: string }> = {
  ACTIVE:               { bg: "bg-emerald-50 dark:bg-emerald-500/10", text: "text-emerald-700 dark:text-emerald-400", border: "border-emerald-200 dark:border-emerald-500/30" },
  INACTIVE:             { bg: "bg-slate-100 dark:bg-slate-500/10",   text: "text-slate-700 dark:text-slate-400",   border: "border-slate-200 dark:border-slate-500/30" },
  BLOCKED:              { bg: "bg-red-50 dark:bg-red-500/10",     text: "text-red-700 dark:text-red-400",     border: "border-red-200 dark:border-red-500/30" },
  ON_HOLD:              { bg: "bg-amber-50 dark:bg-amber-500/10",   text: "text-amber-800 dark:text-amber-400",   border: "border-amber-200 dark:border-amber-500/30" },
  PENDING_VERIFICATION: { bg: "bg-sky-50 dark:bg-sky-500/10",     text: "text-sky-700 dark:text-sky-400",     border: "border-sky-200 dark:border-sky-500/30" },
  ARCHIVED:             { bg: "bg-slate-100 dark:bg-slate-700/20",   text: "text-slate-700 dark:text-slate-400",   border: "border-slate-200 dark:border-slate-700/30" },
  MERGED:               { bg: "bg-purple-50 dark:bg-purple-500/10",  text: "text-purple-700 dark:text-purple-400",  border: "border-purple-200 dark:border-purple-500/30" },
};

const CLASSIFICATION_CHIPS: Record<CommercialClassification, { bg: string; text: string; border?: string }> = {
  PREFERRED:   { bg: "bg-indigo-50 dark:bg-indigo-500/20", text: "text-indigo-700 dark:text-indigo-300", border: "border border-indigo-200 dark:border-indigo-500/30" },
  APPROVED:    { bg: "bg-teal-50 dark:bg-teal-500/20",   text: "text-teal-700 dark:text-teal-300", border: "border border-teal-200 dark:border-teal-500/30" },
  CONDITIONAL: { bg: "bg-amber-50 dark:bg-amber-500/20",  text: "text-amber-800 dark:text-amber-300", border: "border border-amber-200 dark:border-amber-500/30" },
  RESTRICTED:  { bg: "bg-orange-50 dark:bg-orange-500/20", text: "text-orange-800 dark:text-orange-300", border: "border border-orange-200 dark:border-orange-500/30" },
  BLOCKED:     { bg: "bg-rose-50 dark:bg-rose-500/20",   text: "text-rose-800 dark:text-rose-300", border: "border border-rose-200 dark:border-rose-500/30" },
};

function normalizeVendorSummary(v: any): VendorSummary {
  return {
    id: v?.id || "",
    code: v?.code || "",
    legalName: v?.legalName || v?.legal_name || "Unnamed Vendor",
    tradeName: v?.tradeName || v?.trade_name || v?.legalName || v?.legal_name || "",
    gstin: v?.gstin || "",
    pan: v?.pan || "",
    mobile: v?.mobile || "",
    email: v?.email || "",
    city: v?.city || "",
    state: v?.state || "",
    status: v?.status || "ACTIVE",
    commercialClassification: v?.commercialClassification || v?.commercial_classification || "APPROVED",
    supplierType: v?.supplierType || v?.supplier_type || "DISTRIBUTOR",
    outstanding: Number(v?.outstanding ?? 0),
  };
}

function normalizeVendorDetail(v: any): VendorDetail {
  if (!v) return null as any;
  const comm = v.commercial || {};
  const comp = v.compliance || {};
  return {
    id: v.id || "",
    code: v.code || "",
    legalName: v.legalName || v.legal_name || "Unnamed Vendor",
    tradeName: v.tradeName || v.trade_name || v.legalName || v.legal_name || "",
    partyType: v.partyType || v.party_type || "ORGANIZATION",
    gstin: v.gstin || comp.gstin || "",
    pan: v.pan || comp.pan || "",
    email: v.email || "",
    phone: v.phone || "",
    mobile: v.mobile || "",
    addressLine1: v.addressLine1 || v.address_line1 || "",
    city: v.city || "",
    state: v.state || "",
    pincode: v.pincode || "",
    status: v.status || "ACTIVE",
    mergedIntoPartyId: v.mergedIntoPartyId || v.merged_into_party_id || null,
    legacySupplierId: v.legacySupplierId || v.legacy_supplier_id || null,
    commercial: {
      supplierType: comm.supplierType || comm.supplier_type || v.supplierType || v.supplier_type || "DISTRIBUTOR",
      paymentTermsDays: comm.paymentTermsDays ?? comm.payment_terms_days ?? 120,
      msmeRegistrationNo: comm.msmeRegistrationNo || comm.msme_registration_no || "",
      msmeCategory: comm.msmeCategory || comm.msme_category || "NOT_APPLICABLE",
      commercialClassification: comm.commercialClassification || comm.commercial_classification || v.commercialClassification || v.commercial_classification || "APPROVED",
      tdsSection: comm.tdsSection || comm.tds_section || "194Q",
      tdsRate: comm.tdsRate ?? comm.tds_rate ?? 0.1,
      taxTreatment: comm.taxTreatment || comm.tax_treatment || "REGISTERED_REGULAR",
      outstandingLiability: comm.outstandingLiability ?? comm.outstanding_liability ?? v.outstanding ?? 0,
      paymentTerms: comm.paymentTerms || comm.payment_terms || "120 Days",
      freightTerms: comm.freightTerms || comm.freight_terms || "Paid by Supplier",
      deliveryTerms: comm.deliveryTerms || comm.delivery_terms || ((comm.freightTerms || comm.freight_terms || "").toLowerCase().includes("buyer") || (comm.freightTerms || comm.freight_terms || "").toLowerCase().includes("to-pay") ? "Ex-Factory" : "Door Delivery"),
      currency: comm.currency || "INR - Indian Rupee",
      buyer: comm.buyer || "",
      department: comm.department || "",
      specialInstructions: comm.specialInstructions || comm.special_instructions || "",
    },
    compliance: {
      gstin: comp.gstin || v.gstin || "",
      pan: comp.pan || v.pan || "",
      msmeRegistrationNo: comp.msmeRegistrationNo || comp.msme_registration_no || comm.msmeRegistrationNo || comm.msme_registration_no || "",
      msmeCategory: comp.msmeCategory || comp.msme_category || comm.msmeCategory || comm.msme_category || "NOT_APPLICABLE",
      verificationFlags: {
        gstVerified: comp.verificationFlags?.gstVerified ?? comp.verification_flags?.gst_verified ?? comp.gstVerified ?? comp.gst_verified ?? !!(v.gstin || comp.gstin),
        panVerified: comp.verificationFlags?.panVerified ?? comp.verification_flags?.pan_verified ?? comp.panVerified ?? comp.pan_verified ?? !!(v.pan || comp.pan),
        bankVerified: comp.verificationFlags?.bankVerified ?? comp.verification_flags?.bank_verified ?? comp.bankVerified ?? comp.bank_verified ?? false,
        msmeVerified: comp.verificationFlags?.msmeVerified ?? comp.verification_flags?.msme_verified ?? comp.msmeVerified ?? comp.msme_verified ?? false,
      },
    },
    contacts: Array.isArray(v.contacts)
      ? v.contacts.map((c: any) => ({
          id: c.id,
          contactName: c.contactName || c.contact_name || "",
          contactCategory: c.contactCategory || c.contact_category || "GENERAL",
          designation: c.designation || "",
          department: c.department || "",
          phone: c.phone || "",
          mobile: c.mobile || "",
          email: c.email || "",
          isPrimary: Boolean(c.isPrimary ?? c.is_primary),
        }))
      : [],
    addresses: Array.isArray(v.addresses)
      ? v.addresses.map((a: any) => ({
          id: a.id,
          addressType: a.addressType || a.address_type || "BILLING",
          addressTitle: a.addressTitle || a.address_title || "",
          addressLine1: a.addressLine1 || a.address_line1 || "",
          addressLine2: a.addressLine2 || a.address_line2 || "",
          city: a.city || "",
          state: a.state || "",
          stateCode: a.stateCode || a.state_code || "",
          pincode: a.pincode || "",
          country: a.country || "India",
          gstin: a.gstin || "",
          isPrimary: Boolean(a.isPrimary ?? a.is_primary),
        }))
      : [],
    bankAccounts: Array.isArray(v.bankAccounts || v.bank_accounts)
      ? (v.bankAccounts || v.bank_accounts).map((b: any) => ({
          id: b.id,
          bankName: b.bankName || b.bank_name || "",
          accountHolderName: b.accountHolderName || b.account_holder_name || "",
          accountNumber: b.accountNumber || b.account_number || "",
          ifsc: b.ifsc || "",
          branch: b.branch || "",
          accountType: b.accountType || b.account_type || "CURRENT",
          isPrimary: Boolean(b.isPrimary ?? b.is_primary),
          verificationStatus: b.verificationStatus || b.verification_status || "PENDING",
          verifiedAt: b.verifiedAt || b.verified_at,
        }))
      : [],
    roles: Array.isArray(v.roles) ? v.roles : ["SUPPLIER"],
    tags: Array.isArray(v.tags) ? v.tags : [],
  };
}

interface VendorArticleRegistryValue {
  id: string;
  code: string;
  name: string;
  vendorCode?: string | null;
  active: boolean;
}

function normalizeVendorArticle(value: any): VendorArticleRegistryValue {
  return {
    id: String(value?.id || ""),
    code: String(value?.code || "").trim().toUpperCase(),
    name: String(value?.name || value?.code || "").trim(),
    vendorCode: value?.vendorCode || value?.vendor_code || null,
    active: value?.active !== false,
  };
}

const VendorArticleStyleTab: React.FC<{
  vendor: VendorDetail | null;
  isEditing?: boolean;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
}> = ({ vendor, isEditing = false, onNotification }) => {
  const [articles, setArticles] = useState<VendorArticleRegistryValue[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(false);
  const [actionArticleId, setActionArticleId] = useState<string | null>(null);
  const [syncingPOs, setSyncingPOs] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showNewArticleForm, setShowNewArticleForm] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [savingNewArticle, setSavingNewArticle] = useState(false);

  const loadArticles = useCallback(async () => {
    if (!vendor) return;
    setLoadingArticles(true);
    try {
      const values = await apiFetchV1(
        `/masters/lookup/style_article/values?activeOnly=true&vendorCode=${encodeURIComponent(vendor.code)}&includeUnassigned=true`
      );
      setArticles(Array.isArray(values) ? values.map(normalizeVendorArticle).filter((article) => article.id && article.code) : []);
    } catch (error: any) {
      onNotification?.("Article Registry Error", error?.message || "Could not load Master Registry articles.", "error");
    } finally {
      setLoadingArticles(false);
    }
  }, [vendor, onNotification]);

  useEffect(() => {
    loadArticles();
  }, [loadArticles]);

  const syncFromPurchaseOrders = async () => {
    if (!vendor || syncingPOs) return;
    if (!isEditing) {
      onNotification?.("Read-Only Mode", "Cannot sync or assign styles in View Mode. Please enter Edit Mode first.", "warning");
      return;
    }
    setSyncingPOs(true);
    try {
      const res = await apiFetchV1<any>(
        `/masters/lookup/style_article/sync-from-pos?vendor_code=${encodeURIComponent(vendor.code)}`,
        { method: "POST" }
      );
      const count = res?.synced_count ?? res?.created_count ?? 0;
      onNotification?.(
        "PO Articles Synced",
        `Successfully discovered and assigned ${count} Article / Style(s) from Purchase Orders for ${vendor.code}.`,
        "success"
      );
      await loadArticles();
    } catch (error: any) {
      onNotification?.("PO Sync Failed", error?.message || "Failed to sync articles from Purchase Orders.", "error");
    } finally {
      setSyncingPOs(false);
    }
  };

  const assignArticle = async (article: VendorArticleRegistryValue) => {
    if (!vendor || article.vendorCode) return;
    if (!isEditing) {
      onNotification?.("Read-Only Mode", "Cannot assign styles in View Mode. Please enter Edit Mode first.", "warning");
      return;
    }
    setActionArticleId(article.id);
    try {
      const updated = await apiFetchV1(`/masters/lookup/style_article/values/${article.id}`, {
        method: "PUT",
        body: JSON.stringify({ vendorCode: vendor.code })
      });
      setArticles((current) => current.map((item) => item.id === article.id ? normalizeVendorArticle(updated) : item));
      onNotification?.("Article Assigned", `${article.code} is now assigned to ${vendor.code}.`, "success");
    } catch (error: any) {
      onNotification?.("Assignment Failed", error?.message || "Article / Style could not be assigned.", "error");
    } finally {
      setActionArticleId(null);
    }
  };

  const unassignArticle = async (article: VendorArticleRegistryValue) => {
    if (!vendor) return;
    if (!isEditing) {
      onNotification?.("Read-Only Mode", "Cannot unassign styles in View Mode. Please enter Edit Mode first.", "warning");
      return;
    }
    setActionArticleId(article.id);
    try {
      const updated = await apiFetchV1(`/masters/lookup/style_article/values/${article.id}/unassign`, {
        method: "POST"
      });
      setArticles((current) => current.map((item) => item.id === article.id ? normalizeVendorArticle(updated) : item));
      onNotification?.("Article Unassigned", `${article.code} has been unassigned from ${vendor.code}.`, "info");
    } catch (error: any) {
      try {
        const updated = await apiFetchV1(`/masters/lookup/style_article/values/${article.id}`, {
          method: "PUT",
          body: JSON.stringify({ vendorCode: null })
        });
        setArticles((current) => current.map((item) => item.id === article.id ? normalizeVendorArticle(updated) : item));
        onNotification?.("Article Unassigned", `${article.code} has been unassigned from ${vendor.code}.`, "info");
      } catch (fallbackError: any) {
        onNotification?.("Unassign Failed", fallbackError?.message || error?.message || "Could not unassign article.", "error");
      }
    } finally {
      setActionArticleId(null);
    }
  };

  const handleCreateAndAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor || !newCode.trim()) return;
    if (!isEditing) {
      onNotification?.("Read-Only Mode", "Cannot create or assign styles in View Mode. Please enter Edit Mode first.", "warning");
      return;
    }
    setSavingNewArticle(true);
    try {
      const created = await apiFetchV1<any>(`/masters/lookup/style_article/values`, {
        method: "POST",
        body: JSON.stringify({
          code: newCode.trim().toUpperCase(),
          name: newName.trim() || newCode.trim().toUpperCase(),
          vendorCode: vendor.code,
          active: true
        })
      });
      setArticles((current) => [
        ...current.filter((item) => item.code !== created.code),
        normalizeVendorArticle(created)
      ]);
      setNewCode("");
      setNewName("");
      setShowNewArticleForm(false);
      onNotification?.("Article Created", `Created and assigned ${created.code} to ${vendor.code}.`, "success");
    } catch (error: any) {
      onNotification?.("Create Failed", error?.message || "Could not create article.", "error");
    } finally {
      setSavingNewArticle(false);
    }
  };

  if (!vendor) return null;

  const vendorCodeUpper = (vendor.code || "").toUpperCase();
  const q = searchQuery.trim().toLowerCase();

  const allAssignedArticles = articles.filter(
    (article) => article.vendorCode?.toUpperCase() === vendorCodeUpper
  );

  const assignedArticles = allAssignedArticles.filter((article) => {
    if (!q) return true;
    return article.code.toLowerCase().includes(q) || article.name.toLowerCase().includes(q);
  });

  const unassignedArticles = articles.filter((article) => {
    if (article.vendorCode) return false;
    if (!q) return true;
    return article.code.toLowerCase().includes(q) || article.name.toLowerCase().includes(q);
  });

  const totalAssignedCount = allAssignedArticles.length;
  const totalUnassignedCount = articles.filter((a) => !a.vendorCode).length;

  return (
    <div className="space-y-4">
      {/* Informational Guidance Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
        <div className="flex items-center gap-2.5">
          <Tag className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span>
            Manage Article / Style definitions for vendor <strong>{vendor.code}</strong>. You can automatically sync styles from Purchase Orders or assign and unassign catalog styles anytime.
          </span>
        </div>
        <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
          {!isEditing ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              <Lock className="h-3.5 w-3.5" />
              Read-Only
            </span>
          ) : (
            <>
              <button
                type="button"
                onClick={syncFromPurchaseOrders}
                disabled={syncingPOs || loadingArticles}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-indigo-700 shadow-sm transition-all hover:bg-indigo-50 active:scale-95 disabled:opacity-50 dark:border-indigo-500/40 dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-slate-700"
                title="Scan Purchase Orders to discover styles ordered from this vendor and automatically assign them"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingPOs ? "animate-spin text-indigo-600" : ""}`} />
                {syncingPOs ? "Syncing POs..." : "Assign from Purchase Orders"}
              </button>
              <button
                type="button"
                onClick={() => setShowNewArticleForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm transition-all hover:bg-indigo-500 active:scale-95"
              >
                {showNewArticleForm ? (
                  <>
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" />
                    + New Article
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* New Article Quick Creator Form */}
      {showNewArticleForm && (
        <form
          onSubmit={handleCreateAndAssign}
          className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900/50 dark:bg-slate-900/70"
        >
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <PackagePlus className="h-4 w-4 text-indigo-600" />
              Register New Article / Style for {vendor.code}
            </h4>
            <span className="text-[10px] text-slate-400">Will be saved to Master Registry and linked directly</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Article / Style Code <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. CH-26-G or ART-900"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono uppercase text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Article Name / Description
              </label>
              <input
                type="text"
                placeholder="e.g. Leather Oxford Shoes"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowNewArticleForm(false);
                setNewCode("");
                setNewName("");
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingNewArticle || !newCode.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {savingNewArticle && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save & Assign
            </button>
          </div>
        </form>
      )}

      {/* Main Articles Workspace Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/40">
        {/* Header with Search and Counters */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Master Registry Articles / Styles</h3>
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-mono font-bold text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300">
                {totalAssignedCount} assigned
              </span>
              {totalUnassignedCount > 0 && (
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-mono text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                  {totalUnassignedCount} pool
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Articles assigned to {vendor.code}. Use &ldquo;Unassign&rdquo; to detach an article or claim unassigned styles below.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search style or code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/50 py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-white"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Content Section */}
        {loadingArticles ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-500" />
            <span>Loading Master Registry articles...</span>
          </div>
        ) : assignedArticles.length === 0 && unassignedArticles.length === 0 ? (
          <div className="py-10 text-center">
            <Package className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {searchQuery ? `No articles match "${searchQuery}"` : `No articles found for ${vendor.code}`}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Click &ldquo;Assign from Purchase Orders&rdquo; above to automatically link all styles ever ordered from {vendor.code}.
            </p>
            {!searchQuery && (
              <button
                type="button"
                onClick={syncFromPurchaseOrders}
                disabled={syncingPOs}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingPOs ? "animate-spin" : ""}`} />
                Scan & Assign from POs Now
              </button>
            )}
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            {/* Assigned Articles List */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Assigned to {vendor.code} ({assignedArticles.length})
                </span>
              </div>
              {assignedArticles.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                  No articles currently assigned{searchQuery ? " matching query" : ""}.
                </div>
              ) : (
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {assignedArticles.map((article) => {
                    const isBusy = actionArticleId === article.id;
                    return (
                      <div
                        key={article.id}
                        className="group flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/20 dark:hover:border-slate-700"
                      >
                        <div className="min-w-0 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {article.name}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {article.code}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                            <span>Owned by {vendor.code}</span>
                            <span>•</span>
                            <span className="text-emerald-600 dark:text-emerald-400">Active in Master Registry</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                            Assigned
                          </span>
                          {!isEditing ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                              <Lock className="h-3 w-3" />
                              Locked
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => unassignArticle(article)}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50/50 px-2 py-1 text-[10px] font-medium text-rose-700 transition-colors hover:bg-rose-100 hover:border-rose-300 active:scale-95 disabled:opacity-50 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-900/50"
                              title={`Unassign ${article.code} from ${vendor.code} (makes it unassigned)`}
                            >
                              {isBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <X className="h-3 w-3" />
                              )}
                              {isBusy ? "Unassigning..." : "Unassign"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Unassigned Pool Section */}
            {unassignedArticles.length > 0 && (
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Unassigned Catalog Pool ({unassignedArticles.length}) — Available to Claim
                  </span>
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {unassignedArticles.map((article) => {
                    const isBusy = actionArticleId === article.id;
                    return (
                      <div
                        key={article.id}
                        className="flex items-center justify-between rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/30"
                      >
                        <div className="min-w-0 pr-3">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {article.name}
                            </span>
                            <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {article.code}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            Unassigned — not linked to any vendor
                          </div>
                        </div>

                        {!isEditing ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 shrink-0">
                            <Lock className="h-3 w-3" />
                            Read-Only
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => assignArticle(article)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 shrink-0 rounded-md bg-indigo-600 px-2.5 py-1 text-[10px] font-semibold text-white shadow-sm transition-all hover:bg-indigo-500 active:scale-95 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Plus className="h-3 w-3" />
                            )}
                            {isBusy ? "Assigning..." : `Assign to ${vendor.code}`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <VariantTplSec
        products={[]}
        onRefreshProducts={async () => undefined}
        onNotification={(title, message, type) => {
          onNotification?.(title, message, type === "error" ? "error" : "success");
        }}
        defaultVendorCode={vendor.code}
        vendorFilterCode={vendor.code}
        articleOptions={allAssignedArticles}
      />
    </div>
  );
};

const VendorMasterWsBase: React.FC<VendorMasterWsProps> = ({ currentUser, onNotification }) => {
  const [vendors, setVendors] = useState<VendorSummary[]>([]);
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [selectedVendor, setSelectedVendor] = useState<VendorDetail | null>(null);
  const [pristineVendor, setPristineVendor] = useState<VendorDetail | null>(null);
  const [confirmDiscardModal, setConfirmDiscardModal] = useState<{ targetVendorId: string } | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [showVendorDirectory, setShowVendorDirectory] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ACTIVE_ONLY");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<"ARCHIVED" | "BLOCKED" | "ACTIVE" | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printWithData, setPrintWithData] = useState(true);
  const [showPrintDropdown, setShowPrintDropdown] = useState(false);
  const [vendorCodeOptions, setVendorCodeOptions] = useState<{ code: string; name: string }[]>([]);

  // Stable notification callback via ref to prevent effect cascading
  const onNotificationRef = useRef(onNotification);
  useEffect(() => {
    onNotificationRef.current = onNotification;
  }, [onNotification]);

  const notify = useCallback(
    (title: string, message: string, type: "success" | "error" | "info" | "warning") => {
      onNotificationRef.current?.(title, message, type);
    },
    []
  );

  const lastFetchedVendorIdRef = useRef<string | null>(null);
  const failedVendorIdsRef = useRef<Set<string>>(new Set());

  // Dirty State Detection: Compares editable fields against pristine snapshot
  const isDirty = useMemo(() => {
    if (!isEditing || !selectedVendor || !pristineVendor) return false;
    const fields: (keyof VendorDetail)[] = [
      "legalName", "tradeName", "gstin", "pan", "email", "phone", "mobile",
      "addressLine1", "city", "state", "pincode", "status"
    ];
    for (const f of fields) {
      if ((selectedVendor[f] ?? "") !== (pristineVendor[f] ?? "")) return true;
    }
    const commFields = [
      "supplierType", "paymentTermsDays", "msmeRegistrationNo", "msmeCategory",
      "commercialClassification", "tdsSection", "tdsRate", "taxTreatment",
      "paymentTerms", "freightTerms", "deliveryTerms", "currency", "buyer", "department", "specialInstructions"
    ];
    const sComm = selectedVendor.commercial || {};
    const pComm = pristineVendor.commercial || {};
    for (const cf of commFields) {
      if ((sComm as any)[cf] !== (pComm as any)[cf]) return true;
    }
    return false;
  }, [isEditing, selectedVendor, pristineVendor]);

  // Window BeforeUnload Guard
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const handleSelectVendor = useCallback((id: string) => {
    if (isDirty) {
      setConfirmDiscardModal({ targetVendorId: id });
      return;
    }
    failedVendorIdsRef.current.delete(id);
    setSelectedVendorId(id);
  }, [isDirty]);

  // New Vendor Form State
  const [newForm, setNewForm] = useState({
    code: "",
    legalName: "",
    tradeName: "",
    gstin: "",
    pan: "",
    mobile: "",
    email: "",
    city: "",
    state: "",
    pincode: "",
    supplierType: "DISTRIBUTOR",
    paymentTermsDays: 120,
  });

  const [resolvingNewVendorPin, setResolvingNewVendorPin] = useState(false);
  const [newVendorPinFeedback, setNewVendorPinFeedback] = useState<string | null>(null);

  const handleNewVendorPincodeChange = async (pinValue: string) => {
    const clean = pinValue.replace(/\D/g, "").slice(0, 6);
    setNewForm((prev) => ({ ...prev, pincode: clean }));

    if (clean.length < 6) {
      setNewVendorPinFeedback(null);
      return;
    }

    setResolvingNewVendorPin(true);
    setNewVendorPinFeedback(null);
    try {
      const res = await apiFetchV1<any>(`/control/reference/postal-codes/${clean}`);
      if (res && res.city) {
        setNewForm((prev) => ({
          ...prev,
          city: res.city,
          state: res.state_name || res.state_code || prev.state,
        }));
        setNewVendorPinFeedback(
          `✓ ${res.city}, ${res.state_name || res.state_code}${res.gst_state_code ? ` (GST: ${res.gst_state_code})` : ""}${res.locality ? ` • ${res.locality}` : ""}`
        );
      } else {
        setNewVendorPinFeedback("PIN not found in postal registry");
      }
    } catch {
      setNewVendorPinFeedback(null);
    } finally {
      setResolvingNewVendorPin(false);
    }
  };

  const availableVendorCodeOptions = useMemo(() => {
    const assignedCodes = new Set(vendors.map((vendor) => vendor.code.trim().toUpperCase()).filter(Boolean));
    return vendorCodeOptions.filter((option) => !assignedCodes.has(option.code.toUpperCase()));
  }, [vendorCodeOptions, vendors]);

  const handleAutoGenerateCode = useCallback(() => {
    const existing = new Set(vendors.map((v) => v.code.trim().toUpperCase()));
    if (availableVendorCodeOptions.length > 0) {
      setNewForm((prev) => ({ ...prev, code: availableVendorCodeOptions[0].code }));
      return;
    }
    const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const c1 of chars) {
      for (const c2 of chars) {
        for (const c3 of chars) {
          const candidate = `V-${c1}${c2}${c3}`;
          if (!existing.has(candidate)) {
            setNewForm((prev) => ({ ...prev, code: candidate }));
            return;
          }
        }
      }
    }
  }, [availableVendorCodeOptions, vendors]);

  useEffect(() => {
    let isMounted = true;
    apiFetchV1("/masters/lookup/vendor_code/values?activeOnly=true")
      .then((values) => {
        if (!isMounted || !Array.isArray(values)) return;
        setVendorCodeOptions(values.map((value: any) => ({
          code: String(value.code || "").trim(),
          name: String(value.name || value.code || "").trim()
        })).filter((value) => value.code));
      })
      .catch(() => {
        if (isMounted) setVendorCodeOptions([]);
      });
    return () => { isMounted = false; };
  }, []);

  // Load Vendor Directory
  const loadVendors = useCallback(async (targetStatus?: string) => {
    setLoading(true);
    try {
      const activeFilter = targetStatus !== undefined ? targetStatus : statusFilter;
      const queryParam = activeFilter && activeFilter !== "ACTIVE_ONLY" ? `?status=${encodeURIComponent(activeFilter)}` : "";
      const res = await apiFetchV1(`/purchase/vendors/${queryParam}`);
      const rawList = Array.isArray(res) ? res : [];
      const list = rawList.map(normalizeVendorSummary);
      setVendors(list);
      setSelectedVendorId((currentId) => {
        if (list.length === 0) return null;
        if (!currentId || !list.some((v) => v.id === currentId)) {
          return list[0].id;
        }
        return currentId;
      });
    } catch (err: any) {
      notify("Failed to Load", err?.message || "Could not retrieve vendor directory.", "error");
    } finally {
      setLoading(false);
    }
  }, [notify, statusFilter]);

  useEffect(() => {
    loadVendors();
  }, [loadVendors]);

  // Load Selected Vendor Detail
  useEffect(() => {
    if (!selectedVendorId) {
      setSelectedVendor(null);
      lastFetchedVendorIdRef.current = null;
      return;
    }
    // Prevent refetching if already failed or currently loaded
    if (failedVendorIdsRef.current.has(selectedVendorId)) {
      return;
    }

    let isCancelled = false;
    const fetchDetail = async () => {
      setDetailLoading(true);
      try {
        const detail = await apiFetchV1(`/purchase/vendors/${selectedVendorId}`);
        const norm = normalizeVendorDetail(detail);
        lastFetchedVendorIdRef.current = selectedVendorId;
        setSelectedVendor(norm);
        setPristineVendor(norm);
        setIsEditing(false);
      } catch (err: any) {
        if (isCancelled) return;
        failedVendorIdsRef.current.add(selectedVendorId);
        setSelectedVendor(null);
        notify("Error", err?.message || "Failed to load vendor details.", "error");
        // Fallback: if selectedVendorId is 404/invalid, fallback to first available valid vendor
        setVendors((currentVendors) => {
          const fallback = currentVendors.find(
            (v) => v.id !== selectedVendorId && !failedVendorIdsRef.current.has(v.id)
          );
          if (fallback) {
            setSelectedVendorId(fallback.id);
          } else {
            setSelectedVendorId(null);
          }
          return currentVendors;
        });
      } finally {
        if (!isCancelled) {
          setDetailLoading(false);
        }
      }
    };
    fetchDetail();
    return () => {
      isCancelled = true;
    };
  }, [selectedVendorId, notify]);

  // Handle Local Field Change
  const handleFieldChange = (field: string, value: any) => {
    if (!selectedVendor) return;
    if (field.startsWith("commercial.")) {
      const sub = field.split(".")[1];
      setSelectedVendor({
        ...selectedVendor,
        commercial: { ...selectedVendor.commercial, [sub]: value },
      });
    } else {
      setSelectedVendor({
        ...selectedVendor,
        [field]: value,
      });
    }
  };

  // Save Updates
  // ── Vendor Status Change (Archive / Block / Restore) ──────────────────────
  const handleStatusChange = async (newStatus: "ARCHIVED" | "BLOCKED" | "ACTIVE") => {
    if (!selectedVendor) return;
    setSaving(true);
    try {
      const updated = await apiFetchV1(`/purchase/vendors/${selectedVendor.id}`, {
        method: "PUT",
        body: JSON.stringify({ status: newStatus }),
      });
      const norm = normalizeVendorDetail(updated);
      setSelectedVendor(norm);
      loadVendors();
      const labelMap = { ARCHIVED: "Archived", BLOCKED: "Blocked", ACTIVE: "Restored to Active" };
      notify("Status Updated", `${norm.legalName} has been ${labelMap[newStatus]}.`, "success");
    } catch (err: any) {
      notify("Status Change Failed", err?.message || "Could not update vendor status.", "error");
    } finally {
      setSaving(false);
      setShowStatusModal(false);
      setPendingStatus(null);
    }
  };

  const handleSave = async () => {
    if (!selectedVendor) return;
    setSaving(true);
    try {
      const payload = {
        legalName: selectedVendor.legalName,
        tradeName: selectedVendor.tradeName,
        gstin: selectedVendor.gstin,
        pan: selectedVendor.pan,
        email: selectedVendor.email,
        mobile: selectedVendor.mobile,
        phone: selectedVendor.phone,
        status: selectedVendor.status,
        addressLine1: selectedVendor.addressLine1,
        city: selectedVendor.city,
        state: selectedVendor.state,
        pincode: selectedVendor.pincode,
        commercial: selectedVendor.commercial,
        addresses: selectedVendor.addresses,
        contacts: selectedVendor.contacts,
        bankAccounts: selectedVendor.bankAccounts,
      };

      const updated = await apiFetchV1(`/purchase/vendors/${selectedVendor.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });

      const normUpdated = normalizeVendorDetail(updated);
      setSelectedVendor(normUpdated);
      setPristineVendor(normUpdated);
      setIsEditing(false);
      notify("Vendor Updated", `Successfully saved changes for ${normUpdated.legalName}.`, "success");
      failedVendorIdsRef.current.delete(normUpdated.id);
      loadVendors();
    } catch (err: any) {
      notify("Save Error", err?.message || "Failed to update vendor.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    if (pristineVendor) {
      setSelectedVendor(pristineVendor);
    }
    setIsEditing(false);
  };

  // Rapid Vendor Creation
  const handleCreateVendor = async () => {
    if (!newForm.code.trim() || !newForm.legalName.trim()) {
      notify("Required Field", "Select a Vendor Code from System Lookups and enter a legal vendor name.", "error");
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetchV1("/purchase/vendors/", {
        method: "POST",
        body: JSON.stringify({
          code: newForm.code.trim().toUpperCase(),
          legal_name: newForm.legalName,
          trade_name: newForm.tradeName || newForm.legalName,
          gstin: newForm.gstin || null,
          pan: newForm.pan || null,
          mobile: newForm.mobile || null,
          email: newForm.email || null,
          city: newForm.city || null,
          state: newForm.state || null,
          pincode: newForm.pincode || null,
          commercial: {
            supplier_type: newForm.supplierType,
            payment_terms_days: Number(newForm.paymentTermsDays) || 120,
          },
        }),
      });

      const normCreated = normalizeVendorDetail(created);
      notify("Vendor Created", `Added ${normCreated.legalName} to Universal Party Master.`, "success");
      setShowNewModal(false);
      setNewVendorPinFeedback(null);
      setNewForm({
        code: "",
        legalName: "",
        tradeName: "",
        gstin: "",
        pan: "",
        mobile: "",
        email: "",
        city: "",
        state: "",
        pincode: "",
        supplierType: "DISTRIBUTOR",
        paymentTermsDays: 120,
      });
      failedVendorIdsRef.current.delete(normCreated.id);
      await loadVendors();
      setSelectedVendorId(normCreated.id);
    } catch (err: any) {
      notify("Creation Failed", err?.message || "Could not create vendor.", "error");
    } finally {
      setSaving(false);
    }
  };

  const statusCounts = useMemo(() => {
    return {
      all: vendors.length,
      active: vendors.filter((v) => v.status === "ACTIVE").length,
      archived: vendors.filter((v) => v.status === "ARCHIVED").length,
      merged: vendors.filter((v) => v.status === "MERGED").length,
      blocked: vendors.filter((v) => v.status === "BLOCKED").length,
    };
  }, [vendors]);

  const matchingArchivedOrMerged = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q || statusFilter !== "ACTIVE_ONLY") return [];
    return vendors.filter((v) => {
      if (v.status !== "ARCHIVED" && v.status !== "MERGED") return false;
      return (
        v.legalName?.toLowerCase().includes(q) ||
        v.code?.toLowerCase().includes(q) ||
        v.gstin?.toLowerCase().includes(q) ||
        v.mobile?.toLowerCase().includes(q) ||
        v.city?.toLowerCase().includes(q)
      );
    });
  }, [vendors, searchQuery, statusFilter]);

  const filteredVendors = vendors.filter((v) => {
    if (statusFilter === "ACTIVE_ONLY" && (v.status === "ARCHIVED" || v.status === "MERGED")) {
      return false;
    }
    if (statusFilter !== "ACTIVE_ONLY" && statusFilter !== "ALL" && v.status !== statusFilter) {
      return false;
    }
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      v.legalName?.toLowerCase().includes(q) ||
      v.code?.toLowerCase().includes(q) ||
      v.gstin?.toLowerCase().includes(q) ||
      v.mobile?.toLowerCase().includes(q) ||
      v.city?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-col md:flex-row h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans">
      {/* ─────────────────── LEFT: VENDOR DIRECTORY LIST ─────────────────── */}
      {showVendorDirectory ? (
      <aside aria-label="Vendor directory" className="w-full md:w-80 max-h-64 md:max-h-none border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/50 flex flex-col shrink-0">
        {/* Header & Search */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Building2 size={18} className="text-indigo-600 dark:text-indigo-400" />
              <span className="font-black text-sm text-slate-900 dark:text-white tracking-tight">Vendors Directory</span>
            </div>
            <div className="flex items-center space-x-1.5">
              <button
                onClick={() => {
                  setPrintWithData(false);
                  setShowPrintModal(true);
                }}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold transition flex items-center space-x-1"
                title="Print Blank Vendor KYC Onboarding Form"
              >
                <Printer size={13} className="text-indigo-600 dark:text-indigo-400" />
                <span className="hidden sm:inline text-[11px]">Blank Form</span>
              </button>
              <button
                onClick={() => setShowNewModal(true)}
                className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow flex items-center space-x-1"
              >
                <Plus size={14} />
                <span>New</span>
              </button>
            </div>
          </div>

          <div className="relative">
            <Search size={14} className="text-slate-400 dark:text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Search vendor directory"
              placeholder="Search vendor, code, GSTIN..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
            />
          </div>

          {/* Quick Status Filter Pills */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-[10px] no-scrollbar">
            <button
              type="button"
              onClick={() => { setStatusFilter("ACTIVE_ONLY"); loadVendors("ACTIVE_ONLY"); }}
              className={`px-2 py-0.5 rounded-full font-semibold transition shrink-0 ${
                statusFilter === "ACTIVE_ONLY"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              Active ({statusCounts.active})
            </button>
            <button
              type="button"
              onClick={() => { setStatusFilter("ALL"); loadVendors("ALL"); }}
              className={`px-2 py-0.5 rounded-full font-semibold transition shrink-0 ${
                statusFilter === "ALL"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              All ({statusCounts.all})
            </button>
            <button
              type="button"
              onClick={() => { setStatusFilter("ARCHIVED"); loadVendors("ARCHIVED"); }}
              className={`px-2 py-0.5 rounded-full font-semibold transition shrink-0 ${
                statusFilter === "ARCHIVED"
                  ? "bg-slate-700 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              Archived ({statusCounts.archived})
            </button>
            <button
              type="button"
              onClick={() => { setStatusFilter("MERGED"); loadVendors("MERGED"); }}
              className={`px-2 py-0.5 rounded-full font-semibold transition shrink-0 ${
                statusFilter === "MERGED"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              Merged ({statusCounts.merged})
            </button>
          </div>

          <div className="flex items-center space-x-1.5">
            <Filter size={12} className="text-slate-400 dark:text-slate-500 shrink-0" />
            <select
              value={statusFilter}
              onChange={(e) => {
                const val = e.target.value;
                setStatusFilter(val);
                loadVendors(val);
              }}
              className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500"
              title="Filter directory by vendor status"
            >
              <option value="ACTIVE_ONLY">Active / Operational (Default)</option>
              <option value="ALL">All Statuses (Incl. Archived/Merged)</option>
              <option value="ARCHIVED">Archived Only</option>
              <option value="MERGED">Merged Only</option>
              <option value="INACTIVE">Inactive Only</option>
              <option value="BLOCKED">Blocked Only</option>
              <option value="ON_HOLD">On Hold Only</option>
              <option value="PENDING_VERIFICATION">Pending Verification Only</option>
            </select>
          </div>
        </div>

        {/* Directory Items List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/40">
          {loading ? (
            <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500">Loading directory...</div>
          ) : filteredVendors.length === 0 ? (
            <div className="p-4 space-y-3">
              <div className="text-center text-xs text-slate-400 dark:text-slate-500">
                {searchQuery ? `No active vendors match "${searchQuery}".` : "No vendors found."}
              </div>
              {matchingArchivedOrMerged.length > 0 && (
                <div className="p-3 rounded-xl border border-amber-300/80 bg-amber-50 dark:border-amber-600/30 dark:bg-amber-950/40 text-xs">
                  <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-bold mb-1">
                    <AlertCircle size={14} className="shrink-0" />
                    <span>Archived Records Match</span>
                  </div>
                  <p className="text-[11px] text-amber-700 dark:text-amber-400 mb-2.5">
                    Found <strong>{matchingArchivedOrMerged.length}</strong> vendor(s) matching &quot;{searchQuery}&quot; in Archived or Merged records.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("ALL");
                      loadVendors("ALL");
                    }}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-[11px] transition shadow-xs flex items-center justify-center gap-1.5"
                  >
                    <Archive size={12} />
                    <span>Switch to All Statuses ({statusCounts.all})</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            filteredVendors.map((v) => {
              const isSelected = v.id === selectedVendorId;
              const statusChip = STATUS_CHIPS[v.status as VendorStatus] || STATUS_CHIPS.ACTIVE;
              return (
                <div
                  key={v.id}
                  onClick={() => handleSelectVendor(v.id)}
                  className={`p-3.5 cursor-pointer transition flex flex-col space-y-1.5 ${
                    isSelected ? "bg-indigo-50/80 dark:bg-indigo-600/10 border-l-4 border-indigo-600" : "hover:bg-slate-50 dark:hover:bg-slate-800/30"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs text-slate-900 dark:text-white truncate max-w-[170px]">
                      {v.legalName}
                    </span>
                    <span className={`text-[9px] px-1.5 py-0.2 rounded border font-mono ${statusChip.bg} ${statusChip.text} ${statusChip.border}`}>
                      {v.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{v.code}</span>
                    <span className={`font-mono font-bold ${v.outstanding > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                      ₹{v.outstanding.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
                    </span>
                  </div>

                  {v.city && (
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 flex items-center space-x-1">
                      <MapPin size={10} />
                      <span>{v.city}{v.state ? `, ${v.state}` : ""}</span>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
      ) : null}

      {/* ─────────────────── RIGHT: VENDOR 360 WORKSPACE ─────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {selectedVendor ? (
          <>
            {/* Top Command Toolbar */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-900/40 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-black text-lg">
                  {selectedVendor.legalName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h2 className="text-lg font-black text-slate-900 dark:text-white">{selectedVendor.legalName}</h2>
                    <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-500/20">
                      {selectedVendor.code}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded border font-bold ${STATUS_CHIPS[selectedVendor.status as VendorStatus]?.bg} ${STATUS_CHIPS[selectedVendor.status as VendorStatus]?.text} ${STATUS_CHIPS[selectedVendor.status as VendorStatus]?.border}`}>
                      {selectedVendor.status}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${CLASSIFICATION_CHIPS[selectedVendor.commercial?.commercialClassification as CommercialClassification]?.bg} ${CLASSIFICATION_CHIPS[selectedVendor.commercial?.commercialClassification as CommercialClassification]?.border || ""}`}>
                      {selectedVendor.commercial?.commercialClassification}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center space-x-2">
                    <span>{selectedVendor.tradeName || selectedVendor.legalName}</span>
                    <span>•</span>
                    <span className="font-mono">{selectedVendor.gstin || "No GSTIN"}</span>
                    <span>•</span>
                    <span className="font-mono">PAN: {selectedVendor.pan || "N/A"}</span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setShowVendorDirectory((prev) => !prev)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center space-x-1.5 transition shadow-xs"
                  title={showVendorDirectory ? "Hide vendor directory" : "Show vendor directory"}
                >
                  <FileText size={14} className="text-indigo-600 dark:text-indigo-400" />
                  <span>{showVendorDirectory ? "Hide Directory" : "Show Directory"}</span>
                </button>
                {/* Print Form Dropdown Menu */}
                <div className="relative">
                  <button
                    onClick={() => setShowPrintDropdown(!showPrintDropdown)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center space-x-1.5 transition shadow-xs"
                    title="Print Vendor Form (With or Without Data)"
                  >
                    <Printer size={14} className="text-indigo-600 dark:text-indigo-400" />
                    <span>Print Form</span>
                    <ChevronDown size={12} className="text-slate-400" />
                  </button>

                  {showPrintDropdown && (
                    <div 
                      className="absolute right-0 mt-1.5 w-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-50 text-xs divide-y divide-slate-100 dark:divide-slate-800"
                      onMouseLeave={() => setShowPrintDropdown(false)}
                    >
                      <button
                        onClick={() => {
                          setShowPrintDropdown(false);
                          setPrintWithData(true);
                          setShowPrintModal(true);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50 dark:hover:bg-indigo-600/20 flex items-start space-x-2.5 text-slate-700 dark:text-slate-200 transition"
                      >
                        <FileText size={15} className="text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white flex items-center space-x-1.5">
                            <span>Print with Data</span>
                            <span className="text-[9px] bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.2 rounded font-mono font-bold border border-indigo-200 dark:border-indigo-500/30">Dossier</span>
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Full KYC profile with statutory, banking & contact details for {selectedVendor.code}
                          </div>
                        </div>
                      </button>

                      <button
                        onClick={() => {
                          setShowPrintDropdown(false);
                          setPrintWithData(false);
                          setShowPrintModal(true);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50 dark:hover:bg-indigo-600/20 flex items-start space-x-2.5 text-slate-700 dark:text-slate-200 transition"
                      >
                        <FileSpreadsheet size={15} className="text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white flex items-center space-x-1.5">
                            <span>Print without Data</span>
                            <span className="text-[9px] bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.2 rounded font-mono font-bold border border-emerald-200 dark:border-emerald-500/30">Blank KYC</span>
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Clean blank vendor registration form for offline onboarding & physical submission
                          </div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                {/* Archive / Block / Restore Actions */}
                {selectedVendor.status === "ACTIVE" && (
                  <>
                    <button
                      onClick={() => { setPendingStatus("ARCHIVED"); setShowStatusModal(true); }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400 text-xs font-semibold flex items-center space-x-1.5 transition shadow-xs"
                      title="Archive this vendor — hides from active lookups"
                    >
                      <Archive size={13} />
                      <span>Archive</span>
                    </button>
                    <button
                      onClick={() => { setPendingStatus("BLOCKED"); setShowStatusModal(true); }}
                      className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-700/50 bg-red-50 dark:bg-red-950/20 hover:bg-red-100 dark:hover:bg-red-900/30 text-red-700 dark:text-red-400 text-xs font-semibold flex items-center space-x-1.5 transition shadow-xs"
                      title="Block this vendor — prevents all procurement"
                    >
                      <Ban size={13} />
                      <span>Block</span>
                    </button>
                  </>
                )}
                {(selectedVendor.status === "ARCHIVED" || selectedVendor.status === "BLOCKED") && (
                  <button
                    onClick={() => { setPendingStatus("ACTIVE"); setShowStatusModal(true); }}
                    className="px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-700/50 bg-emerald-50 dark:bg-emerald-950/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-xs font-semibold flex items-center space-x-1.5 transition shadow-xs"
                    title="Restore vendor to active status"
                  >
                    <ArchiveRestore size={13} />
                    <span>Restore</span>
                  </button>
                )}

                <button
                  onClick={() => setShowMergeModal(true)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center space-x-1.5 transition shadow-xs"
                >
                  <GitMerge size={14} />
                  <span>Merge Entity</span>
                </button>

                {isEditing ? (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                      <span className="h-2 w-2 rounded-full bg-amber-500 animate-ping" />
                      Edit Mode Active
                    </span>
                    <button
                      onClick={handleCancelEdit}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSave}
                      disabled={saving}
                      className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow flex items-center space-x-1.5"
                    >
                      <Save size={14} />
                      <span>{saving ? "Saving..." : "Save Changes"}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      <Lock size={12} className="text-slate-500" />
                      View Mode (Read-Only)
                    </span>
                    <button
                      onClick={() => setIsEditing(true)}
                      className="px-4 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-600/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 hover:bg-indigo-100 dark:hover:bg-indigo-600/30 text-xs font-semibold"
                    >
                      Edit Vendor
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Archived / Merged Status Notice Banner */}
            {(selectedVendor.status === "ARCHIVED" || selectedVendor.status === "MERGED") && (
              <div className={`px-5 py-2.5 border-b flex items-center justify-between text-xs font-medium ${
                selectedVendor.status === "ARCHIVED"
                  ? "bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  : "bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800/50 text-purple-800 dark:text-purple-300"
              }`}>
                <div className="flex items-center space-x-2">
                  <AlertCircle size={15} className={selectedVendor.status === "ARCHIVED" ? "text-slate-500" : "text-purple-600 dark:text-purple-400"} />
                  <span>
                    <strong>Notice:</strong> This vendor is currently <strong>{selectedVendor.status}</strong>.
                    {selectedVendor.status === "ARCHIVED" && " It is hidden from standard procurement workflows and active lookups."}
                    {selectedVendor.status === "MERGED" && selectedVendor.mergedIntoPartyId && ` Merged into party ID ${selectedVendor.mergedIntoPartyId}.`}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/80 dark:bg-slate-900/60 border border-current">
                  READ-ONLY HISTORICAL RECORD
                </span>
              </div>
            )}

            {/* Vendor Detail Navigation Bar */}
            <div role="tablist" aria-label="Vendor workspace sections" className="flex items-center space-x-1 px-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/20 overflow-x-auto text-xs font-semibold">
              {[
                { id: "overview", label: "Overview", icon: <Building2 size={13} /> },
                { id: "identity", label: "Statutory & Tax", icon: <ShieldCheck size={13} /> },
                { id: "addresses", label: "Addresses & Godowns", icon: <MapPin size={13} /> },
                { id: "contacts", label: "Key Contacts", icon: <Users size={13} /> },
                { id: "commercial", label: "Commercial Terms", icon: <Clock size={13} /> },
                { id: "banking", label: "Disbursement Banks", icon: <CreditCard size={13} /> },
                { id: "articles", label: "Article / Style", icon: <Package size={13} /> },
                { id: "procurement", label: "Purchase Orders", icon: <Package size={13} /> },
                { id: "payables", label: "Payables & Aging", icon: <DollarSign size={13} /> },
                { id: "scorecard", label: "SLA & Scorecard", icon: <Award size={13} /> },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id as TabKey)}
                  className={`py-3 px-3.5 flex items-center space-x-1.5 border-b-2 transition whitespace-nowrap ${
                    activeTab === tab.id
                      ? "border-indigo-600 text-indigo-600 dark:text-indigo-400 font-bold"
                      : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Tab Body Viewport */}
            <div className="flex-1 overflow-y-auto p-6 bg-slate-50/50 dark:bg-transparent">
              {detailLoading ? (
                <div className="p-12 text-center text-xs text-slate-400 dark:text-slate-500">Refreshing vendor details...</div>
              ) : (
                <>
                  {activeTab === "overview" && (
                    <VendorOverviewTab
                      vendor={selectedVendor}
                      onNavigateTab={(tab) => setActiveTab(tab as TabKey)}
                    />
                  )}
                  {activeTab === "articles" && (
                    <VendorArticleStyleTab
                      vendor={selectedVendor}
                      isEditing={isEditing}
                      onNotification={notify}
                    />
                  )}
                  {activeTab === "identity" && (
                    <VendorIdentityTab
                      vendor={selectedVendor}
                      onChange={handleFieldChange}
                      isEditing={isEditing}
                    />
                  )}
                  {activeTab === "addresses" && (
                    <VendorAddressTab
                      vendor={selectedVendor}
                      onUpdateAddresses={(addrs) => {
                        setSelectedVendor((prev) => prev ? { ...prev, addresses: addrs } : null);
                        setPristineVendor((prev) => prev ? { ...prev, addresses: addrs } : null);
                      }}
                      isEditing={isEditing}
                      onNotification={notify}
                    />
                  )}
                  {activeTab === "contacts" && (
                    <VendorContactTab
                      vendor={selectedVendor}
                      onUpdateContacts={(cnts) => {
                        setSelectedVendor((prev) => prev ? { ...prev, contacts: cnts } : null);
                        setPristineVendor((prev) => prev ? { ...prev, contacts: cnts } : null);
                      }}
                      isEditing={isEditing}
                      onNotification={notify}
                    />
                  )}
                  {activeTab === "commercial" && (
                    <VendorCommercialTab
                      vendor={selectedVendor}
                      onChangeCommercial={(f, v) => handleFieldChange(`commercial.${f}`, v)}
                      isEditing={isEditing}
                    />
                  )}
                  {activeTab === "banking" && (
                    <VendorBankingTab
                      vendor={selectedVendor}
                      onUpdateBanks={(banks) => {
                        setSelectedVendor((prev) => prev ? { ...prev, bankAccounts: banks } : null);
                        setPristineVendor((prev) => prev ? { ...prev, bankAccounts: banks } : null);
                      }}
                      isEditing={isEditing}
                      onNotification={notify}
                    />
                  )}
                  {activeTab === "procurement" && (
                    <VendorProcurementTab vendor={selectedVendor} />
                  )}
                  {activeTab === "payables" && (
                    <VendorPayablesTab vendor={selectedVendor} />
                  )}
                  {activeTab === "scorecard" && (
                    <VendorScorecardTab vendor={selectedVendor} />
                  )}
                </>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-slate-400 dark:text-slate-500 text-xs">
            Select a vendor from the directory or create a new vendor.
          </div>
        )}
      </div>

      {/* Archive / Block / Restore Confirmation Modal */}
      {showStatusModal && selectedVendor && pendingStatus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md mx-4 p-6 space-y-5">
            <div className="flex items-start space-x-4">
              <div className={`p-2.5 rounded-xl shrink-0 ${
                pendingStatus === "BLOCKED" ? "bg-red-100 dark:bg-red-950/40" :
                pendingStatus === "ARCHIVED" ? "bg-slate-100 dark:bg-slate-800" :
                "bg-emerald-100 dark:bg-emerald-950/40"
              }`}>
                {pendingStatus === "BLOCKED" && <Ban size={20} className="text-red-600 dark:text-red-400" />}
                {pendingStatus === "ARCHIVED" && <Archive size={20} className="text-slate-600 dark:text-slate-400" />}
                {pendingStatus === "ACTIVE" && <ArchiveRestore size={20} className="text-emerald-600 dark:text-emerald-400" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {pendingStatus === "BLOCKED" && "Block this Vendor?"}
                  {pendingStatus === "ARCHIVED" && "Archive this Vendor?"}
                  {pendingStatus === "ACTIVE" && "Restore this Vendor?"}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {pendingStatus === "BLOCKED" && `Blocking ${selectedVendor.legalName} will prevent any new purchase orders from being raised against this vendor. Existing POs and payments are unaffected.`}
                  {pendingStatus === "ARCHIVED" && `Archiving ${selectedVendor.legalName} will hide them from active procurement lookups. The vendor record and all historical data will be preserved and can be restored at any time.`}
                  {pendingStatus === "ACTIVE" && `Restoring ${selectedVendor.legalName} will re-activate them in all procurement workflows and active vendor lookups.`}
                </p>
              </div>
            </div>
            {pendingStatus !== "ACTIVE" && (
              <div className="flex items-start space-x-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-700/40 text-xs text-amber-800 dark:text-amber-300">
                <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                <span>This action will be logged in the vendor audit trail and can be reviewed at any time.</span>
              </div>
            )}
            <div className="flex items-center justify-end space-x-3 pt-1">
              <button
                onClick={() => { setShowStatusModal(false); setPendingStatus(null); }}
                disabled={saving}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={() => handleStatusChange(pendingStatus)}
                disabled={saving}
                className={`px-4 py-2 rounded-lg text-white text-xs font-semibold shadow disabled:opacity-50 flex items-center space-x-1.5 ${
                  pendingStatus === "BLOCKED" ? "bg-red-600 hover:bg-red-500" :
                  pendingStatus === "ARCHIVED" ? "bg-slate-600 hover:bg-slate-500" :
                  "bg-emerald-600 hover:bg-emerald-500"
                }`}
              >
                {saving ? (
                  <span>Updating...</span>
                ) : (
                  <>
                    {pendingStatus === "BLOCKED" && <><Ban size={13} /><span>Yes, Block Vendor</span></>}
                    {pendingStatus === "ARCHIVED" && <><Archive size={13} /><span>Yes, Archive Vendor</span></>}
                    {pendingStatus === "ACTIVE" && <><ArchiveRestore size={13} /><span>Yes, Restore Vendor</span></>}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Modal */}
      {showMergeModal && selectedVendor && (

        <VendorMergeModal
          currentVendorId={selectedVendor.id}
          vendorsList={vendors}
          isOpen={showMergeModal}
          onClose={() => setShowMergeModal(false)}
          onMergedSuccess={() => {
            loadVendors();
            setSelectedVendorId(selectedVendor.id);
          }}
          onNotification={notify}
        />
      )}

      {/* Universal Vendor Print & Export Modal */}
      <VendorPrintModal
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        vendor={selectedVendor}
        initialWithData={printWithData}
      />

      {/* Rapid Onboarding Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 dark:bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center space-x-2">
              <Building2 className="text-indigo-600 dark:text-indigo-400" size={18} />
              <span>Rapid Vendor Onboarding (Universal Party)</span>
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-slate-700 dark:text-slate-400">Vendor Code *</label>
                  <button
                    type="button"
                    onClick={handleAutoGenerateCode}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 underline"
                  >
                    Auto-Generate
                  </button>
                </div>
                <div className="flex items-center space-x-2">
                  <input
                    type="text"
                    placeholder="e.g. V-001 or V-TATTLY"
                    value={newForm.code}
                    onChange={(e) => setNewForm({ ...newForm, code: e.target.value.toUpperCase() })}
                    className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono uppercase focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                  {availableVendorCodeOptions.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) {
                          setNewForm({ ...newForm, code: e.target.value });
                        }
                      }}
                      className="w-36 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-2 text-slate-700 dark:text-slate-300 text-xs focus:outline-none"
                    >
                      <option value="">Available ({availableVendorCodeOptions.length})</option>
                      {availableVendorCodeOptions.map((option) => (
                        <option key={option.code} value={option.code}>
                          {option.code}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  Custom code, auto-generated, or selected from Master Registry. Auto-synchronized into System Lookups.
                </p>
              </div>
              <div>
                <label className="block text-slate-700 dark:text-slate-400 mb-1">Legal Company Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Acme Textile Mills Pvt Ltd"
                  value={newForm.legalName}
                  onChange={(e) => setNewForm({ ...newForm, legalName: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-slate-700 dark:text-slate-400 mb-1">Trade / Display Name</label>
                <input
                  type="text"
                  placeholder="e.g. Acme Fabrics"
                  value={newForm.tradeName}
                  onChange={(e) => setNewForm({ ...newForm, tradeName: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">GSTIN Number</label>
                  <input
                    type="text"
                    maxLength={15}
                    placeholder="27AABCA1234A1Z5"
                    value={newForm.gstin}
                    onChange={(e) => setNewForm({ ...newForm, gstin: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono uppercase focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">PAN Number</label>
                  <input
                    type="text"
                    maxLength={10}
                    placeholder="AABCA1234A"
                    value={newForm.pan}
                    onChange={(e) => setNewForm({ ...newForm, pan: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono uppercase focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">Contact Mobile</label>
                  <input
                    type="text"
                    placeholder="10-digit mobile"
                    value={newForm.mobile}
                    onChange={(e) => setNewForm({ ...newForm, mobile: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">Email Address</label>
                  <input
                    type="email"
                    placeholder="accounts@acmefabrics.com"
                    value={newForm.email}
                    onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">Postal PIN</label>
                  <div className="relative">
                    <input
                      type="text"
                      maxLength={6}
                      placeholder="e.g. 400001"
                      value={newForm.pincode}
                      onChange={(e) => handleNewVendorPincodeChange(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 pr-8 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                    />
                    {resolvingNewVendorPin && (
                      <Loader2 size={14} className="absolute right-2.5 top-2.5 animate-spin text-indigo-500" />
                    )}
                  </div>
                </div>
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">City</label>
                  <input
                    type="text"
                    placeholder="e.g. Mumbai"
                    value={newForm.city}
                    onChange={(e) => setNewForm({ ...newForm, city: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 dark:text-slate-400 mb-1">State</label>
                  <input
                    type="text"
                    placeholder="e.g. Maharashtra"
                    value={newForm.state}
                    onChange={(e) => setNewForm({ ...newForm, state: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                  />
                </div>
              </div>
              {newVendorPinFeedback && (
                <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  {newVendorPinFeedback}
                </div>
              )}

              <div>
                <label className="block text-slate-700 dark:text-slate-400 mb-1">Payment Terms (Days)</label>
                <input
                  type="number"
                  value={newForm.paymentTermsDays}
                  onChange={(e) => setNewForm({ ...newForm, paymentTermsDays: parseInt(e.target.value) || 120 })}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800"
                />
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setShowNewModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateVendor}
                disabled={saving || !newForm.code.trim() || !newForm.legalName.trim()}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Creating..." : "Create Vendor"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Floating Sticky Unsaved Changes Bar */}
      {isDirty && (
        <div className="fixed bottom-6 right-6 z-40 flex items-center gap-3 rounded-xl border border-amber-300/80 bg-amber-50/95 dark:border-amber-600/40 dark:bg-slate-900/95 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
          <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 animate-pulse" />
          <div>
            <div className="font-bold text-slate-900 dark:text-white">Unsaved Changes</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300">Pending edits for {selectedVendor?.legalName}</div>
          </div>
          <div className="flex items-center gap-2 ml-4">
            <button
              type="button"
              onClick={handleCancelEdit}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300 transition"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold shadow flex items-center gap-1.5 transition"
            >
              <Save size={13} />
              <span>{saving ? "Saving..." : "Save Changes"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Unsaved Changes Discard Confirmation Modal */}
      {confirmDiscardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-700/50 p-6 shadow-2xl">
            <div className="flex items-center space-x-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">Unsaved Changes Warning</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">You have unsaved edits on {selectedVendor?.legalName}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-6 leading-relaxed">
              Switching to another vendor right now will permanently discard your pending profile changes. Would you like to save your edits first, or discard them?
            </p>
            <div className="flex items-center justify-end space-x-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardModal(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = confirmDiscardModal.targetVendorId;
                  setConfirmDiscardModal(null);
                  if (pristineVendor) setSelectedVendor(pristineVendor);
                  setIsEditing(false);
                  failedVendorIdsRef.current.delete(targetId);
                  setSelectedVendorId(targetId);
                }}
                className="px-3.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300 text-xs font-semibold transition"
              >
                Discard & Switch
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = confirmDiscardModal.targetVendorId;
                  await handleSave();
                  setConfirmDiscardModal(null);
                  failedVendorIdsRef.current.delete(targetId);
                  setSelectedVendorId(targetId);
                }}
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow transition"
              >
                {saving ? "Saving..." : "Save & Switch"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const VendorMasterWs = withCapability(VendorMasterWsBase, {
  entity: "vendor",
  capability: "vendor.workspace",
  role: "CANONICAL",
  description: "Enterprise Vendor 360 Master Workspace",
  decisionId: "ADR-VEND-01",
});

export default VendorMasterWs;

