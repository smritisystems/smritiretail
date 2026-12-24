/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.1
 * Created      : 2026-08-21
 * Modified     : 2026-10-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useF2Screen, useF2Dispatcher } from "../../context/F2DispatcherContext.tsx";
import type { LookupResult } from "../../context/F2DispatcherContext.tsx";
import { 
  Users, 
  Plus, 
  Search, 
  Save, 
  Trash2, 
  ChevronLeft, 
  ChevronRight, 
  RotateCcw, 
  Layers, 
  FileText, 
  Heart, 
  CreditCard, 
  Grid, 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle,
  Loader2,
  Edit3,
  Building2,
  ChevronDown,
  History,
  Share2,
  Sliders,
  PowerOff,
  Power,
  Eye,
  XCircle,
  GitMerge,
  Globe2,
  Store
} from "lucide-react";
import { RetailCustomerRecord, CustomerAddressEntry, CustomerGSTRegistrationOption, CustomerCompanyRelationship, CustomerCreditExposureResponse, CustomerDirectoryItem, CustomerDirectoryResponse } from "./types.ts";
import { SmritiCustomerFormTab } from "./CustFormTab.tsx";
import { SmritiCustomerRetailDetailsTab } from "./CustRetailDetTab.tsx";
import { SmritiCustomerAdditionalDetailsTab } from "./CustAddlDetTab.tsx";
import { getCustomerProfileTabLabels } from "./customerProfileTabs.ts";
import { SmritiCustomerMailingModal } from "./CustMailingDlg.tsx";
import { SmritiAdvancedCustomerSearchModal } from "./AdvancedCustSearch.tsx";
import { ExportButton } from "../export/ExportButton.tsx";
import { ExportColumnDefinition } from "../export/types.ts";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { cacheCustomersSession } from "../../services/customerStore.ts";
import { CorporateMasterAccountHeader } from "./corporateWorkspace/CorporateMasterAccountHeader.tsx";
import { CorporateIdentityCompliancePanel } from "./corporateWorkspace/CorporateIdentityCompliancePanel.tsx";
import { CorporateNetworkPanel } from "./corporateWorkspace/CorporateNetworkPanel.tsx";
import { CorporateAddressesContactsPanel } from "./corporateWorkspace/CorporateAddressesContactsPanel.tsx";
import { CorporateIntegrationsPanel } from "./corporateWorkspace/CorporateIntegrationsPanel.tsx";
import { CorporateActivityAuditPanel } from "./corporateWorkspace/CorporateActivityAuditPanel.tsx";
import { GstRegistrationEntry } from "./corporateWorkspace/AddEditGstModal.tsx";
import { SmritiCustomerPriceGroupModal } from "./CustPriceGroupDlg.tsx";
import { StoreCodeLookupItem } from "./corporate360/types.ts";
import { CustomerDeactivateModal } from "./lifecycle/CustomerDeactivateModal.tsx";
import { ConfirmDialog } from "../ui/index.ts";
import { CustomerDeleteConfirmationModal } from "./lifecycle/CustomerDeleteConfirmationModal.tsx";
import { CustomerMergeModal } from "./lifecycle/CustomerMergeModal.tsx";
import { EnterpriseCustomerSearchModal } from "./lifecycle/EnterpriseCustomerSearchModal.tsx";
import { CustomerLifecycleMode, CustomerMergeResult } from "./lifecycle/types.ts";
import { CustomerHierarchyModal } from "./CustomerHierarchyModal.tsx";
import { CustomerDirectoryPanel } from "./CustomerDirectoryPanel.tsx";
import {
  SEED_CUSTOMERS,
  createEmptyCustomer,
  getLocationIdsToDeactivate,
  mapBackendCustomerToRecord,
  mergeCanonicalLocationsIntoAddresses,
  syncCanonicalCustomerLocations,
} from "./custMasterHelpers.ts";

export {
  SEED_CUSTOMERS,
  createEmptyCustomer,
  getLocationIdsToDeactivate,
  mapBackendCustomerToRecord,
  mergeCanonicalLocationsIntoAddresses,
  syncCanonicalCustomerLocations,
};

const LazyCorporateCustomer360 = React.lazy(() =>
  import("./corporate360/CorporateCustomer360.tsx").then((module) => ({
    default: module.CorporateCustomer360,
  })),
);
const LazyCorporateCommercialTermsPanel = React.lazy(() =>
  import("./corporateWorkspace/CorporateCommercialTermsPanel.tsx").then((module) => ({
    default: module.CorporateCommercialTermsPanel,
  })),
);

