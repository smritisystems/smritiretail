/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.29.0
 * Created      : 2026-08-21
 * Modified     : 2026-08-21
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { 
  ItemMasterActiveSubTab, 
  ItemMasterCommonFieldValues, 
  ItemMasterGridRow, 
  DEFAULT_INITIAL_SELECTED_FIELDS,
  buildUnifiedItemMasterFields,
  validateProductAttributes,
  serializeProductAttributes,
  ItemMasterFieldDefinition
} from "./types.ts";
import { FieldSelectTab } from "./tabs/FieldSelectViewTab.tsx";
import { ItemDetailsGridTab } from "./tabs/ItemDetailsGridTab.tsx";
import { ItemMasterStudio } from "./ItemMasterStudio.tsx";
import { ItemSaveWarnDlg } from "./modals/ItemSaveWarnDlg.tsx";
import { ItemMasterValidationAdvisorModal } from "./modals/ItemMasterValidationAdvisorModal.tsx";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import {
  validateItemMasterLookupOptionsDetailed,
  invalidateGovernedLookupCache,
} from "../../services/itemMasterLookupGate.ts";
import { Product, AttributeDefinition } from "../../types.ts";

const STORAGE_KEY_SELECTED_FIELDS = "smriti_item_master_selected_fields_v1";
const STORAGE_KEY_COMMON_FIELDS = "smriti_item_master_common_fields_v1";

interface ItemEntryViewwProps {
  onRefreshProducts?: () => Promise<void>;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
  currentUser?: { role: string; name: string } | null;
  existingProducts?: Product[];
}

