/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.10
 * Created      : 2026-09-16
 * Modified     : 2026-10-22
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Central Tab Renderer (Mode-Aware Workspace Directory Router)
 */
import React, { Suspense, lazy } from "react";
import {
  Product,
  POSProfile,
  Shift,
  FieldInfo,
  Formula,
  PSVParty,
} from "../../types.js";
import { SmritiErrorBoundary } from "../ErrorBoundary.tsx";
import { WorkspaceLoadingSkeleton } from "../ui/index.ts";
import { useLayoutEngine, UXMode } from "../../layout_engine/layout_store.tsx";
import { RegularUxDashboard } from "../dashboard/RegularUxDashboard.tsx";
import { FocusedHomeWorkspace } from "../dashboard/FocusedHomeWorkspace.tsx";
const ClassicUxWorkspace = lazy(() => import("../dashboard/ClassicUxWorkspace.tsx").then(m => ({ default: m.ClassicUxWorkspace })));

// Synchronously imported (lightweight or frequently used)
import { FieldExplorerTab } from "../FieldExplorerTab.tsx";
import { FormulaRegistryTab } from "../FormulaRegistryTab.tsx";
import { PosProfilesTab } from "../PosProfilesTab.tsx";
import { WikiTab } from "../WikiTab.tsx";
import { DocumentSeriesTab } from "../DocumentSeriesTab.tsx";
import { FioriLaunchpad } from "../launchpad/FioriLaunchpad.tsx";
import { GuidedHome } from "../dashboard/GuidedHome.tsx";

