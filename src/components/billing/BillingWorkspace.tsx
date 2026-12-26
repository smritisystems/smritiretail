/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-09-08
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Single Consolidated Billing Workspace Component (Canonical ERP UX)
 * Capability    : @SmritiCapability("SALES", "UNIFIED_CANONICAL_BILLING")
 */

import React, { useState, useEffect, useCallback, Suspense } from "react";
import { Product, POSProfile, Shift, Customer } from "../../types.ts";
import { BillingTerm } from "./BillingTerm.tsx";
import { BillingHelpModal, BillingHelpSectionId } from "./BillingHelpModal.tsx";
import { resolveLiveShiftRegisterState } from "../../layout_engine/shellTelemetry.ts";

const SmritiProPosEodReport = React.lazy(() =>
  import("./propos/ProPosEodReportVie.tsx").then((m) => ({ default: m.SmritiProPosEodReport }))
);
const SmritiDailyReportsDashboard = React.lazy(() =>
  import("./propos/ProPosDailyReports.tsx").then((m) => ({ default: m.SmritiDailyReportsDashboard }))
);
const SalesStudioTab = React.lazy(() =>
  import("../SalesStudioTab.tsx").then((m) => ({ default: m.SalesStudioTab }))
);
const GiftCardLifecycleModal = React.lazy(() =>
  import("../pos/GiftCardLifecycleModal.tsx").then((m) => ({ default: m.GiftCardLifecycleModal }))
);
const GiftVoucherModal = React.lazy(() =>
  import("../pos/GiftVoucherModal.tsx").then((m) => ({ default: m.GiftVoucherModal }))
);
const ProPosReconciliationDlg = React.lazy(() =>
  import("./propos/ProPosReconciliationDlg.tsx").then((m) => ({ default: m.ProPosReconciliationDlg }))
);
const ProPosSupervisorAuthModal = React.lazy(() =>
  import("./propos/ProPosSupervisorAuthModal.tsx").then((m) => ({ default: m.ProPosSupervisorAuthModal }))
);
const DynamicPricingStudioModal = React.lazy(() =>
  import("./propos/DynamicPricingStudioModal.tsx").then((m) => ({ default: m.DynamicPricingStudioModal }))
);
const OmniOrderStudioModal = React.lazy(() =>
  import("../pos/OmniOrderStudioModal.tsx").then((m) => ({ default: m.OmniOrderStudioModal }))
);
const PackingSlipManagementModal = React.lazy(() =>
  import("./modals/PackingSlipManagementModal.tsx").then((m) => ({ default: m.PackingSlipManagementModal }))
);
const BillingProfileConfigModal = React.lazy(() =>
  import("./modals/BillingProfileConfigModal.tsx").then((m) => ({ default: m.BillingProfileConfigModal }))
);
const ProPosOpenDrawerModal = React.lazy(() =>
  import("./propos/ProPosOpenDrawerModal.tsx").then((m) => ({ default: m.ProPosOpenDrawerModal }))
);
const SmritiProPosCashMovementsModal = React.lazy(() =>
  import("./propos/ProPosCashMovesDlg.tsx").then((m) => ({ default: m.SmritiProPosCashMovementsModal }))
);
const SmritiProPosReprintDlg = React.lazy(() =>
  import("./propos/ProPosReprintDlg.tsx").then((m) => ({ default: m.SmritiProPosReprintDlg }))
);
const ProPosAmendTenderModal = React.lazy(() =>
  import("./propos/ProPosAmendTenderModal.tsx").then((m) => ({ default: m.ProPosAmendTenderModal }))
);
const SmritiProPosSalesReturnModal = React.lazy(() =>
  import("./propos/ProPosSalesReturnD.tsx").then((m) => ({ default: m.SmritiProPosSalesReturnModal }))
);
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import {
  Receipt,
  FileSpreadsheet,
  BarChart3,
  Clock,
  ShieldCheck,
  X,
  Keyboard,
  CheckCircle,
  AlertCircle,
  Info,
  RotateCcw,
  Gift,
  Ticket,
  Zap,
  ShoppingBag,
  MoreHorizontal,
  FileText,
  Package,
  Settings,
  ChevronDown,
} from "lucide-react";
import { APP_VERSION } from "../../config/version.ts";