export const ItemEntryView: React.FC<ItemEntryViewwProps> = ({
  onRefreshProducts,
  onNotification,
  currentUser,
  existingProducts = []
}) => {
  const [activeSubTab, setActiveSubTab] = useState<ItemMasterActiveSubTab>("details");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [dynamicDefinitions, setDynamicDefinitions] = useState<AttributeDefinition[]>([]);

  // Fetch dynamic attribute definitions from backend
  useEffect(() => {
    let isMounted = true;
    const loadDynamicAttributes = async () => {
      try {
        const defs = await apiFetchV1("/attributes/definitions");
        if (isMounted && Array.isArray(defs)) {
          setDynamicDefinitions(defs);
        }
      } catch (err) {
        console.warn("Could not load dynamic attribute definitions for ItemEntryView:", err);
      }
    };
    loadDynamicAttributes();
    return () => { isMounted = false; };
  }, []);

  // Unified available fields catalog
  const allAvailableFields = useMemo(() => {
    return buildUnifiedItemMasterFields(dynamicDefinitions);
  }, [dynamicDefinitions]);

  // Field selection state
  const [selectedFieldIds, setSelectedFieldIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SELECTED_FIELDS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_INITIAL_SELECTED_FIELDS;
  });

  // Common fields state
  const [commonFieldValues, setCommonFieldValues] = useState<ItemMasterCommonFieldValues>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_COMMON_FIELDS);
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      brand: "",
      category: "",
      subCategory: "",
      taxRate: "18",
      supplier: "",
      season: "Core / All Season",
      status: "active",
      department: "Unisex",
      merchandiseCategory: "",
      hsnCode: "",
    };

  });

  // Grid rows state
  const [rows, setRows] = useState<ItemMasterGridRow[]>([]);

  // Modal warning state
  const [warningModalState, setWarningModalState] = useState<{
    isOpen: boolean;
    message: string;
    pendingItems: any[];
  }>({
    isOpen: false,
    message: "",
    pendingItems: []
  });

  // Human-Readable Pre-Save Validation Advisor Modal state
  const [isValidationAdvisorOpen, setIsValidationAdvisorOpen] = useState<boolean>(false);

  // Global Keyboard Shortcuts (Alt+1, Alt+2, Alt+3)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "1") {
        e.preventDefault();
        setActiveSubTab("view");
      } else if (e.altKey && e.key === "2") {
        e.preventDefault();
        setActiveSubTab("details");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleSaveFieldSelection = (newSelectedIds: string[]) => {
    setSelectedFieldIds(newSelectedIds);
    try {
      localStorage.setItem(STORAGE_KEY_SELECTED_FIELDS, JSON.stringify(newSelectedIds));
    } catch {}
    setActiveSubTab("details");
  };

  const handleSaveCommonFields = (newValues: ItemMasterCommonFieldValues) => {
    setCommonFieldValues(newValues);
    try {
      localStorage.setItem(STORAGE_KEY_COMMON_FIELDS, JSON.stringify(newValues));
    } catch {}
    setActiveSubTab("details");
  };

  const executeCommitItems = async (itemsToSave: any[]) => {
    setIsSaving(true);
    let successCount = 0;
    let failureCount = 0;
    const errors: string[] = [];

    try {
      const { errors: lookupErrors, warnings: lookupWarnings } =
        await validateItemMasterLookupOptionsDetailed(itemsToSave);
      if (lookupWarnings.length > 0) {
        onNotification?.("Lookup Advisory", lookupWarnings.slice(0, 3).join(" "), "error");
      }
      if (lookupErrors.length > 0) {
        setIsSaving(false);
        onNotification?.("System Lookup Required", lookupErrors.slice(0, 5).join(" "), "error");
        return;
      }
    } catch (err: any) {
      setIsSaving(false);
      onNotification?.("Item Options Unavailable", toFriendlyError(err, "We couldn't verify item lookup options right now. Please try again."), "error");
      return;
    }

    const dynamicFields = allAvailableFields.filter(f => f.isDynamic);

    for (let idx = 0; idx < itemsToSave.length; idx++) {
      const item = itemsToSave[idx];
      const rowNum = idx + 1;
      try {
        const code = (item.stockNo || item.code || "").toString().trim();
        const barcode = (item.barcode || "").toString().trim();
        const name = (item.product || item.name || item.itemDescription || "").toString().trim();
        const rawMrp = parseFloat(String(item.mrp || "0"));
        const rawPrice = parseFloat(String(item.sellingPrice || item.price || "0"));
        // Smart fallback: if selling price is empty or 0, default to MRP
        const price = !isNaN(rawPrice) && rawPrice > 0 ? rawPrice : (!isNaN(rawMrp) && rawMrp > 0 ? rawMrp : 0);
        const mrp = !isNaN(rawMrp) && rawMrp > 0 ? rawMrp : (!isNaN(price) && price > 0 ? price : 0);

        const rawBuyingPrice = parseFloat(String(item.buyingPrice || item.buying_price || "0"));
        const rawCostPrice = parseFloat(String(item.costPrice || item.cost_price || "0"));
        // Smart fallback: cost price and buying price mutually default each other
        let costPrice = !isNaN(rawCostPrice) && rawCostPrice > 0
          ? rawCostPrice
          : (!isNaN(rawBuyingPrice) && rawBuyingPrice > 0 ? rawBuyingPrice : 0);
        let buyingPrice = !isNaN(rawBuyingPrice) && rawBuyingPrice > 0
          ? rawBuyingPrice
          : (!isNaN(rawCostPrice) && rawCostPrice > 0 ? rawCostPrice : 0);
        if (costPrice > buyingPrice) {
          buyingPrice = costPrice;
        }

        const gstRate = parseFloat(String(item.productTax || commonFieldValues.taxRate || "18").replace(/[^0-9.]/g, ""));
        const hsnCode = (item.hsnCode || commonFieldValues.hsnCode || "").toString().trim();

        const isNonStock = (
          (item.trackingMode || item.tracking_mode || "").toLowerCase() === "no-stock" ||
          (item.category || "").toLowerCase() === "services" ||
          (item.category || "").toLowerCase() === "service" ||
          (item.category || "").toLowerCase() === "samples" ||
          (item.category || "").toLowerCase() === "sample" ||
          (item.pricingMode || "").toLowerCase() === "free"
        );

        const missing: string[] = [];
        if (!code) missing.push("Stock No / SKU");
        if (!barcode) missing.push("Barcode");
        if (!name) missing.push("Product Name / Title");
        if (isNaN(mrp) || mrp <= 0) missing.push("MRP (> 0)");
        if (isNaN(price) || price <= 0) missing.push("Selling Price (> 0)");
        if (mrp < price) missing.push(`Selling Price (${price}) exceeds MRP (${mrp})`);
        if (isNaN(gstRate) || gstRate < 0) missing.push("GST Tax Rate");
        if (!hsnCode) missing.push("HSN Code (GST Requirement)");
        if (!(item.category || commonFieldValues.category || "").trim()) missing.push("Category");

        if (!isNonStock) {
          if (isNaN(buyingPrice) || buyingPrice <= 0) missing.push("Buying / Cost Price (> 0)");
          if (isNaN(costPrice) || costPrice <= 0) missing.push("Cost Price (> 0)");
        }

        if (missing.length > 0) {
          failureCount++;
          errors.push(`Row #${rowNum} missing: ${missing.join(", ")}`);
          continue;
        }

        const attributesPayload = serializeProductAttributes(item, dynamicDefinitions);

        // Enforce validation constraints
        const valResult = validateProductAttributes(attributesPayload, dynamicDefinitions);
        if (!valResult.isValid) {
          failureCount++;
          errors.push(...valResult.errors);
          continue;
        }

        const payload = {
          code: code,
          name: name,
          barcode: barcode,
          price: price,
          mrp: mrp,
          buying_price: !isNaN(buyingPrice) && buyingPrice > 0 ? buyingPrice : null,
          cost_price: !isNaN(costPrice) && costPrice > 0 ? costPrice : null,
          stock: 100,
          brand: item.brand || commonFieldValues.brand || null,
          vendor_code: item.vendorCode || null,
          category: item.category || commonFieldValues.category,
          color: item.shade || null,
          size: item.size || null,
          style_code: item.style || null,
          hsn_code: hsnCode,
          gst_percentage: gstRate,
          is_tax_inclusive: item.isTaxInclusive !== undefined 
            ? Boolean(item.isTaxInclusive) 
            : (item.taxCalculationMode === "EXCLUSIVE" || (commonFieldValues as any).taxCalculationMode === "EXCLUSIVE" ? false : true),
          is_active: commonFieldValues.status === "active",
          attributes: attributesPayload
        };

        const res = await apiFetchV1("/products", {
          method: "POST",
          body: JSON.stringify(payload)
        });

        if (res.ok || res.id || res.code) {
          successCount++;
        } else {
          failureCount++;
          const errData = typeof res.json === "function" ? await res.json().catch(() => ({})) : res;
          let failMsg = errData.detail || `Save failure on Row #${rowNum}`;
          if (typeof failMsg === "object" && failMsg?.message) failMsg = failMsg.message;
          if (typeof failMsg === "string") {
            const lower = failMsg.toLowerCase();
            if (lower.includes("vendor_code") || lower.includes("supplier")) {
              failMsg = `Vendor code '${item.vendorCode}' is not registered in Master Data → Suppliers. Register supplier first or clear vendor code.`;
            } else if (lower.includes("hsn")) {
              failMsg = "HSN Code is required for GST statutory compliance. Standard 8-digit HSN code required.";
            } else if (lower.includes("barcode")) {
              failMsg = `Barcode '${barcode}' already exists or invalid format.`;
            } else if (lower.includes("code") && lower.includes("unique")) {
              failMsg = `SKU Code '${code}' already exists in catalogue.`;
            }
          }
          errors.push(`Row #${rowNum}: ${failMsg}`);
        }
      } catch (err: any) {
        failureCount++;
        let errMsg = err?.message || `Network error on Row #${rowNum}`;
        try {
          const parsed = JSON.parse(errMsg);
          if (parsed?.message) errMsg = parsed.message;
        } catch {}
        errors.push(`Row #${rowNum}: ${errMsg}`);
      }
    }

    setIsSaving(false);
    setWarningModalState({ isOpen: false, message: "", pendingItems: [] });

    if (successCount > 0) {
      if (onRefreshProducts) await onRefreshProducts();
      if (onNotification) {
        onNotification(
          "Items Saved",
          `Successfully saved ${successCount} item(s) to catalogue.${failureCount > 0 ? ` (${failureCount} failed)` : ""}`,
          failureCount > 0 ? "error" : "success"
        );
      }
      // Reset grid
      setRows([]);
    } else {
      if (onNotification) {
        onNotification("Save Failed", `Failed to save items: ${errors.join(", ")}`, "error");
      }
    }
  };

  const handleApplyFixesAndSave = (fixedRows: ItemMasterGridRow[]) => {
    setRows(fixedRows);
    setIsValidationAdvisorOpen(false);
    const valid = fixedRows.filter(r => (r.product && r.product.trim()) || (r.stockNo && r.stockNo.trim()) || (r.barcode && r.barcode.trim()));
    executeCommitItems(valid);
  };

  const handleApplyFixesToGridOnly = (fixedRows: ItemMasterGridRow[]) => {
    setRows(fixedRows);
    setIsValidationAdvisorOpen(false);
    if (onNotification) {
      onNotification(
        "Recommendations Applied",
        "Applied recommended HSN, SKUs, and pricing to grid. Please review and click OK / Save Items to commit.",
        "success"
      );
    }
  };

  const handleInitiateSave = () => {
    const validRows = rows.filter(r => (r.product && r.product.trim()) || (r.stockNo && r.stockNo.trim()) || (r.barcode && r.barcode.trim()));
    if (validRows.length === 0) {
      if (onNotification) {
        onNotification("No Data", "Please enter at least one product line item before saving.", "error");
      }
      return;
    }

    // Pre-flight check: if any rows have critical missing fields (HSN code, Barcode, SKU, invalid price),
    // open the Human Validation Advisor to guide the user and provide 1-click quick fixes
    const hasCriticalIssues = validRows.some(r => {
      const hsn = (r.hsnCode || commonFieldValues.hsnCode || "").toString().trim();
      const code = (r.stockNo || r.code || "").toString().trim();
      const barcode = (r.barcode || "").toString().trim();
      const name = (r.product || r.itemDescription || "").toString().trim();
      const mrp = parseFloat(String(r.mrp || 0));
      const sp = parseFloat(String(r.sellingPrice || r.price || 0));
      return !hsn || !code || !barcode || !name || isNaN(mrp) || mrp <= 0 || isNaN(sp) || sp <= 0 || mrp < sp;
    });

    if (hasCriticalIssues) {
      setIsValidationAdvisorOpen(true);
      return;
    }

    // Check for new combination check (e.g. brand + category combination)
    const newCombinations: string[] = [];
    validRows.forEach(r => {
      const b = r.brand || commonFieldValues.brand;
      const c = r.product || commonFieldValues.category;
      if (b && c) {
        const combo = `${b} / ${c}`;
        if (!newCombinations.includes(combo)) {
          newCombinations.push(combo);
        }
      }
    });

    if (newCombinations.length > 0 && currentUser?.role !== "Admin") {
      setWarningModalState({
        isOpen: true,
        message: `Combination of [${newCombinations[0]}] requires confirmation. Do you wish to continue and save these ${validRows.length} item(s) to the catalog?`,
        pendingItems: validRows
      });
      return;
    }

    // Directly commit
    executeCommitItems(validRows);
  };

  return (
    <div className="flex flex-col h-full bg-slate-100 dark:bg-slate-950 p-4 space-y-4">
      
      {/* Context Top Navigation Bar with Tabs */}
      <div className="flex flex-wrap justify-between items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-6 py-3 shadow-xs">
        <div>
          <h1 className="text-base font-bold text-slate-900 dark:text-white uppercase tracking-wider">
            Item Master Entry
          </h1>
          <p className="text-xs text-slate-500">
            Smriti Prime Tactical Catalog Grid & Master Data Application
          </p>
        </div>

        {/* Tactical Sub-Tabs */}
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setActiveSubTab("view")}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 ${
              activeSubTab === "view"
                ? "bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span>View</span>
            <span className="text-[10px] opacity-70 font-mono font-normal">(Alt+1)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("details")}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 ${
              activeSubTab === "details"
                ? "bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span>Item Details</span>
            <span className="text-[10px] opacity-70 font-mono font-normal">(Alt+2)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab("bulk_studio" as any)}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition flex items-center gap-1.5 ${
              activeSubTab === ("bulk_studio" as any)
                ? "bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span className="material-symbols-outlined text-[14px]">table_chart</span>
            <span>Bulk Paste Studio</span>
          </button>
        </div>
      </div>

      {/* Sub-Tab View Switching */}
      <div className="flex-1 overflow-hidden min-h-[500px]">
        {activeSubTab === "view" && (
          <FieldSelectTab
            selectedFieldIds={selectedFieldIds}
            onSaveSelection={handleSaveFieldSelection}
            onCancel={() => setActiveSubTab("details")}
            onNotification={onNotification}
            allAvailableFields={allAvailableFields}
          />
        )}

        {activeSubTab === "details" && (
          <ItemDetailsGridTab
            selectedFieldIds={selectedFieldIds}
            commonFieldValues={commonFieldValues}
            rows={rows}
            onRowsChange={setRows}
            onSaveRows={handleInitiateSave}
            onCancel={() => setRows([])}
            isSaving={isSaving}
            onNotification={onNotification}
            allAvailableFields={allAvailableFields}
            onOpenValidationAdvisor={() => setIsValidationAdvisorOpen(true)}
          />
        )}

        {(activeSubTab as string) === "bulk_studio" && (
          <ItemMasterStudio
            onNotification={onNotification}
            onRefreshProducts={onRefreshProducts}
            currentUser={currentUser}
            onCancel={() => setActiveSubTab("details")}
          />
        )}
      </div>

      {/* Warning / Combination Confirmation Modal */}
      <ItemSaveWarnDlg
        isOpen={warningModalState.isOpen}
        message={warningModalState.message}
        onConfirm={() => executeCommitItems(warningModalState.pendingItems)}
        onCancel={() => setWarningModalState({ isOpen: false, message: "", pendingItems: [] })}
      />

      {/* Human-Readable Pre-Save Validation Advisor Modal */}
      <ItemMasterValidationAdvisorModal
        isOpen={isValidationAdvisorOpen}
        rows={rows}
        commonFieldValues={commonFieldValues}
        onClose={() => setIsValidationAdvisorOpen(false)}
        onApplyFixesAndSave={handleApplyFixesAndSave}
        onApplyFixesToGridOnly={handleApplyFixesToGridOnly}
        isSaving={isSaving}
      />

    </div>
  );
};
