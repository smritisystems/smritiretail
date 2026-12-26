/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.19
 * Created      : 2026-08-24
 * Modified     : 2026-11-03
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * Classification: Distributor Tax Invoice Workspace with Unified Body Portal Print Studio
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { TaxHeaderBar } from "./components/TaxHeaderBar.tsx";
import { TaxInvoiceDoc } from "./components/TaxInvoiceDoc.tsx";
import { TaxInvoiceItemGrid } from "./components/TaxInvoiceItemGrid.tsx";
import { TaxFooterTabs } from "./components/TaxFooterTabs.tsx";
import { TaxStatusBar } from "./components/TaxStatusBar.tsx";
import { TaxInvoiceDocumentState, TaxInvoiceItemRow } from "./types.ts";
import { apiFetchV1, getTenantCompanyContext } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import {
  buildDispatchFromPayload,
  fetchActiveDispatchWarehouses,
  pickDefaultDispatchWarehouse,
  type DispatchWarehouseOption,
} from "../../utils/dispatchWarehouse.ts";
import { getCustomers, refreshCustomerCache } from "../../services/customerStore.ts";
import { ExportColumnDefinition } from "../export/types.ts";
import { X, Search, Zap, CheckCircle2, AlertCircle, Printer, FileText } from "lucide-react";
import { UniversalInvoiceQr } from "../common/UniversalInvoiceQr.tsx";
import { useF2Screen } from "../../context/F2DispatcherContext.tsx";
import type { LookupResult } from "../../context/F2DispatcherContext.tsx";

export interface SmritiDistributorTaxInvoiceWorkspaceProps {
  initialInvoiceId?: string;
  onExit?: () => void;
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info" | "warning") => void;
  currentUser?: { role: string; name: string } | null;
}

export const deriveCustomerInvoiceDefaults = (
  customer: any | null,
  gstRegistrations: any[] = [],
  deliveryLocations: any[] = [],
  sellerStateCode: string = "27"
) => {
  const primaryReg = gstRegistrations.find((reg: any) => reg.is_primary) || gstRegistrations[0] || null;
  const defaultDelivery = deliveryLocations.find((loc: any) => loc.is_default) || deliveryLocations[0] || null;
  const customerGstin = customer?.gstNumber || customer?.gstin || primaryReg?.gstin || "";
  const placeOfSupplyCode = defaultDelivery?.state_code || primaryReg?.state_code || sellerStateCode;

  const hasCustomerProfile = !!customer && (
    !!customer.id ||
    !!customer.name ||
    !!customer.gstNumber ||
    !!customer.gstin ||
    !!customer.customerGroupId ||
    Number(customer.creditLimit ?? customer.credit_limit ?? 0) > 0
  );

  const isInterstate = hasCustomerProfile
    ? (placeOfSupplyCode !== sellerStateCode || (primaryReg && defaultDelivery && primaryReg.state_code && defaultDelivery.state_code && primaryReg.state_code !== defaultDelivery.state_code))
    : false;

  const transactionMode = isInterstate ? "Interstate Sale" : "Tax Invoice";

  return {
    billType: "Tax Invoice" as const,
    transactionMode,
    customerGstin,
    placeOfSupplyCode,
  };
};

const DEFAULT_DOC_STATE: TaxInvoiceDocumentState = {
  billType: "Tax Invoice",
  transactionMode: "Tax Invoice",
  docPrefix: "D1DS13",
  docNo: "1",
  docDate: new Date().toISOString().split("T")[0],
  customerId: "",
  customerCode: "",
  customerName: "",
  customerGstin: "",
  customerMobile: "",
  customerAddress: "",
  salesStaff: "EMP001 - Jawahar Mallah",
  items: [],
  transporterDetails: [],
  paymentDetails: [],
  addonsAndDeductions: [],
  documentRemarks: "",
  // Canonical Physical Origin / Dispatch From (Configured Depot)
  dispatchFromLocationId: "",
  dispatchFromName: "",
  dispatchFromAddress: "",
  dispatchFromSnapshot: null,
};

export const calculateTaxInvoiceMetrics = (
  items: TaxInvoiceItemRow[],
  addonsAndDeductions: TaxInvoiceDocumentState["addonsAndDeductions"]
) => {
  const totalQty = items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
  const salesValue = items.reduce((sum, item) => sum + (Number(item.rate) || 0) * (Number(item.qty) || 0), 0);
  const itemDiscount = items.reduce((sum, item) => {
    const lineValue = (Number(item.rate) || 0) * (Number(item.qty) || 0);
    return sum + (Number(item.discAmt) || (lineValue * (Number(item.discPercent) || 0)) / 100);
  }, 0);
  const totalTax = items.reduce((sum, item) => {
    const lineValue = (Number(item.rate) || 0) * (Number(item.qty) || 0);
    const lineDiscount = Number(item.discAmt) || (lineValue * (Number(item.discPercent) || 0)) / 100;
    return sum + (Math.max(0, lineValue - lineDiscount) * (Number(item.gstRate) || 18)) / 100;
  }, 0);
  const totalAddons = addonsAndDeductions.filter((entry) => entry.type === "Addon")
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
  const totalDeductions = addonsAndDeductions.filter((entry) => entry.type === "Deduction")
    .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);

  return {
    itemCount: items.length,
    totalQty,
    salesValue,
    itemDiscount,
    billDiscount: 0,
    totalTax,
    totalAddons,
    totalDeductions,
    netAmount: Math.max(0, salesValue - itemDiscount + totalTax + totalAddons - totalDeductions),
    grandTotal: Math.max(0, salesValue - itemDiscount + totalTax + totalAddons - totalDeductions),
  };
};

export const openCanonicalInvoicePrint = async (
  invoiceId: string,
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info" | "warning") => void,
  customApiFetch = apiFetchV1
) => {
  const printWindow = typeof window !== "undefined" && window.open ? window.open("", "_blank") : null;
  try {
    const pdf = await customApiFetch<Blob>(`/sales/invoices/${invoiceId}/pdf`);
    const pdfUrl = typeof URL !== "undefined" && URL.createObjectURL ? URL.createObjectURL(pdf) : `blob:mock-pdf-${invoiceId}`;
    if (!printWindow) {
      if (typeof URL !== "undefined" && URL.revokeObjectURL) {
        URL.revokeObjectURL(pdfUrl);
      }
      throw new Error("The print window was blocked. Please allow pop-ups and retry.");
    }
    printWindow.location.href = pdfUrl;
    if (typeof window !== "undefined" && typeof URL !== "undefined" && URL.revokeObjectURL) {
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 60_000);
    }
    return { success: true, pdfUrl, printWindow };
  } catch (error: any) {
    printWindow?.close();
    onNotification?.("Print Error", error?.message || "Unable to render the canonical tax invoice PDF.", "error");
    throw error;
  }
};

export const normalizeCustomerCatalogEntry = (customer: any) => {
  if (!customer || typeof customer !== "object") {
    return null;
  }

  const id = String(
    customer.id ?? customer.customer_id ?? customer.customerId ?? customer.code ?? customer.customer_code ?? customer.mobile ?? `customer-${Math.random().toString(36).slice(2)}`
  );

  return {
    id,
    code: String(customer.code ?? customer.customer_code ?? customer.customerCode ?? ""),
    name: String(customer.name ?? customer.customer_name ?? customer.company_name ?? "Walk-in Customer"),
    mobile: String(customer.mobile ?? customer.phone ?? customer.contact_no ?? ""),
    gstin: String(customer.gstin ?? customer.gst_number ?? customer.gstNumber ?? customer.gstin_number ?? ""),
    gstNumber: String(customer.gstNumber ?? customer.gst_number ?? customer.gstin ?? customer.gstin_number ?? ""),
    customerGroupId: String(customer.customer_group_id ?? customer.customerGroupId ?? customer.group_id ?? ""),
    status: customer.status ?? "Active",
    email: customer.email ?? "",
    address: customer.address ?? customer.billing_address ?? customer.customer_address ?? "",
    city: customer.city ?? "",
    ...customer,
  };
};