// Lazy-loaded components (heavy feature modules)
const PsvTab = lazy(() => import("../PsvTab.tsx").then(m => ({ default: m.PsvTab })));
const CustomerMasterTab = lazy(() => import("../CustomerMasterTab.tsx").then(m => ({ default: m.CustomerMasterTab })));
const VendorMasterWs = lazy(() => import("../vendor/VendorMasterWs.tsx").then(m => ({ default: m.VendorMasterWs })));
const UserProfileTab = lazy(() => import("../UserProfileTab.tsx").then(m => ({ default: m.UserProfileTab })));
const AboutSmritiTab = lazy(() => import("../AboutSmritiTab.tsx").then(m => ({ default: m.AboutSmritiTab })));
const TaxInvoicePrintPage = lazy(() => import("../TaxInvoicePrintPag.tsx").then(m => ({ default: m.TaxInvoicePrintPage })));
const DevTrackerTab = lazy(() => import("../../modules/dev_tracker/ui/DevTrackerTab.tsx").then(m => ({ default: m.DevTrackerTab })));
const ClassicWorkspaceDirectory = lazy(() => import("../launchpad/ClassicWorkspaceDirectory.tsx").then(m => ({ default: m.ClassicWorkspaceDirectory })));
const SecurityAccessShell = lazy(() => import("../security/SecurityAccessShell.tsx").then(m => ({ default: m.SecurityAccessShell })));
const EWayBillManagementTab = lazy(() => import("../compliance/EWayBillManagementTab.tsx").then(m => ({ default: m.EWayBillManagementTab })));
const ReportDesignerTab = lazy(() => import("../ReportDesignerTab.tsx").then(m => ({ default: m.ReportDesignerTab })));
const PurchaseStudioTab = lazy(() => import("../PurchaseStudioTab.tsx").then(m => ({ default: m.PurchaseStudioTab })));
const GrnStudioTab = lazy(() => import("../GrnStudioTab.tsx").then(m => ({ default: m.GrnStudioTab })));
const ItemMasterWs = lazy(() => import("../itemMaster/ItemMasterWs.tsx").then(m => ({ default: m.ItemMasterWs })));
const BarcodeStudioTab = lazy(() => import("../BarcodeStudioTab.tsx").then(m => ({ default: m.BarcodeStudioTab })));
const BarcodeManagementTab = lazy(() => import("../BarcodeManagementTab.tsx").then(m => ({ default: m.BarcodeManagementTab })));
const MasterManagementTab = lazy(() => import("../MasterMgmtTab.tsx").then(m => ({ default: m.MasterManagementTab })));
const CrmStudioTab = lazy(() => import("../CrmStudioTab.tsx").then(m => ({ default: m.CrmStudioTab })));
const LoyaltyStudioTab = lazy(() => import("../LoyaltyStudioTab.tsx").then(m => ({ default: m.LoyaltyStudioTab })));
const ApprovalMatrixTab = lazy(() => import("../ApprovalMatrixTab.tsx").then(m => ({ default: m.ApprovalMatrixTab })));
const StaffManagementTab = lazy(() => import("../StaffManagementTab.tsx").then(m => ({ default: m.StaffManagementTab })));
const SalesPersonnelCatalogueWs = lazy(() => import("../staff/SalesPersonnelCatalogueWs.tsx").then(m => ({ default: m.SalesPersonnelCatalogueWs })));
const PrintStudioTab = lazy(() => import("../../print_engine/PrintStudioTab.tsx").then(m => ({ default: m.PrintStudioTab })));
const PrintHistoryTab = lazy(() => import("../../print_engine/PrintHistoryTab.tsx").then(m => ({ default: m.PrintHistoryTab })));
const TrainingAcademyTab = lazy(() => import("../training/TrainingAcademyTab.tsx").then(m => ({ default: m.TrainingAcademyTab })));
const AccountingSyncTab = lazy(() => import("../AccountingSyncTab.tsx").then(m => ({ default: m.AccountingSyncTab })));
const BusinessLedgerTab = lazy(() => import("../BusinessLedgerTab.tsx").then(m => ({ default: m.BusinessLedgerTab })));
const StockLedgerTab = lazy(() => import("../StockLedgerTab.tsx").then(m => ({ default: m.StockLedgerTab })));
const AuditLogsTab = lazy(() => import("../AuditLogsTab.tsx").then(m => ({ default: m.AuditLogsTab })));
const TermsEngineTab = lazy(() => import("../TermsEngineTab.tsx").then(m => ({ default: m.TermsEngineTab })));
const DataExchangeTab = lazy(() => import("../DataExchangeTab.tsx").then(m => ({ default: m.DataExchangeTab })));
const DatabaseManagerTab = lazy(() => import("../DatabaseManagerTab.tsx").then(m => ({ default: m.DatabaseManagerTab })));
const LegacyMigDashTab = lazy(() => import("../LegacyMigDashTab.tsx").then(m => ({ default: m.LegacyMigDashTab })));
const PhysicalStockTab = lazy(() => import("../PhysicalStockTab.tsx").then(m => ({ default: m.PhysicalStockTab })));
const StorePolicyStudio = lazy(() => import("../StorePolicyStudio.tsx").then(m => ({ default: m.StorePolicyStudio })));
const SmritiSystemParametersStudio = lazy(() => import("../setup/SmritiSystemParametersStudio.tsx").then(m => ({ default: m.SmritiSystemParametersStudio })));
const CompanyProfileStudio = lazy(() => import("../setup/CompanyProfileStudio.tsx").then(m => ({ default: m.CompanyProfileStudio })));
const SmritiSalesPromotionsStudio = lazy(() => import("../promotions/SmritiSalesPromotionsStudio.tsx").then(m => ({ default: m.SmritiSalesPromotionsStudio })));
const WmsStudioTab = lazy(() => import("../wms/WmsStudioTab.tsx").then(m => ({ default: m.WmsStudioTab })));
const SetupWizardTab = lazy(() => import("../SetupWizard/SetupWizardTab.tsx").then(m => ({ default: m.SetupWizardTab })));
const GuidedSetupWizard = lazy(() => import("../SetupWizard/GuidedSetupWizard.tsx").then(m => ({ default: m.GuidedSetupWizard })));
const MenuManagerStudioTab = lazy(() => import("../MenuManagerStudioTab.tsx").then(m => ({ default: m.MenuManagerStudioTab })));
const BillingWorkspace = lazy(() => import("../billing/BillingWorkspace.tsx").then(m => ({ default: m.BillingWorkspace })));
const DispatchInvoicingStudioTab = lazy(() => import("../sales/DispatchInvoicingStudioTab.tsx").then(m => ({ default: m.DispatchInvoicingStudioTab })));
const CommunicatorStudioTab = lazy(() => import("../communicator/CommunicatorStudioTab.tsx").then(m => ({ default: m.CommunicatorStudioTab })));
const SalesOrderTab = lazy(() => import("../sales/SalesOrderTab.tsx").then(m => ({ default: m.SalesOrderTab })));
const SupplierDashboardTab = lazy(() => import("../SupplierDashTab.tsx").then(m => ({ default: m.SupplierDashboardTab })));
const DocumentStudioScreen = lazy(() => import("../global/document/DocStudioScreen.tsx").then(m => ({ default: m.DocumentStudioScreen })));
const BulkImportSection = lazy(() => import("../BulkImportSection.tsx").then(m => ({ default: m.BulkImportSection })));
const DataBridgeWorkspace = lazy(() => import("../databridge/DataBridgeWorkspace.tsx").then(m => ({ default: m.DataBridgeWorkspace })));
const LegacyDeprecationTelemetryTab = lazy(() => import("../governance/LegacyDeprecationTelemetryTab.tsx").then(m => ({ default: m.LegacyDeprecationTelemetryTab })));
const AttendanceWorkspaceTab = lazy(() => import("../hr/AttendanceWorkspaceTab.tsx").then(m => ({ default: m.AttendanceWorkspaceTab })));
const LeaveManagementTab = lazy(() => import("../hr/LeaveManagementTab.tsx").then(m => ({ default: m.LeaveManagementTab })));
const CommissionWorkspaceTab = lazy(() => import("../hr/CommissionWorkspaceTab.tsx").then(m => ({ default: m.CommissionWorkspaceTab })));
const PriceRevisionStudioWorkspace = lazy(() => import("../pricing/PriceRevisionStudioWorkspace.tsx").then(m => ({ default: m.PriceRevisionStudioWorkspace })));
const SalesFactorsStudioTab = lazy(() => import("../pricing/SalesFactorsStudioTab.tsx").then(m => ({ default: m.SalesFactorsStudioTab })));
const CostTruthDashboardTab = lazy(() => import("../finance/CostTruthDashboardTab.tsx").then(m => ({ default: m.CostTruthDashboardTab })));
const CardClearingWorkspace = lazy(() => import("../finance/CardClearingWorkspace.tsx").then(m => ({ default: m.CardClearingWorkspace })));
const CreditSaleSettlementWorkspace = lazy(() => import("../finance/CreditSaleSettlementWorkspace.tsx").then(m => ({ default: m.CreditSaleSettlementWorkspace })));
const SalesAdviceSlipsWorkspace = lazy(() => import("../sales/SalesAdviceSlipsWorkspace.tsx").then(m => ({ default: m.SalesAdviceSlipsWorkspace })));
const WalkinRegisterWorkspace = lazy(() => import("../sales/WalkinRegisterWorkspace.tsx").then(m => ({ default: m.WalkinRegisterWorkspace })));
const ServiceOrderWorkspace = lazy(() => import("../sales/ServiceOrderWorkspace.tsx").then(m => ({ default: m.ServiceOrderWorkspace })));
const ItemTrackerWorkspace = lazy(() => import("../inventory/ItemTrackerWorkspace.tsx").then(m => ({ default: m.ItemTrackerWorkspace })));
const RemoteItemSearchWorkspace = lazy(() => import("../inventory/RemoteItemSearchWorkspace.tsx").then(m => ({ default: m.RemoteItemSearchWorkspace })));
const FranchiseeAccountsWorkspace = lazy(() => import("../finance/FranchiseeAccountsWorkspace.tsx").then(m => ({ default: m.FranchiseeAccountsWorkspace })));
const SupervisoryUtilitiesWorkspace = lazy(() => import("../admin/SupervisoryUtilitiesWorkspace.tsx").then(m => ({ default: m.SupervisoryUtilitiesWorkspace })));
const GstTaxMappingStudio = lazy(() => import("../catalogue/GstTaxMappingStudio.tsx").then(m => ({ default: m.GstTaxMappingStudio })));
const PaymentModesStudio = lazy(() => import("../catalogue/PaymentModesStudio.tsx").then(m => ({ default: m.PaymentModesStudio })));
const MerchandiseHierarchyTab = lazy(() => import("../catalogue/MerchandiseHierarchyTab.tsx").then(m => ({ default: m.MerchandiseHierarchyTab })));
const VisualReportsDashboardTab = lazy(() => import("../reports/VisualReportsDashboardTab.tsx").then(m => ({ default: m.VisualReportsDashboardTab })));
const ProcurementVisualReportsTab = lazy(() => import("../procurement/ProcurementVisualReportsTab.tsx").then(m => ({ default: m.ProcurementVisualReportsTab })));
const StoreDirectoryWs = lazy(() => import("../store/StoreDirectoryWs.tsx").then(m => ({ default: m.StoreDirectoryWs })));
const CorporateCustomer360 = lazy(() => import("../customer/corporate360/CorporateCustomer360.tsx").then(m => ({ default: m.CorporateCustomer360 })));
const SmritiCustomerPriceGroupWorkspace = lazy(() => import("../customer/CustPriceGroupDlg.tsx").then(m => ({ default: m.SmritiCustomerPriceGroupWorkspace })));
const BackupRestoreWorkspace = lazy(() => import("../backup/BackupRestoreWorkspace.tsx").then(m => ({ default: m.BackupRestoreWorkspace })));

