/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.89.0
 * Created      : 2026-08-21
 * Modified     : 2026-11-03
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Canonical Billing Engine
 * Source Module: Stitch Distributor Invoicing Terminal
 * Shared by the canonical Billing Workspace for POS, credit, wholesale, and tax invoices.
 */

import React, { useState, useEffect, useRef, useMemo, useCallback, Suspense } from "react";
import { Product, Customer, POSProfile, Shift } from "../../types.ts";
import { apiFetchV1, getTenantCompanyContext, normalizeBranchId, normalizeCompanyId } from "../../lib/apiFetchV1.ts";
import { toBusinessErrorMessage } from "../../lib/businessError.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import {
  buildDispatchFromPayload,
  fetchActiveDispatchWarehouses,
  pickDefaultDispatchWarehouse,
  type DispatchWarehouseOption,
} from "../../utils/dispatchWarehouse.ts";
import {
  shouldAllowDispatchOverride,
  useLocationUiConfig,
} from "../../utils/locationPreferences.ts";
import { ConfirmDialog } from "../ui/index.ts";
import { useF2Screen } from "../../context/F2DispatcherContext.tsx";
import type { LookupResult } from "../../context/F2DispatcherContext.tsx";
import type { SalesLineItem, SalesTransaction } from "../../domain/sales/transaction";
import { calculateLineTotal, recomputeTransaction } from "../../services/sales/transactionCalculator";
import {
  DEFAULT_TRANSPORTER_ROWS,
  DEFAULT_ADDON_ROWS,
  evaluateBillingStockPolicy,
  evaluateSmritiSalesmanPolicy,
  mapSalesFactorsToAdjustmentRows,
  parseShowAllDiscountsConfig,
  recomputeBillingCartForCustomer,
  resolveSmritiDefaultPaymentMode,
  validateSmritiLsqQty,
} from "./billingCalculationAdapter.ts";
export { DEFAULT_TRANSPORTER_ROWS, DEFAULT_ADDON_ROWS, mapSalesFactorsToAdjustmentRows };
import {
  buildBillingPreviewRequest,
  BillingPreviewRequest,
  BillingPreviewResult,
  prepareBillingPostingLines,
} from "./billingPreview.ts";
import { calculateSourceDiscountAmount } from "../../utils/sourceBillingDiscount.ts";
import { buildSalesOrderBillingCommitRequest } from "../../utils/sourceBillingCommit.ts";
import { 
  searchBackendCustomers, 
  searchBackendProducts, 
  AutoPopulateCustomerResult, 
  AutoPopulateProductResult 
} from "../../services/autoPopulateService.ts";
import { TypeaheadDrop, TypeaheadOption } from "../common/TypeaheadDrop.tsx";
import { resolveLiveShiftRegisterState } from "../../layout_engine/shellTelemetry.ts";
import { SmritiItemTypeaheadDropdown } from "../common/ItemTypeaheadDrop.tsx";
import {
  BillingLineItem,
  BillType,
  TransactionType,
  BillingHeaderState,
  BillingSummaryTotals,
  TransporterRow,
  AddonDeductionRow,
  SettlementPaymentRow,
  CustomerGSTRegistrationDTO,
  CustomerDeliveryLocationDTO,
  CustomerBillingLocationDTO,
  formatCorporateLocationAddress,
  resolveBillingPartyIdentity,
  toCanonicalPaymentMode,
  channelRequiresStoreLocation
} from "./types.ts";
import type { SmritiF2SelectedItem } from "./SmritiF2AdvancedItemSearch.tsx";
import type { SmritiBillLevelPromoState } from "./SmritiF6PromotionalDiscountsModal.tsx";
import { SmritiSalesFactor, SmritiSalesFactorService } from "../../services/smritiSalesFactorService.ts";
import {
  SmritiSalesPromotionService,
  ItemPromoResolutionResult
} from "../../services/smritiSalesPromotionService.ts";
import { smritiSystemParameterService } from "../../services/smritiSystemParameterService.ts";
import {
  SmritiBillPrefixService,
  BillPrefixResolveResult
} from "../../services/smritiBillPrefixService.ts";
import { TillCashStatusBadge } from "./propos/TillCashStatusBadge.tsx";
import { SmritiProPosHotkeysDlg } from "./propos/ProPosHotkeysDlg.tsx";
import { SmritiInvoiceSettlementModal } from "./InvoiceSettlementD.tsx";
import { BillingHelpModal, type BillingHelpSectionId } from "./BillingHelpModal.tsx";
import { canViewRawCost, DEFAULT_COST_MASK_CIPHER, encodeCostPrice } from "../../utils/costMask.ts";
import { SalesReturnService } from "../../services/salesReturnService.ts";
import type { ExchangeCreditNoteHandoff } from "./propos/ProPosSalesReturnD.tsx";
import type { ResolvedCartItem } from "./BarcodeCSVImportModal.tsx";
import type { SelectedSourceBilling } from "./modals/SourceBillingSelectionModal.tsx";

const SmritiF2AdvancedItemSearch = React.lazy(() =>
  import("./SmritiF2AdvancedItemSearch.tsx").then((m) => ({ default: m.SmritiF2AdvancedItemSearch }))
);
const SmritiF6PromotionalDiscountsModal = React.lazy(() =>
  import("./SmritiF6PromotionalDiscountsModal.tsx").then((m) => ({ default: m.SmritiF6PromotionalDiscountsModal }))
);
const SmritiDefineSalesPromotionsModal = React.lazy(() =>
  import("./SmritiDefineSalesPromotionsModal.tsx").then((m) => ({ default: m.SmritiDefineSalesPromotionsModal }))
);
const SmritiDefineSalesFactorsModal = React.lazy(() =>
  import("../pricing/SmritiDefineSalesFactorsModal.tsx").then((m) => ({ default: m.SmritiDefineSalesFactorsModal }))
);
const SmritiDefineBillPrefixModal = React.lazy(() =>
  import("./SmritiDefineBillPrefixModal.tsx").then((m) => ({ default: m.SmritiDefineBillPrefixModal }))
);
const BarcodeCSVImportModal = React.lazy(() =>
  import("./BarcodeCSVImportModal.tsx").then((m) => ({ default: m.BarcodeCSVImportModal }))
);
const BulkAddItemsModal = React.lazy(() =>
  import("./modals/BulkAddItemsModal.tsx").then((m) => ({ default: m.BulkAddItemsModal }))
);
const SourceBillingSelectionModal = React.lazy(() =>
  import("./modals/SourceBillingSelectionModal.tsx").then((m) => ({ default: m.SourceBillingSelectionModal }))
);
const OrderRecallModal = React.lazy(() =>
  import("./modals/OrderRecallModal.tsx").then((m) => ({ default: m.OrderRecallModal }))
);
import { BillingGridColumnSettings } from "./BillingGridColumnSettings.tsx";
import {
  DEFAULT_BILLING_GRID_LAYOUT,
  getVisibleBillingGridColumns,
  normalizeBillingGridLayout,
  type BillingGridLayout,
} from "./billingGridPreferences.ts";
import { SalesOrderFulfillmentGrid } from "./SalesOrderFulfillmentGrid.tsx";
import {
  applySourceBarcodeQuantityRows,
  type SourceBarcodeQuantityResult,
} from "../../utils/sourceBillingQuantities.ts";
import { PrintPreviewModal } from "../PrintPreviewModal.tsx";
import type { InvoicingBrowserTab } from "./InvoicingTransactionBrowserModal.tsx";

const InvoicingTransactionBrowserModal = React.lazy(() =>
  import("./InvoicingTransactionBrowserModal.tsx").then((m) => ({ default: m.InvoicingTransactionBrowserModal }))
);
import { TransactionAttachmentPanel } from "../common/TransactionAttachmentPanel.tsx";
import type { TransactionAttachment } from "../../domain/attachment";
import { BillingMobileCartCards } from "./BillingMobileCartCards.tsx";
import { 
  Download, 
  History, 
  Search, 
  Plus, 
  Trash2, 
  X, 
  FileText, 
  Truck, 
  CreditCard, 
  Receipt,
  UserPlus,
  Printer,
  RotateCcw,
  Bell,
  Settings,
  HelpCircle,
  Clock,
  User,
  Maximize2,
  Minimize2,
  ExternalLink,
  Paperclip,
  Banknote,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Check,
  Edit2,
  FilePlus,
  Save,
  Menu,
  MoreHorizontal,
  Package,
  Barcode,
  Users,
  Percent,
  Share2
} from "lucide-react";

interface SmritiBillingTerminalProps {
  products?: Product[];
  customers?: Customer[];
  profiles?: POSProfile[];
  shifts?: Shift[];
  currentUser?: { id?: string; role: string; name: string; companyId?: string; branchId?: string } | null;
  onRefreshData?: () => void;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info") => void;
  isStandaloneTab?: boolean;
  initialTransaction?: TransactionType;
  initialSalesChannel?: string;
  onOpenSalesDocuments?: () => void;
  onOpenPackingSlips?: (customerId?: string) => void;
  onOpenConsolidatedBilling?: () => void;
  onOpenBillingConfiguration?: () => void;
  onOpenShiftReports?: () => void;
  onOpenEodReport?: () => void;
  onOpenShiftManager?: () => void;
  onOpenHotkeys?: (section?: BillingHelpSectionId) => void;
  onOpenCashDrawer?: () => void;
  onOpenCashLift?: () => void;
  onOpenTillReprint?: () => void;
  onOpenReprint?: () => void;
  onOpenReferencedReturn?: () => void;
  onOpenBlindReturn?: () => void;
  onOpenAmendTender?: () => void;
  activeExchangeCreditNote?: ExchangeCreditNoteHandoff | null;
  onExchangeCreditNoteConsumed?: (creditNoteNo: string) => void;
}

interface BillingSalespersonOption {
  id: string;
  code: string;
  name: string;
  status?: string;
  role?: string;
  allowInBilling?: boolean;
}

interface BillingGridPreferencesResponse {
  preferences?: { billingGridLayout?: unknown } | string;
  preferences_json?: string;
}

interface ResolvedBillingTransactionPolicy {
  configuration?: {
    allowed_sales_channels?: string[];
    allowed_source_types?: string[];
    allowed_bill_types?: string[];
    allowed_transactions?: string[];
    default_sales_channel?: string | null;
    default_transaction?: "CASH" | "CREDIT" | "";
    default_source_type?: string;
    default_bill_type?: string;
    customer_selection_required?: boolean;
    default_scan_mode?: "AUTO_ADD" | "EDIT_THEN_ADD" | "CONFIRM_PRODUCT";
    // Billing Price Level Governance
    default_price_level?: "MRP" | "SELLING_PRICE" | "WHOLESALE_PRICE" | "PRICE_BOOK";
    cashier_price_override?: "DISABLED" | "ALLOWED" | "AUTHORIZED_ONLY";
  };
  customer?: {
    default_sales_channel?: string;
    channel_conflict?: boolean;
    default_transaction?: "CASH" | "CREDIT" | "";
    allowed_transactions?: string[];
    credit_limit?: number;
    credit_days?: number;
    outstanding?: number;
    available_credit?: number | null;
    unlimited_credit?: boolean;
    credit_hold?: boolean;
    require_po_number?: boolean;
    can_override_credit?: boolean;
    allow_credit_override?: boolean;
    default_transaction_permitted?: boolean;
    configuration_warning?: string | null;
    can_change_transaction_mode?: boolean;
  } | null;
  allowed_transactions?: string[];
  default_transaction?: "CASH" | "CREDIT" | "";
  default_transaction_permitted?: boolean;
  configuration_warning?: string | null;
  can_change_transaction_mode?: boolean;
}


export const BillingTerm: React.FC<SmritiBillingTerminalProps> = ({
  products = [],
  profiles = [],
  shifts = [],
  currentUser,
  onRefreshData,
  onNotification,
  isStandaloneTab = false,
  initialTransaction = "Credit",
  initialSalesChannel = "B2B_WHOLESALE",
  onOpenSalesDocuments,
  onOpenPackingSlips,
  onOpenConsolidatedBilling,
  onOpenBillingConfiguration,
  onOpenShiftReports,
  onOpenEodReport,
  onOpenShiftManager,
  onOpenHotkeys,
  onOpenCashDrawer,
  onOpenCashLift,
  onOpenTillReprint,
  onOpenReprint,
  onOpenReferencedReturn,
  onOpenBlindReturn,
  onOpenAmendTender,
  activeExchangeCreditNote = null,
  onExchangeCreditNoteConsumed,
}) => {
  const settlementIdempotencyKeyRef = useRef<{ key: string; fingerprint: string } | null>(null);
  const onNotificationRef = useRef(onNotification);
  onNotificationRef.current = onNotification;
  const [systemParametersVersion, setSystemParametersVersion] = useState(0);

  // Main Line Items Table State
  const [items, setItems] = useState<BillingLineItem[]>([]);
  const [selectedRowIndex, setSelectedRowIndex] = useState<number>(-1);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [billingGridLayout, setBillingGridLayout] = useState<BillingGridLayout>(
    () => normalizeBillingGridLayout(DEFAULT_BILLING_GRID_LAYOUT)
  );
  const [savedBillingGridLayout, setSavedBillingGridLayout] = useState<BillingGridLayout>(
    () => normalizeBillingGridLayout(DEFAULT_BILLING_GRID_LAYOUT)
  );
  const [billingPreferenceUserId, setBillingPreferenceUserId] = useState<string | null>(() => currentUser?.id || null);
  const currentUserId = currentUser?.id;
  const hasAuthenticatedUser = Boolean(currentUser);
  const [savingBillingGridLayout, setSavingBillingGridLayout] = useState(false);
  const [customerPOs, setCustomerPOs] = useState<any[]>([]);
  const [selectedCustomerPO, setSelectedCustomerPO] = useState<any | null>(null);
  const [isLoadingCustomerPOs, setIsLoadingCustomerPOs] = useState(false);
  const [customerPOError, setCustomerPOError] = useState<string | null>(null);
  const customerPORequestIdRef = useRef(0);
  const [sourceAvailability, setSourceAvailability] = useState<{
    loading: boolean;
    counts: { salesOrders: number; packingSlips: number; parkedCarts: number; drafts: number };
    errors: string[];
  }>({ loading: false, counts: { salesOrders: 0, packingSlips: 0, parkedCarts: 0, drafts: 0 }, errors: [] });
  const [sourceBillingModalType, setSourceBillingModalType] = useState<"SALES_ORDER" | "PACKING_SLIP" | null>(null);
  const [showOrderRecallModal, setShowOrderRecallModal] = useState(false);
  const [sourceBillingSelection, setSourceBillingSelection] = useState<SelectedSourceBilling | null>(null);
  const [sourceOrderValidationEnabled, setSourceOrderValidationEnabled] = useState(true);
  const [sourceOrderRejectedRows, setSourceOrderRejectedRows] = useState<SourceBarcodeQuantityResult["rejectedRows"]>([]);
  const isSalesOrderSourceBilling = sourceBillingSelection?.sourceType === "SALES_ORDER";
  const isConsolidatedSalesOrderBilling = Boolean(
    isSalesOrderSourceBilling
    && sourceBillingSelection.documentIds.length > 1
  );
  const selectedSourceStockWarnings = useMemo(() => {
    if (!sourceBillingSelection) return [];
    const preparedLines = new Map(sourceBillingSelection.prepared.lines.map(line => [line.source_line_id, line]));
    const totals = new Map<string, { code: string; required: number; onHand: number }>();
    for (const selected of sourceBillingSelection.lines) {
      const line = preparedLines.get(selected.sourceLineId);
      if (!line || line.stock_on_hand == null) continue;
      const total = totals.get(line.product_id) || {
        code: line.code,
        required: 0,
        onHand: Number(line.stock_on_hand),
      };
      total.required += selected.quantity;
      totals.set(line.product_id, total);
    }
    return [...totals.values()]
      .filter(stock => stock.required > stock.onHand)
      .map(stock => `${stock.code}: selected ${stock.required}, current stock ${stock.onHand}.`);
  }, [sourceBillingSelection]);
  const [transactionBrowserTab, setTransactionBrowserTab] = useState<InvoicingBrowserTab>("INVOICES");
  const [transactionBrowserInvoiceStatus, setTransactionBrowserInvoiceStatus] = useState<string | undefined>();
  const [transactionBrowserOpenVersion, setTransactionBrowserOpenVersion] = useState(0);
  const [showAdvancedMoreMenu, setShowAdvancedMoreMenu] = useState(false);

  useEffect(() => {
    if (!hasAuthenticatedUser) {
      setBillingPreferenceUserId(null);
      return;
    }
    const defaultLayout = normalizeBillingGridLayout(DEFAULT_BILLING_GRID_LAYOUT);
    setBillingGridLayout(defaultLayout);
    setSavedBillingGridLayout(defaultLayout);
    let active = true;
    const loadPreferences = async () => {
      try {
        const userId = currentUserId || (await apiFetchV1<{ id?: string }>("/auth/me")).id;
        if (!userId) throw new Error("The authenticated user ID was not returned.");
        if (!active) return;
        setBillingPreferenceUserId(userId);
        const user = await apiFetchV1<BillingGridPreferencesResponse>(`/users/${encodeURIComponent(userId)}`);
        if (!active) return;
        const preferences = user?.preferences ?? user?.preferences_json ?? {};
        const savedLayout = typeof preferences === "string"
          ? JSON.parse(preferences).billingGridLayout
          : preferences.billingGridLayout;
        if (savedLayout) {
          const normalizedLayout = normalizeBillingGridLayout(savedLayout);
          setBillingGridLayout(normalizedLayout);
          setSavedBillingGridLayout(normalizedLayout);
        }
      } catch (error) {
        if (!active) return;
        console.error("[BillingTerm] Billing grid preferences could not be loaded:", error);
        onNotificationRef.current?.(
          "Grid Layout Could Not Be Loaded",
          "The default billing grid layout is active. Check your connection or user permissions.",
          "error"
        );
      }
    };
    void loadPreferences();
    return () => { active = false; };
  }, [currentUserId, hasAuthenticatedUser]);

  const persistBillingGridLayout = async (layout: BillingGridLayout) => {
    const userId = billingPreferenceUserId || currentUser?.id;
    if (!userId) {
      onNotification?.("Grid Layout Not Saved", "Your user profile is still loading. Retry after it finishes loading.", "error");
      return;
    }
    setSavingBillingGridLayout(true);
    try {
      await apiFetchV1(`/users/${encodeURIComponent(userId)}/preferences`, {
        method: "PUT",
        body: JSON.stringify({ billingGridLayout: normalizeBillingGridLayout(layout) }),
      });
      const normalizedLayout = normalizeBillingGridLayout(layout);
      setBillingGridLayout(normalizedLayout);
      setSavedBillingGridLayout(normalizedLayout);
      onNotification?.("Grid Layout Saved", "Your billing grid layout is saved to your user profile.", "success");
    } catch (error) {
      console.error("[BillingTerm] Billing grid preferences could not be saved:", error);
      onNotification?.(
        "Grid Layout Not Saved",
        toFriendlyError(error, "We couldn't save your billing grid layout. Please try again."),
        "error"
      );
    } finally {
      setSavingBillingGridLayout(false);
    }
  };

  // Header State
  const [headerState, setHeaderState] = useState<BillingHeaderState>({
    billType: "Product",
    transaction: initialTransaction,
    docPrefix: "",
    docNo: "",
    billDate: new Date().toLocaleDateString("en-GB"),
    customer: null,
    salesStaff: currentUser?.name || "",
    remarks: "",
    billedPartyGstinId: null,
    billedGstin: null,
    deliveryLocationId: null,
    deliveryStoreCode: null,
    deliveryGstin: null,
    deliveryLocationSnapshot: null,
    placeOfSupplyCode: null,
    poReference: "",
    billingSource: "DIRECT",
    customerPoId: null,
    salesChannel: initialSalesChannel,
    psvPartyId: null,
    dispatchFromLocationId: null,
    dispatchFromName: null,
    dispatchFromSnapshot: null
  });
  const [dispatchWarehouses, setDispatchWarehouses] = useState<DispatchWarehouseOption[]>([]);
  const locationUi = useLocationUiConfig();
  const activeDispatchWarehouse = useMemo(
    () =>
      dispatchWarehouses.find((w) => w.id === headerState.dispatchFromLocationId) || null,
    [dispatchWarehouses, headerState.dispatchFromLocationId]
  );
  const showDispatchOverrideSelect = shouldAllowDispatchOverride(
    dispatchWarehouses.length,
    locationUi
  );
  const [billingTransactionPolicy, setBillingTransactionPolicy] = useState<ResolvedBillingTransactionPolicy | null>(null);
  const [billingPolicyLoading, setBillingPolicyLoading] = useState(false);
  const [billingPolicyError, setBillingPolicyError] = useState<string | null>(null);
  const [creditOverrideReason, setCreditOverrideReason] = useState("");
  const [transactionModeConfirmed, setTransactionModeConfirmed] = useState(false);
  const billingPolicyRequestIdRef = useRef(0);
  const loadBillingTransactionPolicy = useCallback(async (customerId?: string | null) => {
    const requestId = ++billingPolicyRequestIdRef.current;
    setBillingPolicyLoading(true);
    setBillingPolicyError(null);
    try {
      const query = customerId ? `?customer_id=${encodeURIComponent(customerId)}` : "";
      const resolved = await apiFetchV1<ResolvedBillingTransactionPolicy>(`/billing/transaction-policy${query}`);
      if (requestId !== billingPolicyRequestIdRef.current) return;
      setBillingTransactionPolicy(resolved);
      const configuration = resolved.configuration || {};
      const customerPolicy = resolved.customer;
      const allowedChannels = configuration.allowed_sales_channels || [];
      const allowedSources = configuration.allowed_source_types || [];
      const allowedBillTypes = configuration.allowed_bill_types || [];
      const allowedTransactions = customerPolicy?.allowed_transactions
        || resolved.allowed_transactions
        || configuration.allowed_transactions
        || [];
      const defaultChannel = customerPolicy?.default_sales_channel
        || configuration.default_sales_channel
        || initialSalesChannel;
      const defaultSource = configuration.default_source_type || "DIRECT";
      const defaultBillType = configuration.default_bill_type || "Product";
      const defaultTransaction = customerPolicy?.default_transaction
        || resolved.default_transaction
        || configuration.default_transaction
        || "";
      const defaultTransactionPermitted = customerPolicy?.default_transaction_permitted
        ?? resolved.default_transaction_permitted
        ?? allowedTransactions.includes(defaultTransaction);
      setHeaderState(previous => ({
        ...previous,
        salesChannel: allowedChannels.includes(defaultChannel)
          ? defaultChannel
          : (allowedChannels.includes(configuration.default_sales_channel || "") ? configuration.default_sales_channel! : previous.salesChannel),
        billingSource: allowedSources.includes(defaultSource)
          ? defaultSource as BillingHeaderState["billingSource"]
          : previous.billingSource,
        billType: allowedBillTypes.some(value => value.toLowerCase() === defaultBillType.toLowerCase())
          ? defaultBillType as BillType
          : (allowedBillTypes[0] as BillType) || previous.billType,
        transaction: defaultTransactionPermitted && defaultTransaction === "CREDIT"
          ? "Credit"
          : defaultTransactionPermitted && defaultTransaction === "CASH"
            ? "Cash"
            : previous.transaction,
      }));
      setTransactionModeConfirmed(false);
      setCreditOverrideReason("");
    } catch (error) {
      if (requestId === billingPolicyRequestIdRef.current) {
        setBillingTransactionPolicy(null);
        console.error("[BillingTerm] Billing policy resolution failed:", error);
        setBillingPolicyError("Billing policy could not be loaded.");
      }
    } finally {
      if (requestId === billingPolicyRequestIdRef.current) setBillingPolicyLoading(false);
    }
  }, [currentUser?.branchId, currentUser?.companyId, initialSalesChannel]);
  const [salespeople, setSalespeople] = useState<BillingSalespersonOption[]>([]);
  const [salespeopleError, setSalespeopleError] = useState<string | null>(null);

  useEffect(() => {
    void loadBillingTransactionPolicy(headerState.customer?.id);
    return () => {
      billingPolicyRequestIdRef.current += 1;
    };
  }, [headerState.customer?.id, loadBillingTransactionPolicy]);

  useEffect(() => {
    let isMounted = true;
    apiFetchV1<{ items?: BillingSalespersonOption[] }>("/staff?for_billing=true&limit=200")
      .then(response => {
        const records = Array.isArray(response) ? response : response?.items;
        if (!Array.isArray(records)) {
          throw new Error("Staff directory returned an unsupported response.");
        }
        if (isMounted) {
          setSalespeople(records.filter(person =>
            Boolean(person.name)
            && String(person.status || "Active").toUpperCase() === "ACTIVE"
            && person.allowInBilling !== false
          ));
          setSalespeopleError(null);
        }
      })
      .catch(error => {
        if (isMounted) {
          setSalespeopleError(toFriendlyError(error, "We couldn't load the staff directory right now."));
        }
      });
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    void fetchActiveDispatchWarehouses().then(warehouses => {
      if (!isMounted) return;
      setDispatchWarehouses(warehouses);
      const defaultWh = pickDefaultDispatchWarehouse(warehouses, currentUser?.branchId);
      if (defaultWh) {
        const built = buildDispatchFromPayload(defaultWh);
        setHeaderState(prev =>
          prev.dispatchFromLocationId
            ? prev
            : {
                ...prev,
                dispatchFromLocationId: built.locationId,
                dispatchFromName: `${defaultWh.code} · ${built.locationName}`,
                dispatchFromSnapshot: built.snapshot,
              }
        );
      }
    });
    return () => {
      isMounted = false;
    };
  }, [currentUser?.branchId]);

  const isStoreLocationRequired = useMemo(() => {
    const channelKey = (headerState.salesChannel || "B2B_WHOLESALE").toUpperCase();
    const sysParamKey = `SMRITI.SALES.CHANNEL.${channelKey}.REQUIRES_STORE_LOCATION`;
    const sysParamVal = smritiSystemParameterService.getValue<boolean | null>(sysParamKey, null);
    return channelRequiresStoreLocation(headerState.salesChannel, sysParamVal);
  }, [headerState.salesChannel, systemParametersVersion]);

  const loadCustomerPOs = async (customerId: string) => {
    const requestId = ++customerPORequestIdRef.current;
    if (!customerId || customerId === "CUST-WALKIN") {
      setCustomerPOs([]);
      setSelectedCustomerPO(null);
      setCustomerPOError(null);
      setIsLoadingCustomerPOs(false);
      return;
    }
    setIsLoadingCustomerPOs(true);
    setCustomerPOs([]);
    setSelectedCustomerPO(null);
    setCustomerPOError(null);
    try {
      const response = await apiFetchV1<any>(`/sales/customer-pos?customer_id=${encodeURIComponent(customerId)}&status=OPEN`);
      if (requestId !== customerPORequestIdRef.current) return;
      setCustomerPOs(Array.isArray(response) ? response : response?.items || []);
    } catch (error) {
      if (requestId !== customerPORequestIdRef.current) return;
      setCustomerPOs([]);
      setCustomerPOError(toFriendlyError(error, "We couldn't load customer purchase orders right now."));
    } finally {
      if (requestId === customerPORequestIdRef.current) setIsLoadingCustomerPOs(false);
    }
  };

  const selectCustomerPO = async (poId: string) => {
    if (!poId) {
      setSelectedCustomerPO(null);
      setItems([]);
      setHeaderState(prev => ({ ...prev, customerPoId: null, poReference: "" }));
      return;
    }
    if (selectedCustomerPO?.id === poId) return;
    if (items.length > 0) {
      onNotification?.(
        "Current Bill Preserved",
        "Remove the current bill lines before selecting a different Customer PO.",
        "info"
      );
      return;
    }
    try {
      const po = await apiFetchV1<any>(`/sales/customer-pos/${poId}`);
      setSelectedCustomerPO(po);
      setHeaderState(prev => ({ ...prev, customerPoId: po.id, poReference: po.po_number, billingSource: "CUSTOMER_PO" }));
      setItems((po.lines || []).filter((line: any) => Number(line.quantity_remaining || 0) > 0).map((line: any, index: number) => ({
        id: `customer-po-${line.id}`,
        sNo: index + 1,
        stockNo: line.code,
        barcode: line.code,
        itemDescription: line.description,
        article: line.article_no || line.articleNo || line.style_code || line.styleCode || line.article || line.style,
        color: line.color || line.colour || line.variant_color || line.variantColor,
        size: line.size || line.variant_size || line.variantSize,
        rate: Number(line.unit_price || 0),
        qty: Number(line.quantity_remaining || 0),
        value: Number(line.unit_price || 0) * Number(line.quantity_remaining || 0),
        discCode: "",
        discQty: 0,
        discPercent: 0,
        discAmt: 0,
        total: Number(line.unit_price || 0) * Number(line.quantity_remaining || 0),
        salesStaff: headerState.salesStaff,
        productId: line.product_id,
        hsnCode: line.hsn_code,
        gstPercentage: Number(line.gst_rate || 18),
        customerPoLineId: line.id
      })));
    } catch (error: any) {
      onNotification?.("Customer PO Unavailable", error?.message || "Unable to load the selected Customer PO.", "error");
    }
  };

  const handleBillingSourceChoice = (
    choice: "DIRECT" | "CUSTOMER_PO" | "SALES_ORDER" | "PACKING_SLIP"
  ) => {
    if (!headerState.customer && choice !== "DIRECT") {
      onNotification?.("Customer Required", "Select the customer account before choosing an order or customer purchase order.", "error");
      return;
    }

    if (choice === "DIRECT") {
      if (sourceBillingSelection) {
        setSourceBillingSelection(null);
        setShowBillSummaryBreakdown(true);
        setShowBillingHeaderDetails(true);
        setSourceOrderValidationEnabled(true);
        setSourceOrderRejectedRows([]);
        setItems([]);
        setSelectedCustomerPO(null);
        setHeaderState(prev => ({ ...prev, billingSource: "DIRECT", customerPoId: null, poReference: "" }));
        onNotification?.("Source Cleared", "The source-backed lines were cleared. Add direct invoice lines to continue.", "info");
        return;
      }
      if (headerState.billingSource === "CUSTOMER_PO" && items.length > 0) {
        onNotification?.(
          "Customer PO Lines Preserved",
          "Remove the Customer PO lines before switching this bill to Direct Invoice.",
          "info"
        );
        return;
      }
      setHeaderState(prev => ({ ...prev, billingSource: "DIRECT", customerPoId: null, poReference: "" }));
      setSelectedCustomerPO(null);
      setShowMoreDetails(false);
      return;
    }
    if (choice === "CUSTOMER_PO") {
      if (headerState.billingSource === "CUSTOMER_PO" && headerState.customerPoId) {
        setShowMoreDetails(true);
        return;
      }
      if (items.length > 0) {
        onNotification?.(
          "Current Bill Preserved",
          "Remove the current bill lines before switching to Customer Purchase Order.",
          "info"
        );
        return;
      }
      setHeaderState(prev => ({ ...prev, billingSource: "CUSTOMER_PO", customerPoId: null, poReference: "" }));
      setSelectedCustomerPO(null);
      setShowMoreDetails(true);
      return;
    }
    if (choice === "SALES_ORDER") {
      if (activeDraftId) {
        onNotification?.("Draft Invoice Active", "Submit or cancel the current draft before starting source-based billing.", "error");
        return;
      }
      if (items.length > 0) {
        onNotification?.("Active Bill Preserved", "Remove or finish the current bill before selecting a Sales Order.", "info");
        return;
      }
      setSelectedCustomerPO(null);
      setHeaderState(prev => ({ ...prev, billingSource: "SALES_ORDER", customerPoId: null }));
      setSourceBillingModalType("SALES_ORDER");
      return;
    }

    if (activeDraftId) {
      onNotification?.("Draft Invoice Active", "Submit or cancel the current draft before starting source-based billing.", "error");
      return;
    }
    if (items.length > 0) {
      onNotification?.("Active Bill Preserved", "Remove or finish the current bill before selecting a Packing Slip.", "info");
      return;
    }
    setSelectedCustomerPO(null);
    setHeaderState(prev => ({ ...prev, billingSource: "PACKING_SLIP_CONSOLIDATED", customerPoId: null }));
    setSourceBillingModalType("PACKING_SLIP");
  };

  const buildSourceCartItems = (source: SelectedSourceBilling): BillingLineItem[] => {
    const linesById = new Map(source.prepared.lines.map(line => [line.source_line_id, line]));
    return source.lines.flatMap((selected, index) => {
      const line = linesById.get(selected.sourceLineId);
      if (!line) return [];
      const quantity = selected.quantity;
      const rate = Number(line.unit_price || 0);
      const value = rate * quantity;
      const discountPercent = Number(line.discount_percent || 0);
      const discountAmount = calculateSourceDiscountAmount({
        unitPrice: rate,
        quantity,
        discountPercent,
        discountAmount: Number(line.discount_amount || 0),
        discountQuantityBasis: Number(line.discount_quantity_basis || 0),
        previouslyBilledQuantity: Number(line.previously_billed_order_quantity || 0),
      });
      return [{
        id: `source-${source.sourceType}-${selected.sourceLineId}`,
        sNo: index + 1,
        stockNo: line.code,
        barcode: line.barcodes?.[0] || line.code,
        itemDescription: line.name,
        rate,
        qty: quantity,
        value,
        discCode: "",
        discQty: 0,
        discPercent: discountPercent,
        discAmt: discountAmount,
        total: value - discountAmount,
        salesStaff: headerState.salesStaff,
        productId: line.product_id,
        hsnCode: line.hsn_code || undefined,
        gstPercentage: Number(line.gst_rate || 0),
        article: line.article_no || undefined,
        color: line.color || undefined,
        size: line.size || undefined,
        isTaxInclusive: false,
        sourceLineId: selected.sourceLineId,
        sourceLineType: source.sourceType,
      }];
    });
  };

  const updateSourceBillingQuantities = (quantities: Record<string, string>) => {
    if (!sourceBillingSelection) return;
    const lines = sourceBillingSelection.prepared.lines.flatMap(line => {
      const quantity = Number(quantities[line.source_line_id] || 0);
      if (!line.eligible || !Number.isFinite(quantity) || quantity <= 0
        || quantity > Number(line.remaining_quantity)) return [];
      return [{
        sourceLineId: line.source_line_id,
        sourceDocumentId: line.source_document_id
          || sourceBillingSelection.documentIds[0]
          || sourceBillingSelection.documentId,
        quantity,
      }];
    });
    const updatedSource = { ...sourceBillingSelection, lines };
    setSourceBillingSelection(updatedSource);
    setItems(buildSourceCartItems(updatedSource));
  };

  const usePreparedBillingSource = (source: SelectedSourceBilling) => {
    const sourceLines = buildSourceCartItems(source);
    if (!sourceLines.length && source.sourceType !== "SALES_ORDER") {
      onNotification?.("Source Lines Unavailable", "The prepared source has no valid selected lines. Prepare it again.", "error");
      return;
    }
    setSourceOrderValidationEnabled(true);
    setSourceOrderRejectedRows([]);
    setShowBillSummaryBreakdown(source.sourceType !== "SALES_ORDER");
    if (source.sourceType === "SALES_ORDER") setShowBillingHeaderDetails(false);
    setSourceBillingSelection(source);
    setItems(sourceLines);
    setBillLevelPromo({
      code: "NONE",
      description: "No bill discount applied",
      discountPct: 0,
      discountAmt: 0,
      calculatedOn: 0,
      priceOffs: 0,
      maxAllowed: undefined,
      applyBillLevelFirst: false,
      reason: "Source document pricing",
      remarks: "",
    });
    setHeaderState(prev => ({
      ...prev,
      billingSource: source.sourceType === "PACKING_SLIP" ? "PACKING_SLIP_CONSOLIDATED" : "SALES_ORDER",
      customerPoId: null,
      poReference: source.prepared.po_reference || prev.poReference || source.prepared.sales_order_number || "",
    }));
    setSourceBillingModalType(null);
    onNotification?.("Source Prepared", `${source.documentNumber} lines are ready for review and billing.`, "success");
  };

  useEffect(() => {
    if (headerState.customer?.id) void loadCustomerPOs(headerState.customer.id);
  }, [headerState.customer?.id]);

  const applyRecalledSalesOrder = async (customerObj: Customer, selection: SelectedSourceBilling) => {
    if (items.length > 0 && !sourceBillingSelection) {
      onNotification?.("Active Bill Preserved", "Clear or finish the current cart before recalling a Sales Order.", "info");
      return;
    }
    setHeaderState(prev => ({
      ...prev,
      customer: customerObj,
      billingSource: "SALES_ORDER",
      customerPoId: null,
      poReference: selection.prepared.po_reference || selection.prepared.sales_order_number || "",
    }));
    setCustomerSearchInput(customerObj.name || "");
    if (customerObj.id) {
      fetchCustomerB2BData(customerObj.id, customerObj.gstNumber);
      void loadBillingTransactionPolicy(customerObj.id);
    }
    usePreparedBillingSource(selection);
    setShowOrderRecallModal(false);
  };

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("smriti_pending_so_billing");
      if (!raw) return;
      sessionStorage.removeItem("smriti_pending_so_billing");
      const parsed = JSON.parse(raw) as SelectedSourceBilling;
      if (!parsed?.prepared?.customer_id) return;
      const fallbackCustomer: Customer = {
        id: parsed.prepared.customer_id,
        name: parsed.prepared.customer_name || "Customer",
        mobile: "",
        gstNumber: "",
        customerType: "Individual",
        customerGroupId: "",
        outstanding: 0,
        status: "Active",
        createdDate: new Date().toISOString().slice(0, 10),
      };
      void applyRecalledSalesOrder(fallbackCustomer, parsed);
    } catch {
      // ignore invalid session payload
    }
  }, []);

  useEffect(() => {
    const customer = headerState.customer;
    if (!customer?.isDependant || !customer.id) {
      setSourceAvailability({
        loading: false,
        counts: { salesOrders: 0, packingSlips: 0, parkedCarts: 0, drafts: 0 },
        errors: [],
      });
      return;
    }

    let active = true;
    const customerId = encodeURIComponent(customer.id);
    setSourceAvailability({
      loading: true,
      counts: { salesOrders: 0, packingSlips: 0, parkedCarts: 0, drafts: 0 },
      errors: [],
    });

    const asList = (value: any): any[] => Array.isArray(value) ? value : value?.items || value?.data || [];
    void Promise.allSettled([
      apiFetchV1<any>(`/sales/orders?customer_id=${customerId}&limit=1000`),
      apiFetchV1<any>(`/fulfillment/packing-slips?customer_id=${customerId}&status=PACKED&limit=200`),
      apiFetchV1<any>(`/pos/parked-carts?customer_id=${customerId}`),
      apiFetchV1<any>(`/sales/invoices/suspended?customer_id=${customerId}`),
      apiFetchV1<any>(`/sales/invoices?customer_id=${customerId}&status=Draft&limit=100`),
    ]).then(results => {
      if (!active) return;
      const failures: string[] = [];
      const getResult = (index: number, label: string): any[] => {
        const result = results[index];
        if (result.status === "rejected") {
          failures.push(`${label}: ${result.reason instanceof Error ? result.reason.message : "could not be loaded"}`);
          return [];
        }
        return asList(result.value);
      };
      const terminalOrderStatuses = new Set(["CANCELLED", "CLOSED", "COMPLETED", "INVOICED", "REJECTED"]);
      const openOrders = getResult(0, "Sales orders").filter(order =>
        !terminalOrderStatuses.has(String(order.status || "").toUpperCase())
        && !terminalOrderStatuses.has(String(order.fulfillment_status || "").toUpperCase())
      );
      const slips = getResult(1, "Packing slips");
      const carts = getResult(2, "Held bills");
      const suspended = getResult(3, "Suspended bills");
      const drafts = getResult(4, "Draft invoices");
      setSourceAvailability({
        loading: false,
        counts: { salesOrders: openOrders.length, packingSlips: slips.length, parkedCarts: carts.length + suspended.length, drafts: drafts.length },
        errors: failures,
      });
    });

    return () => {
      active = false;
    };
  }, [headerState.customer?.id, headerState.customer?.isDependant]);

  useEffect(() => {
    let active = true;
    void smritiSystemParameterService.load(true).then(() => {
      if (active) setSystemParametersVersion(version => version + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  // Corporate B2B Multi-State GST, Billing & Delivery Location State
  const [customerGstRegistrations, setCustomerGstRegistrations] = useState<CustomerGSTRegistrationDTO[]>([]);
  const [customerDeliveryLocations, setCustomerDeliveryLocations] = useState<CustomerDeliveryLocationDTO[]>([]);
  const [isLoadingB2BData, setIsLoadingB2BData] = useState<boolean>(false);
  const [customerB2BDataError, setCustomerB2BDataError] = useState<string | null>(null);
  const [customerBillingLocationNeedsDefault, setCustomerBillingLocationNeedsDefault] = useState(false);
  const activeCustomerFetchIdRef = useRef<string | null>(null);

  const fetchCustomerB2BData = async (customerId: string, customerGstin?: string | null) => {
    activeCustomerFetchIdRef.current = customerId;
    setIsLoadingB2BData(true);
    setCustomerB2BDataError(null);
    setCustomerBillingLocationNeedsDefault(false);
    try {
      const [regsRes, locsRes, blocRes] = await Promise.all([
        apiFetchV1(`/crm/customers/${encodeURIComponent(customerId)}/gst-registrations`),
        apiFetchV1(`/crm/customers/${encodeURIComponent(customerId)}/delivery-locations`),
        apiFetchV1(`/crm/customers/${encodeURIComponent(customerId)}/billing-locations`),
      ]);
      if (activeCustomerFetchIdRef.current !== customerId) return;

      const regs: CustomerGSTRegistrationDTO[] = (Array.isArray(regsRes) ? regsRes : (regsRes?.items || [])).map((raw: any) => ({
        ...raw,
        customer_id: raw.customer_id ?? raw.customerId,
        state_code: raw.state_code ?? raw.stateCode,
        state_name: raw.state_name ?? raw.stateName,
        registration_type: raw.registration_type ?? raw.registrationType,
        is_primary: raw.is_primary ?? raw.isPrimary,
        is_active: raw.is_active ?? raw.isActive,
      }));
      const locs: CustomerDeliveryLocationDTO[] = (Array.isArray(locsRes) ? locsRes : (locsRes?.items || [])).map((raw: any) => ({
        ...raw,
        customer_id: raw.customer_id ?? raw.customerId,
        store_code: raw.store_code ?? raw.storeCode,
        location_name: raw.location_name ?? raw.locationName,
        address_line1: raw.address_line1 ?? raw.addressLine1,
        address_line2: raw.address_line2 ?? raw.addressLine2,
        state_code: raw.state_code ?? raw.stateCode,
        state_name: raw.state_name ?? raw.stateName ?? raw.state,
        pin_code: raw.pin_code ?? raw.pincode,
        country: raw.country,
        gst_registration_id: raw.gst_registration_id ?? raw.gstRegistrationId,
        delivery_gstin: raw.delivery_gstin ?? raw.gstin,
        contact_person: raw.contact_person ?? raw.contactPerson,
        contact_phone: raw.contact_phone ?? raw.phone,
        contact_email: raw.contact_email ?? raw.email,
        is_default: raw.is_default ?? raw.isDefault,
        is_active: raw.is_active ?? raw.isActive,
      }));
      const blocs: CustomerBillingLocationDTO[] = (Array.isArray(blocRes) ? blocRes : (blocRes?.items || [])).map((raw: any) => ({
        ...raw,
        customer_id: raw.customer_id ?? raw.customerId,
        billing_store_code: raw.billing_store_code ?? raw.billingStoreCode,
        name: raw.name ?? raw.location_name ?? raw.locationName,
        address_line1: raw.address_line1 ?? raw.addressLine1,
        address_line2: raw.address_line2 ?? raw.addressLine2,
        state_code: raw.state_code ?? raw.stateCode,
        pincode: raw.pincode ?? raw.pinCode,
        country: raw.country,
        gst_registration_id: raw.gst_registration_id ?? raw.gstRegistrationId,
        contact_person: raw.contact_person ?? raw.contactPerson,
        contact_phone: raw.contact_phone ?? raw.phone,
        contact_email: raw.contact_email ?? raw.email,
        is_default: raw.is_default ?? raw.isDefault,
      }));
      setCustomerGstRegistrations(regs);
      setCustomerDeliveryLocations(locs);

      // 1. Auto-select only a primary or sole GST registration.
      const primaryReg = regs.find(r => r.is_primary) || (regs.length === 1 ? regs[0] : null);

      // 2. Default Billing Location auto-selection (auto-select default or first available):
      const defaultBloc = blocs.find(b => b.is_default) || (blocs.length === 1 ? blocs[0] : null);
      const billingParty = resolveBillingPartyIdentity(defaultBloc, regs, customerGstin);
      setCustomerBillingLocationNeedsDefault(blocs.length === 0 || (blocs.length > 1 && !defaultBloc));

      // 3. Default Shipping / Delivery Location auto-selection (auto-select default, primary, or first available):
      const defaultDelLoc = locs.find(l => l.is_default) || locs.find(l => (l as any).is_primary) || (locs.length === 1 ? locs[0] : null);
      const deliveryRegistration = regs.find(r => r.id === defaultDelLoc?.gst_registration_id);
      const deliveryGstin = deliveryRegistration?.gstin || defaultDelLoc?.delivery_gstin || null;
      const locationNotices: string[] = [];
      if (regs.length > 1 && !primaryReg) locationNotices.push("Select a GST registration; this customer has multiple registrations and no primary.");
      if (blocs.length === 0) locationNotices.push("This customer has no configured billing address.");
      if (blocs.length > 1 && !defaultBloc) locationNotices.push("This customer has multiple billing addresses and no configured default.");
      if (locs.length > 1 && !defaultDelLoc) locationNotices.push("Select the correct delivery Store Code; this customer has multiple locations and no configured default.");

      const delSnapshot = defaultDelLoc ? {
        id: defaultDelLoc.id,
        store_code: defaultDelLoc.store_code,
        location_name: defaultDelLoc.location_name,
        address_line1: defaultDelLoc.address_line1,
        address_line2: defaultDelLoc.address_line2,
        city: defaultDelLoc.city,
        state_code: defaultDelLoc.state_code,
        state_name: defaultDelLoc.state_name,
        pin_code: defaultDelLoc.pin_code,
        country: defaultDelLoc.country,
        delivery_gstin: deliveryGstin,
        contact_person: defaultDelLoc.contact_person,
        contact_phone: defaultDelLoc.contact_phone
      } : null;

      setHeaderState(prev => ({
        ...prev,
        billedPartyGstinId: billingParty.registrationId,
        billedGstin: billingParty.gstin,
        placeOfSupplyCode: defaultDelLoc?.state_code || primaryReg?.state_code || prev.placeOfSupplyCode,
        billingLocationId: defaultBloc?.id || null,
        billingStoreCode: defaultBloc?.billing_store_code || null,
        billingAddress: defaultBloc ? formatCorporateLocationAddress([
          defaultBloc.address_line1,
          defaultBloc.address_line2,
          defaultBloc.city,
          defaultBloc.state,
          defaultBloc.pincode,
          defaultBloc.country,
        ]) : null,
        deliveryLocationId: defaultDelLoc?.id || null,
        deliveryStoreCode: defaultDelLoc?.store_code || null,
        deliveryGstin,
        deliveryLocationSnapshot: delSnapshot,
        shippingAddress: defaultDelLoc ? formatCorporateLocationAddress([
          defaultDelLoc.address_line1,
          defaultDelLoc.address_line2,
          defaultDelLoc.city,
          defaultDelLoc.state_name,
          defaultDelLoc.pin_code,
          defaultDelLoc.country,
        ]) : null,
      }));
      setCustomerB2BDataError(locationNotices.length > 0 ? locationNotices.join(" ") : null);

      // Auto-resolve PSV party for default delivery location if present
      if (defaultDelLoc?.id) {
        void apiFetchV1<any>("/psv/resolve-store-party", {
          method: "POST",
          body: JSON.stringify({
            delivery_location_id: defaultDelLoc.id,
            customer_id: customerId,
          }),
        }).then(res => {
          if (res?.psv_party_id) {
            setHeaderState(prev => ({
              ...prev,
              psvPartyId: res.psv_party_id,
            }));
          }
        }).catch(err => {
          console.warn("[BillingTerm] Automatic PSV account resolution notice:", err);
        });
      }
    } catch (error) {
      if (activeCustomerFetchIdRef.current === customerId) {
        setCustomerGstRegistrations([]);
        setCustomerDeliveryLocations([]);
        setCustomerBillingLocationNeedsDefault(false);
        setCustomerB2BDataError(toFriendlyError(error, "We couldn't load customer billing and delivery details right now."));
      }
    } finally {
      if (activeCustomerFetchIdRef.current === customerId) {
        setIsLoadingB2BData(false);
      }
    }
  };

  const handleDeliveryLocationChange = (locId: string) => {
    if (!locId) {
      setHeaderState(prev => {
        const billedReg = customerGstRegistrations.find(r => r.id === prev.billedPartyGstinId);
        return {
          ...prev,
          deliveryLocationId: null,
          deliveryStoreCode: null,
          deliveryGstin: null,
          deliveryLocationSnapshot: null,
          psvPartyId: null,
          placeOfSupplyCode: billedReg?.state_code || null
        };
      });
      return;
    }
    const loc = customerDeliveryLocations.find(l => l.id === locId);
    if (!loc) return;
    const snapshot = {
      id: loc.id,
      store_code: loc.store_code,
      location_name: loc.location_name,
      site_type: loc.site_type,
      address_line1: loc.address_line1,
      address_line2: loc.address_line2,
      city: loc.city,
      district: loc.district,
      state_code: loc.state_code,
      state_name: loc.state_name,
      pin_code: loc.pin_code,
      country: loc.country,
      delivery_gstin: customerGstRegistrations.find(r => r.id === loc.gst_registration_id)?.gstin || loc.delivery_gstin || null,
      contact_person: loc.contact_person,
      contact_phone: loc.contact_phone
    };
    const deliveryGstin = snapshot.delivery_gstin;
    setHeaderState(prev => ({
      ...prev,
      deliveryLocationId: loc.id,
      deliveryStoreCode: loc.store_code,
      deliveryGstin,
      deliveryLocationSnapshot: snapshot,
      placeOfSupplyCode: loc.state_code,
      shippingAddress: formatCorporateLocationAddress([
        loc.address_line1,
        loc.address_line2,
        loc.city,
        loc.state_name,
        loc.pin_code,
        loc.country,
      ]),
    }));

    // Auto-resolve PSV party for chosen delivery location
    void apiFetchV1<any>("/psv/resolve-store-party", {
      method: "POST",
      body: JSON.stringify({
        delivery_location_id: loc.id,
        customer_id: headerState.customer?.id,
      }),
    }).then(res => {
      if (res?.psv_party_id) {
        setHeaderState(prev => ({
          ...prev,
          psvPartyId: res.psv_party_id,
        }));
      }
    }).catch(err => {
      console.warn("[BillingTerm] Automatic PSV account resolution notice:", err);
    });
  };

  // Direct Entry Row (F11) State
  type DirectEntry = {
    barcode: string;
    stockNo: string;
    itemDescription: string;
    article?: string;
    color?: string;
    size?: string;
    rate: string;
    qty: string;
    discCode: string;
    discQty: string;
    discPercent: string;
    discAmt: string;
    discEditMode?: "PERCENT" | "AMOUNT";
    discountSelection?: "AUTO" | "NONE";
    staff: string;
  };
  const syncDirectDiscountFromPercent = (gross: number, pctStr: string) => {
    if (!pctStr.trim()) {
      return { discPercent: "", discAmt: "", discEditMode: "PERCENT" as const };
    }
    const rawPct = parseFloat(pctStr);
    if (!Number.isFinite(rawPct)) {
      return { discPercent: pctStr, discAmt: "", discEditMode: "PERCENT" as const };
    }
    const clampedPct = Math.min(100, Math.max(0, rawPct));
    const computedAmt = gross > 0 ? Math.round(((gross * clampedPct) / 100) * 100) / 100 : 0;
    return {
      discPercent: rawPct > 100 || rawPct < 0 ? String(clampedPct) : pctStr,
      discAmt: computedAmt > 0 ? computedAmt.toFixed(2) : (clampedPct === 0 ? "0.00" : ""),
      discEditMode: "PERCENT" as const,
    };
  };
  const syncDirectDiscountFromAmount = (gross: number, amtStr: string) => {
    if (!amtStr.trim()) {
      return { discAmt: "", discPercent: "", discEditMode: "AMOUNT" as const };
    }
    const rawAmt = parseFloat(amtStr);
    if (!Number.isFinite(rawAmt)) {
      return { discAmt: amtStr, discPercent: "", discEditMode: "AMOUNT" as const };
    }
    const cappedAmt = gross > 0 ? Math.min(gross, Math.max(0, rawAmt)) : Math.max(0, rawAmt);
    const computedPct = gross > 0 && cappedAmt > 0
      ? Number(((cappedAmt / gross) * 100).toFixed(4)).toString()
      : (cappedAmt === 0 ? "0" : "");
    return {
      discAmt: rawAmt !== cappedAmt ? cappedAmt.toFixed(2) : amtStr,
      discPercent: computedPct,
      discEditMode: "AMOUNT" as const,
    };
  };
  const syncDirectDiscountOnRateOrQtyChange = (prev: DirectEntry, nextRateStr: string, nextQtyStr: string): DirectEntry => {
    const nextGross = (parseFloat(nextRateStr) || 0) * (parseFloat(nextQtyStr) || 0);
    const updated = { ...prev, rate: nextRateStr, qty: nextQtyStr };
    if (prev.discEditMode === "AMOUNT" && prev.discAmt.trim()) {
      return { ...updated, ...syncDirectDiscountFromAmount(nextGross, prev.discAmt) };
    }
    if (prev.discPercent.trim()) {
      return { ...updated, ...syncDirectDiscountFromPercent(nextGross, prev.discPercent) };
    }
    return updated;
  };
  const [directEntry, setDirectEntry] = useState<DirectEntry>({
    barcode: "",
    stockNo: "",
    itemDescription: "",
    rate: "",
    qty: "1",
    discCode: "",
    discQty: "",
    discPercent: "",
    discAmt: "",
    discEditMode: "PERCENT",
    discountSelection: "AUTO",
    staff: currentUser?.name || ""
  });
  const [pendingScanConfirmation, setPendingScanConfirmation] = useState<{
    entry: DirectEntry;
    productName: string;
    identifier: string;
  } | null>(null);
  const [selectedItemProductMeta, setSelectedItemProductMeta] = useState<AutoPopulateProductResult | null>(null);

  const salesStaffOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const person of salespeople) {
      options.set(person.name, person.code ? `${person.code} · ${person.name}` : person.name);
    }
    for (const value of [currentUser?.name, headerState.salesStaff, directEntry.staff, ...items.map(item => item.salesStaff)]) {
      if (value?.trim() && !options.has(value)) options.set(value, value);
    }
    return Array.from(options, ([value, label]) => ({ value, label }));
  }, [salespeople, currentUser?.name, headerState.salesStaff, directEntry.staff, items]);

  const [localHelpState, setLocalHelpState] = useState<{ open: boolean; section: BillingHelpSectionId }>({
    open: false,
    section: "all",
  });

  const openSegmentHelp = useCallback((section: BillingHelpSectionId = "all") => {
    if (onOpenHotkeys) {
      onOpenHotkeys(section);
      return;
    }
    setLocalHelpState({ open: true, section });
  }, [onOpenHotkeys]);

  const directEntryIsRelianceCustomer = SmritiSalesPromotionService.isRelianceCustomer({
    name: headerState.customer?.name,
    code: headerState.customer?.code || headerState.customer?.id,
    customerGroupId: headerState.customer?.customerGroupId
  });
  const directItemRecommendation = useMemo(() => {
    if (!directEntry.stockNo && !directEntry.barcode) return null;
    return SmritiSalesPromotionService.resolveBestItemPromo({
      sku: directEntry.stockNo || directEntry.barcode,
      barcode: directEntry.barcode || directEntry.stockNo,
      category: selectedItemProductMeta?.category || "",
      brand: selectedItemProductMeta?.brand,
      rate: Number(directEntry.rate) || 0,
      qty: Number(directEntry.qty) || 1,
      customerName: headerState.customer?.name,
      customerCode: headerState.customer?.code || headerState.customer?.id,
      customerGroup: headerState.customer?.customerGroupId || (directEntryIsRelianceCustomer ? "RELIANCE" : undefined),
      evalDate: new Date()
    });
  }, [
    directEntry.stockNo,
    directEntry.barcode,
    directEntry.rate,
    directEntry.qty,
    selectedItemProductMeta?.category,
    selectedItemProductMeta?.brand,
    headerState.customer?.name,
    headerState.customer?.code,
    headerState.customer?.id,
    headerState.customer?.customerGroupId,
    directEntryIsRelianceCustomer
  ]);
  const recommendedDirectDiscountCode = directItemRecommendation?.promo
    ? directItemRecommendation.promoCode
    : directEntryIsRelianceCustomer ? "REL_RET_4376" : "No discount";
  const recommendedDirectDiscountPercent = directItemRecommendation?.promo
    ? directItemRecommendation.discountPct
    : directEntryIsRelianceCustomer ? 43.76 : 0;

  // Tabbed Details State (Footer Left Card & Bottom Drawers)
  const [activeFooterTab, setActiveFooterTab] = useState<"transporter" | "payment" | "addons">("transporter");
  const [activeFooterDrawer, setActiveFooterDrawer] = useState<"none" | "transporter" | "payment" | "addons" | "remarks">("none");
  const [showMoreDetails, setShowMoreDetails] = useState<boolean>(false);
  const [showBillingHeaderDetails, setShowBillingHeaderDetails] = useState<boolean>(true);
  const [showBillSummaryBreakdown, setShowBillSummaryBreakdown] = useState(true);
  const [showMoreMenu, setShowMoreMenu] = useState<boolean>(false);
  const [transporterRows, setTransporterRows] = useState<TransporterRow[]>(() =>
    DEFAULT_TRANSPORTER_ROWS.map(r => ({ ...r }))
  );
  const [addonRows, setAddonRows] = useState<AddonDeductionRow[]>(() =>
    DEFAULT_ADDON_ROWS.map(r => ({ ...r }))
  );

  // Billing customer search is server-filtered so parent visibility policy cannot be bypassed by cache.
  const [customerSearchInput, setCustomerSearchInput] = useState<string>("");
  const [showCustomerDropdown, setShowCustomerDropdown] = useState<boolean>(false);
  const [isCustomerSearching, setIsCustomerSearching] = useState<boolean>(false);
  const [customerSearchError, setCustomerSearchError] = useState<string | null>(null);
  const [customerSuggestions, setCustomerSuggestions] = useState<TypeaheadOption[]>([]);
  const [customerSelectedIndex, setCustomerSelectedIndex] = useState<number>(0);
  const customerDebounceRef = useRef<any>(null);

  // Direct Entry Product Auto-Populate Search
  const [showProductDropdown, setShowProductDropdown] = useState<boolean>(false);
  const [isProductSearching, setIsProductSearching] = useState<boolean>(false);
  const [productSearchError, setProductSearchError] = useState<string | null>(null);
  const [productSuggestions, setProductSuggestions] = useState<AutoPopulateProductResult[]>([]);
  const [productSelectedIndex, setProductSelectedIndex] = useState<number>(0);
  const [activeItemSearchField, setActiveItemSearchField] = useState<"stockNo" | "barcode">("stockNo");
  const productDebounceRef = useRef<any>(null);
  const productSearchGenerationRef = useRef(0);
  const productSearchValueRef = useRef("");
  const autoAddInFlightRef = useRef(false);
  const directBarcodeRef = useRef<HTMLInputElement>(null);

  // Product Resolution & Validation Modal States
  const [productNotFoundState, setProductNotFoundState] = useState<{
    isOpen: boolean;
    barcode: string;
    message?: string;
  }>({
    isOpen: false,
    barcode: "",
    message: ""
  });

  const [productInactiveState, setProductInactiveState] = useState<{
    isOpen: boolean;
    barcode: string;
    name?: string;
    reason?: string;
  }>({
    isOpen: false,
    barcode: "",
    name: "",
    reason: ""
  });

  const [isResolvingProduct, setIsResolvingProduct] = useState<boolean>(false);

  const canAddProduct = useMemo(() => {
    const role = (currentUser?.role || "").toUpperCase();
    return ["SYSADMIN", "ADMIN", "MANAGER", "STORE_MANAGER"].includes(role);
  }, [currentUser?.role]);

  const handleScanAgain = () => {
    setProductNotFoundState({ isOpen: false, barcode: "", message: "" });
    setProductInactiveState({ isOpen: false, barcode: "", name: "", reason: "" });
    setDirectEntry(prev => ({
      ...prev,
      barcode: "",
      stockNo: "",
      itemDescription: "",
      rate: "",
      qty: "1"
    }));
    setTimeout(() => {
      if (activeItemSearchField === "barcode") {
        directBarcodeRef.current?.focus();
        directBarcodeRef.current?.select();
      } else {
        directStockNoRef.current?.focus();
        directStockNoRef.current?.select();
      }
    }, 50);
  };

  const handleAddProductFromModal = () => {
    const code = productNotFoundState.barcode;
    setProductNotFoundState({ isOpen: false, barcode: "", message: "" });
    onNotification?.(
      "Register Product",
      `Please register product with identifier '${code}' in Master Catalog before billing.`,
      "info"
    );
    window.dispatchEvent(new CustomEvent("smriti:open-catalog", { detail: { barcode: code } }));
  };

  const [showAddCustomerModal, setShowAddCustomerModal] = useState<boolean>(false);
  const [newCustName, setNewCustName] = useState<string>("");
  const [newCustMobile, setNewCustMobile] = useState<string>("");
  const [newCustGstin, setNewCustGstin] = useState<string>("");

  // Modals State
  const [showSmritiItemSearchModal, setShowSmritiItemSearchModal] = useState<boolean>(false);
  const [showF6PromoModal, setShowF6PromoModal] = useState<boolean>(false);
  const [showDefinePromosModal, setShowDefinePromosModal] = useState<boolean>(false);
  const [showDefineFactorsModal, setShowDefineFactorsModal] = useState<boolean>(false);

  // Synchronize applicable sales factors (universal + customer price group specific)
  const refreshSalesFactors = () => {
    const customer = headerState.customer;
    const applicable = SmritiSalesFactorService.getFactorsForCustomerAndPriceGroup(
      customer?.priceGroupCode,
      customer?.id
    );
    setAddonRows(mapSalesFactorsToAdjustmentRows(applicable));
  };

  useEffect(() => {
    refreshSalesFactors();
  }, [headerState.customer?.priceGroupCode, headerState.customer?.id]);

  const [billLevelPromo, setBillLevelPromo] = useState<SmritiBillLevelPromoState>({
    code: "NONE",
    description: "No bill discount applied",
    discountPct: 0,
    discountAmt: 0,
    calculatedOn: 0,
    priceOffs: 0,
    maxAllowed: undefined,
    applyBillLevelFirst: false,
    reason: "Generally Allowed Discount",
    remarks: ""
  });
  const [isManualBillPromoOverride, setIsManualBillPromoOverride] = useState<boolean>(false);
  const [manualBillDiscountMode, setManualBillDiscountMode] = useState<"FLAT" | "PERCENT">("FLAT");
  const [manualBillDiscountVal, setManualBillDiscountVal] = useState<string>("");
  const manualBillDiscountInputRef = useRef<HTMLInputElement>(null);

  const handleApplyManualBillDiscount = (valStr: string, mode: "FLAT" | "PERCENT") => {
    const num = parseFloat(valStr);
    if (!valStr || isNaN(num) || num <= 0) {
      handleResetManualBillDiscount();
      return;
    }
    setIsManualBillPromoOverride(true);
    if (mode === "FLAT") {
      setBillLevelPromo({
        code: "MANUAL",
        description: `Cashier Direct Discount (₹${num.toFixed(2)})`,
        discountPct: 0,
        discountAmt: num,
        calculatedOn: summaryTotals.salesValue,
        priceOffs: 0,
        applyBillLevelFirst: false,
        reason: "Cashier Direct Discount",
        remarks: `Manual ₹${num.toFixed(2)}`
      });
    } else {
      setBillLevelPromo({
        code: "MANUAL",
        description: `Cashier Direct Discount (${num.toFixed(2)}%)`,
        discountPct: num,
        discountAmt: 0,
        calculatedOn: summaryTotals.salesValue,
        priceOffs: 0,
        applyBillLevelFirst: false,
        reason: "Cashier Direct Discount",
        remarks: `Manual ${num.toFixed(2)}%`
      });
    }
  };

  const handleResetManualBillDiscount = () => {
    setIsManualBillPromoOverride(false);
    setBillLevelPromo({
      code: "NONE",
      description: "No bill discount applied",
      discountPct: 0,
      discountAmt: 0,
      calculatedOn: 0,
      priceOffs: 0,
      applyBillLevelFirst: false,
      reason: "Generally Allowed Discount",
      remarks: ""
    });
  };
  const [showSettlementModal, setShowSettlementModal] = useState<boolean>(false);
  const [billingPreview, setBillingPreview] = useState<{
    fingerprint: string;
    result?: BillingPreviewResult;
    error?: string;
    loading: boolean;
  } | null>(null);
  const [billingPreviewRetry, setBillingPreviewRetry] = useState(0);
  const [showRecallModal, setShowRecallModal] = useState<boolean>(false);
  const [recallSearchQuery, setRecallSearchQuery] = useState<string>("");
  const [showItemTagsStrip, setShowItemTagsStrip] = useState<boolean>(true);
  const [showBulkAddItemsModal, setShowBulkAddItemsModal] = useState<boolean>(false);
  const [showBarcodeCSVImportModal, setShowBarcodeCSVImportModal] = useState<boolean>(false);
  const [expandedHeldBillId, setExpandedHeldBillId] = useState<string | null>(null);
  const [suspendedBillsError, setSuspendedBillsError] = useState<string | null>(null);
  const [showTransactionBrowserModal, setShowTransactionBrowserModal] = useState<boolean>(false);
  const [billingConfirm, setBillingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: "danger" | "warning" | "info";
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const [isReadOnlyView, setIsReadOnlyView] = useState<boolean>(false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [loadedDocMetadata, setLoadedDocMetadata] = useState<{
    id: string;
    docNo: string;
    docType: string;
    status: string;
    date: string;
    customerName: string;
    grandTotal: number;
  } | null>(null);
  const [showPrintModal, setShowPrintModal] = useState<boolean>(false);
  const [showTotalsSummaryOverlay, setShowTotalsSummaryOverlay] = useState<boolean>(false);
  const [showLocalHotkeysDlg, setShowLocalHotkeysDlg] = useState<boolean>(false);
  const [showAttachmentPanel, setShowAttachmentPanel] = useState<boolean>(false);
  const [suspendedBills, setSuspendedBills] = useState<{ id: string; holdSlipNumber?: string; sourceType?: "PARKED_CART" | "SUSPENDED_INVOICE"; header: BillingHeaderState; items: BillingLineItem[]; transporterRows?: any[]; addonRows?: any[]; rule_snapshots?: any; date: string; netAmount: number }[]>([]);
  const [lastCompletedInvoice, setLastCompletedInvoice] = useState<any>(null);

  const [showDefinePrefixModal, setShowDefinePrefixModal] = useState<boolean>(false);
  const [resolvedPrefixInfo, setResolvedPrefixInfo] = useState<BillPrefixResolveResult | null>(null);

  // Dynamic Bill Prefix Resolution (SMRITI Retail OS & GST Rule 46b)
  useEffect(() => {
    let txType = headerState.transaction === "Cash" ? "SALES_CASH" : "SALES_CREDIT";
    if (items.length > 0 && items.every(i => (i.qty || 0) < 0)) {
      txType = "SALES_RETURN";
    }
    void SmritiBillPrefixService.resolveActivePrefix({
      transactionType: txType,
      terminalId: (currentUser as any)?.terminalId || "COMMON",
      branchId: headerState.deliveryLocationId || undefined,
      billType: headerState.billType
    }).then(res => {
      setResolvedPrefixInfo(res);
      setHeaderState(prev => {
        if (isReadOnlyView || loadedDocMetadata) return prev;
        return {
          ...prev,
          docPrefix: res.prefix,
          docNo: res.formattedDocNo
        };
      });
    });
  }, [headerState.transaction, headerState.billType, isReadOnlyView, loadedDocMetadata, items.length]);

  const isB2cRetailSale =
    (headerState.salesChannel || "").toUpperCase() === "POS_RETAIL"
    || headerState.transaction === "Cash"
    || !headerState.customer
    || /walk-?in|counter/i.test(headerState.customer?.name || "");
  const hasGstProfile = Boolean(headerState.customer?.gstNumber || headerState.billedGstin);
  const requiresCustomerGstin = !isB2cRetailSale;
  const transactionCustomerPolicy = billingTransactionPolicy?.customer;
  const permittedTransactions = transactionCustomerPolicy?.allowed_transactions
    || billingTransactionPolicy?.allowed_transactions
    || billingTransactionPolicy?.configuration?.allowed_transactions
    || [];
  const permittedSalesChannels = billingTransactionPolicy?.configuration?.allowed_sales_channels || [];
  const permittedSources = billingTransactionPolicy?.configuration?.allowed_source_types || [];
  const permittedBillTypes = billingTransactionPolicy?.configuration?.allowed_bill_types || [];
  const permittedTransactionType = headerState.transaction === "Credit" ? "CREDIT" : "CASH";
  const configuredTransactionType = transactionCustomerPolicy?.default_transaction
    || billingTransactionPolicy?.default_transaction
    || billingTransactionPolicy?.configuration?.default_transaction
    || "";
  const configuredTransactionIsPermitted = transactionCustomerPolicy?.default_transaction_permitted
    ?? billingTransactionPolicy?.default_transaction_permitted
    ?? permittedTransactions.includes(configuredTransactionType);
  const canChangeTransactionMode = Boolean(
    transactionCustomerPolicy?.can_change_transaction_mode
    ?? billingTransactionPolicy?.can_change_transaction_mode
  );
  const transactionModeConflict = Boolean(
    configuredTransactionType
    && permittedTransactions.length > 0
    && (!configuredTransactionIsPermitted || configuredTransactionType !== permittedTransactionType)
  );

  // SMRITI Retail OS Billing System Parameters (11. Billing)
  const smritiBillingFlags = useMemo(() => {
    const clubDupInBill = smritiSystemParameterService.getBoolean("ClubDupInBill", true);
    const allowRateAlterInBill = smritiSystemParameterService.getBoolean("AllowRateAlterInBill", false);
    const cashierOverridePolicy = String(
      (billingTransactionPolicy?.configuration as any)?.cashier_price_override || "DISABLED",
    ).toUpperCase();
    const canAlterRate = cashierOverridePolicy !== "DISABLED" || allowRateAlterInBill;
    const applyLsqInBill = smritiSystemParameterService.getBoolean("ApplyLSQinBill", true);
    const acceptSalesmanInBill = smritiSystemParameterService.getBoolean("AcceptSalemanInBill", true);
    const activateItemwiseSalesman = smritiSystemParameterService.getNumber("ActivateItemwiseSalesman", 2);
    const smSelectionCompulsary = smritiSystemParameterService.getValue<any>("SMSelectionCompulsary", "0");
    const defaultPayMode = resolveSmritiDefaultPaymentMode(
      smritiSystemParameterService.getNumber("DefaultPayModeInBilling", 1),
    );
    const discountUiConfig = parseShowAllDiscountsConfig(
      smritiSystemParameterService.getString("ShowAllDiscounts", "110"),
    );
    const instantCashCheckoutF7 = smritiSystemParameterService.getBoolean("InstantCashCheckoutF7", true);
    const costMaskCipher = smritiSystemParameterService.getString(
      "PolicyCostMaskCipher",
      DEFAULT_COST_MASK_CIPHER,
    );
    return {
      clubDupInBill,
      allowRateAlterInBill,
      canAlterRate,
      applyLsqInBill,
      acceptSalesmanInBill,
      activateItemwiseSalesman,
      smSelectionCompulsary,
      defaultPayMode,
      discountUiConfig,
      instantCashCheckoutF7,
      costMaskCipher,
    };
  }, [systemParametersVersion, billingTransactionPolicy]);

  const salesmanPolicy = useMemo(
    () =>
      evaluateSmritiSalesmanPolicy({
        acceptSalesmanInBill: smritiBillingFlags.acceptSalesmanInBill,
        activateItemwiseSalesman: smritiBillingFlags.activateItemwiseSalesman,
        smSelectionCompulsary: smritiBillingFlags.smSelectionCompulsary,
        headerSalesStaff: headerState.salesStaff,
        items,
      }),
    [smritiBillingFlags, headerState.salesStaff, items],
  );

  const openSettlement = () => {
    if (isSalesOrderSourceBilling && !sourceOrderValidationEnabled) {
      onNotification?.("Sales Order Validation Required", "Turn on Sales Order validation before billing or posting these order lines.", "error");
      return;
    }
    if (sourceBillingSelection && !isSalesOrderSourceBilling) {
      onNotification?.("Source Billing Is Draft-Only", "Save this source-backed invoice as a draft. Posting is not available from this workflow.", "info");
      return;
    }
    if (isSalesOrderSourceBilling && !sourceBillingSelection?.commitEnabled) {
      onNotification?.("Sales Order Posting Disabled", "The server rollout setting has not enabled Sales Order posting. Your reviewed cart is preserved.", "info");
      return;
    }
    if (items.length === 0) {
      onNotification?.("Settlement", "Add items to invoice before opening settlement.", "error");
      return;
    }
    if (billingPolicyLoading || !billingTransactionPolicy || billingPolicyError) {
      onNotification?.("Billing Policy Unavailable", "Wait for company, branch, and customer billing policy to load before settlement. Check the connection or ask an administrator if the issue continues.", "error");
      return;
    }
    if (billingTransactionPolicy.configuration?.customer_selection_required && !headerState.customer) {
      onNotification?.("Customer Required", "Select a customer before billing under the active company or branch policy.", "error");
      return;
    }
    if (transactionCustomerPolicy?.channel_conflict) {
      onNotification?.("Channel Policy Conflict", "The customer's configured sales channel is not allowed by company or branch policy. Ask an administrator to resolve the configuration.", "error");
      return;
    }
    if (!permittedTransactions.includes(permittedTransactionType)) {
      onNotification?.("Transaction Type Not Allowed", "The selected cash or credit mode is not permitted for this customer and branch.", "error");
      return;
    }
    if ((!configuredTransactionIsPermitted || transactionModeConflict) && !transactionModeConfirmed) {
      onNotification?.(
        "Billing Mode Confirmation Required",
        canChangeTransactionMode
          ? "Select an eligible billing mode explicitly before settlement."
          : "The configured billing mode is not available to this user. Ask an authorized user or administrator to resolve it.",
        "error"
      );
      return;
    }
    if (transactionModeConflict && !canChangeTransactionMode) {
      onNotification?.("Billing Mode Change Not Authorized", "Changing the configured billing mode requires explicit permission.", "error");
      return;
    }
    const allowedChannels = billingTransactionPolicy.configuration?.allowed_sales_channels || [];
    const allowedSources = billingTransactionPolicy.configuration?.allowed_source_types || [];
    const allowedBillTypes = billingTransactionPolicy.configuration?.allowed_bill_types || [];
    if (!allowedChannels.includes(headerState.salesChannel || "")) {
      onNotification?.("Sales Channel Not Allowed", "Choose a sales channel permitted by company and branch policy.", "error");
      return;
    }
    if (!allowedSources.includes(headerState.billingSource || "DIRECT")) {
      onNotification?.("Billing Source Not Allowed", "Choose a billing source permitted by company and branch policy.", "error");
      return;
    }
    if (!allowedBillTypes.some(value => value.toLowerCase() === headerState.billType.toLowerCase())) {
      onNotification?.("Bill Type Not Allowed", "Choose a bill type permitted by company and branch policy.", "error");
      return;
    }
    if (transactionCustomerPolicy?.require_po_number && !headerState.poReference?.trim() && !headerState.customerPoId) {
      setShowMoreDetails(true);
      onNotification?.("PO Reference Required", "Enter the customer purchase-order reference in Details before settlement.", "error");
      return;
    }
    if (!previewIsCurrent) {
      onNotification?.(
        "Billing Preview Pending",
        currentPreviewError || "Wait for the backend-authoritative billing preview before opening settlement.",
        "error",
      );
      return;
    }
    if (hasUnsupportedCharges) {
      onNotification?.(
        "Additional Charges Not Supported",
        "The backend preview and posting contract does not yet include freight, add-ons, or deductions. Remove those rows before settlement so the invoice total is not presented as validated.",
        "error",
      );
      return;
    }
    if (requiresCustomerGstin && !hasGstProfile) {
      onNotification?.("GST profile pending", "Add a customer GSTIN before opening settlement.", "error");
      return;
    }
    if (!salesmanPolicy.valid) {
      onNotification?.("Salesperson Required", salesmanPolicy.message || "Assign a salesperson before settlement.", "error");
      return;
    }
    if (requiresCreditOverride) {
      if (!transactionCustomerPolicy?.can_override_credit || !transactionCustomerPolicy.allow_credit_override) {
        onNotification?.(
          "Credit Ceiling Exceeded",
          "The invoice exceeds the customer's available credit and no authorized override is available.",
          "error"
        );
        return;
      }
      if (!creditOverrideReason.trim()) {
        setShowMoreDetails(true);
        onNotification?.("Credit Override Reason Required", "Enter an authorized business justification in Details before settlement.", "error");
        return;
      }
    }
    setShowSettlementModal(true);
  };

  // Enterprise Retail: F7 Exact Cash Instant Checkout Ref
  const handleExactCashSettlementRef = useRef<() => void>();

  // Fullscreen State & Terminal Ref
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const terminalContainerRef = useRef<HTMLDivElement>(null);

  const handleToggleFullscreen = () => {
    setIsFullscreen(prev => !prev);
    if (!document.fullscreenElement) {
      terminalContainerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  // Live Date & Time for Header Display
  const [liveDate, setLiveDate] = useState<string>(() => {
    const d = new Date();
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  });
  const [liveTime, setLiveTime] = useState<string>(() => {
    return new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      const day = String(d.getDate()).padStart(2, "0");
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const year = d.getFullYear();
      setLiveDate(`${day}/${month}/${year}`);
      setLiveTime(d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Quick Action Handlers
  const executeNewInvoice = () => {
    setBillingConfirm(null);
    setIsReadOnlyView(false);
    setLoadedDocMetadata(null);
    setActiveDraftId(null);
    setItems([]);
    setSourceBillingSelection(null);
    setSourceOrderValidationEnabled(true);
    setSourceOrderRejectedRows([]);
    setSourceBillingModalType(null);
    setHeaderState(prev => ({
      ...prev,
      docNo: String((parseInt(prev.docNo) || 1) + 1),
      customer: null,
      remarks: "",
      billedPartyGstinId: null,
      billedGstin: null,
      deliveryLocationId: null,
      deliveryStoreCode: null,
      deliveryGstin: null,
      deliveryLocationSnapshot: null,
      placeOfSupplyCode: null,
      poReference: "",
      customerPoId: null,
      billingSource: "DIRECT",
      salesChannel: "B2B_WHOLESALE",
      psvPartyId: null,
      dispatchFromLocationId: (() => {
        const defaultWh = pickDefaultDispatchWarehouse(dispatchWarehouses, currentUser?.branchId);
        return defaultWh ? defaultWh.id : null;
      })(),
      dispatchFromName: (() => {
        const defaultWh = pickDefaultDispatchWarehouse(dispatchWarehouses, currentUser?.branchId);
        return defaultWh ? `${defaultWh.code} · ${defaultWh.name}` : null;
      })(),
      dispatchFromSnapshot: (() => {
        const defaultWh = pickDefaultDispatchWarehouse(dispatchWarehouses, currentUser?.branchId);
        return defaultWh ? buildDispatchFromPayload(defaultWh).snapshot : null;
      })()
    }));
    setTransporterRows(DEFAULT_TRANSPORTER_ROWS.map(r => ({ ...r })));
    setAddonRows(DEFAULT_ADDON_ROWS.map(r => ({ ...r })));
    setSelectedCustomerPO(null);
    setCustomerGstRegistrations([]);
    setCustomerDeliveryLocations([]);
    void loadBillingTransactionPolicy();
    setCreditOverrideReason("");
    setDirectEntry({
      barcode: "",
      stockNo: "",
      itemDescription: "",
      rate: "",
      qty: "1",
      discCode: "",
      discQty: "",
      discPercent: "",
      discAmt: "",
      discEditMode: "PERCENT",
      staff: headerState.salesStaff
    });
    setCustomerSearchInput("");
    setSelectedItemProductMeta(null);
    setManualBillDiscountVal("");
    setIsManualBillPromoOverride(false);
    setBillLevelPromo({
      code: "NONE",
      description: "No bill discount applied",
      discountPct: 0,
      discountAmt: 0,
      calculatedOn: 0,
      priceOffs: 0,
      maxAllowed: undefined,
      applyBillLevelFirst: false,
      reason: "Generally Allowed Discount",
      remarks: ""
    });
    onNotification?.("New Invoice", "Fresh billing canvas initialized.", "success");
    directStockNoRef.current?.focus();
  };

  const handleNewInvoice = () => {
    if (!isReadOnlyView && items.length > 0) {
      setBillingConfirm({
        title: "Start New Invoice?",
        message: "Current unsaved line items in this billing cart will be cleared.",
        confirmLabel: "Start New Invoice",
        variant: "warning",
        onConfirm: executeNewInvoice,
      });
      return;
    }
    executeNewInvoice();
  };

  const handleVoidInvoice = () => {
    if (items.length === 0) {
      onNotification?.("Void Bill", "No items to void.", "error");
      return;
    }
    setBillingConfirm({
      title: "Void Transaction Items?",
      message: "Remove all line items from the active billing cart? (Shortcut: Alt+Shift+V)",
      confirmLabel: "Void All Items",
      variant: "danger",
      onConfirm: () => {
        setBillingConfirm(null);
        setItems([]);
        setManualBillDiscountVal("");
        handleResetManualBillDiscount();
        onNotification?.("Invoice Voided", "All line items have been voided.", "success");
      },
    });
  };

  const openCanonicalInvoicePrint = async (invoiceId: string) => {
    const printWindow = window.open("", "_blank");
    try {
      const pdf = await apiFetchV1<Blob>(`/sales/invoices/${invoiceId}/pdf`);
      const pdfUrl = URL.createObjectURL(pdf);
      if (!printWindow) {
        URL.revokeObjectURL(pdfUrl);
        throw new Error("The print window was blocked. Please allow pop-ups and retry.");
      }
      printWindow.location.href = pdfUrl;
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 60_000);
    } catch (error: any) {
      printWindow?.close();
      onNotification?.("Print Error", error?.message || "Unable to render the canonical tax invoice.", "error");
    }
  };

  const handleReprintInvoiceRef = useRef<() => void>(() => {});
  const handleReprintInvoice = () => handleReprintInvoiceRef.current();

  // References
  const directStockNoRef = useRef<HTMLInputElement>(null);
  const directQtyInputRef = useRef<HTMLInputElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);

  // Dynamic Cart Re-evaluation for Customer Promotions (e.g. Reliance 43.76% trade discount)
  const recomputeCartForCustomer = (cartItems: BillingLineItem[], cust: Customer | null): BillingLineItem[] =>
    recomputeBillingCartForCustomer(cartItems, cust);

  // ─── F2 Universal Lookup Architecture v2 — Screen Registration ───────────
  // F2 when focus is on the customer field → entity=customer (Tier 1 data-f2-entity).
  // F2 on the direct-entry stockNo field → entity=variant (Tier 1 data-f2-entity).
  // Resolution priority:
  //   Tier 1: data-f2-entity attribute on the focused element (customerSearch, directStockNo)
  //   Tier 2: fieldOverrides map below (belt-and-suspenders for the stockNo field)
  //   Tier 3: defaultEntity = "general" (non-lookup inputs such as Qty/Rate/Remarks are no-ops)
  // The click-triggered ProductSearchBrowserModal (setShowProductSearchModal) is NOT
  // affected — it is a non-F2 consumer and is preserved.
  useF2Screen({
    screenId: "BillingTerm",
    defaultEntity: "general",
    fieldOverrides: new Map([
      ["customerSearch",  "customer" as const],
      ["directStockNo",   "variant"  as const],
    ]),
    adapter: (result: LookupResult) => {
      // ── Customer lookup ────────────────────────────────────────────────────
      if (result.entity === "customer") {
        const lookupId = result.id || (result.record?.id as string) || "";
        if (!lookupId) {
          onNotification?.("Customer Not Selected", "The customer lookup did not return a customer ID. Use the Billing customer search.", "error");
          return;
        }
        void searchBackendCustomers(lookupId, undefined, { billingOnly: true })
          .then(results => {
            const allowedCustomer = results.find(customer => customer.id === lookupId);
            if (!allowedCustomer) {
              onNotification?.("Customer Unavailable", "This customer is not enabled for billing by its parent account.", "error");
              return;
            }
            applyCustomerAutoPopulate(allowedCustomer);
          })
          .catch(error => {
            onNotification?.("Customer Lookup Failed", toFriendlyError(error, "We couldn't verify this customer right now. Please try again."), "error");
          });
        return;
      }

      // ── Variant / Item / Barcode lookup (direct entry row) ─────────────────
      if (result.entity === "variant" || result.entity === "item" || result.entity === "item_barcode") {
        const stockVal  = (result.record?.stock_no as string)
                       || (result.record?.style_code as string)
                       || result.returnValue
                       || "";
        const barcodeVal = (result.record?.barcode as string)
                        || (result.record?.default_barcode as string)
                        || stockVal;
        const descVal   = result.displayValue
                       || (result.record?.name as string)
                       || "";
        const rateVal   = String(
                          (result.record?.selling_price as number)
                       || (result.record?.mrp as number)
                       || (result.record?.price as number)
                       || 0
                        );
        const numRate = parseFloat(rateVal) || 0;
        const numQty = parseFloat(directEntry.qty) || 1;
        const isRelCust = SmritiSalesPromotionService.isRelianceCustomer({
          name: headerState.customer?.name,
          code: headerState.customer?.code || headerState.customer?.id,
          customerGroupId: headerState.customer?.customerGroupId
        });
        const bestPromo = SmritiSalesPromotionService.resolveBestItemPromo({
          sku: stockVal,
          barcode: barcodeVal,
          category: (result.record?.category as string) || "",
          brand: (result.record?.brand as string) || undefined,
          rate: numRate,
          qty: numQty,
          customerName: headerState.customer?.name,
          customerCode: headerState.customer?.code || headerState.customer?.id,
          customerGroup: headerState.customer?.customerGroupId || (isRelCust ? "RELIANCE" : undefined),
          evalDate: new Date()
        });

        setDirectEntry(prev => {
          const parsedRate = parseFloat(rateVal) || 0;
          const parsedQty = parseFloat(prev.qty) || 1;
          const nextPctNum = bestPromo.promo ? bestPromo.discountPct : (parseFloat(prev.discPercent) || 0);
          const nextAmtNum = parsedRate * parsedQty > 0 && nextPctNum > 0
            ? Math.round(((parsedRate * parsedQty * nextPctNum) / 100) * 100) / 100
            : 0;
          return {
            ...prev,
            stockNo:         stockVal,
            barcode:         barcodeVal,
            itemDescription: descVal,
            article:         (result.record?.article_no as string) || (result.record?.style_code as string) || (result.record?.article as string) || (result.record?.item_code as string) || undefined,
            color:           (result.record?.color as string) || (result.record?.colour as string) || undefined,
            size:            (result.record?.size as string) || undefined,
            rate:            rateVal,
            discountSelection: "AUTO",
            discCode:        bestPromo.promo ? bestPromo.promoCode : (prev.discCode || "ILD"),
            discPercent:     bestPromo.promo ? bestPromo.discountPct.toFixed(2) : prev.discPercent,
            discAmt:         nextAmtNum > 0 ? nextAmtNum.toFixed(2) : (bestPromo.promo ? "0.00" : prev.discAmt),
            discEditMode:    "PERCENT",
            discQty:         prev.qty || "1"
          };
        });
        // Keep focus in the direct-entry row after selection (focus restoration
        // is handled by F2Dispatcher.closeLookup → originElementRef, which points
        // back to the directStockNoRef input automatically).
        if (process.env.NODE_ENV !== "production") {
          console.debug("[BillingTerm][F2] variant adapter applied:", { stockVal, rateVal });
        }
        return;
      }

      // ── Unresolved entity — development-only warning ───────────────────────
      if (process.env.NODE_ENV !== "production") {
        console.warn(
          "[BillingTerm][F2] FieldAdapter received unhandled entity:",
          result.entity,
          "— no state update performed."
        );
      }
    }
  });

  // Live Products State for item browse, modals, and search
  const [liveProducts, setLiveProducts] = useState<Product[]>(products);

  const fetchProducts = async () => {
    try {
      let list: any[] = [];
      try {
        const res = await apiFetchV1("/universal/items?limit=100");
        const raw = Array.isArray(res) ? res : (res?.items || res?.data || []);
        if (raw.length > 0) {
          list = raw.map((p: any) => ({
            ...p,
            id: p.id || p.item_code,
            name: p.item_name || p.name,
            code: p.item_code || p.code,
            price: Number(p.selling_price || p.price || 0),
            mrp: Number(p.mrp || 0),
            cost_price: Number(p.cost_price || 0),
          }));
        }
      } catch {
        const res = await apiFetchV1("/products?page_size=100");
        list = Array.isArray(res) ? res : (res?.items || []);
      }
      if (list.length > 0) {
        setLiveProducts(list);
      }
    } catch {
      // offline fallback
    }
  };

  const fetchSuspendedInvoices = async (customerId?: string) => {
    setSuspendedBillsError(null);
    const customerQuery = customerId ? `?customer_id=${encodeURIComponent(customerId)}` : "";
    const [posRes, legacyRes] = await Promise.allSettled([
      apiFetchV1<any[]>(`/pos/parked-carts${customerQuery}`),
      apiFetchV1<any>(`/sales/invoices/suspended${customerQuery}`)
    ]);

      const mappedPos = posRes.status === "fulfilled" && Array.isArray(posRes.value)
        ? posRes.value.map((c: any) => ({
            id: c.id,
            holdSlipNumber: c.hold_slip_number,
            sourceType: "PARKED_CART" as const,
            header: c.cart_snapshot?.headerState || {
              billType: "Product" as BillType,
              transaction: "Cash" as TransactionType,
              docPrefix: c.hold_slip_number?.split("-")?.[0] || "HOLD",
              docNo: c.hold_slip_number?.split("-")?.[1] || "1",
              billDate: c.parked_at ? new Date(c.parked_at).toLocaleDateString("en-GB") : new Date().toLocaleDateString("en-GB"),
              customer: c.customer_id ? { id: c.customer_id, name: c.customer_name || "Counter Cash" } as Customer : null,
              salesStaff: "Staff",
              remarks: "POS Parked Cart"
            },
            items: c.cart_snapshot?.items || [],
            transporterRows: c.cart_snapshot?.transporterRows || [],
            addonRows: c.cart_snapshot?.addonRows || [],
            date: c.parked_at ? new Date(c.parked_at).toLocaleTimeString() : new Date().toLocaleTimeString(),
            netAmount: Number(c.total_amount || 0)
          }))
        : [];

      const listLegacy = legacyRes.status === "fulfilled"
        ? (Array.isArray(legacyRes.value) ? legacyRes.value : (legacyRes.value?.items || []))
        : [];
      const mappedLegacy = listLegacy.map((inv: any) => ({
        id: inv.id,
        holdSlipNumber: inv.invoice_no,
        sourceType: "SUSPENDED_INVOICE" as const,
        header: {
          billType: "Product" as BillType,
          transaction: (inv.payment_mode === "CASH" ? "Cash" : "Credit") as TransactionType,
          docPrefix: inv.invoice_no?.split("-")?.[0] || "INV",
          docNo: inv.invoice_no?.split("-")?.[1] || "1",
          billDate: inv.date ? new Date(inv.date).toLocaleDateString("en-GB") : new Date().toLocaleDateString("en-GB"),
          customer: inv.customer_id ? { id: inv.customer_id, name: inv.customer_name || "Counter Cash", gstNumber: inv.customer_gstin } as Customer : null,
          salesStaff: inv.salesperson_name || "Staff",
          remarks: inv.import_validation_notes || ""
        },
        items: (inv.items || []).map((it: any, idx: number) => ({
          id: "item-" + idx,
          sNo: idx + 1,
          stockNo: it.code,
          barcode: it.code,
          itemDescription: it.name,
          rate: Number(it.price || 0),
          qty: Number(it.quantity || 1),
          value: Number(it.price || 0) * Number(it.quantity || 1),
          discCode: "",
          discQty: 0,
          discPercent: Number(it.disc_pct || 0),
          discAmt: 0,
          total: Number(it.total_amount || (Number(it.price || 0) * Number(it.quantity || 1))),
          salesStaff: inv.salesperson_name || "Staff",
          productId: it.product_id,
          itemId: it.item_id,
          variantId: it.variant_id,
          gstPercentage: Number(it.gst_rate || 18),
          taxAmount: Number(it.tax_amount || 0)
        })),
        transporterRows: inv.rule_snapshots?.transporterRows || inv.transporterRows || [],
        addonRows: inv.rule_snapshots?.addonRows || inv.addonRows || [],
        rule_snapshots: inv.rule_snapshots || {},
        date: inv.created_at || inv.date,
        netAmount: Number(inv.grand_total || 0)
      }));

      setSuspendedBills([...mappedPos, ...mappedLegacy]);
    const failures = [
      posRes.status === "rejected" ? "Held carts could not be loaded." : "",
      legacyRes.status === "rejected" ? "Suspended invoices could not be loaded." : "",
    ].filter(Boolean);
    setSuspendedBillsError(failures.length ? failures.join(" ") : null);
  };

  // Focus direct entry row on mount & fetch live data
  useEffect(() => {
    fetchProducts();
    directStockNoRef.current?.focus();
  }, []);

  // Global Keyboard Shortcuts Listener #1 (Track 1D Zero-Mouse POS Hotkey Layer)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const targetTag = (targetEl?.tagName || "").toLowerCase();
      const isTextAreaOrEditable =
        targetTag === "textarea" || Boolean(targetEl?.isContentEditable);
      const hasBlockingModal = Boolean(
        document.querySelector('[role="dialog"]')
          || showSettlementModal
          || showPrintModal
          || showTransactionBrowserModal
          || showRecallModal
          || showSmritiItemSearchModal
          || showF6PromoModal
          || showDefinePromosModal
          || showDefineFactorsModal
          || showLocalHotkeysDlg,
      );

      if (e.key === "Escape") {
        if (showTotalsSummaryOverlay) {
          e.preventDefault();
          setShowTotalsSummaryOverlay(false);
          return;
        }
        if (showLocalHotkeysDlg) {
          e.preventDefault();
          setShowLocalHotkeysDlg(false);
          return;
        }
      }

      if (e.key === "F9" && !hasBlockingModal) {
        e.preventDefault();
        e.stopPropagation();
        setShowTotalsSummaryOverlay((prev) => !prev);
        return;
      }

      if (isTextAreaOrEditable && !e.altKey && !e.ctrlKey && !/^F\d{1,2}$/.test(e.key)) {
        return;
      }
      if (hasBlockingModal && e.key !== "Escape") {
        return;
      }

      // F2 handled by F2DispatcherProvider (F2 Universal Lookup Architecture v2).
      // This screen registers via useF2Screen() above. No screen-level F2 handler.
      if (e.key === "F11") {
        e.preventDefault();
        e.stopPropagation();
        if (activeItemSearchField === "barcode") {
          directBarcodeRef.current?.focus();
        } else {
          directStockNoRef.current?.focus();
        }
      } else if (e.key === "F3") {
        e.preventDefault();
        directQtyInputRef.current?.focus();
        directQtyInputRef.current?.select();
      } else if (e.key === "F6") {
        e.preventDefault();
        setShowF6PromoModal(true);
      } else if (e.altKey && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        e.stopPropagation();
        setShowDefinePromosModal(true);
      } else if (e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        setShowDefineFactorsModal(true);
      } else if (e.key === "F4") {
        e.preventDefault();
        setTransactionBrowserTab("INVOICES");
        setTransactionBrowserInvoiceStatus(undefined);
        setTransactionBrowserOpenVersion(version => version + 1);
        setShowTransactionBrowserModal(true);
      } else if (e.altKey && e.key === "6") {
        e.preventDefault();
        e.stopPropagation();
        if (onOpenReprint) {
          onOpenReprint();
        } else {
          handleReprintInvoice();
        }
      } else if (e.altKey && (e.key === "h" || e.key === "H")) {
        e.preventDefault();
        e.stopPropagation();
        setShowLocalHotkeysDlg(true);
      } else if (e.altKey && (e.key === "o" || e.key === "O")) {
        e.preventDefault();
        e.stopPropagation();
        setShowOrderRecallModal(true);
      } else if (e.key === "F7") {
        e.preventDefault();
        if (smritiBillingFlags.instantCashCheckoutF7) {
          handleExactCashSettlementRef.current?.();
        } else {
          openSettlement();
        }
      } else if (e.key === "F8") {
        e.preventDefault();
        openSettlement();
      } else if (e.key === "F12") {
        e.preventDefault();
        handleSuspendInvoice();
      } else if (e.altKey && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        manualBillDiscountInputRef.current?.focus();
        manualBillDiscountInputRef.current?.select();
      } else if (e.ctrlKey && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        if (selectedRowIndex >= 0 && selectedRowIndex < items.length) {
          const toRemove = items[selectedRowIndex];
          handleRemoveItem(toRemove.id);
          setSelectedRowIndex(-1);
          if (editingLineId === toRemove.id) {
            setEditingLineId(null);
          }
          onNotification?.("Item Deleted", `Removed line item #${toRemove.sNo} (${toRemove.stockNo}) [Ctrl+D].`, "success");
        } else {
          onNotification?.("Delete Item", "Select an item from the table before pressing Ctrl+D.", "error");
        }
      } else if (e.key === "Escape") {
        if (editingLineId) {
          e.preventDefault();
          setEditingLineId(null);
          setDirectEntry({
            barcode: "",
            stockNo: "",
            itemDescription: "",
            rate: "",
            qty: "1",
            discCode: "",
            discQty: "",
            discPercent: "",
            discAmt: "",
            discEditMode: "PERCENT",
            staff: directEntry.staff
          });
          onNotification?.("Edit Cancelled", "Direct entry reset to scan mode.", "info");
        }
      } else if (e.key === "ArrowUp") {
        const activeTag = (document.activeElement?.tagName || "").toLowerCase();
        if (activeTag !== "input" && activeTag !== "select" && activeTag !== "textarea") {
          e.preventDefault();
          setSelectedRowIndex(prev => Math.max(0, prev - 1));
        }
      } else if (e.key === "ArrowDown") {
        const activeTag = (document.activeElement?.tagName || "").toLowerCase();
        if (activeTag !== "input" && activeTag !== "select" && activeTag !== "textarea") {
          e.preventDefault();
          setSelectedRowIndex(prev => Math.min(items.length - 1, prev + 1));
        }
      } else if (e.ctrlKey && (e.key === "n" || e.key === "N") || (e.altKey && e.key === "1")) {
        e.preventDefault();
        handleNewInvoice();
      } else if ((e.altKey && e.shiftKey && (e.key === "v" || e.key === "V")) || (e.altKey && e.key === "2")) {
        e.preventDefault();
        handleVoidInvoice();
      } else if ((e.ctrlKey && (e.key === "r" || e.key === "R")) || (e.altKey && e.key === "3")) {
        e.preventDefault();
        if (onOpenReferencedReturn) {
          onOpenReferencedReturn();
        } else {
          handleReturnInvoice();
        }
      } else if (e.altKey && e.key === "5") {
        e.preventDefault();
        e.stopPropagation();
        if (onOpenBlindReturn) {
          onOpenBlindReturn();
        } else {
          handleReturnInvoice();
        }
      } else if (e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        customerInputRef.current?.focus();
        customerInputRef.current?.select();
      } else if (e.ctrlKey && e.shiftKey && (e.key === "o" || e.key === "O")) {
        e.preventDefault();
        e.stopPropagation();
        onOpenCashDrawer?.();
      } else if (e.ctrlKey && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        e.stopPropagation();
        handleReprintInvoice();
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    items,
    headerState,
    lastCompletedInvoice,
    activeItemSearchField,
    hasGstProfile,
    selectedRowIndex,
    editingLineId,
    smritiBillingFlags.instantCashCheckoutF7,
    showSettlementModal,
    showPrintModal,
    showTransactionBrowserModal,
    showRecallModal,
    showSmritiItemSearchModal,
    showF6PromoModal,
    showDefinePromosModal,
    showDefineFactorsModal,
    showTotalsSummaryOverlay,
    showLocalHotkeysDlg,
    onOpenReprint,
    onOpenReferencedReturn,
    onOpenBlindReturn,
    onOpenCashDrawer,
  ]);

  const handleSelectCustomer = (c: Customer | null) => {
    if (sourceBillingSelection && c?.id !== sourceBillingSelection.prepared.customer_id) {
      onNotification?.("Source Customer Locked", "Clear the source selection before changing its customer account.", "error");
      return;
    }
    setHeaderState(prev => ({
      ...prev,
      customer: c,
      billedPartyGstinId: null,
      billedGstin: null,
      billingLocationId: null,
      billingStoreCode: null,
      billingAddress: null,
      deliveryLocationId: null,
      deliveryStoreCode: null,
      deliveryGstin: null,
      deliveryLocationSnapshot: null,
      shippingAddress: null,
      psvPartyId: null,
      placeOfSupplyCode: null,
      poReference: "",
      customerPoId: null
    }));
    setSelectedCustomerPO(null);
    customerPORequestIdRef.current += 1;
    setCustomerPOs([]);
    setCustomerPOError(null);
    setIsLoadingCustomerPOs(false);
    if (c) {
      setCustomerSearchInput(c.name);
      fetchCustomerB2BData(c.id, c.gstNumber);
      void loadBillingTransactionPolicy(c.id);
      setItems(prev => recomputeCartForCustomer(prev, c));
    } else {
      activeCustomerFetchIdRef.current = null;
      setIsLoadingB2BData(false);
      setCustomerGstRegistrations([]);
      setCustomerDeliveryLocations([]);
      setCustomerB2BDataError(null);
      setCustomerBillingLocationNeedsDefault(false);
      void loadBillingTransactionPolicy();
      setItems(prev => recomputeCartForCustomer(prev, null));
    }
    setCreditOverrideReason("");
    setShowCustomerDropdown(false);
  };

  function applyCustomerAutoPopulate(r: AutoPopulateCustomerResult | Customer) {
    if (sourceBillingSelection && r.id !== sourceBillingSelection.prepared.customer_id) {
      onNotification?.("Source Customer Locked", "Clear the source selection before changing its customer account.", "error");
      return;
    }
    const custCode = (r as any).code || (r as any).customer_code || (r as any).returnValue || "";
    const custObj: Customer = {
      id: r.id,
      code: custCode,
      name: r.name,
      mobile: (r as any).mobile || (r as any).phone || "",
      gstNumber: (r as any).gstNumber || (r as any).gst_number,
      customerGroupId: (r as any).customerGroupId || (r as any).customer_group_id || "CG-Retail",
      isDependant: Boolean((r as any).isDependant ?? (r as any).is_dependant),
      parentCustomerId: (r as any).parentCustomerId || (r as any).parent_customer_id || undefined,
      parentCustomerName: (r as any).parentCustomerName || (r as any).primaryAccountName || (r as any).primary_account_name || (r as any).parent_customer_name || undefined,
      primaryAccountCode: (r as any).primaryAccountCode || (r as any).primary_account_code || undefined,
      primaryAccountName: (r as any).primaryAccountName || (r as any).primary_account_name || (r as any).parentCustomerName || undefined,
      priceGroupCode: (r as any).priceGroupCode || (r as any).price_group_code || undefined,
      itemClassificationPriceFactorApplicable: Boolean((r as any).itemClassificationPriceFactorApplicable ?? (r as any).item_classification_price_factor_applicable),
      creditLimit: Number((r as any).creditLimit ?? (r as any).credit_limit ?? 0) || undefined,
      status: (r as any).status || "Active",
      outstanding: (r as any).outstanding || (r as any).outstanding_balance || 0,
      createdDate: (r as any).createdDate || (r as any).created_at || new Date().toISOString().split("T")[0]
    }

    setHeaderState(prev => ({
      ...prev,
      customer: custObj,
      billedPartyGstinId: null,
      billedGstin: null,
      billingLocationId: null,
      billingStoreCode: null,
      billingAddress: null,
      deliveryLocationId: null,
      deliveryStoreCode: null,
      deliveryGstin: null,
      deliveryLocationSnapshot: null,
      shippingAddress: null,
      psvPartyId: null,
      placeOfSupplyCode: null,
      poReference: ""
    }));

    setCustomerSearchInput(r.name);
    customerPORequestIdRef.current += 1;
    setSelectedCustomerPO(null);
    setCustomerPOs([]);
    setCustomerPOError(null);
    setIsLoadingCustomerPOs(false);
    setShowCustomerDropdown(false);
    if (custObj.id) {
      fetchCustomerB2BData(custObj.id, custObj.gstNumber);
      void loadBillingTransactionPolicy(custObj.id);
      setItems(prev => recomputeCartForCustomer(prev, custObj));
    } else {
      customerPORequestIdRef.current += 1;
      setCustomerPOs([]);
      setCustomerPOError(null);
      setIsLoadingCustomerPOs(false);
    }
    setCreditOverrideReason("");
    onNotification?.("Customer Auto-Populated", `Auto-populated ${r.name} from backend.`, "success");
  };

  const handleCustomerSearchChange = (val: string) => {
    setCustomerSearchInput(val);
    setShowCustomerDropdown(true);
    setCustomerSearchError(null);

    if (!val.trim()) {
      setHeaderState(prev => ({
        ...prev,
        customer: null,
        billedPartyGstinId: null,
        billedGstin: null,
        billingLocationId: null,
        billingStoreCode: null,
        billingAddress: null,
        deliveryLocationId: null,
        deliveryStoreCode: null,
        deliveryGstin: null,
        deliveryLocationSnapshot: null,
        shippingAddress: null,
        placeOfSupplyCode: null,
        poReference: ""
      }));
      setCustomerSuggestions([]);
      setCustomerPOs([]);
      setSelectedCustomerPO(null);
      setCustomerPOError(null);
      setIsLoadingCustomerPOs(false);
      setCustomerGstRegistrations([]);
      setCustomerDeliveryLocations([]);
      setCustomerB2BDataError(null);
      setCustomerBillingLocationNeedsDefault(false);
      setIsLoadingB2BData(false);
      activeCustomerFetchIdRef.current = null;
      customerPORequestIdRef.current += 1;
      void loadBillingTransactionPolicy();
      return;
    }

    if (customerDebounceRef.current) clearTimeout(customerDebounceRef.current);
    setIsCustomerSearching(true);

    customerDebounceRef.current = setTimeout(async () => {
      try {
        const results = await searchBackendCustomers(val, undefined, { billingOnly: true });
        const options: TypeaheadOption[] = results.map(r => ({
          id: r.id,
          title: r.name,
          subtitle: `${r.isDependant ? `Child of ${r.parentCustomerName || r.primaryAccountName || r.primaryAccountCode || "parent account"} • ` : ""}${r.mobile || "No Mobile"} • ${r.customerGroupId || "CG-Retail"}`,
          badge: r.outstanding > 0 ? `Bal: ₹${r.outstanding}` : "Clear",
          badgeColor: r.outstanding > 0 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
          iconType: "customer",
          metadata: r
        }));
        setCustomerSuggestions(options);
        setCustomerSelectedIndex(0);

        // Immediate exact match check
        const clean = val.trim().toLowerCase();
        const exact = results.find(r =>
          r.name.toLowerCase() === clean ||
          r.mobile === val.trim() ||
          r.id.toLowerCase() === clean ||
          r.code.toLowerCase() === clean
        );
        if (exact) {
          applyCustomerAutoPopulate(exact);
        }
      } catch (error) {
        setCustomerSuggestions([]);
        setCustomerSearchError(toFriendlyError(error, "We couldn't search customers right now. Please try again."));
      } finally {
        setIsCustomerSearching(false);
      }
    }, 150);
  };

  // NOTE: Legacy Keyboard Shortcuts Listener #2 has been removed as part of
  // F2 Universal Lookup Architecture v2 Phase B Batch 1 (2026-09-02).
  // Its unique hotkeys (F7/F8 settlement) are already covered by Listener #1
  // above. F2 routing is now exclusively handled by F2DispatcherProvider.

  // Derived Direct Entry Calculations
  const directRateNum = parseFloat(directEntry.rate) || 0;
  const directQtyNum = parseFloat(directEntry.qty) || 0;
  const directGrossValue = directRateNum * directQtyNum;
  const directDiscPctNum = parseFloat(directEntry.discPercent) || 0;
  const directDiscAmtRaw = parseFloat(directEntry.discAmt) || 0;
  const directDiscAmt = directEntry.discEditMode === "AMOUNT"
    ? Math.min(directGrossValue, Math.max(0, directDiscAmtRaw))
    : directDiscPctNum > 0
      ? Math.round(((directGrossValue * directDiscPctNum) / 100) * 100) / 100
      : Math.min(directGrossValue, Math.max(0, directDiscAmtRaw));
  const directLineTotal = Math.max(0, Math.round((directGrossValue - directDiscAmt) * 100) / 100);

  // Recompute Summary Totals
  const estimatedSummaryTotals: BillingSummaryTotals = useMemo(() => {
    const transaction: SalesTransaction = {
      docType: "billing",
      docPrefix: headerState.docPrefix || "INV",
      docNumber: headerState.docNo || "1",
      docDate: headerState.billDate || new Date().toISOString().split("T")[0],
      docTime: liveTime || new Date().toTimeString().slice(0, 5),
      customerId: headerState.customer?.id,
      customerCode: headerState.customer?.code,
      customerName: headerState.customer?.name,
      referenceNo: "",
      deliveryTerms: "",
      paymentTerms: "",
      orderStatus: "Open",
      remarks: headerState.remarks,
      items: items.map((it) => ({
        id: it.id,
        productId: it.productId,
        stockNo: it.stockNo,
        barcode: it.barcode,
        itemDescription: it.itemDescription,
        qty: Number(it.qty || 0),
        rate: Number(it.rate || 0),
        value: Number(it.value || 0),
        discPercent: Number(it.discPercent || 0),
        discAmt: Number(it.discAmt || 0),
        taxPercent: Number(it.gstPercentage ?? (it.taxAmount ? 18 : 0)),
        taxAmount: Number(it.taxAmount || 0),
        isTaxInclusive: it.isTaxInclusive
          ?? headerState.customer?.isTaxInclusive
          ?? headerState.customer?.is_tax_inclusive
          ?? headerState.customer?.taxInclusive
          ?? ((headerState.salesChannel || "").toUpperCase() === "POS_RETAIL"),
        total: Number(it.total || 0),
      })),
      subtotal: 0,
      discountTotal: 0,
      taxTotal: 0,
      netAmount: 0,
    };

    const recomputed = recomputeTransaction(transaction);
    const itemCount = items.length;
    const totalQty = items.reduce((sum, it) => sum + Number(it.qty || 0), 0);

    // Fail-Safe Zero-Item Guard: With zero billable items or zero quantity, all monetary totals must strictly evaluate to ₹0.00
    if (itemCount === 0 || totalQty === 0) {
      return {
        itemCount: 0,
        totalQty: 0,
        salesValue: 0,
        itemDiscount: 0,
        billDiscount: 0,
        totalTax: 0,
        totalAddons: 0,
        totalDeductions: 0,
        aboveTaxAddons: 0,
        aboveTaxDeductions: 0,
        belowTaxAddons: 0,
        belowTaxDeductions: 0,
        adjustedTaxableValue: 0,
        roundOff: 0,
        netAmount: 0,
      };
    }

    const roundCurrency = (amount: number) => Math.round(amount * 100) / 100;
    const lineDiscountBases = recomputed.items.map((line) =>
      Math.max(0, roundCurrency(line.value - (line.discAmt || 0)))
    );
    const undiscountedBillDiscount = billLevelPromo.discountAmt || ((recomputed.subtotal * billLevelPromo.discountPct) / 100);
    const billDiscount = roundCurrency(Math.min(
      Math.max(0, undiscountedBillDiscount),
      lineDiscountBases.reduce((total, base) => total + base, 0)
    ));
    let aboveTaxAddons = 0;
    let aboveTaxDeductions = 0;
    let belowTaxAddons = transporterRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    let belowTaxDeductions = 0;

    const baseForPerc = Math.max(0, recomputed.subtotal - recomputed.discountTotal);

    addonRows.forEach(a => {
      let val = Number(a.amount) || 0;
      if (a.rateType === "Percentage" && a.rate > 0) {
        val = Math.round((baseForPerc * (a.rate / 100)) * 100) / 100;
      }
      if (a.type === "Addon") {
        if (a.timing === "ABOVE_TAX") {
          aboveTaxAddons += val;
        } else {
          belowTaxAddons += val;
        }
      } else {
        if (a.timing === "ABOVE_TAX") {
          aboveTaxDeductions += val;
        } else {
          belowTaxDeductions += val;
        }
      }
    });

    const rawTaxable = Math.max(0, baseForPerc - billDiscount + aboveTaxAddons - aboveTaxDeductions);
    const preTaxAdjustmentRatio = baseForPerc > 0
      ? Math.max(0, rawTaxable / baseForPerc)
      : 1;
    const totalTax = roundCurrency(recomputed.taxTotal * preTaxAdjustmentRatio);
    const inclusiveTaxTotal = roundCurrency(
      recomputed.items.reduce(
        (sum, line) => sum + (line.isTaxInclusive ? Number(line.taxAmount || 0) : 0),
        0,
      ) * preTaxAdjustmentRatio,
    );
    const adjustedTaxableValue = roundCurrency(Math.max(0, rawTaxable - inclusiveTaxTotal));

    const totalAddons = Math.round((aboveTaxAddons + belowTaxAddons) * 100) / 100;
    const totalDeductions = Math.round((aboveTaxDeductions + belowTaxDeductions) * 100) / 100;
    const unroundedNet = Math.max(0, adjustedTaxableValue + totalTax + belowTaxAddons - belowTaxDeductions);
    const roundedNet = roundCurrency(unroundedNet);
    const roundOff = roundCurrency(roundedNet - unroundedNet);
    const netAmount = roundedNet;

    return {
      itemCount,
      totalQty,
      salesValue: recomputed.subtotal,
      itemDiscount: recomputed.discountTotal,
      billDiscount,
      totalTax,
      totalAddons,
      totalDeductions,
      aboveTaxAddons: Math.round(aboveTaxAddons * 100) / 100,
      aboveTaxDeductions: Math.round(aboveTaxDeductions * 100) / 100,
      belowTaxAddons: Math.round(belowTaxAddons * 100) / 100,
      belowTaxDeductions: Math.round(belowTaxDeductions * 100) / 100,
      adjustedTaxableValue,
      roundOff,
      netAmount
    };
  }, [items, transporterRows, addonRows, headerState, liveTime, billLevelPromo]);

  const postingLines = useMemo(
    () => prepareBillingPostingLines(items, estimatedSummaryTotals.billDiscount),
    [items, estimatedSummaryTotals.billDiscount],
  );
  const previewRequest = useMemo(() => {
    const tenant = getTenantCompanyContext();
    return buildBillingPreviewRequest({
      items,
      postingLines,
      transporterRows,
      addonRows,
      companyId: normalizeCompanyId(currentUser?.companyId || tenant.companyId),
      branchId: normalizeBranchId(currentUser?.branchId || tenant.branchId),
      salesChannel: headerState.salesChannel || "B2B_WHOLESALE",
      customer: headerState.customer,
      billedGstin: headerState.billedGstin,
      billedPartyGstinId: headerState.billedPartyGstinId,
      billingLocationId: headerState.billingLocationId,
      billingAddress: headerState.billingAddress,
      deliveryLocationId: headerState.deliveryLocationId,
      deliveryStoreCode: headerState.deliveryStoreCode,
      deliveryGstin: headerState.deliveryGstin,
      shippingAddress: headerState.shippingAddress,
      poReference: headerState.poReference,
      customerPoId: headerState.customerPoId,
      sourceDocumentType: sourceBillingSelection?.sourceType === "PACKING_SLIP"
        ? "PACKING_SLIP_CONSOLIDATED"
        : sourceBillingSelection?.sourceType,
      sourceDocumentId: sourceBillingSelection?.documentId,
    });
  }, [
    items,
    postingLines,
    transporterRows,
    addonRows,
    currentUser?.companyId,
    currentUser?.branchId,
    headerState.salesChannel,
    headerState.customer,
    headerState.billedGstin,
    headerState.billedPartyGstinId,
    headerState.billingLocationId,
    headerState.billingAddress,
    headerState.deliveryLocationId,
    headerState.deliveryStoreCode,
    headerState.deliveryGstin,
    headerState.shippingAddress,
    headerState.poReference,
    headerState.customerPoId,
    sourceBillingSelection,
  ]);
  const previewFingerprint = useMemo(() => JSON.stringify(previewRequest), [previewRequest]);

  useEffect(() => {
    if (items.length === 0) {
      setBillingPreview(null);
      return;
    }

    let isCurrent = true;
    const timeout = window.setTimeout(() => {
      setBillingPreview({ fingerprint: previewFingerprint, loading: true });
      void apiFetchV1<BillingPreviewResult>("/billing/preview", {
        method: "POST",
        body: JSON.stringify(previewRequest satisfies BillingPreviewRequest),
      }).then((result) => {
        if (isCurrent) setBillingPreview({ fingerprint: previewFingerprint, result, loading: false });
      }).catch((error: unknown) => {
        if (!isCurrent) return;
        setBillingPreview({
          fingerprint: previewFingerprint,
          error: toFriendlyError(error, "We couldn't calculate the bill preview right now. Please try again."),
          loading: false,
        });
      });
    }, 250);

    return () => {
      isCurrent = false;
      window.clearTimeout(timeout);
    };
  }, [items.length, previewFingerprint, previewRequest, billingPreviewRetry]);

  const previewIsCurrent =
    billingPreview?.fingerprint === previewFingerprint
    && Boolean(billingPreview.result);
  const currentPreviewError =
    billingPreview?.fingerprint === previewFingerprint
      ? billingPreview.error
      : undefined;
  const isEffectiveTaxInclusive = Boolean(
    items.some((it) => it.isTaxInclusive === true)
    || (items.every((it) => it.isTaxInclusive == null)
      && Boolean(
        headerState.customer?.isTaxInclusive
        ?? headerState.customer?.is_tax_inclusive
        ?? headerState.customer?.taxInclusive
        ?? ((headerState.salesChannel || "").toUpperCase() === "POS_RETAIL")
      ))
  );
  // All add-on, deduction, and freight charges are authoritatively calculated in backend preview & checkout
  const hasUnsupportedCharges = false;
  const summaryTotals: BillingSummaryTotals = useMemo(() => {
    if (!previewIsCurrent || !billingPreview?.result) {
      return estimatedSummaryTotals;
    }
    const authoritativeDiscount = Number(billingPreview.result.discount_amount);
    return {
      ...estimatedSummaryTotals,
      salesValue: Number(billingPreview.result.gross_amount),
      itemDiscount: Math.max(0, authoritativeDiscount - estimatedSummaryTotals.billDiscount),
      totalTax: Number(billingPreview.result.tax_total),
      totalAddons: Number(billingPreview.result.total_addons ?? estimatedSummaryTotals.totalAddons),
      totalDeductions: Number(billingPreview.result.total_deductions ?? estimatedSummaryTotals.totalDeductions),
      adjustedTaxableValue: Number(billingPreview.result.taxable_amount),
      roundOff: Number(billingPreview.result.round_off),
      netAmount: Number(billingPreview.result.net_amount),
    };
  }, [billingPreview, estimatedSummaryTotals, previewIsCurrent]);
  const requiresCreditOverride = Boolean(
    headerState.transaction === "Credit"
    && transactionCustomerPolicy
    && !transactionCustomerPolicy.unlimited_credit
    && transactionCustomerPolicy.available_credit !== null
    && transactionCustomerPolicy.available_credit !== undefined
    && summaryTotals.netAmount > transactionCustomerPolicy.available_credit
  );

  // Real-Time Bill-Level Promotion Auto-Select Engine (Cart Threshold / Highest Discount Wins)
  useEffect(() => {
    if (sourceBillingSelection) return;
    if (isManualBillPromoOverride) return;

    const subtotal = summaryTotals.salesValue;
    if (items.length === 0 || subtotal <= 0) {
      if (billLevelPromo.code !== "NONE") {
        setBillLevelPromo({
          code: "NONE",
          description: "No bill discount applied",
          discountPct: 0,
          discountAmt: 0,
          calculatedOn: 0,
          priceOffs: 0,
          maxAllowed: undefined,
          applyBillLevelFirst: false,
          reason: "Generally Allowed Discount",
          remarks: ""
        });
      }
      return;
    }

    const isRelCust = SmritiSalesPromotionService.isRelianceCustomer({
      name: headerState.customer?.name,
      code: headerState.customer?.code || headerState.customer?.id,
      customerGroupId: headerState.customer?.customerGroupId
    });

    const res = SmritiSalesPromotionService.resolveBestBillPromo({
      subtotal,
      itemsCount: items.length,
      customerName: headerState.customer?.name,
      customerCode: headerState.customer?.code || headerState.customer?.id,
      customerGroup: headerState.customer?.customerGroupId || (isRelCust ? "RELIANCE" : undefined),
      evalDate: new Date()
    });

    if (res.applied && res.promo) {
      if (billLevelPromo.code !== res.promoCode || Math.abs(billLevelPromo.discountAmt - res.discountAmt) > 0.01) {
        setBillLevelPromo({
          code: res.promoCode,
          description: res.promoDescription,
          discountPct: res.discountPct,
          discountAmt: res.discountAmt,
          calculatedOn: subtotal,
          priceOffs: 0,
          maxAllowed: res.promo.maxDiscount,
          applyBillLevelFirst: false,
          reason: res.reason,
          remarks: res.badgeText
        });
        onNotification?.("Bill Promotion Qualified", `${res.promoName} applied (Save ₹${res.discountAmt.toFixed(2)} on bill).`, "info");
      }
    } else {
      if (billLevelPromo.code !== "NONE") {
        setBillLevelPromo({
          code: "NONE",
          description: "No bill discount applied",
          discountPct: 0,
          discountAmt: 0,
          calculatedOn: 0,
          priceOffs: 0,
          maxAllowed: undefined,
          applyBillLevelFirst: false,
          reason: "Generally Allowed Discount",
          remarks: ""
        });
      }
    }
  }, [summaryTotals.salesValue, items.length, headerState.customer?.customerGroupId, headerState.customer?.name, headerState.customer?.id, isManualBillPromoOverride, sourceBillingSelection]);

  const applyProductAutoPopulate = (p: AutoPopulateProductResult | Product) => {
    const rateVal = String((p as any).sellingPrice || (p as any).mrp || (p as any).price || 0);
    const stockVal = (p as any).stockNo || (p as any).styleCode || (p as any).style_code || p.code || "";
    const barcodeVal = p.barcode || (p as any).code || "";
    const numRate = parseFloat(rateVal) || 0;
    const resolvedLsq = Number((p as any).least_saleable_qty || (p as any).leastSaleableQty || 1);
    const rawEntryQty = parseFloat(directEntry.qty) || 1;
    const effectiveQty = smritiBillingFlags.applyLsqInBill && resolvedLsq > 1 && rawEntryQty < resolvedLsq
      ? resolvedLsq
      : rawEntryQty;
    const numQty = effectiveQty;

    // Auto-evaluate promotional scheme on item auto-population
    const isRelCust = SmritiSalesPromotionService.isRelianceCustomer({
      name: headerState.customer?.name,
      code: headerState.customer?.code || headerState.customer?.id,
      customerGroupId: headerState.customer?.customerGroupId
    });
    const bestPromo = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: stockVal,
      barcode: barcodeVal,
      category: (p as any).category,
      brand: (p as any).brand,
      rate: numRate,
      qty: numQty,
      customerName: headerState.customer?.name,
      customerCode: headerState.customer?.code || headerState.customer?.id,
      customerGroup: headerState.customer?.customerGroupId || (isRelCust ? "RELIANCE" : undefined),
      evalDate: new Date()
    });

    const nextPromoPct = bestPromo.promo ? bestPromo.discountPct : (parseFloat(directEntry.discPercent) || 0);
    const nextPromoAmt = numRate * numQty > 0 && nextPromoPct > 0
      ? Math.round(((numRate * numQty * nextPromoPct) / 100) * 100) / 100
      : 0;
    const nextEntry: DirectEntry = {
      ...directEntry,
      stockNo: stockVal,
      barcode: barcodeVal,
      itemDescription: p.name || (p as any).itemDescription || (p as any).description || "",
      article: p.article || (p as any).article_no || (p as any).articleNo || (p as any).style_code || (p as any).styleCode,
      color: p.color || (p as any).colour || (p as any).variant_color || (p as any).variantColor,
      size: p.size || (p as any).variant_size || (p as any).variantSize,
      rate: rateVal,
      qty: String(effectiveQty),
      discountSelection: "AUTO" as const,
      discCode: bestPromo.promo ? bestPromo.promoCode : (directEntry.discCode || "ILD"),
      discPercent: bestPromo.promo ? bestPromo.discountPct.toFixed(2) : directEntry.discPercent,
      discAmt: nextPromoAmt > 0 ? nextPromoAmt.toFixed(2) : (bestPromo.promo ? "0.00" : directEntry.discAmt),
      discEditMode: "PERCENT",
      discQty: String(effectiveQty)
    };
    setDirectEntry(nextEntry);
    setSelectedItemProductMeta(p as AutoPopulateProductResult);
    setShowProductDropdown(false);
    setProductSuggestions([]);
    setProductSearchError(null);
    if (bestPromo.promo) {
      onNotification?.("Promotion Auto-Applied", `${bestPromo.promoCode} applied (${bestPromo.discountPct.toFixed(2)}% off, saving ₹${bestPromo.discountAmt.toFixed(2)}).`, "info");
    }
    setTimeout(() => {
      directStockNoRef.current?.focus();
    }, 10);
    return nextEntry;
  };

  // Handle Direct Entry Barcode or Stock No Change & Real-Time Auto-Population
  const handleItemSearchChange = (val: string, fieldType: "stockNo" | "barcode") => {
    const searchGeneration = ++productSearchGenerationRef.current;
    productSearchValueRef.current = val;
    setActiveItemSearchField(fieldType);
    if (fieldType === "barcode") {
      setDirectEntry(prev => ({ ...prev, barcode: val }));
    } else {
      setDirectEntry(prev => ({ ...prev, stockNo: val }));
    }

    if (!val.trim()) {
      setShowProductDropdown(false);
      setProductSuggestions([]);
      setProductSearchError(null);
      setIsProductSearching(false);
      return;
    }

    setShowProductDropdown(true);
    setProductSearchError(null);
    if (productDebounceRef.current) clearTimeout(productDebounceRef.current);
    setIsProductSearching(true);

    const query = val.trim();
    productDebounceRef.current = setTimeout(async () => {
      try {
        setProductSearchError(null);
        const results = await searchBackendProducts(query, products);
        if (
          searchGeneration !== productSearchGenerationRef.current ||
          productSearchValueRef.current.trim() !== query
        ) return;
        setProductSuggestions(results);
        setProductSelectedIndex(0);

        // Immediate exact match check
        const clean = query.toLowerCase();
        const exact = results.find(p =>
          p.code.toLowerCase() === clean ||
          p.stockNo?.toLowerCase() === clean ||
          (p.barcode && p.barcode.toLowerCase() === clean) ||
          p.sku?.toLowerCase() === clean ||
          p.id.toLowerCase() === clean
        );
        if (exact) {
          const entry = applyProductAutoPopulate(exact);
          const scanMode = billingTransactionPolicy?.configuration?.default_scan_mode;
          if (scanMode === "AUTO_ADD" && !autoAddInFlightRef.current) {
            autoAddInFlightRef.current = true;
            void handleCommitDirectEntry(entry).finally(() => {
              autoAddInFlightRef.current = false;
            });
          } else if (scanMode === "CONFIRM_PRODUCT") {
            setPendingScanConfirmation({
              entry,
              productName: exact.name || (exact as any).itemDescription || query,
              identifier: exact.barcode || exact.sku || exact.code || query,
            });
          }
        }
      } catch (err: any) {
        if (searchGeneration !== productSearchGenerationRef.current) return;
        setProductSearchError(err?.message || "Product lookup error");
      } finally {
        if (searchGeneration === productSearchGenerationRef.current) {
          setIsProductSearching(false);
        }
      }
    }, 120);
  };

  // Keyboard navigation for Item Typeahead in Distributor Invoicing
  const handleItemInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, fieldType: "stockNo" | "barcode") => {
    if (e.key === "Enter") {
      productSearchGenerationRef.current += 1;
      productSearchValueRef.current = "";
      if (autoAddInFlightRef.current) {
        e.preventDefault();
        return;
      }
    }

    if (showProductDropdown && productSuggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setProductSelectedIndex(prev => (prev + 1) % productSuggestions.length);
        return;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setProductSelectedIndex(prev => (prev - 1 + productSuggestions.length) % productSuggestions.length);
        return;
      } else if (e.key === "Enter") {
        e.preventDefault();
        const selected = productSuggestions[productSelectedIndex];
        if (selected) {
          applyProductAutoPopulate(selected);
        } else {
          void handleCommitDirectEntry();
        }
        return;
      } else if (e.key === "Escape") {
        e.preventDefault();
        setShowProductDropdown(false);
        return;
      }
    }

    if (e.key === "Enter") {
      e.preventDefault();
      void handleCommitDirectEntry();
    }
  };

  // Commit Direct Entry Item to Table
  const handleCommitDirectEntry = async (
    entry: DirectEntry = directEntry,
    options: {
      preserveEntry?: boolean;
      forceAppend?: boolean;
      suppressSuccessNotice?: boolean;
      onResolvedLine?: (line: BillingLineItem) => void;
    } = {}
  ) => {
    if (sourceBillingSelection) {
      if (sourceBillingSelection.sourceType === "SALES_ORDER") {
        if (!sourceOrderValidationEnabled) {
          onNotification?.("Sales Order Validation Required", "Turn on Sales Order validation before adding a barcode to this order bill.", "error");
          return false;
        }
        const code = (entry.barcode || entry.stockNo).trim();
        const quantity = Number(entry.qty);
        if (!code || !Number.isFinite(quantity) || quantity <= 0 || Number(quantity.toFixed(4)) !== quantity) {
          onNotification?.("Sales Order Barcode Required", "Enter a Sales Order barcode and a positive quantity with at most four decimal places.", "error");
          return false;
        }
        const currentQuantities = Object.fromEntries(
          sourceBillingSelection.lines.map(line => [line.sourceLineId, String(line.quantity)])
        );
        const result = applySourceBarcodeQuantityRows(
          [[code, String(quantity)]],
          sourceBillingSelection.prepared.lines,
          currentQuantities,
        );
        updateSourceBillingQuantities(result.quantities);
        if (result.rejectedRows.length) {
          setSourceOrderRejectedRows(previous => [...previous, ...result.rejectedRows]);
          onNotification?.("Sales Order Barcode Rejected", result.rejectedRows[0].reason, "error");
          return false;
        }
        setDirectEntry(previous => ({
          ...previous,
          barcode: "",
          stockNo: "",
          itemDescription: "",
          rate: "",
          qty: "1",
          discCode: "",
          discQty: "",
          discPercent: "",
          discAmt: "",
          discEditMode: "PERCENT",
        }));
        return true;
      }
      onNotification?.("Source Lines Locked", "Source-backed invoice lines can only be changed in the source review before they are added to the bill.", "error");
      return false;
    }
    if (isReadOnlyView) {
      onNotification?.("Read-Only View", "Items cannot be added while viewing a completed invoice.", "error");
      return false;
    }

    const entryRateNum = parseFloat(entry.rate) || 0;
    const entryQtyNum = parseFloat(entry.qty) || 0;
    const entryGrossVal = entryRateNum * entryQtyNum;
    const entryDiscPctNum = parseFloat(entry.discPercent) || 0;
    const entryDiscAmtRaw = parseFloat(entry.discAmt) || 0;
    const entryDiscAmt = entry.discEditMode === "AMOUNT"
      ? Math.min(entryGrossVal, Math.max(0, entryDiscAmtRaw))
      : entryDiscPctNum > 0
        ? Math.round(((entryGrossVal * entryDiscPctNum) / 100) * 100) / 100
        : Math.min(entryGrossVal, Math.max(0, entryDiscAmtRaw));

    if (!entry.stockNo && !entry.barcode && !entry.itemDescription) return false;

    // Strict Quantity Validation
    if (isNaN(entryQtyNum) || entryQtyNum <= 0) {
      onNotification?.("Validation Error", "Quantity must be a positive number greater than 0.", "error");
      return false;
    }
    if (entryQtyNum > 99999) {
      onNotification?.("Validation Error", "Quantity exceeds maximum limit of 99,999 units.", "error");
      return false;
    }

    // Strict Rate Validation
    if (isNaN(entryRateNum) || entryRateNum < 0) {
      onNotification?.("Validation Error", "Selling rate cannot be negative.", "error");
      return false;
    }
    if (entryRateNum > 9999999.99) {
      onNotification?.("Validation Error", "Selling rate exceeds maximum limit of ₹9,999,999.99.", "error");
      return false;
    }

    const rawCode = (entry.barcode || entry.stockNo || "").trim();
    if (!rawCode) {
      onNotification?.("Product Required", "Please enter or scan a valid Stock No or Barcode.", "error");
      return false;
    }

    // Authoritative Central Resolution against Product List / Item Master
    setIsResolvingProduct(true);
    let resolvedItem: any = null;
    try {
      // 1. Primary: Authoritative canonical item resolution via /universal/items/resolve
      try {
        const uniRes = await apiFetchV1<any>(`/universal/items/resolve?query=${encodeURIComponent(rawCode)}`);
        if (uniRes && (uniRes.item_id || uniRes.variant_id)) {
          resolvedItem = {
            success: true,
            product_id: uniRes.product_id || null,
            item_id: uniRes.item_id,
            variant_id: uniRes.variant_id,
            product_name: uniRes.item_name,
            sku: uniRes.variant_sku || uniRes.item_code,
            barcode: uniRes.barcode || rawCode,
            article_no: uniRes.article_no || uniRes.articleNo || uniRes.customer_article || uniRes.style_code || uniRes.styleCode || uniRes.item_code,
            article: uniRes.article || uniRes.style || uniRes.customer_article || uniRes.item_code,
            color: uniRes.color || uniRes.colour || uniRes.variant_color || uniRes.variantColor || uniRes.variant?.color || uniRes.attributes_json?.color,
            size: uniRes.size || uniRes.variant_size || uniRes.variantSize || uniRes.variant?.size || uniRes.attributes_json?.size,
            selling_price: uniRes.selling_price,
            mrp: uniRes.mrp,
            cost_price: uniRes.cost_price,
            tax_rate: uniRes.tax_rate,
            hsn_code: uniRes.hsn_code,
            uom: uniRes.primary_uom || "PCS",
            least_saleable_qty: Number(uniRes.least_saleable_qty || 1),
            current_stock: typeof uniRes.physical_on_hand === "number" ? uniRes.physical_on_hand : undefined,
            available_stock: typeof uniRes.available_to_promise === "number"
              ? uniRes.available_to_promise
              : (typeof uniRes.physical_on_hand === "number" ? uniRes.physical_on_hand : undefined),
          };
        }
      } catch {
        // Fall back to /products/resolve
      }

      if (!resolvedItem) {
        const resolveRes = await apiFetchV1<any>("/products/resolve", {
          method: "POST",
          body: JSON.stringify({
            identifier: rawCode,
            company_id: currentUser?.companyId || undefined,
          })
        });

        const errCode = resolveRes?.error_code;
        if (errCode === "PRODUCT_INACTIVE" || resolveRes?.status === "INACTIVE" || resolveRes?.disposition === "REQUIRES_REVIEW") {
          setProductInactiveState({
            isOpen: true,
            barcode: rawCode,
            name: resolveRes?.product_name || rawCode,
            reason: resolveRes?.message || "This product is marked as inactive or under quarantine review and cannot be added to transactions."
          });
          return false;
        }
        if (resolveRes?.success) {
          resolvedItem = resolveRes;
        } else {
          setProductNotFoundState({
            isOpen: true,
            barcode: rawCode,
            message: resolveRes?.message || "This product is not registered in Product List. Please add the product to Product List before continuing."
          });
          return false;
        }
      }
    } catch (err: any) {
      const errDetail = err?.data || err?.detail || {};
      if (errDetail?.error_code === "PRODUCT_INACTIVE" || errDetail?.disposition === "REQUIRES_REVIEW") {
        setProductInactiveState({
          isOpen: true,
          barcode: rawCode,
          name: errDetail?.product_name || rawCode,
          reason: errDetail?.message || "This product is marked as inactive or under quarantine review."
        });
        return false;
      }
      setProductNotFoundState({
        isOpen: true,
        barcode: rawCode,
        message: errDetail?.message || "This product is not registered in Product List. Please add the product to Product List before continuing."
      });
      return false;
    } finally {
      setIsResolvingProduct(false);
    }

    const matched = resolvedItem;
    const qty = entryQtyNum;

    // SMRITI ApplyLSQinBill: enforce Least Saleable Quantity when LSQ > 1
    const matchedLsq = Number(matched.least_saleable_qty || 1);
    const lsqCheck = validateSmritiLsqQty({
      applyLsqInBill: smritiBillingFlags.applyLsqInBill,
      lsq: matchedLsq,
      qty,
      itemName: matched.product_name || rawCode,
    });
    if (!lsqCheck.valid) {
      onNotification?.("LSQ Validation Error", lsqCheck.message || "Quantity does not meet Least Saleable Quantity.", "error");
      return false;
    }

    // SMRITI Stock-Out Action Governance (00104B ItemStockCheckInBill + 00104C StockOutActionInBill)
    const itemStockCheckInBill = smritiSystemParameterService.getBoolean("ItemStockCheckInBill", true);
    const stockOutActionInBill = smritiSystemParameterService.getNumber("StockOutActionInBill", 3);
    const allowNegStockOverride = smritiSystemParameterService.getBoolean("SMRITI.STOCK.ALLOW_NEGATIVE_STOCK", false);
    const resolvedAvailStock =
      typeof matched.available_stock === "number"
        ? matched.available_stock
        : (typeof matched.current_stock === "number" ? matched.current_stock : undefined);
    const existingQtyInCart = items
      .filter((it) => {
        if (editingLineId && !options.forceAppend && it.id === editingLineId) return false;
        const mSku = (matched.sku || rawCode || "").toLowerCase();
        return (
          (it.productId && matched.product_id && it.productId === matched.product_id) ||
          (mSku && (it.stockNo || "").toLowerCase() === mSku)
        );
      })
      .reduce((sum, it) => sum + Number(it.qty || 0), 0);
    const stockDecision = evaluateBillingStockPolicy({
      itemStockCheckInBill,
      stockOutActionInBill,
      allowNegativeStockOverride: allowNegStockOverride,
      itemName: matched.product_name || rawCode,
      availableStock: resolvedAvailStock,
      requestedQty: existingQtyInCart + qty,
    });
    if (stockDecision.action === "DISALLOW_AT_ENTRY") {
      onNotification?.("Disallow Billing — Stock Out", stockDecision.message || "Insufficient stock for billing.", "error");
      return false;
    }
    if (stockDecision.action === "WARN_AND_ALLOW" && !options.suppressSuccessNotice) {
      onNotification?.("Negative Stock Warning", stockDecision.message || "Billing with insufficient stock.", "info");
    } else if (stockDecision.action === "BLOCK_AT_SAVE" && !options.suppressSuccessNotice) {
      onNotification?.("Stock Short — Stop Bill Update", stockDecision.message || "Item added; stock replenishment needed before saving.", "info");
    }

    // ─── Billing Price Level Resolution (3-tier) ───────────────────────────
    // Tier 1: Company policy from loaded billing configuration
    const companyPriceLevel: string = (
      (billingTransactionPolicy?.configuration as any)?.default_price_level || "MRP"
    ).toUpperCase();
    const cashierOverridePolicy: string = (
      (billingTransactionPolicy?.configuration as any)?.cashier_price_override || "DISABLED"
    ).toUpperCase();

    // Tier 2: Customer profile override (pricing_basis: "MRP" | "RATE")
    const customerPricingBasis = (headerState.customer?.pricingBasis || "").toUpperCase();
    let resolvedLevel = companyPriceLevel;
    let resolvedSource = "COMPANY_POLICY";
    if (customerPricingBasis) {
      const customerMapped = customerPricingBasis === "RATE" ? "SELLING_PRICE" : customerPricingBasis;
      if (customerMapped !== resolvedLevel && ["MRP", "SELLING_PRICE", "WHOLESALE_PRICE", "PRICE_BOOK"].includes(customerMapped)) {
        resolvedLevel = customerMapped;
        resolvedSource = "CUSTOMER_PROFILE";
      }
    }
    // Tier 3: Cashier direct entry — honoured when override policy or AllowRateAlterInBill permits
    const cashierOverridePermitted =
      cashierOverridePolicy !== "DISABLED" || smritiBillingFlags.allowRateAlterInBill;

    // Resolve base rate from the matched item's price field for the effective level
    let baseRate: number;
    if (entryRateNum > 0 && cashierOverridePermitted) {
      // Cashier entered a rate and override is permitted — use cashier rate (MRP ceiling still applies below)
      baseRate = entryRateNum;
      resolvedSource = "CASHIER_OVERRIDE";
    } else if (entryRateNum > 0 && !cashierOverridePermitted) {
      // Override disabled — ignore cashier-entered rate; resolve from policy price field
      baseRate = 0; // will be overridden by level resolution below
    } else {
      baseRate = 0;
    }

    if (baseRate === 0) {
      switch (resolvedLevel) {
        case "MRP":
          baseRate = Number(matched.mrp || 0);
          break;
        case "SELLING_PRICE":
          baseRate = Number(matched.selling_price || matched.mrp || 0);
          break;
        case "WHOLESALE_PRICE":
          // wholesale_price may not always be present; fall back to selling_price
          baseRate = Number(matched.wholesale_price || matched.selling_price || matched.mrp || 0);
          break;
        case "PRICE_BOOK":
          // Price-book resolution is performed server-side via the barcode resolver.
          // The matched object carries price_book_price if the resolver populated it.
          baseRate = Number((matched as any).price_book_price || matched.selling_price || matched.mrp || 0);
          break;
        default:
          baseRate = Number(matched.selling_price || matched.mrp || 0);
      }
    }

    const rate = baseRate;

    console.debug(
      `[PriceLevel] Item=${matched.product_name || rawCode} | Level=${resolvedLevel} | Source=${resolvedSource} | Rate=₹${rate.toFixed(2)}`
    );

    // Statutory MRP Ceiling: unit rate can never exceed MRP regardless of price level or override policy
    const effectiveMrp = Number(matched.mrp || 0);
    if (effectiveMrp > 0 && rate > effectiveMrp) {
      onNotification?.(
        "Statutory Price Violation",
        `Billing rate (₹${rate.toFixed(2)}) exceeds the statutory MRP (₹${effectiveMrp.toFixed(2)}) for '${matched.product_name || rawCode}'. Billing above MRP is prohibited under the Legal Metrology Act.`,
        "error"
      );
      return false;
    }


    // Discount Bounding Validations
    if (entryDiscPctNum < 0 || entryDiscPctNum > 100) {
      onNotification?.("Validation Error", "Discount percentage must be between 0% and 100%.", "error");
      return false;
    }
    if (entryDiscAmt < 0) {
      onNotification?.("Validation Error", "Discount amount cannot be negative.", "error");
      return false;
    }
    const lineGrossValue = rate * qty;
    if (entryDiscAmt > lineGrossValue) {
      onNotification?.(
        "Validation Error",
        `Discount amount (₹${entryDiscAmt.toFixed(2)}) cannot exceed line item gross value (₹${lineGrossValue.toFixed(2)}).`,
        "error"
      );
      return false;
    }
    // Discrete UoM Check: PCS/NOS/PAIR cannot have fractional decimals
    const itemUom = matched.uom || "PCS";
    const discreteUoms = ["PCS", "PC", "NOS", "NO", "PAIR", "PRS", "BOX", "SET", "UNIT", "DOZ"];
    if (discreteUoms.includes(itemUom.toUpperCase()) && qty % 1 !== 0) {
      onNotification?.(
        "Validation Error",
        `Fractional quantity (${qty}) is not permitted for discrete unit '${itemUom}'. Please enter a whole integer quantity.`,
        "error"
      );
      return false;
    }

    let lineDiscPercent = entryDiscPctNum;
    let lineDiscAmt = entryDiscAmt;
    let lineDiscCode = entry.discCode || "ILD";

    const isRelCust = SmritiSalesPromotionService.isRelianceCustomer({
      name: headerState.customer?.name,
      code: headerState.customer?.code || headerState.customer?.id,
      customerGroupId: headerState.customer?.customerGroupId
    });

    const promoRes = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: matched.sku || matched.barcode || rawCode,
      barcode: matched.barcode || rawCode,
      category: matched.category,
      brand: matched.brand,
      rate: rate,
      qty: qty,
      customerName: headerState.customer?.name,
      customerCode: headerState.customer?.code || headerState.customer?.id,
      customerGroup: headerState.customer?.customerGroupId || (isRelCust ? "RELIANCE" : undefined),
      evalDate: new Date()
    });

    if (entry.discountSelection === "NONE") {
      lineDiscPercent = 0;
      lineDiscCode = "ILD";
      lineDiscAmt = 0;
    } else if (promoRes.promo && promoRes.applied) {
      lineDiscPercent = promoRes.discountPct;
      lineDiscCode = promoRes.promoCode;
      lineDiscAmt = Math.round(((rate * qty * lineDiscPercent) / 100) * 100) / 100;
    } else if (isRelCust) {
      lineDiscPercent = 43.76;
      lineDiscCode = "REL_RET_4376";
      lineDiscAmt = Math.round(((rate * qty * lineDiscPercent) / 100) * 100) / 100;
    }

    const lineIsTaxInclusive =
      matched.isTaxInclusive
      ?? matched.is_tax_inclusive
      ?? headerState.customer?.isTaxInclusive
      ?? headerState.customer?.is_tax_inclusive
      ?? headerState.customer?.taxInclusive
      ?? ((headerState.salesChannel || "").toUpperCase() === "POS_RETAIL");

    const lineItem: SalesLineItem = {
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      productId: matched.product_id,
      stockNo: matched.sku || matched.barcode || rawCode,
      barcode: matched.barcode || rawCode,
      itemDescription: matched.product_name || entry.itemDescription || "Item " + (items.length + 1),
      qty,
      rate,
      value: rate * qty,
      discPercent: lineDiscPercent,
      discAmt: lineDiscAmt,
      taxPercent: Number(matched.tax_rate ?? 18),
      isTaxInclusive: lineIsTaxInclusive,
      taxAmount: 0,
      total: 0,
    };

    const computedLine = calculateLineTotal(lineItem);

    // If currently editing an existing line item (SMRITI double-click edit contract)
    if (editingLineId && !options.forceAppend) {
      const existingIndex = items.findIndex(it => it.id === editingLineId);
      if (existingIndex !== -1) {
        const existing = items[existingIndex];
        setItems(prev => prev.map((it, idx) => {
          if (idx === existingIndex) {
            return {
              ...it,
              stockNo: matched.sku || it.stockNo,
              productId: matched.product_id || undefined,
              itemId: matched.item_id || undefined,
              variantId: matched.variant_id || undefined,
              barcode: matched.barcode || it.barcode,
              itemDescription: matched.product_name || it.itemDescription,
              article: matched.article_no || matched.articleNo || matched.style_code || matched.styleCode || matched.article || matched.style || entry.article || it.article,
              color: matched.color || matched.colour || matched.variant_color || matched.variantColor || entry.color || it.color,
              size: matched.size || matched.variant_size || matched.variantSize || entry.size || it.size,
              rate: computedLine.rate,
              qty: computedLine.qty,
              value: computedLine.value,
              discCode: entry.discCode,
              discQty: parseFloat(entry.discQty) || 0,
              discPercent: Number(computedLine.discPercent ?? 0),
              discAmt: Number(computedLine.discAmt ?? 0),
              total: computedLine.total,
              taxAmount: Number(computedLine.taxAmount ?? 0),
              salesStaff: entry.staff
            };
          }
          return it;
        }));

        onNotification?.("Item Updated", `Line #${existing.sNo} (${existing.stockNo}) updated successfully.`, "success");
        setEditingLineId(null);
        if (!options.preserveEntry) {
          setDirectEntry({
            barcode: "",
            stockNo: "",
            itemDescription: "",
            rate: "",
            qty: "1",
            discCode: "",
            discQty: "",
            discPercent: "",
            discAmt: "",
            discEditMode: "PERCENT",
            staff: entry.staff
          });
          setSelectedItemProductMeta(null);
          setShowProductDropdown(false);
          setProductSuggestions([]);
          if (activeItemSearchField === "barcode") {
            directBarcodeRef.current?.focus();
          } else {
            directStockNoRef.current?.focus();
          }
        }
        return true;
      }
    }

    // Duplicate scan aggregation: honors SMRITI ClubDupInBill (00103A)
    const existingIndex = (options.forceAppend || !smritiBillingFlags.clubDupInBill)
      ? -1
      : items.findIndex(it =>
          ((it.barcode && computedLine.barcode && it.barcode === computedLine.barcode) ||
           (it.stockNo && computedLine.stockNo && it.stockNo === computedLine.stockNo)) &&
          it.rate === computedLine.rate
        );

    if (existingIndex !== -1) {
      const existing = items[existingIndex];
      const updatedQty = existing.qty + qty;

      // Dynamic re-evaluation of promotional scheme on aggregated quantity (e.g. B2G1 on 3 units)
      let updatedDiscPct = existing.discPercent || 0;
      let updatedDiscCode = existing.discCode || "ILD";

      const promoRes = SmritiSalesPromotionService.resolveBestItemPromo({
        sku: existing.stockNo,
        barcode: existing.barcode,
        rate: existing.rate,
        qty: updatedQty,
        customerName: headerState.customer?.name,
        customerCode: headerState.customer?.code || headerState.customer?.id,
        customerGroup: headerState.customer?.customerGroupId || (isRelCust ? "RELIANCE" : undefined),
        evalDate: new Date()
      });

      if (promoRes.promo && promoRes.applied) {
        updatedDiscPct = promoRes.discountPct;
        updatedDiscCode = promoRes.promoCode;
      } else if (isRelCust) {
        updatedDiscPct = 43.76;
        updatedDiscCode = "REL_RET_4376";
      }

      const recomputed = calculateLineTotal({
        ...existing,
        qty: updatedQty,
        value: existing.rate * updatedQty,
        discPercent: updatedDiscPct,
        discCode: updatedDiscCode,
        taxPercent: existing.gstPercentage ?? 18,
        isTaxInclusive: existing.isTaxInclusive ?? lineIsTaxInclusive,
      });

      setItems(prev => prev.map((it, idx) => {
        if (idx === existingIndex) {
          return {
            ...it,
            qty: updatedQty,
            value: recomputed.value,
            discPercent: updatedDiscPct,
            discCode: updatedDiscCode,
            discAmt: Number(recomputed.discAmt ?? 0),
            total: recomputed.total,
            taxAmount: Number(recomputed.taxAmount ?? 0),
          };
        }
        return it;
      }));
      onNotification?.("Item Quantity Updated", `Incremented quantity of '${computedLine.itemDescription}' to ${updatedQty} units (${updatedDiscCode}: ${updatedDiscPct}% off).`, "success");
    } else {
      const newLine: BillingLineItem = {
        id: computedLine.id,
        sNo: items.length + 1,
        stockNo: matched.sku || matched.barcode || rawCode,
        barcode: matched.barcode || rawCode,
        itemDescription: computedLine.itemDescription,
        rate: computedLine.rate,
        qty: computedLine.qty,
        value: computedLine.value,
        discCode: lineDiscCode,
        discQty: parseFloat(entry.discQty) || 0,
        discPercent: Number(computedLine.discPercent ?? lineDiscPercent),
        discAmt: Number(computedLine.discAmt ?? lineDiscAmt),
        total: computedLine.total,
        salesStaff: entry.staff,
        productId: matched.product_id || undefined,
        itemId: matched.item_id || undefined,
        variantId: matched.variant_id || undefined,
        hsnCode: matched.hsn_code,
        gstPercentage: Number(computedLine.taxPercent ?? matched.tax_rate ?? 18),
        taxAmount: Number(computedLine.taxAmount ?? 0),
        isTaxInclusive: lineIsTaxInclusive,
        mrp: Number(matched.mrp),
        brand: matched.brand,
        article: matched.article_no || matched.articleNo || matched.style_code || matched.styleCode || matched.article || matched.style || entry.article,
        color: matched.color || matched.colour || matched.variant_color || matched.variantColor || entry.color,
        size: matched.size || matched.variant_size || matched.variantSize || entry.size,
        stockQty: typeof matched.available_stock === "number" ? matched.available_stock : (typeof matched.current_stock === "number" ? matched.current_stock : undefined),
        lsq: matchedLsq,
        // Rec 7 — Price Level Badge: stamp the resolved level + source at scan time
        priceLevel: resolvedLevel as BillingLineItem["priceLevel"],
        priceLevelSource: resolvedSource as BillingLineItem["priceLevelSource"],
      };

      if (options.onResolvedLine) {
        options.onResolvedLine(newLine);
      } else {
        setItems(prev => [...prev, { ...newLine, sNo: prev.length + 1 }]);
      }
      if (!options.suppressSuccessNotice) {
        onNotification?.("Item Added", `${newLine.itemDescription} added to invoice.`, "success");
      }
    }

    // Reset direct entry row
    if (!options.preserveEntry) {
      setDirectEntry({
        barcode: "",
        stockNo: "",
        itemDescription: "",
        rate: "",
        qty: "1",
        discCode: "",
        discQty: "",
        discPercent: "",
        discAmt: "",
        discEditMode: "PERCENT",
        staff: entry.staff
      });
      setSelectedItemProductMeta(null);
      setShowProductDropdown(false);
      setProductSuggestions([]);

      if (activeItemSearchField === "barcode") {
        directBarcodeRef.current?.focus();
      } else {
        directStockNoRef.current?.focus();
      }
    }
    return true;
  };

  const addImportedEntries = async (entries: { code: string; qty: number }[]) => {
    const resolvedLines: BillingLineItem[] = [];
    const failedCodes: string[] = [];
    for (const importedEntry of entries) {
      const code = importedEntry.code.trim();
      if (!code || !Number.isFinite(importedEntry.qty) || importedEntry.qty <= 0) {
        onNotification?.("Import Row Skipped", "A row was missing a valid item code or positive quantity.", "error");
        failedCodes.push(code || "missing item code");
        continue;
      }

      const added = await handleCommitDirectEntry({
        ...directEntry,
        barcode: code,
        stockNo: "",
        itemDescription: "",
        rate: "",
        qty: String(importedEntry.qty),
        discCode: "",
        discQty: "",
        discPercent: ""
      }, {
        preserveEntry: true,
        forceAppend: true,
        suppressSuccessNotice: true,
        onResolvedLine: line => resolvedLines.push(line)
      });
      if (!added) {
        failedCodes.push(code);
      }
    }

    if (resolvedLines.length > 0) {
      setItems(prev => [
        ...prev,
        ...resolvedLines.map((line, index) => ({ ...line, sNo: prev.length + index + 1 }))
      ]);
      onNotification?.(
        "Import Processing Complete",
        `${resolvedLines.length} imported row(s) were added through canonical item resolution. Review the backend billing preview before settlement.`,
        "info"
      );
    }
    if (failedCodes.length > 0) {
      const failedSummary = failedCodes.slice(0, 5).join(", ");
      const remainingCount = failedCodes.length - 5;
      onNotification?.(
        "Import Validation",
        `${failedCodes.length} row(s) could not be added: ${failedSummary}${remainingCount > 0 ? `, and ${remainingCount} more` : ""}.`,
        "error"
      );
    }
  };

  const handleBarcodeCSVImport = (importedItems: ResolvedCartItem[]) => {
    if (sourceBillingSelection) {
      onNotification?.("Source Lines Locked", "Barcode imports cannot be added to a source-backed invoice.", "error");
      return;
    }
    const isRel = SmritiSalesPromotionService.isRelianceCustomer(headerState.customer);
    const newLines: BillingLineItem[] = importedItems.map((item, idx) => {
      const mrp = Number(item.catalog_mrp || 0);
      const rate = mrp > 0 ? mrp : Number(item.effective_selling_price || 0);
      const hasMarkdown = isRel || Boolean(item.mrp_markdown_display && item.mrp_markdown_display.includes("43.76%"));
      const discPct = hasMarkdown ? 43.76 : 0;
      const discCode = hasMarkdown ? "REL_RET_4376" : "ILD";
      const discAmt = discPct > 0 ? Math.round(((rate * item.quantity * discPct) / 100) * 100) / 100 : 0;

      const computed = calculateLineTotal({
        id: `csv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        productId: item.product_id,
        stockNo: item.resolved_sku || item.barcode,
        barcode: item.barcode || item.resolved_sku,
        itemDescription: item.resolved_item,
        qty: item.quantity,
        rate: rate,
        value: rate * item.quantity,
        discPercent: discPct,
        discAmt: discAmt,
        taxPercent: item.gst_rate || 5,
        taxAmount: 0,
        total: 0
      });

      return {
        id: computed.id,
        sNo: items.length + idx + 1,
        stockNo: item.resolved_sku || item.barcode,
        barcode: item.barcode || item.resolved_sku,
        itemDescription: item.resolved_item,
        rate: computed.rate,
        qty: computed.qty,
        value: computed.value,
        discCode: discCode,
        discQty: computed.qty,
        discPercent: discPct,
        discAmt: Number(computed.discAmt ?? discAmt),
        total: computed.total,
        salesStaff: item.salesperson_id || directEntry.staff || headerState.salesStaff || "",
        productId: item.product_id,
        hsnCode: item.hsn_code,
        gstPercentage: item.gst_rate || 5,
        taxAmount: Number(computed.taxAmount ?? 0),
        isTaxInclusive: item.is_tax_inclusive,
        mrp: mrp,
        priceLevel: "MRP",
        priceLevelSource: "CUSTOMER_PROFILE"
      };
    });

    setItems(prev => [...prev, ...newLines.map((l, i) => ({ ...l, sNo: prev.length + i + 1 }))]);
    onNotification?.(
      "Import Processing Complete",
      `${newLines.length} verified CSV row(s) added to cart with institutional discounts.`,
      "success"
    );
  };

  const handleBulkItemsImport = (importedItems: { product: Product; qty: number }[]) => {
    void addImportedEntries(importedItems.map(({ product, qty }) => ({
      code: String(product.barcode || product.sku || product.code || product.id || ""),
      qty
    })));
  };

  // Remove Item
  const handleRemoveItem = (id: string) => {
    if (sourceBillingSelection) {
      onNotification?.("Source Lines Locked", "Clear the source selection to discard these lines; quantities are changed in source review.", "error");
      return;
    }
    setItems(prev => prev.filter(it => it.id !== id).map((it, idx) => ({ ...it, sNo: idx + 1 })));
    if (editingLineId === id) {
      setEditingLineId(null);
    }
    setTimeout(() => {
      directStockNoRef.current?.focus();
    }, 0);
  };

  // Enterprise Retail: Double-click row to edit in Direct Entry Grid (SMRITI contract)
  const handleRowDoubleClick = (item: BillingLineItem, idx: number) => {
    if (isReadOnlyView) return;
    if (sourceBillingSelection) {
      onNotification?.("Source Lines Locked", "Source-backed line quantities and rates cannot be edited in the invoice grid.", "info");
      return;
    }
    setSelectedRowIndex(idx);
    setEditingLineId(item.id);
    setDirectEntry({
      barcode: item.barcode || "",
      stockNo: item.stockNo || "",
      itemDescription: item.itemDescription || "",
      rate: String(item.rate),
      qty: String(item.qty),
      discCode: item.discCode || "",
      discQty: String(item.discQty || ""),
      discPercent: item.discPercent ? String(item.discPercent) : "",
      discAmt: item.discAmt ? Number(item.discAmt).toFixed(2) : "",
      discEditMode: item.discAmt && !item.discPercent ? "AMOUNT" : "PERCENT",
      staff: item.salesStaff || directEntry.staff
    });
    onNotification?.("Editing Line Item", `Item #${item.sNo} (${item.stockNo}) loaded into Direct Entry. Modify and press Enter to save.`, "info");
    directStockNoRef.current?.focus();
  };

  const handleReturnInvoice = () => {
    setTransactionBrowserTab("INVOICES");
    setTransactionBrowserInvoiceStatus(undefined);
    setTransactionBrowserOpenVersion(version => version + 1);
    setShowTransactionBrowserModal(true);
  };

  const openRecallModal = () => {
    setRecallSearchQuery("");
    void fetchSuspendedInvoices(headerState.customer?.isDependant ? headerState.customer.id : undefined);
    setShowRecallModal(true);
  };

  // Suspend / Hold Invoice (Isolated POS Parked Cart Store - ADR-005 compliant)
  const handleSuspendInvoice = async () => {
    if (sourceBillingSelection) {
      onNotification?.("Source Invoice Cannot Be Held", "Source billing is committed only through the reviewed atomic invoice flow.", "error");
      return;
    }
    if (items.length === 0) {
      onNotification?.("Suspend Bill", "No items to suspend.", "error");
      return;
    }

    const cleanPrefix = (headerState.docPrefix || "POS").replace(/[/\\\s]+/g, "-").replace(/-+$/g, "") || "POS";
    const suspendedNo = `HOLD-${cleanPrefix}-${headerState.docNo || "1"}-${Date.now().toString().slice(-4)}`;
    const parkedPayload = {
      hold_slip_number: suspendedNo,
      branch_id: normalizeBranchId(getTenantCompanyContext().branchId),
      customer_id: headerState.customer?.id || null,
      customer_name: headerState.customer?.name || "Counter Cash Sale",
      customer_phone: headerState.customer?.mobile || null,
      items_count: items.length,
      total_amount: summaryTotals.netAmount,
      cart_snapshot: {
        headerState,
        items,
        transporterRows,
        addonRows
      }
    };

    try {
      const saved = await apiFetchV1<any>("/pos/parked-carts", {
        method: "POST",
        body: JSON.stringify(parkedPayload)
      });
      const suspended = {
        id: saved.id || suspendedNo,
        holdSlipNumber: saved.hold_slip_number || suspendedNo,
        sourceType: "PARKED_CART" as const,
        header: { ...headerState },
        items: [...items],
        transporterRows: [...transporterRows],
        addonRows: [...addonRows],
        rule_snapshots: parkedPayload.cart_snapshot,
        date: new Date().toLocaleTimeString(),
        netAmount: summaryTotals.netAmount
      };
      setSuspendedBills(prev => [suspended, ...prev]);
      setItems([]);
      setActiveDraftId(null);
      setTransporterRows(DEFAULT_TRANSPORTER_ROWS.map(r => ({ ...r })));
      setAddonRows(DEFAULT_ADDON_ROWS.map(r => ({ ...r })));
      setHeaderState(prev => ({
        ...prev,
        docNo: String((parseInt(prev.docNo) || 1) + 1),
        customer: null
      }));
      setCustomerSearchInput("");
      setManualBillDiscountVal("");
      handleResetManualBillDiscount();
      onNotification?.("Invoice Suspended", `Bill ${suspended.holdSlipNumber} parked in isolated cart storage. Zero inventory/credit impact.`, "success");
    } catch (error) {
      onNotification?.(
        "Hold Could Not Be Saved",
        toFriendlyError(error, "We couldn't park this bill right now. Your open bill is still intact — try again."),
        "error"
      );
    }
  };

  // Recall Suspended Invoice / Parked Cart
  const handleRecallInvoice = async (suspended: any) => {
    if (suspended.sourceType !== "PARKED_CART" || !suspended.holdSlipNumber) {
      onNotification?.("Resume Unavailable", "Only server-backed parked carts can be recalled here. Legacy suspended invoices are view-only.", "error");
      return;
    }
    try {
      const recallKey = suspended.id || suspended.holdSlipNumber;
      await apiFetchV1(`/pos/parked-carts/${encodeURIComponent(recallKey)}/recall`, {
        method: "POST"
      });
    } catch (error) {
      onNotification?.(
        "Held Cart Could Not Be Recalled",
        toFriendlyError(error, "We couldn't restore this held bill right now. Your current bill is unchanged."),
        "error"
      );
      return;
    }
    setHeaderState(suspended.header);
    setItems(suspended.items);
    const restoredTransporters = suspended.transporterRows?.length > 0
      ? suspended.transporterRows
      : (suspended.rule_snapshots?.transporterRows?.length > 0 ? suspended.rule_snapshots.transporterRows : null);
    if (restoredTransporters) {
      setTransporterRows(restoredTransporters);
    } else {
      setTransporterRows(DEFAULT_TRANSPORTER_ROWS.map(r => ({ ...r })));
    }

    const restoredAddons = suspended.addonRows?.length > 0
      ? suspended.addonRows
      : (suspended.rule_snapshots?.addonRows?.length > 0 ? suspended.rule_snapshots.addonRows : null);
    if (restoredAddons) {
      setAddonRows(restoredAddons);
    } else {
      setAddonRows(DEFAULT_ADDON_ROWS.map(r => ({ ...r })));
    }

    if (suspended.header.customer) {
      setCustomerSearchInput(suspended.header.customer.name);
    }
    setSuspendedBills(prev => prev.filter(b => b.id !== suspended.id));
    setShowRecallModal(false);
    setIsReadOnlyView(false);
    setActiveDraftId(null);
    setLoadedDocMetadata(null);
    onNotification?.("Invoice Recalled", `Restored bill ${suspended.holdSlipNumber || suspended.header.docNo}`, "success");
  };

  const handleDiscardSuspendedBill = async (bill: any) => {
    if (bill.sourceType !== "PARKED_CART" || !bill.holdSlipNumber) return;
    try {
      const discardKey = bill.id || bill.holdSlipNumber;
      await apiFetchV1(`/pos/parked-carts/${encodeURIComponent(discardKey)}`, { method: "DELETE" });
    } catch (error) {
      onNotification?.(
        "Parked Cart Could Not Be Deleted",
        toFriendlyError(error, "We couldn't remove that parked cart right now. Please try again."),
        "error"
      );
      return;
    }
    setSuspendedBills(prev => prev.filter(existing => existing.id !== bill.id));
    onNotification?.("Parked Cart Discarded", `Parked cart ${bill.holdSlipNumber} removed.`, "info");
  };

  // Save as Draft Sales Invoice (persisted SalesInvoice, status="Draft", zero stock/GL mutations)
  const handleSaveDraftInvoice = async () => {
    if (isConsolidatedSalesOrderBilling) {
      onNotification?.(
        "Consolidated Invoice Must Be Posted",
        "A multi-order invoice must use the atomic settlement flow so all Sales Order allocations are committed together.",
        "info",
      );
      return;
    }
    if (activeDraftId && sourceBillingSelection) {
      onNotification?.(
        "Source Draft Already Saved",
        "This source-linked draft is saved and cannot be edited or duplicated here. Cancel the draft and prepare the source again to create a new draft.",
        "info",
      );
      return;
    }
    if (items.length === 0) {
      onNotification?.("Save as Draft", "No items to save as draft.", "error");
      return;
    }

    const isCreditTx = headerState.transaction === "Credit";
    const draftPayload = {
      series_id: resolvedPrefixInfo?.seriesId ?? undefined,
      date: new Date().toISOString().split("T")[0],
      customer_id: headerState.customer?.id || null,
      customer_name: headerState.customer?.name || "Counter Cash Sale",
      customer_gstin: headerState.billedGstin || headerState.customer?.gstNumber || null,
      billed_party_gstin_id: headerState.billedPartyGstinId || null,
      billing_location_id: headerState.billingLocationId || null,
      billing_store_code: headerState.billingStoreCode || null,
      billing_address: headerState.billingAddress || null,
      delivery_location_id: headerState.deliveryLocationId || null,
      delivery_store_code: headerState.deliveryStoreCode || null,
      delivery_gstin: headerState.deliveryGstin || null,
      delivery_location_snapshot: headerState.deliveryLocationSnapshot || null,
      shipping_address: headerState.shippingAddress || null,
      warehouse_id: headerState.dispatchFromLocationId || null,
      dispatch_from_location_id: headerState.dispatchFromLocationId || null,
      dispatch_from_snapshot: headerState.dispatchFromSnapshot || null,
      place_of_supply_code: headerState.placeOfSupplyCode || null,
      po_reference: headerState.poReference || null,
      customer_po_id: headerState.customerPoId || null,
      source_document_type: isConsolidatedSalesOrderBilling
        ? "SALES_ORDER_CONSOLIDATED"
        : sourceBillingSelection?.sourceType === "PACKING_SLIP"
        ? "PACKING_SLIP_CONSOLIDATED"
        : sourceBillingSelection?.sourceType || headerState.billingSource || "DIRECT",
      source_document_id: isConsolidatedSalesOrderBilling
        ? null
        : sourceBillingSelection?.documentId || headerState.customerPoId || null,
      sales_channel: headerState.salesChannel || "B2B_WHOLESALE",
      psv_party_id: headerState.psvPartyId || null,
      status: "Draft",
      is_draft: true,
      payment_mode: isCreditTx ? "CREDIT" : "CASH",
      paid_amount: 0,
      balance_amount: summaryTotals.netAmount,
      discount_amount: summaryTotals.itemDiscount + summaryTotals.billDiscount,
      net_amount: summaryTotals.netAmount,
      taxable_value: summaryTotals.salesValue,
      tax_total: summaryTotals.totalTax,
      grand_total: summaryTotals.netAmount,
      salesperson_name: headerState.salesStaff,
      remarks: headerState.remarks || "Draft Sales Invoice",
      items: items.map((it, idx) => ({
        product_id: it.productId || it.stockNo,
        item_id: it.itemId || null,
        variant_id: it.variantId || null,
        code: it.stockNo,
        name: it.itemDescription,
        quantity: it.qty,
        price: it.rate,
        disc_pct: 0,
        disc_amt: postingLines[idx]?.discountAmount ?? 0,
        gst_rate: it.gstPercentage,
        hsn_code: it.hsnCode,
        mrp: it.mrp,
        is_tax_inclusive: it.isTaxInclusive,
        line_no: idx + 1,
        salesperson_name: it.salesStaff || null,
        customer_po_line_id: it.customerPoLineId || null,
        source_line_type: it.customerPoLineId ? "CUSTOMER_PO" : it.sourceLineType || null,
        source_line_id: it.customerPoLineId || it.sourceLineId || null
      })),
      rule_snapshots: {
        transaction_type: isCreditTx ? "Credit" : "Cash",
        headerState,
        transporterRows,
        addonRows
      }
    };

    try {
      if (activeDraftId) {
        const updated = await apiFetchV1<any>(`/sales/invoices/${activeDraftId}`, {
          method: "PUT",
          body: JSON.stringify(draftPayload)
        });
        onNotification?.(
          "Draft Updated",
          `Draft invoice #${updated.invoice_no || headerState.docNo} updated. Zero stock/GL mutations.`,
          "success"
        );
      } else {
        const saveUrl = sourceBillingSelection ? "/billing/sources/draft" : "/sales/invoices";
        const saveBody = sourceBillingSelection
          ? {
            source_type: sourceBillingSelection.sourceType,
            source_document_id: sourceBillingSelection.documentId,
            lines: sourceBillingSelection.lines.map(line => ({
              source_document_id: line.sourceDocumentId,
              source_line_id: line.sourceLineId,
              quantity: line.quantity,
            })),
            invoice: draftPayload,
          }
          : draftPayload;
        const saved = await apiFetchV1<any>(saveUrl, {
          method: "POST",
          body: JSON.stringify(saveBody)
        });
        setActiveDraftId(saved.id);
        setHeaderState(prev => ({
          ...prev,
          docNo: saved.invoice_no || prev.docNo
        }));
        onNotification?.(
          "Draft Saved",
          `Draft invoice #${saved.invoice_no} saved. Zero stock deducted, no GL impact.`,
          "success"
        );
      }
    } catch (err: any) {
      onNotification?.("Draft Save Failed", err?.message || "Failed to save draft invoice.", "error");
    }
  };

  const handlePrintDraftPreview = () => {
    if (items.length === 0) {
      onNotification?.(
        "Draft Print Preview",
        "Cart is empty. Add items or scan barcodes before previewing a draft invoice.",
        "error"
      );
      return;
    }
    if (sourceBillingSelection) {
      onNotification?.(
        "Source Draft Preview",
        sourceBillingSelection.sourceType === "SALES_ORDER"
          ? "This saved draft is not linked to the Sales Order allocation ledger. Re-prepare the Sales Order and use Settle & Post to complete billing."
          : "Save this Packing Slip invoice as a draft; settlement and posting are disabled for this workflow.",
        "info",
      );
      return;
    }

    const draftDocNo = activeDraftId 
      ? (headerState.docNo || `DRAFT-${activeDraftId.slice(-6)}`) 
      : (headerState.docNo || "DRAFT-PREVIEW");

    setLastCompletedInvoice({
      id: activeDraftId || "DRAFT-CURRENT",
      invoiceId: activeDraftId || undefined,
      invoiceNumber: draftDocNo,
      date: headerState.billDate || new Date().toISOString().split("T")[0],
      customerName: headerState.customer?.name || (typeof headerState.customer === "string" ? headerState.customer : ""),
      customerMobile: (headerState.customer as any)?.phone || (headerState.customer as any)?.mobile || "",
      customerGstin: headerState.billedGstin || (headerState.customer as any)?.gstin || (headerState.customer as any)?.gstNumber || "",
      shippingGstin: headerState.deliveryGstin || "",
      billingAddress: headerState.billingAddress || (headerState.customer as any)?.address || "",
      shippingAddress: headerState.shippingAddress || (headerState.customer as any)?.address || headerState.billingAddress || "",
      items: items.map((it, idx) => {
        const previewLine = previewIsCurrent ? billingPreview?.result?.lines?.[idx] : undefined;
        return {
          code: it.stockNo,
          name: it.itemDescription,
          description: it.itemDescription,
          quantity: it.qty,
          rate: it.rate,
          mrp: it.mrp,
          discount: previewLine?.discount_amount ?? postingLines[idx]?.discountAmount ?? 0,
          taxableValue: previewLine?.taxable_value,
          tax: previewLine?.tax_amount ?? it.taxAmount ?? 0,
          amount: previewLine?.total_amount ?? it.total,
          hsn: it.hsnCode || "",
          hsnCode: it.hsnCode || "",
          gstRate: it.gstPercentage,
          disc_pct: previewLine?.disc_pct ?? it.discPercent,
        };
      }),
      subtotal: summaryTotals.salesValue,
      discount: summaryTotals.itemDiscount + summaryTotals.billDiscount,
      tax: summaryTotals.totalTax,
      roundOff: summaryTotals.roundOff,
      total: summaryTotals.netAmount,
      totalTendered: 0,
      changeDue: 0,
      paymentMode: headerState.transaction === "Credit" ? "CREDIT" : "DRAFT",
      status: "Draft",
      isDraft: true,
      salesStaff: headerState.salesStaff || "",
    });

    setShowPrintModal(true);
    onNotification?.(
      "Draft Print Preview",
      `Opened Draft Tax Invoice print preview for ${draftDocNo}.`,
      "info"
    );
  };

  const handleActualReprintInvoice = () => {
    if (lastCompletedInvoice) {
      setShowPrintModal(true);
      if (lastCompletedInvoice.invoiceId && !lastCompletedInvoice.isDraft) {
        void openCanonicalInvoicePrint(lastCompletedInvoice.invoiceId);
      }
      return;
    }

    if (items.length > 0) {
      handlePrintDraftPreview();
      return;
    }

    onNotification?.(
      "Reprint",
      "No invoice is currently loaded or available to print. Add items to cart to preview a draft bill.",
      "error"
    );
  };
  handleReprintInvoiceRef.current = handleActualReprintInvoice;

  // Statutory Amendment Handlers (ADR-005 Compliant)
  const executeCancelAndReissue = async () => {
    if (!loadedDocMetadata?.id) return;
    setBillingConfirm(null);
    try {
      await apiFetchV1(`/sales/invoices/${loadedDocMetadata.id}/cancel`, {
        method: "POST"
      });
      setIsReadOnlyView(false);
      setActiveDraftId(null);
      const cancelledDocNo = loadedDocMetadata.docNo;
      setLoadedDocMetadata(null);
      onNotification?.(
        "Invoice Cancelled & Unlocked",
        `Invoice ${cancelledDocNo} cancelled. Line items unlocked in cart for correction and re-issuance.`,
        "success"
      );
    } catch (err: unknown) {
      onNotification?.(
        "Cancellation Failed",
        toBusinessErrorMessage(err, "Unable to cancel this invoice right now. Please check your connection or permissions and try again."),
        "error"
      );
    }
  };

  const handleCancelAndReissue = () => {
    if (!loadedDocMetadata?.id) return;
    setBillingConfirm({
      title: `Cancel Invoice ${loadedDocMetadata.docNo}?`,
      message: "This voids the posted invoice, reverses inventory and ledger postings, and unlocks items in the cart for correction.",
      confirmLabel: "Cancel & Unlock Invoice",
      variant: "danger",
      onConfirm: executeCancelAndReissue,
    });
  };

  const executeIssueCreditNote = async () => {
    if (!loadedDocMetadata?.id) return;
    setBillingConfirm(null);
    try {
      const res = await apiFetchV1<any>("/sales/returns", {
        method: "POST",
        body: JSON.stringify({
          invoice_id: loadedDocMetadata.id,
          customer_id: headerState.customer?.id || null,
          items: items.map(it => ({
            product_id: it.productId || it.stockNo,
            item_id: it.itemId || null,
            variant_id: it.variantId || null,
            code: it.stockNo,
            name: it.itemDescription,
            quantity: it.qty,
            price: it.rate,
            gst_rate: it.gstPercentage
          })),
          remarks: `Statutory Credit Note against ${loadedDocMetadata.docNo}`
        })
      });
      onNotification?.(
        "Credit Note Issued",
        `Statutory Credit Note #${res.return_no || res.id} created against ${loadedDocMetadata.docNo}.`,
        "success"
      );
    } catch (err: unknown) {
      onNotification?.(
        "Credit Note Failed",
        toBusinessErrorMessage(err, "Unable to issue Credit Note right now. Please review invoice eligibility and try again."),
        "error"
      );
    }
  };

  const handleIssueCreditNote = () => {
    if (!loadedDocMetadata?.id) return;
    setBillingConfirm({
      title: "Issue Statutory Credit Note?",
      message: `Create a GST Credit Note (Sales Return) linked to posted invoice ${loadedDocMetadata.docNo}?`,
      confirmLabel: "Issue Credit Note",
      variant: "warning",
      onConfirm: executeIssueCreditNote,
    });
  };

  // Select and load document from Invoicing Transaction Browser
  const handleSelectDocumentFromBrowser = async (docType: InvoicingBrowserTab, doc: any) => {
    try {
      if (docType === "SUSPENDED") {
        handleRecallInvoice(doc);
        return;
      }

      let fullDoc = doc;
      if (doc.id && (docType === "INVOICES" || docType === "CANCELLED")) {
        try {
          const cleanId = String(doc.id).replace(/^:/, "").trim();
          const fetched = await apiFetchV1<any>(`/sales/invoices/${encodeURIComponent(cleanId)}`);
          if (fetched) fullDoc = fetched;
        } catch {
          fullDoc = doc;
        }
      } else if (doc.id && docType === "ORDERS") {
        try {
          const cleanId = String(doc.id || doc.order_no || doc.po_number || "").replace(/^:/, "").trim();
          if (cleanId) {
            if (doc.po_number && !doc.order_no) {
              const fetched = await apiFetchV1<any>(`/sales/customer-pos/${encodeURIComponent(cleanId)}`);
              if (fetched) fullDoc = fetched;
            } else {
              const fetched = await apiFetchV1<any>(`/sales/orders/${encodeURIComponent(cleanId)}`);
              if (fetched) fullDoc = fetched;
            }
          }
        } catch {
          fullDoc = doc;
        }
      }

      const docNo = fullDoc.invoice_no || fullDoc.order_no || fullDoc.return_no || fullDoc.po_number || "DOC";
      const dateStr = fullDoc.date || fullDoc.billDate || fullDoc.po_date || new Date().toLocaleDateString("en-GB");

      setHeaderState(prev => ({
        ...prev,
        docNo: docNo,
        docPrefix: "",
        billDate: dateStr,
        customer: {
          id: fullDoc.customer_id || "CUST-WALK",
          name: fullDoc.customer_name || "Counter Walk-in",
          gstNumber: fullDoc.customer_gstin || "",
          email: "",
          phone: "",
          address: fullDoc.billing_address || "",
        } as any,
        billedGstin: fullDoc.customer_gstin || null,
        billedPartyGstinId: fullDoc.billed_party_gstin_id || null,
        deliveryLocationId: fullDoc.delivery_location_id || null,
        deliveryStoreCode: fullDoc.delivery_store_code || null,
        deliveryGstin: fullDoc.delivery_gstin || null,
        deliveryLocationSnapshot: fullDoc.delivery_location_snapshot || null,
        dispatchFromLocationId: fullDoc.dispatch_from_location_id || fullDoc.warehouse_id || prev.dispatchFromLocationId || null,
        dispatchFromName: fullDoc.dispatch_from_snapshot?.location_name || fullDoc.dispatch_from_snapshot?.name || prev.dispatchFromName || null,
        dispatchFromSnapshot: fullDoc.dispatch_from_snapshot || prev.dispatchFromSnapshot || null,
        placeOfSupplyCode: fullDoc.place_of_supply_code || null,
        poReference: fullDoc.po_reference || fullDoc.po_number || null,
        remarks: fullDoc.remarks || `Audit View: ${fullDoc.status || "Finalized"}`,
      }));

      const rawItems = fullDoc.items || fullDoc.lines || [];
      const mappedItems: BillingLineItem[] = rawItems.map((it: any, idx: number) => {
        const rate = Number(it.price || it.rate || it.unit_price || 0);
        const qty = Number(it.quantity || it.qty || it.quantity_ordered || 1);
        const taxable = Number(it.taxable_value || (rate * qty));
        const discAmt = Number(it.disc_amt || 0);
        const total = Number(it.total_amount || it.total || it.ordered_value || (taxable + Number(it.tax_amount || 0)));
        return {
          id: it.id ? String(it.id) : `audit-item-${idx}`,
          sNo: idx + 1,
          stockNo: it.code || it.stock_no || "SKU",
          barcode: it.barcode || it.ean || it.code || "",
          itemDescription: it.name || it.description || "Line Item",
          article: it.article_no || it.articleNo || it.article_code || it.articleCode || it.style_code || it.styleCode || it.style,
          color: it.color || it.colour || it.variant_color || it.variantColor,
          size: it.size || it.variant_size || it.variantSize,
          rate,
          qty,
          value: taxable,
          discCode: "",
          discQty: 0,
          discPercent: Number(it.disc_pct || it.discPercent || 0),
          discAmt,
          total,
          salesStaff: headerState.salesStaff,
          productId: it.product_id,
          itemId: it.item_id,
          variantId: it.variant_id,
          hsnCode: it.hsn_code,
          gstPercentage: Number(it.gst_rate || 0),
          taxAmount: Number(it.tax_amount || 0),
          mrp: it.mrp ? Number(it.mrp) : undefined,
        };
      });

      setItems(mappedItems);

      const isDraftDoc = String(fullDoc.status || "").trim().toUpperCase() === "DRAFT";
      if (isDraftDoc) {
        setIsReadOnlyView(false);
        setActiveDraftId(fullDoc.id);
        setLoadedDocMetadata({
          id: fullDoc.id,
          docNo: docNo,
          docType: docType,
          status: "Draft",
          date: dateStr,
          customerName: fullDoc.customer_name || "Counter Walk-in",
          grandTotal: Number(fullDoc.grand_total || fullDoc.total_amount || 0),
        });
        onNotification?.(
          "Draft Loaded",
          `Loaded Draft Invoice ${docNo}. Cart is editable; settle or save draft when ready.`,
          "info"
        );
      } else {
        setIsReadOnlyView(true);
        setActiveDraftId(null);
        setLoadedDocMetadata({
          id: fullDoc.id,
          docNo: docNo,
          docType: docType,
          status: fullDoc.status || "Completed",
          date: dateStr,
          customerName: fullDoc.customer_name || "Counter Walk-in",
          grandTotal: Number(fullDoc.grand_total || fullDoc.total_amount || 0),
        });
        onNotification?.(
          "Audit Mode Active",
          `Loaded ${docNo} in Read-Only Mode. All modifications locked.`,
          "success"
        );
      }
    } catch (err: any) {
      console.error("[BillingTerm] Failed to inspect document:", err);
      onNotification?.("Error", "Failed to load document into terminal.", "error");
    }
  };

  const handleExitReadOnlyMode = () => {
    setIsReadOnlyView(false);
    setLoadedDocMetadata(null);
    setActiveDraftId(null);
    handleNewInvoice();
    onNotification?.("Active Billing", "Returned to new bill creation mode.", "success");
  };

  // Handle Settlement Completion
  const handleCompleteSettlement = async (
    payments: SettlementPaymentRow[],
    totalTendered: number,
    changeDue: number,
    denominations?: any
  ) => {
    if (isSalesOrderSourceBilling && !sourceOrderValidationEnabled) {
      onNotification?.("Sales Order Validation Required", "Turn on Sales Order validation before billing or posting these order lines.", "error");
      return;
    }
    const isCreditTx = headerState.transaction === "Credit" || payments.some(p => (p.mode || "").toUpperCase() === "CREDIT");
    if (sourceBillingSelection && !isSalesOrderSourceBilling) {
      setShowSettlementModal(false);
      await handleSaveDraftInvoice();
      return;
    }
    if (isSalesOrderSourceBilling && !sourceBillingSelection?.commitEnabled) {
      onNotification?.("Sales Order Posting Disabled", "The server rollout setting has not enabled Sales Order posting. Your invoice is preserved for review.", "error");
      return;
    }
    console.error("[SETTLEMENT CHECK] handleCompleteSettlement invoked", {
      isCreditTx,
      billingPolicyLoading,
      hasPolicy: Boolean(billingTransactionPolicy),
      billingPolicyError,
      channelConflict: transactionCustomerPolicy?.channel_conflict,
      permittedTransactions,
      requirePo: transactionCustomerPolicy?.require_po_number,
      poReference: headerState.poReference,
      creditOverrideRequired: Boolean(
        isCreditTx
        && transactionCustomerPolicy
        && !transactionCustomerPolicy.unlimited_credit
        && transactionCustomerPolicy.available_credit !== null
        && transactionCustomerPolicy.available_credit !== undefined
        && summaryTotals.netAmount > transactionCustomerPolicy.available_credit
      ),
      isStoreLocationRequired,
      deliveryLocationId: headerState.deliveryLocationId,
      deliveryStoreCode: headerState.deliveryStoreCode,
    });
    const roundCurrency = (amount: number) => Math.round(amount * 100) / 100;
    const creditOverrideRequired = Boolean(
      isCreditTx
      && transactionCustomerPolicy
      && !transactionCustomerPolicy.unlimited_credit
      && transactionCustomerPolicy.available_credit !== null
      && transactionCustomerPolicy.available_credit !== undefined
      && summaryTotals.netAmount > transactionCustomerPolicy.available_credit
    );

    if (billingPolicyLoading || !billingTransactionPolicy || billingPolicyError) {
      console.error("[SETTLEMENT BLOCKED] billingPolicyLoading/error");
      onNotification?.("Billing Policy Unavailable", billingPolicyError || "The current billing policy has not finished loading. Your cart is preserved.", "error");
      return;
    }
    if (transactionCustomerPolicy?.channel_conflict) {
      console.error("[SETTLEMENT BLOCKED] channel_conflict");
      onNotification?.("Channel Policy Conflict", "The customer's configured sales channel is not allowed by company or branch policy. Ask an administrator to resolve the configuration.", "error");
      return;
    }
    if (!permittedTransactions.includes(isCreditTx ? "CREDIT" : "CASH")) {
      console.error("[SETTLEMENT BLOCKED] transaction type not allowed");
      onNotification?.("Transaction Type Not Allowed", "The selected cash or credit mode is not permitted for this customer and branch.", "error");
      return;
    }
    if (transactionCustomerPolicy?.require_po_number && !headerState.poReference?.trim() && !headerState.customerPoId) {
      console.error("[SETTLEMENT BLOCKED] require_po_number");
      onNotification?.("PO Reference Required", "Enter the customer purchase-order reference in Details before settlement.", "error");
      return;
    }
    if (creditOverrideRequired && (
      !transactionCustomerPolicy?.can_override_credit
      || !transactionCustomerPolicy.allow_credit_override
      || !creditOverrideReason.trim()
    )) {
      console.error("[SETTLEMENT BLOCKED] creditOverrideRequired");
      onNotification?.(
        "Credit Override Required",
        transactionCustomerPolicy?.can_override_credit && transactionCustomerPolicy.allow_credit_override
          ? "Enter an authorized business justification in Details before settlement."
          : "The invoice exceeds the customer's available credit and no authorized override is available.",
        "error",
      );
      return;
    }

    // Governed System Parameter Checks
    const isB2BCreditAllowed = Boolean(
      permittedTransactions.includes("CREDIT") ||
      (headerState.customer as any)?.creditLimit ||
      smritiSystemParameterService.getBoolean("AllowCreditBilling", true)
    );
    if (isCreditTx && !isB2BCreditAllowed) {
      console.error("[SETTLEMENT BLOCKED] AllowCreditBilling false");
      onNotification?.("Credit Billing Disabled", "Credit billing is prohibited by System Parameter [AllowCreditBilling].", "error");
      return;
    }

    if (!headerState.customer && smritiSystemParameterService.getBoolean("InBillingCustSelectionCompulsary", false)) {
      console.error("[SETTLEMENT BLOCKED] InBillingCustSelectionCompulsary");
      onNotification?.("Customer Required", "Customer selection is mandatory for billing per System Parameter [InBillingCustSelectionCompulsary].", "error");
      return;
    }

    if (!salesmanPolicy.valid) {
      onNotification?.("Salesperson Required", salesmanPolicy.message || "Assign a salesperson before saving invoice.", "error");
      return;
    }

    // SMRITI Negative Billing Guard (00104B ItemStockCheckInBill + 00104C StockOutActionInBill)
    const itemStockCheckInBill = smritiSystemParameterService.getBoolean("ItemStockCheckInBill", true);
    const stockOutActionInBill = smritiSystemParameterService.getNumber("StockOutActionInBill", 3);
    const allowNegOverride = smritiSystemParameterService.getBoolean("SMRITI.STOCK.ALLOW_NEGATIVE_STOCK", false);
    if (!allowNegOverride && itemStockCheckInBill && stockOutActionInBill !== 1) {
      const qtyByItemKey = new Map<string, { name: string; totalQty: number; availableStock?: number }>();
      for (const it of items) {
        const key = it.productId || it.variantId || it.stockNo;
        const prev = qtyByItemKey.get(key);
        const avail = typeof it.stockQty === "number" ? it.stockQty : prev?.availableStock;
        qtyByItemKey.set(key, {
          name: it.itemDescription || it.stockNo,
          totalQty: (prev?.totalQty || 0) + Number(it.qty || 0),
          availableStock: avail,
        });
      }
      for (const entryStock of qtyByItemKey.values()) {
        const decision = evaluateBillingStockPolicy({
          itemStockCheckInBill,
          stockOutActionInBill,
          allowNegativeStockOverride: allowNegOverride,
          itemName: entryStock.name,
          availableStock: entryStock.availableStock,
          requestedQty: entryStock.totalQty,
        });
        if (decision.action === "DISALLOW_AT_ENTRY" || decision.action === "BLOCK_AT_SAVE") {
          onNotification?.("Stock Out — Settlement Blocked", decision.message || "Insufficient stock to save invoice.", "error");
          return;
        }
      }
    }

    if (headerState.customer?.isDependant && !headerState.deliveryLocationId) {
      onNotification?.(
        "Child Delivery Location Required",
        "Select a delivery location belonging to the selected child account before billing.",
        "error"
      );
      return;
    }

    if (headerState.customer?.isDependant && customerBillingLocationNeedsDefault) {
      onNotification?.(
        "Child Billing Address Required",
        "Configure a default billing address for this child account in the customer profile before billing.",
        "error"
      );
      return;
    }

    if (isStoreLocationRequired && (!headerState.deliveryLocationId || !headerState.deliveryStoreCode)) {
      console.error("[SETTLEMENT BLOCKED] isStoreLocationRequired missing", { dId: headerState.deliveryLocationId, dCode: headerState.deliveryStoreCode });
      onNotification?.(
        "Store Location Required",
        "Delivery Location / Store Code is mandatory for Modern Trade sales channel. Please select a valid store location before completing the invoice.",
        "error"
      );
      return;
    }

    const tenderRows = isCreditTx
      ? []
      : payments
        .filter(payment => Number(payment.amount) > 0)
        .map(payment => ({
          mode: toCanonicalPaymentMode(payment.mode),
          refNo: payment.refNo?.trim() || "",
          amount: roundCurrency(Number(payment.amount)),
        }));
    let remainingChange = roundCurrency(Math.max(0, changeDue));
    if (remainingChange > 0) {
      for (let index = tenderRows.length - 1; index >= 0 && remainingChange > 0; index -= 1) {
        if (tenderRows[index].mode !== "CASH") continue;
        const cashChange = Math.min(tenderRows[index].amount, remainingChange);
        tenderRows[index].amount = roundCurrency(tenderRows[index].amount - cashChange);
        remainingChange = roundCurrency(remainingChange - cashChange);
      }
      if (remainingChange > 0) {
        onNotification?.("Settlement Error", "Change due cannot exceed the cash tender received.", "error");
        return;
      }
    }
    const effectiveTenderRows = tenderRows.filter(payment => payment.amount > 0);
    const tenderModes = new Set(effectiveTenderRows.map(payment => payment.mode));
    const resolvedPaymentMode = isCreditTx
      ? "CREDIT"
      : tenderModes.size > 1
        ? "SPLIT"
        : effectiveTenderRows[0]?.mode || "CASH";
    // IMPORTANT: Do NOT construct or send invoice_no client-side.
    // The backend allocates the number atomically via Document Series & Numbering Studio.
    // client_invoice_no is ONLY for true offline POS (number already printed on paper).
    // We pass series_id so the backend targets the correct series without re-resolving.
    const invoicePayload = {
      series_id: resolvedPrefixInfo?.seriesId ?? undefined,
      date: new Date().toISOString().split("T")[0],
      customer_id: headerState.customer?.id || null,
      customer_name: headerState.customer?.name || "Counter Cash Sale",
      customer_gstin: headerState.billedGstin || headerState.customer?.gstNumber || null,
      billed_party_gstin_id: headerState.billedPartyGstinId || null,
      billing_location_id: headerState.billingLocationId || null,
      billing_store_code: headerState.billingStoreCode || null,
      billing_address: headerState.billingAddress || null,
      delivery_location_id: headerState.deliveryLocationId || null,
      delivery_store_code: headerState.deliveryStoreCode || null,
      delivery_gstin: headerState.deliveryGstin || null,
      delivery_location_snapshot: headerState.deliveryLocationSnapshot || null,
      shipping_address: headerState.shippingAddress || null,
      warehouse_id: headerState.dispatchFromLocationId || null,
      dispatch_from_location_id: headerState.dispatchFromLocationId || null,
      dispatch_from_snapshot: headerState.dispatchFromSnapshot || null,
      place_of_supply_code: headerState.placeOfSupplyCode || null,
      po_reference: headerState.poReference || null,
      customer_po_id: headerState.customerPoId || null,
      source_document_type: isConsolidatedSalesOrderBilling
        ? "SALES_ORDER_CONSOLIDATED"
        : headerState.billingSource || "DIRECT",
      source_document_id: isConsolidatedSalesOrderBilling
        ? null
        : headerState.customerPoId || null,
      sales_channel: headerState.salesChannel || "B2B_WHOLESALE",
      psv_party_id: headerState.psvPartyId || null,
      status: "Completed",
      payment_mode: resolvedPaymentMode,
      credit_override_reason: isCreditTx && creditOverrideRequired ? creditOverrideReason.trim() : undefined,
      paid_amount: isCreditTx ? 0 : roundCurrency(Math.max(0, totalTendered - changeDue)),
      balance_amount: isCreditTx ? summaryTotals.netAmount : Math.max(0, summaryTotals.netAmount - roundCurrency(Math.max(0, totalTendered - changeDue))),
      discount_amount: summaryTotals.itemDiscount + summaryTotals.billDiscount,
      net_amount: summaryTotals.netAmount,
      taxable_value: summaryTotals.salesValue,
      tax_total: summaryTotals.totalTax,
      grand_total: summaryTotals.netAmount,
      salesperson_name: headerState.salesStaff,
      remarks: headerState.remarks || (isCreditTx ? "B2B Corporate Credit Invoice" : "B2B Distributor Invoice"),
      adjustments: previewRequest.adjustments || [],
      items: items.map((it, idx) => ({
        product_id: it.productId || it.stockNo,
        item_id: it.itemId || null,
        variant_id: it.variantId || null,
        code: it.stockNo,
        name: it.itemDescription,
        quantity: it.qty,
        price: it.rate,
        disc_pct: 0,
        disc_amt: postingLines[idx]?.discountAmount ?? 0,
        gst_rate: it.gstPercentage,
        hsn_code: it.hsnCode,
        mrp: it.mrp,
        is_tax_inclusive: it.isTaxInclusive,
        line_no: idx + 1,
        salesperson_name: it.salesStaff || null,
        customer_po_line_id: it.customerPoLineId || null,
        source_line_type: it.customerPoLineId ? "CUSTOMER_PO" : null,
        source_line_id: it.customerPoLineId || null
      })),
      rule_snapshots: {
        transaction_type: isCreditTx ? "Credit" : "Cash",
        billing_policy: {
          bill_type: headerState.billType,
          transaction_type: isCreditTx ? "CREDIT" : "CASH",
          sales_channel: headerState.salesChannel,
          source_document_type: headerState.billingSource || "DIRECT",
          credit_override_reason: isCreditTx && creditOverrideRequired ? creditOverrideReason.trim() : undefined,
        },
        credit_terms: isCreditTx ? {
          credit_days: (headerState.customer as any)?.creditDays ?? (headerState.customer as any)?.credit_days ?? null,
          credit_limit: (headerState.customer as any)?.creditLimit ?? (headerState.customer as any)?.credit_limit ?? null,
          previous_outstanding: (headerState.customer as any)?.outstanding || 0,
          projected_outstanding: ((headerState.customer as any)?.outstanding || 0) + summaryTotals.netAmount
        } : undefined,
        payments: isCreditTx
          ? [{ mode: "On Account", amount: summaryTotals.netAmount }]
          : effectiveTenderRows,
        denominations: isCreditTx ? undefined : denominations,
        source_sales_orders: isConsolidatedSalesOrderBilling
          ? sourceBillingSelection?.documentIds
          : undefined,
        transporterRows,
        addonRows
      }
    };

    try {
      let saved: any;
      if (activeDraftId) {
        // Update draft invoice lines & totals server-side
        await apiFetchV1(`/sales/invoices/${activeDraftId}`, {
          method: "PUT",
          body: JSON.stringify(invoicePayload)
        });
        // Promote draft to POSTED (authoritative stock deduction & double-entry GL posting)
        saved = await apiFetchV1(`/sales/invoices/${activeDraftId}/submit`, {
          method: "POST"
        });
        setActiveDraftId(null);
      } else {
        const sourceOrderCommitBody = isSalesOrderSourceBilling && sourceBillingSelection
          ? buildSalesOrderBillingCommitRequest(sourceBillingSelection, invoicePayload)
          : null;
        const saveUrl = sourceOrderCommitBody
          ? "/billing/sources/commit"
          : headerState.billingSource === "CUSTOMER_PO" && headerState.customerPoId
            ? `/sales/customer-pos/${headerState.customerPoId}/bill`
            : "/sales/invoices";
        const saveBody = sourceOrderCommitBody
          || (headerState.billingSource === "CUSTOMER_PO" && headerState.customerPoId
            ? { invoice: invoicePayload, lines: items.map(item => ({ customer_po_line_id: item.customerPoLineId, quantity: item.qty })) }
            : invoicePayload);
        const requestFingerprint = JSON.stringify(saveBody);
        if (settlementIdempotencyKeyRef.current?.fingerprint !== requestFingerprint) {
          settlementIdempotencyKeyRef.current = {
            key: crypto.randomUUID(),
            fingerprint: requestFingerprint,
          };
        }
        const result = await apiFetchV1<any>(saveUrl, {
          method: "POST",
          headers: { "Idempotency-Key": settlementIdempotencyKeyRef.current.key },
          body: JSON.stringify(saveBody)
        });
        saved = sourceOrderCommitBody
          ? {
            id: result.invoice_id,
            invoice_no: result.invoice_no,
            date: invoicePayload.date,
          }
          : result;
      }

      // Redeem any Credit Note tender rows atomically against the saved exchange invoice
      const cnTenderRows = effectiveTenderRows.filter(
        (t) => t.mode === "CREDIT_NOTE" && Boolean(t.refNo)
      );
      for (const cnRow of cnTenderRows) {
        try {
          await SalesReturnService.redeemCreditNote(cnRow.refNo, saved.id, cnRow.amount);
          onExchangeCreditNoteConsumed?.(cnRow.refNo);
        } catch (cnErr: any) {
          onNotification?.(
            "Credit Note Redemption Warning",
            cnErr?.message || `Invoice saved, but Credit Note ${cnRow.refNo} redemption did not complete.`,
            "error"
          );
        }
      }

      const completedInvoice = {
        invoiceId: saved.id,
        invoiceNumber: saved.invoice_no || "",
        date: saved.date || headerState.billDate,
        customerName: headerState.customer?.name || "",
        customerMobile: headerState.customer?.mobile || "",
        customerGstin: headerState.billedGstin || headerState.customer?.gstNumber || "",
        shippingGstin: headerState.deliveryGstin || "",
        billingAddress: headerState.billingAddress || "",
        shippingAddress: headerState.shippingAddress || "",
        shippingName: headerState.customer?.name || "",
        items: items.map(it => ({
          sku: it.stockNo,
          description: it.itemDescription,
          quantity: it.qty,
          rate: it.rate,
          discount: it.discAmt,
          tax: it.taxAmount || 0,
          amount: it.total,
          mrp: it.mrp,
          hsnCode: it.hsnCode || "",
          gstRate: it.gstPercentage,
          disc_pct: it.discPercent,
        })),
        subtotal: summaryTotals.salesValue,
        discount: summaryTotals.itemDiscount + summaryTotals.billDiscount,
        tax: summaryTotals.totalTax,
        total: summaryTotals.netAmount,
        totalTendered: isCreditTx ? 0 : totalTendered,
        changeDue: isCreditTx ? 0 : changeDue,
        paymentMode: isCreditTx ? "CREDIT" : payments.map(p => p.mode).join(", ")
      };

      setLastCompletedInvoice(completedInvoice);
      window.dispatchEvent(new CustomEvent("smriti:till-cash-updated"));
      setShowSettlementModal(false);
      setShowPrintModal(true);
      void openCanonicalInvoicePrint(saved.id);

      // Reset for next invoice
      setItems([]);
      setSourceBillingSelection(null);
      setSourceOrderValidationEnabled(true);
      setSourceOrderRejectedRows([]);
      setHeaderState(prev => ({ ...prev, billingSource: "DIRECT", customerPoId: null }));
        settlementIdempotencyKeyRef.current = null;
      // Re-resolve the next prefix from the server after a successful save —
      // never client-increment docNo, the server counter is the single source of truth.
      const _txTypeForReset = isCreditTx ? "SALES_CREDIT" : "SALES_CASH";
      void SmritiBillPrefixService.resolveActivePrefix({
        transactionType: _txTypeForReset,
        terminalId: (currentUser as any)?.terminalId || "COMMON",
        branchId: headerState.deliveryLocationId || undefined,
        billType: headerState.billType
      }).then(res => {
        setResolvedPrefixInfo(res);
        setHeaderState(prev => ({
          ...prev,
          docPrefix: res.prefix,
          docNo: res.formattedDocNo,
          customer: null,
          remarks: "",
          billedPartyGstinId: null,
          billedGstin: null,
          billingLocationId: null,
          billingStoreCode: null,
          billingAddress: null,
          shippingAddress: null,
          deliveryLocationId: null,
          deliveryStoreCode: null,
          deliveryGstin: null,
          deliveryLocationSnapshot: null,
          placeOfSupplyCode: null,
          poReference: ""
        }));
      });
      setCustomerGstRegistrations([]);
      setCustomerDeliveryLocations([]);
      setCustomerSearchInput("");
      onNotification?.("Settlement Complete", `Invoice ${completedInvoice.invoiceNumber} saved successfully.`, "success");
      onRefreshData?.();
    } catch (err: any) {
      console.error("[BillingTerm] Invoice settlement failed:", err);
      // Release rejected client idempotency key on non-409 4xx validation/business errors
      // so the cashier can fix the data (e.g., stock/GST/credit) and retry cleanly.
      if (typeof err?.status === "number" && err.status >= 400 && err.status < 500 && err.status !== 409) {
        settlementIdempotencyKeyRef.current = null;
      }
      // Detect SMRITI-INV-DUP-001: duplicate invoice number — refresh from backend
      const errDetail = err?.detail ?? err?.body?.detail;
      const dupCode = typeof errDetail === "object" ? errDetail?.code : undefined;
      if (dupCode === "SMRITI-INV-DUP-001" || err?.status === 409 && typeof errDetail === "object" && errDetail?.invoice_no) {
        const conflictNo = errDetail?.invoice_no || headerState.docPrefix + headerState.docNo;
        // Refresh the next valid number from the Document Series & Numbering Studio
        const _txTypeRefresh = isCreditTx ? "SALES_CREDIT" : "SALES_CASH";
        void SmritiBillPrefixService.resolveActivePrefix({
          transactionType: _txTypeRefresh,
          terminalId: (currentUser as any)?.terminalId || "COMMON",
          branchId: headerState.deliveryLocationId || undefined,
          billType: headerState.billType
        }).then(res => {
          setResolvedPrefixInfo(res);
          setHeaderState(prev => ({ ...prev, docPrefix: res.prefix, docNo: res.formattedDocNo }));
        });
        onNotification?.(
          "Invoice Number Already Used",
          `Invoice number '${conflictNo}' was already assigned to another transaction. ` +
          `The next available number has been automatically loaded from the Document Series & Numbering Studio. ` +
          `Please review and save again.`,
          "info"
        );
        return; // keep cart items so user can retry without re-entering
      }
      const message = err?.message || err?.detail || "Failed to commit transaction.";
      onNotification?.(
        "Settlement Error",
        `Bill could not be saved: ${message}. Your invoice items are preserved in the cart. Correct the indicated data and retry.`,
        "error"
      );
    }
  };

  // Enterprise Retail: F7 Exact Cash Instant Checkout
  const handleExactCashSettlement = async () => {
    if (sourceBillingSelection && !isSalesOrderSourceBilling) {
      await handleSaveDraftInvoice();
      return;
    }
    if (isSalesOrderSourceBilling && !sourceBillingSelection?.commitEnabled) {
      onNotification?.("Sales Order Posting Disabled", "The server rollout setting has not enabled Sales Order posting.", "error");
      return;
    }
    if (items.length === 0) {
      onNotification?.("Settlement", "Add items to invoice before exact cash settlement [F7].", "error");
      return;
    }
    if (requiresCustomerGstin && !hasGstProfile) {
      onNotification?.("GST profile pending", "Add a customer GSTIN before exact cash settlement [F7].", "error");
      return;
    }
    const exactPayment: SettlementPaymentRow[] = [
      {
        id: "pay-exact-cash-f7",
        mode: "Cash",
        refNo: "F7",
        amount: summaryTotals.netAmount,
        bankDetails: ""
      }
    ];
    await handleCompleteSettlement(exactPayment, summaryTotals.netAmount, 0);
  };

  handleExactCashSettlementRef.current = handleExactCashSettlement;

  // Add Quick Customer
  const handleCreateCustomer = async () => {
    const trimmedName = newCustName.trim();
    if (!trimmedName || trimmedName.length < 2) {
      onNotification?.("Validation Error", "Customer name must be at least 2 characters long.", "error");
      return;
    }

    const trimmedMobile = newCustMobile.trim();
    if (trimmedMobile) {
      const mobileRegex = /^[6-9]\d{9}$/;
      const intlMobileRegex = /^\+[1-9]\d{7,14}$/;
      if (!mobileRegex.test(trimmedMobile) && !intlMobileRegex.test(trimmedMobile)) {
        onNotification?.("Validation Error", "Please enter a valid 10-digit mobile number.", "error");
        return;
      }
    }

    const trimmedGstin = newCustGstin.trim().toUpperCase();
    if (trimmedGstin) {
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstinRegex.test(trimmedGstin)) {
        onNotification?.(
          "Validation Error",
          "Invalid GSTIN format. Statutory GSTIN must be 15 alphanumeric characters (e.g. 27AAAAA0000A1Z5).",
          "error"
        );
        return;
      }
      const validStates = new Set([
        "01", "02", "03", "04", "05", "06", "07", "08", "09", "10",
        "11", "12", "13", "14", "15", "16", "17", "18", "19", "20",
        "21", "22", "23", "24", "25", "26", "27", "28", "29", "30",
        "31", "32", "33", "34", "35", "36", "37", "38", "97"
      ]);
      const stateCode = trimmedGstin.substring(0, 2);
      if (!validStates.has(stateCode)) {
        onNotification?.(
          "Validation Error",
          `Invalid GSTIN state code '${stateCode}'. State code must be between 01 and 38 or 97.`,
          "error"
        );
        return;
      }
    }

    const newCust: Customer = {
      id: "CUST-" + Date.now().toString().slice(-4),
      customerGroupId: "CG-Retail",
      name: trimmedName,
      mobile: trimmedMobile || "0000000000",
      gstNumber: trimmedGstin || undefined,
      status: "Active",
      outstanding: 0,
      createdDate: new Date().toISOString().split("T")[0]
    };
    try {
      const res = await apiFetchV1("/crm/customers", {
        method: "POST",
        body: JSON.stringify({
          name: newCust.name,
          mobile: newCust.mobile,
          gst_number: newCust.gstNumber,
          customer_group_id: newCust.customerGroupId,
          status: newCust.status
        })
      });
      if (!res?.id) throw new Error("The customer service did not return a saved customer ID.");
      newCust.id = res.id;
      newCust.code = res.code || res.id;
      window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
    } catch (error) {
      onNotification?.(
        "Customer Could Not Be Saved",
        toFriendlyError(error, "We couldn't save this customer right now. Check the details and try again."),
        "error"
      );
      return;
    }
    handleSelectCustomer(newCust);
    setShowAddCustomerModal(false);
    setNewCustName("");
    setNewCustMobile("");
    setNewCustGstin("");
    onNotification?.("Customer Added", `Customer ${newCust.name} selected.`, "success");
  };

  const visibleSuspendedBills = (headerState.customer?.isDependant
    ? suspendedBills.filter(bill => bill.header.customer?.id === headerState.customer?.id)
    : suspendedBills
  ).filter(bill => {
    const q = recallSearchQuery.trim().toLowerCase();
    if (!q) return true;
    const docRef = `${bill.header.docPrefix || ""}-${bill.header.docNo || ""}`.toLowerCase();
    const slip = (bill.holdSlipNumber || "").toLowerCase();
    const cust = (bill.header.customer?.name || "").toLowerCase();
    return docRef.includes(q) || slip.includes(q) || cust.includes(q);
  });
  const activeBillingGridView = sourceBillingSelection?.sourceType === "SALES_ORDER" ? "salesOrder" : "invoice";
  const isBillingGridLayoutDirty = JSON.stringify(billingGridLayout[activeBillingGridView])
    !== JSON.stringify(savedBillingGridLayout[activeBillingGridView]);
  const visibleInvoiceColumns = getVisibleBillingGridColumns("invoice", billingGridLayout);
  const invoiceGridWidth = visibleInvoiceColumns.reduce(
    (width, column) => width + Number.parseFloat(column.width),
    0
  );
  const sourceOrderPreviewLines = useMemo(() => {
    if (sourceBillingSelection?.sourceType !== "SALES_ORDER"
      || billingPreview?.fingerprint !== previewFingerprint
      || !billingPreview.result) return {};
    return Object.fromEntries(items.flatMap((item, index) => {
      const sourceLineId = item.sourceLineId;
      const previewLine = billingPreview.result?.lines[index];
      return sourceLineId && previewLine ? [[sourceLineId, previewLine]] : [];
    }));
  }, [sourceBillingSelection?.sourceType, billingPreview, previewFingerprint, items]);
  const renderBillingGridCell = (key: string, item: BillingLineItem): React.ReactNode => {
    const cellClass = "overflow-hidden text-ellipsis px-1 py-1 text-slate-600 dark:text-slate-400";
    switch (key) {
      case "row": return <td key={key} className="px-2 py-1 text-center font-mono text-slate-500 text-[10px]">{item.sNo}</td>;
      case "barcode": return <td key={key} className={`${cellClass} font-mono`} title={item.barcode || ""}>{item.barcode || "—"}</td>;
      case "article": return <td key={key} className={`${cellClass} font-mono`} title={item.article || ""}>{item.article || "—"}</td>;
      case "color": return <td key={key} className={cellClass} title={item.color || ""}>{item.color || "—"}</td>;
      case "size": return <td key={key} className={cellClass} title={item.size || ""}>{item.size || "—"}</td>;
      case "description": return (
        <td key={key} className={`${cellClass} px-1.5 font-medium text-slate-800 dark:text-slate-100`} title={item.itemDescription}>
          <span>{item.itemDescription}</span>
          {item.priceLevel && (
            <span title={`Price Level: ${item.priceLevel} • Source: ${item.priceLevelSource ?? "COMPANY_POLICY"}`} className="ml-1.5 inline-flex items-center rounded bg-slate-100 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-700 dark:text-slate-300">
              {item.priceLevel === "SELLING_PRICE" ? "SP" : item.priceLevel === "WHOLESALE_PRICE" ? "WS" : item.priceLevel === "PRICE_BOOK" ? "PB" : "MRP"}
            </span>
          )}
        </td>
      );
      case "rate": return <td key={key} className={`${cellClass} text-right font-mono`}>{Number(item.rate).toFixed(2)}</td>;
      case "mrp": return <td key={key} className={`${cellClass} text-right font-mono`}>{item.mrp == null ? "—" : Number(item.mrp).toFixed(2)}</td>;
      case "qty": return <td key={key} className={`${cellClass} text-right font-mono font-semibold text-slate-900 dark:text-slate-100`}>{item.qty}</td>;
      case "gross": return <td key={key} className={`${cellClass} text-right font-mono`}>{Number(item.value).toFixed(2)}</td>;
      case "discountPercent": return <td key={key} className={`${cellClass} text-right font-mono`}>{item.discPercent ? `${item.discPercent}%` : "—"}</td>;
      case "discountAmount": return <td key={key} className={`${cellClass} text-right font-mono text-rose-600 dark:text-rose-400`}>{item.discAmt > 0 ? item.discAmt.toFixed(2) : "—"}</td>;
      case "gst": return <td key={key} className={`${cellClass} text-right font-mono`} aria-label={`GST ${Number(item.gstPercentage ?? 0)} percent, read only`} title="Read-only tax rate from authoritative item tax configuration">{Number(item.gstPercentage ?? 0)}%</td>;
      case "total": return <td key={key} className="overflow-hidden text-ellipsis px-1 py-1 text-right font-mono font-bold text-blue-700 dark:text-blue-300">{Number(item.total).toFixed(2)}</td>;
      case "salesperson": return (
        <td key={key} className="overflow-hidden px-1 py-0.5">
          <select
            aria-label={`Salesperson for ${item.stockNo}`}
            data-testid={`line-salesperson-${item.id}`}
            value={item.salesStaff || ""}
            disabled={isReadOnlyView}
            onClick={event => event.stopPropagation()}
            onChange={event => {
              const salesperson = event.target.value;
              setItems(prev => prev.map(line => line.id === item.id ? { ...line, salesStaff: salesperson } : line));
            }}
            className="w-full min-w-0 rounded border border-transparent bg-transparent px-1 py-0.5 text-[10px] text-slate-600 hover:border-slate-200 hover:bg-white focus:border-blue-500 focus:bg-white focus:outline-none dark:text-slate-300 dark:hover:border-slate-700 dark:focus:bg-slate-900 disabled:cursor-default"
          >
            <option value="">Unassigned</option>
            {salesStaffOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </td>
      );
      case "actions": return (
        <td key={key} className="px-1.5 py-1 text-center">
          {!isReadOnlyView && <button type="button" onClick={event => { event.stopPropagation(); handleRemoveItem(item.id); }} className="text-slate-400 hover:text-rose-600 transition-colors p-1 cursor-pointer" title="Delete Row"><Trash2 size={13} /></button>}
        </td>
      );
      default: return null;
    }
  };

  const isSalesOrderBilling = sourceBillingSelection?.sourceType === "SALES_ORDER";

  return (
    <div 
      ref={terminalContainerRef}
      data-billing-desk="true"
      data-context-type="billing"
      data-testid="billing-terminal"
      className={`flex flex-col bg-[#f8f9fa] dark:bg-[#12161f] text-slate-900 dark:text-slate-100 font-sans select-none overflow-hidden transition-all ${
        isFullscreen ? "fixed inset-0 z-50 h-screen w-screen" : "h-full"
      }`}
    >
      
      {/* ── ZONE A: Compact Premium Header ── */}
      <header className="bg-white dark:bg-[#131b2e] border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 flex flex-wrap items-center justify-between shrink-0 z-30 shadow-2xs gap-2">
        {/* Left: Menu, Logo Badge and Billing title */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenHotkeys ? onOpenHotkeys() : setShowMoreMenu(v => !v)}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
            title="Billing Menu & Workspace Navigation (F1)"
          >
            <Menu size={16} />
          </button>

          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
            <Receipt size={18} />
          </div>

          <span className="font-bold text-base text-slate-900 dark:text-white tracking-tight">
            Billing Desk
          </span>
        </div>

        {/* Center: Live Date/Time, Doc Number Pill & Status Pill */}
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>{liveDate}</span>
            <span>·</span>
            <span>{liveTime}</span>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg text-xs font-mono font-bold text-slate-800 dark:text-slate-200 shadow-2xs">
            <span>{headerState.docPrefix ? `${headerState.docPrefix}${headerState.docNo || "0001"}` : headerState.docNo || "INV/C/0001"}</span>
            <button
              type="button"
              onClick={() => setShowDefinePrefixModal(true)}
              title="Define Bill Prefix / Numbering (Setup > General > Bill Prefix)"
              className="text-slate-400 hover:text-blue-600 transition cursor-pointer"
            >
              <Edit2 size={12} />
            </button>
          </div>

          <span
            className="bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider"
            data-testid="invoice-workspace-mode"
          >
            {isReadOnlyView ? "AUDIT" : items.length === 0 ? "NEW" : headerState.transaction === "Credit" ? "B2B CREDIT" : "DRAFT"}
          </span>
        </div>

        {/* Right: Primary Actions, Overflow Menu, Shift HUD & Avatar */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          {/* New Bill */}
          <button
            type="button"
            onClick={handleNewInvoice}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer shadow-2xs"
            title="New Invoice (Ctrl+N / Alt+1)"
          >
            <FilePlus size={14} className="text-blue-600" />
            <span>New</span>
          </button>

          {/* Direct 1-Click Recall */}
          <button
            type="button"
            onClick={openRecallModal}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer shadow-2xs"
            title="Recall Held / Suspended Bill (Ctrl+R)"
          >
            <History size={14} className="text-purple-600" />
            <span>Recall{suspendedBills.length > 0 ? ` (${suspendedBills.length})` : ""}</span>
          </button>

          {/* Direct 1-Click Sales Return (With Bill Ref [Alt+3] / Blind [Alt+5]) */}
          <button
            type="button"
            onClick={() => (onOpenReferencedReturn ? onOpenReferencedReturn() : handleReturnInvoice())}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer shadow-2xs"
            title="Sales Return / Credit Note (Alt+3)"
          >
            <RotateCcw size={14} className="text-amber-600" />
            <span>Return</span>
          </button>

          {/* Direct 1-Click Exact Cash (F7) */}
          <button
            type="button"
            onClick={() => handleExactCashSettlementRef.current?.()}
            disabled={isReadOnlyView || items.length === 0}
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
            title="Exact Cash Quick Settlement (F7)"
          >
            <Banknote size={14} />
            <span>Exact Cash (F7)</span>
          </button>

          {/* Direct 1-Click Void */}
          <button
            type="button"
            onClick={handleVoidInvoice}
            disabled={isReadOnlyView}
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold transition cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
            title="Void / Clear Bill (Alt+2)"
          >
            <Trash2 size={14} />
            <span>Void</span>
          </button>

          <button
            type="button"
            data-testid="billing-toolbar-help-btn"
            onClick={() => openSegmentHelp("all")}
            className="hidden lg:flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer shadow-2xs"
            title="POS Billing User Guide & Segment Help"
          >
            <HelpCircle size={14} className="text-blue-600 dark:text-blue-400" />
            <span>Help</span>
          </button>

          {/* More Actions Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMoreMenu(v => !v)}
              aria-expanded={showMoreMenu}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer shadow-2xs"
              title="More Options & Supporting Workspaces"
            >
              <MoreHorizontal size={14} />
              <span>More</span>
              <ChevronDown size={12} />
            </button>

            {showMoreMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMoreMenu(false)} />
                <div className="absolute right-0 top-full mt-1.5 z-50 bg-white dark:bg-[#191c1e] border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-1.5 min-w-[230px] max-h-[70vh] overflow-y-auto flex flex-col gap-0.5 text-xs animate-in fade-in slide-in-from-top-1 font-medium">
                  {/* Everyday Counter Actions */}
                  <button
                    type="button"
                    onClick={() => { handleSuspendInvoice(); setShowMoreMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                  >
                    <Save size={14} className="text-blue-600" />
                    <span>Hold / Park Bill (F12)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { openRecallModal(); setShowMoreMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                  >
                    <RotateCcw size={14} className="text-purple-600" />
                    <span>Recall Held Bills {suspendedBills.length > 0 ? `(${suspendedBills.length})` : ""}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleSaveDraftInvoice(); setShowMoreMenu(false); }}
                    disabled={isReadOnlyView || items.length === 0 || (Boolean(activeDraftId) && Boolean(sourceBillingSelection))}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Edit2 size={14} className="text-indigo-600" />
                    <span>{activeDraftId ? "Update Draft Bill" : "Save as Draft Bill"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleReprintInvoice(); setShowMoreMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                  >
                    <Printer size={14} className="text-blue-600" />
                    <span>Print / Preview (Ctrl+P)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleExactCashSettlementRef.current?.(); setShowMoreMenu(false); }}
                    disabled={isReadOnlyView || items.length === 0}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Banknote size={14} className="text-emerald-600" />
                    <span>Exact Cash Settlement (F7)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleVoidInvoice(); setShowMoreMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 text-left w-full cursor-pointer"
                  >
                    <Trash2 size={14} />
                    <span>Void Bill (Alt+Shift+V)</span>
                  </button>
                  {(onOpenShiftReports || onOpenEodReport) && <div className="h-px bg-slate-200 dark:bg-slate-700 my-1" />}
                  {onOpenShiftReports && (
                    <button
                      type="button"
                      onClick={() => { onOpenShiftReports(); setShowMoreMenu(false); }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                    >
                      <FileText size={14} className="text-cyan-600" />
                      <span>Shift Reports</span>
                    </button>
                  )}
                  {onOpenEodReport && (
                    <button
                      type="button"
                      onClick={() => { onOpenEodReport(); setShowMoreMenu(false); }}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                    >
                      <FileText size={14} className="text-emerald-600" />
                      <span>Close Cashier Shift (EOD)</span>
                    </button>
                  )}
                  {(onOpenReferencedReturn || onOpenBlindReturn || onOpenCashDrawer || onOpenCashLift || onOpenTillReprint || onOpenAmendTender) && (
                    <>
                      <div className="h-px bg-slate-200 dark:bg-slate-700 my-1" />
                      {onOpenReferencedReturn && (
                        <button
                          type="button"
                          onClick={() => { onOpenReferencedReturn(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <RotateCcw size={14} className="text-amber-600" />
                          <span>Sales Return — With Bill (Alt+3)</span>
                        </button>
                      )}
                      {onOpenBlindReturn && (
                        <button
                          type="button"
                          onClick={() => { onOpenBlindReturn(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <RotateCcw size={14} className="text-rose-600" />
                          <span>Sales Return — Without Bill (Alt+5)</span>
                        </button>
                      )}
                      {onOpenCashDrawer && (
                        <button
                          type="button"
                          onClick={() => { onOpenCashDrawer(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <Package size={14} className="text-amber-600" />
                          <span>Open Cash Drawer (Ctrl+Shift+O)</span>
                        </button>
                      )}
                      {onOpenCashLift && (
                        <button
                          type="button"
                          onClick={() => { onOpenCashLift(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <Banknote size={14} className="text-emerald-600" />
                          <span>Cash Lift / Inter-Till Transfer</span>
                        </button>
                      )}
                      {onOpenTillReprint && (
                        <button
                          type="button"
                          onClick={() => { onOpenTillReprint(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <Printer size={14} className="text-blue-600" />
                          <span>Reprint Till Slips</span>
                        </button>
                      )}
                      {onOpenAmendTender && (
                        <button
                          type="button"
                          onClick={() => { onOpenAmendTender(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <CreditCard size={14} className="text-indigo-600" />
                          <span>Amend Invoice Payment Mode</span>
                        </button>
                      )}
                    </>
                  )}
                  <div className="h-px bg-slate-200 dark:bg-slate-700 my-1" />
                  <button
                    type="button"
                    onClick={() => { handleToggleFullscreen(); setShowMoreMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                  >
                    {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    <span>{isFullscreen ? "Exit Fullscreen" : "Fullscreen Mode"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { openSegmentHelp("shortcuts"); setShowMoreMenu(false); }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                  >
                    <HelpCircle size={14} className="text-blue-600" />
                    <span>Shortcuts &amp; Help</span>
                  </button>

                  {/* B2B, Bulk Import & Audit Options (progressive disclosure) */}
                  <div className="h-px bg-slate-200 dark:bg-slate-700 my-1" />
                  <button
                    type="button"
                    onClick={() => setShowAdvancedMoreMenu((v) => !v)}
                    aria-expanded={showAdvancedMoreMenu}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-left w-full cursor-pointer font-semibold"
                  >
                    <span>{showAdvancedMoreMenu ? "Hide B2B & Advanced" : "B2B & Advanced Options"}</span>
                    <ChevronDown size={13} className={showAdvancedMoreMenu ? "rotate-180 transition-transform" : "transition-transform"} />
                  </button>
                  {showAdvancedMoreMenu && (
                    <div className="flex flex-col gap-0.5 pl-1 border-l-2 border-slate-200 dark:border-slate-700 ml-2">
                      {onOpenSalesDocuments && (
                        <button
                          type="button"
                          onClick={() => { onOpenSalesDocuments(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <FileText size={14} className="text-teal-600" />
                          <span>Orders, Invoices &amp; Returns</span>
                        </button>
                      )}
                      {onOpenPackingSlips && (
                        <button
                          type="button"
                          onClick={() => { onOpenPackingSlips(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <Package size={14} className="text-indigo-600" />
                          <span>Packing Slips (Direct)</span>
                        </button>
                      )}
                      {onOpenConsolidatedBilling && (
                        <button
                          type="button"
                          onClick={() => { onOpenConsolidatedBilling(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <FileText size={14} className="text-blue-600" />
                          <span>Consolidated Billing</span>
                        </button>
                      )}
                      {onOpenBillingConfiguration && (
                        <button
                          type="button"
                          onClick={() => { onOpenBillingConfiguration(); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <Settings size={14} className="text-slate-600 dark:text-slate-300" />
                          <span>Billing Policy Settings</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setShowBulkAddItemsModal(true); setShowMoreMenu(false); }}
                        disabled={isReadOnlyView || Boolean(sourceBillingSelection)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus size={14} className="text-emerald-600" />
                        <span>Paste Barcodes / Bulk Add</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowBarcodeCSVImportModal(true); setShowMoreMenu(false); }}
                        disabled={isReadOnlyView || Boolean(sourceBillingSelection)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <FileText size={14} className="text-blue-600" />
                        <span>CSV Barcode Import</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { handlePrintDraftPreview(); setShowMoreMenu(false); }}
                        disabled={items.length === 0}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Printer size={14} className="text-amber-500" />
                        <span>Print Draft Invoice Preview</span>
                      </button>
                      {([
                        ["transporter", "Transporter Details", Truck],
                        ["payment", "Payment Details", CreditCard],
                        ["addons", "Add-ons & Deductions", Plus],
                        ["remarks", "Document Remarks", FileText],
                      ] as const).map(([drawer, label, Icon]) => (
                        <button
                          key={drawer}
                          type="button"
                          onClick={() => { setActiveFooterDrawer(drawer); setShowMoreMenu(false); }}
                          className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                        >
                          <Icon size={14} />
                          <span>{label}</span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setTransactionBrowserTab("INVOICES");
                          setTransactionBrowserInvoiceStatus(undefined);
                          setTransactionBrowserOpenVersion(version => version + 1);
                          setShowTransactionBrowserModal(true);
                          setShowMoreMenu(false);
                        }}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                      >
                        <History size={14} className="text-amber-600" />
                        <span>Past Bills &amp; Audit (F4)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setShowAttachmentPanel(!showAttachmentPanel); setShowMoreMenu(false); }}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-left w-full cursor-pointer"
                      >
                        <Paperclip size={14} className="text-slate-600" />
                        <span>Attachments Panel</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Active Shift Badge (Live Shift & Register State — never hardcoded) */}
          {(() => {
            const liveShiftRegister = resolveLiveShiftRegisterState(shifts, profiles);
            const activeShiftObj = shifts.find((s) => String(s.status || "").toUpperCase() === "OPEN") || null;
            const shiftText = liveShiftRegister.isUnavailable
              ? `${liveShiftRegister.registerLabel} · unknown`
              : liveShiftRegister.isShiftOpen
                ? `${liveShiftRegister.registerLabel} · Shift Active`
                : `${liveShiftRegister.registerLabel} · ${liveShiftRegister.shiftLabel}`;
            return (
              <>
                <TillCashStatusBadge
                  shiftId={activeShiftObj?.id || null}
                  onTriggerCashLift={onOpenCashLift}
                />
                <div
                  onClick={() => onOpenShiftManager?.()}
                  data-testid="billing-shift-register-badge"
                  className={`hidden lg:flex items-center gap-1.5 border px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer transition shadow-2xs ${
                    liveShiftRegister.isShiftOpen
                      ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100"
                      : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100"
                  }`}
                  title="Register & Shift Status (Click to inspect)"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      liveShiftRegister.isShiftOpen ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                    }`}
                  />
                  <span>{shiftText}</span>
                </div>
              </>
            );
          })()}

          {/* User Avatar */}
          <div
            className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-200 font-bold text-xs flex items-center justify-center border border-blue-200 dark:border-blue-700 font-mono shadow-2xs"
            title={currentUser?.name || "Cashier Admin"}
          >
            {currentUser?.name ? currentUser.name.substring(0, 2).toUpperCase() : "AD"}
          </div>
        </div>
      </header>

      {/* Draft Invoice Active Mode Banner */}
      {activeDraftId && (
        <div className="bg-blue-500/15 border-b border-blue-500/30 px-margin-page py-2 flex items-center justify-between animate-in fade-in shrink-0">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white font-mono uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              Draft Invoice Active
            </span>
            <div className="text-xs text-blue-950 dark:text-blue-200">
              Editing Draft Document <strong className="font-mono font-bold">{headerState.docNo}</strong> • Non-stock isolated state • Click <strong>Save as Draft</strong> to update draft or <strong>Settle (F8)</strong> to post.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrintDraftPreview}
              className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
              title="Print Draft Tax Invoice Preview"
            >
              <Printer size={13} />
              <span>Print Draft Preview</span>
            </button>
            <button
              type="button"
              onClick={handleSaveDraftInvoice}
              className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              <Save size={13} />
              <span>Update Draft</span>
            </button>
            <button
              type="button"
              onClick={handleNewInvoice}
              className="px-3 py-1 bg-surface-container-highest hover:bg-surface-container border border-outline-variant text-on-surface rounded text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Discard / New Bill</span>
            </button>
          </div>
        </div>
      )}

      {/* Audit Read-Only Mode & Statutory Amendment Banner */}
      {isReadOnlyView && (
        <div role="status" className="bg-orange-100 border-b-2 border-orange-500 px-margin-page py-2.5 flex flex-wrap items-center justify-between gap-2 animate-in fade-in shrink-0 dark:bg-[#3b1b1b] dark:border-rose-800">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#7f1d1d] text-white font-mono uppercase tracking-wider">
              Read-only
            </span>
            <div className="text-xs font-medium text-[#7f1d1d] dark:text-rose-100">
              Bill <strong className="font-mono font-bold">{loadedDocMetadata?.docNo}</strong>
              <span className="mx-1.5 text-orange-800 dark:text-rose-300">·</span>
              Status: <span className="font-bold uppercase">{loadedDocMetadata?.status}</span>
              <span className="mx-1.5 text-orange-800 dark:text-rose-300">·</span>
              You can view or print this bill, but you cannot edit it here.
            </div>
          </div>
          <div className="flex items-center gap-2">
            {loadedDocMetadata?.id && loadedDocMetadata?.status !== "Cancelled" && (
              <>
                <button
                  type="button"
                  onClick={handleIssueCreditNote}
                  className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                  title="Issue Statutory Credit Note / Sales Return (ADR-005)"
                >
                  <RotateCcw size={13} />
                  <span>Issue Credit Note</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelAndReissue}
                  className="px-3 py-1 bg-amber-700 hover:bg-amber-800 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                  title="Cancel & Re-issue to Cart (ADR-005: Voids invoice with stock/GL reversal and unlocks lines in cart)"
                >
                  <Edit2 size={13} />
                  <span>Cancel &amp; Re-issue</span>
                </button>
                <button
                  type="button"
                  onClick={() => void openCanonicalInvoicePrint(loadedDocMetadata.id)}
                  className="px-3 py-1 bg-primary text-on-primary hover:bg-primary-container rounded text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Printer size={13} />
                  <span>Print A4 PDF</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleExitReadOnlyMode}
              className="px-3 py-1 bg-surface-container-highest hover:bg-surface-container border border-outline-variant text-on-surface rounded text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Exit Audit Mode (Ctrl+N)</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Invoicing Canvas */}
      <main className="flex-1 flex flex-col p-2.5 gap-2.5 overflow-x-hidden overflow-y-auto w-full max-w-none min-h-0">
        
        {/* ZONE B: COMPACT 1-ROW CUSTOMER, STAFF & SETUP STRIP */}
        <section className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-2 shadow-xs shrink-0">
          {isSalesOrderBilling && (
            <div className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-6 xl:grid-cols-12" data-testid="sales-order-billing-header">
              <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-900 xl:col-span-3">
                <span className="block text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Customer</span>
                <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100" title={headerState.customer?.name || "Select customer"}>
                  {headerState.customer?.name || "Select customer"}
                </span>
              </div>
              <div className="min-w-0 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 dark:border-blue-900 dark:bg-blue-950/30 md:col-span-2 xl:col-span-4">
                <span className="block text-[9px] font-bold uppercase tracking-wide text-blue-700 dark:text-blue-300">Sales Orders</span>
                <div className="flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap">
                  {(sourceBillingSelection?.prepared.source_documents || [{ number: sourceBillingSelection?.documentNumber || "Sales Order" }]).map((document, index) => (
                    <span key={`${document.number}-${index}`} className="shrink-0 rounded border border-blue-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-blue-900 dark:border-blue-800 dark:bg-slate-900 dark:text-blue-100">
                      {document.number}
                    </span>
                  ))}
                </div>
              </div>
              <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-900 xl:col-span-1">
                <span className="block text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Bill Date</span>
                <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100">{headerState.billDate || "—"}</span>
              </div>
              <div className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-900 xl:col-span-1">
                <span className="block text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Bill No.</span>
                <span className="block truncate font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {headerState.docPrefix}{headerState.docNo || "0001"}
                </span>
              </div>
              {salesmanPolicy.showHeaderSalesman && (
                <label className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-900 xl:col-span-2">
                  <span className="block text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Salesperson{salesmanPolicy.mandatory ? " *" : ""}
                  </span>
                  <select
                    aria-label="Billing salesperson"
                    data-testid="billing-salesperson-select"
                    value={headerState.salesStaff}
                    onChange={event => {
                      const selectedStaff = event.target.value;
                      setHeaderState(prev => ({ ...prev, salesStaff: selectedStaff }));
                      setDirectEntry(prev => ({
                        ...prev,
                        staff: prev.staff === headerState.salesStaff ? selectedStaff : prev.staff
                      }));
                    }}
                    className="h-5 w-full min-w-0 bg-transparent text-xs font-semibold text-slate-800 outline-none dark:text-slate-100"
                  >
                    <option value="">Select staff</option>
                    {salesStaffOptions.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => setShowBillingHeaderDetails(value => !value)}
                aria-expanded={showBillingHeaderDetails}
                aria-controls="billing-header-details"
                className="inline-flex min-h-9 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 xl:col-span-1"
              >
                Options <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showBillingHeaderDetails ? "rotate-180" : ""}`} />
              </button>
            </div>
          )}
          <div
            id="billing-header-details"
            className={`flex flex-col gap-1.5 ${isSalesOrderBilling && !showBillingHeaderDetails ? "hidden" : ""}`}
          >
            {/* Row 1: Single Crisp Strip — Customer + Search + Inline Pill + Staff + PDT Import + Details + Setup */}
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 min-w-0">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1 shrink-0">
                <Users size={14} className="text-blue-600 dark:text-blue-400" />
                <span>Customer</span>
                <span className="text-rose-500 font-bold" title="Customer selection is required">*</span>
                <button
                  type="button"
                  data-testid="billing-help-customer-btn"
                  onClick={() => openSegmentHelp("customer")}
                  title="Customer & Sales Staff segment help"
                  aria-label="Customer & Sales Staff segment help"
                  className="ml-0.5 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                >
                  <HelpCircle size={12} />
                </button>
              </label>

              {/* Customer Search Bar + Quick Add Button */}
              <div className="relative flex items-center gap-1.5 w-full sm:w-[270px] lg:w-[290px] xl:w-[320px] shrink-0">
                <div className="relative flex-1">
                  <input
                    ref={customerInputRef}
                    type="text"
                    name="customerSearch"
                    aria-label="Search customer by name, mobile, or code (F2)"
                    data-f2-entity="customer"
                    data-context-type="customer"
                    data-lookup="customer"
                    value={customerSearchInput}
                    onChange={e => handleCustomerSearchChange(e.target.value)}
                    onFocus={() => {
                      setShowCustomerDropdown(true);
                      if (customerSuggestions.length === 0 && !customerSearchInput) {
                        void (async () => {
                          try {
                            const results = await searchBackendCustomers("", undefined, { billingOnly: true });
                            const options: TypeaheadOption[] = results.map(r => ({
                              id: r.id,
                              title: r.name,
                              subtitle: `${r.isDependant ? `Child of ${r.parentCustomerName || r.primaryAccountName || r.primaryAccountCode || "parent account"} • ` : ""}${r.mobile || "No Mobile"} • ${r.customerGroupId || "CG-Retail"}`,
                              badge: r.outstanding > 0 ? `Bal: ₹${r.outstanding}` : "Clear",
                              badgeColor: r.outstanding > 0 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
                              iconType: "customer",
                              metadata: r
                            }));
                            setCustomerSuggestions(options);
                          } catch {
                            // Non-blocking fallback
                          }
                        })();
                      }
                    }}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (customerSuggestions.length > 0) {
                          const selected = customerSuggestions[customerSelectedIndex] || customerSuggestions[0];
                          if (selected?.metadata) applyCustomerAutoPopulate(selected.metadata as any);
                        }
                      } else if (e.key === "ArrowDown") {
                        if (customerSuggestions.length > 0) {
                          e.preventDefault();
                          setCustomerSelectedIndex(prev => (prev + 1) % customerSuggestions.length);
                        }
                      } else if (e.key === "ArrowUp") {
                        if (customerSuggestions.length > 0) {
                          e.preventDefault();
                          setCustomerSelectedIndex(prev => (prev - 1 + customerSuggestions.length) % customerSuggestions.length);
                        }
                      } else if (e.key === "Escape") {
                        setShowCustomerDropdown(false);
                      }
                    }}
                    placeholder="Name, mobile, or customer code (F2)"
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg h-8 pl-8 pr-7 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 transition shadow-2xs"
                  />
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />

                  <TypeaheadDrop
                    isOpen={showCustomerDropdown && (customerSuggestions.length > 0 || isCustomerSearching)}
                    options={customerSuggestions}
                    selectedIndex={customerSelectedIndex}
                    isLoading={isCustomerSearching}
                    onSelect={(opt) => {
                      if (opt.metadata) {
                        applyCustomerAutoPopulate(opt.metadata as any);
                      }
                    }}
                    onClose={() => setShowCustomerDropdown(false)}
                    emptyMessage="No matching customers found. Try a different name or phone number."
                  />
                  {customerSearchError && (
                    <span role="alert" className="absolute left-0 top-full z-10 mt-1 rounded bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700 shadow dark:bg-rose-950 dark:text-rose-200">
                      Billing customer search failed: {customerSearchError}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddCustomerModal(true)}
                  className="h-8 w-8 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 cursor-pointer shadow-2xs transition"
                  title="Quick Add Customer"
                >
                  <UserPlus size={14} />
                </button>
              </div>

              {/* Active Customer Inline Pill */}
              {headerState.customer ? (
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg h-8 px-2.5 text-xs">
                  <User size={14} className="shrink-0 text-slate-600 dark:text-slate-300" />
                  <span className="shrink-0 font-bold text-slate-800 dark:text-slate-100">
                    {headerState.customer.name}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {headerState.customer.id || headerState.customer.code || "CUST-0001"}
                  </span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {headerState.customer.customerGroupId || "Retail"}
                  </span>
                  {headerState.customer.isDependant && (
                    <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                      Child of {headerState.customer.parentCustomerName || headerState.customer.primaryAccountName || headerState.customer.primaryAccountCode || "parent account"}
                    </span>
                  )}
                  {headerState.customer.mobile && (
                    <>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {headerState.customer.mobile}
                      </span>
                    </>
                  )}
                  {headerState.customer.gstNumber && (
                    <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-mono">
                      {headerState.customer.gstNumber}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (sourceBillingSelection) {
                        onNotification?.("Source Customer Locked", "Clear the source selection before changing its customer account.", "error");
                        return;
                      }
                      setHeaderState(prev => ({ ...prev, customer: null, billedPartyGstinId: null, billedGstin: null, billingLocationId: null, billingStoreCode: null, billingAddress: null, deliveryLocationId: null, deliveryStoreCode: null, deliveryGstin: null, deliveryLocationSnapshot: null, shippingAddress: null, placeOfSupplyCode: null, poReference: "", customerPoId: null }));
                      setSelectedCustomerPO(null);
                      setCustomerPOs([]);
                      setCustomerPOError(null);
                      setIsLoadingCustomerPOs(false);
                      customerPORequestIdRef.current += 1;
                      setCustomerSearchInput("");
                      activeCustomerFetchIdRef.current = null;
                      setIsLoadingB2BData(false);
                      setCustomerGstRegistrations([]);
                      setCustomerDeliveryLocations([]);
                      setCustomerB2BDataError(null);
                      setCustomerBillingLocationNeedsDefault(false);
                    }}
                    className="ml-auto shrink-0 text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer transition"
                    title="Clear selected customer"
                    aria-label="Clear selected customer"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg h-8 px-2.5 text-xs">
                  <User size={14} className="shrink-0 text-slate-500 dark:text-slate-400" />
                  <span className="font-bold text-slate-800 dark:text-slate-200">Walk-in Customer</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">C-0001</span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Retail</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300">Default</span>
                </div>
              )}

              {/* Compact Right Strip: Staff + PDT Import + Details + Hide/Show setup */}
              <div className="flex items-center gap-1.5 ml-auto shrink-0">
                {salesmanPolicy.showHeaderSalesman && (
                  <div className="flex items-center gap-1.5">
                    <label htmlFor="billing-salesperson" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      Staff{salesmanPolicy.mandatory ? " *" : ""}
                    </label>
                    <select
                      id="billing-salesperson"
                      aria-label="Billing salesperson"
                      data-testid="billing-salesperson-select"
                      value={headerState.salesStaff}
                      onChange={event => {
                        const selectedStaff = event.target.value;
                        setHeaderState(prev => ({ ...prev, salesStaff: selectedStaff }));
                        setDirectEntry(prev => ({
                          ...prev,
                          staff: prev.staff === headerState.salesStaff ? selectedStaff : prev.staff
                        }));
                      }}
                      className="min-w-0 max-w-[140px] h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <option value="">Select staff</option>
                      {salesStaffOptions.map(option => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowBarcodeCSVImportModal(true)}
                  disabled={isReadOnlyView}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="Batch / PDT Barcode Import (CSV)"
                >
                  <Barcode size={13} className="text-indigo-600" />
                  <span>PDT Import</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMoreDetails(v => !v)}
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap cursor-pointer"
                  aria-expanded={showMoreDetails}
                  title={salespeopleError || "Show billing details"}
                >
                  <span>{showMoreDetails ? "Hide Details" : "Details"}</span>
                  {(headerState.billedPartyGstinId || headerState.deliveryLocationId || headerState.poReference) && (
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-600 ml-1" />
                  )}
                </button>

                {!isSalesOrderBilling && (
                  <button
                    type="button"
                    onClick={() => setShowBillingHeaderDetails(value => !value)}
                    aria-expanded={showBillingHeaderDetails}
                    aria-controls="billing-header-details"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40 cursor-pointer"
                  >
                    {showBillingHeaderDetails ? "Hide setup" : "Show setup"}
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showBillingHeaderDetails ? "rotate-180" : ""}`} />
                  </button>
                )}
              </div>
            </div>

            {salespeopleError && (
              <span role="status" className="text-[9px] text-amber-700 dark:text-amber-300" title={salespeopleError}>
                Staff directory unavailable; current assignment retained.
              </span>
            )}

            {/* Progressive B2B / Source / Child-Account Panels (shown only when customer selected or Details expanded) */}
            {showBillingHeaderDetails && (headerState.customer || showMoreDetails) && (
              <div className="grid grid-cols-1 gap-2 items-start lg:grid-cols-12 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                <div className="lg:col-span-6 flex flex-col gap-1.5">
                  {headerState.customer?.isDependant && (
                    <section aria-label="Child account billing sources" className="w-full min-w-0 rounded-lg border border-blue-200 bg-blue-50/70 p-2 dark:border-blue-900 dark:bg-blue-950/30">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wide text-blue-900 dark:text-blue-200">Available for this child account</span>
                        {sourceAvailability.loading && <span role="status" className="text-[10px] text-blue-700 dark:text-blue-300">Checking…</span>}
                      </div>
                      <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 xl:grid-cols-5">
                        <button
                          type="button"
                          disabled={isLoadingCustomerPOs || customerPOs.length === 0}
                          onClick={() => {
                            setShowMoreDetails(true);
                            setHeaderState(prev => ({ ...prev, billingSource: "CUSTOMER_PO" }));
                            window.setTimeout(() => document.getElementById("customer-po-select")?.focus(), 0);
                          }}
                          className="rounded border border-blue-200 bg-white px-2 py-1 text-left text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Purchase Orders <strong className="ml-1">{isLoadingCustomerPOs ? "…" : customerPOs.length}</strong>
                        </button>
                        <button
                          type="button"
                          disabled={sourceAvailability.loading || sourceAvailability.counts.salesOrders === 0}
                          onClick={() => {
                            setTransactionBrowserTab("ORDERS");
                            setTransactionBrowserInvoiceStatus(undefined);
                            setTransactionBrowserOpenVersion(version => version + 1);
                            setShowTransactionBrowserModal(true);
                          }}
                          className="rounded border border-blue-200 bg-white px-2 py-1 text-left text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Sales Orders <strong className="ml-1">{sourceAvailability.loading ? "…" : sourceAvailability.counts.salesOrders}</strong>
                        </button>
                        <button
                          type="button"
                          disabled={sourceAvailability.loading || sourceAvailability.counts.packingSlips === 0}
                          onClick={() => onOpenPackingSlips?.(headerState.customer?.id)}
                          className="rounded border border-blue-200 bg-white px-2 py-1 text-left text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Packing Slips <strong className="ml-1">{sourceAvailability.loading ? "…" : sourceAvailability.counts.packingSlips}</strong>
                        </button>
                        <button
                          type="button"
                          disabled={sourceAvailability.loading || sourceAvailability.counts.parkedCarts === 0}
                          onClick={openRecallModal}
                          className="rounded border border-blue-200 bg-white px-2 py-1 text-left text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Held Bills <strong className="ml-1">{sourceAvailability.loading ? "…" : sourceAvailability.counts.parkedCarts}</strong>
                        </button>
                        <button
                          type="button"
                          disabled={sourceAvailability.loading || sourceAvailability.counts.drafts === 0}
                          onClick={() => {
                            setTransactionBrowserTab("INVOICES");
                            setTransactionBrowserInvoiceStatus("Draft");
                            setTransactionBrowserOpenVersion(version => version + 1);
                            setShowTransactionBrowserModal(true);
                          }}
                          className="rounded border border-blue-200 bg-white px-2 py-1 text-left text-[10px] font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Draft Bills <strong className="ml-1">{sourceAvailability.loading ? "…" : sourceAvailability.counts.drafts}</strong>
                        </button>
                      </div>
                      {(customerPOError || sourceAvailability.errors.length > 0) && (
                        <p role="status" className="mt-1 text-[10px] font-medium text-rose-700 dark:text-rose-300">
                          {customerPOError && `Purchase Orders: ${customerPOError} `}
                          {sourceAvailability.errors.join(" ")}
                        </p>
                      )}
                      <p className="mt-1 text-[9px] text-slate-600 dark:text-slate-400">
                        Sales Order invoices are posted atomically after review. Packing Slip invoices remain draft-only.
                      </p>
                    </section>
                  )}

                  {showMoreDetails && (
                    <div className="flex flex-wrap gap-2 animate-in fade-in" data-testid="b2b-corporate-strip">
                      <div className="flex flex-col gap-0.5 flex-1 min-w-[140px]">
                        <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                          PO Reference{transactionCustomerPolicy?.require_po_number ? " *" : ""}
                        </span>
                        <input
                          type="text"
                          name="poReference"
                          aria-label="PO Reference"
                          data-testid="po-reference-input"
                          placeholder="PO / Order Ref"
                          value={headerState.poReference || ""}
                          onChange={e => setHeaderState(prev => ({ ...prev, poReference: e.target.value }))}
                          disabled={isReadOnlyView || (headerState.billingSource === "CUSTOMER_PO" && Boolean(headerState.customerPoId))}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg h-8 px-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      {dispatchWarehouses.length > 0 && (
                        <div className="flex flex-col gap-0.5 flex-1 min-w-[190px]">
                          <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                            Dispatch {locationUi.locationCaption}
                          </span>
                          {showDispatchOverrideSelect ? (
                            <select
                              aria-label="Dispatch Warehouse"
                              data-testid="dispatch-warehouse-select"
                              value={headerState.dispatchFromLocationId || ""}
                              disabled={isReadOnlyView}
                              onChange={e => {
                                const selected = dispatchWarehouses.find(w => w.id === e.target.value);
                                if (!selected) {
                                  setHeaderState(prev => ({
                                    ...prev,
                                    dispatchFromLocationId: null,
                                    dispatchFromName: null,
                                    dispatchFromSnapshot: null,
                                  }));
                                  return;
                                }
                                const built = buildDispatchFromPayload(selected);
                                setHeaderState(prev => ({
                                  ...prev,
                                  dispatchFromLocationId: built.locationId,
                                  dispatchFromName: `${selected.code} · ${built.locationName}`,
                                  dispatchFromSnapshot: built.snapshot,
                                }));
                              }}
                              className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg h-8 px-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                            >
                              {dispatchWarehouses.map(wh => (
                                <option key={wh.id} value={wh.id}>
                                  [{wh.code}] {wh.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div
                              data-testid="dispatch-warehouse-badge"
                              title={`Stock auto-deducts from branch default ${locationUi.locationCaption}. Enable LocationApplicable or EnableServiceLocation in System Parameters to switch during billing.`}
                              className="h-8 px-2.5 flex items-center bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                              {activeDispatchWarehouse
                                ? `[${activeDispatchWarehouse.code}] ${activeDispatchWarehouse.name}`
                                : headerState.dispatchFromName || "Default Store Godown"}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {headerState.customer && (
                  <div className="lg:col-span-6 flex flex-col gap-1">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-900/60">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Bill from</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">Choose the source document</span>
                      </div>
                      {sourceBillingSelection && (
                        <>
                          <div className="mb-2 flex items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">
                            <span>
                              Reviewed source: <strong>{sourceBillingSelection.prepared.source_documents?.map(source => source.number).join(", ") || sourceBillingSelection.documentNumber}</strong>
                              {" · "}{sourceBillingSelection.lines.length} line(s)
                              {isConsolidatedSalesOrderBilling && ` · ${sourceBillingSelection.documentIds.length} orders`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleBillingSourceChoice("DIRECT")}
                              className="rounded border border-blue-300 px-2 py-1 font-semibold hover:bg-white dark:border-blue-700 dark:hover:bg-slate-900"
                            >
                              Clear source
                            </button>
                          </div>
                          {isSalesOrderSourceBilling && !sourceBillingSelection.commitEnabled && (
                            <p role="status" className="mb-2 rounded border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                              Sales Order posting is disabled by the server rollout setting. Review only; finalization is unavailable.
                            </p>
                          )}
                          {selectedSourceStockWarnings.length > 0 && (
                            <p role="status" className="mb-2 rounded border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                              Stock warning (separate from billing eligibility): {selectedSourceStockWarnings.join(" ")}
                            </p>
                          )}
                        </>
                      )}
                      <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                        {permittedSources.includes("DIRECT") && (
                          <button
                            type="button"
                            aria-pressed={(headerState.billingSource || "DIRECT") === "DIRECT"}
                            onClick={() => handleBillingSourceChoice("DIRECT")}
                            disabled={isReadOnlyView}
                            className={`min-h-8 rounded-md border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              (headerState.billingSource || "DIRECT") === "DIRECT"
                                ? "border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            }`}
                          >
                            Direct Invoice
                          </button>
                        )}
                        {permittedSources.includes("CUSTOMER_PO") && (
                          <button
                            type="button"
                            aria-pressed={headerState.billingSource === "CUSTOMER_PO"}
                            onClick={() => handleBillingSourceChoice("CUSTOMER_PO")}
                            disabled={isReadOnlyView}
                            className={`min-h-8 rounded-md border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              headerState.billingSource === "CUSTOMER_PO"
                                ? "border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            }`}
                          >
                            Customer Purchase Order
                          </button>
                        )}
                        {permittedSources.includes("SALES_ORDER") && (
                          <>
                            <button
                              type="button"
                              aria-pressed={sourceBillingSelection?.sourceType === "SALES_ORDER"}
                              onClick={() => handleBillingSourceChoice("SALES_ORDER")}
                              disabled={isReadOnlyView || Boolean(sourceBillingSelection)}
                              className={`min-h-8 rounded-md border px-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                                sourceBillingSelection?.sourceType === "SALES_ORDER"
                                  ? "border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              }`}
                              title="Choose one order for a source draft, or select multiple eligible orders for one atomic consolidated invoice"
                            >
                              Sales Order
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowOrderRecallModal(true)}
                              disabled={isReadOnlyView || Boolean(sourceBillingSelection)}
                              className="min-h-8 rounded-md border border-indigo-300 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
                              title="Quick-recall an open Sales Order by Order #, Mobile, or PO Ref (Alt+O)"
                            >
                              Recall Order (Alt+O)
                            </button>
                          </>
                        )}
                        {permittedSources.includes("PACKING_SLIP_CONSOLIDATED") && (
                          <button
                            type="button"
                            aria-pressed={sourceBillingSelection?.sourceType === "PACKING_SLIP"}
                            onClick={() => handleBillingSourceChoice("PACKING_SLIP")}
                            disabled={isReadOnlyView || Boolean(sourceBillingSelection)}
                            className={`min-h-8 rounded-md border px-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-100 ${
                              sourceBillingSelection?.sourceType === "PACKING_SLIP"
                                ? "border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            }`}
                            title="Prefill remaining packed quantities from this Packing Slip, then save an unposted draft"
                          >
                            Packing Slip
                          </button>
                        )}
                      </div>

                      {headerState.billingSource === "CUSTOMER_PO" && (
                        <label className="mt-2 block text-xs font-medium text-slate-700 dark:text-slate-200">
                          Customer Purchase Order
                          <select
                            id="customer-po-select"
                            aria-label="Customer PO"
                            data-testid="customer-po-select"
                            value={headerState.customerPoId || ""}
                            onChange={event => void selectCustomerPO(event.target.value)}
                            className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            disabled={isLoadingCustomerPOs || isReadOnlyView}
                          >
                            <option value="">
                              {isLoadingCustomerPOs ? "Loading open customer POs…" : "-- Select a customer PO --"}
                            </option>
                            {customerPOs.map(po => (
                              <option key={po.id} value={po.id}>
                                {po.po_number} · {po.remaining_quantity} remaining
                              </option>
                            ))}
                          </select>
                        </label>
                      )}

                      {(isStoreLocationRequired || headerState.customer?.isDependant) && (
                        <label className="mt-2 block text-xs font-medium text-slate-700 dark:text-slate-200">
                          Delivery Store Code {isStoreLocationRequired && <span className="text-rose-600">*</span>}
                          {isLoadingB2BData && (
                            <span role="status" className="ml-2 text-[10px] font-medium text-blue-700 dark:text-blue-300">
                              Loading child locations…
                            </span>
                          )}
                          {customerDeliveryLocations.length > 1 ? (
                            <select
                              aria-label="Delivery Location"
                              data-testid="delivery-location-select"
                              value={headerState.deliveryLocationId || ""}
                              onChange={event => handleDeliveryLocationChange(event.target.value)}
                              disabled={isReadOnlyView || isLoadingB2BData}
                              className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            >
                              <option value="">-- Select store code --</option>
                              {customerDeliveryLocations.map(location => (
                                <option key={location.id} value={location.id}>
                                  {location.store_code} · {location.location_name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              data-testid="delivery-store-code-display"
                              className="mt-1 flex min-h-9 items-center rounded-md border border-slate-300 bg-slate-100 px-2 font-mono text-sm font-bold text-blue-800 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-200"
                            >
                              {isLoadingB2BData
                                ? "Loading store locations…"
                                : customerDeliveryLocations[0]
                                ? `${customerDeliveryLocations[0].store_code} · ${customerDeliveryLocations[0].location_name}`
                                : "No delivery store code available"}
                            </span>
                          )}
                          {customerB2BDataError && (
                            <span role="alert" className="mt-1 block text-[10px] font-semibold text-rose-700 dark:text-rose-300">
                              {customerB2BDataError}
                            </span>
                          )}
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {(billingPolicyLoading || billingPolicyError || transactionCustomerPolicy?.channel_conflict || transactionCustomerPolicy?.configuration_warning || billingTransactionPolicy?.configuration_warning || transactionModeConflict || (!configuredTransactionIsPermitted && permittedTransactions.length > 0) || permittedTransactions.length === 0 || (transactionCustomerPolicy?.require_po_number && !headerState.poReference?.trim() && !headerState.customerPoId) || requiresCreditOverride) && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200" role="status" data-testid="billing-policy-notice">
                {billingPolicyLoading && <span>Resolving company, branch, and customer billing defaults…</span>}
                {!billingPolicyLoading && billingPolicyError && <span>Billing policy is unavailable. Settlement is paused until it can be loaded.</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length === 0 && (
                  <span>
                    {transactionCustomerPolicy?.configuration_warning
                      || billingTransactionPolicy?.configuration_warning
                      || "No cash or credit transaction is permitted by the active customer, company, or branch policy."}
                    {" "}Settlement is blocked. Ask an administrator to review the applicable billing policy.
                  </span>
                )}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && transactionCustomerPolicy?.channel_conflict && <span>The customer&apos;s default sales channel is not permitted by company or branch policy. Ask an administrator to resolve this configuration.</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && !transactionCustomerPolicy?.channel_conflict && transactionCustomerPolicy?.configuration_warning && <span>{transactionCustomerPolicy.configuration_warning}</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && !transactionCustomerPolicy?.configuration_warning && billingTransactionPolicy?.configuration_warning && <span>{billingTransactionPolicy.configuration_warning}</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && transactionModeConflict && <span>The customer&apos;s configured billing mode conflicts with current eligibility. Update the customer profile or billing policy before continuing.</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && !configuredTransactionIsPermitted && !transactionCustomerPolicy?.configuration_warning && <span>The customer&apos;s configured billing mode is not permitted. Update the customer profile or billing policy before continuing.</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && transactionCustomerPolicy?.require_po_number && !headerState.poReference?.trim() && !headerState.customerPoId && <span>A customer purchase-order reference is required by the active policy.</span>}
                {!billingPolicyLoading && !billingPolicyError && permittedTransactions.length > 0 && requiresCreditOverride && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      {transactionCustomerPolicy?.can_override_credit && transactionCustomerPolicy.allow_credit_override
                        ? "Available credit is exceeded. An authorized override and business justification are required."
                        : "Available credit is exceeded and an authorized override is not available."}
                    </span>
                    {transactionCustomerPolicy?.can_override_credit && transactionCustomerPolicy.allow_credit_override && (
                      <input
                        aria-label="Credit override reason"
                        data-testid="credit-override-reason"
                        maxLength={100}
                        value={creditOverrideReason}
                        onChange={event => setCreditOverrideReason(event.target.value)}
                        placeholder="Authorized override reason"
                        className="min-w-[220px] rounded border border-amber-400 bg-white px-2 py-1 text-[11px] text-slate-900 dark:border-amber-700 dark:bg-slate-900 dark:text-white"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {!showBillingHeaderDetails && !isSalesOrderBilling && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 pt-1.5 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
                <span>
                  Billing source: <strong className="text-slate-800 dark:text-slate-100">
                    {headerState.billingSource === "CUSTOMER_PO"
                      ? "Customer Purchase Order"
                      : headerState.billingSource === "SALES_ORDER"
                        ? "Sales Order"
                        : headerState.billingSource === "PACKING_SLIP_CONSOLIDATED"
                          ? "Packing Slip"
                          : "Direct Invoice"}
                  </strong>
                  {sourceBillingSelection && ` · ${sourceBillingSelection.documentNumber}`}
                </span>
                {(isStoreLocationRequired || headerState.customer?.isDependant) && (
                  <span>
                    Delivery store: <strong className="text-slate-800 dark:text-slate-100">
                      {headerState.deliveryStoreCode || customerDeliveryLocations.find(location => location.id === headerState.deliveryLocationId)?.store_code || "Not selected"}
                    </strong>
                  </span>
                )}
                {(dispatchWarehouses.length > 0 || headerState.dispatchFromLocationId) && (
                  <span>
                    Dispatch godown: <strong className="text-slate-800 dark:text-slate-100">
                      {headerState.dispatchFromName || headerState.dispatchFromLocationId || "Not configured"}
                    </strong>
                  </span>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ZONES C & D: ITEM GRID (~74%) & BILL SUMMARY (~26%) SIDE-BY-SIDE */}
        <div className={`flex-1 flex flex-col ${sourceBillingSelection?.sourceType === "SALES_ORDER" && !showBillSummaryBreakdown ? "xl:flex-col" : "xl:flex-row"} gap-2.5 min-h-[360px] overflow-visible`}>
          
          {/* ZONE C: LINE ITEMS GRID & DIRECT ENTRY (~74% width) */}
          <section className="relative flex-1 min-w-0 bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden shadow-xs min-h-0">
            {sourceBillingSelection?.sourceType !== "SALES_ORDER" && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-700 shrink-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Item Details
                  </span>
                  <button
                    type="button"
                    data-testid="billing-help-entry-btn"
                    onClick={() => openSegmentHelp("entry")}
                    title="Item Entry, F2 Browse, Discount & LSQ help"
                    aria-label="Item Entry, F2 Browse, Discount & LSQ help"
                    className="inline-flex items-center justify-center rounded-full text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    <HelpCircle size={12} />
                  </button>
                </div>
                <BillingGridColumnSettings
                  view={activeBillingGridView}
                  layout={billingGridLayout}
                  dirty={isBillingGridLayoutDirty}
                  saving={savingBillingGridLayout}
                  onChange={setBillingGridLayout}
                  onSave={() => void persistBillingGridLayout(billingGridLayout)}
                  onReset={() => void persistBillingGridLayout({
                    ...billingGridLayout,
                    [activeBillingGridView]: normalizeBillingGridLayout(DEFAULT_BILLING_GRID_LAYOUT)[activeBillingGridView],
                  })}
                />
              </div>
            )}

            {sourceBillingSelection?.sourceType === "SALES_ORDER" ? (
              <SalesOrderFulfillmentGrid
                key={sourceBillingSelection.documentIds.join(":")}
                source={sourceBillingSelection}
                layout={billingGridLayout}
                previewLines={sourceOrderPreviewLines}
                validationEnabled={sourceOrderValidationEnabled}
                readOnly={isReadOnlyView}
                rejectedRows={sourceOrderRejectedRows}
                columnsSettings={(
                  <BillingGridColumnSettings
                    view={activeBillingGridView}
                    layout={billingGridLayout}
                    dirty={isBillingGridLayoutDirty}
                    saving={savingBillingGridLayout}
                    onChange={setBillingGridLayout}
                    onSave={() => void persistBillingGridLayout(billingGridLayout)}
                    onReset={() => void persistBillingGridLayout({
                      ...billingGridLayout,
                      [activeBillingGridView]: normalizeBillingGridLayout(DEFAULT_BILLING_GRID_LAYOUT)[activeBillingGridView],
                    })}
                  />
                )}
                layoutDirty={isBillingGridLayoutDirty}
                onValidationEnabledChange={setSourceOrderValidationEnabled}
                onQuantitiesChange={updateSourceBillingQuantities}
                onRejectedRowsChange={setSourceOrderRejectedRows}
              />
            ) : (
            <>
            {/* Multi-attribute quick inspector ribbon */}
            {selectedItemProductMeta && (
              <div className="bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200 dark:border-blue-800 px-3 py-2 text-xs flex items-start justify-between gap-2 text-blue-900 dark:text-cyan-200 shrink-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span><strong>Barcode:</strong> {selectedItemProductMeta.barcode}</span>
                  <span>•</span>
                  <span><strong>Stock/SKU:</strong> {selectedItemProductMeta.stockNo || selectedItemProductMeta.sku}</span>
                  <span>•</span>
                  <span><strong>Stock:</strong> {selectedItemProductMeta.stockQty} {selectedItemProductMeta.uom}</span>
                  <span>•</span>
                  <span><strong>MRP:</strong> ₹{selectedItemProductMeta.mrp.toFixed(2)}</span>
                  {(() => {
                    const encodedCost = encodeCostPrice(
                      selectedItemProductMeta.costPrice,
                      smritiBillingFlags.costMaskCipher,
                    );
                    const allowRaw = !isB2cRetailSale && canViewRawCost(currentUser?.role);
                    if (allowRaw) {
                      return (
                        <>
                          <span>•</span>
                          <span>
                            <strong>Cost:</strong> ₹{selectedItemProductMeta.costPrice.toFixed(2)}
                            {encodedCost ? ` (${encodedCost})` : ""}
                          </span>
                        </>
                      );
                    }
                    if (encodedCost) {
                      return (
                        <>
                          <span>•</span>
                          <span title="Masked Cost Code (PolicyCostMaskCipher)">
                            <strong>Cost Code:</strong>{" "}
                            <span className="font-mono font-bold tracking-wider">{encodedCost}</span>
                          </span>
                        </>
                      );
                    }
                    return null;
                  })()}
                  <span>•</span>
                  <span><strong>Size/Color:</strong> {selectedItemProductMeta.size}/{selectedItemProductMeta.color}</span>
                  <span>•</span>
                  <span><strong>Brand:</strong> {selectedItemProductMeta.brand}</span>
                  <span>•</span>
                  <span><strong>HSN:</strong> {selectedItemProductMeta.hsnCode} ({selectedItemProductMeta.gstPercentage}%)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedItemProductMeta(null)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-xs px-1 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            <BillingMobileCartCards
              items={items}
              selectedRowIndex={selectedRowIndex}
              editingLineId={editingLineId}
              isReadOnlyView={isReadOnlyView}
              defaultScanMode={billingTransactionPolicy?.configuration?.default_scan_mode}
              visibleInvoiceColumns={billingGridLayout.invoice.visible}
              salesStaffOptions={salesStaffOptions}
              onSelectRow={setSelectedRowIndex}
              onDoubleClickRow={handleRowDoubleClick}
              onRemoveItem={handleRemoveItem}
              onChangeSalesperson={(lineId, salesperson) => {
                setItems(prev => prev.map(line => (line.id === lineId ? { ...line, salesStaff: salesperson } : line)));
              }}
            />

            {/* Single-line item rows for desktop & tablet (`md+`). */}
            <div className="hidden md:block min-h-0 min-w-0 flex-1 overflow-auto">
              <table
                aria-label="Invoice item grid"
                style={{ width: `${invoiceGridWidth}px`, minWidth: "100%" }}
                className="table-fixed self-start text-left border-collapse whitespace-nowrap tabular-nums"
              >
                <colgroup>
                  {visibleInvoiceColumns.map(column => <col key={column.key} style={{ width: column.width }} />)}
                </colgroup>
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 z-10 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                  <tr>
                    {visibleInvoiceColumns.map(column => (
                      <th
                        key={column.key}
                        style={{ width: column.width }}
                        className={`px-1 py-1.5 ${["row", "actions"].includes(column.key) ? "text-center" : ""} ${["rate", "mrp", "qty", "gross", "discountPercent", "discountAmount", "gst", "total"].includes(column.key) ? "text-right" : ""} ${column.key === "total" ? "font-bold text-blue-700 dark:text-blue-300" : ""}`}
                        title={column.key === "gst" ? "Tax rate from authoritative item tax configuration" : undefined}
                      >
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-[11px]">
                  {items.map((item, idx) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedRowIndex(idx)}
                      onDoubleClick={() => handleRowDoubleClick(item, idx)}
                      aria-selected={selectedRowIndex === idx}
                      className={`h-8 border-b border-slate-100 dark:border-slate-700/70 transition-colors cursor-pointer ${
                        editingLineId === item.id
                          ? "bg-blue-50 dark:bg-blue-950/60 shadow-[inset_3px_0_0_0_var(--color-primary,#2563eb)] font-semibold"
                          : selectedRowIndex === idx
                          ? "bg-blue-50/70 dark:bg-blue-950/30 shadow-[inset_3px_0_0_0_var(--color-primary,#2563eb)] font-semibold"
                          : idx % 2 === 0
                            ? "bg-white dark:bg-[#1e293b] hover:bg-slate-50 dark:hover:bg-slate-800/60"
                            : "bg-slate-50/70 dark:bg-slate-800/25 hover:bg-slate-100/70 dark:hover:bg-slate-800/60"
                      }`}
                      title="Double-click to edit line in Direct Entry (Ctrl+D to delete)"
                    >
                      {visibleInvoiceColumns.map(column => renderBillingGridCell(column.key, item))}
                    </tr>
                  ))}

                  {items.length === 0 && (
                    <tr className="h-8 border-b border-slate-100 bg-white dark:border-slate-700/70 dark:bg-[#1e293b]">
                      <td
                        colSpan={visibleInvoiceColumns.length}
                        className="px-2.5 py-1 text-slate-400 italic text-[11px]"
                      >
                        {billingTransactionPolicy?.configuration?.default_scan_mode === "AUTO_ADD"
                          ? "Scan an exact barcode or product code to add it automatically."
                          : "Search by item name, barcode, or product code, then choose a match to add it."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pinned SMRITI-Style Item Tags / Inspector Ribbon */}
            {showItemTagsStrip && (() => {
              const selIdx = selectedRowIndex >= 0 && selectedRowIndex < items.length
                ? selectedRowIndex
                : items.length > 0
                ? items.length - 1
                : -1;
              const sel = selIdx >= 0 ? items[selIdx] : null;
              return (
                <div
                  data-testid="billing-item-tags-strip"
                  className="bg-amber-50/90 dark:bg-slate-800/95 border-t border-amber-200/80 dark:border-slate-700 px-3 py-1.5 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0"
                >
                  {sel ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] min-w-0">
                        <span className="font-bold text-blue-700 dark:text-blue-300">
                          #{sel.sNo}: {sel.stockNo}
                        </span>
                        <span className="text-slate-800 dark:text-slate-100 font-sans font-semibold">
                          DESC={sel.itemDescription}
                        </span>
                        {sel.article && (
                          <span className="text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-700 px-1.5 py-0.5 rounded text-[10px]">
                            STYLE={sel.article}
                          </span>
                        )}
                        {sel.brand && (
                          <span className="text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-700 px-1.5 py-0.5 rounded text-[10px]">
                            BRAND={sel.brand}
                          </span>
                        )}
                        {sel.size && (
                          <span className="text-slate-700 dark:text-slate-300 bg-white/80 dark:bg-slate-700 px-1.5 py-0.5 rounded text-[10px]">
                            SIZE={sel.size}
                          </span>
                        )}
                        {sel.stockQty !== undefined && (
                          <span className="text-blue-700 dark:text-blue-300 bg-white/80 dark:bg-slate-700 px-1.5 py-0.5 rounded text-[10px] font-bold">
                            CBQ={sel.stockQty}
                          </span>
                        )}
                        {sel.lsq !== undefined && sel.lsq > 1 && (
                          <span className="text-indigo-700 dark:text-indigo-300 bg-white/80 dark:bg-slate-700 px-1.5 py-0.5 rounded text-[10px] font-bold">
                            LSQ={sel.lsq}
                          </span>
                        )}
                        {sel.hsnCode && (
                          <span className="text-slate-600 dark:text-slate-400 text-[10px]">
                            HSN={sel.hsnCode}
                          </span>
                        )}
                        <span className="text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                          TAX=Inc. ({sel.gstPercentage}% · ₹{(sel.taxAmount || 0).toFixed(2)})
                        </span>
                        {(sel.discAmt || 0) > 0 && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold text-[10px]">
                            DISC={sel.discCode || "ILD"} -₹{(sel.discAmt || 0).toFixed(2)} ({sel.discPercent || 0}%)
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-slate-500 dark:text-slate-400 text-[10px]">F3 Qty | Double-click edit | Ctrl+D delete</span>
                        {!isReadOnlyView && (
                          <button
                            type="button"
                            onClick={() => handleRowDoubleClick(sel, selIdx)}
                            className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold cursor-pointer"
                          >
                            Edit Line
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowItemTagsStrip(false)}
                          className="text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 text-[10px] px-1 cursor-pointer"
                          title="Hide Item Tags strip"
                        >
                          Hide
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="font-mono text-[11px] text-amber-900/80 dark:text-slate-400">
                        Item Tags: Scan barcode or select any item row to inspect Brand · Size · HSN · Tax=Inc. · Discount
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowItemTagsStrip(false)}
                        className="text-slate-500 hover:text-slate-700 dark:text-slate-400 text-[10px] px-1 cursor-pointer"
                      >
                        Hide
                      </button>
                    </>
                  )}
                </div>
              );
            })()}
            {!showItemTagsStrip && (
              <div className="border-t border-slate-200 dark:border-slate-700 px-3 py-1 flex justify-end bg-slate-50 dark:bg-slate-900 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowItemTagsStrip(true)}
                  className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Show Item Tags
                </button>
              </div>
            )}

            {/* Active In-Place Editing Banner */}
            {editingLineId && (
              <div className="bg-blue-50 dark:bg-blue-950/60 border-t border-b border-blue-200 dark:border-blue-800 px-3 py-1.5 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between font-medium shrink-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold">Editing Line #{items.find(it => it.id === editingLineId)?.sNo} ({items.find(it => it.id === editingLineId)?.stockNo})</span>
                  <span className="text-slate-500 dark:text-slate-400 text-[11px]">— Modify Rate, Qty, or Discount in Direct Entry and press Enter to save.</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingLineId(null);
                    setDirectEntry({
                      barcode: "",
                      stockNo: "",
                      itemDescription: "",
                      rate: "",
                      qty: "1",
                      discCode: "",
                      discQty: "",
                      discPercent: "",
                      discAmt: "",
                      discEditMode: "PERCENT",
                      staff: directEntry.staff
                    });
                  }}
                  className="text-xs text-rose-600 hover:underline font-bold cursor-pointer"
                >
                  Cancel Edit (Esc)
                </button>
              </div>
            )}

            </>
            )}

            {/* Direct Entry Row (F11) at Bottom of Item Card */}
            <div className="bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-2 flex flex-wrap md:flex-nowrap gap-2 items-center shrink-0">
              <span className="text-[10px] font-mono font-bold text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-950/80 px-2 py-1 rounded shrink-0">
                F11
              </span>

              {/* Inputs aligned with table columns */}
              <div className="flex-1 min-w-0 flex gap-1 md:gap-1.5 items-center flex-wrap md:flex-nowrap">
                {/* Stock / Barcode Search */}
                <div className="w-[min(100%,215px)] md:w-[168px] xl:w-[215px] relative shrink-0">
                  <input
                    ref={directStockNoRef}
                    type="text"
                    id="directStockNo"
                    name="directStockNo"
                    aria-label="Search products by name, barcode, or product code (F2 to browse)"
                    data-f2-entity="variant"
                    value={directEntry.stockNo}
                    onChange={e => handleItemSearchChange(e.target.value, "stockNo")}
                    onFocus={() => {
                      setActiveItemSearchField("stockNo");
                      if (productSuggestions.length > 0) setShowProductDropdown(true);
                    }}
                    onKeyDown={e => handleItemInputKeyDown(e, "stockNo")}
                    placeholder={
                      billingTransactionPolicy?.configuration?.default_scan_mode === "AUTO_ADD"
                        ? "Scan barcode / SKU..."
                        : "Scan barcode or SKU..."
                    }
                    title={
                      billingTransactionPolicy?.configuration?.default_scan_mode === "AUTO_ADD"
                        ? "Exact barcode, SKU, or Stock No matches are added automatically. Partial or unknown matches are not."
                        : billingTransactionPolicy?.configuration?.default_scan_mode === "CONFIRM_PRODUCT"
                          ? "Exact matches require confirmation before they are added. Partial or unknown matches are not added."
                          : "Exact matches populate the item row. Press Enter to add; partial or unknown matches are not added."
                    }
                    className="w-full border border-slate-300 dark:border-slate-700 h-8 font-mono text-xs rounded-lg px-2 bg-white dark:bg-slate-800 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  {activeItemSearchField === "stockNo" && (
                    <SmritiItemTypeaheadDropdown
                      isOpen={showProductDropdown && (productSuggestions.length > 0 || isProductSearching || Boolean(productSearchError))}
                      items={productSuggestions}
                      selectedIndex={productSelectedIndex}
                      isLoading={isProductSearching}
                      errorMessage={productSearchError}
                      onSelect={(opt) => {
                        applyProductAutoPopulate(opt);
                        directStockNoRef.current?.focus();
                      }}
                      onClose={() => setShowProductDropdown(false)}
                      searchFieldType="stockNo"
                      hideCost={Boolean(isB2cRetailSale || (currentUser?.role && /^(cashier|sales\s*executive)$/i.test(currentUser.role.trim())))}
                      anchorRef={directStockNoRef}
                    />
                  )}
                </div>

                {/* Item Description Display */}
                <input
                  type="text"
                  value={directEntry.itemDescription}
                  onChange={e => setDirectEntry({ ...directEntry, itemDescription: e.target.value })}
                  onKeyDown={e => e.key === "Enter" && void handleCommitDirectEntry()}
                  placeholder="Item Description"
                  className="flex-1 min-w-[120px] md:min-w-0 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 h-8 text-xs rounded-lg px-2 font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 truncate"
                />

                {/* Rate */}
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="9999999.99"
                  readOnly={!smritiBillingFlags.canAlterRate}
                  value={directEntry.rate}
                  onChange={e => {
                    const val = e.target.value;
                    setDirectEntry(prev => syncDirectDiscountOnRateOrQtyChange(prev, val, prev.qty));
                  }}
                  onKeyDown={e => e.key === "Enter" && void handleCommitDirectEntry()}
                  placeholder="Rate"
                  title={smritiBillingFlags.canAlterRate ? "Unit selling rate" : "Rate locked by AllowRateAlterInBill policy"}
                  className={`w-[85px] md:w-[54px] xl:w-[70px] border border-slate-300 dark:border-slate-700 h-8 font-mono text-xs rounded-lg px-1.5 md:px-1 xl:px-2 text-right font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 shrink-0 ${
                    smritiBillingFlags.canAlterRate ? "bg-white dark:bg-slate-800" : "bg-slate-100 dark:bg-slate-800/70"
                  }`}
                />

                {/* Qty with Retail Barcode Scanner Guard */}
                <input
                  ref={directQtyInputRef}
                  type="text"
                  aria-label="Quantity (F3 to focus)"
                  value={directEntry.qty}
                  onChange={e => {
                    const clean = e.target.value.trim();
                    if (clean.length >= 8 && /^\d+$/.test(clean)) {
                      setDirectEntry(prev => ({
                        ...prev,
                        barcode: clean,
                        stockNo: prev.stockNo || clean,
                        qty: "1"
                      }));
                      onNotification?.("Barcode Intercepted", `Barcode ${clean} scanned into Qty was redirected to Barcode field.`, "info");
                      directBarcodeRef.current?.focus();
                      return;
                    }
                    const nextQtyVal = e.target.value;
                    setDirectEntry(prev => syncDirectDiscountOnRateOrQtyChange(prev, prev.rate, nextQtyVal));
                  }}
                  onKeyDown={e => e.key === "Enter" && void handleCommitDirectEntry()}
                  placeholder="Qty"
                  className="w-[65px] md:w-[44px] xl:w-[55px] border border-slate-300 dark:border-slate-700 h-8 font-mono text-xs rounded-lg px-1.5 md:px-1 xl:px-2 text-right bg-white dark:bg-slate-800 font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 shrink-0"
                />

                {/* Gross Value */}
                <input
                  type="text"
                  value={directGrossValue > 0 ? directGrossValue.toFixed(2) : ""}
                  readOnly
                  placeholder="Value"
                  className="w-[85px] md:w-[60px] xl:w-[75px] bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 h-8 font-mono text-xs rounded-lg px-1.5 md:px-1 xl:px-2 text-right font-bold text-slate-700 dark:text-slate-300 shrink-0"
                />

                {/* Recommended discount can be accepted or explicitly declined. */}
                <select
                  aria-label="Discount recommendation for new item"
                  data-testid="item-discount-select"
                  value={directEntry.discountSelection === "NONE" ? "NONE" : "AUTO"}
                  onChange={event => {
                    if (event.target.value === "NONE") {
                      setDirectEntry(prev => ({
                        ...prev,
                        discountSelection: "NONE",
                        discCode: "ILD",
                        discPercent: "0.00",
                        discAmt: "0.00",
                        discEditMode: "PERCENT"
                      }));
                      return;
                    }

                    setDirectEntry(prev => {
                      const nextPct = recommendedDirectDiscountPercent.toFixed(2);
                      const nextAmt = directGrossValue > 0 && recommendedDirectDiscountPercent > 0
                        ? ((directGrossValue * recommendedDirectDiscountPercent) / 100).toFixed(2)
                        : "0.00";
                      return {
                        ...prev,
                        discountSelection: "AUTO",
                        discCode: recommendedDirectDiscountCode === "No discount" ? "ILD" : recommendedDirectDiscountCode,
                        discPercent: nextPct,
                        discAmt: nextAmt,
                        discEditMode: "PERCENT",
                        discQty: prev.qty || "1"
                      };
                    });
                  }}
                  title={`Recommended discount: ${recommendedDirectDiscountCode}${recommendedDirectDiscountPercent ? ` (${recommendedDirectDiscountPercent.toFixed(2)}%)` : ""}`}
                  className="w-[180px] max-w-full md:w-[120px] xl:w-[150px] border border-slate-300 dark:border-slate-700 h-8 font-mono text-[10px] rounded-lg px-1 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 shrink-0"
                >
                  <option value="AUTO">
                    {directEntry.discountSelection === "NONE"
                      ? `Recommended: ${recommendedDirectDiscountCode}`
                      : `Auto: ${recommendedDirectDiscountCode}`}
                    {recommendedDirectDiscountPercent > 0 ? ` (${recommendedDirectDiscountPercent.toFixed(2)}%)` : ""}
                  </option>
                  <option value="NONE">No discount</option>
                </select>

                {/* Disc % (2-way synced with Disc.Amt) */}
                {smritiBillingFlags.discountUiConfig.showItemDiscount && (
                  <>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      aria-label="Line discount percentage"
                      data-testid="direct-disc-pct-input"
                      value={directEntry.discPercent}
                      onChange={e => {
                        const synced = syncDirectDiscountFromPercent(directGrossValue, e.target.value);
                        setDirectEntry(prev => ({
                          ...prev,
                          ...synced,
                          discCode: prev.discCode || "ILD",
                          discountSelection: parseFloat(e.target.value) > 0 ? "AUTO" : prev.discountSelection,
                        }));
                      }}
                      onKeyDown={e => e.key === "Enter" && void handleCommitDirectEntry()}
                      placeholder="Disc %"
                      title="Discount % (auto-calculates Disc ₹)"
                      className="w-[66px] md:w-[54px] xl:w-[62px] border border-slate-300 dark:border-slate-700 h-8 font-mono text-xs rounded-lg px-1.5 text-right bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 shrink-0"
                    />

                    {/* Disc.Amt ₹ (SMRITI Retail OS: typing ₹ auto-calculates Disc %) */}
                    <input
                      type="number"
                      min="0"
                      max={directGrossValue > 0 ? directGrossValue : undefined}
                      step="any"
                      aria-label="Line discount amount"
                      data-testid="direct-disc-amt-input"
                      value={directEntry.discAmt}
                      onChange={e => {
                        const synced = syncDirectDiscountFromAmount(directGrossValue, e.target.value);
                        setDirectEntry(prev => ({
                          ...prev,
                          ...synced,
                          discCode: prev.discCode || "ILD",
                          discountSelection: parseFloat(e.target.value) > 0 ? "AUTO" : prev.discountSelection,
                        }));
                      }}
                      onKeyDown={e => e.key === "Enter" && void handleCommitDirectEntry()}
                      placeholder="Disc ₹"
                      title="Discount Amount ₹ (auto-calculates Disc %)"
                      className="w-[72px] md:w-[62px] xl:w-[70px] border border-slate-300 dark:border-slate-700 h-8 font-mono text-xs rounded-lg px-1.5 text-right bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-500 shrink-0"
                    />
                  </>
                )}

                {salesmanPolicy.showItemSalesman && (
                  <select
                    aria-label="Salesperson for new item"
                    data-testid="item-salesperson-select"
                    value={directEntry.staff}
                    onChange={event => setDirectEntry(prev => ({ ...prev, staff: event.target.value }))}
                    className="w-[130px] md:w-[104px] xl:w-[122px] border border-slate-300 dark:border-slate-700 h-8 rounded-lg px-1 text-[10px] bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0"
                  >
                    <option value="">Unassigned</option>
                    {salesStaffOptions.map(option => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                )}

                {/* Total */}
                <input
                  type="text"
                  value={directLineTotal > 0 ? directLineTotal.toFixed(2) : ""}
                  readOnly
                  placeholder="Total"
                  className="w-[95px] md:w-[70px] xl:w-[82px] bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 h-8 font-mono text-xs rounded-lg px-1 md:px-2 text-right font-bold text-blue-700 dark:text-blue-300 shrink-0"
                />

                {/* Add Button */}
                <button
                  type="button"
                  onClick={() => void handleCommitDirectEntry()}
                  disabled={isResolvingProduct}
                  className="h-8 w-8 md:w-7 bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center justify-center shadow-xs shrink-0 cursor-pointer disabled:opacity-50 transition"
                  title="Add Item (Enter)"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

          </section>

          {/* ZONE D: BILL SUMMARY & NET PAYABLE CARD (~26% width / w-80 to w-96) */}
          <aside className={`w-full ${sourceBillingSelection?.sourceType === "SALES_ORDER" && !showBillSummaryBreakdown ? "xl:flex-row xl:items-center xl:w-full" : "xl:w-[320px]"} bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col p-2.5 shadow-xs shrink-0 justify-between gap-2`}>
            
            {/* Header & Stats */}
            <div className={`flex min-w-0 flex-col gap-1.5 ${sourceBillingSelection?.sourceType === "SALES_ORDER" && !showBillSummaryBreakdown ? "xl:flex-1" : ""}`}>
              <div className="flex items-center justify-between gap-1 border-b border-slate-200 dark:border-slate-700 pb-1.5">
                <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 tracking-wide flex items-center gap-1.5">
                  <Receipt size={14} className="text-blue-600" />
                  <span>Bill Summary</span>
                  <button
                    type="button"
                    data-testid="billing-help-summary-btn"
                    onClick={() => openSegmentHelp("summary")}
                    title="Bill Summary, Auto-Discount & Payment Mode help"
                    aria-label="Bill Summary, Auto-Discount & Payment Mode help"
                    className="inline-flex items-center justify-center rounded-full text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                  >
                    <HelpCircle size={12} />
                  </button>
                </span>
                <div className="flex items-center gap-1">
                  <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">
                      {summaryTotals.itemCount} {summaryTotals.itemCount === 1 ? "item" : "items"} · {summaryTotals.totalQty.toFixed(1)} qty
                    </span>
                  <button
                    type="button"
                    aria-expanded={showBillSummaryBreakdown}
                    aria-controls="billing-summary-breakdown"
                    onClick={() => setShowBillSummaryBreakdown(value => !value)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    title={showBillSummaryBreakdown ? "Hide financial breakdown" : "Show financial breakdown"}
                  >
                    {showBillSummaryBreakdown ? "Hide" : "Details"}
                    {showBillSummaryBreakdown ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                  </button>
                </div>
              </div>

                {/* Financial Breakdown Table */}
                <div id="billing-summary-breakdown" hidden={!showBillSummaryBreakdown} className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
                {items.length > 0 && (
                  <div
                    role={currentPreviewError ? "alert" : "status"}
                    className={`py-1.5 text-[10px] ${
                      previewIsCurrent && !hasUnsupportedCharges
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    {currentPreviewError
                      ? `Bill verification attention: ${currentPreviewError}`
                      : previewIsCurrent && !hasUnsupportedCharges
                        ? "Backend-authoritative prices, discounts, GST and rounding validated."
                        : hasUnsupportedCharges
                          ? "Extra charges require verification before settlement."
                          : "Validating invoice calculations…"}
                    {currentPreviewError && (
                      <button
                        type="button"
                        className="ml-2 underline font-bold"
                        onClick={() => setBillingPreviewRetry((retry) => retry + 1)}
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}
                {/* Subtotal / Sales Value */}
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-600 dark:text-slate-400 font-medium">
                    {sourceBillingSelection?.sourceType === "SALES_ORDER" ? "Sales Value (Before Disc)" : "Sales Value (Gross)"}
                  </span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    ₹{summaryTotals.salesValue.toFixed(2)}
                  </span>
                </div>

                {/* Line Item Discounts */}
                {sourceBillingSelection?.sourceType === "SALES_ORDER" ? (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Discount</span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      -₹{(summaryTotals.itemDiscount + summaryTotals.billDiscount).toFixed(2)}
                    </span>
                  </div>
                ) : summaryTotals.itemDiscount > 0 && (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Line Discounts</span>
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      -₹{summaryTotals.itemDiscount.toFixed(2)}
                    </span>
                  </div>
                )}
                {sourceBillingSelection && previewIsCurrent && billingPreview?.result?.lines && (
                  <details className="mt-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-[10px] dark:border-slate-700 dark:bg-slate-900">
                    <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                      Discount, taxable value &amp; GST details
                    </summary>
                    <div className="mt-2 max-h-40 overflow-auto">
                      <table className="w-full min-w-[520px] text-left">
                        <thead className="text-[9px] uppercase text-slate-500">
                          <tr>
                            <th className="py-1">Item</th>
                            <th className="py-1">Discount source</th>
                            <th className="py-1 text-right">Rate / amount</th>
                            <th className="py-1 text-right">Taxable</th>
                            <th className="py-1 text-right">GST</th>
                            <th className="py-1 text-right">Payable</th>
                          </tr>
                        </thead>
                        <tbody>
                          {billingPreview.result.lines.map((line, index) => {
                            const item = items[index];
                            if (!item) return null;
                            const discountSource = (line.discount_source || "NONE").replace(/_/g, " ");
                            return (
                              <tr key={`${item.id}-discount-audit`} className="border-t border-slate-100 dark:border-slate-800">
                                <td className="py-1 pr-2">{item.stockNo}</td>
                                <td className="py-1 pr-2">{discountSource}</td>
                                <td className="py-1 text-right">
                                  {Number(line.disc_pct || 0).toFixed(2)}% / ₹{Number(line.discount_amount || 0).toFixed(2)}
                                </td>
                                <td className="py-1 text-right">₹{Number(line.taxable_value || 0).toFixed(2)}</td>
                                <td className="py-1 text-right">
                                  {Number(line.gst_rate || 0).toFixed(2)}% / ₹{Number(line.tax_amount || 0).toFixed(2)}
                                </td>
                                <td className="py-1 text-right">₹{Number(line.total_amount || 0).toFixed(2)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}

                {/* Bill Discount (Direct Editable / Alt+D / F6 Promo) */}
                {sourceBillingSelection?.sourceType !== "SALES_ORDER" && smritiBillingFlags.discountUiConfig.showBillDiscount && (
                  <div className="py-1.5 px-1.5 rounded bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 transition mb-1">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-slate-600 dark:text-slate-400 font-medium flex items-center gap-1 text-xs">
                      <span>Bill Discount</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (sourceBillingSelection) {
                            onNotification?.("Source Pricing Locked", "Source-backed invoices retain the source discount.", "error");
                            return;
                          }
                          setShowF6PromoModal(true);
                        }}
                        className="text-[9px] font-mono font-bold bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 px-1 py-0.2 rounded transition cursor-pointer"
                        title="Open Advanced F6 Promotions Modal"
                      >
                        F6 Promos
                      </button>
                      {billLevelPromo.code !== "NONE" && (
                        <span className="text-[9px] font-bold text-amber-700 bg-amber-100 dark:bg-amber-950 dark:text-amber-300 px-1 rounded uppercase">
                          {billLevelPromo.code}
                        </span>
                      )}
                    </span>
                    <span className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400">
                      {summaryTotals.billDiscount > 0 ? `-₹${summaryTotals.billDiscount.toFixed(2)}` : "₹0.00"}
                    </span>
                  </div>

                  {(() => {
                    const billDiscountGrossBase = Math.max(0, Math.round(summaryTotals.salesValue * 100) / 100);
                    const billDiscountMaxCap = Math.max(0, Math.round((summaryTotals.salesValue - summaryTotals.itemDiscount) * 100) / 100);
                    const manualNum = parseFloat(manualBillDiscountVal);
                    const billPctDisplay = manualBillDiscountMode === "PERCENT"
                      ? manualBillDiscountVal
                      : (manualBillDiscountVal && Number.isFinite(manualNum) && billDiscountGrossBase > 0
                        ? Number(((Math.min(billDiscountMaxCap, Math.max(0, manualNum)) / billDiscountGrossBase) * 100).toFixed(4)).toString()
                        : "");
                    const billAmtDisplay = manualBillDiscountMode === "FLAT"
                      ? manualBillDiscountVal
                      : (manualBillDiscountVal && Number.isFinite(manualNum) && billDiscountGrossBase > 0
                        ? Math.min(billDiscountMaxCap, (billDiscountGrossBase * Math.min(100, Math.max(0, manualNum))) / 100).toFixed(2)
                        : "");
                    return (
                      <div className="flex items-center gap-1.5 mt-1">
                        <div className="flex items-center flex-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 overflow-hidden">
                          <span className="px-1.5 text-[10px] font-bold text-slate-500 bg-slate-50 dark:bg-slate-800 h-6 flex items-center border-r border-slate-200 dark:border-slate-700">%</span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="any"
                            disabled={!!sourceBillingSelection}
                            aria-label="Bill discount percentage"
                            data-testid="bill-disc-pct-input"
                            value={billPctDisplay}
                            onChange={(e) => {
                              const val = e.target.value;
                              setManualBillDiscountMode("PERCENT");
                              setManualBillDiscountVal(val);
                              handleApplyManualBillDiscount(val, "PERCENT");
                            }}
                            placeholder="Disc %"
                            className="w-full h-6 px-1.5 text-xs font-mono font-semibold text-right bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                            title="Bill Discount % (auto-calculates ₹)"
                          />
                        </div>

                        <div className="relative flex items-center flex-1 border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-900 overflow-hidden">
                          <span className="px-1.5 text-[10px] font-bold text-slate-500 bg-slate-50 dark:bg-slate-800 h-6 flex items-center border-r border-slate-200 dark:border-slate-700">₹</span>
                          <input
                            ref={manualBillDiscountInputRef}
                            type="number"
                            min="0"
                            max={billDiscountMaxCap > 0 ? billDiscountMaxCap : undefined}
                            step="any"
                            disabled={!!sourceBillingSelection}
                            aria-label="Bill discount amount"
                            data-testid="bill-disc-amt-input"
                            value={billAmtDisplay}
                            onChange={(e) => {
                              const val = e.target.value;
                              const raw = parseFloat(val);
                              const nextVal = billDiscountMaxCap > 0 && Number.isFinite(raw) && raw > billDiscountMaxCap
                                ? billDiscountMaxCap.toFixed(2)
                                : val;
                              setManualBillDiscountMode("FLAT");
                              setManualBillDiscountVal(nextVal);
                              handleApplyManualBillDiscount(nextVal, "FLAT");
                            }}
                            placeholder="₹ (Alt+D)"
                            className="w-full h-6 px-1.5 pr-5 text-xs font-mono font-semibold text-right bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                            title="Bill Discount ₹ (Alt+D, auto-calculates %)"
                          />
                          {manualBillDiscountVal && (
                            <button
                              type="button"
                              onClick={() => {
                                setManualBillDiscountVal("");
                                handleResetManualBillDiscount();
                              }}
                              className="absolute right-0.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-[10px] px-1 cursor-pointer"
                              title="Clear manual discount and restore automatic promotions"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  </div>
                )}

                {items.length > 0 && (() => {
                  const previewLines = previewIsCurrent && billingPreview?.result?.lines ? billingPreview.result.lines : [];
                  const taxableVal = previewLines.length > 0
                    ? previewLines.reduce((total, line) => total + Number(line.taxable_value || 0), 0)
                    : (summaryTotals.adjustedTaxableValue || Math.max(0, summaryTotals.salesValue - summaryTotals.itemDiscount - summaryTotals.billDiscount - summaryTotals.totalTax));
                  const totalCgst = previewLines.reduce((sum, l) => sum + Number(l.cgst_amount || 0), 0);
                  const totalSgst = previewLines.reduce((sum, l) => sum + Number(l.sgst_amount || 0), 0);
                  const totalIgst = previewLines.reduce((sum, l) => sum + Number(l.igst_amount || 0), 0);
                  const slabMap = new Map<string, number>();
                  if (previewLines.length > 0) {
                    previewLines.forEach((l) => {
                      const rate = Number(l.gst_rate ?? 0);
                      const label = `GST ${rate}%`;
                      slabMap.set(label, (slabMap.get(label) || 0) + Number(l.tax_amount || 0));
                    });
                  } else {
                    items.forEach((it) => {
                      const rate = Number(it.gstPercentage ?? 0);
                      const label = `GST ${rate}%`;
                      slabMap.set(label, (slabMap.get(label) || 0) + Number(it.taxAmount || 0));
                    });
                  }
                  const slabEntries = [...slabMap.entries()].filter(([, amt]) => amt > 0);
                  return (
                    <>
                      <div className="flex items-center justify-between py-0.5 text-[11px]">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">Taxable Value</span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          ₹{taxableVal.toFixed(2)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between py-0.5 text-[11px]">
                        <span className="text-slate-600 dark:text-slate-400 font-medium">
                          {totalIgst > 0
                            ? "IGST"
                            : totalCgst > 0 || totalSgst > 0
                            ? "CGST + SGST (Split)"
                            : (sourceBillingSelection?.sourceType === "SALES_ORDER" ? "GST" : "Sales Tax (GST)")}
                        </span>
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {totalIgst > 0
                            ? `+₹${totalIgst.toFixed(2)}`
                            : totalCgst > 0 || totalSgst > 0
                            ? `+₹${summaryTotals.totalTax.toFixed(2)} (${totalCgst.toFixed(2)} + ${totalSgst.toFixed(2)})`
                            : `+₹${summaryTotals.totalTax.toFixed(2)}`}
                        </span>
                      </div>

                      {slabEntries.length > 0 && (
                        <div
                          data-testid="inline-gst-breakup-box"
                          className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 px-2 py-1.5 text-[10px] space-y-0.5"
                        >
                          <div className="flex items-center justify-between font-bold text-slate-700 dark:text-slate-300">
                            <span>Inline GST Breakup</span>
                            <span className="font-mono text-emerald-700 dark:text-emerald-400">
                              {isEffectiveTaxInclusive ? "TAX=Inc." : "TAX=Exc."}
                            </span>
                          </div>
                          <div className="font-mono text-slate-600 dark:text-slate-400 truncate">
                            {slabEntries.map(([label, amt]) => `${label}: ₹${amt.toFixed(2)}`).join(" | ")}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
                {items.length === 0 && (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">{sourceBillingSelection?.sourceType === "SALES_ORDER" ? "GST" : "Sales Tax (GST)"}</span>
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      +₹{summaryTotals.totalTax.toFixed(2)}
                    </span>
                  </div>
                )}

                {/* Add-ons & Freight */}
                {summaryTotals.totalAddons > 0 && (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Add-ons (Freight/Charges)</span>
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      +₹{summaryTotals.totalAddons.toFixed(2)}
                    </span>
                  </div>
                )}

                {/* Deductions */}
                {summaryTotals.totalDeductions > 0 && (
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Deductions</span>
                    <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                      -₹{summaryTotals.totalDeductions.toFixed(2)}
                    </span>
                  </div>
                )}

                {/* Round Off */}
                <div className="flex items-center justify-between py-1">
                  <span className="text-slate-500 font-medium text-[11px]">Round Off</span>
                  <span className="font-mono text-slate-500 text-[11px]">
                    {summaryTotals.roundOff < 0
                      ? `-₹${Math.abs(summaryTotals.roundOff).toFixed(2)}`
                      : `₹${summaryTotals.roundOff.toFixed(2)}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Net Payable Banner + Quick Exact Cash / Settle Buttons (SMRITI Retail OS UX) */}
            <div className="space-y-2 shrink-0" data-testid="summary-payment-dock">
              <div className={`pt-2 px-2.5 py-2 border-t border-slate-200 dark:border-slate-700/80 rounded-lg flex items-center justify-between ${
                sourceBillingSelection?.sourceType === "SALES_ORDER" ? "bg-slate-900 text-white dark:bg-slate-950" : "bg-blue-50 dark:bg-blue-950/30"
              } ${sourceBillingSelection?.sourceType === "SALES_ORDER" && !showBillSummaryBreakdown ? "xl:min-w-[320px]" : ""}`}>
                <div className="flex flex-col">
                  <span className={`text-sm font-bold ${sourceBillingSelection?.sourceType === "SALES_ORDER" ? "text-white" : "text-blue-600 dark:text-blue-400"}`}>
                    Net Payable
                  </span>
                  <span className={`text-[10px] ${sourceBillingSelection?.sourceType === "SALES_ORDER" ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
                    {headerState.transaction === "Credit" ? "B2B Credit" : "Counter Cash"} ·{" "}
                    {isEffectiveTaxInclusive ? "GST Inc." : "GST Exc."}
                  </span>
                </div>
                <span className={`text-2xl font-black tracking-tight font-mono ${sourceBillingSelection?.sourceType === "SALES_ORDER" ? "text-white" : "text-blue-600 dark:text-blue-400"}`}>
                  ₹{summaryTotals.netAmount.toFixed(2)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleExactCashSettlementRef.current?.()}
                  disabled={isReadOnlyView || items.length === 0}
                  className="px-2 py-2 bg-white hover:bg-emerald-50 dark:bg-slate-800 dark:hover:bg-emerald-950/40 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Exact Cash Quick Settlement (F7)"
                >
                  <Banknote size={14} className="text-emerald-600" />
                  <span>Exact Cash (F7)</span>
                </button>
                <button
                  type="button"
                  onClick={sourceBillingSelection && !isSalesOrderSourceBilling ? handleSaveDraftInvoice : openSettlement}
                  disabled={isReadOnlyView || items.length === 0 || (Boolean(activeDraftId) && Boolean(sourceBillingSelection)) || (isSalesOrderSourceBilling && !sourceBillingSelection?.commitEnabled)}
                  className="px-2 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer shadow-sm hover:shadow disabled:opacity-40 disabled:cursor-not-allowed"
                  title={isSalesOrderSourceBilling
                    ? sourceBillingSelection?.commitEnabled
                      ? isConsolidatedSalesOrderBilling
                        ? "Settle and atomically post one invoice across the selected Sales Orders"
                        : "Settle and atomically post this Sales Order invoice"
                      : "Sales Order posting is disabled by the server rollout setting"
                    : sourceBillingSelection ? "Save source-backed invoice as a draft (no posting)" : "Settle & Save Invoice (F8)"}
                >
                  <Check size={14} />
                  <span>{isSalesOrderSourceBilling
                    ? isConsolidatedSalesOrderBilling ? "Post Consolidated" : "Post Order Bill"
                    : sourceBillingSelection
                    ? activeDraftId ? "Draft Saved" : "Save Draft"
                    : <>Settle &amp; Save (F8)</>}</span>
                </button>
              </div>
            </div>

          </aside>

        </div>

        {/* ZONE E: ACTIVE DRAWER (Opened conditionally when activeFooterDrawer !== 'none') */}
        {activeFooterDrawer !== "none" && (
          <section className="bg-white dark:bg-[#1e293b] border border-slate-200 dark:border-slate-800 rounded-xl p-3 shadow-md shrink-0 animate-in slide-in-from-bottom-2">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200 dark:border-slate-700">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 uppercase tracking-wider">
                {activeFooterDrawer === "transporter" && "🚚 Transporter Details"}
                {activeFooterDrawer === "payment" && "💳 Payment & Settlement Studio"}
                {activeFooterDrawer === "addons" && "➕ Addons & Deductions (Statutory Factors)"}
                {activeFooterDrawer === "remarks" && "📝 Document Remarks"}
              </span>
              <button
                type="button"
                onClick={() => setActiveFooterDrawer("none")}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs font-bold p-1 cursor-pointer"
              >
                ✕ Close Drawer
              </button>
            </div>

            {/* Tab 1: Transporter Details */}
            {activeFooterDrawer === "transporter" && (
              <div className="overflow-x-auto max-h-36">
                <table className="w-full text-left border border-slate-200 dark:border-slate-700 text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-300">
                    <tr>
                      <th className="px-2 py-1 w-10 border-r border-slate-200 dark:border-slate-700 text-center">#</th>
                      <th className="px-2 py-1 w-28 border-r border-slate-200 dark:border-slate-700">Type</th>
                      <th className="px-2 py-1 w-20 border-r border-slate-200 dark:border-slate-700">Code</th>
                      <th className="px-2 py-1 border-r border-slate-200 dark:border-slate-700">Description</th>
                      <th className="px-2 py-1 w-24 border-r border-slate-200 dark:border-slate-700">Rate Type</th>
                      <th className="px-2 py-1 w-24 text-right">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {transporterRows.map((t, idx) => (
                      <tr key={idx} className="border-b border-slate-200 dark:border-slate-700">
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 text-center bg-slate-50 dark:bg-slate-900">{t.sNo}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 font-sans">{t.type}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700">{t.code}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 font-sans">{t.description}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700">{t.rateType}</td>
                        <td className="px-2 py-1 text-right font-bold text-blue-600">
                          <input
                            type="number"
                            value={t.amount || ""}
                            placeholder="0.00"
                            onChange={e => {
                              const val = parseFloat(e.target.value) || 0;
                              setTransporterRows(prev => prev.map((r, i) => i === idx ? { ...r, amount: val } : r));
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs font-bold outline-none"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tab 2: Payment Details */}
            {activeFooterDrawer === "payment" && (
              <div className="p-3 flex flex-col justify-center items-center gap-2 bg-slate-50 dark:bg-slate-900 rounded-lg">
                <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                  Active Transaction Mode: <strong>{headerState.transaction}</strong> · Total Payable: <strong className="font-mono text-blue-600">₹{summaryTotals.netAmount.toFixed(2)}</strong>
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={openSettlement}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                  >
                    Open Multi-Tender Settlement Studio (F8)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExactCashSettlementRef.current?.()}
                    disabled={items.length === 0}
                    className="bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer"
                  >
                    Exact Cash Quick Settlement (F7)
                  </button>
                </div>
              </div>
            )}

            {/* Tab 3: Addons & Deductions */}
            {activeFooterDrawer === "addons" && (
              <div className="overflow-x-auto max-h-40 flex flex-col gap-1.5">
                <div className="flex items-center justify-between pb-1 shrink-0">
                  <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 font-medium">
                    <span>Statutory Section 15 GST Factors</span>
                    {headerState.customer?.priceGroupCode && (
                      <span className="font-mono text-[10px] bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 px-1.5 py-0.2 rounded font-bold">
                        Group: {headerState.customer.priceGroupCode}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDefineFactorsModal(true)}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
                  >
                    <span>Define Factors (Alt+S)</span>
                  </button>
                </div>
                <table className="w-full text-left border border-slate-200 dark:border-slate-700 text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 font-bold text-slate-700 dark:text-slate-300">
                    <tr>
                      <th className="px-2 py-1 w-10 border-r border-slate-200 dark:border-slate-700 text-center">#</th>
                      <th className="px-2 py-1 w-24 border-r border-slate-200 dark:border-slate-700">Type</th>
                      <th className="px-2 py-1 w-20 border-r border-slate-200 dark:border-slate-700">Code</th>
                      <th className="px-2 py-1 border-r border-slate-200 dark:border-slate-700">Description</th>
                      <th className="px-2 py-1 w-28 border-r border-slate-200 dark:border-slate-700 text-center">Timing (GST)</th>
                      <th className="px-2 py-1 w-24 text-right">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono text-xs">
                    {addonRows.map((a, idx) => (
                      <tr key={idx} className="border-b border-slate-200 dark:border-slate-700">
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 text-center bg-slate-50 dark:bg-slate-900">{a.sNo}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700">
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded font-sans ${
                            a.type === "Addon" ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300" : "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                          }`}>
                            {a.type === "Addon" ? "Addon (+)" : "Deduction (-)"}
                          </span>
                        </td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 font-bold">{a.code}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 font-sans">{a.description}</td>
                        <td className="px-2 py-1 border-r border-slate-200 dark:border-slate-700 text-center">
                          <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                            {a.timing === "ABOVE_TAX" ? "Above Tax" : "Below Tax"}
                          </span>
                        </td>
                        <td className="px-2 py-1 text-right font-bold text-blue-600">
                          <input
                            type="number"
                            value={a.amount || ""}
                            placeholder="0.00"
                            onChange={e => {
                              const val = parseFloat(e.target.value) || 0;
                              setAddonRows(prev => prev.map((r, i) => i === idx ? { ...r, amount: val } : r));
                            }}
                            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs font-bold outline-none"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tab 4: Document Remarks */}
            {activeFooterDrawer === "remarks" && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Document Remarks &amp; Shipping Instructions
                </label>
                <input
                  type="text"
                  value={headerState.remarks}
                  onChange={e => setHeaderState({ ...headerState, remarks: e.target.value })}
                  placeholder="e.g. Dispatched via Express logistics, Fragile handling requested"
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg h-8 text-xs px-2.5 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
                />
              </div>
            )}
          </section>
        )}

        {/* ZONE E: COMPACT BILLING ACTION BAR */}
        <div className="bg-white dark:bg-[#131b2e] border border-slate-200 dark:border-slate-800 rounded-xl px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 shadow-xs shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {summaryTotals.itemCount} {summaryTotals.itemCount === 1 ? "item" : "items"} · Net payable ₹{summaryTotals.netAmount.toFixed(2)}
          </span>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5 ml-auto">
            <button
              type="button"
              onClick={handleSuspendInvoice}
              disabled={isReadOnlyView || Boolean(sourceBillingSelection)}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Hold / Park Invoice (F12)"
            >
              <Save size={14} className="text-blue-600" />
              <span>Hold (F12)</span>
            </button>
            <button
              type="button"
              onClick={handleSaveDraftInvoice}
              disabled={isReadOnlyView || items.length === 0 || isConsolidatedSalesOrderBilling || (Boolean(activeDraftId) && Boolean(sourceBillingSelection))}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title={sourceBillingSelection
                ? isConsolidatedSalesOrderBilling
                  ? "Consolidated Sales Order billing must be finalized atomically, not saved as a draft"
                  : activeDraftId ? "Source draft already saved; cancel and re-prepare to create another" : "Save source-backed invoice as a draft (no stock/GL impact)"
                : "Save as Draft Invoice (No stock deduction / No GL impact)"}
            >
              <Edit2 size={14} className="text-indigo-600" />
              <span>{activeDraftId ? "Update Draft" : "Draft"}</span>
            </button>
            <button
              type="button"
              onClick={handleReprintInvoice}
              disabled={!lastCompletedInvoice && items.length === 0}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
              title={lastCompletedInvoice?.invoiceId ? "Print Preview / Reprint (Ctrl+P)" : items.length > 0 ? "Print Draft Tax Invoice Preview (Ctrl+P)" : "Print is unavailable until items are added or bill is saved"}
            >
              <Printer size={14} className="text-blue-600" />
              <span>Print</span>
            </button>
            {lastCompletedInvoice?.invoiceNumber && (
              <button
                type="button"
                onClick={() => {
                  const phone = (lastCompletedInvoice.customerMobile || headerState.customer?.mobile || "").replace(/\D/g, "");
                  const msg = encodeURIComponent(
                    `*SMRITI Retail OS - Tax Invoice*\n` +
                    `Invoice No: ${lastCompletedInvoice.invoiceNumber}\n` +
                    `Date: ${lastCompletedInvoice.date}\n` +
                    `Customer: ${lastCompletedInvoice.customerName}\n` +
                    `Net Amount: ₹${Number(lastCompletedInvoice.total || 0).toFixed(2)}\n\n` +
                    `Thank you for shopping with us!`
                  );
                  const waUrl = phone.length >= 10
                    ? `https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${msg}`
                    : `https://wa.me/?text=${msg}`;
                  window.open(waUrl, "_blank");
                }}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Share Invoice via WhatsApp"
              >
                <Share2 size={14} />
                <span>WhatsApp</span>
              </button>
            )}
            <button
              type="button"
              onClick={sourceBillingSelection && !isSalesOrderSourceBilling ? handleSaveDraftInvoice : openSettlement}
              disabled={isReadOnlyView || items.length === 0 || (Boolean(activeDraftId) && Boolean(sourceBillingSelection)) || (isSalesOrderSourceBilling && !sourceBillingSelection?.commitEnabled)}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-md hover:shadow-lg disabled:opacity-40 disabled:cursor-not-allowed"
              title={isSalesOrderSourceBilling
                ? sourceBillingSelection?.commitEnabled
                  ? isConsolidatedSalesOrderBilling
                    ? "Settle and atomically post one invoice across the selected Sales Orders"
                    : "Settle and atomically post this Sales Order invoice"
                  : "Sales Order posting is disabled by the server rollout setting"
                : sourceBillingSelection ? "Save source-backed invoice as a draft (no posting)" : "Settle & Save Invoice (F8)"}
            >
              <Check size={16} />
              <span>{isSalesOrderSourceBilling
                ? isConsolidatedSalesOrderBilling ? "Settle & Post Consolidated Invoice" : "Settle & Post Sales Order Invoice"
                : sourceBillingSelection
                ? activeDraftId ? "Source Draft Saved" : "Save Source Draft"
                : <>Settle &amp; Save (F8)</>}</span>
            </button>
          </div>
        </div>

      </main>

      {/* Attachments Panel (Collapsible) */}
      {showAttachmentPanel && (
        <div className="bg-surface-container-lowest border-t border-outline-variant px-margin-page py-3">
          <TransactionAttachmentPanel
            documentType="billing"
            documentId={`${headerState.docPrefix}-${headerState.docNo}` || "new-bill"}
            onAttachmentAdded={(att: TransactionAttachment) => {
              onNotification?.("Success", `✓ ${att.fileName} attached`, "success");
            }}
            readOnly={false}
            maxFiles={5}
            allowedExtensions="PDF, Word, Excel, CSV, Images (JPG, PNG, GIF), ZIP"
          />
        </div>
      )}

      {/* MODALS */}

      {showBulkAddItemsModal && (
        <Suspense fallback={null}>
          <BulkAddItemsModal
            isOpen={showBulkAddItemsModal}
            onClose={() => setShowBulkAddItemsModal(false)}
            products={liveProducts}
            salesperson={directEntry.staff}
            onCommitItems={handleBulkItemsImport}
          />
        </Suspense>
      )}

      {showBarcodeCSVImportModal && (
        <Suspense fallback={null}>
          <BarcodeCSVImportModal
            isOpen={showBarcodeCSVImportModal}
            onClose={() => setShowBarcodeCSVImportModal(false)}
            customer={headerState.customer}
            onImportConfirmed={handleBarcodeCSVImport}
          />
        </Suspense>
      )}

      {sourceBillingModalType && headerState.customer && (
        <Suspense fallback={null}>
          <SourceBillingSelectionModal
            key={sourceBillingModalType}
            sourceType={sourceBillingModalType}
            customerId={headerState.customer.id}
            customerName={headerState.customer.name}
            onClose={() => {
              setSourceBillingModalType(null);
              setHeaderState(prev => ({ ...prev, billingSource: "DIRECT" }));
            }}
            onUseSource={usePreparedBillingSource}
          />
        </Suspense>
      )}

      {showOrderRecallModal && (
        <Suspense fallback={null}>
          <OrderRecallModal
            isOpen={showOrderRecallModal}
            onClose={() => setShowOrderRecallModal(false)}
            onRecallOrder={(cust, sel) => { void applyRecalledSalesOrder(cust, sel); }}
          />
        </Suspense>
      )}

      {/* 1. Settlement Modal */}
      <SmritiInvoiceSettlementModal
        isOpen={showSettlementModal}
        billNo={`${headerState.docPrefix}-${headerState.docNo}`}
        billDate={headerState.billDate}
        customer={headerState.customer}
        netAmount={summaryTotals.netAmount}
        transaction={headerState.transaction === "Credit" ? "Credit" : "Cash"}
        defaultPaymentMode={smritiBillingFlags.defaultPayMode}
        activeExchangeCreditNote={activeExchangeCreditNote}
        onCompleteSettlement={handleCompleteSettlement}
        onSuspendBill={handleSuspendInvoice}
        onClose={() => setShowSettlementModal(false)}
      />



      {/* 3. SMRITI F2 Advanced Item Search & Invoicing Browser */}
      {showSmritiItemSearchModal && (
        <Suspense fallback={null}>
          <SmritiF2AdvancedItemSearch
            isOpen={showSmritiItemSearchModal}
            products={liveProducts}
            initialSearchQuery={directEntry.stockNo || directEntry.itemDescription}
            onSelectProduct={(item: SmritiF2SelectedItem) => {
              setDirectEntry({
                ...directEntry,
                stockNo: item.stockNo,
                barcode: item.barcode || item.stockNo,
                itemDescription: item.name,
                rate: String(item.rate || item.mrp || 0)
              });
              setShowSmritiItemSearchModal(false);
              directStockNoRef.current?.focus();
            }}
            onClose={() => setShowSmritiItemSearchModal(false)}
          />
        </Suspense>
      )}

      {/* 3b. SMRITI F6 Promotional Discounts & Sales Schemes Modal */}
      {showF6PromoModal && (
        <Suspense fallback={null}>
          <SmritiF6PromotionalDiscountsModal
            isOpen={showF6PromoModal}
            onClose={() => setShowF6PromoModal(false)}
            items={items}
            subtotal={summaryTotals.salesValue}
            activeMode={smritiSystemParameterService.getNumber("ModeOfSPAppInBilling", 1) === 0 ? "AUTO" : "MANUAL"}
            billLevelPromo={billLevelPromo}
            onApplyPromos={(updatedItems, updatedBillPromo) => {
              if (sourceBillingSelection) {
                onNotification?.("Source Pricing Locked", "Discounts and promotional overrides are not allowed on source-backed invoices.", "error");
                return;
              }
              setItems(updatedItems);
              setIsManualBillPromoOverride(true);
              setBillLevelPromo(updatedBillPromo);
              onNotification?.("Discounts Applied", `Applied ${updatedBillPromo.code} bill discount and updated line item promos.`, "success");
            }}
            onNotification={onNotification}
          />
        </Suspense>
      )}

      {/* 3c. SMRITI Define Sales Promotions Master Modal */}
      {showDefinePromosModal && (
        <Suspense fallback={null}>
          <SmritiDefineSalesPromotionsModal
            isOpen={showDefinePromosModal}
            onClose={() => setShowDefinePromosModal(false)}
            onNotification={onNotification}
          />
        </Suspense>
      )}

      {/* 3d. SMRITI Define Sales Factors & Customer Price Groups Modal */}
      {showDefineFactorsModal && (
        <Suspense fallback={null}>
          <SmritiDefineSalesFactorsModal
            isOpen={showDefineFactorsModal}
            onClose={() => setShowDefineFactorsModal(false)}
            onFactorsUpdated={refreshSalesFactors}
            onNotification={onNotification}
          />
        </Suspense>
      )}

      {/* 4. Recall Suspended Invoices Modal */}
      {showRecallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-surface rounded-lg shadow-2xl w-full max-w-xl border border-outline-variant overflow-hidden flex flex-col">
            <div className="bg-surface-container-lowest px-5 py-3 border-b border-outline-variant flex justify-between items-center">
              <h3 className="font-title-sm text-sm font-bold text-primary flex items-center gap-2">
                <History size={16} className="text-secondary" />
                <span>Held / Suspended Invoices Queue</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowRecallModal(false)}
                className="p-1 hover:bg-surface-container-high rounded text-on-surface-variant"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 max-h-80 overflow-y-auto space-y-3">
              {/* Quick Prefix / Doc No / Customer Filter (Enter recalls top match; F2 inspects) */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    data-field-key="recall-doc-search"
                    value={recallSearchQuery}
                    onChange={(e) => setRecallSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && visibleSuspendedBills.length > 0) {
                        const top = visibleSuspendedBills[0];
                        if (top.sourceType === "PARKED_CART") {
                          e.preventDefault();
                          void handleRecallInvoice(top);
                        }
                      } else if (e.key === "F2" && visibleSuspendedBills.length > 0) {
                        e.preventDefault();
                        e.stopPropagation();
                        const top = visibleSuspendedBills[0];
                        setExpandedHeldBillId(prev => prev === top.id ? null : top.id);
                      }
                    }}
                    placeholder="Filter by Prefix / Slip No / Customer (Enter to recall, F2 to inspect)..."
                    className="w-full h-8 pl-8 pr-3 rounded-lg border border-outline-variant bg-surface-container-low text-xs font-mono outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>
              {suspendedBillsError && (
                <p role="alert" className="mb-2 rounded bg-rose-50 p-2 text-xs text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                  {suspendedBillsError}
                </p>
              )}
              {visibleSuspendedBills.length === 0 ? (
                <p className="text-center py-6 text-xs text-on-surface-variant">No suspended invoices currently on hold.</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {visibleSuspendedBills.map((bill, idx) => (
                    <div
                      key={bill.id}
                      className="bg-surface-container-low border border-outline-variant p-3 rounded flex flex-col hover:bg-secondary-fixed/30 transition"
                    >
                      <div className="flex justify-between items-center">
                        <div>
                          <p className="font-code-md text-xs font-bold text-primary">
                            {bill.header.docPrefix}-{bill.header.docNo}
                          </p>
                          <p className="text-[11px] text-on-surface-variant">
                            {bill.header.customer?.name || "Counter Cash"} • {bill.items.length} items • Held at {bill.date}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-code-md text-xs font-bold text-primary">₹{bill.netAmount.toFixed(2)}</span>
                          <button
                            type="button"
                            onClick={() => setExpandedHeldBillId(prev => prev === bill.id ? null : bill.id)}
                            className="p-1 border border-outline-variant hover:bg-surface-container rounded text-on-surface-variant text-[11px] flex items-center gap-1 font-semibold"
                            title="Inspect items [F2]"
                          >
                            <span>Inspect</span>
                            {expandedHeldBillId === bill.id ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          </button>
                          {bill.sourceType === "PARKED_CART" ? (
                            <button
                              type="button"
                              onClick={() => void handleRecallInvoice(bill)}
                              className="bg-primary hover:bg-primary-container text-on-primary px-3 py-1 rounded text-xs font-bold transition"
                            >
                              Recall
                            </button>
                          ) : (
                            <span className="rounded border border-amber-300 px-2 py-1 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:text-amber-200">
                              Legacy suspended · view only
                            </span>
                          )}
                          {bill.sourceType === "PARKED_CART" && (
                            <button
                              type="button"
                              onClick={() => void handleDiscardSuspendedBill(bill)}
                              className="p-1 border border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 rounded text-[11px] flex items-center transition"
                              title="Discard / Delete Parked Cart"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Nested Document Line Item Inspection */}
                      {expandedHeldBillId === bill.id && (
                        <div className="mt-2 pt-2 border-t border-outline-variant bg-surface-container-lowest/60 rounded p-2">
                          <table className="w-full text-[11px] font-mono">
                            <thead>
                              <tr className="text-on-surface-variant border-b border-outline-variant text-left">
                                <th className="pb-1">Stock No</th>
                                <th className="pb-1">Description</th>
                                <th className="pb-1 text-right">Qty</th>
                                <th className="pb-1 text-right">Rate</th>
                                <th className="pb-1 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {bill.items.map((it, itemIdx) => (
                                <tr key={itemIdx} className="border-b border-outline-variant/30">
                                  <td className="py-0.5 font-bold text-primary">{it.stockNo}</td>
                                  <td className="py-0.5 truncate max-w-[160px]">{it.itemDescription}</td>
                                  <td className="py-0.5 text-right">{it.qty}</td>
                                  <td className="py-0.5 text-right">₹{Number(it.rate).toFixed(2)}</td>
                                  <td className="py-0.5 text-right font-bold">₹{(Number(it.qty) * Number(it.rate)).toFixed(2)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-surface-container-low px-5 py-2.5 border-t border-outline-variant flex justify-end">
              <button
                type="button"
                onClick={() => setShowRecallModal(false)}
                className="bg-surface-container border border-outline-variant px-4 py-1.5 rounded text-xs font-semibold text-primary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Quick Add Customer Modal */}
      {showAddCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-surface rounded-lg shadow-2xl w-full max-w-md border border-outline-variant overflow-hidden flex flex-col">
            <div className="bg-surface-container-lowest px-5 py-3 border-b border-outline-variant flex justify-between items-center">
              <h3 className="font-title-sm text-sm font-bold text-primary flex items-center gap-2">
                <UserPlus size={16} className="text-secondary" />
                <span>Quick Add Customer</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddCustomerModal(false)}
                className="p-1 hover:bg-surface-container-high rounded text-on-surface-variant"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3">
              <div>
                <label className="block font-label-caps text-[11px] text-on-surface-variant mb-1 font-bold uppercase">Customer Name *</label>
                <input
                  type="text"
                  value={newCustName}
                  onChange={e => setNewCustName(e.target.value)}
                  placeholder="e.g. Modern Enterprises Pvt Ltd"
                  className="w-full border border-outline-variant rounded h-8 px-2.5 text-xs bg-surface focus:border-secondary outline-none font-medium"
                />
              </div>

              <div>
                <label className="block font-label-caps text-[11px] text-on-surface-variant mb-1 font-bold uppercase">Mobile Number</label>
                <input
                  type="text"
                  value={newCustMobile}
                  onChange={e => setNewCustMobile(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full border border-outline-variant rounded h-8 px-2.5 text-xs font-code-md bg-surface focus:border-secondary outline-none"
                />
              </div>

              <div>
                <label className="block font-label-caps text-[11px] text-on-surface-variant mb-1 font-bold uppercase">GSTIN / Tax ID</label>
                <input
                  type="text"
                  value={newCustGstin}
                  onChange={e => setNewCustGstin(e.target.value)}
                  placeholder="e.g. 27AAAAA0000A1Z5"
                  className="w-full border border-outline-variant rounded h-8 px-2.5 text-xs font-code-md bg-surface focus:border-secondary outline-none font-bold"
                />
              </div>
            </div>

            <div className="bg-surface-container-low px-5 py-3 border-t border-outline-variant flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddCustomerModal(false)}
                className="bg-surface-container border border-outline-variant px-4 py-1.5 rounded text-xs font-semibold text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateCustomer}
                disabled={!newCustName}
                className="bg-primary hover:bg-primary-container text-on-primary px-5 py-1.5 rounded text-xs font-bold transition disabled:opacity-40"
              >
                Save &amp; Select
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Tax Invoice Print Modal */}
      {showPrintModal && lastCompletedInvoice && (
        <PrintPreviewModal
          isOpen={showPrintModal}
          activeTabId="sales"
          data={{
            companyName: getTenantCompanyContext().companyName,
            companyAddress: getTenantCompanyContext().companyAddress,
            companyGst: getTenantCompanyContext().companyGstin,
            companyPhone: getTenantCompanyContext().companyPhone,
            companyEmail: getTenantCompanyContext().companyEmail,
            logoUrl: getTenantCompanyContext().companyLogoUrl,
            invoiceNo: lastCompletedInvoice.invoiceNumber,
            invoiceNumber: lastCompletedInvoice.invoiceNumber,
            date: lastCompletedInvoice.date,
            customerName: lastCompletedInvoice.customerName,
            customerPhone: lastCompletedInvoice.customerMobile || "",
            customerGst: lastCompletedInvoice.customerGstin || "",
            items: (lastCompletedInvoice.items || []).map((it: any) => ({
              name: it.description || it.name || it.sku,
              qty: it.quantity,
              rate: it.rate,
              mrp: it.mrp,
              hsnCode: it.hsnCode || "",
              gstRate: it.gstRate,
              disc_pct: it.disc_pct,
              discount: it.discount || 0,
              tax: it.tax || 0,
              taxAmount: it.tax || 0,
              taxableValue: (it as any).taxableValue,
              amount: it.amount,
              lineTotal: it.amount,
            })),
            subtotal: lastCompletedInvoice.subtotal,
            discount: lastCompletedInvoice.discount,
            tax: lastCompletedInvoice.tax,
            taxTotal: lastCompletedInvoice.tax,
            roundOff: (lastCompletedInvoice as any).roundOff,
            total: lastCompletedInvoice.total,
            grandTotal: lastCompletedInvoice.total,
            paid: lastCompletedInvoice.totalTendered,
            change: lastCompletedInvoice.changeDue,
            customerAddress: lastCompletedInvoice.billingAddress || "",
            shippingName: lastCompletedInvoice.shippingName || "",
            shippingAddress: lastCompletedInvoice.shippingAddress || "",
            shippingGst: lastCompletedInvoice.shippingGstin || "",
            cashier: headerState.salesStaff || "",
            paymentMethod: lastCompletedInvoice.paymentMode,
            isDraft: Boolean(lastCompletedInvoice.isDraft || lastCompletedInvoice.status === "Draft"),
            status: lastCompletedInvoice.status || (lastCompletedInvoice.isDraft ? "Draft" : "Submitted"),
            terms: lastCompletedInvoice.terms || "",
            notes: lastCompletedInvoice.terms || "",
            isInterstate: lastCompletedInvoice.isInterstate,
            sisCode: headerState.billingStoreCode || headerState.deliveryStoreCode || "",
          }}
          onClose={() => {
            setShowPrintModal(false);
            setTimeout(() => {
              directStockNoRef.current?.focus();
            }, 0);
          }}
        />
      )}

      {/* 7. Commercial Transactions & Audit Browser Modal (F4 / Alt+6) */}
      {showTransactionBrowserModal && (
        <Suspense fallback={null}>
          <InvoicingTransactionBrowserModal
            key={`${transactionBrowserOpenVersion}:${headerState.customer?.isDependant ? headerState.customer.id : "all"}:${transactionBrowserTab}:${transactionBrowserInvoiceStatus || "all"}`}
            isOpen={showTransactionBrowserModal}
            onClose={() => setShowTransactionBrowserModal(false)}
            customerId={headerState.customer?.isDependant ? headerState.customer.id : undefined}
            invoiceStatus={transactionBrowserInvoiceStatus}
            initialTab={transactionBrowserTab}
            onSelectDocument={handleSelectDocumentFromBrowser}
            onPrintPdf={(docId) => void openCanonicalInvoicePrint(docId)}
            onNotification={(title, msg, type) => onNotification?.(title, msg, type === "error" ? "error" : "success")}
          />
        </Suspense>
      )}

      {/* 8. SMRITI Retail OS: Define Bill Prefix Management Studio Modal */}
      {showDefinePrefixModal && (
        <Suspense fallback={null}>
          <SmritiDefineBillPrefixModal
            isOpen={showDefinePrefixModal}
            onClose={() => setShowDefinePrefixModal(false)}
            onSaved={() => {
              const txType = headerState.transaction === "Cash" ? "SALES_CASH" : "SALES_CREDIT";
              void SmritiBillPrefixService.resolveActivePrefix({
                transactionType: txType,
                terminalId: (currentUser as any)?.terminalId || "COMMON",
                branchId: headerState.deliveryLocationId || undefined,
                billType: headerState.billType
              }).then(res => {
                setResolvedPrefixInfo(res);
                setHeaderState(prev => ({
                  ...prev,
                  docPrefix: res.prefix,
                  docNo: res.formattedDocNo
                }));
              });
            }}
            terminalId={(currentUser as any)?.terminalId || "COMMON"}
            companyCode={(currentUser as any)?.companyCode || currentUser?.companyId || "SMRITI"}
          />
        </Suspense>
      )}

      {pendingScanConfirmation && (
        <div className="fixed inset-0 bg-scrim/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="scan-confirmation-title"
            className="bg-surface border border-outline-variant rounded-lg shadow-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-outline-variant flex items-center gap-2">
              <Barcode size={17} className="text-primary" />
              <h3 id="scan-confirmation-title" className="font-bold text-sm text-on-surface">Confirm Scanned Item</h3>
            </div>
            <div className="p-5 space-y-2">
              <p className="text-sm font-semibold text-on-surface">{pendingScanConfirmation.productName}</p>
              <p className="text-xs text-on-surface-variant">Code: {pendingScanConfirmation.identifier}</p>
              <p className="text-xs text-on-surface-variant">Add this item to the invoice grid?</p>
            </div>
            <div className="px-4 py-3 border-t border-outline-variant flex justify-end gap-2">
              <button
                type="button"
                disabled={isResolvingProduct}
                onClick={() => {
                  setPendingScanConfirmation(null);
                  setDirectEntry(prev => ({
                    ...prev,
                    barcode: "",
                    stockNo: "",
                    itemDescription: "",
                    rate: "",
                    qty: "1",
                    discCode: "",
                    discQty: "",
                    discPercent: "",
                    discAmt: "",
                    discEditMode: "PERCENT",
                  }));
                  setSelectedItemProductMeta(null);
                  setShowProductDropdown(false);
                  setTimeout(() => directStockNoRef.current?.focus(), 0);
                }}
                className="px-3 py-1.5 rounded border border-outline-variant text-xs font-semibold text-on-surface hover:bg-surface-container-high disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResolvingProduct}
                onClick={() => {
                  const pending = pendingScanConfirmation;
                  if (!pending) return;
                  void handleCommitDirectEntry(pending.entry).then(added => {
                    if (added) setPendingScanConfirmation(null);
                  });
                }}
                className="px-3 py-1.5 rounded bg-primary text-on-primary text-xs font-bold hover:bg-primary-container disabled:opacity-50"
              >
                {isResolvingProduct ? "Adding…" : "Add to Grid"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. Global Product Resolution: Product Not Found Modal */}
      {productNotFoundState.isOpen && (
        <div className="fixed inset-0 bg-scrim/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-surface border border-outline-variant rounded-lg shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-error/10 border-b border-error/20 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle size={18} className="text-error" />
                <h3 className="font-bold text-sm text-error">⚠ Product Not Found</h3>
              </div>
              <button
                type="button"
                onClick={handleScanAgain}
                className="p-1 hover:bg-error/20 rounded text-error cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-3">
              <div className="bg-surface-container-low border border-outline-variant rounded p-3 text-center">
                <div className="text-[11px] font-label-caps uppercase text-on-surface-variant font-bold">Scanned / Entered Identifier</div>
                <div className="font-code-md font-bold text-base text-primary tracking-wider mt-1">
                  {productNotFoundState.barcode}
                </div>
              </div>

              <div className="text-xs text-on-surface leading-relaxed text-center">
                {productNotFoundState.message || "This product is not registered in Product List. Please add the product to Product List before continuing."}
              </div>
            </div>

            <div className="bg-surface-container-low px-4 py-3 border-t border-outline-variant flex justify-end gap-2">
              <button
                type="button"
                onClick={handleScanAgain}
                className="bg-surface-container border border-outline-variant hover:bg-surface-container-high px-4 py-1.5 rounded text-xs font-semibold text-on-surface transition cursor-pointer"
              >
                Scan Again
              </button>
              {canAddProduct && (
                <button
                  type="button"
                  onClick={handleAddProductFromModal}
                  className="bg-primary hover:bg-primary-container text-on-primary px-4 py-1.5 rounded text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <Plus size={14} />
                  Add Product
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 10. Global Product Resolution: Product Inactive / Quarantined Modal */}
      {productInactiveState.isOpen && (
        <div className="fixed inset-0 bg-scrim/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-surface border border-outline-variant rounded-lg shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-warning/10 border-b border-warning/20 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle size={18} className="text-warning-dark" />
                <h3 className="font-bold text-sm text-warning-dark">⚠ Product Inactive / Under Review</h3>
              </div>
              <button
                type="button"
                onClick={handleScanAgain}
                className="p-1 hover:bg-warning/20 rounded text-warning-dark cursor-pointer"
                title="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-3">
              <div className="bg-surface-container-low border border-outline-variant rounded p-3">
                <div className="text-[11px] font-label-caps uppercase text-on-surface-variant font-bold">Identifier &amp; Product</div>
                <div className="font-code-md font-bold text-sm text-primary mt-1">
                  {productInactiveState.barcode}
                </div>
                {productInactiveState.name && (
                  <div className="text-xs text-on-surface font-medium mt-0.5">
                    {productInactiveState.name}
                  </div>
                )}
              </div>

              <div className="text-xs text-on-surface leading-relaxed">
                {productInactiveState.reason || "This product is marked as inactive or under quarantine review. Transaction lines cannot be created for inactive products."}
              </div>
            </div>

            <div className="bg-surface-container-low px-4 py-3 border-t border-outline-variant flex justify-end gap-2">
              <button
                type="button"
                onClick={handleScanAgain}
                className="bg-primary hover:bg-primary-container text-on-primary px-4 py-1.5 rounded text-xs font-bold transition cursor-pointer"
              >
                Scan Again
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(billingConfirm)}
        title={billingConfirm?.title ?? "Confirm Action"}
        message={billingConfirm?.message ?? ""}
        confirmLabel={billingConfirm?.confirmLabel ?? "Confirm"}
        variant={billingConfirm?.variant ?? "warning"}
        onConfirm={() => {
          void billingConfirm?.onConfirm();
        }}
        onCancel={() => setBillingConfirm(null)}
      />

      {!onOpenHotkeys && (
        <BillingHelpModal
          isOpen={localHelpState.open}
          initialSection={localHelpState.section}
          onClose={() => setLocalHelpState((prev) => ({ ...prev, open: false }))}
        />
      )}

      {/* Track 1D: F9 Live Bill Totals Summary Overlay */}
      {showTotalsSummaryOverlay && (
        <div
          role="dialog"
          aria-label="Live Bill Totals Summary (F9)"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setShowTotalsSummaryOverlay(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-300 bg-white p-5 text-xs text-slate-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2">
              <div>
                <h3 className="text-sm font-bold text-[#00288e]">Bill Totals Summary [F9]</h3>
                <p className="text-[11px] text-slate-500">
                  {headerState.docPrefix}-{headerState.docNo} · {summaryTotals.itemCount} line(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTotalsSummaryOverlay(false)}
                className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                Esc
              </button>
            </div>
            <div className="space-y-1.5 font-mono">
              <div className="flex justify-between">
                <span>Gross Sales Value</span>
                <span>₹{summaryTotals.salesValue.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Item Discounts</span>
                <span>-₹{summaryTotals.itemDiscount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>Bill Discount</span>
                <span>-₹{summaryTotals.billDiscount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>GST / Tax Total</span>
                <span>+₹{summaryTotals.totalTax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Round Off</span>
                <span>{summaryTotals.roundOff < 0 ? `-₹${Math.abs(summaryTotals.roundOff).toFixed(2)}` : `₹${summaryTotals.roundOff.toFixed(2)}`}</span>
              </div>
              <div className="mt-2 flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-[#00288e]">
                <span>NET PAYABLE</span>
                <span>₹{summaryTotals.netAmount.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Track 1D: Alt+H POS Hotkeys Guide */}
      {showLocalHotkeysDlg && (
        <SmritiProPosHotkeysDlg onClose={() => setShowLocalHotkeysDlg(false)} />
      )}
    </div>
  );
};

export default BillingTerm;
