/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Catalogue — Duties & Taxes Studio (GST Slabs, HSN Rules, Purchase ITC & Revisions)
 * Capability    : @SmritiCapability("CATALOGUE", "GST_TAX_MAPPING")
 */

import React, { useMemo, useState, useEffect, useCallback } from "react";
import {
  Percent,
  Sparkles,
  Check,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Calculator,
  BookOpen,
  Receipt,
  CalendarClock,
  Plus,
  Trash2,
  Play,
  Layers,
} from "lucide-react";
import type { Product } from "../../types.ts";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import { PageHeader } from "../ui/PageHeader";
import { SubNavTabs } from "../ui/SubNavTabs";
import { FilterBar } from "../ui/FilterBar";

export type TaxStudioTabId = "mapping" | "masters" | "purchase" | "revisions";

export interface GstTaxMappingStudioProps {
  products?: Product[];
  initialTab?: TaxStudioTabId;
  onRefreshProducts?: () => Promise<void>;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

interface HsnPreset {
  hsn: string;
  description: string;
  slab: "0" | "5" | "12" | "18" | "28" | "40";
  cess: string;
  mode: "INCLUSIVE" | "EXCLUSIVE";
}

interface TaxSlabRow {
  id: string;
  tax_type: string;
  code: string;
  name: string;
  rate: number;
  cgst_rate: number;
  sgst_rate: number;
  igst_rate: number;
  description?: string | null;
  is_active: boolean;
}

interface HsnMasterRow {
  id: string;
  code: string;
  code_type: string;
  description: string;
  gst_rate: number;
  compensation_cess_rate: number;
  is_active: boolean;
}

interface HsnRuleRow {
  id: string;
  rule_name: string;
  category?: string | null;
  brand?: string | null;
  sub_class?: string | null;
  hsn_code: string;
  gst_rate: number;
  cess_rate: number;
  purchase_tax_rate: number;
  itc_eligibility: string;
  tax_inclusive: boolean;
  priority: number;
}

interface TaxRevisionRow {
  id: string;
  revision_code: string;
  title: string;
  target_scope: string;
  scope_value?: string | null;
  old_gst_rate?: number | null;
  new_gst_rate: number;
  new_cess_rate: number;
  new_purchase_tax_rate?: number | null;
  effective_date: string;
  applied_at?: string | null;
  applied_by?: string | null;
  status: "SCHEDULED" | "APPLIED" | "CANCELLED";
  affected_count: number;
}

const INDIAN_RETAIL_HSN_PRESETS: HsnPreset[] = [
  { hsn: "64029990", description: "Footwear — Rubber/Plastics Outer Sole (≤ ₹2,500 GST 2.0)", slab: "5", cess: "0", mode: "INCLUSIVE" },
  { hsn: "64039990", description: "Footwear — Leather Upper (> ₹2,500 / Standard)", slab: "18", cess: "0", mode: "INCLUSIVE" },
  { hsn: "64041190", description: "Sports Footwear / Sneakers (Canvas / Textile)", slab: "5", cess: "0", mode: "INCLUSIVE" },
  { hsn: "61091000", description: "Apparel — T-Shirts, Singlets & Knitted Cotton", slab: "5", cess: "0", mode: "INCLUSIVE" },
  { hsn: "62034200", description: "Apparel — Men's Trousers / Denim", slab: "18", cess: "0", mode: "INCLUSIVE" },
  { hsn: "42022210", description: "Handbags, Travel Bags & Leather Goods", slab: "18", cess: "0", mode: "INCLUSIVE" },
  { hsn: "996511", description: "SAC — Road Freight & Store Delivery Charges", slab: "5", cess: "0", mode: "EXCLUSIVE" },
  { hsn: "22021010", description: "Aerated / Luxury Beverage (28% + 12% Cess)", slab: "28", cess: "12", mode: "INCLUSIVE" },
];

const GST_SLABS = ["0", "5", "12", "18", "28", "40"] as const;

const ITC_OPTIONS = [
  { value: "ELIGIBLE", label: "Eligible Input Credit (100%)" },
  { value: "CAPITAL_GOODS", label: "Capital Goods ITC" },
  { value: "INELIGIBLE_17_5", label: "Blocked u/s 17(5)" },
  { value: "EXEMPT_RCM", label: "Exempt / Reverse Charge" },
] as const;

function itcLabel(code?: string): string {
  const norm = (code || "ELIGIBLE").toUpperCase();
  return ITC_OPTIONS.find((o) => o.value === norm)?.label || "Eligible Input Credit (100%)";
}

function resolveGstRate(p: Product): number {
  const raw =
    p.gst_percentage ??
    p.gstPercentage ??
    p.taxRate ??
    (p.attributes as any)?.gst_percentage ??
    (p.attributes as any)?.gst_rate ??
    0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

function resolveHsnCode(p: Product): string {
  const code = String(
    p.hsnCode ??
      p.hsn_code ??
      (p.attributes as any)?.hsn_code ??
      (p.attributes as any)?.hsn ??
      "",
  ).trim();
  return code === "0000" ? "" : code;
}

function resolveCessRate(p: Product): number {
  const raw = p.cess_rate ?? p.cessRate ?? (p.attributes as any)?.cess_rate ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

function resolveTaxInclusive(p: Product): boolean {
  const raw = p.tax_inclusive ?? p.taxInclusive ?? (p as any).is_tax_inclusive ?? (p.attributes as any)?.tax_inclusive;
  return raw === undefined || raw === null ? true : Boolean(raw);
}

function resolvePurchaseTaxRate(p: Product): number {
  const raw = p.purchase_tax_rate ?? p.purchaseTaxRate;
  if (raw !== undefined && raw !== null) {
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return resolveGstRate(p);
}

function resolveItcEligibility(p: Product): string {
  return String(p.itc_eligibility ?? p.itcEligibility ?? "ELIGIBLE").toUpperCase();
}

function resolveTaxExempt(p: Product): boolean {
  return Boolean(p.tax_exempt ?? p.taxExempt ?? false);
}

export const GstTaxMappingStudio: React.FC<GstTaxMappingStudioProps> = ({
  products = [],
  initialTab = "mapping",
  onRefreshProducts,
  onNotification,
}) => {
  const [activeTab, setActiveTab] = useState<TaxStudioTabId>(initialTab);
  const [searchQuery, setSearchQuery] = useState("");
  const [slabFilter, setSlabFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [brandFilter, setBrandFilter] = useState<string>("ALL");
  const [hsnFilter, setHsnFilter] = useState<"ALL" | "MISSING" | "MAPPED">("ALL");

  // Live GST + Cess Calculator & Quick-Assign Template
  const [simRate, setSimRate] = useState<string>("1000");
  const [simGst, setSimGst] = useState<string>("5");
  const [simCess, setSimCess] = useState<string>("0");
  const [simInclusive, setSimInclusive] = useState<boolean>(true);
  const [simHsn, setSimHsn] = useState<string>("64029990");

  // Inline row editor state
  const [editingSkuId, setEditingSkuId] = useState<string | null>(null);
  const [editHsn, setEditHsn] = useState<string>("");
  const [editGst, setEditGst] = useState<string>("5");
  const [editCess, setEditCess] = useState<string>("0");
  const [editPurchaseGst, setEditPurchaseGst] = useState<string>("5");
  const [editItc, setEditItc] = useState<string>("ELIGIBLE");
  const [editInclusive, setEditInclusive] = useState<boolean>(true);
  const [editExempt, setEditExempt] = useState<boolean>(false);
  const [isSavingRow, setIsSavingRow] = useState<boolean>(false);
  const [isBulkFixing, setIsBulkFixing] = useState<boolean>(false);

  // DB-backed Tax Governance state (Tabs 2, 3, 4)
  const [slabs, setSlabs] = useState<TaxSlabRow[]>([]);
  const [hsnMaster, setHsnMaster] = useState<HsnMasterRow[]>([]);
  const [hsnRules, setHsnRules] = useState<HsnRuleRow[]>([]);
  const [revisions, setRevisions] = useState<TaxRevisionRow[]>([]);
  const [loadingTaxMeta, setLoadingTaxMeta] = useState<boolean>(false);

  // New HSN/SAC master entry form
  const [newHsnCode, setNewHsnCode] = useState("");
  const [newHsnType, setNewHsnType] = useState<"HSN" | "SAC">("HSN");
  const [newHsnDesc, setNewHsnDesc] = useState("");
  const [newHsnGst, setNewHsnGst] = useState("5");
  const [newHsnCess, setNewHsnCess] = useState("0");

  // New Category/Brand -> HSN auto-assignment rule form
  const [ruleName, setRuleName] = useState("");
  const [ruleCategory, setRuleCategory] = useState("");
  const [ruleBrand, setRuleBrand] = useState("");
  const [ruleHsn, setRuleHsn] = useState("64029990");
  const [ruleGst, setRuleGst] = useState("5");
  const [ruleCess, setRuleCess] = useState("0");
  const [ruleItc, setRuleItc] = useState("ELIGIBLE");
  const [ruleOnlyMissing, setRuleOnlyMissing] = useState(true);

  // Purchase ITC batch update state (Tab 3)
  const [selectedSkuIds, setSelectedSkuIds] = useState<Record<string, boolean>>({});
  const [batchPurchaseGst, setBatchPurchaseGst] = useState("5");
  const [batchItc, setBatchItc] = useState("ELIGIBLE");
  const [batchExempt, setBatchExempt] = useState(false);

  // New Scheduled Tax Revision form (Tab 4)
  const [revTitle, setRevTitle] = useState("");
  const [revScope, setRevScope] = useState<"ALL_SKUS" | "CATEGORY" | "HSN_CODE" | "SKU">("CATEGORY");
  const [revScopeValue, setRevScopeValue] = useState("");
  const [revOldGst, setRevOldGst] = useState("");
  const [revNewGst, setRevNewGst] = useState("5");
  const [revNewCess, setRevNewCess] = useState("0");
  const [revDate, setRevDate] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadTaxGovernanceData = useCallback(async () => {
    setLoadingTaxMeta(true);
    try {
      const [slabRes, hsnRes, ruleRes, revRes] = await Promise.all([
        apiFetchV1("/tax-management/slabs").catch(() => []),
        apiFetchV1("/tax-management/hsn").catch(() => []),
        apiFetchV1("/tax-management/hsn-rules").catch(() => []),
        apiFetchV1("/tax-management/revisions").catch(() => []),
      ]);
      if (Array.isArray(slabRes)) setSlabs(slabRes);
      if (Array.isArray(hsnRes)) setHsnMaster(hsnRes);
      if (Array.isArray(ruleRes)) setHsnRules(ruleRes);
      if (Array.isArray(revRes)) setRevisions(revRes);
    } catch (err) {
      console.error("[GstTaxMappingStudio] tax metadata load failed:", err);
    } finally {
      setLoadingTaxMeta(false);
    }
  }, []);

  useEffect(() => {
    void loadTaxGovernanceData();
  }, [loadTaxGovernanceData]);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products],
  );
  const brands = useMemo(
    () => Array.from(new Set(products.map((p) => p.brand).filter(Boolean) as string[])).sort(),
    [products],
  );

  const stats = useMemo(() => {
    const counts: Record<string, number> = { "0": 0, "5": 0, "12": 0, "18": 0, "28": 0, "40": 0, missingHsn: 0, inclusive: 0, cessItems: 0, blockedItc: 0 };
    for (const p of products) {
      const gst = String(Math.round(resolveGstRate(p)));
      counts[gst] = (counts[gst] || 0) + 1;
      if (!resolveHsnCode(p)) counts.missingHsn += 1;
      if (resolveTaxInclusive(p)) counts.inclusive += 1;
      if (resolveCessRate(p) > 0) counts.cessItems += 1;
      if (resolveItcEligibility(p) !== "ELIGIBLE") counts.blockedItc += 1;
    }
    return counts;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const gst = resolveGstRate(p);
      const hsn = resolveHsnCode(p);
      if (slabFilter !== "ALL" && String(Math.round(gst)) !== slabFilter) return false;
      if (categoryFilter !== "ALL" && (p.category || "") !== categoryFilter) return false;
      if (brandFilter !== "ALL" && (p.brand || "") !== brandFilter) return false;
      if (hsnFilter === "MISSING" && hsn !== "") return false;
      if (hsnFilter === "MAPPED" && hsn === "") return false;
      if (q) {
        const hay = `${p.code || ""} ${p.sku || ""} ${p.name || ""} ${p.brand || ""} ${p.category || ""} ${hsn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, slabFilter, categoryFilter, brandFilter, hsnFilter, searchQuery]);

  // Tax Calculator Preview
  const taxCalc = useMemo(() => {
    const amount = Number(simRate) || 0;
    const gstPct = Number(simGst) || 0;
    const cessPct = Number(simCess) || 0;
    const totalPct = gstPct + cessPct;

    if (simInclusive) {
      const taxable = totalPct > 0 ? amount / (1 + totalPct / 100) : amount;
      const gstAmt = taxable * (gstPct / 100);
      const cessAmt = taxable * (cessPct / 100);
      return {
        taxable,
        cgst: gstAmt / 2,
        sgst: gstAmt / 2,
        igst: gstAmt,
        cess: cessAmt,
        grandTotal: amount,
      };
    }

    const gstAmt = amount * (gstPct / 100);
    const cessAmt = amount * (cessPct / 100);
    return {
      taxable: amount,
      cgst: gstAmt / 2,
      sgst: gstAmt / 2,
      igst: gstAmt,
      cess: cessAmt,
      grandTotal: amount + gstAmt + cessAmt,
    };
  }, [simRate, simGst, simCess, simInclusive]);

  const startEditRow = useCallback(
    (p: Product) => {
      setEditingSkuId(p.id || p.code);
      setEditHsn(resolveHsnCode(p) || simHsn);
      const curGst = Math.round(resolveGstRate(p) || Number(simGst) || 5);
      setEditGst(String(curGst));
      setEditCess(String(resolveCessRate(p)));
      setEditPurchaseGst(String(resolvePurchaseTaxRate(p)));
      setEditItc(resolveItcEligibility(p));
      setEditInclusive(resolveTaxInclusive(p));
      setEditExempt(resolveTaxExempt(p));
    },
    [simHsn, simGst],
  );

  const saveRowTax = useCallback(async () => {
    if (!editingSkuId) return;
    setIsSavingRow(true);
    try {
      const gstNum = editExempt ? 0 : Number(editGst) || 0;
      const cessNum = editExempt ? 0 : Number(editCess) || 0;
      const purchNum = editExempt ? 0 : Number(editPurchaseGst) || 0;
      await apiFetchV1(`/products/${encodeURIComponent(editingSkuId)}`, {
        method: "PUT",
        body: JSON.stringify({
          hsn_code: editHsn.trim() || "0000",
          gst_percentage: gstNum,
          cess_rate: cessNum,
          tax_inclusive: editInclusive,
          purchase_tax_rate: purchNum,
          itc_eligibility: editItc,
          tax_exempt: editExempt,
        }),
      });
      await onRefreshProducts?.();
      onNotification?.(
        "Tax Settings Saved",
        `Updated HSN ${editHsn || "—"} at ${gstNum}% Sales GST${cessNum > 0 ? ` + ${cessNum}% Cess` : ""}.`,
        "success",
      );
      setEditingSkuId(null);
    } catch (err: any) {
      onNotification?.(
        "Could Not Save Tax Settings",
        toFriendlyError(err, "We couldn't update the GST settings for this item. Please check the fields and try again."),
        "error",
      );
    } finally {
      setIsSavingRow(false);
    }
  }, [editingSkuId, editHsn, editGst, editCess, editPurchaseGst, editItc, editInclusive, editExempt, onRefreshProducts, onNotification]);

  // F10 saves active inline tax edit
  useEffect(() => {
    if (!editingSkuId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F10") {
        e.preventDefault();
        void saveRowTax();
      } else if (e.key === "Escape") {
        setEditingSkuId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingSkuId, saveRowTax]);

  const handleBulkAutoRemediate = async () => {
    setIsBulkFixing(true);
    try {
      const res: any = await apiFetchV1("/item-domain/bulk-update-gst", {
        method: "POST",
        body: JSON.stringify({
          mode: "AUTO_FIX_MISSING_ZERO",
          use_price_slab: true,
          include_retired_12: false,
        }),
      });
      await onRefreshProducts?.();
      onNotification?.(
        "GST Rates Updated",
        `Updated ${res?.products_updated ?? 0} item(s) using statutory price slabs (5% up to ₹2,500, 18% above ₹2,500).`,
        "success",
      );
    } catch (err: any) {
      onNotification?.(
        "Update Failed",
        toFriendlyError(err, "We couldn't update GST rates right now. Please try again."),
        "error",
      );
    } finally {
      setIsBulkFixing(false);
    }
  };

  const handleCreateHsnMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetchV1("/tax-management/hsn", {
        method: "POST",
        body: JSON.stringify({
          code: newHsnCode.trim(),
          code_type: newHsnType,
          description: newHsnDesc.trim(),
          gst_rate: Number(newHsnGst) || 0,
          compensation_cess_rate: Number(newHsnCess) || 0,
          is_active: true,
        }),
      });
      setNewHsnCode("");
      setNewHsnDesc("");
      await loadTaxGovernanceData();
      onNotification?.("HSN / SAC Added", `Code ${newHsnCode.trim()} saved to the statutory directory.`, "success");
    } catch (err) {
      onNotification?.("Save Failed", toFriendlyError(err, "Please check the HSN code and description and try again."), "error");
    }
  };

  const handleCreateHsnRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetchV1("/tax-management/hsn-rules", {
        method: "POST",
        body: JSON.stringify({
          rule_name: ruleName.trim(),
          category: ruleCategory.trim() || null,
          brand: ruleBrand.trim() || null,
          hsn_code: ruleHsn.trim(),
          gst_rate: Number(ruleGst) || 0,
          cess_rate: Number(ruleCess) || 0,
          purchase_tax_rate: Number(ruleGst) || 0,
          itc_eligibility: ruleItc,
          tax_inclusive: true,
          priority: 10,
        }),
      });
      setRuleName("");
      await loadTaxGovernanceData();
      onNotification?.("HSN Rule Saved", "Category/Brand HSN rule created.", "success");
    } catch (err) {
      onNotification?.("Rule Not Saved", toFriendlyError(err, "Please enter a rule name, HSN code, and valid GST rate."), "error");
    }
  };

  const handleApplyHsnRule = async (ruleId: string) => {
    try {
      const res: any = await apiFetchV1(
        `/tax-management/hsn-rules/${encodeURIComponent(ruleId)}/apply?only_missing_hsn=${ruleOnlyMissing}`,
        { method: "POST" },
      );
      await onRefreshProducts?.();
      onNotification?.("Rule Applied", `Updated ${res?.updated_skus ?? 0} matching item(s).`, "success");
    } catch (err) {
      onNotification?.("Apply Failed", toFriendlyError(err, "We couldn't apply this rule right now. Please try again."), "error");
    }
  };

  const handleDeleteHsnRule = async (ruleId: string) => {
    try {
      await apiFetchV1(`/tax-management/hsn-rules/${encodeURIComponent(ruleId)}`, { method: "DELETE" });
      await loadTaxGovernanceData();
      onNotification?.("Rule Removed", "HSN assignment rule removed.", "info");
    } catch (err) {
      onNotification?.("Delete Failed", toFriendlyError(err, "We couldn't remove that rule."), "error");
    }
  };

  const handleBatchPurchaseItc = async () => {
    const pickedIds = Object.keys(selectedSkuIds).filter((id) => selectedSkuIds[id]);
    try {
      const res: any = await apiFetchV1("/tax-management/purchase-itc/batch", {
        method: "POST",
        body: JSON.stringify({
          product_ids: pickedIds.length > 0 ? pickedIds : null,
          category: pickedIds.length === 0 && categoryFilter !== "ALL" ? categoryFilter : null,
          purchase_tax_rate: batchExempt ? 0 : Number(batchPurchaseGst) || 0,
          itc_eligibility: batchItc,
          tax_exempt: batchExempt,
        }),
      });
      setSelectedSkuIds({});
      await onRefreshProducts?.();
      onNotification?.("Purchase ITC Updated", `Updated ${res?.updated_skus ?? 0} item(s) cleanly.`, "success");
    } catch (err) {
      onNotification?.("Update Failed", toFriendlyError(err, "Select at least one item or choose a category first."), "error");
    }
  };

  const handleCreateRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetchV1("/tax-management/revisions", {
        method: "POST",
        body: JSON.stringify({
          title: revTitle.trim(),
          target_scope: revScope,
          scope_value: revScope === "ALL_SKUS" ? null : revScopeValue.trim(),
          old_gst_rate: revOldGst.trim() ? Number(revOldGst) : null,
          new_gst_rate: Number(revNewGst) || 0,
          new_cess_rate: Number(revNewCess) || 0,
          new_purchase_tax_rate: Number(revNewGst) || 0,
          effective_date: revDate,
        }),
      });
      setRevTitle("");
      await loadTaxGovernanceData();
      onNotification?.("Tax Revision Scheduled", "Rate revision added to your schedule.", "success");
    } catch (err) {
      onNotification?.("Schedule Failed", toFriendlyError(err, "Check the title, target scope value, and effective date."), "error");
    }
  };

  const handleApplyRevision = async (revisionId: string) => {
    try {
      const res: any = await apiFetchV1(`/tax-management/revisions/${encodeURIComponent(revisionId)}/apply`, { method: "POST" });
      await Promise.all([loadTaxGovernanceData(), onRefreshProducts?.()]);
      onNotification?.("Tax Revision Applied", `Updated ${res?.affected_count ?? 0} item(s) cleanly.`, "success");
    } catch (err) {
      onNotification?.("Apply Failed", toFriendlyError(err, "We couldn't apply that tax revision."), "error");
    }
  };

  return (
    <div className="h-full w-full max-w-none flex flex-col bg-[#F5F7FA] dark:bg-[#191c1e] text-[#0f172a] dark:text-slate-100 overflow-hidden font-sans">
      <PageHeader
        icon={<Percent size={18} className="text-amber-300" />}
        title="GST, HSN/SAC & Cess Statutory Tax Mapping"
        subtitle="Manage sales GST slabs, purchase ITC eligibility, Category-to-HSN rules, compensation cess, and scheduled rate revisions."
        badge="Indian Retail GST"
        kpis={[
          { label: "Total SKUs", value: products.length, tone: "neutral" },
          { label: "Missing HSN", value: stats.missingHsn, tone: stats.missingHsn > 0 ? "warning" : "success" },
          { label: "Cess Items", value: stats.cessItems, tone: "neutral" },
          { label: "Tax Inclusive", value: `${stats.inclusive}/${products.length}`, tone: "success" },
        ]}
        secondaryActions={[
          {
            id: "sync-tax-data",
            label: "Refresh",
            icon: <RefreshCw size={13} className={loadingTaxMeta ? "animate-spin" : ""} />,
            onClick: () => {
              void loadTaxGovernanceData();
              void onRefreshProducts?.();
            },
          },
        ]}
        primaryAction={{
          id: "auto-fix-gst",
          label: isBulkFixing ? "Updating..." : "Auto-Fix Blank / 0% GST",
          icon: <Sparkles size={13} />,
          disabled: isBulkFixing,
          onClick: () => void handleBulkAutoRemediate(),
        }}
      />

      <SubNavTabs
        tabs={[
          { id: "mapping", label: "Sales GST & HSN Mapping", icon: <Percent size={13} /> },
          { id: "masters", label: "HSN / SAC, Cess & Rules", icon: <Layers size={13} /> },
          { id: "purchase", label: "Purchase GST & ITC", icon: <Receipt size={13} /> },
          { id: "revisions", label: "Tax Revisions", icon: <CalendarClock size={13} /> },
        ]}
        activeTabId={activeTab}
        onChange={(id) => setActiveTab(id as TaxStudioTabId)}
      />

      {/* Main Fluid Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto w-full max-w-none px-4 lg:px-6 py-4 space-y-4">
        {activeTab === "mapping" && (
          <>
            {/* Symmetrical 2x4 Statutory Slab & Status Card Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              {GST_SLABS.map((slab) => (
                <button
                  key={slab}
                  type="button"
                  onClick={() => setSlabFilter(slabFilter === slab ? "ALL" : slab)}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    slabFilter === slab
                      ? "bg-[#0B2D6B] text-white border-[#0B2D6B] shadow-sm"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0B2D6B]/40"
                  }`}
                >
                  <div className={`text-[10px] font-bold uppercase ${slabFilter === slab ? "text-blue-200" : "text-slate-400"}`}>
                    {slab === "12" ? "GST 12% (Legacy)" : `GST ${slab}%`}
                  </div>
                  <div className="text-lg font-bold font-mono mt-0.5 whitespace-nowrap">{stats[slab] || 0} SKUs</div>
                </button>
              ))}

              <button
                type="button"
                onClick={() => setHsnFilter(hsnFilter === "MISSING" ? "ALL" : "MISSING")}
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  hsnFilter === "MISSING"
                    ? "bg-[#0B2D6B] text-white border-[#0B2D6B]"
                    : "bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-900/60"
                }`}
              >
                <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${hsnFilter === "MISSING" ? "text-blue-200" : "text-amber-600"}`}>
                  <AlertTriangle size={11} />
                  <span>Missing HSN</span>
                </div>
                <div className="text-lg font-bold font-mono mt-0.5 whitespace-nowrap">{stats.missingHsn} SKUs</div>
              </button>