export const TabLoadingFallback: React.FC = () => (
  <WorkspaceLoadingSkeleton label="Loading workspace..." />
);

export const mapModuleId = (id: string): string => {
  const map: Record<string, string> = {
    launchpad: "launchpad",
    item_master: "item-master",
    inventory: "stock-ledger",
    suppliers: "vendor-360",
    "supplier-mgmt": "vendor-360",
    "vendor-360": "vendor-360",
    "vendor-master": "vendor-360",
    vendor: "vendor-360",
    vendors: "vendor-360",
    supplier: "vendor-360",
    "supplier-directory": "vendor-360",
    "supplier_directory": "vendor-360",
    "vendor_directory": "vendor-360",
    reports: "report-designer",
    dev_tracker: "dev-tracker",
    system: "masters",
    settings: "profiles",
    about: "about-smriti",
    grn: "grn-studio",
    "grn-studio": "grn-studio",
    grn_studio: "grn-studio",
    "goods-receipt": "grn-studio",
    goods_receipt: "grn-studio",
    "material-inward": "grn-studio",
    material_inward: "grn-studio",
    "menu-manager": "menu-manager",
    menu_manager: "menu-manager",
    menu_studio: "menu-manager",
    "menu-studio": "menu-manager",
    "day-close": "day-close",
    day_close: "day-close",
    "day-end": "day-close",
    day_end: "day-close",
    "eod-report": "day-close",
    security: "security-management",
    security_management: "security-management",
    "sales-promotions": "sales-promotions",
    "promotions-studio": "sales-promotions",
    promotions: "sales-promotions",
    sales_promotions: "sales-promotions",
    "menu-sales-promotions": "sales-promotions",
    menu_access: "security-management",
    "menu-security": "security-management",
    "menu-dashboard": "dashboard",
    "menu-user-profile": "user-profile",
    "menu-wiki": "wiki",
    "menu-about-smriti": "about-smriti",
    "menu-dev-tracker": "dev-tracker",
    "menu-profiles": "profiles",
    "menu-wms": "wms",
    "goods-outwards": "goods-outwards",
    "goods-outwards-sizewise": "goods-outwards-sizewise",
    "stock-shifting": "stock-shifting",
    "store-godowns": "store-godowns",
    billing: "billing-workspace",
    "billing-workspace": "billing-workspace",
    billing_workspace: "billing-workspace",
    pos: "billing-workspace",
    "menu-pos": "billing-workspace",
    "menu-billing": "billing-workspace",
    "menu-desktop-billing": "billing-workspace",
    "create-tax-invoice": "billing-workspace",
    "dist-invoice": "billing-workspace",
    "tax-invoice": "billing-workspace",
    "credit-billing": "credit-billing",
    credit_billing: "credit-billing",
    "credit-sale": "credit-billing",
    "menu-credit-billing": "credit-billing",
    "credit-tax-invoice": "credit-note",
    credit_tax_invoice: "credit-note",
    "credit-note": "credit-note",
    credit_note: "credit-note",
    "sales-return": "credit-note",
    sales_return: "credit-note",
    "ewaybill-management": "ewaybill-management",
    ewaybill_management: "ewaybill-management",
    "eway-bill-management": "ewaybill-management",
    "menu-sales": "sales",
    "menu-customer-master": "customer-master",
    "customer-price-group": "customer-price-group",
    "customer_price_group": "customer-price-group",
    "cust-price-group": "customer-price-group",
    "menu-customer-price-group": "customer-price-group",
    "menu-crm": "crm",
    "menu-loyalty": "loyalty",
    "menu-inventory": "inventory",
    "menu-item-master": "item-master",
    "menu-price-revision": "price-revision",
    "price-revision": "price-revision",
    price_revision: "price-revision",
    "price-revisions": "price-revision",
    "pricing-revisions": "price-revision",
    "cost-truth": "cost-truth",
    cost_truth: "cost-truth",
    "cost-management": "cost-truth",
    cost_management: "cost-truth",
    "menu-cost-truth": "cost-truth",
    "menu-barcode": "barcode",
    "menu-barcode-management": "barcode-management",
    "barcode-management": "barcode-management",
    "menu-stock-ledger": "stock-ledger",
    "menu-purchase": "purchase",
    "menu-grn": "grn-studio",
    "menu-supplier-mgmt": "vendor-360",
    "menu-vendor-360": "vendor-360",
    "menu-business-ledger": "business-ledger",
    "menu-accounting-sync": "accounting-sync",
    "menu-reports": "report-designer",
    "menu-report-designer": "report-designer",
    "visual-reports": "visual-reports",
    "visual_reports": "visual-reports",
    "menu-visual-reports": "visual-reports",
    "visual-dashboard": "visual-reports",
    "visual-reports-dashboard": "visual-reports",
    "procurement-visual-reports": "procurement-visual-reports",
    "procurement_visual_reports": "procurement-visual-reports",
    "procurement-reports": "procurement-visual-reports",
    "purchase-visual-reports": "procurement-visual-reports",
    "menu-procurement-visual-reports": "procurement-visual-reports",
    "menu-masters": "masters",
    "size-management": "size-management",
    "size-mgmt": "size-management",
    size_management: "size-management",
    "gst-tax-master": "gst-tax-master",
    "tax-master": "gst-tax-master",
    "duties-taxes": "gst-tax-master",
    "hsn-master": "gst-tax-master",
    "gst-tax-purchase": "gst-tax-purchase",
    "gst-tax-masters": "gst-tax-masters",
    "gst-tax-revisions": "gst-tax-revisions",
    "payment-modes": "payment-modes",
    "payment-mode": "payment-modes",
    "menu-payment-modes": "payment-modes",
    "merchandise-hierarchy": "merchandise-hierarchy",
    "item-classification": "merchandise-hierarchy",
    "menu-ufe": "ufe",
    "menu-formulas": "formulas",
    "menu-psv": "psv",
    "menu-document-series": "document-series",
    "menu-print-studio": "print-studio",
    "menu-print-history": "print-history",
    "menu-terms-engine": "terms-engine",
    "sales-factors": "sales-factors",
    "sales_factors": "sales-factors",
    "factors": "sales-factors",
    "menu-sales-factors": "sales-factors",
    "menu-data-exchange": "data-exchange",
    "menu-staff-management": "staff-management",
    "system-parameters": "system-parameters",
    "menu-system-parameters": "system-parameters",
    "system_parameters": "system-parameters",
    "sysparam": "system-parameters",
    "personnel-catalogue": "personnel-catalogue",
    "menu-personnel-catalogue": "personnel-catalogue",
    "personnel-listing": "personnel-catalogue",
    "menu-attendance": "attendance-workspace",
    "menu-attendance-workspace": "attendance-workspace",
    "attendance-register": "attendance-workspace",
    "hr-attendance": "attendance-workspace",
    "menu-muster-roll": "muster-roll",
    "muster-roll": "muster-roll",
    "muster": "muster-roll",
    "hr-muster-roll": "muster-roll",
    "menu-wages": "wages",
    "wages": "wages",
    "payroll": "wages",
    "wage-reconciliation": "wages",
    "menu-approval-matrix": "approval-matrix",
    "company-profile": "company-profile",
    "company_profile": "company-profile",
    "company-settings": "company-profile",
    "company_settings": "company-profile",
    "menu-company-profile": "company-profile",
    "menu-company-settings": "company-profile",
    "menu-company-setup": "company-setup",
    "setup-wizard": "company-setup",
    "company-setup": "company-setup",
    "menu-audit-logs": "audit-logs",
    "b2b-dispatch-studio": "dispatch-studio",
    "dispatch-studio": "dispatch-studio",
    "dispatch": "dispatch-studio",
    "menu-dispatch-studio": "dispatch-studio",
    "communicator": "communicator",
    "communicator-studio": "communicator",
    "messaging": "communicator",
    "whatsapp": "communicator",
    "menu-communicator": "communicator",
    "sales-orders": "sales-orders",
    "sales-order": "sales-orders",
    "sales_orders": "sales-orders",
    "sales_order": "sales-orders",
    "menu-sales-orders": "sales-orders",
    "sales-order-conversion": "sales-order-conversion",
    "pending-order-closure": "pending-order-closure",
    "supplier-dashboard": "supplier-dashboard",
    "supplier_dashboard": "supplier-dashboard",
    "supplier-dash": "supplier-dashboard",
    "menu-supplier-dashboard": "supplier-dashboard",
    "propos": "propos-workspace",
    "propos-workspace": "propos-workspace",
    "propos-ws": "propos-workspace",
    "enterprise-billing-suite": "propos-workspace",
    "menu-propos": "propos-workspace",
    "document-studio": "document-studio",
    "doc-studio": "document-studio",
    "universal-doc-studio": "document-studio",
    "menu-doc-studio": "document-studio",
    "bulk-import-sheet": "bulk-import-sheet",
    "bulk-import": "bulk-import-sheet",
    "attribute-import-sheet": "bulk-import-sheet",
    "menu-bulk-import": "bulk-import-sheet",
    "databridge": "databridge",
    "data-bridge": "databridge",
    "menu-databridge": "databridge",
    "legacy-telemetry": "legacy-telemetry",
    "deprecation-telemetry": "legacy-telemetry",
    "legacy-deprecation-telemetry": "legacy-telemetry",
    "menu-legacy-telemetry": "legacy-telemetry",
    "store-directory": "store-directory",
    "store_directory": "store-directory",
    stores: "store-directory",
    "menu-store-directory": "store-directory",
    "brand-principal-visibility": "brand-principal-visibility",
    "menu-chain-visibility": "brand-principal-visibility",
    "chain-stock-matrix": "chain-stock-matrix",
    "stock-across-chain": "chain-stock-matrix",
    "franchisee-details": "franchisee-details",
    "corporate-customer-360": "corporate-customer-360",
    "customer-360": "corporate-customer-360",
    "corporate-360": "corporate-customer-360",
    "customer-profile": "corporate-customer-360",
    "menu-customer-360": "corporate-customer-360",
    "menu-customer-profile": "corporate-customer-360",
  };
  return map[id] || id;
};