export type BillingWorkspaceMode = "RETAIL_POS" | "CREDIT_BILLING" | "B2B_DISTRIBUTOR";
export type BillingAuxiliaryView = "WORKSPACE" | "EOD_Z_REPORT" | "SHIFT_REPORTS" | "CREDIT_BILLING" | "B2B_DISTRIBUTOR" | "SALES_MANAGEMENT" | "CREDIT_TAX_INVOICE";
export type BillingInitialModal = "OPEN_DRAWER" | "TILL_REPRINT" | "AMEND_TENDER" | "CASH_LIFT" | null;

export const normalizeBillingAuxiliaryView = (view: BillingAuxiliaryView): BillingAuxiliaryView =>
  view === "CREDIT_BILLING" || view === "B2B_DISTRIBUTOR" || view === "CREDIT_TAX_INVOICE"
    ? "WORKSPACE"
    : view;

export const formatBillingDate = (date: Date): string =>
  date.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

export const getBillingDefaults = (mode: BillingWorkspaceMode) => ({
  transaction: mode === "RETAIL_POS" ? "Cash" as const : "Credit" as const,
  salesChannel: mode === "RETAIL_POS" ? "POS_RETAIL" : "B2B_WHOLESALE",
});

export interface BillingWorkspaceProps {
  products?: Product[];
  customers?: Customer[];
  profiles?: POSProfile[];
  shifts?: Shift[];
  currentUser?: { id?: string; role: string; name: string; companyId?: string; branchId?: string; username?: string } | null;
  onRefreshData?: () => void;
  onNotification?: (title: string, msg: string, type: "success" | "error" | "info" | "warning") => void;
  initialMode?: BillingWorkspaceMode;
  initialView?: BillingAuxiliaryView;
  initialOpenModal?: BillingInitialModal;
  isStandaloneTab?: boolean;
}