export const DistTaxInvoice: React.FC<SmritiDistributorTaxInvoiceWorkspaceProps> = ({
  initialInvoiceId,
  onExit,
  onNotification,
  currentUser,
}) => {
  const [docState, setDocState] = useState<TaxInvoiceDocumentState>(DEFAULT_DOC_STATE);
  const [isSaving, setIsSaving] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  const tenantContext = useMemo(() => {
    if (typeof window !== "undefined") {
      return getTenantCompanyContext();
    }
    return { companyName: "", companyAddress: "", companyGstin: "" };
  }, []);

  // Modals & Auxiliary View states
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [isNewCustomerModalOpen, setIsNewCustomerModalOpen] = useState(false);
  const [isSkuModalOpen, setIsSkuModalOpen] = useState(false);
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false);
  const [activeAuxTab, setActiveAuxTab] = useState<"items" | "transporter" | "remarks" | "addons">("items");

  // Search state
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [newCustomerDraft, setNewCustomerDraft] = useState({ name: "", mobile: "", gstNumber: "" });
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [skuSearchQuery, setSkuSearchQuery] = useState("");
  const [customersList, setCustomersList] = useState<any[]>([]);

  // Corporate B2B Multi-State GST, Billing & Delivery Location State
  const [customerGstRegistrations, setCustomerGstRegistrations] = useState<any[]>([]);
  const [customerDeliveryLocations, setCustomerDeliveryLocations] = useState<any[]>([]);
  const [customerBillingLocations, setCustomerBillingLocations] = useState<any[]>([]);
  const [isLoadingB2BData, setIsLoadingB2BData] = useState<boolean>(false);
  const [dispatchWarehouses, setDispatchWarehouses] = useState<DispatchWarehouseOption[]>([]);

  useEffect(() => {
    let active = true;
    fetchActiveDispatchWarehouses().then((warehouses) => {
      if (!active) return;
      setDispatchWarehouses(warehouses);
      const defaultWh = pickDefaultDispatchWarehouse(warehouses);
      if (defaultWh) {
        const built = buildDispatchFromPayload(defaultWh, tenantContext);
        setDocState((prev) =>
          prev.dispatchFromLocationId
            ? prev
            : {
                ...prev,
                dispatchFromLocationId: built.locationId,
                dispatchFromName: built.locationName,
                dispatchFromAddress: built.formattedAddress,
                dispatchFromSnapshot: built.snapshot,
              }
        );
      }
    });
    return () => {
      active = false;
    };
  }, [tenantContext]);

  // Load customer directory from the live CRM cache/backend, never from the legacy sample fallback.
  const loadCustomers = useCallback(async () => {
    try {
      await refreshCustomerCache();
    } catch (err) {
      console.warn("Customer cache refresh failed in invoice workspace:", err);
    }

    try {
      const cached = getCustomers();
      const res = await apiFetchV1("/crm/customers");
      const sourceList = Array.isArray(res) ? res : res?.items || res?.data || [];
      const normalized = sourceList.length > 0
        ? sourceList.map(normalizeCustomerCatalogEntry).filter(Boolean)
        : cached.map(normalizeCustomerCatalogEntry).filter(Boolean);

      setCustomersList(normalized);
    } catch {
      const cached = getCustomers();
      setCustomersList(cached.map(normalizeCustomerCatalogEntry).filter(Boolean));
    }
  }, []);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  // Fetch Customer B2B Corporate Multi-State GST & Locations (Full parity with BillingTerm)
  const fetchCustomerB2BData = useCallback(async (customerId: string) => {
    if (!customerId || customerId === "CUST-WALKIN") {
      setCustomerGstRegistrations([]);
      setCustomerDeliveryLocations([]);
      setCustomerBillingLocations([]);
      return;
    }
    setIsLoadingB2BData(true);
    try {
      const [regsRes, locsRes, blocRes] = await Promise.all([
        apiFetchV1(`/crm/customers/${customerId}/gst-registrations`).catch(() => []),
        apiFetchV1(`/crm/customers/${customerId}/delivery-locations`).catch(() => []),
        apiFetchV1(`/crm/customers/${customerId}/billing-locations`).catch(() => []),
      ]);

      const regs = Array.isArray(regsRes) ? regsRes : regsRes?.items || [];
      const locs = Array.isArray(locsRes) ? locsRes : locsRes?.items || [];
      const blocs = Array.isArray(blocRes) ? blocRes : blocRes?.items || [];

      setCustomerGstRegistrations(regs);
      setCustomerDeliveryLocations(locs);
      setCustomerBillingLocations(blocs);

      const primaryReg = regs.find((r: any) => r.is_primary) || (regs.length > 0 ? regs[0] : null);
      const defaultBloc = blocs.find((b: any) => b.is_default) || (blocs.length > 0 ? blocs[0] : null);
      const defaultDelLoc = locs.find((l: any) => l.is_default) || (locs.length > 0 ? locs[0] : null);

      const delSnapshot = defaultDelLoc ? {
        id: defaultDelLoc.id,
        store_code: defaultDelLoc.store_code,
        location_name: defaultDelLoc.location_name,
        address_line1: defaultDelLoc.address_line1,
        address_line2: defaultDelLoc.address_line2,
        city: defaultDelLoc.city,
        state_code: defaultDelLoc.state_code,
        state_name: defaultDelLoc.state_name || defaultDelLoc.state,
        pin_code: defaultDelLoc.pin_code || defaultDelLoc.pincode,
        delivery_gstin: defaultDelLoc.delivery_gstin || defaultDelLoc.gstin,
        contact_person: defaultDelLoc.contact_person,
        contact_phone: defaultDelLoc.contact_phone || defaultDelLoc.phone,
      } : null;

      const derivedDefaults = deriveCustomerInvoiceDefaults({
        id: customerId,
        gstNumber: primaryReg?.gstin || "",
        gstin: primaryReg?.gstin || "",
        customerGroupId: "CG-Corporate",
      }, regs, locs);

      setDocState((prev) => ({
        ...prev,
        billType: derivedDefaults.billType,
        transactionMode: derivedDefaults.transactionMode as TaxInvoiceDocumentState["transactionMode"],
        billedPartyGstinId: primaryReg?.id || prev.billedPartyGstinId || null,
        customerGstin: primaryReg?.gstin || prev.customerGstin,
        billingLocationId: defaultBloc?.id || prev.billingLocationId || null,
        billingStoreCode: defaultBloc?.billing_store_code || defaultBloc?.store_code || prev.billingStoreCode || null,
        billingAddress: defaultBloc ? [defaultBloc.address_line1, defaultBloc.city, defaultBloc.state].filter(Boolean).join(", ") : prev.billingAddress,
        deliveryLocationId: defaultDelLoc?.id || prev.deliveryLocationId || null,
        deliveryStoreCode: defaultDelLoc?.store_code || prev.deliveryStoreCode || null,
        deliveryGstin: defaultDelLoc?.delivery_gstin || defaultDelLoc?.gstin || prev.deliveryGstin || null,
        deliveryLocationSnapshot: delSnapshot || prev.deliveryLocationSnapshot || null,
        shippingAddress: defaultDelLoc ? [defaultDelLoc.address_line1, defaultDelLoc.city, defaultDelLoc.state_name || defaultDelLoc.state].filter(Boolean).join(", ") : prev.shippingAddress,
        placeOfSupplyCode: defaultDelLoc?.state_code || primaryReg?.state_code || derivedDefaults.placeOfSupplyCode || prev.placeOfSupplyCode || (prev.transactionMode === "Interstate Sale" ? "18" : "27"),
      }));
    } catch (err) {
      console.error("Error fetching customer B2B corporate locations:", err);
    } finally {
      setIsLoadingB2BData(false);
    }
  }, []);

  // Lookup product via API
  const handleLookupProduct = useCallback(async (term: string): Promise<any | null> => {
    try {
      const barcodeResult = await apiFetchV1("/search/barcode-scan", {
        method: "POST",
        body: JSON.stringify({ barcode: term }),
      });
      if (barcodeResult?.found) {
        return {
          ...barcodeResult,
          code: barcodeResult.sku || barcodeResult.item_code || term,
          name: barcodeResult.item_name,
          price: Number(barcodeResult.selling_price || barcodeResult.mrp || 0),
          mrp: Number(barcodeResult.mrp || barcodeResult.selling_price || 0),
          gst_percentage: Number(barcodeResult.tax_rate || 18),
          hsn_code: barcodeResult.hsn_sac,
          stock: barcodeResult.current_stock,
        };
      }

      try {
        const resolved = await apiFetchV1<any>(`/universal/items/resolve?query=${encodeURIComponent(term)}`);
        if (resolved && (resolved.item_id || resolved.variant_id)) {
          return {
            id: resolved.item_id || resolved.variant_id,
            code: resolved.item_code || resolved.variant_sku || term,
            name: resolved.item_name,
            price: Number(resolved.selling_price || resolved.mrp || 0),
            mrp: Number(resolved.mrp || resolved.selling_price || 0),
            gst_percentage: Number(resolved.tax_rate || 18),
            hsn_code: resolved.hsn_code,
            stock: resolved.physical_on_hand || 0,
          };
        }
      } catch {
        // Fall back to /universal/items or legacy /products
      }

      try {
        const res = await apiFetchV1<any>(`/universal/items?query=${encodeURIComponent(term)}&limit=5`);
        const items = Array.isArray(res) ? res : res?.items || res?.data || [];
        if (items.length > 0) {
          const item = items[0];
          return {
            id: item.id || term,
            code: item.item_code || item.code || term,
            name: item.item_name || item.name,
            price: Number(item.selling_price || item.mrp || 0),
            mrp: Number(item.mrp || item.selling_price || 0),
            gst_percentage: Number(item.tax_rate || 18),
            hsn_code: item.hsn_code,
            stock: item.stock_quantity || 0,
          };
        }
      } catch {
        const res = await apiFetchV1(`/products?search=${encodeURIComponent(term)}`);
        const items = Array.isArray(res) ? res : res?.items || res?.products || [];
        if (items.length > 0) {
          return items[0];
        }
      }
    } catch {
      // Ignore network errors in lookup
    }
    return null;
  }, []);

  // Update doc state partials
  const handleDocChange = (updates: Partial<TaxInvoiceDocumentState>) => {
    setDocState((prev) => ({ ...prev, ...updates }));
  };

  // Add Item to grid
  const handleAddItem = (item: Omit<TaxInvoiceItemRow, "sNo" | "id">) => {
    setDocState((prev) => {
      const newRow: TaxInvoiceItemRow = {
        ...item,
        id: `ROW-${Date.now()}-${prev.items.length + 1}`,
        sNo: prev.items.length + 1,
      };
      return {
        ...prev,
        items: [...prev.items, newRow],
      };
    });
  };

  // Update Item in grid
  const handleUpdateItem = (index: number, updates: Partial<TaxInvoiceItemRow>) => {
    setDocState((prev) => {
      const nextItems = [...prev.items];
      if (nextItems[index]) {
        nextItems[index] = { ...nextItems[index], ...updates };
      }
      return { ...prev, items: nextItems };
    });
  };

  // Delete Item from grid
  const handleDeleteItem = (index: number) => {
    setDocState((prev) => {
      const filtered = prev.items.filter((_, i) => i !== index);
      const renumbered = filtered.map((it, i) => ({ ...it, sNo: i + 1 }));
      return { ...prev, items: renumbered };
    });
  };

  const metrics = useMemo(
    () => calculateTaxInvoiceMetrics(docState.items, docState.addonsAndDeductions),
    [docState.items, docState.addonsAndDeductions]
  );

  // Customer selection
  const handleSelectCustomer = (cust: any) => {
    const derivedDefaults = deriveCustomerInvoiceDefaults(cust, customerGstRegistrations, customerDeliveryLocations);

    setDocState((prev) => ({
      ...prev,
      billType: derivedDefaults.billType,
      transactionMode: derivedDefaults.transactionMode as TaxInvoiceDocumentState["transactionMode"],
      customerId: cust.id,
      customerCode: cust.code || cust.id,
      customerName: cust.name,
      customerGstin: cust.gstin || cust.gstNumber || derivedDefaults.customerGstin || "",
      customerMobile: cust.mobile || "",
      customerAddress: cust.address || cust.city || "",
      placeOfSupplyCode: derivedDefaults.placeOfSupplyCode || prev.placeOfSupplyCode || "27",
    }));
    setIsCustomerModalOpen(false);
    onNotification?.("Customer Attached", `Selected ${cust.name} for this invoice. Loading location accounts...`, "info");
    void fetchCustomerB2BData(cust.id);
  };

  const handleCreateCustomer = async () => {
    const name = newCustomerDraft.name.trim();
    if (!name) {
      onNotification?.("Customer Name Required", "Enter a customer name before creating the account.", "error");
      return;
    }

    setIsCreatingCustomer(true);
    try {
      const created = await apiFetchV1<any>("/crm/customers", {
        method: "POST",
        body: JSON.stringify({
          name,
          mobile: newCustomerDraft.mobile.trim() || undefined,
          gst_number: newCustomerDraft.gstNumber.trim() || undefined,
          customer_group_id: "CG-Retail",
          status: "Active",
          tags: ["Retail"],
        }),
      });
      const customer = normalizeCustomerCatalogEntry(created);
      if (!customer?.id) throw new Error("The customer was created without an identifier.");
      setCustomersList((prev) => [customer, ...prev.filter((entry) => entry.id !== customer.id)]);
      setNewCustomerDraft({ name: "", mobile: "", gstNumber: "" });
      setIsNewCustomerModalOpen(false);
      handleSelectCustomer(customer);
      onNotification?.("Customer Created", `${customer.name} is ready for this invoice.`, "success");
    } catch (error: any) {
      onNotification?.("Customer Creation Failed", error?.message || "Unable to create the customer account.", "error");
    } finally {
      setIsCreatingCustomer(false);
    }
  };

  // Save invoice
  const handleSaveInvoice = async () => {
    if (!docState.customerName.trim()) {
      onNotification?.("Customer Required", "Please select or enter a Customer before saving.", "error");
      return;
    }
    if (docState.items.length === 0) {
      onNotification?.("No Items Entered", "Please add at least one line item before saving.", "error");
      return;
    }

    setIsSaving(true);
    try {
      // Disambiguate credit mode: payment mode is CREDIT only if payment details specify Credit, NOT because it is Interstate
      const isCreditTx = docState.billType === "Credit Note"
        ? false
        : docState.paymentDetails.some(p => (p.mode || "").toUpperCase() === "CREDIT");
      const totalTendered = docState.paymentDetails.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);

      const payload: any = {
        // Canonical Document Numbering: pass undefined to let backend allocate canonical sequence
        invoice_no: undefined,
        bill_type: docState.billType,
        transaction_mode: docState.transactionMode,
        is_interstate: docState.transactionMode === "Interstate Sale",
        customer_id: docState.customerId || "CUST-WALKIN",
        customer_name: docState.customerName,
        customer_gstin: docState.customerGstin,
        payment_mode: isCreditTx ? "CREDIT" : (docState.paymentDetails[0]?.mode?.toUpperCase() || "CASH"),
        paid_amount: isCreditTx ? 0 : totalTendered,
        balance_amount: isCreditTx ? metrics.netAmount : Math.max(0, metrics.netAmount - totalTendered),
        salesperson_name: docState.salesStaff,
        // Enterprise B2B Distributor Location & Statutory Fields (Full parity with BillingTerm)
        billing_location_id: docState.billingLocationId || null,
        billing_store_code: docState.billingStoreCode || null,
        billing_address: docState.billingAddress || docState.customerAddress || null,
        delivery_location_id: docState.deliveryLocationId || null,
        delivery_store_code: docState.deliveryStoreCode || null,
        delivery_gstin: docState.deliveryGstin || null,
        delivery_location_snapshot: docState.deliveryLocationSnapshot || null,
        shipping_address: docState.shippingAddress || null,
        billed_party_gstin_id: docState.billedPartyGstinId || null,
        dispatch_from_location_id: docState.dispatchFromLocationId || undefined,
        warehouse_id: docState.dispatchFromLocationId || undefined,
        dispatch_from_snapshot: docState.dispatchFromSnapshot || undefined,
        place_of_supply_code: docState.placeOfSupplyCode || null,
        po_reference: docState.poReference || null,
        items: docState.items.map((it) => ({
          code: it.stockNo,
          name: it.itemDescription,
          price: it.rate,
          mrp: it.mrp,
          quantity: it.qty,
          disc_pct: it.discPercent,
          taxable_value: Math.max(0, (Number(it.rate) || 0) * (Number(it.qty) || 0) - (Number(it.discAmt) || 0)),
          tax_amount: Math.max(0, (Number(it.rate) || 0) * (Number(it.qty) || 0) - (Number(it.discAmt) || 0)) * (Number(it.gstRate) || 18) / 100,
          total_amount: Math.max(0, (Number(it.rate) || 0) * (Number(it.qty) || 0) - (Number(it.discAmt) || 0)) * (1 + (Number(it.gstRate) || 18) / 100),
          hsn_code: it.hsnCode,
          gst_rate: it.gstRate,
          line_no: it.sNo,
        })),
        sales_value: metrics.salesValue,
        discount_value: metrics.itemDiscount,
        tax_value: metrics.totalTax,
        net_amount: metrics.netAmount,
        grand_total: metrics.netAmount,
        rule_snapshots: {
          transaction_type: docState.transactionMode,
          // Canonical payment snapshot naming matching BillingTerm contract
          payments: docState.paymentDetails.map((p) => ({
            mode: p.mode,
            amount: p.amount,
            reference_no: p.referenceNo,
            bank_name: p.bankName,
          })),
          transporter_details: docState.transporterDetails,
          addons_and_deductions: docState.addonsAndDeductions,
        },
        remarks: docState.documentRemarks,
        status: "Submitted",
      };

      const saved = await apiFetchV1<any>("/sales/invoices", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      const allocatedNumber = saved?.invoice_no || `${docState.docPrefix}-${docState.docNo}`;

      // Canonical PDF Generation & Print
      if (saved?.id) {
        void openCanonicalInvoicePrint(saved.id, onNotification).catch(() => {});
      }

      onNotification?.(
        "Tax Invoice Generated",
        `Successfully generated and committed Tax Invoice #${allocatedNumber} for ₹${metrics.netAmount.toFixed(2)}.`,
        "success"
      );

      // Advance doc number and reset line items
      setDocState((prev) => ({
        ...prev,
        docNo: String(Number(prev.docNo) + 1),
        items: [],
      }));
      setIsSettlementModalOpen(false);
    } catch (err: any) {
      console.error("[DistTaxInvoice] Failed to save invoice:", err);
      onNotification?.("Save Error", toFriendlyError(err, "We couldn't save the tax invoice. Please try again."), "error");
    } finally {
      setIsSaving(false);
    }
  };

  // Keyboard shortcut listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isPrintModalOpen) {
          setIsPrintModalOpen(false);
          return;
        }
        if (isSkuModalOpen) setIsSkuModalOpen(false);
        else if (isSettlementModalOpen) setIsSettlementModalOpen(false);
        else if (isCustomerModalOpen) setIsCustomerModalOpen(false);
        else if (onExit) onExit();
      } else if (e.key === "F11") {
        e.preventDefault();
        setIsSkuModalOpen((prev) => !prev);
      } else if (e.key === "F8" || e.key === "F7") {
        e.preventDefault();
        setIsSettlementModalOpen((prev) => !prev);
      } else if (e.ctrlKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        handleSaveInvoice();
      } else if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P"))) {
        e.preventDefault();
        if (isPrintModalOpen) {
          window.print();
        } else {
          setIsPrintModalOpen(true);
        }
      } else if (e.ctrlKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        setDocState((prev) => ({
          ...DEFAULT_DOC_STATE,
          docNo: String(Number(prev.docNo) + 1),
        }));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPrintModalOpen, isCustomerModalOpen, isSkuModalOpen, isSettlementModalOpen, onExit, handleSaveInvoice]);

  // ─── F2 Universal Lookup Architecture v2 — Screen Registration ──
  useF2Screen({
    screenId: "DistTaxInvoice",
    defaultEntity: "general",
    adapter: (result: LookupResult) => {
      if (result.entity === "customer") {
        setDocState((prev) => ({
          ...prev,
          customerCode: (result.record?.customer_code as string) || result.returnValue || prev.customerCode,
          customerName: result.displayValue || (result.record?.name as string) || prev.customerName,
        }));
        setIsCustomerModalOpen(false);
      } else if (result.entity === "variant" || result.entity === "item" || result.entity === "item_barcode") {
        const sellingPrice = Number(result.record?.selling_price || result.record?.mrp || 0);
        const mrp = Number(result.record?.mrp || sellingPrice || 0);
        const mrpDiscountAmount = Math.max(0, mrp - sellingPrice);
        handleAddItem({
          stockNo:         (result.record?.stock_no as string) || result.returnValue || "",
          barcode:         (result.record?.barcode as string) || "",
          itemDescription: result.displayValue || (result.record?.name as string) || "Item",
          qty:             1,
          rate:            sellingPrice,
          mrp,
          mrpDiscountPercent: mrp > 0 ? (mrpDiscountAmount / mrp) * 100 : 0,
          mrpDiscountAmt: mrpDiscountAmount,
          value:           0,
          discCode:        "",
          discQty:         0,
          discPercent:     0,
          discAmt:         0,
          total:           0,
          salesStaff:      "",
          gstRate:         (result.record?.tax_percent as number) || 18,
        });
      }
    }
  });

  // Export Columns definition
  const exportColumns: ExportColumnDefinition[] = useMemo(
    () => [
      { key: "sNo", label: "S.No", width: 8, align: "center", datatype: "number" },
      { key: "stockNo", label: "Stock No", width: 16, align: "left", datatype: "text" },
      { key: "itemDescription", label: "Item Description", width: 28, align: "left", datatype: "text" },
      { key: "rate", label: "Rate (₹)", width: 12, align: "right", datatype: "currency" },
      { key: "qty", label: "Qty", width: 10, align: "right", datatype: "number" },
      { key: "value", label: "Value (₹)", width: 14, align: "right", datatype: "currency" },
      { key: "discCode", label: "Disc Code", width: 12, align: "center", datatype: "text" },
      { key: "discAmt", label: "Disc Amt (₹)", width: 12, align: "right", datatype: "currency" },
      { key: "total", label: "Total (₹)", width: 16, align: "right", datatype: "currency" },
      { key: "salesStaff", label: "Sales Staff", width: 18, align: "left", datatype: "text" },
    ],
    []
  );

  const filteredCustomers = useMemo(() => {
    if (!customerSearchQuery.trim()) return customersList;
    const q = customerSearchQuery.toLowerCase();
    return customersList.filter(
      (c) =>
        c.name?.toLowerCase().includes(q) ||
        c.code?.toLowerCase().includes(q) ||
        c.mobile?.includes(q) ||
        c.gstin?.toLowerCase().includes(q)
    );
  }, [customerSearchQuery, customersList]);

  // Sample Product Catalog for F11 SKU Modal
  const catalogProducts = useMemo(() => [
    { sku: "SKU-8849201", name: "Raymond Premium Wool Suiting Fabric 1.2m", category: "Fabrics / Formal", stock: "42 m", mrp: 1699, rate: 1450, tax: 18 },
    { sku: "SKU-3301944", name: "Raymond Tailored Collar Stiffener Pack", category: "Accessories", stock: "120 pcs", mrp: 820, rate: 750, tax: 18 },
    { sku: "SKU-9920152", name: "Park Avenue Executive Pure Cotton Shirt 40", category: "Apparel / Ready-Made", stock: "18 pcs", mrp: 2199, rate: 1899, tax: 12 },
    { sku: "SKU-5521098", name: "Siyaram Men Poly-Viscose Trouser Blend", category: "Fabrics / Bottom", stock: "65 m", mrp: 950, rate: 799, tax: 18 },
    { sku: "SKU-1104823", name: "Arrow Formal Slim Fit Blazer Navy 42", category: "Apparel / Formal", stock: "8 pcs", mrp: 5999, rate: 4999, tax: 12 },
  ], []);

  const filteredCatalog = useMemo(() => {
    if (!skuSearchQuery.trim()) return catalogProducts;
    const q = skuSearchQuery.toLowerCase();
    return catalogProducts.filter((p) =>
      p.sku.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  }, [skuSearchQuery, catalogProducts]);

  return (
    <div className="bg-[#f4f7fb] text-slate-800 h-screen flex flex-col font-sans antialiased select-none overflow-hidden">
      {/* ── 1. Top Enterprise App Shell Header ── */}
      <TaxHeaderBar
        onNew={() => {
          const defaultWh = pickDefaultDispatchWarehouse(dispatchWarehouses);
          const built = defaultWh ? buildDispatchFromPayload(defaultWh, tenantContext) : null;
          setDocState((prev) => ({
            ...DEFAULT_DOC_STATE,
            docNo: String(Number(prev.docNo) + 1),
            dispatchFromLocationId: built?.locationId || "",
            dispatchFromName: built?.locationName || "",
            dispatchFromAddress: built?.formattedAddress || "",
            dispatchFromSnapshot: built?.snapshot || null,
          }));
        }}
        onSave={() => setIsSettlementModalOpen(true)}
        onDelete={() => {
          setDocState((prev) => ({ ...prev, items: [] }));
          onNotification?.("Draft Cleared", "Cleared all invoice item lines.", "info");
        }}
        onPrint={() => setIsPrintModalOpen(true)}
        onFind={() => setIsCustomerModalOpen(true)}
        onExit={onExit || (() => {})}
        isSaving={isSaving}
        exportColumns={exportColumns}
        exportData={docState.items}
        currentUser={currentUser}
      />

      {/* ── 2. Billing Workspace Controls + Context Ribbon + Popovers ── */}
      <TaxInvoiceDoc
        docState={docState}
        onChange={handleDocChange}
        onCustomerSearchOpen={() => setIsCustomerModalOpen(true)}
        onAddCustomerOpen={() => {
          setIsCustomerModalOpen(false);
          setIsNewCustomerModalOpen(true);
        }}
        onImportClick={() => onNotification?.("Import Active", "Direct import queue ready.", "info")}
        onRecallClick={() => onNotification?.("Recall Active", "Previous invoice recall ready.", "info")}
        onSaveClick={() => setIsSettlementModalOpen(true)}
        onNewClick={() => {
          setCustomerGstRegistrations([]);
          setCustomerDeliveryLocations([]);
          setCustomerBillingLocations([]);
          const defaultWh = pickDefaultDispatchWarehouse(dispatchWarehouses);
          const built = defaultWh ? buildDispatchFromPayload(defaultWh, tenantContext) : null;
          setDocState((prev) => ({
            ...DEFAULT_DOC_STATE,
            docNo: String(Number(prev.docNo) + 1),
            dispatchFromLocationId: built?.locationId || "",
            dispatchFromName: built?.locationName || "",
            dispatchFromAddress: built?.formattedAddress || "",
            dispatchFromSnapshot: built?.snapshot || null,
          }));
        }}
        onPrintClick={() => setIsPrintModalOpen(true)}
        netAmount={metrics.netAmount}
        customerGstRegistrations={customerGstRegistrations}
        customerDeliveryLocations={customerDeliveryLocations}
        customerBillingLocations={customerBillingLocations}
        isLoadingB2BData={isLoadingB2BData}
        dispatchWarehouses={dispatchWarehouses}
      />

      {/* ── 3. Main Data Grid / Auxiliary Area ── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {activeAuxTab === "items" ? (
          <TaxInvoiceItemGrid
            items={docState.items}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onAddItem={handleAddItem}
            onOpenSkuSearch={() => setIsSkuModalOpen(true)}
            onLookupProduct={handleLookupProduct}
            onScanError={(barcodeOrMsg) => {
              const msg = barcodeOrMsg.includes("Stock") || barcodeOrMsg.includes("stock") || barcodeOrMsg.includes("limit") || barcodeOrMsg.includes("out of stock")
                ? barcodeOrMsg
                : `Barcode '${barcodeOrMsg}' is not registered in the Item Master. Unregistered items cannot be added to a Tax Invoice.`;
              onNotification?.(
                "Scan Notice",
                msg,
                "warning"
              );
            }}
            activeAuxTab={activeAuxTab}
            onSelectAuxTab={setActiveAuxTab}
            isInterstate={docState.transactionMode === "Interstate Sale"}
            placeOfSupplyCode={docState.placeOfSupplyCode}
          />
        ) : (
          <div className="flex-1 flex flex-col bg-white dark:bg-slate-900 p-3 overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 mb-3">
              <div className="flex items-center space-x-2">
                <span className="font-bold text-slate-800 text-sm capitalize">
                  {activeAuxTab === "transporter" && "Transporter Details & E-Way Bill"}
                  {activeAuxTab === "remarks" && "Document Remarks & Terms"}
                  {activeAuxTab === "addons" && "Add-ons & Additional Charges"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveAuxTab("items")}
                className="px-3 py-1 bg-blue-600 text-white rounded text-xs font-semibold hover:bg-blue-700 cursor-pointer"
              >
                Back to Line Items
              </button>
            </div>
            <div className="flex-1">
              <TaxFooterTabs
                transporters={docState.transporterDetails}
                payments={docState.paymentDetails}
                addonsAndDeductions={docState.addonsAndDeductions}
                remarks={docState.documentRemarks}
                onUpdateTransporters={(t) => handleDocChange({ transporterDetails: t })}
                onUpdatePayments={(p) => handleDocChange({ paymentDetails: p })}
                onUpdateAddons={(a) => handleDocChange({ addonsAndDeductions: a })}
                onUpdateRemarks={(r) => handleDocChange({ documentRemarks: r })}
              />
            </div>
          </div>
        )}

        {/* Persistent review area keeps the checkout decision visible below the grid. */}
        <section className="flex-none border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-2.5" data-purpose="invoice-review-summary">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  docState.items.length > 0
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-700"
                }`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${docState.items.length > 0 ? "bg-emerald-500" : "bg-amber-500"}`} />
                  {docState.items.length > 0 ? "Ready to settle" : "Editing"}
                </span>
                <span className="text-[11px] font-semibold text-slate-600">
                  {docState.items.length > 0 ? `${metrics.itemCount} line item${metrics.itemCount === 1 ? "" : "s"} · ${metrics.totalQty.toFixed(2)} units` : "Scan or add an item to begin"}
                </span>
              </div>
              <div className="mt-1 truncate text-xs text-slate-600">
                <span className="font-semibold text-slate-800">{docState.customerName || "Walk-in Customer"}</span>
                {docState.documentRemarks && <span className="ml-2 text-slate-500">· {docState.documentRemarks}</span>}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-x-5 gap-y-0.5 text-right text-[11px] text-slate-500">
              <span>Subtotal <strong className="ml-1 font-mono text-slate-700">₹{metrics.salesValue.toFixed(2)}</strong></span>
              <span>Discount <strong className="ml-1 font-mono text-amber-700">-₹{(metrics.itemDiscount + metrics.billDiscount).toFixed(2)}</strong></span>
              <span>GST <strong className="ml-1 font-mono text-emerald-700">₹{metrics.totalTax.toFixed(2)}</strong></span>
            </div>

            <div className="flex items-center justify-end gap-3 border-l border-slate-200 pl-4">
              <div className="text-right">
                <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Grand Total</div>
                <div className="font-mono text-2xl font-black leading-none text-blue-800">₹{metrics.netAmount.toFixed(2)}</div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettlementModalOpen(true)}
                disabled={docState.items.length === 0 || isSaving}
                title="Review and settle invoice (F8)"
                className="h-10 rounded bg-blue-700 px-4 text-xs font-extrabold text-white shadow-sm transition hover:bg-blue-800 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Settle &amp; Save
                <span className="ml-1 font-mono text-[10px] opacity-80">F8</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* ── 4. Horizontal Summary Totals Bar (Deep Navy #0c243f) ── */}
      <TaxStatusBar
        itemCount={metrics.itemCount}
        totalQty={metrics.totalQty}
        salesValue={metrics.salesValue}
        itemDiscount={metrics.itemDiscount}
        billDiscount={metrics.billDiscount}
        totalTax={metrics.totalTax}
        totalAddons={metrics.totalAddons}
        totalDeductions={metrics.totalDeductions}
        netAmount={metrics.netAmount}
      />

      {/* ── 5. Keyboard-First Function Keys Footer ── */}
      <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between text-xs select-none" data-purpose="keyboard-shortcuts-footer">
        {/* Left: Function Key Badges */}
        <div className="flex items-center space-x-3 overflow-x-auto">
          {/* F2 Customer */}
          <div
            onClick={() => setIsCustomerModalOpen(true)}
            className="flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition"
          >
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              F2
            </kbd>
            <span className="font-medium text-slate-700">Customer</span>
          </div>

          {/* F11 Item Entry */}
          <div
            onClick={() => setIsSkuModalOpen(true)}
            className="flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition"
          >
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              F11
            </kbd>
            <span className="font-medium text-slate-700">Item Entry</span>
          </div>

          {/* F6 Discounts */}
          <div className="flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition">
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              F6
            </kbd>
            <span className="font-medium text-slate-700">Discounts</span>
          </div>

          {/* F7/F8 Settlement */}
          <div
            onClick={() => setIsSettlementModalOpen(true)}
            className="flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition"
          >
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              F7/F8
            </kbd>
            <span className="font-medium text-slate-700">Settlement</span>
          </div>

          {/* F12 Suspend */}
          <div className="hidden sm:flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition">
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              F12
            </kbd>
            <span className="font-medium text-slate-700">Suspend</span>
          </div>

          {/* Ctrl+P Print */}
          <div
            onClick={() => setIsPrintModalOpen(true)}
            className="hidden md:flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition"
          >
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              Ctrl+P
            </kbd>
            <span className="font-medium text-slate-700">Print</span>
          </div>

          {/* Ctrl+S Save */}
          <div
            onClick={handleSaveInvoice}
            className="flex items-center space-x-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 p-1 rounded transition"
          >
            <kbd className="px-2 py-0.5 font-bold font-mono bg-blue-100 text-blue-700 rounded border border-blue-300 text-[11px] shadow-2xs">
              Ctrl+S
            </kbd>
            <span className="font-medium text-slate-700">Save</span>
          </div>
        </div>

        {/* Right: Next Step Indicator */}
        <div className="flex items-center space-x-2 bg-emerald-50 text-emerald-800 border border-emerald-300 rounded-md px-3 py-1 font-semibold text-xs shadow-2xs">
          <Zap className="w-3.5 h-3.5 text-emerald-600" />
          <span>
            {docState.items.length === 0
              ? "NEXT: Scan or Enter Item (F11)"
              : "NEXT: Review & Settle (F8)"}
          </span>
        </div>
      </footer>

      {/* ── MODAL 1: SKU Catalog Search Modal (F11) ── */}
      {isSkuModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 px-4 py-3 text-white flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Search className="w-5 h-5 text-cyan-400" />
                <h2 className="font-bold text-sm">Product Catalog SKU Search (F11)</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSkuModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-4 space-y-4">
              <div className="flex space-x-2">
                <input
                  type="text"
                  autoFocus
                  value={skuSearchQuery}
                  onChange={(e) => setSkuSearchQuery(e.target.value)}
                  placeholder="Search by SKU, Barcode, Style Code, or Item Title..."
                  className="flex-1 h-9 px-3 text-xs border border-slate-300 rounded focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-60 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-700 sticky top-0">
                    <tr>
                      <th className="p-2">SKU</th>
                      <th className="p-2">Description</th>
                      <th className="p-2">Category</th>
                      <th className="p-2 text-right">Available</th>
                      <th className="p-2 text-right">Rate (₹)</th>
                      <th className="p-2 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCatalog.map((prod) => (
                      <tr key={prod.sku} className="hover:bg-blue-50 transition-colors cursor-pointer">
                        <td className="p-2 font-mono font-bold text-blue-700">{prod.sku}</td>
                        <td className="p-2 font-medium">{prod.name}</td>
                        <td className="p-2 text-slate-500">{prod.category}</td>
                        <td className="p-2 text-right font-mono font-bold text-emerald-600">{prod.stock}</td>
                        <td className="p-2 text-right font-mono font-bold">₹{prod.rate.toFixed(2)}</td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              handleAddItem({
                                stockNo: prod.sku,
                                itemDescription: prod.name,
                                rate: prod.rate,
                                qty: 1,
                                value: prod.rate,
                                discCode: "None",
                                discQty: 0,
                                discPercent: 0,
                                discAmt: 0,
                                total: prod.rate + (prod.rate * prod.tax) / 100,
                                salesStaff: docState.salesStaff,
                                hsnCode: "64041990",
                                gstRate: prod.tax,
                              });
                              setIsSkuModalOpen(false);
                            }}
                            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-bold transition cursor-pointer"
                          >
                            Add
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-950/60 px-4 py-2 border-t border-slate-200 dark:border-slate-800 flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setIsSkuModalOpen(false)}
                className="px-3 py-1 text-xs font-semibold text-slate-600 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 2: Settle & Save Modal (F8) ── */}
      {isSettlementModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-slate-900 px-4 py-3 text-white flex items-center justify-between">
              <h2 className="font-bold text-sm flex items-center space-x-2">
                <span>Settlement Confirmation (F8)</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsSettlementModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs space-y-2">
                <div className="flex justify-between font-medium">
                  <span>Customer:</span>
                  <strong className="text-slate-900">{docState.customerName || "Walk-in Customer"}</strong>
                </div>
                <div className="flex justify-between font-medium">
                  <span>Credit Terms:</span>
                  <strong>Net 60 Days (Assam HO)</strong>
                </div>
                <div className="flex justify-between font-medium">
                  <span>Current Available Limit:</span>
                  <strong className="text-emerald-700 font-mono">₹3,75,000.00</strong>
                </div>
              </div>

              <div className="border-t border-b border-slate-100 py-3 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal Value:</span>
                  <span className="font-mono">₹{metrics.salesValue.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Item &amp; Bill Discounts:</span>
                  <span className="font-mono text-amber-600">-₹{metrics.itemDiscount.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Applicable Taxes (GST):</span>
                  <span className="font-mono text-emerald-600">+₹{metrics.totalTax.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-base text-slate-900 pt-1 border-t border-slate-200">
                  <span>Net Amount Due:</span>
                  <span className="font-mono text-blue-700 text-lg">₹{metrics.netAmount.toFixed(2)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700">Remarks / Order Reference No.</label>
                <input
                  type="text"
                  value={docState.documentRemarks}
                  onChange={(e) => handleDocChange({ documentRemarks: e.target.value })}
                  placeholder="PO-RRL-2026-0928"
                  className="h-8 w-full text-xs px-2 border border-slate-300 rounded focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex items-center justify-between">
              <span className="text-[11px] text-slate-500">
                Shortcut: Press <strong>F8</strong> to Confirm
              </span>
              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={() => setIsSettlementModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveInvoice}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded shadow-sm transition active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? "Submitting..." : "Confirm & Issue Invoice"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 3: Customer Master Directory Modal (F2) ── */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 bg-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Search className="w-5 h-5 text-cyan-400" />
                <h2 className="text-sm font-bold">
                  Customer Master Directory (F2)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCustomerModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
              <input
                type="text"
                autoFocus
                value={customerSearchQuery}
                onChange={(e) => setCustomerSearchQuery(e.target.value)}
                placeholder="Search by customer name, code, mobile, or GSTIN..."
                className="w-full h-9 px-3 border border-slate-300 dark:border-slate-700 rounded text-xs bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="flex-1 overflow-auto p-2">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase font-semibold text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-700">
                    <th className="p-2">Code</th>
                    <th className="p-2">Customer Name</th>
                    <th className="p-2">Mobile</th>
                    <th className="p-2">GSTIN</th>
                    <th className="p-2 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="font-sans">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-400">
                        No customers match your search query.
                      </td>
                    </tr>
                  ) : (
                    filteredCustomers.map((c) => (
                      <tr
                        key={c.id || c.code}
                        onClick={() => handleSelectCustomer(c)}
                        className="border-b border-slate-100 hover:bg-blue-50 transition-colors cursor-pointer"
                      >
                        <td className="p-2 font-mono font-bold text-blue-700">{c.code || c.id}</td>
                        <td className="p-2 font-semibold text-slate-800">{c.name}</td>
                        <td className="p-2 font-mono text-slate-600">{c.mobile || "-"}</td>
                        <td className="p-2 font-mono text-slate-600">{c.gstin || "-"}</td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectCustomer(c);
                            }}
                            className="px-2.5 py-1 bg-blue-600 text-white rounded text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
                          >
                            Select
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs text-slate-500">
              <span>Press <kbd className="bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1 py-0.5 rounded text-[11px] font-mono">ESC</kbd> to close</span>
              <button
                type="button"
                onClick={() => setIsCustomerModalOpen(false)}
                className="px-3 py-1 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {isNewCustomerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 bg-slate-900 text-white flex justify-between items-center">
              <h2 className="text-sm font-bold">Create New Customer</h2>
              <button type="button" onClick={() => setIsNewCustomerModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer" aria-label="Close new customer dialog">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <label className="block text-xs font-semibold text-slate-700">
                Customer Name <span className="text-rose-600">*</span>
                <input
                  autoFocus
                  value={newCustomerDraft.name}
                  onChange={(e) => setNewCustomerDraft((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="e.g. Apex Retail Traders"
                  className="mt-1 h-9 w-full rounded border border-slate-300 px-3 text-xs font-normal focus:border-blue-600 focus:outline-none"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                Mobile
                <input
                  value={newCustomerDraft.mobile}
                  onChange={(e) => setNewCustomerDraft((prev) => ({ ...prev, mobile: e.target.value }))}
                  placeholder="10-digit mobile number"
                  className="mt-1 h-9 w-full rounded border border-slate-300 px-3 text-xs font-normal focus:border-blue-600 focus:outline-none"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                GSTIN <span className="font-normal text-slate-400">(optional)</span>
                <input
                  value={newCustomerDraft.gstNumber}
                  onChange={(e) => setNewCustomerDraft((prev) => ({ ...prev, gstNumber: e.target.value.toUpperCase() }))}
                  placeholder="27ABCDE1234F1Z5"
                  className="mt-1 h-9 w-full rounded border border-slate-300 px-3 text-xs font-mono font-normal focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button type="button" onClick={() => setIsNewCustomerModalOpen(false)} className="px-3 py-1.5 rounded border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={isCreatingCustomer} onClick={handleCreateCustomer} className="px-4 py-1.5 rounded bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer">
                {isCreatingCustomer ? "Creating..." : "Create & Select"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL 5: Unified B2B Distribution Tax Invoice Print Preview (Body Portal) ── */}
      {isPrintModalOpen && typeof document !== "undefined" && createPortal(
        <div
          className="dist-tax-invoice-modal-root print-preview-visible fixed inset-0 z-50 flex flex-col bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-xs overflow-y-auto print:static print:inset-auto print:h-auto print:w-full print:p-0 print:m-0 print:bg-white print:overflow-visible"
          role="dialog"
          aria-modal="true"
          aria-label="Distributor Tax Invoice Print Preview"
        >
          <style>{`
            @media print {
              @page {
                size: A4 portrait;
                margin: 8mm 10mm 10mm 10mm;
              }
              #root {
                display: none !important;
              }
              html, body {
                height: auto !important;
                min-height: 0 !important;
                overflow: visible !important;
                margin: 0 !important;
                padding: 0 !important;
                background: white !important;
              }
              .dist-tax-invoice-modal-root {
                position: static !important;
                display: block !important;
                width: 100% !important;
                height: auto !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow: visible !important;
                background: white !important;
              }
              .dist-tax-invoice-toolbar,
              .no-print {
                display: none !important;
              }
              .dist-tax-invoice-canvas-wrapper {
                display: block !important;
                width: 100% !important;
                height: auto !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow: visible !important;
                background: white !important;
              }
              .dist-tax-invoice-sheet {
                box-shadow: none !important;
                border: none !important;
                margin: 0 auto !important;
                padding: 0 !important;
                max-width: 100% !important;
                visibility: visible !important;
                background: white !important;
              }
            }
          `}</style>

          {/* Floating Toolbar */}
          <div className="dist-tax-invoice-toolbar h-16 px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shadow-sm shrink-0 print:hidden">
            <div className="flex items-center space-x-3">
              <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-600/20 border border-indigo-200 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-400">
                <Printer size={20} />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center space-x-2">
                  <span>B2B Tax Invoice Print Studio</span>
                  <span className="font-mono text-[10px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                    A4 PORTRAIT
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Invoice #{docState.docPrefix}-{docState.docNo} • Customer: {docState.customerName || "B2B Trade Counter"}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              <button
                onClick={() => window.print()}
                data-testid="dist-tax-invoice-print-btn"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md shadow-indigo-600/20 flex items-center space-x-2 transition cursor-pointer"
              >
                <Printer size={15} />
                <span>Print Document (F9 / Ctrl+P)</span>
              </button>
              <button
                onClick={() => setIsPrintModalOpen(false)}
                className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition cursor-pointer"
                title="Close Preview (Esc)"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          {/* Viewport Canvas */}
          <div className="dist-tax-invoice-canvas-wrapper flex-1 overflow-y-auto p-8 bg-slate-100/90 dark:bg-slate-950 flex justify-center print:p-0 print:m-0 print:block print:bg-white print:overflow-visible">
            <div className="dist-tax-invoice-sheet bg-white text-slate-900 p-8 max-w-[820px] w-full min-h-[1120px] text-[11px] font-sans leading-relaxed shadow-xl rounded border border-slate-200 print:shadow-none print:border-none print:max-w-none print:w-full print:rounded-none">
              {/* Header */}
              <div className="border-b-2 border-slate-900 pb-3 mb-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h1 className="text-xl font-black uppercase tracking-tight text-slate-950">
                      {tenantContext.companyName || "SMRITI ENTERPRISES LTD"}
                    </h1>
                    <p className="text-xs text-slate-600 font-medium mt-0.5">
                      {tenantContext.companyAddress || "101, Corporate Hub, Nariman Point, Mumbai - 400021"}
                    </p>
                    <div className="flex items-center space-x-3 mt-1 text-[10px] text-slate-700 font-mono">
                      <span>GSTIN: <strong>{tenantContext.companyGstin || "27AABCS1429B1Z8"}</strong></span>
                      <span>•</span>
                      <span>State: <strong>Maharashtra (27)</strong></span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <UniversalInvoiceQr
                      signedQr={(docState as any).signedQr || (docState as any).signed_qr_code}
                      invoiceNo={`${docState.docPrefix}-${docState.docNo}`}
                      companyName={tenantContext.companyName}
                      companyGst={tenantContext.companyGstin}
                      grandTotal={metrics.grandTotal}
                      invoiceDate={docState.docDate}
                      size={64}
                    />
                    <div className="text-right">
                      <div className="inline-block bg-slate-900 text-white font-bold px-3 py-1 rounded text-xs tracking-wider uppercase">
                        TAX INVOICE
                      </div>
                      <p className="text-[9px] text-slate-500 mt-1 italic">
                        Rule 46, CGST Rules 2017
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Meta & Addresses */}
              <div className="grid grid-cols-2 gap-4 border border-slate-300 rounded p-3 mb-4 text-[10px]">
                <div>
                  <div className="font-bold text-slate-900 border-b border-slate-200 pb-1 mb-1.5 uppercase tracking-wide">
                    Invoice Details
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between"><span className="text-slate-500">Invoice No:</span> <strong className="font-mono text-slate-900">{docState.docPrefix}-{docState.docNo}</strong></div>
                    <div className="flex justify-between"><span className="text-slate-500">Invoice Date:</span> <span className="font-mono">{docState.docDate}</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">Place of Supply:</span> <span>{docState.placeOfSupplyCode || "27 - Maharashtra"}</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">Reverse Charge:</span> <span>NO</span></div>
                  </div>
                </div>
                <div>
                  <div className="font-bold text-slate-900 border-b border-slate-200 pb-1 mb-1.5 uppercase tracking-wide">
                    Billed To (Buyer)
                  </div>
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900">{docState.customerName || "Cash Customer / Over the Counter"}</div>
                    {docState.customerAddress && <div className="text-slate-600 text-[9.5px]">{docState.customerAddress}</div>}
                    <div className="flex justify-between pt-0.5"><span className="text-slate-500">Customer GSTIN:</span> <strong className="font-mono">{docState.customerGstin || "UNREGISTERED"}</strong></div>
                    {docState.customerMobile && <div className="flex justify-between"><span className="text-slate-500">Mobile:</span> <span>{docState.customerMobile}</span></div>}
                  </div>
                </div>
              </div>

              {/* Itemized Table */}
              <table className="w-full border-collapse border border-slate-300 mb-4 text-[10px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300">
                    <th className="border border-slate-300 p-1.5 text-center w-8">#</th>
                    <th className="border border-slate-300 p-1.5 text-left">Item Description</th>
                    <th className="border border-slate-300 p-1.5 text-center w-16">HSN/SAC</th>
                    <th className="border border-slate-300 p-1.5 text-right w-12">Qty</th>
                    <th className="border border-slate-300 p-1.5 text-right w-16">Rate (₹)</th>
                    <th className="border border-slate-300 p-1.5 text-right w-14">Disc (₹)</th>
                    <th className="border border-slate-300 p-1.5 text-right w-18">Taxable (₹)</th>
                    <th className="border border-slate-300 p-1.5 text-center w-12">GST %</th>
                    <th className="border border-slate-300 p-1.5 text-right w-20">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {docState.items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="border border-slate-300 p-4 text-center text-slate-400 italic">
                        No line items added to draft invoice.
                      </td>
                    </tr>
                  ) : (
                    docState.items.map((it, idx) => {
                      const qty = Number(it.qty) || 0;
                      const rate = Number(it.rate) || 0;
                      const lineVal = qty * rate;
                      const disc = Number(it.discAmt) || (lineVal * (Number(it.discPercent) || 0)) / 100;
                      const taxable = Math.max(0, lineVal - disc);
                      const gstRate = Number(it.gstRate) || 18;
                      const taxAmt = (taxable * gstRate) / 100;
                      const total = taxable + taxAmt;
                      return (
                        <tr key={idx} className="border-b border-slate-200 hover:bg-slate-50/50">
                          <td className="border border-slate-300 p-1.5 text-center font-mono">{idx + 1}</td>
                          <td className="border border-slate-300 p-1.5 font-medium text-slate-900">
                            {it.itemDescription || it.stockNo || "Standard Merchandise SKU"}
                          </td>
                          <td className="border border-slate-300 p-1.5 text-center font-mono text-slate-600">{it.hsnCode || "6203"}</td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono font-bold">{qty}</td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono">{rate.toFixed(2)}</td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono text-slate-500">{disc.toFixed(2)}</td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono font-medium">{taxable.toFixed(2)}</td>
                          <td className="border border-slate-300 p-1.5 text-center font-mono">{gstRate}%</td>
                          <td className="border border-slate-300 p-1.5 text-right font-mono font-bold text-slate-900">{total.toFixed(2)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Totals & Financial Summary */}
              <div className="grid grid-cols-2 gap-4 border border-slate-300 rounded p-3 mb-4 text-[10px]">
                <div>
                  <div className="font-bold text-slate-900 mb-1">Bank Payment Coordinates:</div>
                  <div className="text-[9.5px] space-y-0.5 text-slate-600">
                    <div>Bank: <strong>HDFC Bank Ltd</strong></div>
                    <div>A/C Name: <strong>{tenantContext.companyName || "SMRITI ENTERPRISES LTD"}</strong></div>
                    <div>A/C No: <strong className="font-mono">50200088991122</strong></div>
                    <div>IFSC: <strong className="font-mono">HDFC0000123</strong></div>
                    <div>Branch: <strong>Corporate Banking Branch, Mumbai</strong></div>
                  </div>
                </div>
                <div className="space-y-1.5 text-right">
                  <div className="flex justify-between"><span className="text-slate-500">Gross Sales Value:</span> <span className="font-mono">₹{metrics.salesValue.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Item Discount:</span> <span className="font-mono text-slate-600">-₹{metrics.itemDiscount.toFixed(2)}</span></div>
                  <div className="flex justify-between border-t border-slate-200 pt-1 font-bold text-slate-800">
                    <span>Taxable Value:</span> <span className="font-mono">₹{(metrics.salesValue - metrics.itemDiscount).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between"><span className="text-slate-500">Total GST:</span> <span className="font-mono">₹{metrics.totalTax.toFixed(2)}</span></div>
                  <div className="flex justify-between border-t-2 border-slate-900 pt-1 text-xs font-black text-slate-950">
                    <span>NET INVOICE TOTAL:</span> <span className="font-mono">₹{metrics.netAmount.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              {/* Declaration and Signatory */}
              <div className="border border-slate-300 rounded p-3 text-[9.5px] flex justify-between items-end">
                <div className="max-w-[420px] text-slate-500 space-y-1">
                  <div className="font-bold text-slate-700">Declaration:</div>
                  <p>
                    We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct. Goods once sold will not be accepted back without prior written authorization.
                  </p>
                </div>
                <div className="text-center w-48 border-t border-slate-400 pt-1">
                  <div className="font-bold text-slate-800">For {tenantContext.companyName || "SMRITI ENTERPRISES LTD"}</div>
                  <div className="h-10"></div>
                  <div className="text-[9px] text-slate-500">Authorized Signatory</div>
                </div>
              </div>

              <div className="text-center text-[8.5px] text-slate-400 mt-4">
                This is an authentic computer-generated statutory GST Tax Invoice issued by SMRITI Retail OS • Page 1 of 1
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