export interface TabRendererContextProps {
  currentUser: {
    id?: string;
    role: string;
    name: string;
    passwordResetRequired?: boolean;
    companyId?: string;
    branchId?: string;
  } | null;
  products: Product[];
  profiles: POSProfile[];
  shifts: Shift[];
  fields: FieldInfo[];
  formulas: Formula[];
  psvParties: PSVParty[];
  fetchSystemState: () => Promise<void>;
  addNotification: (title: string, message: string, type?: any) => void;
  setActiveTab: (tab: string) => void;
  setSelectedFormula: (f: Formula | null) => void;
  markSetupCompleted: () => void;
  uxMode?: UXMode;
  isStandaloneTab?: boolean;
}

export const renderTabNode = (tabId: string, ctx: TabRendererContextProps): React.ReactNode => {
  const {
    currentUser,
    products,
    profiles,
    shifts,
    fields,
    formulas,
    psvParties,
    fetchSystemState,
    addNotification,
    setActiveTab,
    setSelectedFormula,
    markSetupCompleted,
    uxMode,
    isStandaloneTab,
  } = ctx;

  switch (tabId) {
    case "dashboard":
      return (
        <FocusedHomeWorkspace
          currentUser={currentUser}
          onNavigateTab={(tab) => setActiveTab(mapModuleId(tab))}
        />
      );
    case "workspaces":
    case "launchpad":
      if (uxMode === "classic") {
        return (
          <ClassicWorkspaceDirectory
            currentUser={currentUser}
            onSelectModule={(modId) => {
              setActiveTab(mapModuleId(modId));
            }}
            onNavigateTab={(tab) => {
              setActiveTab(mapModuleId(tab));
            }}
          />
        );
      }
      return (
        <FioriLaunchpad
          currentUser={currentUser}
          onSelectModule={(modId) => {
            setActiveTab(mapModuleId(modId));
          }}
          uxMode={uxMode}
        />
      );
    case "day-close":
    case "day-end":
    case "eod-report":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="RETAIL_POS"
          initialView="EOD_Z_REPORT"
        />
      );
    case "crm":
      return <CrmStudioTab currentUser={currentUser} />;
    case "customer-master":
      return <CustomerMasterTab currentUser={currentUser} onNotification={addNotification} />;
    case "customer-price-group":
      return (
        <SmritiCustomerPriceGroupWorkspace
          onNavigateModule={(modId) => setActiveTab(mapModuleId(modId))}
          onNotification={addNotification}
        />
      );
    case "loyalty":
      return <LoyaltyStudioTab currentUser={currentUser} />;
    case "staff-management":
      return (
        <StaffManagementTab
          currentUser={currentUser}
          onNotification={addNotification}
          onNavigate={(modId) => setActiveTab(mapModuleId(modId))}
        />
      );
    case "personnel-catalogue":
      return (
        <SalesPersonnelCatalogueWs
          currentUser={currentUser}
          onNotification={addNotification}
          onNavigate={(modId) => setActiveTab(mapModuleId(modId))}
        />
      );
    case "attendance-workspace":
    case "attendance-register":
    case "hr-attendance":
      return <AttendanceWorkspaceTab currentUser={currentUser} onNotification={addNotification} initialSection="register" />;
    case "muster-roll":
    case "muster":
    case "hr-muster-roll":
      return <AttendanceWorkspaceTab currentUser={currentUser} onNotification={addNotification} initialSection="muster_roll" />;
    case "wages":
    case "payroll":
    case "wage-reconciliation":
      return <AttendanceWorkspaceTab currentUser={currentUser} onNotification={addNotification} initialSection="wages" />;
    case "leave-management":
    case "staff-leave":
    case "hr-leave":
      return <LeaveManagementTab currentUser={currentUser} onNotification={addNotification} />;
    case "commission-workspace":
    case "staff-commission":
    case "hr-commission":
      return <CommissionWorkspaceTab currentUser={currentUser} onNotification={addNotification} />;
    case "user-profile":
      return <UserProfileTab />;
    case "ufe":
      return <FieldExplorerTab fields={fields} />;
    case "formulas":
      return (
        <FormulaRegistryTab
          formulas={formulas}
          onSelectFormula={(f) => setSelectedFormula(f)}
        />
      );
    case "psv":
      return <PsvTab psvParties={psvParties} currentUser={currentUser} />;
    case "billing-workspace":
    case "billing":
    case "pos":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="RETAIL_POS"
        />
      );
    case "credit-billing":
    case "credit-sale":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="CREDIT_BILLING"
        />
      );
    case "credit-tax-invoice":
    case "credit-note":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialView="SALES_MANAGEMENT"
        />
      );
    case "tax-invoice":
    case "dist-invoice":
    case "create-tax-invoice":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="B2B_DISTRIBUTOR"
          initialView="B2B_DISTRIBUTOR"
        />
      );
    case "sales":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialView="SALES_MANAGEMENT"
        />
      );
    case "ewaybill-management":
      return <EWayBillManagementTab onNotification={addNotification} />;
    case "purchase":
      return (
        <PurchaseStudioTab
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
          currentUser={currentUser}
          onNavigateTab={(tab) => setActiveTab(tab)}
        />
      );
    case "grn-studio":
    case "grn":
    case "goods-receipt":
    case "material-inward":
      return (
        <GrnStudioTab
          currentUser={currentUser}
          onNotification={addNotification}
          onClose={() => setActiveTab("purchase")}
          onNavigateTab={(tab) => setActiveTab(tab)}
        />
      );
    case "supplier-mgmt":
    case "vendor-360":
    case "vendor-master":
    case "vendors":
    case "supplier":
      return <VendorMasterWs currentUser={currentUser} onNotification={addNotification} />;
    case "reports":
    case "report-designer":
      return <ReportDesignerTab currentUser={currentUser} onNavigateTab={setActiveTab} />;
    case "item-master":
      return (
        <ItemMasterWs
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
          currentUser={currentUser}
          initialSubTab="registry"
        />
      );
    case "item-create-grid":
      return (
        <ItemMasterWs
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
          currentUser={currentUser}
          initialSubTab="excel-grid"
        />
      );
    case "price-revision":
    case "price_revision":
    case "price-revisions":
    case "pricing-revisions":
      return (
        <PriceRevisionStudioWorkspace
          currentUser={currentUser}
          onNotification={addNotification}
          onNavigateTab={(tab) => setActiveTab(tab)}
        />
      );
    case "profiles":
      return (
        <PosProfilesTab
          profiles={profiles}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
        />
      );
    case "wiki":
      return <WikiTab onNotification={addNotification} />;
    case "barcode":
      return (
        <BarcodeStudioTab
          currentUser={currentUser}
          products={products}
          onNotification={addNotification}
        />
      );
    case "barcode-management":
      return <BarcodeManagementTab />;
    case "masters":
      return <MasterManagementTab key="masters-default" initialType="department" onNotification={addNotification} currentUser={currentUser} />;
    case "size-management":
    case "size-mgmt":
      return <MasterManagementTab key="masters-size-mgmt" initialType="size_group_registry" onNotification={addNotification} currentUser={currentUser} />;
    case "gst-tax-master":
    case "tax-master":
    case "duties-taxes":
    case "hsn-master":
      return (
        <GstTaxMappingStudio
          key="gst-tax-mapping"
          initialTab="mapping"
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
        />
      );
    case "gst-tax-purchase":
      return (
        <GstTaxMappingStudio
          key="gst-tax-purchase"
          initialTab="purchase"
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
        />
      );
    case "gst-tax-masters":
      return (
        <GstTaxMappingStudio
          key="gst-tax-masters"
          initialTab="masters"
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
        />
      );
    case "gst-tax-revisions":
      return (
        <GstTaxMappingStudio
          key="gst-tax-revisions"
          initialTab="revisions"
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
        />
      );
    case "payment-modes":
    case "payment-mode":
      return <PaymentModesStudio onNotification={addNotification} />;
    case "merchandise-hierarchy":
    case "item-classification":
      return (
        <MerchandiseHierarchyTab
          products={products}
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
          onNavigateModule={(modId) => setActiveTab(mapModuleId(modId))}
        />
      );
    case "document-series":
      return <DocumentSeriesTab />;
    case "approval-matrix":
      return <ApprovalMatrixTab />;
    case "print-studio":
      return <PrintStudioTab />;
    case "print-history":
      return <PrintHistoryTab />;
    case "about-smriti":
      return <AboutSmritiTab />;
    case "tax-invoice-print":
    case "statutory-a4":
      return <TaxInvoicePrintPage />;
    case "training-academy":
      return <TrainingAcademyTab />;
    case "dev-tracker":
      return <DevTrackerTab />;
    case "accounting-sync":
      return <AccountingSyncTab />;
    case "business-ledger":
      return <BusinessLedgerTab currentUser={currentUser} />;
    case "cost-truth":
    case "cost-management":
    case "cost-truth-dashboard":
      return <CostTruthDashboardTab currentUser={currentUser} onNotification={addNotification} />;
    case "inventory":
    case "stock-ledger":
      return <StockLedgerTab currentUser={currentUser} />;
    case "audit-logs":
      return <AuditLogsTab />;
    case "terms-engine":
      return <TermsEngineTab />;
    case "sales-factors":
    case "sales_factors":
    case "factors":
      return (
        <SalesFactorsStudioTab
          currentUser={currentUser}
          onNotification={addNotification}
          onClose={() => setActiveTab("dashboard")}
        />
      );
    case "data-exchange":
      return <DataExchangeTab onNotification={addNotification} />;
    case "database-manager":
      return <DatabaseManagerTab onNotification={addNotification} />;
    case "backup-restore":
    case "backup":
    case "restore":
      return <BackupRestoreWorkspace />;
    case "legacy-migration":
      return <LegacyMigDashTab />;
    case "physical-stock":
    case "stock-count":
    case "physical-inventory":
      return <PhysicalStockTab />;
    case "store-policies":
    case "governed-policies":
    case "policy-studio":
      return <StorePolicyStudio />;
    case "system-parameters":
    case "parameters-studio":
    case "sys-params":
      return <SmritiSystemParametersStudio inline={true} onClose={() => setActiveTab("dashboard")} />;
    case "company-profile":
    case "company-settings":
      return <CompanyProfileStudio onClose={() => setActiveTab("dashboard")} onNotification={addNotification} />;
    case "sales-promotions":
    case "promotions-studio":
    case "promotions":
      return (
        <SmritiSalesPromotionsStudio
          onClose={() => setActiveTab("dashboard")}
          onNotification={addNotification}
          onNavigateModule={(modId) => setActiveTab(mapModuleId(modId))}
        />
      );
    case "goods-outwards":
    case "stock-transfers":
      return <WmsStudioTab currentUser={currentUser} initialMode="outwards" onNotification={addNotification} />;
    case "goods-outwards-sizewise":
      return <WmsStudioTab currentUser={currentUser} initialMode="outwards-sizewise" onNotification={addNotification} />;
    case "stock-shifting":
      return <WmsStudioTab currentUser={currentUser} initialMode="shifting" onNotification={addNotification} />;
    case "wms":
    case "wms-dashboard":
    case "warehouse-management":
      return <WmsStudioTab currentUser={currentUser} onNotification={addNotification} />;
    case "company-setup":
      return (
        <GuidedSetupWizard
          onComplete={() => {
            markSetupCompleted();
            addNotification("Setup Complete", "Welcome to SMRITI Retail OS dashboard!", "success");
            setActiveTab("dashboard");
          }} 
        />
      );
    case "menu-manager":
    case "menu-studio":
      return <MenuManagerStudioTab currentUser={currentUser} onNavigateTab={(t) => setActiveTab(t)} />;
    case "security-management":
      return (
        <SecurityAccessShell
          initialSection="users"
          onNavigateAway={() => setActiveTab("dashboard")}
        />
      );
    case "menu-access-control":
      return (
        <SecurityAccessShell
          initialSection="menu-access"
          onNavigateAway={() => setActiveTab("dashboard")}
        />
      );
    case "security-configuration":
      return (
        <SecurityAccessShell
          initialSection="security-config"
          onNavigateAway={() => setActiveTab("dashboard")}
        />
      );
    case "dispatch-studio":
    case "b2b-dispatch-studio":
    case "dispatch":
      return <DispatchInvoicingStudioTab currentUser={currentUser} onNotification={addNotification} />;
    case "communicator":
    case "communicator-studio":
    case "messaging":
    case "whatsapp":
      return <CommunicatorStudioTab onNotification={addNotification} />;
    case "sales-orders":
    case "sales-order":
    case "sales-order-conversion":
    case "pending-order-closure":
      return (
        <SalesOrderTab
          initialWorkspace={
            tabId === "sales-order-conversion"
              ? "conversion"
              : tabId === "pending-order-closure"
                ? "closure"
                : "console"
          }
          onPushToBilling={(selection) => {
            try {
              sessionStorage.setItem("smriti_pending_so_billing", JSON.stringify(selection));
            } catch {
              // ignore storage quota errors
            }
            setActiveTab("billing-workspace");
          }}
          onNotification={addNotification}
          onClose={() => setActiveTab("sales")}
        />
      );
    case "supplier-dashboard":
    case "supplier_dashboard":
    case "supplier-dash":
      return <SupplierDashboardTab currentUser={currentUser} onNotification={addNotification} />;
    case "propos-workspace":
    case "propos":
    case "propos-ws":
    case "enterprise-billing-suite":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          initialMode="RETAIL_POS"
          initialView="WORKSPACE"
        />
      );
    case "document-studio":
    case "doc-studio":
    case "universal-doc-studio":
      return (
        <DocumentStudioScreen
          config={{
            documentType: "SALES_INVOICE",
            title: "Universal Document Studio",
            subtitle: "Sales Invoice, Delivery Challan & Procurement Document Editor",
            partyType: "Customer",
            defaultWarehouse: "Main Central Warehouse",
            apiEndpoint: "/api/v1/invoices",
            primaryActionLabel: "Save & Post Invoice",
            showGstBreakdown: true,
            enableBatchTracking: true,
            enableSalesperson: true,
          }}
          onNotification={addNotification}
        />
      );
    case "bulk-import-sheet":
    case "bulk-import":
    case "attribute-import-sheet":
      return (
        <BulkImportSection
          onRefreshProducts={fetchSystemState}
          onNotification={addNotification}
        />
      );
    case "databridge":
    case "data-bridge":
      return <DataBridgeWorkspace currentUser={currentUser} onNotification={addNotification} />;
    case "legacy-telemetry":
    case "deprecation-telemetry":
    case "legacy-deprecation-telemetry":
      return <LegacyDeprecationTelemetryTab onNotification={addNotification} />;
    case "visual-reports":
    case "visual-dashboard":
    case "visual-reports-dashboard":
      return (
        <VisualReportsDashboardTab
          currentUser={currentUser}
          onNotification={addNotification}
          onNavigateTab={setActiveTab}
        />
      );
    case "procurement-visual-reports":
    case "procurement-reports":
    case "purchase-visual-reports":
      return (
        <ProcurementVisualReportsTab
          currentUser={currentUser}
          onNotification={addNotification}
          onNavigateTab={setActiveTab}
        />
      );
    case "store-godowns":
      return <StoreDirectoryWs key="godowns" initialTab="godowns" onNotification={addNotification} />;
    case "store-directory":
    case "store_directory":
    case "stores":
      return <StoreDirectoryWs key="network" initialTab="network" onNotification={addNotification} />;
    case "chain-stock-matrix":
      return <StoreDirectoryWs key="chain-stock" initialTab="chain-stock" onNotification={addNotification} />;
    case "brand-principal-visibility":
      return <StoreDirectoryWs key="visibility" initialTab="visibility" onNotification={addNotification} />;
    case "franchisee-details":
      return <StoreDirectoryWs key="franchisee" initialTab="franchisee" onNotification={addNotification} />;
    case "corporate-customer-360":
    case "customer-360":
    case "corporate-360":
    case "customer-profile":
      return (
        <CorporateCustomer360
          onBack={() => setActiveTab("customer-master")}
        />
      );
    case "till-open-drawer":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="RETAIL_POS"
          initialOpenModal="OPEN_DRAWER"
        />
      );
    case "till-reprint":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="RETAIL_POS"
          initialOpenModal="TILL_REPRINT"
        />
      );
    case "change-payment-mode":
      return (
        <BillingWorkspace
          products={products}
          profiles={profiles}
          shifts={shifts}
          currentUser={currentUser}
          onRefreshData={fetchSystemState}
          onNotification={addNotification}
          isStandaloneTab={Boolean(isStandaloneTab)}
          initialMode="RETAIL_POS"
          initialOpenModal="AMEND_TENDER"
        />
      );
    case "cc-submission":
      return <CardClearingWorkspace key="cc-sub" initialTab="SUBMISSION" onNotification={addNotification} />;
    case "cc-realisation":
      return <CardClearingWorkspace key="cc-real" initialTab="REALISATION" onNotification={addNotification} />;
    case "credit-sale-opening":
      return <CreditSaleSettlementWorkspace key="cs-open" initialTab="OPENING_BALANCE" onNotification={addNotification} />;
    case "credit-sale-clear-cn":
      return <CreditSaleSettlementWorkspace key="cs-cn" initialTab="CLEAR_CN" onNotification={addNotification} />;
    case "sales-advice-slips":
      return <SalesAdviceSlipsWorkspace key="sales-advice-slips" onNotification={addNotification} />;
    case "walkin-entry":
      return <WalkinRegisterWorkspace key="walkin-entry" onNotification={addNotification} />;
    case "service-order":
      return <ServiceOrderWorkspace key="service-order" onNotification={addNotification} />;
    case "item-tracker":
      return <ItemTrackerWorkspace key="item-tracker" onNotification={addNotification} />;
    case "remote-item-search":
      return <RemoteItemSearchWorkspace key="remote-item-search" onNotification={addNotification} />;
    case "fran-payments-ho":
      return <FranchiseeAccountsWorkspace key="fran-ho" initialTab="PAYMENTS_HO" onNotification={addNotification} />;
    case "fran-outstanding":
      return <FranchiseeAccountsWorkspace key="fran-out" initialTab="OUTSTANDING" onNotification={addNotification} />;
    case "fran-payin-slip":
      return <FranchiseeAccountsWorkspace key="fran-pis" initialTab="PAYIN_SLIP" onNotification={addNotification} />;
    case "sup-reopen-day":
      return <SupervisoryUtilitiesWorkspace key="sup-reopen" initialTab="REOPEN_DAY" onNotification={addNotification} />;
    case "sup-item-reclass":
      return <SupervisoryUtilitiesWorkspace key="sup-reclass" initialTab="RECLASSIFY" onNotification={addNotification} />;
    case "sup-tax-recompute":
      return <SupervisoryUtilitiesWorkspace key="sup-tax" initialTab="TAX_RECOMPUTE" onNotification={addNotification} />;
    case "sup-cost-variance":
      return <SupervisoryUtilitiesWorkspace key="sup-cost" initialTab="COST_VARIANCE" onNotification={addNotification} />;
    case "sup-data-rebuild":
    case "sup-year-end":
    case "sup-db-archival":
      return <SupervisoryUtilitiesWorkspace key={`sup-${tabId}`} initialTab="REBUILD_READINESS" onNotification={addNotification} />;
    default:
      return <div className="p-4 text-theme-muted font-mono text-xs">Tab {tabId} not found.</div>;
  }
};

export interface TabRendererProps extends TabRendererContextProps {
  tabId: string;
}

export const TabRenderer: React.FC<TabRendererProps> = (props) => {
  const { uxMode } = useLayoutEngine();
  const resolvedCtx: TabRendererContextProps = { ...props, uxMode: props.uxMode || uxMode };
  return (
    <SmritiErrorBoundary key={props.tabId} tabId={props.tabId} onNotification={props.addNotification}>
      <Suspense fallback={<TabLoadingFallback />}>
        <div
          key={`panel-${props.tabId}`}
          className="h-full w-full min-h-0 motion-safe:animate-[smritiFadeIn_160ms_ease-out]"
        >
          {renderTabNode(props.tabId, resolvedCtx)}
        </div>
      </Suspense>
    </SmritiErrorBoundary>
  );
};