export const BillingWorkspace: React.FC<BillingWorkspaceProps> = ({
  products = [],
  customers = [],
  profiles = [],
  shifts = [],
  currentUser,
  onRefreshData,
  onNotification,
  initialMode = "RETAIL_POS",
  initialView = "WORKSPACE",
  initialOpenModal = null,
  isStandaloneTab = false,
}) => {
  const [auxView, setAuxView] = useState<BillingAuxiliaryView>(() => normalizeBillingAuxiliaryView(initialView));
  const [salesOrderWorkspaceOpen, setSalesOrderWorkspaceOpen] = useState(false);
  const handleSalesOrderWorkspaceChange = useCallback((active: boolean) => {
    setSalesOrderWorkspaceOpen(active);
  }, []);
  const [showHotkeysModal, setShowHotkeysModal] = useState<boolean>(false);
  const [helpSection, setHelpSection] = useState<BillingHelpSectionId>("all");
  const openBillingHelp = useCallback((section: BillingHelpSectionId = "all") => {
    setHelpSection(section);
    setShowHotkeysModal(true);
  }, []);
  const [clockNow, setClockNow] = useState(() => new Date());

  useEffect(() => {
    const resolvedView = normalizeBillingAuxiliaryView(initialView);
    setAuxView(resolvedView);
  }, [initialView]);
  // Active shift determination (live from shifts + profiles, never hardcoded)
  const activeShift = shifts.find((s) => s.status?.toUpperCase() === "OPEN") || shifts[0] || null;
  const liveShiftState = resolveLiveShiftRegisterState(shifts, profiles);
  const registerLabel = liveShiftState.registerLabel;
  const shiftStatus = liveShiftState.isUnavailable
    ? "unknown"
    : liveShiftState.isShiftOpen
      ? "Shift Active"
      : liveShiftState.shiftLabel;
  const [toast, setToast] = useState<{ title: string; message: string; type: "success" | "error" | "info" | "warning" } | null>(null);
  const [showGiftCardModal, setShowGiftCardModal] = useState<boolean>(false);
  const [showGiftVoucherModal, setShowGiftVoucherModal] = useState<boolean>(false);
  const [showReconModal, setShowReconModal] = useState<boolean>(false);
  const [showSupervisorPinModal, setShowSupervisorPinModal] = useState<boolean>(false);
  const [showDynamicPricingModal, setShowDynamicPricingModal] = useState<boolean>(false);
  const [showOmniOrderModal, setShowOmniOrderModal] = useState<boolean>(false);
  const [showPackingSlipModal, setShowPackingSlipModal] = useState<boolean>(false);
  const [packingSlipCustomerId, setPackingSlipCustomerId] = useState<string | undefined>();
  const [showBillingPolicyModal, setShowBillingPolicyModal] = useState<boolean>(false);
  const [billingProfileData, setBillingProfileData] = useState<any>(null);
  const [billingEffectiveConfiguration, setBillingEffectiveConfiguration] = useState<any>({});
  const [showOpenDrawerModal, setShowOpenDrawerModal] = useState<boolean>(initialOpenModal === "OPEN_DRAWER");
  const [showCashLiftModal, setShowCashLiftModal] = useState<boolean>(initialOpenModal === "CASH_LIFT");
  const [showTillReprintModal, setShowTillReprintModal] = useState<boolean>(initialOpenModal === "TILL_REPRINT");
  const [reprintInitialDocType, setReprintInitialDocType] = useState<"BILL" | "RETURN" | "TILL">(
    initialOpenModal === "TILL_REPRINT" ? "TILL" : "BILL",
  );
  const [showSalesReturnModal, setShowSalesReturnModal] = useState<boolean>(false);
  const [salesReturnInitialMode, setSalesReturnInitialMode] = useState<"WITH_REFERENCE" | "BLIND_RETURN">("WITH_REFERENCE");
  const [showAmendTenderModal, setShowAmendTenderModal] = useState<boolean>(initialOpenModal === "AMEND_TENDER");
  const [amendInvoiceTarget, setAmendInvoiceTarget] = useState<any>(null);
  const [activeExchangeCreditNote, setActiveExchangeCreditNote] = useState<{
    creditNoteNo: string;
    amount: number;
    customerId?: string;
    customerName?: string;
    returnNo: string;
    reuseAllowed: boolean;
  } | null>(null);
  // REC-07: Secondary toolbar overflow menu
  const [showOverflowMenu, setShowOverflowMenu] = useState<boolean>(false);

  useEffect(() => {
    if (initialOpenModal === "OPEN_DRAWER") setShowOpenDrawerModal(true);
    if (initialOpenModal === "CASH_LIFT") setShowCashLiftModal(true);
    if (initialOpenModal === "TILL_REPRINT") {
      setReprintInitialDocType("TILL");
      setShowTillReprintModal(true);
    }
    if (initialOpenModal === "AMEND_TENDER") setShowAmendTenderModal(true);
  }, [initialOpenModal]);

  // Clock ticker
  useEffect(() => {
    const timer = setInterval(() => {
      setClockNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const showToast = useCallback(
    (title: string, message: string, type: "success" | "error" | "info" | "warning" = "info") => {
      if (onNotification) {
        onNotification(title, message, type);
        return;
      }
      setToast({ title, message, type });
      setTimeout(() => setToast(null), 6000);
    },
    [onNotification]
  );
  const canManageBillingPolicy = ["MANAGER", "SYSADMIN"].includes(String(currentUser?.role || "").toUpperCase());
  const refreshBillingPolicyConfiguration = useCallback(async () => {
    const [profile, policy] = await Promise.all([
      apiFetchV1<any>("/billing/profile"),
      apiFetchV1<any>("/billing/transaction-policy"),
    ]);
    const profileData = profile?.data || profile;
    const policyData = policy?.data || policy;
    setBillingProfileData(profileData || {});
    setBillingEffectiveConfiguration(policyData?.configuration || profileData?.effective_configuration || {});
  }, []);
  const openBillingPolicyModal = useCallback(async () => {
    try {
      await refreshBillingPolicyConfiguration();
      setShowBillingPolicyModal(true);
    } catch (error) {
      console.error("[BillingWorkspace] Billing policy settings could not be loaded:", error);
      showToast("Billing Policy Unavailable", "Company and branch billing settings could not be loaded. Check the connection or ask an administrator.", "error");
    }
  }, [refreshBillingPolicyConfiguration, showToast]);

  // Global Keyboard Shortcuts for workspace navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // F1: Focus Workspace
      if (e.key === "F1") {
        e.preventDefault();
        setAuxView("WORKSPACE");
        return;
      }

      // Esc: Dismiss hotkey modal
      if (e.key === "Escape" && showHotkeysModal) {
        e.preventDefault();
        setShowHotkeysModal(false);
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showHotkeysModal, showToast]);

  return (
    <div className="h-full min-w-0 flex flex-col overflow-hidden font-sans transition-colors duration-300 bg-[#f8f9fa] dark:bg-[#191c1e] text-[#191c1e] dark:text-[#eff1f3]">
      {/* ── Top Unified Billing Navigation Header (Only shown when viewing auxiliary modules) ── */}
      {auxView !== "WORKSPACE" && !salesOrderWorkspaceOpen && (
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2e] flex flex-wrap justify-between items-center px-4 py-2 shrink-0 z-20 shadow-2xs gap-2 transition-colors duration-300">
        {/* One billing workspace with supporting sales documents and operations */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setAuxView("WORKSPACE")}
            aria-pressed={false}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer bg-[#041632] hover:bg-[#0b295c] text-white shadow-xs"
            title="Return to primary Billing Desk"
          >
            <Receipt size={14} />
            <span>← Back to Billing Desk</span>
          </button>

          <button
            type="button"
            onClick={() => setAuxView("SALES_MANAGEMENT")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              auxView === "SALES_MANAGEMENT"
                ? "bg-[#0B2D6B] text-white shadow-xs"
                : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-50"
            }`}
            aria-pressed={auxView === "SALES_MANAGEMENT"}
          >
            <FileText size={14} />
            <span>Sales Documents</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPackingSlipModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold transition cursor-pointer shadow-2xs"
            data-field-key="nav-packing-slips-btn"
          >
            <Package size={14} />
            <span>Packing Slips</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAuxView("WORKSPACE");
              showToast(
                "Consolidated Billing",
                "Select a customer, choose Sales Order in Bill from, then select two or more eligible orders for one invoice.",
                "info",
              );
            }}
            title="Select one customer and bill eligible Sales Orders together."
            className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-bold transition cursor-pointer shadow-2xs"
            data-field-key="nav-consolidated-billing-btn"
          >
            <FileText size={14} />
            <span>Consolidated Billing</span>
          </button>
        </div>

        {/* Right Tools: Reports, More, Shift HUD, Clock, Settings */}
        <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-600">
          {/* Reports Toggle */}
          <button
            type="button"
            onClick={() => setAuxView(auxView === "SHIFT_REPORTS" ? "WORKSPACE" : "SHIFT_REPORTS")}
            className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer shadow-2xs"
          >
            <BarChart3 size={14} />
            <span>Reports</span>
          </button>

          {/* More Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowOverflowMenu((v) => !v)}
              className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition flex items-center gap-1 text-xs font-semibold text-slate-700 cursor-pointer shadow-2xs"
            >
              <MoreHorizontal size={14} />
              <span>More</span>
              <ChevronDown size={12} />
            </button>

            {showOverflowMenu && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setShowOverflowMenu(false)}
                />
                <div className="absolute right-0 top-full mt-1.5 z-40 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 min-w-[200px] flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => { setShowGiftCardModal(true); setShowOverflowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-amber-700 hover:bg-slate-50 text-left w-full cursor-pointer"
                  >
                    <Gift size={13} /> Gift Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowGiftVoucherModal(true); setShowOverflowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-teal-700 hover:bg-slate-50 text-left w-full cursor-pointer"
                  >
                    <Ticket size={13} /> Gift Vouchers
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowReconModal(true); setShowOverflowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-blue-700 hover:bg-slate-50 text-left w-full cursor-pointer"
                  >
                    <RotateCcw size={13} /> Sync &amp; Recon
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowDynamicPricingModal(true); setShowOverflowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-indigo-700 hover:bg-slate-50 text-left w-full cursor-pointer"
                  >
                    <Zap size={13} /> Dynamic Pricing
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowOmniOrderModal(true); setShowOverflowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-emerald-700 hover:bg-slate-50 text-left w-full cursor-pointer"
                  >
                    <ShoppingBag size={13} /> Omni Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAuxView(auxView === "EOD_Z_REPORT" ? "WORKSPACE" : "EOD_Z_REPORT"); setShowOverflowMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-amber-800 hover:bg-slate-50 text-left w-full cursor-pointer"
                  >
                    <FileSpreadsheet size={13} /> EOD Z-Report
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Shift HUD Badge — green outline pill */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-emerald-400/50 bg-emerald-50 text-emerald-800 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-mono font-bold text-xs">{registerLabel}</span>
            <span className="opacity-60">·</span>
            <span className="text-xs">{shiftStatus}</span>
          </div>

          {/* Real-time Clock (2 lines) */}
          <div className="flex items-center gap-1.5 bg-white border border-slate-300 px-2.5 py-0.5 rounded-lg text-slate-800 font-mono text-left">
            <Clock size={13} className="text-slate-500 shrink-0" />
            <div className="flex flex-col leading-tight">
              <span className="text-xs font-bold">
                {clockNow.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}
              </span>
              <span className="text-[9px] text-slate-500">
                {formatBillingDate(clockNow)}
              </span>
            </div>
          </div>

          {/* Settings Trigger */}
          <button
            type="button"
            onClick={() => setShowHotkeysModal(true)}
            title="Billing Settings &amp; Shortcuts"
            className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer shadow-2xs"
          >
            <Settings size={15} />
          </button>
        </div>
      </header>
      )}

      {/* ── Main Workspace Body ── */}
      <div className="flex-1 min-w-0 overflow-hidden relative">
        {auxView === "SALES_MANAGEMENT" ? (
          <div className="h-full overflow-auto">
            <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading Sales Management...</div>}>
              <SalesStudioTab
                products={products}
                currentUser={currentUser}
                onNotification={showToast}
                onSalesOrderWorkspaceChange={handleSalesOrderWorkspaceChange}
              />
            </Suspense>
          </div>
        ) : auxView === "EOD_Z_REPORT" ? (
          <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading EOD Z-Report...</div>}>
            <SmritiProPosEodReport
              onCommitCloseout={(eod) => {
                showToast("Register Closed", `Z-Report committed for shift ${eod.shiftId}`, "success");
                setAuxView("WORKSPACE");
              }}
              onNotification={showToast}
            />
          </Suspense>
        ) : auxView === "SHIFT_REPORTS" ? (
          <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading Daily Reports...</div>}>
            <SmritiDailyReportsDashboard />
          </Suspense>
        ) : (
          <div className="h-full min-w-0 flex flex-col overflow-hidden">
            {activeExchangeCreditNote && (
              <div className="px-4 py-2 bg-[#f0f4ff] dark:bg-[#1a233b] border-b border-[#00288e]/30 flex items-center justify-between text-xs shrink-0">
                <div className="flex items-center gap-3">
                  <span className="px-2 py-0.5 rounded bg-[#00288e] text-white font-mono font-bold text-[11px]">
                    EXCHANGE CN: {activeExchangeCreditNote.creditNoteNo}
                  </span>
                  <span className="font-semibold text-[#191c1e] dark:text-[#eff1f3]">
                    Available Balance: ₹{activeExchangeCreditNote.amount.toFixed(2)}
                    {activeExchangeCreditNote.customerName ? ` • ${activeExchangeCreditNote.customerName}` : ""}
                  </span>
                  <span className="text-[11px] text-[#565e74] dark:text-[#bec6e0]">
                    Add exchange items and settle to auto-apply Credit Note tender.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveExchangeCreditNote(null)}
                  className="text-xs font-bold text-[#ba1a1a] hover:underline"
                >
                  Clear CN
                </button>
              </div>
            )}
            <div className="flex-1 min-h-0 overflow-hidden">
              <BillingTerm
                key={initialMode}
                products={products}
                customers={customers}
                profiles={profiles}
                shifts={shifts}
                currentUser={currentUser}
                onRefreshData={onRefreshData}
                onNotification={showToast}
                isStandaloneTab={isStandaloneTab}
                initialTransaction={getBillingDefaults(initialMode).transaction}
                initialSalesChannel={getBillingDefaults(initialMode).salesChannel}
                onOpenSalesDocuments={() => setAuxView("SALES_MANAGEMENT")}
                onOpenPackingSlips={(customerId) => {
                  setPackingSlipCustomerId(customerId);
                  setShowPackingSlipModal(true);
                }}
                onOpenBillingConfiguration={canManageBillingPolicy ? () => { void openBillingPolicyModal(); } : undefined}
                onOpenShiftReports={() => setAuxView("SHIFT_REPORTS")}
                onOpenEodReport={() => setAuxView("EOD_Z_REPORT")}
                onOpenShiftManager={() => setAuxView("SHIFT_REPORTS")}
                onOpenHotkeys={(section) => openBillingHelp(section || "all")}
                onOpenCashDrawer={() => setShowOpenDrawerModal(true)}
                onOpenCashLift={() => setShowCashLiftModal(true)}
                onOpenTillReprint={() => {
                  setReprintInitialDocType("TILL");
                  setShowTillReprintModal(true);
                }}
                onOpenReprint={() => {
                  setReprintInitialDocType("BILL");
                  setShowTillReprintModal(true);
                }}
                onOpenReferencedReturn={() => {
                  setSalesReturnInitialMode("WITH_REFERENCE");
                  setShowSalesReturnModal(true);
                }}
                onOpenBlindReturn={() => {
                  setSalesReturnInitialMode("BLIND_RETURN");
                  setShowSalesReturnModal(true);
                }}
                onOpenAmendTender={() => {
                  setAmendInvoiceTarget(null);
                  setShowAmendTenderModal(true);
                }}
                activeExchangeCreditNote={activeExchangeCreditNote}
                onExchangeCreditNoteConsumed={() => setActiveExchangeCreditNote(null)}
              />
            </div>
          </div>
        )}
      </div>

      <BillingHelpModal
        isOpen={showHotkeysModal}
        initialSection={helpSection}
        onClose={() => setShowHotkeysModal(false)}
      />

      {/* ── Toast Notification Container ── */}
      {toast && (
        <div className="fixed top-16 right-6 z-50 animate-in fade-in slide-in-from-top-4 duration-200">
          <div
            className={`p-4 rounded-xl shadow-2xl flex items-center gap-3 border text-xs font-semibold ${
              toast.type === "success"
                ? "bg-[#dcfce7] text-[#166534] border-[#16a34a]"
                : toast.type === "error"
                ? "bg-[#ffdad6] text-[#93000a] border-[#ba1a1a]"
                : "bg-[#dde1ff] text-[#00288e] border-[#00288e]"
            }`}
          >
            {toast.type === "success" && <CheckCircle size={16} />}
            {toast.type === "error" && <AlertCircle size={16} />}
            {toast.type === "info" && <Info size={16} />}
            <div>
              <div className="font-bold">{toast.title}</div>
              <div className="text-[11px] opacity-90">{toast.message}</div>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {/* Gift Card Lifecycle Modal */}
        {showGiftCardModal && (
          <GiftCardLifecycleModal
            isOpen={showGiftCardModal}
            onClose={() => setShowGiftCardModal(false)}
            onNotification={(title, msg, type) => showToast(title, msg, type === "info" ? "info" : type)}
          />
        )}

        {/* Gift Voucher Modal */}
        {showGiftVoucherModal && (
          <GiftVoucherModal
            isOpen={showGiftVoucherModal}
            onClose={() => setShowGiftVoucherModal(false)}
            onNotification={(title, msg, type) => showToast(title, msg, type === "info" ? "info" : type)}
          />
        )}

        {/* Offline Sync & Reconciliation Dialog */}
        {showReconModal && (
          <ProPosReconciliationDlg
            isOpen={showReconModal}
            onClose={() => setShowReconModal(false)}
            onNotification={(title, msg, type) => showToast(title, msg, type)}
          />
        )}

        {/* POS Supervisor PIN Override Modal */}
        {showSupervisorPinModal && (
          <ProPosSupervisorAuthModal
            isOpen={showSupervisorPinModal}
            onClose={() => setShowSupervisorPinModal(false)}
            actionType="PRICE_OVERRIDE"
            actionTitle="POS Supervisor Authorization"
            actionDescription="Authorize cashier override, negative cash drawer, or price adjustment."
            onAuthorized={(authResult) => {
              showToast("Supervisor Authorized", `Authorized by ${authResult.supervisor_name}`, "success");
              setShowSupervisorPinModal(false);
            }}
            onNotification={(title, msg, type) => showToast(title, msg, type)}
          />
        )}

        {/* Dynamic Pricing Studio Modal */}
        {showDynamicPricingModal && (
          <DynamicPricingStudioModal
            isOpen={showDynamicPricingModal}
            onClose={() => setShowDynamicPricingModal(false)}
            onNotification={(title, msg, type) => showToast(title, msg, type)}
          />
        )}

        {/* Omnichannel Orders Studio Modal */}
        {showOmniOrderModal && (
          <OmniOrderStudioModal
            isOpen={showOmniOrderModal}
            onClose={() => setShowOmniOrderModal(false)}
            onNotification={(title, msg, type) => showToast(title, msg, type)}
          />
        )}

        {/* B2B Packing Slips Studio Modal */}
        {showPackingSlipModal && (
          <PackingSlipManagementModal
            isOpen={showPackingSlipModal}
            onClose={() => {
              setShowPackingSlipModal(false);
              setPackingSlipCustomerId(undefined);
            }}
            customerId={packingSlipCustomerId}
            customers={customers}
            products={products}
            currentUser={currentUser}
            onNotification={(title, msg, type) => showToast(title, msg, type)}
          />
        )}

        {showBillingPolicyModal && (
          <BillingProfileConfigModal
            isOpen={showBillingPolicyModal}
            onClose={() => setShowBillingPolicyModal(false)}
            activeProfile={
              billingProfileData?.billing_profile === "B2C_ONLY" || (!billingProfileData?.billing_profile && initialMode === "RETAIL_POS")
                ? "B2C_ONLY"
                : "B2B_ONLY"
            }
            effectiveConfig={billingEffectiveConfiguration}
            customOverrides={billingProfileData?.custom_overrides || {}}
            history={billingProfileData?.history || []}
            canManage={canManageBillingPolicy}
            onConfigSaved={() => {
              void refreshBillingPolicyConfiguration().catch(error => {
                console.error("[BillingWorkspace] Saved billing policy could not be refreshed:", error);
                showToast("Settings Saved", "The policy was saved, but the displayed effective values could not be refreshed.", "warning");
              });
            }}
            onNotification={showToast}
          />
        )}

        {showOpenDrawerModal && (
          <ProPosOpenDrawerModal
            isOpen={showOpenDrawerModal}
            onClose={() => setShowOpenDrawerModal(false)}
            registerId={(activeShift as any)?.register_id || (activeShift as any)?.registerId || (activeShift as any)?.profileId}
            shiftId={activeShift?.id}
            onNotification={(t, m, ty) => showToast(t, m, ty)}
          />
        )}

        {showCashLiftModal && activeShift && (
          <SmritiProPosCashMovementsModal
            shiftId={activeShift.id}
            initialMode="CASH_LIFT"
            onSuccess={() => {
              onRefreshData?.();
            }}
            onClose={() => setShowCashLiftModal(false)}
            onNotification={(t, m, ty) => showToast(t, m, ty)}
          />
        )}

        {showTillReprintModal && (
          <SmritiProPosReprintDlg
            initialDocType={reprintInitialDocType}
            onReprintBill={(docType, docNo) => {
              showToast("Reprint Dispatched", `${docType} slip ${docNo} prepared for thermal/A4 output.`, "info");
            }}
            onAmendTender={(inv) => {
              setAmendInvoiceTarget(inv);
              setShowAmendTenderModal(true);
            }}
            onClose={() => setShowTillReprintModal(false)}
          />
        )}

        {showSalesReturnModal && (
          <SmritiProPosSalesReturnModal
            initialReturnMode={salesReturnInitialMode}
            products={products}
            onProcessReturn={(ret) => {
              showToast(
                ret.isBlindReturn ? "Blind Return Recorded" : "Sales Return Recorded",
                `${ret.creditNoteNumber || "Credit Note"} generated for ₹${Number(ret.totalRefund || 0).toFixed(2)}.`,
                "success",
              );
              onRefreshData?.();
            }}
            onExchangeWithCreditNote={(cn) => {
              setActiveExchangeCreditNote(cn);
              setShowSalesReturnModal(false);
              showToast(
                "Exchange Bill Ready",
                `Credit Note ${cn.creditNoteNo} (₹${Number(cn.amount || 0).toFixed(2)}) attached for exchange checkout.`,
                "success",
              );
            }}
            onClose={() => setShowSalesReturnModal(false)}
          />
        )}

        {showAmendTenderModal && (
          <ProPosAmendTenderModal
            isOpen={showAmendTenderModal}
            invoice={amendInvoiceTarget}
            onClose={() => {
              setShowAmendTenderModal(false);
              setAmendInvoiceTarget(null);
            }}
            onAmended={() => {
              window.dispatchEvent(new CustomEvent("smriti:till-cash-updated"));
              onRefreshData?.();
            }}
            onNotification={(t, m, ty) => showToast(t, m, ty)}
          />
        )}
      </Suspense>

    </div>
  );
};

export default BillingWorkspace;
