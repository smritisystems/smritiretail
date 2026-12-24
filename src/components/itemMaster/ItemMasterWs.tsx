/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.69.0
 * Created      : 2026-08-21
 * Modified     : 2026-10-04
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect, useMemo } from "react";
import { 
  Package, 
  Settings2, 
  Layers, 
  ClipboardPaste, 
  Database,
  FileSpreadsheet,
  Plus,
  Hash,
  Replace,
  TrendingUp,
  Percent,
} from "lucide-react";
import { Product } from "../../types.ts";
import { ItemCatalogGrid, resolveProductArticle } from "./ItemCatalogGrid.tsx";
import { AddProductDrawer } from "./AddProductDrawer.tsx";
import { ItemDetailsGrid } from "./ItemDetailsGrid.tsx";
import { ItemViewConfig, ItemViewConfigState } from "./ItemViewConfig.tsx";
import { ItemMasterStudio } from "./ItemMasterStudio.tsx";
import { AttrMgmtStudio } from "./AttrMgmtStudio.tsx";
import { ImgPathStudio } from "./ImgPathStudio.tsx";
import { CodeSelectDlg } from "./CodeSelectDlg.tsx";
import { ReplaceDataDlg } from "./ReplaceDataDlg.tsx";
import { VariantTplSec } from "../VariantTemplateSec.tsx";
import { hydrateRoleGlobalFieldVisibility } from "../../services/unifiedFieldCatalog.ts";
import { BulkImportSection } from "../BulkImportSection.tsx";
import { ImportBatchRecord, ImportBatchManager } from "../../services/importBatchManager.ts";

interface SmritiItemMasterWorkspaceProps {
  products?: Product[];
  onRefreshProducts?: () => Promise<void>;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
  currentUser?: { role: string; name: string } | null;
  initialSubTab?: string;
  onClose?: () => void;
}

type WorkspaceNavTab = "catalog" | "spreadsheet" | "view_config" | "imports" | "bulk_sheet" | "attributes" | "image_config" | "variants";