export interface SmritiCustomerMasterWorkspaceProps {
  currentUser?: { role: string; name: string } | null;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

export const CustMasterWs: React.FC<SmritiCustomerMasterWorkspaceProps> = ({
  currentUser,
  onNotification
}) => {
  const [customers, setCustomers] = useState<RetailCustomerRecord[]>([]);

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<"form" | "retail" | "additional">("form");
  const [activeCorporateTab, setActiveCorporateTab] = useState<"identity" | "network" | "addresses" | "commercial" | "integrations" | "audit">("identity");
  const [corporateWorkspaceMode, setCorporateWorkspaceMode] = useState<"tabbed" | "overview">("overview");
  const [viewMode, setViewMode] = useState<"directory" | "360">("360");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [directoryItems, setDirectoryItems] = useState<CustomerDirectoryItem[]>([]);
  const [directoryTotal, setDirectoryTotal] = useState(0);
  const [directoryPage, setDirectoryPage] = useState(0);
  const [directoryQuery, setDirectoryQuery] = useState("");
  const [directoryStatus, setDirectoryStatus] = useState("all");
  const [directoryRelationship, setDirectoryRelationship] = useState<"all" | "parent" | "child" | "standalone">("all");
  const [directoryParentFilter, setDirectoryParentFilter] = useState<{ id: string; name: string; code: string | null } | null>(null);
  const [directorySortBy, setDirectorySortBy] = useState<"name" | "code" | "status" | "customer_group" | "child_count" | "relationship">("name");
  const [directorySortDir, setDirectorySortDir] = useState<"asc" | "desc">("asc");
  const [hierarchyModalCustomer, setHierarchyModalCustomer] = useState<CustomerDirectoryItem | null>(null);
  const [isDirectoryLoading, setIsDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const [directoryRefreshVersion, setDirectoryRefreshVersion] = useState(0);
  const directoryPageSize = 25;

  // Modals
  const [isMailingModalOpen, setIsMailingModalOpen] = useState<boolean>(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState<boolean>(false);
  const [isPriceGroupModalOpen, setIsPriceGroupModalOpen] = useState<boolean>(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const [customerGstRegistrations, setCustomerGstRegistrations] = useState<CustomerGSTRegistrationOption[]>([]);
  const [gstRegistrations, setGstRegistrations] = useState<GstRegistrationEntry[]>([]);
  const [isLoadingGstRegistrations, setIsLoadingGstRegistrations] = useState<boolean>(false);
  const [discardConfirm, setDiscardConfirm] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  // Model C: Customer Company Relationships
  const [companyRelationships, setCompanyRelationships] = useState<CustomerCompanyRelationship[]>([]);
  const [isLoadingRelationships, setIsLoadingRelationships] = useState<boolean>(false);
  const [selectedRelId, setSelectedRelId] = useState<string>("");

  // BD-6: Consolidated Customer Credit Exposure
  const [creditExposure, setCreditExposure] = useState<CustomerCreditExposureResponse | null>(null);
  const [isLoadingCreditExposure, setIsLoadingCreditExposure] = useState<boolean>(false);

  // Active customer in editor
  const [currentCustomer, setCurrentCustomer] = useState<RetailCustomerRecord>(() => {
    return customers[0] || createEmptyCustomer(1);
  });

  // Customer Master CRUD Lifecycle States
  const [lifecycleMode, setLifecycleMode] = useState<CustomerLifecycleMode>("view");
  const originalCustomerRef = useRef<RetailCustomerRecord | null>(null);

  // Lifecycle Modals
  const [isDeactivateModalOpen, setIsDeactivateModalOpen] = useState<boolean>(false);
  const [isDeleteConfirmationModalOpen, setIsDeleteConfirmationModalOpen] = useState<boolean>(false);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState<boolean>(false);
  const [isEnterpriseSearchOpen, setIsEnterpriseSearchOpen] = useState<boolean>(false);

  // Corporate account detector
  const isCorporate = useMemo(() => {
    const grp = currentCustomer.customerGroupId || currentCustomer.customer_group_id || "";
    return currentCustomer.customerType === "Corporate" ||
           currentCustomer.environment === "Corporate" ||
           grp === "CG-Corporate" ||
           (currentCustomer.code && currentCustomer.code.startsWith("RRL")) ||
           (currentCustomer.name && currentCustomer.name.toLowerCase().includes("reliance"));
  }, [currentCustomer]);
  const profileTabLabels = getCustomerProfileTabLabels(currentCustomer);

  // Synchronize corporate GST registrations list from backend data or customer record
  useEffect(() => {
    if (!currentCustomer) return;
    if (customerGstRegistrations.length > 0) {
      setGstRegistrations(customerGstRegistrations.map(r => ({
        id: r.id,
        gstin: r.gstin,
        state: r.stateName || "Maharashtra",
        stateCode: r.stateCode,
        registrationType: r.registrationType || "Regular",
        status: r.isActive ? "Active" : "Inactive",
        isPrimary: r.isPrimary
      })));
    } else if (currentCustomer.gstin && currentCustomer.gstin.trim()) {
      setGstRegistrations([
        {
          id: "gst-primary-1",
          gstin: currentCustomer.gstin.trim(),
          state: "Maharashtra",
          stateCode: "27",
          registrationType: "Regular",
          status: "Active",
          isPrimary: true
        }
      ]);
    } else {
      setGstRegistrations([]);
    }
  }, [currentCustomer.id, currentCustomer.gstin, customerGstRegistrations]);

  const handleSaveGstRegistration = (entry: GstRegistrationEntry) => {
    setGstRegistrations(prev => {
      let updated = [...prev];
      if (entry.isPrimary) {
        updated = updated.map(g => ({ ...g, isPrimary: false }));
      }
      const idx = updated.findIndex(g => g.id === entry.id || g.gstin === entry.gstin);
      if (idx >= 0) {
        updated[idx] = entry;
      } else {
        updated.push(entry);
      }
      return updated;
    });
    if (entry.isPrimary || !currentCustomer.gstin) {
      handleFieldChange("gstin", entry.gstin);
    }
    setIsDirty(true);
    isDirtyRef.current = true;
  };

  const handleDeleteGstRegistration = (regId: string) => {
    setGstRegistrations(prev => prev.filter(g => g.id !== regId && g.gstin !== regId));
    setIsDirty(true);
    isDirtyRef.current = true;
  };

  const handleStoreAssigned = async (store: StoreCodeLookupItem) => {
    await loadDeliveryLocations(currentCustomerRef.current.id);
    onNotification?.("Store Location Saved", `Store ${store.store_name} (${store.store_code}) was saved to this customer.`, "success");
    setIsDirty(true);
    isDirtyRef.current = true;
  };

  // Stable active customer identity model (ID first, code second) — never relies on array index
  const [activeCustomerId, setActiveCustomerId] = useState<string>(() => {
    return customers[0]?.id || "cust-draft-1";
  });

  const [isDirty, setIsDirty] = useState<boolean>(false);

  // Synchronous refs to prevent stale closure race conditions in async backend responses
  const activeCustomerIdRef = useRef<string>(activeCustomerId);
  const currentCustomerRef = useRef<RetailCustomerRecord>(currentCustomer);
  const isDirtyRef = useRef<boolean>(isDirty);

  useEffect(() => {
    activeCustomerIdRef.current = activeCustomerId;
  }, [activeCustomerId]);

  useEffect(() => {
    currentCustomerRef.current = currentCustomer;
  }, [currentCustomer]);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  // Authoritative Backend Hydration with Identity-Based Reconciliation
  const loadCustomersFromBackend = useCallback(async () => {
    setIsLoading(true);
    try {
      // Fetch with explicit limit — the API caps at 100 per request
      const res = await apiFetchV1("/crm/customers?limit=100&skip=0");
      const list = Array.isArray(res) ? res : (res?.items || []);
      {
        const mappedList = list.map(mapBackendCustomerToRecord);
        setCustomers(mappedList);

        // Identity-based reconciliation
        const currentActiveId = activeCustomerIdRef.current;
        const currentCust = currentCustomerRef.current;

        // Unsaved draft protection: Never let an async background refresh overwrite a newly initialized draft
        if (currentActiveId?.startsWith("cust-draft-") || currentCust?.id?.startsWith("cust-draft-")) {
          return;
        }

        // Reconcile by stable ID first, then code — NEVER by array index
        const matchIndex = mappedList.findIndex(
          (c: RetailCustomerRecord) => (currentActiveId && c.id === currentActiveId) ||
               (currentCust?.id && c.id === currentCust.id) ||
               (currentCust?.code && c.code === currentCust.code)
        );

        let targetCust: RetailCustomerRecord | null = null;
        let targetIndex = 0;

        if (matchIndex >= 0) {
          targetIndex = matchIndex;
          targetCust = mappedList[matchIndex];
        } else if (mappedList.length > 0 && !currentActiveId?.startsWith("cust-draft-")) {
          targetIndex = 0;
          targetCust = mappedList[0];
        }

        if (targetCust) {
          setCurrentIndex(targetIndex);
          setActiveCustomerId(targetCust.id);
          activeCustomerIdRef.current = targetCust.id;
          // If the user has pending edits in the active editor, preserve local form changes
          if (!isDirtyRef.current) {
            setCurrentCustomer(JSON.parse(JSON.stringify(targetCust)));
            currentCustomerRef.current = targetCust;
          }
        }
      }
    } catch (err) {
      console.warn("[Customer Master] Backend customer list unavailable; no persistent profile cache was loaded.", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomersFromBackend();
    const handleCustomerUpdated = () => {
      loadCustomersFromBackend();
      setDirectoryRefreshVersion(version => version + 1);
    };
    window.addEventListener("smriti_customer_updated", handleCustomerUpdated);
    return () => window.removeEventListener("smriti_customer_updated", handleCustomerUpdated);
  }, [loadCustomersFromBackend]);

  useEffect(() => {
    if (viewMode !== "directory") return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsDirectoryLoading(true);
      setDirectoryError("");
      try {
        const params = new URLSearchParams({
          skip: String(directoryPage * directoryPageSize),
          limit: String(directoryPageSize),
          status: directoryStatus,
          sort_by: directorySortBy,
          sort_dir: directorySortDir
        });
        if (directoryQuery.trim()) params.set("q", directoryQuery.trim());
        if (directoryRelationship !== "all") params.set("relationship", directoryRelationship);
        if (directoryParentFilter?.id) params.set("parent_id", directoryParentFilter.id);
        const result = await apiFetchV1<CustomerDirectoryResponse>(`/crm/customers/directory?${params.toString()}`);
        if (!cancelled) {
          setDirectoryItems(result.items || []);
          setDirectoryTotal(result.total || 0);
        }
      } catch (err: any) {
        if (!cancelled) {
          setDirectoryItems([]);
          setDirectoryTotal(0);
          setDirectoryError(err?.message || "Could not load the customer directory.");
        }
      } finally {
        if (!cancelled) setIsDirectoryLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [viewMode, directoryPage, directoryPageSize, directoryQuery, directoryStatus, directoryRelationship, directoryParentFilter, directorySortBy, directorySortDir, directoryRefreshVersion]);

  const handleToggleDirectorySort = (field: "name" | "code" | "status" | "customer_group" | "child_count" | "relationship") => {
    if (directorySortBy === field) {
      setDirectorySortDir(prev => prev === "asc" ? "desc" : "asc");
    } else {
      setDirectorySortBy(field);
      setDirectorySortDir("asc");
    }
    setDirectoryPage(0);
  };

  const handleOpenDirectoryCustomer = async (item: CustomerDirectoryItem, intent: "view" | "edit" | "360" = "view") => {
    setIsLoading(true);
    try {
      const backendCustomer = await apiFetchV1<any>(`/crm/customers/${encodeURIComponent(item.id)}`);
      const record = mapBackendCustomerToRecord(backendCustomer);
      const updated = [...customers];
      const existingIndex = updated.findIndex(customer => customer.id === record.id);
      const targetIndex = existingIndex >= 0 ? existingIndex : updated.length;
      if (existingIndex >= 0) updated[existingIndex] = record;
      else updated.push(record);
      setCustomers(updated);
      cacheCustomersSession(updated);
      setCurrentIndex(targetIndex);
      setActiveCustomerId(record.id);
      activeCustomerIdRef.current = record.id;
      setCurrentCustomer(JSON.parse(JSON.stringify(record)));
      currentCustomerRef.current = record;
      originalCustomerRef.current = JSON.parse(JSON.stringify(record));
      setIsDirty(false);
      isDirtyRef.current = false;
      setLifecycleMode(intent === "edit" ? "edit" : "view");
      setViewMode("360");
    } catch (err: any) {
      onNotification?.("Customer Load Failed", err?.message || "Could not open this customer profile.", "error");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFieldChange = (field: keyof RetailCustomerRecord, value: any) => {
    if (lifecycleMode === "view") {
      onNotification?.(
        "Read-Only View Mode",
        "Customer account is open in View Mode. Click 'Edit' (Alt+E) to modify fields.",
        "warning"
      );
      return;
    }
    setCurrentCustomer(prev => {
      const updated = {
        ...prev,
        [field]: value
      };
      currentCustomerRef.current = updated;
      return updated;
    });
    setIsDirty(true);
    isDirtyRef.current = true;
  };

  const handleOpenMailingModal = async () => {
    setIsMailingModalOpen(true);
    const customerId = currentCustomer.id;
    if (!customerId || customerId.startsWith("cust-draft-")) {
      setCustomerGstRegistrations([]);
      return;
    }

    setIsLoadingGstRegistrations(true);
    try {
      const response = await apiFetchV1<any>(`/crm/customers/${customerId}/gst-registrations`);
      const registrations = Array.isArray(response) ? response : (response?.items || []);
      setCustomerGstRegistrations(registrations.map((registration: any) => ({
        id: String(registration.id),
        gstin: String(registration.gstin || "").trim().toUpperCase(),
        stateName: registration.stateName ?? registration.state_name ?? "",
        stateCode: String(registration.stateCode ?? registration.state_code ?? "").padStart(2, "0"),
        registrationType: registration.registrationType ?? registration.registration_type ?? "REGULAR",
        isPrimary: Boolean(registration.isPrimary ?? registration.is_primary),
        isActive: registration.isActive ?? registration.is_active ?? registration.status === "ACTIVE"
      })).filter((registration: CustomerGSTRegistrationOption) => registration.isActive && registration.gstin));
    } catch (error) {
      setCustomerGstRegistrations([]);
      onNotification?.("GST Registrations Unavailable", "The address form is still available, but customer GST registrations could not be loaded.", "warning");
    } finally {
      setIsLoadingGstRegistrations(false);
    }
  };

  // Model C: Load and sync Customer Company Commercial Relationships
  const loadCompanyRelationships = useCallback(async (customerId: string) => {
    if (!customerId || customerId.startsWith("cust-draft-")) {
      const defaultCompanyId = currentCustomer.companyCode || "COMP-001";
      const fallbackRel: CustomerCompanyRelationship = {
        id: `rel-${defaultCompanyId}`,
        company_id: defaultCompanyId,
        customer_id: customerId,
        customer_group_id: currentCustomer.customerGroupId || currentCustomer.customer_group_id || "CG-Corporate",
        credit_limit: Number(currentCustomer.creditLimit || 0),
        credit_days: Number(currentCustomer.creditDays || 0),
        credit_hold: false,
        status: "Active",
        is_active: true
      };
      setCompanyRelationships([fallbackRel]);
      setSelectedRelId(fallbackRel.id);
      return;
    }

    setIsLoadingRelationships(true);
    try {
      const res = await apiFetchV1<CustomerCompanyRelationship[]>(`/crm/customers/${customerId}/company-relationships`);
      const list = Array.isArray(res) ? res : [];
      if (list.length > 0) {
        setCompanyRelationships(list);
        setSelectedRelId(list[0].id);
      } else {
        const defaultCompanyId = currentCustomer.companyCode || "COMP-001";
        const fallbackRel: CustomerCompanyRelationship = {
          id: `rel-${defaultCompanyId}`,
          company_id: defaultCompanyId,
          customer_id: customerId,
          customer_group_id: currentCustomer.customerGroupId || currentCustomer.customer_group_id || "CG-Corporate",
          credit_limit: Number(currentCustomer.creditLimit || 0),
          credit_days: Number(currentCustomer.creditDays || 0),
          credit_hold: false,
          status: "Active",
          is_active: true
        };
        setCompanyRelationships([fallbackRel]);
        setSelectedRelId(fallbackRel.id);
      }
    } catch (err) {
      console.warn("[CRM] Company relationships fetch error, fallback to primary:", err);
      const defaultCompanyId = currentCustomer.companyCode || "COMP-001";
      const fallbackRel: CustomerCompanyRelationship = {
        id: `rel-${defaultCompanyId}`,
        company_id: defaultCompanyId,
        customer_id: customerId,
        customer_group_id: currentCustomer.customerGroupId || currentCustomer.customer_group_id || "CG-Corporate",
        credit_limit: Number(currentCustomer.creditLimit || 0),
        credit_days: Number(currentCustomer.creditDays || 0),
        credit_hold: false,
        status: "Active",
        is_active: true
      };
      setCompanyRelationships([fallbackRel]);
      setSelectedRelId(fallbackRel.id);
    } finally {
      setIsLoadingRelationships(false);
    }
  }, [currentCustomer.companyCode, currentCustomer.customerGroupId, currentCustomer.customer_group_id, currentCustomer.creditLimit, currentCustomer.creditDays]);

  // BD-6: Load consolidated customer credit exposure
  const loadCreditExposure = useCallback(async (customerId: string) => {
    if (!customerId || customerId.startsWith("cust-draft-")) {
      setCreditExposure(null);
      return;
    }
    setIsLoadingCreditExposure(true);
    try {
      const data = await apiFetchV1<CustomerCreditExposureResponse>(`/crm/customers/${customerId}/credit-exposure`);
      setCreditExposure(data);
    } catch (err) {
      console.warn("[CRM] Credit exposure fetch warning:", err);
    } finally {
      setIsLoadingCreditExposure(false);
    }
  }, []);

  // Load canonical delivery locations for customer
  const loadDeliveryLocations = useCallback(async (customerId: string) => {
    if (!customerId || customerId.startsWith("cust-draft-")) return;
    try {
      const locations = await apiFetchV1<any[]>(`/crm/customers/${customerId}/delivery-locations`);
      if (Array.isArray(locations) && locations.length > 0) {
        setCurrentCustomer(prev => {
          if (prev.id !== customerId) return prev;
          const merged = mergeCanonicalLocationsIntoAddresses(
            prev.mailingAddresses,
            locations,
            [],
            { mobilePhone: prev.phone, email1: prev.email }
          );
          return {
            ...prev,
            mailingAddresses: merged
          };
        });
      }
    } catch (err) {
      console.warn("[CRM] Delivery locations fetch warning:", err);
    }
  }, []);

  // Load canonical billing locations for customer
  const loadBillingLocations = useCallback(async (customerId: string) => {
    if (!customerId || customerId.startsWith("cust-draft-")) return;
    try {
      const locations = await apiFetchV1<any[]>(`/crm/customers/${customerId}/billing-locations`);
      if (Array.isArray(locations) && locations.length > 0) {
        setCurrentCustomer(prev => {
          if (prev.id !== customerId) return prev;
          const merged = mergeCanonicalLocationsIntoAddresses(
            prev.mailingAddresses,
            [],
            locations,
            { mobilePhone: prev.phone, email1: prev.email }
          );
          return {
            ...prev,
            mailingAddresses: merged
          };
        });
      }
    } catch (err) {
      console.warn("[CRM] Billing locations fetch warning:", err);
    }
  }, []);

  // Load canonical dependants / child customers
  const loadCustomerDependants = useCallback(async (customerId: string) => {
    if (!customerId || customerId.startsWith("cust-draft-")) return;
    try {
      const deps = await apiFetchV1<any[]>(`/crm/customers/${customerId}/dependants`);
      if (Array.isArray(deps)) {
        setCurrentCustomer(prev => {
          if (prev.id !== customerId) return prev;
          return { ...prev, dependants: deps };
        });
      }
    } catch (err) {
      console.warn("[CRM] Customer dependants fetch warning:", err);
    }
  }, []);

  // Load canonical GST registrations for customer
  const loadCustomerGstRegistrations = useCallback(async (customerId: string) => {
    if (!customerId || customerId.startsWith("cust-draft-")) return;
    try {
      setIsLoadingGstRegistrations(true);
      const regs = await apiFetchV1<any[]>(`/crm/customers/${customerId}/gst-registrations`);
      if (Array.isArray(regs)) {
        setCustomerGstRegistrations(regs);
        if (regs.length > 0) {
          setGstRegistrations(regs.map(r => ({
            id: r.id,
            gstin: r.gstin,
            state: r.stateName || r.state_name || "Maharashtra",
            stateCode: r.stateCode || r.state_code || "",
            registrationType: r.registrationType || r.registration_type || "Regular",
            status: (r.isActive ?? r.is_active) ? "Active" : "Inactive",
            isPrimary: Boolean(r.isPrimary ?? r.is_primary)
          })));
        }
      }
    } catch (err) {
      console.warn("[CRM] Customer GST registrations fetch warning:", err);
    } finally {
      setIsLoadingGstRegistrations(false);
    }
  }, []);

  useEffect(() => {
    if (currentCustomer?.id) {
      loadCompanyRelationships(currentCustomer.id);
      loadCreditExposure(currentCustomer.id);
      loadDeliveryLocations(currentCustomer.id);
      loadBillingLocations(currentCustomer.id);
      loadCustomerDependants(currentCustomer.id);
      loadCustomerGstRegistrations(currentCustomer.id);
    }
  }, [
    currentCustomer?.id,
    loadCompanyRelationships,
    loadCreditExposure,
    loadDeliveryLocations,
    loadBillingLocations,
    loadCustomerDependants,
    loadCustomerGstRegistrations
  ]);

  const handleUpdateCompanyRelationship = async (relId: string, updates: Partial<CustomerCompanyRelationship>) => {
    setCompanyRelationships(prev =>
      prev.map(r => (r.id === relId ? { ...r, ...updates } : r))
    );

    // Sync to active customer state
    if (updates.credit_limit !== undefined || updates.creditLimit !== undefined) {
      const newLimit = Number(updates.credit_limit ?? updates.creditLimit ?? 0);
      handleFieldChange("creditLimit", newLimit);
    }
    if (updates.credit_days !== undefined || updates.creditDays !== undefined) {
      const newDays = Number(updates.credit_days ?? updates.creditDays ?? 0);
      handleFieldChange("creditDays", newDays);
    }
    if (updates.customer_group_id !== undefined || updates.customerGroupId !== undefined) {
      const newGrp = String(updates.customer_group_id ?? updates.customerGroupId);
      handleFieldChange("customerGroupId", newGrp);
      handleFieldChange("customer_group_id", newGrp);
    }

    // Persist to backend if real ID
    if (currentCustomer.id && !currentCustomer.id.startsWith("cust-draft-") && !relId.startsWith("rel-COMP-")) {
      try {
        const payload: any = {};
        if (updates.credit_limit !== undefined || updates.creditLimit !== undefined) {
          payload.credit_limit = Number(updates.credit_limit ?? updates.creditLimit);
        }
        if (updates.credit_days !== undefined || updates.creditDays !== undefined) {
          payload.credit_days = Number(updates.credit_days ?? updates.creditDays);
        }
        if (updates.credit_hold !== undefined || updates.creditHold !== undefined) {
          payload.credit_hold = Boolean(updates.credit_hold ?? updates.creditHold);
        }
        if (updates.customer_group_id !== undefined || updates.customerGroupId !== undefined) {
          payload.customer_group_id = updates.customer_group_id ?? updates.customerGroupId;
        }
        if (updates.status !== undefined) {
          payload.status = updates.status;
        }

        await apiFetchV1(`/crm/customers/${currentCustomer.id}/company-relationships/${relId}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
        loadCreditExposure(currentCustomer.id);
        onNotification?.("Commercial Policy Updated", "Operating entity terms saved to database.", "success");
      } catch (err: any) {
        onNotification?.("Update Warning", err.message || "Failed to update relationship in database.", "warning");
      }
    }
  };

  const handleAddCompanyRelationship = async (newRel: Partial<CustomerCompanyRelationship>) => {
    const compId = (newRel.company_id || newRel.companyId || "").trim();
    if (!compId) return;

    if (currentCustomer.id && !currentCustomer.id.startsWith("cust-draft-")) {
      try {
        const payload = {
          company_id: compId,
          customer_id: currentCustomer.id,
          customer_group_id: newRel.customer_group_id || newRel.customerGroupId || undefined,
          credit_limit: Number(newRel.credit_limit ?? newRel.creditLimit ?? 0),
          credit_days: Number(newRel.credit_days ?? newRel.creditDays ?? 0),
          credit_hold: Boolean(newRel.credit_hold ?? newRel.creditHold ?? false),
          status: newRel.status || "Active"
        };
        const created = await apiFetchV1<CustomerCompanyRelationship>(
          `/crm/customers/${currentCustomer.id}/company-relationships`,
          {
            method: "POST",
            body: JSON.stringify(payload)
          }
        );
        setCompanyRelationships(prev => [...prev, created]);
        setSelectedRelId(created.id);
        loadCreditExposure(currentCustomer.id);
        onNotification?.("Entity Added", `Commercial relationship created for ${compId}.`, "success");
      } catch (err: any) {
        onNotification?.("Creation Failed", err.message || "Failed to create commercial relationship.", "error");
      }
    } else {
      const localRel: CustomerCompanyRelationship = {
        id: `rel-${compId}-${Date.now()}`,
        customer_id: currentCustomer.id,
        company_id: compId,
        customer_group_id: newRel.customer_group_id || newRel.customerGroupId || "CG-Corporate",
        credit_limit: Number(newRel.credit_limit ?? newRel.creditLimit ?? 0),
        credit_days: Number(newRel.credit_days ?? newRel.creditDays ?? 0),
        credit_hold: Boolean(newRel.credit_hold ?? newRel.creditHold ?? false),
        status: newRel.status || "Active",
        is_active: true
      };
      setCompanyRelationships(prev => [...prev, localRel]);
      setSelectedRelId(localRel.id);
      onNotification?.("Entity Added", `Commercial relationship for ${compId} added locally.`, "info");
    }
  };

  const handleSave360CompanyRelationship = async (
    relationshipId: string,
    updates: Partial<CustomerCompanyRelationship>,
  ): Promise<boolean> => {
    if (!currentCustomer.id || currentCustomer.id.startsWith("cust-draft-") || relationshipId.startsWith("rel-COMP-")) {
      onNotification?.("Save customer first", "Company-specific credit terms require a saved customer and company relationship.", "warning");
      return false;
    }
    try {
      const saved = await apiFetchV1<CustomerCompanyRelationship>(
        `/crm/customers/${encodeURIComponent(currentCustomer.id)}/company-relationships/${encodeURIComponent(relationshipId)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            customer_group_id: updates.customer_group_id ?? updates.customerGroupId,
            credit_limit: Number(updates.credit_limit ?? updates.creditLimit ?? 0),
            credit_days: Number(updates.credit_days ?? updates.creditDays ?? 0),
            credit_hold: Boolean(updates.credit_hold ?? updates.creditHold),
            status: updates.status,
          }),
        },
      );
      setCompanyRelationships(previous => previous.map(relationship => relationship.id === relationshipId ? saved : relationship));
      await loadCreditExposure(currentCustomer.id);
      onNotification?.("Commercial terms saved", "The company-specific credit policy has been updated.", "success");
      return true;
    } catch (error: any) {
      onNotification?.("Commercial terms not saved", error?.message || "The company-specific credit policy could not be updated.", "error");
      return false;
    }
  };

  const handleCreate360CompanyRelationship = async (
    relationship: Partial<CustomerCompanyRelationship>,
  ): Promise<boolean> => {
    const companyId = String(relationship.company_id || relationship.companyId || "").trim();
    if (!companyId || !currentCustomer.id || currentCustomer.id.startsWith("cust-draft-")) {
      onNotification?.("Company required", "Save the customer and enter a valid operating company ID before adding terms.", "warning");
      return false;
    }
    try {
      const created = await apiFetchV1<CustomerCompanyRelationship>(
        `/crm/customers/${encodeURIComponent(currentCustomer.id)}/company-relationships`,
        {
          method: "POST",
          body: JSON.stringify({
            company_id: companyId,
            customer_id: currentCustomer.id,
            customer_group_id: relationship.customer_group_id ?? relationship.customerGroupId ?? "CG-Corporate",
            credit_limit: Number(relationship.credit_limit ?? relationship.creditLimit ?? 0),
            credit_days: Number(relationship.credit_days ?? relationship.creditDays ?? 0),
            credit_hold: Boolean(relationship.credit_hold ?? relationship.creditHold),
            status: relationship.status || "Active",
          }),
        },
      );
      setCompanyRelationships(previous => [...previous, created]);
      setSelectedRelId(created.id);
      await loadCreditExposure(currentCustomer.id);
      onNotification?.("Commercial terms added", `Company terms were added for ${companyId}.`, "success");
      return true;
    } catch (error: any) {
      onNotification?.("Commercial terms not added", error?.message || "The company-specific credit policy could not be created.", "error");
      return false;
    }
  };

  const handleStoreAssignedFrom360 = async (store: StoreCodeLookupItem) => {
    const customerId = currentCustomerRef.current.id;
    await loadDeliveryLocations(customerId);
    window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
    onNotification?.("Store location saved", `${store.store_name} (${store.store_code}) is now linked to this customer.`, "success");
  };

  const handleManageCustomerHierarchy = () => {
    if (!currentCustomer.id || currentCustomer.id.startsWith("cust-draft-")) {
      onNotification?.("Save customer first", "Customer hierarchy can be managed after this customer has been saved.", "warning");
      return;
    }
    setHierarchyModalCustomer({
      id: currentCustomer.id,
      code: currentCustomer.code || null,
      name: currentCustomer.name,
      mobile: currentCustomer.phone || null,
      customer_group_id: currentCustomer.customerGroupId || currentCustomer.customer_group_id || null,
      customer_group_name: null,
      status: currentCustomer.status || "Active",
      is_active: String(currentCustomer.status || "Active").toLowerCase() === "active",
      is_dependant: Boolean(currentCustomer.isDependant),
      parent_customer_id: currentCustomer.parentCustomerId || null,
      relationship_type: currentCustomer.isDependant ? "child" : "parent",
    });
  };

  const handleSave = async () => {
    if (!currentCustomer.name.trim()) {
      onNotification?.("Validation Error", "Customer Name is mandatory.", "error");
      return;
    }

    setIsSaving(true);
    try {
      const primaryAddress = currentCustomer.mailingAddresses?.find(address => address.isDefault) || currentCustomer.mailingAddresses?.[0];
      const primaryMobile = currentCustomer.phone?.trim() || primaryAddress?.mobilePhone?.trim();
      const cleanMobile = primaryMobile ? primaryMobile.replace(/\s+/g, "").replace(/-/g, "") : undefined;
      const cleanEmail = currentCustomer.email?.trim() || primaryAddress?.email1?.trim() || undefined;
      const cleanGstin = currentCustomer.gstin?.trim() || undefined;
      const cleanName = currentCustomer.name.trim();
      const cleanCode = currentCustomer.code?.trim() || undefined;

      const existingInList = customers.find(c =>
        (c.id === currentCustomer.id && !c.id.startsWith("cust-draft-") && !c.id.startsWith("cust-1")) ||
        (c.code && currentCustomer.code && c.code.trim().toUpperCase() === currentCustomer.code.trim().toUpperCase() && !c.id.startsWith("cust-draft-"))
      );
      const targetBackendId = existingInList ? existingInList.id : currentCustomer.id;
      const isExistingInBackend = Boolean(existingInList) && !targetBackendId.startsWith("cust-draft-") && !targetBackendId.startsWith("cust-1");

      const resolvedCustomerGroupId = currentCustomer.customerGroupId || currentCustomer.customer_group_id || (
        currentCustomer.customerType === "Corporate" || currentCustomer.customerType === "Wholesale" ? "CG-Corporate" : (currentCustomer.customerType === "VIP" ? "CG-LargeRetail" : "CG-Retail")
      );

      const backendPayload: any = {
        name: cleanName,
        code: cleanCode,
        mobile: cleanMobile,
        email: cleanEmail,
        gst_number: cleanGstin,
        customer_group_id: resolvedCustomerGroupId,
        price_group: currentCustomer.priceGroup || undefined,
        price_group_code: currentCustomer.priceGroup ? currentCustomer.priceGroup.split("#")[0].trim().toUpperCase() : undefined,
        payment_category: currentCustomer.paymentCategory || null,
        payment_term: currentCustomer.paymentTerm && currentCustomer.paymentTerm !== "Policy Not Configured"
          ? currentCustomer.paymentTerm
          : null,
        default_sales_channel: currentCustomer.defaultSalesChannel || null,
        require_po_number: currentCustomer.requirePoNumber ?? null,
        allow_cash_bill: Boolean(currentCustomer.allowCashBill),
        allow_credit_invoice: Boolean(currentCustomer.allowCreditInvoice),
        pricing_basis: currentCustomer.pricingBasis || currentCustomer.pricing_basis || "MRP",
        allow_promotions_on_rate: Boolean(currentCustomer.allowPromotionsOnRate ?? currentCustomer.allow_promotions_on_rate),
        is_tax_inclusive: Boolean(currentCustomer.isTaxInclusive ?? currentCustomer.is_tax_inclusive),
        show_child_customers_in_billing: Boolean(currentCustomer.showChildCustomersInBilling ?? currentCustomer.show_child_customers_in_billing),
        outstanding: Number(currentCustomer.creditUsed || 0),
        status: currentCustomer.status || "Active",
        tags: [currentCustomer.customerType || "Retail", "B2B"].filter(Boolean),
        customer_type: currentCustomer.customerType || "Retail",
        environment: currentCustomer.environment || "Retail",
        pan_number: currentCustomer.panNumber?.trim().toUpperCase() || undefined,
        company_code: currentCustomer.companyCode || undefined,
        profile_notes: currentCustomer.profileNotes || undefined,
        religion: currentCustomer.religion || undefined,
        ethnicity: currentCustomer.ethnicity || undefined,
        age_group: currentCustomer.ageGroup || undefined,
        profession: currentCustomer.profession || undefined,
        flat_file_format: currentCustomer.flatFileFormat || undefined,
        delimiter: currentCustomer.delimiter || undefined,
        buying_factor: Number(currentCustomer.buyingFactor ?? 1),
        selling_factor: Number(currentCustomer.sellingFactor ?? 1),
        lst_number: currentCustomer.lstNumber || undefined,
        lst_date: currentCustomer.lstDate || undefined,
        cst_number: currentCustomer.cstNumber || undefined,
        cst_date: currentCustomer.cstDate || undefined,
        is_pre_sale_form_applicable: Boolean(currentCustomer.isPreSaleFormApplicable),
        pre_sale_form_name: currentCustomer.preSaleFormName || undefined,
        is_post_sale_form_applicable: Boolean(currentCustomer.isPostSaleFormApplicable),
        post_sale_form_name: currentCustomer.postSaleFormName || undefined,
        transport_mode: currentCustomer.transportMode || undefined,
        transport_code: currentCustomer.transportCode || undefined,
        transit_days: Number(currentCustomer.transitDays ?? 0),
        bank_code: currentCustomer.bankCode || undefined,
        bank_location: currentCustomer.bankLocation || undefined,
        retail_factor: Number(currentCustomer.retailFactor ?? 0),
        dealer_factor: Number(currentCustomer.dealerFactor ?? 0),
        destination_tax_type: currentCustomer.destinationTaxType || undefined,
        allow_dc_gen: Boolean(currentCustomer.allowDcGen),
        allow_misc_issue: Boolean(currentCustomer.allowMiscIssue),
        allow_misc_receipts: Boolean(currentCustomer.allowMiscReceipts),
        is_dependant: Boolean(currentCustomer.isDependant),
        parent_customer_id: currentCustomer.parentCustomerId || null,
        expected_modified_at: currentCustomer.updatedAt || undefined
      };

      let savedBackendCust: any = null;
      if (isExistingInBackend) {
        savedBackendCust = await apiFetchV1(`/crm/customers/${targetBackendId}`, {
          method: "PUT",
          body: JSON.stringify(backendPayload)
        });
      } else {
        savedBackendCust = await apiFetchV1("/crm/customers", {
          method: "POST",
          body: JSON.stringify(backendPayload)
        });
      }

      const rawSavedGstin = savedBackendCust?.gstNumber ?? savedBackendCust?.gst_number ?? savedBackendCust?.gstin ?? currentCustomer.gstin;
      const rawSavedLimit = savedBackendCust?.creditLimit ?? savedBackendCust?.credit_limit ?? currentCustomer.creditLimit;
      const rawSavedDays = savedBackendCust?.creditDays ?? savedBackendCust?.credit_days ?? currentCustomer.creditDays;
      const rawSavedTerm = savedBackendCust?.paymentTerm ?? savedBackendCust?.payment_term ?? currentCustomer.paymentTerm;
      const rawSavedGroupId = savedBackendCust?.customerGroupId ?? savedBackendCust?.customer_group_id ?? resolvedCustomerGroupId;
      const rawSavedBasis = savedBackendCust?.pricingBasis ?? savedBackendCust?.pricing_basis ?? currentCustomer.pricingBasis ?? "MRP";
      const rawSavedAllowPromo = savedBackendCust?.allowPromotionsOnRate ?? savedBackendCust?.allow_promotions_on_rate ?? currentCustomer.allowPromotionsOnRate ?? false;
      const rawSavedTaxInc = savedBackendCust?.isTaxInclusive ?? savedBackendCust?.is_tax_inclusive ?? currentCustomer.isTaxInclusive ?? true;

      const recordToSave: RetailCustomerRecord = {
        ...currentCustomer,
        id: savedBackendCust?.id || currentCustomer.id,
        code: savedBackendCust?.code || currentCustomer.code,
        name: savedBackendCust?.name || currentCustomer.name,
        phone: savedBackendCust?.mobile || currentCustomer.phone,
        gstin: rawSavedGstin !== undefined && rawSavedGstin !== null ? String(rawSavedGstin).trim() : "",
        customerGroupId: rawSavedGroupId,
        customer_group_id: rawSavedGroupId,
        pricingBasis: rawSavedBasis,
        pricing_basis: rawSavedBasis,
        allowPromotionsOnRate: rawSavedAllowPromo,
        allow_promotions_on_rate: rawSavedAllowPromo,
        isTaxInclusive: rawSavedTaxInc,
        is_tax_inclusive: rawSavedTaxInc,
        parentCustomerId: savedBackendCust?.parent_customer_id !== undefined
          ? savedBackendCust.parent_customer_id || ""
          : currentCustomer.parentCustomerId || "",
        primaryAccountCode: savedBackendCust?.primary_account_code !== undefined
          ? savedBackendCust.primary_account_code || ""
          : currentCustomer.primaryAccountCode,
        primaryAccountName: savedBackendCust?.primary_account_name !== undefined
          ? savedBackendCust.primary_account_name || ""
          : currentCustomer.primaryAccountName,
        parentShowChildCustomersInBilling: savedBackendCust?.parent_show_child_customers_in_billing !== undefined
          ? savedBackendCust.parent_show_child_customers_in_billing
          : currentCustomer.parentShowChildCustomersInBilling,
        isDependant: savedBackendCust?.is_dependant ?? currentCustomer.isDependant,
        showChildCustomersInBilling: savedBackendCust?.show_child_customers_in_billing ?? savedBackendCust?.showChildCustomersInBilling ?? currentCustomer.showChildCustomersInBilling ?? false,
        show_child_customers_in_billing: savedBackendCust?.show_child_customers_in_billing ?? savedBackendCust?.showChildCustomersInBilling ?? currentCustomer.show_child_customers_in_billing ?? false,
        creditLimit: rawSavedLimit !== undefined && rawSavedLimit !== null ? Number(rawSavedLimit) : 0,
        creditDays: rawSavedDays !== undefined && rawSavedDays !== null ? Number(rawSavedDays) : 0,
        paymentTerm: rawSavedTerm !== undefined && rawSavedTerm !== null && String(rawSavedTerm).trim() !== ""
          ? String(rawSavedTerm).trim()
          : (rawSavedDays && Number(rawSavedDays) > 0 ? `Net ${rawSavedDays}` : "Policy Not Configured"),
        updatedAt: new Date().toISOString().split("T")[0]
      };

      try {
        recordToSave.mailingAddresses = await syncCanonicalCustomerLocations(
          savedBackendCust?.id || currentCustomer.id,
          currentCustomer.mailingAddresses
        );
      } catch (locErr) {
        console.warn("[Customer Master Location Sync Warning]:", locErr);
      }

      const savedId = recordToSave.id;
      const savedCode = recordToSave.code;

      const updated = [...customers];
      const existingIndex = updated.findIndex(c => c.id === currentCustomer.id || (Boolean(currentCustomer.code) && c.code === currentCustomer.code) || c.id === savedId || c.code === savedCode);

      let savedIndex: number;
      if (existingIndex >= 0) {
        updated[existingIndex] = recordToSave;
        savedIndex = existingIndex;
      } else {
        updated.push(recordToSave);
        savedIndex = updated.length - 1;
      }

      setActiveCustomerId(savedId);
      activeCustomerIdRef.current = savedId;
      setCurrentIndex(savedIndex);
      setCustomers(updated);
      setCurrentCustomer(recordToSave);
      currentCustomerRef.current = recordToSave;
      originalCustomerRef.current = JSON.parse(JSON.stringify(recordToSave));
      setIsDirty(false);
      isDirtyRef.current = false;
      setLifecycleMode("view");

      cacheCustomersSession(updated);

      window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
      onNotification?.(
        "Customer Saved",
        `Customer account ${recordToSave.name} (${recordToSave.code}) saved successfully.`,
        "success"
      );
    } catch (err: any) {
      console.error("[Customer Master Save Error]:", err);
      const rawErrMsg = String(err?.detail?.message || err?.message || err || "");
      let errorTitle = "Save Failed";
      let errorExplanation = "Failed to persist customer details to backend database.";
      let suggestedAction = "Please verify your entries and try again.";

      if (rawErrMsg.includes("CONCURRENT_MODIFICATION_DETECTED") || rawErrMsg.includes("modified by another session")) {
        errorTitle = "Concurrent Modification Detected";
        errorExplanation = "This customer account was updated in another session. Please review changes before re-saving.";
        suggestedAction = "Your current form edits have been preserved so your work is not lost.";
      } else if (rawErrMsg.includes("DUPLICATE_CUSTOMER") || rawErrMsg.includes("already recorded") || rawErrMsg.includes("already registered")) {
        errorTitle = "Duplicate Customer Account";
        const reasonMatch = rawErrMsg.match(/['"]reason['"]:\s*['"]([^'"]+)['"]/);
        errorExplanation = reasonMatch ? reasonMatch[1] : "A customer profile with this mobile number, GSTIN, or customer code is already registered in the system.";
        suggestedAction = "Please search and open the existing customer profile to update details, or provide distinct credentials.";
      } else if (rawErrMsg.toLowerCase().includes("mobile number already exists")) {
        errorTitle = "Mobile Number In Use";
        errorExplanation = "A customer with this mobile number is already registered in the system.";
        suggestedAction = "Please provide a distinct mobile number or update the existing customer profile.";
      } else if (rawErrMsg) {
        errorExplanation = rawErrMsg;
      }

      onNotification?.(
        errorTitle,
        `${errorExplanation} ${suggestedAction}`,
        "error"
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleEdit = () => {
    originalCustomerRef.current = JSON.parse(JSON.stringify(currentCustomer));
    setIsDirty(false);
    isDirtyRef.current = false;
    setLifecycleMode("edit");
    onNotification?.(
      "Edit Mode Enabled",
      `Editing customer account "${currentCustomer.name || currentCustomer.code}". Save to apply your changes or cancel to discard them.`,
      "info"
    );
  };

  const executeCancelEdit = () => {
    setDiscardConfirm(null);
    if (originalCustomerRef.current) {
      setCurrentCustomer(JSON.parse(JSON.stringify(originalCustomerRef.current)));
      currentCustomerRef.current = originalCustomerRef.current;
    }
    setIsDirty(false);
    isDirtyRef.current = false;
    setLifecycleMode("view");
    onNotification?.("Modifications Discarded", "Customer record returned to view mode.", "info");
  };

  const handleCancelEdit = () => {
    if (isDirty) {
      setDiscardConfirm({
        title: "Discard Unsaved Changes?",
        message: "You have unsaved changes. Discard all modifications and return to view mode?",
        onConfirm: executeCancelEdit,
      });
      return;
    }
    executeCancelEdit();
  };

  const executeStartCustomerDraft = (parent?: RetailCustomerRecord) => {
    setDiscardConfirm(null);
    const draft: RetailCustomerRecord = {
      ...createEmptyCustomer(1),
      id: `cust-draft-${Date.now()}`,
      code: "",
      isDependant: Boolean(parent),
      primaryAccountCode: parent?.code || "",
      primaryAccountName: parent?.name || "",
      parentCustomerId: parent?.id || "",
    };
    setCurrentCustomer(draft);
    currentCustomerRef.current = draft;
    originalCustomerRef.current = null;
    setActiveCustomerId(draft.id);
    activeCustomerIdRef.current = draft.id;
    setIsDirty(false);
    isDirtyRef.current = false;
    setLifecycleMode("edit");
    setViewMode("360");
  };

  const handleNew = () => startCustomerDraft();

  const handleOpenAddChildCustomer = () => {
    if (!currentCustomer.id || currentCustomer.id.startsWith("cust-draft-")) {
      onNotification?.("Parent Account Required", "Save or select an existing customer account before adding a child account.", "warning");
      return;
    }
    startCustomerDraft(currentCustomer);
  };

  const handleOpenDeactivate = () => {
    setIsDeactivateModalOpen(true);
  };

  const handleDuplicate = () => {
    const newCode = `${currentCustomer.code || "CUST"}-COPY`;
    const duplicated: RetailCustomerRecord = {
      ...JSON.parse(JSON.stringify(currentCustomer)),
      id: `cust-draft-${Date.now()}`,
      code: newCode,
      name: `${currentCustomer.name || "Customer"} (Copy)`,
      shortName: `${currentCustomer.shortName || currentCustomer.name || "Customer"} (Copy)`,
      status: "Active",
      createdAt: new Date().toISOString().split("T")[0],
      updatedAt: new Date().toISOString().split("T")[0]
    };
    setCurrentCustomer(duplicated);
    currentCustomerRef.current = duplicated;
    setIsDirty(true);
    isDirtyRef.current = true;
    setLifecycleMode("edit");
    onNotification?.(
      "Customer Record Duplicated",
      `Created duplicate draft with code ${newCode}. Press Save to persist to database.`,
      "info"
    );
  };

  const handleSaveAndNew = async () => {
    await handleSave();
    handleNew();
  };

  const handleCustomerDeactivated = (updatedRecord: RetailCustomerRecord) => {
    setCurrentCustomer(updatedRecord);
    currentCustomerRef.current = updatedRecord;
    const updated = [...customers];
    const idx = updated.findIndex(c => c.id === updatedRecord.id);
    if (idx >= 0) {
      updated[idx] = updatedRecord;
      setCustomers(updated);
      cacheCustomersSession(updated);
    }
    window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
  };

  const handleReactivate = async () => {
    try {
      if (!currentCustomer.id.startsWith("cust-draft-")) {
        await apiFetchV1(`/crm/customers/${currentCustomer.id}/reactivate`, {
          method: "POST"
        });
      }
      const updatedRecord: RetailCustomerRecord = {
        ...currentCustomer,
        status: "Active",
        updatedAt: new Date().toISOString().split("T")[0]
      };
      setCurrentCustomer(updatedRecord);
      currentCustomerRef.current = updatedRecord;
      const updated = [...customers];
      const idx = updated.findIndex(c => c.id === updatedRecord.id);
      if (idx >= 0) {
        updated[idx] = updatedRecord;
        setCustomers(updated);
        cacheCustomersSession(updated);
      }
      window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
      onNotification?.(
        "Account Reactivated",
        `Customer "${currentCustomer.name}" (${currentCustomer.code}) is now Active. Full transaction privileges restored.`,
        "success"
      );
    } catch (err: any) {
      console.error("[Customer Master] Reactivation error:", err);
      const msg = err?.detail?.message || err?.message || "Failed to reactivate customer account.";
      onNotification?.("Reactivation Failed", String(msg), "error");
    }
  };

  const handleOpenDelete = () => {
    setIsDeleteConfirmationModalOpen(true);
  };

  const handleCustomerDeleted = (deletedId: string) => {
    const filtered = customers.filter(c => c.id !== deletedId);
    setCustomers(filtered);
    cacheCustomersSession(filtered);
    window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
    const nextIdx = Math.max(0, Math.min(currentIndex, filtered.length - 1));
    setCurrentIndex(nextIdx);
    if (filtered[nextIdx]) {
      setActiveCustomerId(filtered[nextIdx].id);
      activeCustomerIdRef.current = filtered[nextIdx].id;
      setCurrentCustomer(JSON.parse(JSON.stringify(filtered[nextIdx])));
      currentCustomerRef.current = filtered[nextIdx];
      originalCustomerRef.current = JSON.parse(JSON.stringify(filtered[nextIdx]));
      setIsDirty(false);
      isDirtyRef.current = false;
      setLifecycleMode("view");
    } else {
      const draft = createEmptyCustomer(1);
      setCurrentCustomer(draft);
      currentCustomerRef.current = draft;
      setIsDirty(false);
      isDirtyRef.current = false;
      setLifecycleMode("view");
    }
  };

  const handleCustomerMerged = (result: CustomerMergeResult) => {
    const sourceId = result.sourceCustomerId || result.source_customer_id || "";
    const targetId = result.targetCustomerId || result.target_customer_id || "";
    const consolidatedOutstanding = result.consolidated_outstanding ?? 0;
    const mergedTimestamp = result.mergedAt || result.merged_at || new Date().toISOString();
    const sourceCode = result.source_code || "Source";
    const targetName = result.target_name || currentCustomer.name;
    const reassignedCount = result.reassigned_records_count ?? 
      (result.reassignedRecords ? Object.values(result.reassignedRecords).reduce((a, b) => a + b, 0) : 
       result.reassigned_records ? Object.values(result.reassigned_records).reduce((a, b) => a + b, 0) : 0);

    // 1. Remove retired source customer from local customers array
    const filtered = customers.filter(c => c.id !== sourceId);
    
    // 2. Update target customer outstanding and timestamp if current is target
    const updated = filtered.map(c => {
      if (c.id === targetId) {
        return {
          ...c,
          credit_balance: consolidatedOutstanding,
          creditBalance: consolidatedOutstanding,
          closingBalance: consolidatedOutstanding,
          outstanding: consolidatedOutstanding,
          updated_at: mergedTimestamp,
          updatedAt: mergedTimestamp
        };
      }
      return c;
    });

    setCustomers(updated);
    cacheCustomersSession(updated);
    window.dispatchEvent(new CustomEvent("smriti_customer_updated"));

    // Update current customer if currently loaded
    if (currentCustomer.id === targetId) {
      setCurrentCustomer(prev => ({
        ...prev,
        credit_balance: consolidatedOutstanding,
        creditBalance: consolidatedOutstanding,
        closingBalance: consolidatedOutstanding,
        outstanding: consolidatedOutstanding,
        updated_at: mergedTimestamp,
        updatedAt: mergedTimestamp
      }));
    }

    onNotification?.(
      "Customer Accounts Consolidated",
      `Source customer (${sourceCode}) was merged into ${targetName}. Reassigned ${reassignedCount} records. Outstanding balance consolidated to ₹${consolidatedOutstanding.toLocaleString("en-IN", { minimumFractionDigits: 2 })}.`,
      "success"
    );
  };

  const handleEnterpriseCustomerSelected = (selected: RetailCustomerRecord) => {
    // Check if customer already exists in local list
    const existingIdx = customers.findIndex(c => c.id === selected.id || c.code === selected.code);
    if (existingIdx >= 0) {
      setCurrentIndex(existingIdx);
      setActiveCustomerId(selected.id);
      activeCustomerIdRef.current = selected.id;
      setCurrentCustomer(JSON.parse(JSON.stringify(customers[existingIdx])));
      currentCustomerRef.current = customers[existingIdx];
      originalCustomerRef.current = JSON.parse(JSON.stringify(customers[existingIdx]));
    } else {
      // Append newly linked enterprise customer to active list
      const updated = [...customers, selected];
      setCustomers(updated);
      cacheCustomersSession(updated);
      const newIdx = updated.length - 1;
      setCurrentIndex(newIdx);
      setActiveCustomerId(selected.id);
      activeCustomerIdRef.current = selected.id;
      setCurrentCustomer(JSON.parse(JSON.stringify(selected)));
      currentCustomerRef.current = selected;
      originalCustomerRef.current = JSON.parse(JSON.stringify(selected));
      window.dispatchEvent(new CustomEvent("smriti_customer_updated"));
    }
    setIsDirty(false);
    isDirtyRef.current = false;
    setLifecycleMode("view");
  };

  const startCustomerDraft = (parent?: RetailCustomerRecord) => {
    if (isDirty) {
      setDiscardConfirm({
        title: "Create New Customer?",
        message: "Discard unsaved changes on the current customer record and start a new customer?",
        onConfirm: () => executeStartCustomerDraft(parent),
      });
      return;
    }
    executeStartCustomerDraft(parent);
  };

  const executeNavigateIndex = (newIdx: number) => {
    setDiscardConfirm(null);
    const target = customers[newIdx];
    if (target) {
      setCurrentIndex(newIdx);
      setActiveCustomerId(target.id);
      activeCustomerIdRef.current = target.id;
      setCurrentCustomer(JSON.parse(JSON.stringify(target)));
      currentCustomerRef.current = target;
      originalCustomerRef.current = JSON.parse(JSON.stringify(target));
      setIsDirty(false);
      isDirtyRef.current = false;
      setLifecycleMode("view");
    }
  };

  const handlePrev = () => {
    if (currentIndex > 0) {
      const newIdx = currentIndex - 1;
      if (isDirty) {
        setDiscardConfirm({
          title: "Discard Changes & Navigate?",
          message: "You have unsaved customer changes. Discard them and load the previous customer?",
          onConfirm: () => executeNavigateIndex(newIdx),
        });
        return;
      }
      executeNavigateIndex(newIdx);
    }
  };

  const handleNext = () => {
    if (currentIndex < customers.length - 1) {
      const newIdx = currentIndex + 1;
      if (isDirty) {
        setDiscardConfirm({
          title: "Discard Changes & Navigate?",
          message: "You have unsaved customer changes. Discard them and load the next customer?",
          onConfirm: () => executeNavigateIndex(newIdx),
        });
        return;
      }
      executeNavigateIndex(newIdx);
    }
  };

  const customerExportColumns = useMemo<ExportColumnDefinition[]>(() => [
    { key: "code", label: "Customer Code", datatype: "text", width: 12 },
    { key: "name", label: "Customer Name", datatype: "text", width: 25 },
    { key: "mobile", label: "Mobile No.", datatype: "text", width: 15 },
    { key: "email", label: "Email Address", datatype: "text", width: 22 },
    { key: "customerCategory", label: "Category", datatype: "text", width: 15 },
    { key: "creditLimit", label: "Credit Limit", datatype: "currency", isSummary: true, width: 14 },
    { key: "currentBalance", label: "Current Balance", datatype: "currency", isSummary: true, width: 14 },
    { key: "loyaltyPoints", label: "Loyalty Points", datatype: "number", isSummary: true, width: 12 },
    { key: "city", label: "City", datatype: "text", width: 15 },
    { key: "state", label: "State", datatype: "text", width: 15 },
    { key: "gstin", label: "GSTIN", datatype: "text", width: 18 },
    { key: "status", label: "Status", datatype: "text", width: 10 },
  ], []);

  const directoryExportColumns = useMemo<ExportColumnDefinition[]>(() => [
    { key: "code", label: "Customer Code", datatype: "text", width: 18 },
    { key: "name", label: "Customer Name", datatype: "text", width: 32 },
    { key: "relationship_display", label: "Relationship", datatype: "text", width: 16 },
    { key: "parent_customer_display", label: "Parent Account", datatype: "text", width: 28 },
    { key: "child_count_display", label: "Child Accounts", datatype: "text", width: 14 },
    { key: "mobile", label: "Phone", datatype: "text", width: 16 },
    { key: "customer_group_name", label: "Customer Group", datatype: "text", width: 24 },
    { key: "status", label: "Status", datatype: "text", width: 12 },
  ], []);

  const directoryExportData = useMemo(() => {
    return directoryItems.map(item => {
      const parentName = item.parent_customer_name || item.primary_account_name;
      const parentCode = item.parent_customer_code || item.primary_account_code;
      const relType = item.relationship_type || ((item.child_count ?? 0) > 0 ? "parent" : (item.is_dependant || item.parent_customer_code || item.primary_account_code) ? "child" : "standalone");
      return {
        ...item,
        relationship_display: relType === "parent" ? "Parent" : relType === "child" ? "Child" : "Standalone",
        parent_customer_display: parentName ? `${parentName}${parentCode ? ` (${parentCode})` : ""}` : "—",
        child_count_display: relType === "parent" ? (item.child_count ?? 0) : "—"
      };
    });
  }, [directoryItems]);

  // ─── F2 Universal Lookup Architecture v2 — Screen Registration (Phase C Batch 1) ──
  // F2 pressed anywhere on this screen → entity=customer (Tier 3 screen default).
  // SmritiAdvancedCustomerSearchModal continues to be opened by Alt+S and UI buttons —
  // it is a domain-specific modal and is NOT replaced by Universal Lookup.
  // Adapter resolves by canonical id/code identity (same as SmritiAdvancedCustomerSearchModal
  // onSelectCustomer handler at JSX line ~757) — never by positional array index.
  const dispatcher = useF2Dispatcher();

  const custF2Adapter = useCallback((result: LookupResult) => {
    if (result.entity !== "customer") {
      if (process.env.NODE_ENV !== "production") {
        console.warn("[CustMasterWs][F2] FieldAdapter: unhandled entity:", result.entity);
      }
      return;
    }
    // Canonical identity resolution: match on id first, then code.
    // result.id is the Postgres UUID; result.record.code is the human-readable customer code.
    const lookupId   = result.id || (result.record?.id as string) || "";
    const lookupCode = (result.record?.code as string) || result.returnValue || "";
    const idx = customers.findIndex(
      c => (lookupId && c.id === lookupId) || (lookupCode && c.code === lookupCode)
    );
    if (idx >= 0) {
      const target = customers[idx];
      setCurrentIndex(idx);
      setActiveCustomerId(target.id);
      activeCustomerIdRef.current = target.id;
      setCurrentCustomer(JSON.parse(JSON.stringify(target)));
      currentCustomerRef.current = target;
      originalCustomerRef.current = JSON.parse(JSON.stringify(target));
      setIsDirty(false);
      isDirtyRef.current = false;
      setLifecycleMode("view");
      onNotification?.(
        "Customer Loaded",
        `Loaded catalogue record for ${target.name} (${target.code}).`,
        "info"
      );
    }
  }, [customers, onNotification]);

  useF2Screen({
    screenId: "CustMasterWs",
    defaultEntity: "customer",
    adapter: custF2Adapter,
  });

  // Keyboard Shortcuts Listener — F2 removed: now handled exclusively by F2DispatcherProvider.
  // F2 is a platform protocol; this screen registers via useF2Screen() above.
  // Alt+S continues to open SmritiAdvancedCustomerSearchModal (domain-specific, not Universal Lookup).
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === "Escape") {
          (e.target as HTMLElement).blur();
          if (lifecycleMode === "edit") {
            handleCancelEdit();
          }
          return;
        }
      }

      if (e.key === "Escape" && lifecycleMode === "edit") {
        e.preventDefault();
        handleCancelEdit();
        return;
      }

      if (e.ctrlKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      } else if (e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setIsSearchModalOpen(true);
      } else if (e.altKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleNew();
      } else if (e.altKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        handleEdit();
      } else if (e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleOpenDelete();
      } else if (isCorporate) {
        if (e.altKey && e.key === "1") {
          e.preventDefault();
          setActiveCorporateTab("identity");
          setCorporateWorkspaceMode("tabbed");
        } else if (e.altKey && e.key === "2") {
          e.preventDefault();
          setActiveCorporateTab("network");
          setCorporateWorkspaceMode("tabbed");
        } else if (e.altKey && e.key === "3") {
          e.preventDefault();
          setActiveCorporateTab("addresses");
          setCorporateWorkspaceMode("tabbed");
        } else if (e.altKey && e.key === "4") {
          e.preventDefault();
          setActiveCorporateTab("commercial");
          setCorporateWorkspaceMode("tabbed");
        } else if (e.altKey && e.key === "5") {
          e.preventDefault();
          setActiveCorporateTab("integrations");
          setCorporateWorkspaceMode("tabbed");
        } else if (e.altKey && e.key === "6") {
          e.preventDefault();
          setActiveCorporateTab("audit");
          setCorporateWorkspaceMode("tabbed");
        }
      } else if (e.altKey && e.key === "1") {
        e.preventDefault();
        setActiveTab("form");
      } else if (e.altKey && e.key === "2") {
        e.preventDefault();
        setActiveTab("retail");
      } else if (e.altKey && e.key === "3") {
        e.preventDefault();
        setActiveTab("additional");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentCustomer, customers, currentIndex]);

  const handleSelectCustomerByIdOrCode = (identifier: string) => {
    const clean = identifier.trim();
    const idx = customers.findIndex(
      (c) => c.id === clean || (c.code && c.code.toUpperCase() === clean.toUpperCase())
    );
    if (idx !== -1) {
      const found = customers[idx];
      setCurrentIndex(idx);
      setActiveCustomerId(found.id);
      activeCustomerIdRef.current = found.id;
      setCurrentCustomer(JSON.parse(JSON.stringify(found)));
      currentCustomerRef.current = found;
      setIsDirty(false);
      isDirtyRef.current = false;
      setViewMode("360");
      onNotification?.("Account Loaded", `Loaded customer account ${found.code} - ${found.name}.`, "info");
    } else {
      apiFetchV1<any>(`/crm/customers/${encodeURIComponent(clean)}`)
        .then((bCust) => {
          if (bCust) {
            const mapped = mapBackendCustomerToRecord(bCust);
            setCurrentCustomer(mapped);
            setViewMode("360");
            onNotification?.("Account Loaded", `Loaded customer record ${mapped.code} - ${mapped.name}.`, "info");
          }
        })
        .catch(() => {
          onNotification?.("Customer Lookup", `Customer account '${clean}' is not yet loaded in active cache.`, "info");
        });
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#f7f9fb] dark:bg-[#191c1e] text-[#191c1e] dark:text-[#eff1f3] overflow-hidden">
      {viewMode === "360" ? (
        <div className="flex-1 overflow-y-auto">
          <React.Suspense fallback={<div role="status" className="p-4 text-sm text-slate-500">Loading customer profile…</div>}>
            <LazyCorporateCustomer360
              customerId={currentCustomer?.id || ""}
              customer={currentCustomer}
              onSave={handleSave}
              onDeactivate={handleOpenDeactivate}
              onEditCustomer={handleEdit}
              onCreateCustomer={handleNew}
              onCreateChildCustomer={handleOpenAddChildCustomer}
              onManageHierarchy={handleManageCustomerHierarchy}
              onStoreAssigned={handleStoreAssignedFrom360}
              companyRelationships={companyRelationships}
              onSaveCompanyRelationship={handleSave360CompanyRelationship}
              onCreateCompanyRelationship={handleCreate360CompanyRelationship}
              onCustomerChange={(field, value) => handleFieldChange(field, value)}
              onCancelEdit={handleCancelEdit}
              onSelectCustomer={item => {
                if (item.id === currentCustomer?.id) return;
                if (isDirty) {
                  setDiscardConfirm({
                    title: "Discard Unsaved Changes?",
                    message: "Discard unsaved customer changes and open another customer?",
                    onConfirm: () => {
                      setDiscardConfirm(null);
                      void handleOpenDirectoryCustomer(item, "360");
                    },
                  });
                  return;
                }
                void handleOpenDirectoryCustomer(item, "360");
              }}
              isSaving={isSaving}
              isDirty={isDirty}
              isEditing={lifecycleMode === "edit"}
            />
          </React.Suspense>
        </div>
      ) : (
        <>
          {/* ── Top Header & High-Density Action Bar ──────────────────────────────── */}
          <header className="px-6 py-3.5 bg-white dark:bg-[#131b2e] border-b border-[#c6c6cd] dark:border-[#45464d] flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-xs">
        
        {/* Title & Status Badges */}
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[#00355f] text-white rounded-xl shadow-xs">
            <Users size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-[#191c1e] dark:text-white uppercase tracking-wider">
                Customer Directory
              </h1>
            </div>
            <p className="text-[11px] text-[#515f74] dark:text-[#bec6e0]">
              Search, review, and manage customer accounts.
            </p>
          </div>
        </div>

        {/* Action Buttons Toolbar */}
        <div className="flex items-center gap-2">
          
          {/* Catalogue Record Navigator (< | >) */}
          {viewMode !== "directory" && <div className="flex items-center bg-[#f2f4f6] dark:bg-[#2d3133] border border-[#c6c6cd] dark:border-[#45464d] rounded-xl px-2 py-1 gap-1.5" aria-label="Catalogue record navigation">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentIndex === 0}
              className="p-1 text-[#515f74] hover:text-[#191c1e] dark:text-[#bec6e0] dark:hover:text-white disabled:opacity-30 rounded transition"
              title="Previous Customer Record"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="font-mono text-xs font-bold px-1.5 text-[#00355f] dark:text-[#8ebdf9]">
              {customers.length > 0 ? `Catalogue record ${currentIndex + 1} of ${customers.length}` : "Catalogue record 0 of 0"}
            </span>
            <button
              type="button"
              onClick={handleNext}
              disabled={currentIndex >= customers.length - 1}
              className="p-1 text-[#515f74] hover:text-[#191c1e] dark:text-[#bec6e0] dark:hover:text-white disabled:opacity-30 rounded transition"
              title="Next Customer Record"
            >
              <ChevronRight size={16} />
            </button>
          </div>}

          {viewMode !== "directory" && <div className="h-5 w-[1px] bg-[#c6c6cd] dark:bg-[#45464d] mx-1" />}

          {/* New Button */}
          <button
            type="button"
            onClick={handleNew}
            data-testid="new-customer-btn"
            className="px-3.5 py-2 bg-white dark:bg-[#2d3133] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0] rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs"
            title="Create New Customer Record (Alt+N)"
          >
            <Plus size={14} className="text-[#00355f] dark:text-[#8ebdf9]" />
            <span>New customer</span>
            <kbd className="text-[9px] px-1 bg-[#f2f4f6] dark:bg-[#191c1e] rounded text-[#76777d]">Alt+N</kbd>
          </button>

          {viewMode !== "directory" && lifecycleMode === "view" ? (
            <>
              {/* Edit Button */}
              <button
                type="button"
                onClick={handleEdit}
                data-testid="edit-customer-btn"
                className="px-3.5 py-2 bg-white dark:bg-[#2d3133] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0] rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs text-[#00355f] dark:text-[#8ebdf9]"
                title="Edit Current Customer Record (Alt+E)"
              >
                <Edit3 size={14} className="text-[#00355f] dark:text-[#8ebdf9]" />
                <span>Edit</span>
                <kbd className="text-[9px] px-1 bg-[#f2f4f6] dark:bg-[#191c1e] rounded text-[#76777d]">Alt+E</kbd>
              </button>

              {/* Deactivate / Reactivate Action */}
              {currentCustomer.status === "Active" ? (
                <button
                  type="button"
                  onClick={handleOpenDeactivate}
                  data-testid="deactivate-customer-btn"
                  className="px-3 py-2 bg-white dark:bg-[#2d3133] border border-amber-500/50 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs"
                  title="Deactivate Customer Account (Suspend Billing)"
                >
                  <PowerOff size={14} />
                  <span>Deactivate</span>
                </button>
              ) : viewMode !== "directory" ? (
                <button
                  type="button"
                  onClick={handleReactivate}
                  data-testid="reactivate-customer-btn"
                  className="px-3 py-2 bg-white dark:bg-[#2d3133] border border-emerald-500/50 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-2xs"
                  title="Reactivate Customer Account"
                >
                  <Power size={14} />
                  <span>Reactivate</span>
                </button>
              ) : null}

              {/* Delete Button (Pre-flight Safety Dialog) */}
              <button
                type="button"
                onClick={handleOpenDelete}
                data-testid="delete-customer-btn"
                className="p-2 border border-[#ba1a1a] text-[#ba1a1a] hover:bg-[#ffdad6] rounded-xl text-xs font-bold transition"
                title="Delete Customer Record (Alt+D)"
              >
                <Trash2 size={15} />
              </button>
            </>
          ) : (
            <>
              {/* Save Button */}
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                data-testid="save-customer-btn"
                className="px-4 py-2 bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] hover:bg-[#0f4c81] dark:hover:bg-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition shadow-xs disabled:opacity-60"
                title="Save Changes to Database (Ctrl+S)"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{isSaving ? "Saving..." : "Save"}</span>
                <kbd className="text-[9px] px-1 bg-white/20 dark:bg-black/20 rounded text-inherit">Ctrl+S</kbd>
              </button>

              {/* Cancel Changes Button */}
              <button
                type="button"
                onClick={handleCancelEdit}
                data-testid="cancel-edit-btn"
                className="px-3.5 py-2 bg-white dark:bg-[#2d3133] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold flex items-center gap-1.5 transition text-slate-700 dark:text-slate-200"
                title="Cancel Changes (Esc)"
              >
                <XCircle size={14} className="text-slate-400" />
                <span>Cancel</span>
                <kbd className="text-[9px] px-1 bg-[#f2f4f6] dark:bg-[#191c1e] rounded text-[#76777d]">Esc</kbd>
              </button>
            </>
          )}

          {/* More Menu Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMoreMenuOpen(prev => !prev)}
              className="px-3 py-2 bg-white dark:bg-[#2d3133] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0] rounded-xl text-xs font-bold flex items-center gap-1 transition shadow-2xs"
            >
              <span>More</span>
              <ChevronDown size={14} />
            </button>
            {isMoreMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-60 bg-white dark:bg-[#1e222d] border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg z-50 p-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setIsSearchModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Search size={14} className="text-[#00355f] dark:text-[#8ebdf9]" />
                  <span>Advanced Search (F2)</span>
                </button>
                <button
                  type="button"
                  data-testid="merge-customer-btn"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setIsMergeModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-blue-700 dark:text-blue-400"
                >
                  <GitMerge size={14} className="text-blue-500" />
                  <span>Merge Account (BD-2)</span>
                </button>
                <button
                  type="button"
                  data-testid="enterprise-search-btn"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setIsEnterpriseSearchOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 text-indigo-700 dark:text-indigo-400"
                >
                  <Globe2 size={14} className="text-indigo-500" />
                  <span>Enterprise Group Search (BD-4)</span>
                </button>
                <div className="px-1 py-1">
                  <ExportButton
                    moduleTitle="Customer Master"
                    columns={viewMode === "directory" ? directoryExportColumns : customerExportColumns}
                    data={viewMode === "directory" ? directoryExportData : customers}
                    selectedRows={viewMode === "directory" ? [] : [currentCustomer]}
                    totalRecordsCount={viewMode === "directory" ? directoryTotal : customers.length}
                    filteredRecordsCount={viewMode === "directory" ? directoryTotal : customers.length}
                    searchTerm={viewMode === "directory" ? directoryQuery : ""}
                    appliedFilters={viewMode === "directory" ? { status: directoryStatus, relationship: directoryRelationship } : {}}
                    companyName="SMRITI Retail"
                    onNotification={onNotification}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    setDirectoryRefreshVersion(version => version + 1);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Grid size={14} className="text-[#00355f] dark:text-[#8ebdf9]" />
                  <span>Refresh directory</span>
                </button>
              </div>
            )}
          </div>

        </div>

      </header>

      {/* ── Main Workspace Body ────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden flex flex-col p-5">
        
        {viewMode === "directory" ? (
          <CustomerDirectoryPanel
            directoryItems={directoryItems}
            directoryTotal={directoryTotal}
            directoryPage={directoryPage}
            directoryPageSize={directoryPageSize}
            directoryQuery={directoryQuery}
            directoryStatus={directoryStatus}
            directoryRelationship={directoryRelationship}
            directoryParentFilter={directoryParentFilter}
            directorySortBy={directorySortBy}
            directorySortDir={directorySortDir}
            isDirectoryLoading={isDirectoryLoading}
            directoryError={directoryError}
            onQueryChange={query => {
              setDirectoryQuery(query);
              setDirectoryPage(0);
            }}
            onRelationshipChange={rel => {
              setDirectoryRelationship(rel);
              setDirectoryPage(0);
            }}
            onStatusChange={status => {
              setDirectoryStatus(status);
              setDirectoryPage(0);
            }}
            onClearParentFilter={() => {
              setDirectoryParentFilter(null);
              setDirectoryPage(0);
            }}
            onFilterByParent={p => {
              setDirectoryParentFilter({ id: p.id, name: p.name, code: p.code || null });
              setDirectoryRelationship("all");
              setDirectoryPage(0);
            }}
            onToggleSort={handleToggleDirectorySort}
            onPageChange={setDirectoryPage}
            onOpenSearchModal={() => setIsSearchModalOpen(true)}
            onOpenHierarchy={setHierarchyModalCustomer}
            onOpenCustomer={(item, intent) => {
              void handleOpenDirectoryCustomer(item, intent);
            }}
          />
        ) : (
          /* Catalogue View Mode */
          isCorporate ? (
            /* Corporate Workspace View */
            <div className="flex-1 flex flex-col min-h-0 space-y-4">
              
              {/* Lifecycle Mode Banner */}
              {lifecycleMode === "view" ? (
                <div className="px-3.5 py-2 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 rounded-xl flex items-center justify-between text-xs text-sky-900 dark:text-sky-200 shrink-0 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Eye size={15} className="text-sky-600 dark:text-sky-400 shrink-0" />
                    <span><strong>View Mode (Read-Only)</strong>: Displaying saved corporate account data. Click Edit (Alt+E) to modify commercial terms or credentials.</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleEdit}
                    className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 transition shadow-2xs"
                  >
                    <Edit3 size={12} />
                    <span>Edit Account (Alt+E)</span>
                  </button>
                </div>
              ) : (
                <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-center justify-between text-xs text-amber-900 dark:text-amber-200 shrink-0 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Edit3 size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span><strong>Edit Mode Active</strong>: Modifying corporate master record. Press <kbd className="font-mono bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 rounded text-[10px]">Ctrl+S</kbd> to save or <kbd className="font-mono bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 rounded text-[10px]">Esc</kbd> to cancel.</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="px-2.5 py-1 bg-white dark:bg-amber-900/40 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 text-amber-800 dark:text-amber-200 rounded-lg font-bold text-[11px] flex items-center gap-1 transition shadow-2xs"
                    >
                      <XCircle size={12} />
                      <span>Cancel (Esc)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSaving}
                      className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 transition shadow-2xs disabled:opacity-60"
                    >
                      {isSaving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                      <span>Save Changes (Ctrl+S)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* A. Persistent Corporate Account Header */}
              <CorporateMasterAccountHeader
                customer={currentCustomer}
                creditExposure={creditExposure ?? undefined}
              />

              {/* B. Corporate Workspace Navigation Tabs */}
              <div className="flex items-center justify-between gap-2 border-b border-[#c6c6cd] dark:border-[#45464d] pb-2 shrink-0 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCorporateTab("identity");
                      if (corporateWorkspaceMode === "overview") {
                        document.getElementById("sec-identity")?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                      activeCorporateTab === "identity"
                        ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                        : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                    }`}
                  >
                    <FileText size={14} />
                    <span>1. Identity & Compliance</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveCorporateTab("network");
                      if (corporateWorkspaceMode === "overview") {
                        document.getElementById("sec-network")?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                      activeCorporateTab === "network"
                        ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                        : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                    }`}
                  >
                    <Users size={14} />
                    <span>2. Corporate Network</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveCorporateTab("addresses");
                      if (corporateWorkspaceMode === "overview") {
                        document.getElementById("sec-addresses")?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                      activeCorporateTab === "addresses"
                        ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                        : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                    }`}
                  >
                    <ShieldCheck size={14} />
                    <span>3. Addresses & Contacts</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveCorporateTab("commercial");
                      if (corporateWorkspaceMode === "overview") {
                        document.getElementById("sec-commercial")?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                      activeCorporateTab === "commercial"
                        ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                        : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                    }`}
                  >
                    <CreditCard size={14} />
                    <span>4. Commercial Terms</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveCorporateTab("integrations");
                      if (corporateWorkspaceMode === "overview") {
                        document.getElementById("sec-integrations")?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                      activeCorporateTab === "integrations"
                        ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                        : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                    }`}
                  >
                    <Layers size={14} />
                    <span>5. Integrations</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveCorporateTab("audit");
                      if (corporateWorkspaceMode === "overview") {
                        document.getElementById("sec-audit")?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                    className={`px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                      activeCorporateTab === "audit"
                        ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                        : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                    }`}
                  >
                    <History size={14} />
                    <span>6. Activity & Audit</span>
                  </button>
                </div>

                {/* Workspace Mode Switcher */}
                <div className="flex items-center bg-[#f2f4f6] dark:bg-[#2d3133] p-1 rounded-xl border border-[#c6c6cd] dark:border-[#45464d] gap-1">
                  <button
                    type="button"
                    onClick={() => setCorporateWorkspaceMode("overview")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                      corporateWorkspaceMode === "overview"
                        ? "bg-white dark:bg-[#191c1e] text-[#00355f] dark:text-[#8ebdf9] shadow-xs"
                        : "text-[#515f74] dark:text-[#bec6e0]"
                    }`}
                    title="Display All Corporate Panels in Structured Layout (Reference View)"
                  >
                    <Grid size={13} />
                    <span>Full Overview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCorporateWorkspaceMode("tabbed")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                      corporateWorkspaceMode === "tabbed"
                        ? "bg-white dark:bg-[#191c1e] text-[#00355f] dark:text-[#8ebdf9] shadow-xs"
                        : "text-[#515f74] dark:text-[#bec6e0]"
                    }`}
                    title="Focus on Selected Section Tab"
                  >
                    <Layers size={13} />
                    <span>Tab Focus</span>
                  </button>
                </div>
              </div>

              {/* Corporate Panels Container */}
              <div className="flex-1 overflow-y-auto pr-1">
                {corporateWorkspaceMode === "overview" ? (
                  <div className="space-y-6 pt-2 pb-12">
                    {/* Row 1: Identity & Compliance */}
                    <div id="sec-identity">
                      <CorporateIdentityCompliancePanel
                        customer={currentCustomer}
                        onChange={handleFieldChange}
                        gstRegistrations={gstRegistrations}
                        onSaveGstRegistration={handleSaveGstRegistration}
                        onDeleteGstRegistration={handleDeleteGstRegistration}
                        onOpenPriceListModal={() => setIsPriceGroupModalOpen(true)}
                        onOpenGroupsModal={() => setIsPriceGroupModalOpen(true)}
                      />
                    </div>

                    {/* Row 2: Corporate Network + Addresses & Contacts + Key Contacts */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <div id="sec-network" className="lg:col-span-1">
                        <CorporateNetworkPanel
                          customer={currentCustomer}
                          onChange={handleFieldChange}
                          onStoreAssigned={handleStoreAssigned}
                        />
                      </div>
                      <div id="sec-addresses" className="lg:col-span-2">
                        <CorporateAddressesContactsPanel
                          customer={currentCustomer}
                          onChange={handleFieldChange}
                          onOpenMailingModal={handleOpenMailingModal}
                        />
                      </div>
                    </div>

                    {/* Row 3: Commercial Terms + Integrations & Data Exchange */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                      <div id="sec-commercial" className="lg:col-span-7">
                        <React.Suspense fallback={<div role="status" className="p-3 text-sm text-slate-500">Loading commercial terms…</div>}>
                          <LazyCorporateCommercialTermsPanel
                            customer={currentCustomer}
                            onChange={handleFieldChange}
                            relationships={companyRelationships}
                            activeRelationshipId={selectedRelId}
                            onSelectRelationship={setSelectedRelId}
                            onUpdateRelationship={handleUpdateCompanyRelationship}
                            onAddRelationship={handleAddCompanyRelationship}
                            creditExposure={creditExposure ?? undefined}
                            isReadOnly={lifecycleMode === "view"}
                          />
                        </React.Suspense>
                      </div>
                      <div id="sec-integrations" className="lg:col-span-5">
                        <CorporateIntegrationsPanel
                          customer={currentCustomer}
                          onChange={handleFieldChange}
                        />
                      </div>
                    </div>

                    {/* Row 4: Activity & Audit Trail */}
                    <div id="sec-audit">
                      <CorporateActivityAuditPanel customer={currentCustomer} />
                    </div>
                  </div>
                ) : (
                  <div className="pt-2 pb-12">
                    {activeCorporateTab === "identity" && (
                      <CorporateIdentityCompliancePanel
                        customer={currentCustomer}
                        onChange={handleFieldChange}
                        gstRegistrations={gstRegistrations}
                        onSaveGstRegistration={handleSaveGstRegistration}
                        onDeleteGstRegistration={handleDeleteGstRegistration}
                        onOpenPriceListModal={() => setIsPriceGroupModalOpen(true)}
                        onOpenGroupsModal={() => setIsPriceGroupModalOpen(true)}
                      />
                    )}
                    {activeCorporateTab === "network" && (
                      <CorporateNetworkPanel
                        customer={currentCustomer}
                        onChange={handleFieldChange}
                        onStoreAssigned={handleStoreAssigned}
                      />
                    )}
                    {activeCorporateTab === "addresses" && (
                      <CorporateAddressesContactsPanel
                        customer={currentCustomer}
                        onChange={handleFieldChange}
                        onOpenMailingModal={handleOpenMailingModal}
                      />
                    )}
                    {activeCorporateTab === "commercial" && (
                      <React.Suspense fallback={<div role="status" className="p-3 text-sm text-slate-500">Loading commercial terms…</div>}>
                        <LazyCorporateCommercialTermsPanel
                          customer={currentCustomer}
                          onChange={handleFieldChange}
                          relationships={companyRelationships}
                          activeRelationshipId={selectedRelId}
                          onSelectRelationship={setSelectedRelId}
                          onUpdateRelationship={handleUpdateCompanyRelationship}
                          onAddRelationship={handleAddCompanyRelationship}
                          creditExposure={creditExposure ?? undefined}
                          isReadOnly={lifecycleMode === "view"}
                        />
                      </React.Suspense>
                    )}
                    {activeCorporateTab === "integrations" && (
                      <CorporateIntegrationsPanel
                        customer={currentCustomer}
                        onChange={handleFieldChange}
                      />
                    )}
                    {activeCorporateTab === "audit" && (
                      <CorporateActivityAuditPanel customer={currentCustomer} />
                    )}
                  </div>
                )}
              </div>

            </div>
          ) : (
            /* Retail 3-Tab View Mode */
            <div className="flex-1 flex flex-col min-h-0">
              
              {/* Lifecycle Mode Banner */}
              {lifecycleMode === "view" ? (
                <div className="mb-3 px-3.5 py-2 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 rounded-xl flex items-center justify-between text-xs text-sky-900 dark:text-sky-200 shrink-0 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Eye size={15} className="text-sky-600 dark:text-sky-400 shrink-0" />
                    <span><strong>View Mode (Read-Only)</strong>: Displaying saved customer account records. Field edits are locked.</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleEdit}
                    className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 transition shadow-2xs"
                  >
                    <Edit3 size={12} />
                    <span>Edit Customer (Alt+E)</span>
                  </button>
                </div>
              ) : (
                <div className="mb-3 px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-center justify-between text-xs text-amber-900 dark:text-amber-200 shrink-0 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Edit3 size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span><strong>Edit Mode Active</strong>: Unsaved changes will be highlighted. Press <kbd className="font-mono bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 rounded text-[10px]">Ctrl+S</kbd> to save or <kbd className="font-mono bg-amber-100 dark:bg-amber-900/60 px-1 py-0.5 rounded text-[10px]">Esc</kbd> to cancel.</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="px-2.5 py-1 bg-white dark:bg-amber-900/40 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 text-amber-800 dark:text-amber-200 rounded-lg font-bold text-[11px] flex items-center gap-1 transition shadow-2xs"
                    >
                      <XCircle size={12} />
                      <span>Cancel (Esc)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSaving}
                      className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 transition shadow-2xs disabled:opacity-60"
                    >
                      {isSaving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                      <span>Save Changes (Ctrl+S)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 3 Main Tabs Switcher */}
              <div className="flex items-center gap-2 border-b border-[#c6c6cd] dark:border-[#45464d] pb-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab("form")}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                    activeTab === "form"
                      ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                      : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                  }`}
                >
                  <FileText size={14} />
                  <span>1. {profileTabLabels.form}</span>
                  <kbd className="text-[9px] px-1 bg-black/10 rounded">Alt+1</kbd>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("retail")}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                    activeTab === "retail"
                      ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                      : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                  }`}
                >
                  <Heart size={14} />
                  <span>2. {profileTabLabels.retail}</span>
                  <kbd className="text-[9px] px-1 bg-black/10 rounded">Alt+2</kbd>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("additional")}
                  className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition ${
                    activeTab === "additional"
                      ? "bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] shadow-xs"
                      : "bg-white dark:bg-[#2d3133] text-[#515f74] dark:text-[#bec6e0] border border-[#c6c6cd] dark:border-[#45464d] hover:bg-[#eceef0]"
                  }`}
                >
                  <CreditCard size={14} />
                  <span>3. {profileTabLabels.additional}</span>
                  <kbd className="text-[9px] px-1 bg-black/10 rounded">Alt+3</kbd>
                </button>
              </div>

              {/* Tab Panels Content */}
              <div className="flex-1 overflow-y-auto pt-4 pr-1">
                {activeTab === "form" && (
                  <SmritiCustomerFormTab
                    customer={currentCustomer}
                    onChange={handleFieldChange}
                    onOpenMailingModal={handleOpenMailingModal}
                  />
                )}

                {activeTab === "retail" && (
                  <SmritiCustomerRetailDetailsTab
                    customer={currentCustomer}
                    onChange={handleFieldChange}
                  />
                )}

                {activeTab === "additional" && (
                  <SmritiCustomerAdditionalDetailsTab
                    customer={currentCustomer}
                    onChange={handleFieldChange}
                  />
                )}
              </div>

            </div>
          )
        )}

      </div>
    </>
  )}

      {/* ── Sub-Modals ──────────────────────────────────────────────────────── */}
      <SmritiCustomerMailingModal
        isOpen={isMailingModalOpen}
        onClose={() => setIsMailingModalOpen(false)}
        customerName={currentCustomer.name}
        addresses={currentCustomer.mailingAddresses}
        customerId={currentCustomer.id}
        gstRegistrations={customerGstRegistrations}
        isLoadingGstRegistrations={isLoadingGstRegistrations}
        onSaveAddresses={newAddrs => {
          handleFieldChange("mailingAddresses", newAddrs);
          if (newAddrs[0]) {
            handleFieldChange("phone", newAddrs[0].mobilePhone);
            handleFieldChange("email", newAddrs[0].email1);
          }
        }}
        onNotification={onNotification}
      />

      <SmritiAdvancedCustomerSearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        onSelectCustomer={selected => {
          setIsSearchModalOpen(false);
          void handleOpenDirectoryCustomer(selected);
        }}
      />

      <SmritiCustomerPriceGroupModal
        isOpen={isPriceGroupModalOpen}
        onClose={() => setIsPriceGroupModalOpen(false)}
        onSelectGroup={group => {
          handleFieldChange("priceGroup", `${group.code}#${group.description}`);
          setIsPriceGroupModalOpen(false);
        }}
      />

      <CustomerDeactivateModal
        isOpen={isDeactivateModalOpen}
        onClose={() => setIsDeactivateModalOpen(false)}
        customer={currentCustomer}
        onDeactivated={handleCustomerDeactivated}
        onNotification={onNotification}
      />

      <CustomerDeleteConfirmationModal
        isOpen={isDeleteConfirmationModalOpen}
        onClose={() => setIsDeleteConfirmationModalOpen(false)}
        customer={currentCustomer}
        onDeleted={handleCustomerDeleted}
        onSwitchToDeactivate={() => {
          setIsDeleteConfirmationModalOpen(false);
          setIsDeactivateModalOpen(true);
        }}
        onNotification={onNotification}
      />

      <CustomerMergeModal
        isOpen={isMergeModalOpen}
        onClose={() => setIsMergeModalOpen(false)}
        targetCustomer={currentCustomer}
        onMerged={handleCustomerMerged}
        onNotification={onNotification}
      />

      <EnterpriseCustomerSearchModal
        isOpen={isEnterpriseSearchOpen}
        onClose={() => setIsEnterpriseSearchOpen(false)}
        onSelectCustomer={handleEnterpriseCustomerSelected}
        onNotification={onNotification}
        currentUser={currentUser}
        currentCompanyId={(currentCustomer as any).companyId || (currentCustomer as any).company_id || "COMP-001"}
        currentCompanyCode={currentCustomer.companyCode || "001"}
      />

      <CustomerHierarchyModal
        isOpen={Boolean(hierarchyModalCustomer)}
        onClose={() => setHierarchyModalCustomer(null)}
        customerItem={hierarchyModalCustomer}
        onSelectCustomer={(item, intent = "view") => {
          setHierarchyModalCustomer(null);
          void handleOpenDirectoryCustomer(item, intent);
        }}
        onFilterDirectoryByParent={(parent) => {
          setHierarchyModalCustomer(null);
          setDirectoryParentFilter({ id: parent.id, name: parent.name, code: parent.code });
          setDirectoryRelationship("all");
          setDirectoryPage(0);
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(discardConfirm)}
        title={discardConfirm?.title ?? "Discard Changes?"}
        message={discardConfirm?.message ?? ""}
        confirmLabel="Discard"
        variant="warning"
        onConfirm={() => discardConfirm?.onConfirm()}
        onCancel={() => setDiscardConfirm(null)}
      />

    </div>
  );
};