              <div className="p-3 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-emerald-600 flex items-center gap-1">
                  <ShieldCheck size={11} />
                  <span>Tax Inclusive</span>
                </div>
                <div className="text-lg font-bold font-mono mt-0.5 whitespace-nowrap">{stats.inclusive} / {products.length}</div>
              </div>
            </div>

            {/* HSN Directory Presets + Breakup Simulator */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <div className="xl:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs">
                <div className="flex items-center justify-between mb-2.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300 flex items-center gap-2">
                    <BookOpen size={14} />
                    <span>Indian Retail HSN / SAC Directory (Click Preset to Load Simulator &amp; Quick Edit)</span>
                  </h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
                  {INDIAN_RETAIL_HSN_PRESETS.map((preset) => (
                    <button
                      key={preset.hsn}
                      type="button"
                      onClick={() => {
                        setSimHsn(preset.hsn);
                        setSimGst(preset.slab);
                        setSimCess(preset.cess);
                        setSimInclusive(preset.mode === "INCLUSIVE");
                      }}
                      className={`p-2 rounded-lg border text-left transition flex items-start justify-between gap-2 cursor-pointer ${
                        simHsn === preset.hsn
                          ? "border-[#F16906] bg-orange-50/60 dark:bg-orange-950/20"
                          : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-mono font-bold text-[#0B2D6B] dark:text-blue-300">{preset.hsn}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">{preset.description}</div>
                      </div>
                      <div className="shrink-0 text-right whitespace-nowrap">
                        <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-bold">
                          {preset.slab}%{Number(preset.cess) > 0 ? `+${preset.cess}%` : ""}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300 flex items-center gap-2">
                  <Calculator size={14} />
                  <span>Tax Breakup Simulator (CGST + SGST / IGST)</span>
                </h2>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">MRP (₹)</label>
                    <input
                      type="number"
                      value={simRate}
                      onChange={(e) => setSimRate(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">HSN</label>
                    <input
                      type="text"
                      value={simHsn}
                      onChange={(e) => setSimHsn(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">GST %</label>
                    <select
                      value={simGst}
                      onChange={(e) => setSimGst(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                    >
                      {GST_SLABS.map((s) => (
                        <option key={s} value={s}>{s}%</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Cess %</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={simCess}
                      onChange={(e) => setSimCess(e.target.value)}
                      className="w-full px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <label className="flex items-center gap-1.5 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simInclusive}
                      onChange={(e) => setSimInclusive(e.target.checked)}
                      className="rounded accent-[#F16906]"
                    />
                    <span>{simInclusive ? "Tax-Inclusive MRP" : "Tax-Exclusive Base Rate"}</span>
                  </label>
                  <span className="font-mono font-semibold text-[#0B2D6B] dark:text-blue-300">
                    Taxable ₹{taxCalc.taxable.toFixed(2)} | Total ₹{taxCalc.grandTotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-[#F5F7FA] dark:bg-slate-800/70 px-2.5 py-1.5 text-[11px] font-mono border border-slate-200 dark:border-slate-700">
                  <span>CGST+SGST: ₹{taxCalc.cgst.toFixed(2)}+₹{taxCalc.sgst.toFixed(2)}</span>
                  <span>IGST: ₹{taxCalc.igst.toFixed(2)}</span>
                  {taxCalc.cess > 0 && <span>Cess: ₹{taxCalc.cess.toFixed(2)}</span>}
                </div>
              </div>
            </div>

            {/* Full-Width FilterBar & SKU Tax Table */}
            <div className="w-full max-w-none bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800">
                <FilterBar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder="Search SKU, product name, brand, HSN code... (/)"
                  enableSlashShortcut={true}
                  className="border-0 bg-transparent p-0 shadow-none"
                  rightSlot={
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Filter by GST Slab"
                        value={slabFilter}
                        onChange={(e) => setSlabFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                      >
                        <option value="ALL">GST %: All</option>
                        {GST_SLABS.map((s) => (
                          <option key={s} value={s}>{s}% GST</option>
                        ))}
                      </select>

                      <select
                        aria-label="Filter by Category"
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                      >
                        <option value="ALL">Category: All</option>
                        {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>

                      <select
                        aria-label="Filter by Brand"
                        value={brandFilter}
                        onChange={(e) => setBrandFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                      >
                        <option value="ALL">Brand: All</option>
                        {brands.map((b) => <option key={b} value={b}>{b}</option>)}
                      </select>

                      <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                        Showing {Math.min(filteredProducts.length, 100)} of {filteredProducts.length} SKUs
                      </span>
                    </div>
                  }
                />
              </div>

              <div className="overflow-x-auto max-h-[480px]">
                <table className="w-full table-auto text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                    <tr>
                      <th className="px-3 py-2.5">SKU / Code</th>
                      <th className="px-3 py-2.5">Product Name</th>
                      <th className="px-3 py-2.5">Brand / Category</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">MRP (₹)</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">HSN / SAC</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Sales GST %</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Cess %</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Pricing Mode</th>
                      <th className="px-3 py-2.5 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredProducts.slice(0, 100).map((p) => {
                      const id = p.id || p.code;
                      const isEditing = editingSkuId === id;
                      const gst = resolveGstRate(p);
                      const hsn = resolveHsnCode(p);
                      const cess = resolveCessRate(p);
                      const inclusive = resolveTaxInclusive(p);
                      const exempt = resolveTaxExempt(p);

                      return (
                        <tr key={id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2 font-mono font-semibold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{p.sku || p.code}</td>
                          <td className="px-3 py-2 font-medium max-w-[260px] truncate">{p.name}</td>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{p.brand || "—"} • {p.category || "—"}</td>
                          <td className="px-3 py-2 text-right font-mono whitespace-nowrap">₹{Number(p.mrp ?? p.price ?? 0).toFixed(2)}</td>
                          <td className="px-3 py-2 font-mono whitespace-nowrap">
                            {isEditing ? (
                              <input
                                type="text"
                                aria-label="Edit HSN Code"
                                value={editHsn}
                                onChange={(e) => setEditHsn(e.target.value)}
                                className="w-24 px-2 py-1 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 text-xs font-mono"
                              />
                            ) : (
                              hsn || <span className="text-amber-600 font-semibold">Missing</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            {isEditing ? (
                              <select
                                aria-label="Edit Sales GST"
                                value={editExempt ? "0" : editGst}
                                disabled={editExempt}
                                onChange={(e) => setEditGst(e.target.value)}
                                className="px-2 py-1 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 text-xs font-bold"
                              >
                                {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
                              </select>
                            ) : exempt ? (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-100 text-slate-700">Exempt</span>
                            ) : (
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold ${
                                gst === 0 ? "bg-amber-100 text-amber-800" : gst === 12 ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"
                              }`}>
                                {gst}%
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center font-mono whitespace-nowrap">
                            {isEditing ? (
                              <input
                                type="number"
                                aria-label="Edit Cess Rate"
                                min="0"
                                step="0.5"
                                value={editCess}
                                onChange={(e) => setEditCess(e.target.value)}
                                className="w-16 px-2 py-1 rounded border border-[#0B2D6B] bg-white dark:bg-slate-800 text-xs text-center font-mono"
                              />
                            ) : (
                              `${cess}%`
                            )}
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-2">
                                <label className="inline-flex items-center gap-1 cursor-pointer text-[11px]">
                                  <input
                                    type="checkbox"
                                    checked={editInclusive}
                                    onChange={(e) => setEditInclusive(e.target.checked)}
                                  />
                                  <span>{editInclusive ? "Incl." : "Excl."}</span>
                                </label>
                                <label className="inline-flex items-center gap-1 cursor-pointer text-[11px]">
                                  <input
                                    type="checkbox"
                                    checked={editExempt}
                                    onChange={(e) => setEditExempt(e.target.checked)}
                                  />
                                  <span>Exempt</span>
                                </label>
                              </div>
                            ) : (
                              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                {inclusive ? "Tax Inclusive" : "Tax Exclusive"}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isSavingRow}
                                  onClick={() => void saveRowTax()}
                                  className="px-2.5 py-1 rounded bg-[#F16906] hover:bg-[#d95b00] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Check size={12} />
                                  <span>Save (F10)</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSkuId(null)}
                                  className="px-2 py-1 rounded border border-slate-300 text-[11px] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditRow(p)}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:border-[#0B2D6B] text-[11px] font-semibold cursor-pointer"
                              >
                                Edit GST
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {filteredProducts.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                          No items matched the selected GST or HSN filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {activeTab === "masters" && (
          <div className="space-y-4">
            {/* Statutory GST Slabs & HSN/SAC Directory */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                  Statutory GST Rate Slabs ({slabs.length})
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full table-auto text-left text-xs border-collapse">
                    <thead className="bg-[#F5F7FA] dark:bg-slate-800 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2">Code</th>
                        <th className="px-2.5 py-2">Slab Name</th>
                        <th className="px-2.5 py-2 text-right">IGST %</th>
                        <th className="px-2.5 py-2 text-right">CGST+SGST %</th>
                        <th className="px-2.5 py-2 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slabs.map((s) => (
                        <tr key={s.id}>
                          <td className="px-2.5 py-2 font-mono font-bold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{s.code}</td>
                          <td className="px-2.5 py-2 font-medium">{s.name}</td>
                          <td className="px-2.5 py-2 text-right font-mono whitespace-nowrap">{s.igst_rate.toFixed(2)}%</td>
                          <td className="px-2.5 py-2 text-right font-mono whitespace-nowrap">{s.cgst_rate.toFixed(2)}% + {s.sgst_rate.toFixed(2)}%</td>
                          <td className="px-2.5 py-2 text-center whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${s.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"}`}>
                              {s.is_active ? "Active" : "Inactive"}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {slabs.length === 0 && (
                        <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">No statutory slabs loaded.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                  HSN / SAC &amp; Compensation Cess Registry ({hsnMaster.length})
                </h2>
                <form onSubmit={handleCreateHsnMaster} className="grid grid-cols-12 gap-2 items-end bg-[#F5F7FA] dark:bg-slate-800/50 p-2.5 rounded-lg">
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 block">Type</label>
                    <select value={newHsnType} onChange={(e) => setNewHsnType(e.target.value as "HSN" | "SAC")} className="w-full px-2 py-1 text-xs rounded border border-slate-300 bg-white dark:bg-slate-800">
                      <option value="HSN">HSN</option>
                      <option value="SAC">SAC</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-slate-500 block">Code</label>
                    <input type="text" required value={newHsnCode} onChange={(e) => setNewHsnCode(e.target.value)} placeholder="64029990" className="w-full px-2 py-1 text-xs rounded border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                  </div>
                  <div className="col-span-4">
                    <label className="text-[10px] font-bold text-slate-500 block">Description</label>
                    <input type="text" required value={newHsnDesc} onChange={(e) => setNewHsnDesc(e.target.value)} placeholder="Footwear / Apparel" className="w-full px-2 py-1 text-xs rounded border border-slate-300 bg-white dark:bg-slate-800" />
                  </div>
                  <div className="col-span-1">
                    <label className="text-[10px] font-bold text-slate-500 block">GST%</label>
                    <input type="number" step="0.5" value={newHsnGst} onChange={(e) => setNewHsnGst(e.target.value)} className="w-full px-1.5 py-1 text-xs rounded border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                  </div>
                  <div className="col-span-1">
                    <label className="text-[10px] font-bold text-slate-500 block">Cess%</label>
                    <input type="number" step="0.5" value={newHsnCess} onChange={(e) => setNewHsnCess(e.target.value)} className="w-full px-1.5 py-1 text-xs rounded border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                  </div>
                  <div className="col-span-2">
                    <button type="submit" className="w-full px-2.5 py-1 rounded bg-[#0B2D6B] hover:bg-[#092356] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer">
                      <Plus size={12} /> Add
                    </button>
                  </div>
                </form>

                <div className="overflow-x-auto max-h-64">
                  <table className="w-full table-auto text-left text-xs border-collapse">
                    <thead className="bg-[#F5F7FA] dark:bg-slate-800 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2">Code</th>
                        <th className="px-2.5 py-2">Type</th>
                        <th className="px-2.5 py-2">Description</th>
                        <th className="px-2.5 py-2 text-right">GST %</th>
                        <th className="px-2.5 py-2 text-right">Cess %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {hsnMaster.map((h) => (
                        <tr key={h.id}>
                          <td className="px-2.5 py-1.5 font-mono font-bold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{h.code}</td>
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">{h.code_type}</td>
                          <td className="px-2.5 py-1.5">{h.description}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono whitespace-nowrap">{h.gst_rate}%</td>
                          <td className="px-2.5 py-1.5 text-right font-mono whitespace-nowrap">{h.compensation_cess_rate}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Category / Brand -> HSN Classification Rules (TallyHSNRules parity) */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                  Category &amp; Brand Auto-HSN Rules ({hsnRules.length})
                </h2>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input type="checkbox" checked={ruleOnlyMissing} onChange={(e) => setRuleOnlyMissing(e.target.checked)} className="rounded accent-[#0B2D6B]" />
                  <span>Only fill SKUs with missing HSN when applying rules</span>
                </label>
              </div>

              <form onSubmit={handleCreateHsnRule} className="grid grid-cols-2 md:grid-cols-7 gap-2 items-end bg-[#F5F7FA] dark:bg-slate-800/50 p-3 rounded-lg">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block">Rule Name</label>
                  <input type="text" required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Footwear Default 5%" className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block">Category</label>
                  <input type="text" value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value)} placeholder="All or Footwear" list="tax-cats-list" className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 bg-white dark:bg-slate-800" />
                  <datalist id="tax-cats-list">{categories.map((c) => <option key={c} value={c} />)}</datalist>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block">Brand (Optional)</label>
                  <input type="text" value={ruleBrand} onChange={(e) => setRuleBrand(e.target.value)} placeholder="Any Brand" list="tax-brands-list" className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 bg-white dark:bg-slate-800" />
                  <datalist id="tax-brands-list">{brands.map((b) => <option key={b} value={b} />)}</datalist>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block">HSN Code</label>
                  <input type="text" required value={ruleHsn} onChange={(e) => setRuleHsn(e.target.value)} className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block">GST % / Cess %</label>
                  <div className="flex gap-1">
                    <input type="number" step="0.5" value={ruleGst} onChange={(e) => setRuleGst(e.target.value)} className="w-1/2 px-2 py-1.5 text-xs rounded border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                    <input type="number" step="0.5" value={ruleCess} onChange={(e) => setRuleCess(e.target.value)} className="w-1/2 px-2 py-1.5 text-xs rounded border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block">ITC Rule</label>
                  <select value={ruleItc} onChange={(e) => setRuleItc(e.target.value)} className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 bg-white dark:bg-slate-800">
                    {ITC_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <button type="submit" className="w-full px-3 py-1.5 rounded bg-[#0B2D6B] hover:bg-[#092356] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer">
                    <Plus size={13} /> Save Rule
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full table-auto text-left text-xs border-collapse">
                  <thead className="bg-[#F5F7FA] dark:bg-slate-800 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Rule Name</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Brand</th>
                      <th className="px-3 py-2">HSN Code</th>
                      <th className="px-3 py-2 text-center">GST / Cess</th>
                      <th className="px-3 py-2">ITC Eligibility</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {hsnRules.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2 font-semibold">{r.rule_name}</td>
                        <td className="px-3 py-2">{r.category || "All Categories"}</td>
                        <td className="px-3 py-2">{r.brand || "All Brands"}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{r.hsn_code}</td>
                        <td className="px-3 py-2 text-center font-mono whitespace-nowrap">{r.gst_rate}%{r.cess_rate > 0 ? ` + ${r.cess_rate}%` : ""}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{itcLabel(r.itc_eligibility)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap space-x-2">
                          <button type="button" onClick={() => void handleApplyHsnRule(r.id)} className="px-2.5 py-1 rounded bg-[#0B2D6B] hover:bg-[#092356] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                            <Play size={11} /> Apply
                          </button>
                          <button type="button" onClick={() => void handleDeleteHsnRule(r.id)} className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer" title="Delete Rule">
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {hsnRules.length === 0 && (
                      <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-400">No auto-HSN rules saved yet. Create a rule above to assign HSN codes across categories or brands.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === "purchase" && (
          <div className="space-y-4">
            {/* Batch Purchase GST & ITC Rule Controls */}
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                Purchase Input Tax Credit (ITC) &amp; Inward GST Batch Controls
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Target Category (or Checked SKUs)</label>
                  <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800 text-xs font-semibold">
                    <option value="ALL">Selected SKUs Only ({Object.values(selectedSkuIds).filter(Boolean).length})</option>
                    {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Purchase GST %</label>
                  <select value={batchPurchaseGst} disabled={batchExempt} onChange={(e) => setBatchPurchaseGst(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800 text-xs font-semibold">
                    {GST_SLABS.map((s) => <option key={s} value={s}>{s}% Input GST</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">ITC Eligibility Rule</label>
                  <select value={batchItc} onChange={(e) => setBatchItc(e.target.value)} className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800 text-xs font-semibold">
                    {ITC_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div className="flex items-center pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="checkbox" checked={batchExempt} onChange={(e) => setBatchExempt(e.target.checked)} className="rounded accent-[#0B2D6B]" />
                    <span>Exempt Purchase Supply</span>
                  </label>
                </div>
                <div>
                  <button type="button" onClick={() => void handleBatchPurchaseItc()} className="w-full px-3 py-1.5 rounded-lg bg-[#0B2D6B] hover:bg-[#092356] text-white text-xs font-bold cursor-pointer">
                    Apply Purchase ITC Rule
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800">
                <FilterBar
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder="Search SKU, name, HSN to inspect Sales vs Purchase ITC... (/)"
                  enableSlashShortcut={true}
                  className="border-0 bg-transparent p-0 shadow-none"
                />
              </div>
              <div className="overflow-x-auto max-h-[480px]">
                <table className="w-full table-auto text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 w-8">Pick</th>
                      <th className="px-3 py-2.5">SKU / Code</th>
                      <th className="px-3 py-2.5">Product Name</th>
                      <th className="px-3 py-2.5">Category</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Sales GST %</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Purchase GST %</th>
                      <th className="px-3 py-2.5 whitespace-nowrap">ITC Rule</th>
                      <th className="px-3 py-2.5 text-center whitespace-nowrap">Exempt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredProducts.slice(0, 100).map((p) => {
                      const id = p.id || p.code;
                      const salesGst = resolveGstRate(p);
                      const purchGst = resolvePurchaseTaxRate(p);
                      const itc = resolveItcEligibility(p);
                      const exempt = resolveTaxExempt(p);
                      return (
                        <tr key={id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={Boolean(selectedSkuIds[id])}
                              onChange={(e) => setSelectedSkuIds((prev) => ({ ...prev, [id]: e.target.checked }))}
                            />
                          </td>
                          <td className="px-3 py-2 font-mono font-semibold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{p.sku || p.code}</td>
                          <td className="px-3 py-2 font-medium max-w-[260px] truncate">{p.name}</td>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{p.category}</td>
                          <td className="px-3 py-2 text-center font-mono whitespace-nowrap">{salesGst}%</td>
                          <td className="px-3 py-2 text-center font-mono font-bold whitespace-nowrap">{purchGst}%</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              itc === "ELIGIBLE" ? "bg-emerald-100 text-emerald-800" : itc === "INELIGIBLE_17_5" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-800"
                            }`}>
                              {itcLabel(itc)}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">{exempt ? "Yes" : "No"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === "revisions" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#0B2D6B] dark:text-blue-300">
                Schedule Statutory GST / Cess Rate Revision
              </h2>
              <form onSubmit={handleCreateRevision} className="grid grid-cols-1 md:grid-cols-7 gap-2.5 items-end">
                <div className="md:col-span-2">
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Revision Title</label>
                  <input type="text" required value={revTitle} onChange={(e) => setRevTitle(e.target.value)} placeholder="GST Council Footwear Slab Update" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Scope</label>
                  <select value={revScope} onChange={(e) => setRevScope(e.target.value as any)} className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white dark:bg-slate-800">
                    <option value="CATEGORY">Category</option>
                    <option value="HSN_CODE">HSN Code</option>
                    <option value="SKU">Single SKU</option>
                    <option value="ALL_SKUS">All SKUs</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Target Value</label>
                  <input type="text" disabled={revScope === "ALL_SKUS"} required={revScope !== "ALL_SKUS"} value={revScopeValue} onChange={(e) => setRevScopeValue(e.target.value)} placeholder="Footwear / 6403" className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white dark:bg-slate-800" />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">From % → New %</label>
                  <div className="flex gap-1">
                    <input type="number" step="0.5" value={revOldGst} onChange={(e) => setRevOldGst(e.target.value)} placeholder="Any" className="w-1/2 px-2 py-1.5 text-xs rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                    <input type="number" required step="0.5" value={revNewGst} onChange={(e) => setRevNewGst(e.target.value)} className="w-1/2 px-2 py-1.5 text-xs rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 block mb-1">Cess % &amp; Effective Date</label>
                  <div className="flex gap-1">
                    <input type="number" step="0.5" value={revNewCess} onChange={(e) => setRevNewCess(e.target.value)} className="w-16 px-2 py-1.5 text-xs rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                    <input type="date" required value={revDate} onChange={(e) => setRevDate(e.target.value)} className="flex-1 px-2 py-1.5 text-xs rounded-lg border border-slate-300 font-mono bg-white dark:bg-slate-800" />
                  </div>
                </div>
                <div>
                  <button type="submit" className="w-full px-3 py-1.5 rounded-lg bg-[#0B2D6B] hover:bg-[#092356] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer">
                    <Plus size={13} /> Schedule
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-x-auto">
              <table className="w-full table-auto text-left text-xs border-collapse">
                <thead className="bg-[#F5F7FA] dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Revision Code</th>
                    <th className="px-3 py-2.5">Title</th>
                    <th className="px-3 py-2.5">Scope</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Rate Transition</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Effective Date</th>
                    <th className="px-3 py-2.5 text-center whitespace-nowrap">Status</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Updated SKUs</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {revisions.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono font-bold text-[#0B2D6B] dark:text-blue-300 whitespace-nowrap">{r.revision_code}</td>
                      <td className="px-3 py-2 font-medium">{r.title}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{r.target_scope}{r.scope_value ? `: ${r.scope_value}` : ""}</td>
                      <td className="px-3 py-2 text-center font-mono whitespace-nowrap">
                        {r.old_gst_rate !== null && r.old_gst_rate !== undefined ? `${r.old_gst_rate}%` : "Any"} → {r.new_gst_rate}%{r.new_cess_rate > 0 ? ` (+${r.new_cess_rate}% Cess)` : ""}
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap">{r.effective_date}</td>
                      <td className="px-3 py-2 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.status === "APPLIED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                        }`}>
                          {r.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{r.affected_count}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {r.status === "SCHEDULED" && (
                          <button type="button" onClick={() => void handleApplyRevision(r.id)} className="px-2.5 py-1 rounded bg-[#0B2D6B] hover:bg-[#092356] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                            <Play size={11} /> Apply Now
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {revisions.length === 0 && (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-400">No tax rate revisions scheduled yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GstTaxMappingStudio;