export const ItemMasterWs: React.FC<SmritiItemMasterWorkspaceProps> = ({
  products = [],
  onRefreshProducts,
  onNotification,
  currentUser,
  initialSubTab,
  onClose
}) => {
  const [activeNav, setActiveNav] = useState<WorkspaceNavTab>(() => {
    if (initialSubTab === "excel-grid" || initialSubTab === "spreadsheet") {
      return "spreadsheet";
    }
    if (initialSubTab === "attributes" || initialSubTab === "variants" || initialSubTab === "imports" || initialSubTab === "bulk_sheet" || initialSubTab === "view_config" || initialSubTab === "image_config") {
      return initialSubTab;
    }
    return "catalog";
  });
  const [activeImportBatch, setActiveImportBatch] = useState<ImportBatchRecord | null>(() => {
    return ImportBatchManager.getLatestBatch();
  });
  const [isAddDrawerOpen, setIsAddDrawerOpen] = useState(false);
  const [showCodeSelectDlg, setShowCodeSelectDlg] = useState(false);
  const [showReplaceDataDlg, setShowReplaceDataDlg] = useState(false);
  const [adaptiveMode, setAdaptiveMode] = useState<"SIMPLE" | "HYBRID" | "ADVANCED">(() => {
    return (localStorage.getItem("smriti_article_mode") as any) || "SIMPLE";
  });

  const handleSelectAdaptiveMode = (mode: "SIMPLE" | "HYBRID" | "ADVANCED") => {
    setAdaptiveMode(mode);
    try {
      localStorage.setItem("smriti_article_mode", mode);
    } catch {
      // storage unavailable
    }
    handleNotify("Adaptive Mode", `Switched to ${mode} mode.`, "info");
  };

  const uniqueArticlesCount = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      const art = resolveProductArticle(p);
      if (art) set.add(art.toUpperCase());
    }
    return set.size;
  }, [products]);

  const handleImportCompleted = (batch: ImportBatchRecord) => {
    setActiveImportBatch(batch);
    setActiveNav("catalog");
    handleNotify(
      "Smart Import Complete",
      `Showing ${batch.savedCount} newly imported items in Catalog.`,
      "success"
    );
  };

  const [viewConfig, setItemViewConfig] = useState<ItemViewConfigState>({
    viewMode: "grid",
    visibleColumns: [
      "code", "barcode", "name", "brand", "styleCode", "colour", "size",
      "buyingPrice", "mrp", "price", "costPrice", "gst_percentage", "hsn_code",
      "a1", "a2", "a3", "a4", "a5"
    ],
    frozenColumns: 2
  });

  const handleNotify = onNotification || (() => {});
  const handleRefresh = onRefreshProducts || (async () => {});

  // Global Alt+1, Alt+2, Alt+3 tab switching
  useEffect(() => {
    void hydrateRoleGlobalFieldVisibility(currentUser?.role);
  }, [currentUser?.role]);

  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "1") {
        e.preventDefault();
        setActiveNav("catalog");
      } else if (e.altKey && e.key === "2") {
        e.preventDefault();
        setActiveNav("spreadsheet");
      } else if (e.altKey && e.key === "3") {
        e.preventDefault();
        setActiveNav("view_config");
      } else if (e.altKey && e.key === "4") {
        e.preventDefault();
        setActiveNav("imports");
      } else if (e.altKey && e.key === "5") {
        e.preventDefault();
        setActiveNav("attributes");
      } else if (e.altKey && e.key === "6") {
        e.preventDefault();
        setActiveNav("image_config");
      } else if (e.altKey && e.key === "7") {
        e.preventDefault();
        setActiveNav("variants");
      }
    };
    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, []);

  return (
    <div className="bg-[#F5F7FA] dark:bg-[#191c1e] text-[#191c1e] dark:text-[#eff1f3] h-full w-full overflow-hidden flex flex-col font-sans select-none antialiased relative">
      {/* ── Progressive Top Header & Sub-Navigation Strip (100% Full-Width) ── */}
      <header className="bg-[#0B2D6B] text-white border-b border-white/10 shrink-0 shadow-xs z-10">
        <div className="px-4 sm:px-6 h-12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-bold tracking-tight truncate">
              Item &amp; Catalogue Workspace
            </span>

            {/* SMRITI 3-Tier Adaptive Mode Segmented Pill */}
            <div className="hidden sm:inline-flex items-center bg-white/10 p-0.5 rounded-lg border border-white/15 text-[11px] shrink-0">
              {(["SIMPLE", "HYBRID", "ADVANCED"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleSelectAdaptiveMode(m)}
                  className={`px-2.5 py-0.5 rounded-md font-bold transition cursor-pointer ${
                    adaptiveMode === m
                      ? "bg-[#F16906] text-white shadow-xs"
                      : "text-blue-100 hover:text-white hover:bg-white/10"
                  }`}
                >
                  {m.charAt(0) + m.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            <span
              className="hidden md:inline-block px-2 py-0.5 bg-white/10 text-blue-100 font-mono text-[11px] font-bold rounded"
              title={`${uniqueArticlesCount} Unique Articles / Designs across ${products.length} Sellable SKUs & Barcodes`}
            >
              {uniqueArticlesCount > 0 ? `${uniqueArticlesCount} Articles • ` : ""}{products.length} SKUs Live
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              id="item-code-select-btn"
              type="button"
              onClick={() => setShowCodeSelectDlg(true)}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold rounded-lg transition flex items-center gap-1.5 cursor-pointer"
              title="SKU Code & Barcode Generator"
            >
              <Hash size={13} className="text-amber-300" />
              <span className="hidden sm:inline">SKU Generator</span>
            </button>

            <button
              id="item-replace-data-btn"
              type="button"
              onClick={() => setShowReplaceDataDlg(true)}
              className="px-2.5 py-1 bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold rounded-lg transition flex items-center gap-1.5 cursor-pointer"
              title="Batch Find & Replace across Article attributes"
            >
              <Replace size={13} className="text-amber-300" />
              <span className="hidden sm:inline">Replace Data</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddDrawerOpen(true)}
              className="px-3 py-1 bg-[#F16906] hover:bg-[#d95b00] text-white text-xs font-bold rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={14} />
              <span>Add Article</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-2.5 py-1 border border-white/20 text-xs font-semibold hover:bg-white/10 rounded-lg transition cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {/* Clean Horizontal Sub-Module Navigation Bar (Replaces Legacy Left Sidebar) */}
        <div className="bg-white dark:bg-[#131b2e] text-[#0f172a] dark:text-slate-200 px-4 sm:px-6 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            {[
              { id: "catalog" as WorkspaceNavTab, label: "Item Master Grid", icon: Package, shortcut: "Alt+1" },
              { id: "spreadsheet" as WorkspaceNavTab, label: "Audit Sheet", icon: FileSpreadsheet, shortcut: "Alt+2" },
              { id: "variants" as WorkspaceNavTab, label: "Variant Matrix", icon: Layers, shortcut: "Alt+7" },
              { id: "attributes" as WorkspaceNavTab, label: "Attributes", icon: Database, shortcut: "Alt+5" },
              { id: "imports" as WorkspaceNavTab, label: "Excel / Smart Import", icon: ClipboardPaste, shortcut: "Alt+4" },
              { id: "bulk_sheet" as WorkspaceNavTab, label: "CSV Bulk Sheet", icon: FileSpreadsheet },
              { id: "view_config" as WorkspaceNavTab, label: "View Config", icon: Settings2, shortcut: "Alt+3" },
              { id: "image_config" as WorkspaceNavTab, label: "Images", icon: Package, shortcut: "Alt+6" },
            ].map((tab) => {
              const IconComp = tab.icon;
              const isCurrent = activeNav === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => setActiveNav(tab.id)}
                  title={tab.shortcut ? `${tab.label} (${tab.shortcut})` : tab.label}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                    isCurrent
                      ? "bg-[#0B2D6B] text-white shadow-2xs"
                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <IconComp size={13} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("smriti_navigate_module", { detail: { moduleId: "merchandise-hierarchy" } }))
              }
              className="px-2 py-1 rounded-md text-[11px] font-semibold text-[#0B2D6B] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Layers size={12} />
              <span>Hierarchy</span>
            </button>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("smriti_navigate_module", { detail: { moduleId: "gst-tax-master" } }))
              }
              className="px-2 py-1 rounded-md text-[11px] font-semibold text-[#0B2D6B] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Percent size={12} />
              <span>GST &amp; HSN</span>
            </button>
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("smriti_navigate_module", { detail: { moduleId: "price-revision" } }))
              }
              className="px-2 py-1 rounded-md text-[11px] font-semibold text-[#0B2D6B] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <TrendingUp size={12} />
              <span>Pricing &amp; Margins</span>
            </button>
          </div>
        </div>
      </header>

      {/* Dynamic Workspace Canvas (100% Width) */}
      <main className="flex-1 overflow-hidden min-h-0 bg-[#F5F7FA] dark:bg-[#191c1e]">
          {activeNav === "catalog" && (
            <ItemCatalogGrid
              products={products}
              onRefreshProducts={handleRefresh}
              onNotification={handleNotify}
              onNavigateToPaste={() => setActiveNav("imports")}
              currentUser={currentUser}
              productCategory="Footwear"
              onAddNew={() => setIsAddDrawerOpen(true)}
              mode={adaptiveMode}
              onSelectMode={handleSelectAdaptiveMode}
              activeImportBatch={activeImportBatch}
            />
          )}

          {activeNav === "spreadsheet" && (
            <ItemDetailsGrid
              products={products}
              viewConfig={viewConfig}
              onRefreshProducts={handleRefresh}
              onNotification={handleNotify}
              onNavigateToItemViewConfig={() => setActiveNav("view_config")}
              onNavigateToCatalog={() => setActiveNav("catalog")}
              onAddNew={() => setIsAddDrawerOpen(true)}
            />
          )}

          {activeNav === "view_config" && (
            <ItemViewConfig
              currentConfig={viewConfig}
              userRole={currentUser?.role}
              onSaveConfig={(cfg) => {
                setItemViewConfig(cfg);
                setActiveNav("spreadsheet");
              }}
              onNotification={handleNotify}
            />
          )}

          {activeNav === "imports" && (
            <ItemMasterStudio
              onRefreshProducts={handleRefresh}
              onNotification={handleNotify}
              currentUser={currentUser}
              onCancel={() => setActiveNav("catalog")}
              onImportCompleted={handleImportCompleted}
            />
          )}

          {activeNav === "bulk_sheet" && (
            <div className="h-full overflow-y-auto p-4 custom-scrollbar">
              <BulkImportSection
                onRefreshProducts={handleRefresh}
                onNotification={(title, msg, type) => handleNotify(title, msg, type as any)}
              />
            </div>
          )}

          {activeNav === "attributes" && (
            <AttrMgmtStudio
              onNotification={handleNotify}
            />
          )}

          {activeNav === "image_config" && (
            <ImgPathStudio
              onNotification={handleNotify}
            />
          )}

          {activeNav === "variants" && (
            <div className="h-full overflow-y-auto p-4 custom-scrollbar">
              <VariantTplSec
                products={products}
                onRefreshProducts={handleRefresh}
                onNotification={handleNotify}
              />
            </div>
          )}
        </main>

      {/* ── Add Product Drawer ── */}
      <AddProductDrawer
        isOpen={isAddDrawerOpen}
        onClose={() => setIsAddDrawerOpen(false)}
        onSaved={handleRefresh}
        onNotification={handleNotify}
        productType="Footwear"
        mode={adaptiveMode}
      />

      {/* ── Code / SKU Selection Dialog ── */}
      <CodeSelectDlg
        isOpen={showCodeSelectDlg}
        onClose={() => setShowCodeSelectDlg(false)}
        onSelectCode={(code, barcode) => {
          handleNotify("SKU Generated", `Generated SKU: ${code} (Barcode: ${barcode})`, "success");
          setShowCodeSelectDlg(false);
        }}
      />

      {/* ── Replace Data Dialog ── */}
      <ReplaceDataDlg
        isOpen={showReplaceDataDlg}
        onClose={() => setShowReplaceDataDlg(false)}
        onReplace={(targetField, findText, replaceText) => {
          handleNotify("Replace Data", `Batch find & replace scheduled: "${findText}" → "${replaceText}" in field "${targetField}".`, "info");
        }}
        fields={[
          { key: "name", label: "Product Name" },
          { key: "brand", label: "Brand" },
          { key: "styleCode", label: "Style Code" },
          { key: "colour", label: "Colour" },
          { key: "size", label: "Size" },
          { key: "hsn_code", label: "HSN Code" },
          { key: "category", label: "Category" },
        ]}
      />
    </div>
  );
};

export default ItemMasterWs;
