/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.82.0
 * Created      : 2026-09-25
 * Modified     : 2026-10-15
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability("PURCHASE", "PO_SIZEWISE_ENTRY")
 */

/**
 * PoSizewiseTab — Sizewise Purchase Order Entry UX
 *
 * A dedicated "Sizewise" layout for Purchase Order generation where every
 * line item captures size-wise order quantities (e.g. S / M / L / XL / XXL)
 * in a horizontally-spread matrix grid.
 *
 * Key features:
 *  • Configurable size columns (default: S, M, L, XL, XXL)
 *  • Per-row: Item Code, Product Description (Brand / Style / Shade),
 *    size-qty cells, Rate, Stock On Hand, Tax %, Net Value, Delivery Date, Actions
 *  • Footer totals row (per-size + grand total)
 *  • Bottom: Size-wise Summary panel + Item Summary panel + Remarks
 *  • PO header: Type, Prefix, Number, Date, Supplier, Delivery Date, Lead Time
 *  • Three sub-tabs: Items | Delivery & Tax | Other Details
 *  • Toolbar: Scan/F2 search, Add Item, Import from Excel, Copy Previous PO,
 *    Delete Row, Price List selector, Item Finder
 *  • Action footer: Cancel | Save Draft | Save & Confirm
 */

import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { ScrollableGridShell } from "../ui/index.ts";
import { PoSizewiseSummaryPanels } from "./PoSizewiseSummaryPanels.tsx";
import { PurchBrowseDlg } from "./PurchBrowseDlg.tsx";
import { POPrintPreviewModal, resolveFootwearAttributes } from "./POPrintPreviewModal.tsx";
import { useF2Screen, useF2Dispatcher } from "../../context/F2DispatcherContext.tsx";
import type { LookupResult } from "../../context/F2DispatcherContext.tsx";
import type { Product } from "../../types.ts";
import type {
  PurchaseOrderHeader,
  PurchaseOrderLineItem,
  PurchaseOrderSizePivotRow,
} from "./types.ts";
import { GlobalGridImportModal } from "../gridInput/GlobalGridImportModal.tsx";
import { GRID_PROFILES } from "../../services/gridInput/gridProfiles.ts";
import type { ParsedGridRow, GridImportMode } from "../../services/gridInput/types.ts";
import { SupplierSelect } from "../common/SupplierSelect.tsx";
import imageNotAvailablePlaceholder from "../../../myImages/image_not_available_placeholder.png";
import { CommercialDeliveryDrawer, CommercialDeliveryData, DEFAULT_BUSINESS_TERMS } from "./CommercialDeliveryDrawer.tsx";
import { ArticleDetailsFields } from "./ArticleDetailsFields.tsx";
import { ArticleMappingReviewDialog } from "./ArticleMappingReviewDialog.tsx";
import { SizewiseGs1BarcodesModal } from "./SizewiseGs1BarcodesModal.tsx";
import { ArticleProfileControls } from "./ArticleProfileControls.tsx";
import { calculateProfileMrp } from "./articleCreationProfiles.ts";
import type { ArticleCreationProfile } from "./articleCreationProfiles.ts";
import {
  buildArticleCatalogIndex,
  getArticleMappingOptions,
  getBarcodesForArticleColor,
  recommendArticleCategory,
  recommendArticleUom,
  getAvailableArticles,
  getAvailableColorsForArticle,
  getAvailableSizesForArticleAndColor,
  getArticleSummaryFromIndex,
  type ArticleMappingDraft,
  type ArticleMappingOption,
  getArticleDisplayLabelFromIndex,
  extractItemMasterGstRate,
  extractItemMasterGs1Barcode,
  extractProductDimensions,
  resolveVariantFromIndex,
  resolveByBarcodeOrSkuFromIndex,
} from "./articleFiltering.ts";

import {
  DEFAULT_SIZEWISE_SIZES,
  SIZE_SCALE_PRESETS,
  getFootwearGstRate,
  isTaxRateMissing,
  getNextMatrixFocusTarget,
  isFootwearCatalogItem,
  computeSizewiseLineNetValue,
  buildGroupedSizewiseLines,
  addDaysToDate,
  calculateLeadTimeDays,
  buildBlankLine,
  SHADE_COLOR_MAP,
  COLOR_SWATCHES,
  COMMON_RETAIL_COLORS,
  extractArticleAndColor,
  getShadeHex,
  resolveLineImage,
  normalizeFilenameSegment,
  matchImageFilenameToLines,
  recommendSizeAssortment,
  getSimplifiedRatioString,
  calculateSizewiseSummaryTotals,
  mapParsedGridRowsToSizewiseLines,
  mergeSizewisePOLines,
  type SizewisePOHeader,
  type SizewisePOLine,
  type GroupedSizewiseDisplayRow,
  type FilenameMatchResult,
  type BatchUploadItem,
  type BatchUploadState,
  type SizewiseSummaryTotals,
} from "./poSizewiseHelpers.ts";

export {
  DEFAULT_SIZEWISE_SIZES,
  SIZE_SCALE_PRESETS,
  getFootwearGstRate,
  getNextMatrixFocusTarget,
  isFootwearCatalogItem,
  computeSizewiseLineNetValue,
  buildGroupedSizewiseLines,
  addDaysToDate,
  calculateLeadTimeDays,
  buildBlankLine,
  SHADE_COLOR_MAP,
  COLOR_SWATCHES,
  COMMON_RETAIL_COLORS,
  extractArticleAndColor,
  getShadeHex,
  resolveLineImage,
  normalizeFilenameSegment,
  matchImageFilenameToLines,
  recommendSizeAssortment,
  getSimplifiedRatioString,
  calculateSizewiseSummaryTotals,
  mapParsedGridRowsToSizewiseLines,
  mergeSizewisePOLines,
  type SizewisePOHeader,
  type SizewisePOLine,
  type GroupedSizewiseDisplayRow,
  type FilenameMatchResult,
  type BatchUploadItem,
  type BatchUploadState,
  type SizewiseSummaryTotals,
};

const PRICE_LIST_OPTIONS = [
  "Default Purchase Price",
  "Last Purchase Price",
  "Standard Cost",
  "Weighted Average",
];
const UNITS_LIST = ["Pair", "Pcs", "Box", "Set", "Mtr", "Kg", "Dzn"];
const LEAD_TIME_OPTIONS = [3, 7, 10, 15, 30];

type ProvisionalArticleDraft = {
  articleNo: string;
  productName: string;
  category: string;
  brand: string;
  color: string;
  size: string;
  hsnCode: string;
  mrp: string;
  uom: string;
  gstRate: string;
  heelType: string;
  upperMaterial: string;
  outsoleMaterial: string;
  mrpMarkupPercent: string;
  mrpMarginBasis: "markup_on_cost" | "gross_margin_on_sale";
  mrpRounding: "none" | "nearest_1" | "nearest_10" | "ending_99";
};

// ─────────────────────────────────────────────────────────────────────────────
// Component Props
// ─────────────────────────────────────────────────────────────────────────────

export interface PoSizewiseTabProps {
  products?: Product[];
  currentUser?: { role: string; name: string } | null;
  onNotification?: (
    title: string,
    message: string,
    type?: "success" | "error" | "info" | "warning"
  ) => void;
  onRefreshProducts?: () => void;
  onClose?: () => void;
  onNavigateTab?: (tab: string) => void;
  /** Optional: list of size column labels (default: S, M, L, XL, XXL) */
  sizes?: string[];
  orderToEdit?: string | null;
  onClearOrderToEdit?: () => void;
  initialLines?: SizewisePOLine[];
  initialHeader?: SizewisePOHeader;
  onLinesChange?: (lines: SizewisePOLine[]) => void;
  onHeaderChange?: (header: SizewisePOHeader) => void;
  onSizesChange?: (sizes: string[]) => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// PoSizewiseTab
// ─────────────────────────────────────────────────────────────────────────────

export const PoSizewiseTab: React.FC<PoSizewiseTabProps> = ({
  products: initialProducts = [],
  currentUser,
  onNotification,
  onRefreshProducts,
  onClose,
  onNavigateTab,
  sizes: propSizes,
  orderToEdit,
  onClearOrderToEdit,
  initialLines,
  initialHeader,
  onLinesChange,
  onHeaderChange,
  onSizesChange,
}) => {
  const nowLocal = new Date();
  const today = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, "0")}-${String(nowLocal.getDate()).padStart(2, "0")}`;
  const defaultDelivery = addDaysToDate(today, 7);

  // Detect initial scale
  const detectInitialScale = (): string => {
    if (propSizes && propSizes.length > 0) {
      if (propSizes.some(s => ["36", "37", "38", "39", "40", "41", "42", "43", "44"].includes(s))) {
        return "FOOTWEAR_EU";
      }
      if (propSizes.some(s => ["6", "7", "8", "9", "10", "11"].includes(s))) {
        return "FOOTWEAR_UK";
      }
    }
    if (initialLines && initialLines.length > 0) {
      const allKeys = initialLines.flatMap(l => Object.keys(l.sizeQuantities || {}));
      if (allKeys.some(s => ["36", "37", "38", "39", "40", "41", "42", "43", "44"].includes(s))) {
        return "FOOTWEAR_EU";
      }
      if (allKeys.some(s => ["6", "7", "8", "9", "10", "11"].includes(s))) {
        return "FOOTWEAR_UK";
      }
    }
    return "APPAREL_ALPHA";
  };

  const [selectedScaleKey, setSelectedScaleKey] = useState<string>(detectInitialScale);
  const [sizes, setSizes] = useState<string[]>(() => {
    if (propSizes && propSizes.length > 0) return propSizes;
    const detected = detectInitialScale();
    return SIZE_SCALE_PRESETS[detected]?.sizes || DEFAULT_SIZEWISE_SIZES;
  });

  // ── State ───────────────────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<"items" | "visual" | "delivery" | "other">("items");
  const [showArticleTemplates, setShowArticleTemplates] = useState(false);
  const [showSizeBreakdown, setShowSizeBreakdown] = useState(false);
  const [expandedSpecsLineIndex, setExpandedSpecsLineIndex] = useState<number | null>(null);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const articleCatalogIndex = useMemo(() => buildArticleCatalogIndex(products), [products]);
  const [suppliersList, setSuppliersList] = useState<
    { id: string; name: string; code?: string; gstin?: string; gst_number?: string; address?: string; mobile?: string; phone?: string; email?: string; city?: string; state?: string; pincode?: string; payment_terms?: string; payment_terms_days?: number; freight_terms?: string; currency?: string; buyer?: string; department?: string; special_instructions?: string; business_terms?: string; commercial_terms?: any }[]
  >([]);
  const [suppliersLoading, setSuppliersLoading] = useState(true);
  const [availableWarehouses, setAvailableWarehouses] = useState<Array<{ id: string; code: string; name: string; is_central_godown?: boolean }>>([]);
  const [saving, setSaving] = useState(false);
  const [showBrowseModal, setShowBrowseModal] = useState(false);
  const [showCreateProductDrawer, setShowCreateProductDrawer] = useState(false);
  const [carryForwardDefaults, setCarryForwardDefaults] = useState(false);
  const [defaultArticleProfile, setDefaultArticleProfile] = useState<ArticleCreationProfile | null>(null);
  const [articleMappingTarget, setArticleMappingTarget] = useState<{
    lineIndices: number[];
    initialValue: ArticleMappingDraft;
  } | null>(null);
  const articleMappingOptions = useMemo<ArticleMappingOption[]>(
    () => getArticleMappingOptions(articleCatalogIndex),
    [articleCatalogIndex]
  );
  const firstArticleInputRef = useRef<HTMLInputElement | null>(null);
  const pendingArticleFocusLineIndexRef = useRef<number | null>(null);
  const [articleDrawerMode, setArticleDrawerMode] = useState<"catalog" | "new">("catalog");
  const [articleLookupQuery, setArticleLookupQuery] = useState("");
  const [provisionalArticleDraft, setProvisionalArticleDraft] = useState<ProvisionalArticleDraft>({
    articleNo: "",
    productName: "",
    category: "",
    brand: "",
    color: "",
    size: "",
    hsnCode: "",
    mrp: "",
    uom: "Pcs",
    gstRate: "",
    heelType: "",
    upperMaterial: "",
    outsoleMaterial: "",
    mrpMarkupPercent: "",
    mrpMarginBasis: "markup_on_cost",
    mrpRounding: "none",
  });
  const articleLookupResults = useMemo(() => {
    const query = articleLookupQuery.trim().toLowerCase();
    if (!query) return [];
    return products
      .filter(product => {
        const dimensions = extractProductDimensions(product);
        const searchableValues = [
          product.code,
          product.barcode,
          product.name,
          product.styleCode,
          (product as any).articleNo,
          (product as any).article_no,
          dimensions.article,
        ];
        return searchableValues.some(value => String(value || "").toLowerCase().includes(query));
      })
      .slice(0, 12);
  }, [articleLookupQuery, products]);
  const provisionalFieldSuggestions = useMemo(() => {
    const uniqueValues = (values: Array<string | undefined | null>) => {
      const byNormalizedValue = new Map<string, string>();
      values.forEach(value => {
        const cleanValue = (value || "").trim();
        if (cleanValue && !byNormalizedValue.has(cleanValue.toLowerCase())) {
          byNormalizedValue.set(cleanValue.toLowerCase(), cleanValue);
        }
      });
      return Array.from(byNormalizedValue.values()).sort((a, b) => a.localeCompare(b));
    };
    return {
      articleNo: uniqueValues(products.flatMap(product => [
        extractProductDimensions(product).article,
        product.code,
      ])),
      productName: uniqueValues(products.map(product => product.name)),
      category: uniqueValues(products.map(product => product.category)),
      brand: uniqueValues(products.map(product => product.brand)),
      color: uniqueValues(products.map(product => product.color)),
      size: uniqueValues(products.map(product => product.size)),
      hsnCode: uniqueValues(products.map(product => (product as any).hsnCode || (product as any).hsn_code)),
      mrp: [],
      uom: uniqueValues(products.map(product => (product as any).unit || (product as any).uom)),
      gstRate: [],
      heelType: uniqueValues(products.map(product => (product as any).heelType || (product as any).heel_type)),
      upperMaterial: uniqueValues(products.map(product => (product as any).upperMaterial || (product as any).upper_material)),
      outsoleMaterial: uniqueValues(products.map(product => (product as any).outsoleMaterial || (product as any).outsole_material)),
    };
  }, [products]);
  const provisionalArticleExists = useMemo(
    () => !!provisionalArticleDraft.articleNo.trim()
      && !!getArticleSummaryFromIndex(articleCatalogIndex, provisionalArticleDraft.articleNo),
    [articleCatalogIndex, provisionalArticleDraft.articleNo]
  );
  const [activeRowIndex, setActiveRowIndex] = useState(0);
  const [toolbarSearch, setToolbarSearch] = useState("");
  const [savedOrderNo, setSavedOrderNo] = useState<string | null>(null);
  const [duplicateOrderNo, setDuplicateOrderNo] = useState<string | null>(null);
  const [suggestedOrderNo, setSuggestedOrderNo] = useState<string | null>(null);

  // ── Recall & Edit Mode State ─────────────────────────────────────────────
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editingOrderNo, setEditingOrderNo] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<string | null>(null);
  const [showRecallModal, setShowRecallModal] = useState<boolean>(false);
  const [recallSearchQuery, setRecallSearchQuery] = useState<string>("");
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [recentOrdersLoading, setRecentOrdersLoading] = useState<boolean>(false);
  const [showCommercialDrawer, setShowCommercialDrawer] = useState<boolean>(false);
  const [headerDetailsCollapsed, setHeaderDetailsCollapsed] = useState(true);
  const [supplierCommercialDefaults, setSupplierCommercialDefaults] = useState<Partial<CommercialDeliveryData> | undefined>(undefined);
  const [strictItemMasterOnly, setStrictItemMasterOnly] = useState<boolean>(true);
  const [costTaxMode, setCostTaxMode] = useState<"EXCLUSIVE" | "INCLUSIVE">("EXCLUSIVE");
  const [allowBackdatedPo, setAllowBackdatedPo] = useState<boolean>(false);
  const [previewInitialTemplateId, setPreviewInitialTemplateId] = useState<string | undefined>(undefined);
  const [barcodeModalTarget, setBarcodeModalTarget] = useState<{
    article: string;
    shade: string;
    sizeQuantities: Record<string, number>;
    fallbackGs1?: string;
  } | null>(null);

  const renderGroupGs1Pill = useCallback(
    (group: GroupedSizewiseDisplayRow, centered = false) => {
      const art = (group.articleNo || group.style || group.itemCode || "").trim();
      const shade = (group.shade || "").trim();
      const summary = getBarcodesForArticleColor(articleCatalogIndex, art, shade, group.gs1Barcode);
      const hasMulti = summary.totalVariants > 1;
      const canOpenPopout = summary.entries.length > 0;

      let labelText = "GS1: —";
      if (summary.gs1Count > 0) {
        if (!hasMulti && summary.singleGs1Barcode) {
          labelText = `GS1: ${summary.singleGs1Barcode}`;
        } else if (summary.gs1Count === summary.totalVariants) {
          labelText = `GS1 (${summary.gs1Count} sizes)`;
        } else {
          labelText = `GS1 (${summary.gs1Count}/${summary.totalVariants} sizes)`;
        }
      }

      const pillTone =
        summary.gs1Count > 0
          ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/70 font-semibold"
          : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-600";

      const openPopout = () => {
        if (!canOpenPopout) return;
        setBarcodeModalTarget({
          article: art,
          shade,
          sizeQuantities: group.sizeQuantities || {},
          fallbackGs1: group.gs1Barcode,
        });
      };

      const titleText = !canOpenPopout
        ? "No verified GS1 barcode assigned yet"
        : hasMulti
          ? `Click to view all ${summary.totalVariants} size-wise barcodes (${summary.gs1Count} GS1 verified)`
          : summary.singleGs1Barcode
            ? `Verified GS1 Barcode: ${summary.singleGs1Barcode} (click for details)`
            : "No verified GS1 barcode (click to inspect other reference barcodes)";

      if (!canOpenPopout) {
        return (
          <div className={centered ? "flex items-center justify-center" : "mt-0.5 px-1.5"}>
            <span
              className="inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-mono bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-400 truncate max-w-[180px]"
              title={titleText}
            >
              {labelText}
            </span>
          </div>
        );
      }

      return (
        <div className={centered ? "flex items-center justify-center" : "mt-0.5 px-1.5"}>
          <button
            type="button"
            onClick={openPopout}
            title={titleText}
            aria-label={`View size-wise barcodes for ${art || "article"}${shade ? ` ${shade}` : ""}`}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono truncate max-w-[190px] transition cursor-pointer ${pillTone}`}
          >
            <span className="truncate">{labelText}</span>
            <span className="material-symbols-outlined text-[11px] leading-none shrink-0 opacity-75">open_in_new</span>
          </button>
        </div>
      );
    },
    [articleCatalogIndex]
  );
  const resolveGroupMatrixAvailability = useCallback(
    (artRaw: string, shadeRaw: string) => {
      const art = (artRaw || "").trim();
      const shade = (shadeRaw || "").trim();
      const summary = art ? getArticleSummaryFromIndex(articleCatalogIndex, art) : undefined;
      const configuredColors = art ? getAvailableColorsForArticle(articleCatalogIndex, art) : [];
      const hasConfiguredColors = Boolean(summary && configuredColors.length > 0);
      const isColorInvalid = Boolean(
        strictItemMasterOnly &&
        hasConfiguredColors &&
        shade &&
        !configuredColors.some(c => c.toUpperCase() === shade.toUpperCase())
      );
      const availableSizes = art && shade ? getAvailableSizesForArticleAndColor(articleCatalogIndex, art, shade) : [];
      const checkSizeAvailable = (sz: string) => {
        if (!art || !shade) return true;
        if (isColorInvalid) return false;
        if (summary && availableSizes.length > 0) return availableSizes.includes(sz);
        if (strictItemMasterOnly && summary) return false;
        return true;
      };
      return {
        summary,
        configuredColors,
        hasConfiguredColors,
        isColorInvalid,
        availableSizes,
        checkSizeAvailable,
      };
    },
    [articleCatalogIndex, strictItemMasterOnly]
  );

  const getEligibleAssortmentSizes = useCallback(
    (artRaw: string, shadeRaw: string): string[] => {
      const avail = resolveGroupMatrixAvailability(artRaw, shadeRaw);
      if (avail.isColorInvalid) return [];
      if (avail.summary && avail.availableSizes.length > 0) {
        const allowed = new Set(avail.availableSizes);
        return sizes.filter(sz => allowed.has(sz));
      }
      if (strictItemMasterOnly && avail.summary) return [];
      return sizes;
    },
    [resolveGroupMatrixAvailability, sizes, strictItemMasterOnly]
  );

  const sanitizeSizeQuantitiesForVariant = useCallback(
    (prevQtys: Record<string, number> | undefined, artRaw: string, shadeRaw: string): Record<string, number> => {
      const { checkSizeAvailable } = resolveGroupMatrixAvailability(artRaw, shadeRaw);
      const nextQtys: Record<string, number> = {};
      sizes.forEach(sz => {
        nextQtys[sz] = checkSizeAvailable(sz) ? (Number(prevQtys?.[sz]) || 0) : 0;
      });
      return nextQtys;
    },
    [resolveGroupMatrixAvailability, sizes]
  );

  const toolbarSearchRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const [header, setHeader] = useState<SizewisePOHeader>(() => {
    const base: SizewisePOHeader = {
      documentType: "Purchase Order",
      prefix: "PO",
      orderNumber: "001",
      orderDate: today,
      supplierId: "",
      supplierName: "",
      deliveryDate: defaultDelivery,
      leadTimeDays: 7,
      deliveryLocation: "Main Store (MAIN)",
      commonTaxPercent: 18,
      freightAmount: 0,
      otherCharges: 0,
      paymentTerms: "120 Days",
      businessTerms: DEFAULT_BUSINESS_TERMS,
      freightCharges: "Paid by Supplier",
      deliveryTerms: "Door Delivery",
      currency: "INR - Indian Rupee",
      buyer: currentUser?.name ? `${currentUser.name} (${currentUser.role || "MANAGER"})` : "manager (MANAGER)",
      department: "General Purchase",
      supplierReference: "",
      specialInstructions: "",
      remarks: "",
      internalNotes: "",
      priceList: "Default Purchase Price",
    };
    return initialHeader ? { ...base, ...initialHeader } : base;
  });

  const [lines, setLines] = useState<SizewisePOLine[]>(() => {
    return initialLines && initialLines.length > 0
      ? initialLines
      : [buildBlankLine(0, sizes, header.deliveryDate, undefined)];
  });

  // Derived presentation model: Groups canonical lines by Article + Color for live display
  const groupedDisplayLines = useMemo(
    () => buildGroupedSizewiseLines(lines, sizes, undefined),
    [lines, sizes]
  );

  const missingTaxGroups = useMemo(
    () =>
      groupedDisplayLines.filter(
        group => Boolean(group.articleNo || group.itemCode || group.totalQty > 0) && isTaxRateMissing(group.taxPercent)
      ),
    [groupedDisplayLines]
  );

  useEffect(() => {
    if (!initialLines?.length) firstArticleInputRef.current?.focus();
  }, []);

  useEffect(() => {
    const lineIndex = pendingArticleFocusLineIndexRef.current;
    if (lineIndex === null) return;
    const displayIndex = groupedDisplayLines.findIndex(group => group.primaryLineIndex === lineIndex);
    if (displayIndex < 0) return;
    document.getElementById(`sw-article-${displayIndex}`)?.focus();
    pendingArticleFocusLineIndexRef.current = null;
  }, [groupedDisplayLines]);

  // Sync state back to parent
  const onLinesChangeRef = useRef(onLinesChange);
  useEffect(() => {
    onLinesChangeRef.current = onLinesChange;
  }, [onLinesChange]);

  useEffect(() => {
    onLinesChangeRef.current?.(lines);
  }, [lines]);

  const onHeaderChangeRef = useRef(onHeaderChange);
  useEffect(() => {
    onHeaderChangeRef.current = onHeaderChange;
  }, [onHeaderChange]);

  useEffect(() => {
    onHeaderChangeRef.current?.(header);
  }, [header]);

  const onSizesChangeRef = useRef(onSizesChange);
  useEffect(() => {
    onSizesChangeRef.current = onSizesChange;
  }, [onSizesChange]);

  useEffect(() => {
    onSizesChangeRef.current?.(sizes);
  }, [sizes]);

  // ── Phase 2 States: Print Preview, More Actions Popover, Governed Modal ──
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [skipCostOnTab, setSkipCostOnTab] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Global Grid Import & Paste States
  const [isGlobalImportOpen, setIsGlobalImportOpen] = useState(false);
  const [initialImportText, setInitialImportText] = useState<string | undefined>(undefined);

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: "danger" | "warning" | "primary";
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    confirmLabel: "Confirm",
    variant: "primary",
    onConfirm: () => {},
  });

  // ── Phase 3 States: Images & Articles Visual Lookbook + Recommendation Engine ──
  const [visualViewMode, setVisualViewMode] = useState<"card" | "table">("card");
  const [articleImageMap, setArticleImageMap] = useState<Record<string, string>>({
    "CH-19": "https://images.unsplash.com/photo-1543163521-1bf539c55dd2?w=500&auto=format&fit=crop&q=60",
    "SH-22": "https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=500&auto=format&fit=crop&q=60",
    "SN-10": "https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?w=500&auto=format&fit=crop&q=60",
    "FM-05": "https://images.unsplash.com/photo-1614252235316-8c857d38b5f4?w=500&auto=format&fit=crop&q=60",
  });
  const [imageModalState, setImageModalState] = useState<{
    isOpen: boolean;
    rowIndex: number | null;
    itemCode: string;
    articleNo: string;
    color: string;
    currentImage: string;
    scope: "articleColor" | "article" | "itemCode" | "rowOnly";
    isUploading?: boolean;
    isOptimized?: boolean;
    uploadError?: string | null;
  }>({
    isOpen: false,
    rowIndex: null,
    itemCode: "",
    articleNo: "",
    color: "",
    currentImage: "",
    scope: "articleColor",
    isUploading: false,
    isOptimized: false,
    uploadError: null,
  });
  const [zoomLightboxUrl, setZoomLightboxUrl] = useState<string | null>(null);
  const [visualSearch, setVisualSearch] = useState<string>("");
  const [batchRecommendOpen, setBatchRecommendOpen] = useState(false);
  const [cardAssortmentOpen, setCardAssortmentOpen] = useState<number | null>(null);
  const [batchUploadState, setBatchUploadState] = useState<BatchUploadState>({
    isOpen: false,
    isDragging: false,
    items: [],
    isProcessing: false,
    progressPercent: 0,
  });
  const batchFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreActions(false);
      }
    };
    if (showMoreActions) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [showMoreActions]);

  // ── Data load ─────────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    setSuppliersLoading(true);
    try {
      try {
        const prodRes = await apiFetchV1("/inventory/?page=1&page_size=5000&sort=created_at&order=desc");
        const list = Array.isArray(prodRes) ? prodRes : prodRes?.items || [];
        if (list.length > 0) {
          setProducts(
            list.map((p: any) => ({
              id: p.id,
              code: p.code,
              name: p.name,
              price: parseFloat(p.price || 0),
              costPrice: p.cost_price ? parseFloat(p.cost_price) : 0,
              mrp: p.mrp ? parseFloat(p.mrp) : parseFloat(p.price || 0),
              barcode: p.barcode,
              gs1Barcode: p.gs1_barcode ?? p.gs1Barcode ?? undefined,
              barcodes: Array.isArray(p.barcodes) ? p.barcodes : undefined,
              brand: p.brand,
              styleCode: p.style_code,
              color: p.color,
              size: p.size,
              stock: Number(p.stock || 0),
              category: p.category,
              hsnCode: p.hsn_code || p.hsnCode,
              gstPercentage: extractItemMasterGstRate(p),
              gst_percentage: p.gst_percentage,
              attributes: p.attributes || p.attributes_json || {},
              primaryImageUrl: p.primary_image_url || p.primaryImageUrl || p.image_url,
              galleryImages: p.gallery_images || p.galleryImages,
              heel_type: p.heel_type || p.heelType,
              upper_material: p.upper_material || p.upperMaterial,
              outsole_material: p.outsole_material || p.outsoleMaterial,
              department: p.department,
              article: p.article || p.article_no,
              article_no: p.article_no || p.article,
            }))
          );
        }
      } catch {
        // inventory load is non-fatal
      }

      const supRes = await apiFetchV1("/purchase/suppliers/");
      const supList = Array.isArray(supRes) ? supRes : supRes?.items || [];
      const suppliers = supList.length > 0
        ? supList.map((s: any) => ({
            id: s.id,
            name: s.name,
            code: s.vendor_code || s.code,
            gstin: s.gstin || s.gst_number || s.tax_id || "",
            gst_number: s.gst_number || s.gstin || "",
            address: s.address || "",
            mobile: s.mobile || s.phone || "",
            phone: s.mobile || s.phone || "",
            email: s.email || "",
            city: s.city || "",
            state: s.state || "",
            pincode: s.pincode || "",
            payment_terms: s.payment_terms || (s.payment_terms_days ? `${s.payment_terms_days} Days` : "120 Days"),
            payment_terms_days: s.payment_terms_days ?? 120,
            freight_terms: s.freight_terms || "Paid by Supplier",
            delivery_terms: s.delivery_terms || ((s.freight_terms || "").toLowerCase().includes("buyer") || (s.freight_terms || "").toLowerCase().includes("to-pay") ? "Ex-Factory" : "Door Delivery"),
            currency: s.currency || "INR - Indian Rupee",
            buyer: s.buyer || undefined,
            department: s.department || undefined,
            special_instructions: s.special_instructions || "",
            business_terms: s.business_terms || s.special_instructions || "",
            commercial_terms: s.commercial_terms || undefined,
          }))
        : [];
      setSuppliersList(suppliers);

      if (!header.supplierId && suppliers.length > 0) {
        const firstSup = suppliers[0];
        setHeader(h => ({
          ...h,
          supplierId: firstSup.id,
          supplierName: firstSup.name,
          paymentTerms: firstSup.payment_terms || "120 Days",
          freightCharges: firstSup.freight_terms || h.freightCharges,
          deliveryTerms: firstSup.delivery_terms || h.deliveryTerms,
          currency: firstSup.currency || h.currency,
          buyer: firstSup.buyer || h.buyer,
          department: firstSup.department || h.department,
          specialInstructions: firstSup.special_instructions || h.specialInstructions,
          businessTerms: firstSup.business_terms || firstSup.special_instructions || h.businessTerms || DEFAULT_BUSINESS_TERMS,
        }));
      }

      // Load governed PO Purchasing Policy (strict Item Master, Exclusive GST, GRN-only barcode)
      try {
        const policyRes: any = await apiFetchV1("/purchase/purchasing-policy");
        if (policyRes) {
          if (typeof policyRes.strict_item_master_only === "boolean") {
            setStrictItemMasterOnly(policyRes.strict_item_master_only);
          }
          if (policyRes.cost_tax_mode === "INCLUSIVE" || policyRes.cost_tax_mode === "EXCLUSIVE") {
            setCostTaxMode(policyRes.cost_tax_mode);
          }
          if (typeof policyRes.allow_backdated_po === "boolean") {
            setAllowBackdatedPo(policyRes.allow_backdated_po);
          }
        }
      } catch {
        // Default strict footwear policy remains active
      }

      // Fetch active warehouses for delivery location selection
      try {
        const whRes: any = await apiFetchV1("/wms/warehouses");
        const whList = Array.isArray(whRes) ? whRes : whRes?.items || [];
        if (whList.length > 0) {
          const activeWhs = whList.filter((w: any) => w.is_active !== false);
          setAvailableWarehouses(activeWhs);
          setHeader(current => {
            if (!current.warehouseId && activeWhs.length > 0) {
              const central = activeWhs.find((w: any) => w.is_central_godown) || activeWhs[0];
              return {
                ...current,
                warehouseId: central.id,
                deliveryLocation: `${central.code} - ${central.name}`,
              };
            }
            return current;
          });
        }
      } catch (err) {
        console.warn("[PoSizewiseTab] Failed to load warehouses:", err);
      }

      // Fetch next PO number
      try {
        const nextRes: any = await apiFetchV1(
          `/purchase/orders/next-number?prefix=${encodeURIComponent(header.prefix || "PO")}`
        );
        if (nextRes?.suggested_order_no || nextRes?.next_order_no) {
          const sug = String(nextRes.suggested_order_no || nextRes.next_order_no);
          const apiPrefix = nextRes?.prefix ? String(nextRes.prefix) : undefined;
          if (sug.includes("/")) {
            setHeader(h => ({ ...h, prefix: apiPrefix || sug.split("/")[0] || h.prefix, orderNumber: sug }));
          } else if (sug.includes("-")) {
            const lastDash = sug.lastIndexOf("-");
            const pfx = sug.slice(0, lastDash);
            const num = sug.slice(lastDash + 1);
            setHeader(h => ({ ...h, prefix: apiPrefix || pfx || h.prefix, orderNumber: num }));
          } else {
            setHeader(h => ({ ...h, prefix: apiPrefix || h.prefix, orderNumber: sug }));
          }
        } else if (nextRes?.next_number) {
          setHeader(h => ({ ...h, prefix: nextRes?.prefix ? String(nextRes.prefix) : h.prefix, orderNumber: String(nextRes.next_number) }));
        }
      } catch {
        // sequence fetch is non-fatal
      }
    } catch (err) {
      onNotification?.("Load Error", "Failed to load supplier list.", "error");
    } finally {
      setSuppliersLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, []);

  // ── Recall & Load PO for Editing in Sizewise Mode ───────────────────────
  const fetchRecentOrders = useCallback(async () => {
    try {
      setRecentOrdersLoading(true);
      const res = await apiFetchV1("/purchase/orders/?page=1&page_size=8&sort=created_at&order=desc");
      const list = Array.isArray(res) ? res : res?.items || [];
      setRecentOrders(list);
    } catch {
      setRecentOrders([]);
    } finally {
      setRecentOrdersLoading(false);
    }
  }, []);

  const loadPOForEditing = useCallback(
    async (orderIdentifier: string) => {
      if (!orderIdentifier || !orderIdentifier.trim()) return;
      try {
        setSaving(true);
        const cleanId = orderIdentifier.trim();
        const fullPo = await apiFetchV1(`/purchase/orders/${cleanId}`);
        if (!fullPo || (!fullPo.id && !fullPo.order_no)) {
          onNotification?.("PO Not Found", `Could not find purchase order '${cleanId}'.`, "error");
          return;
        }

        setEditingOrderId(fullPo.id || null);
        const rawNo = fullPo.order_no || cleanId;
        setEditingOrderNo(rawNo);
        setEditingStatus((fullPo.status || "DRAFT").toUpperCase());

        // Parse prefix and number
        const lastDash = rawNo.lastIndexOf("-");
        if (lastDash > 0) {
          setHeader(h => ({
            ...h,
            prefix: rawNo.substring(0, lastDash),
            orderNumber: rawNo.substring(lastDash + 1),
            orderDate: fullPo.order_date || h.orderDate,
            deliveryDate: fullPo.delivery_date || h.deliveryDate,
          }));
        } else {
          setHeader(h => ({
            ...h,
            orderNumber: rawNo,
            orderDate: fullPo.order_date || h.orderDate,
            deliveryDate: fullPo.delivery_date || h.deliveryDate,
          }));
        }

        // Restore frozen Commercial Terms snapshot from saved PO
        const commSnap = fullPo.commercial_terms || fullPo.rule_snapshots?.commercial_terms;
        let restoredPayment = commSnap?.payment_terms;
        let restoredFreight = commSnap?.freight_terms;
        let restoredCurrency = commSnap?.currency;
        let restoredBuyer = commSnap?.buyer;
        let restoredDepartment = commSnap?.department;
        let restoredInstructions = commSnap?.special_instructions;
        let restoredRef = commSnap?.supplier_reference;
        let restoredBusinessTerms = commSnap?.business_terms;

        // Fallback: parse from notes string if legacy PO without structured snapshot
        if (!commSnap && fullPo.notes) {
          const parts = String(fullPo.notes).split("|");
          for (const part of parts) {
            const idx = part.indexOf(":");
            if (idx > -1) {
              const k = part.substring(0, idx).trim().toLowerCase();
              const v = part.substring(idx + 1).trim();
              if (k.includes("payment")) restoredPayment = v;
              else if (k.includes("freight")) restoredFreight = v;
              else if (k.includes("currency")) restoredCurrency = v;
              else if (k.includes("buyer")) restoredBuyer = v;
              else if (k.includes("dept") || k.includes("department")) restoredDepartment = v;
              else if (k.includes("instruction")) restoredInstructions = v;
              else if (k.includes("ref")) restoredRef = v;
              else if (k.includes("business") || k.includes("terms")) restoredBusinessTerms = v;
            }
          }
        }

        // Supplier match (restoring frozen commercial terms snapshot)
        if (fullPo.supplier_id || fullPo.supplier) {
          const found = suppliersList.find(
            s => s.id === fullPo.supplier_id || s.name === fullPo.supplier_name || s.name === fullPo.supplier
          );
          if (found) {
            setHeader(h => ({
              ...h,
              supplierId: found.id,
              supplierName: found.name,
              paymentTerms: restoredPayment ?? h.paymentTerms ?? "120 Days",
              freightCharges: restoredFreight ?? h.freightCharges,
              currency: restoredCurrency ?? h.currency,
              buyer: restoredBuyer ?? h.buyer,
              department: restoredDepartment ?? h.department,
              specialInstructions: restoredInstructions ?? h.specialInstructions,
              supplierReference: restoredRef ?? h.supplierReference,
              businessTerms: restoredBusinessTerms ?? h.businessTerms ?? DEFAULT_BUSINESS_TERMS,
            }));
          } else if (fullPo.supplier_id) {
            setHeader(h => ({
              ...h,
              supplierId: fullPo.supplier_id,
              supplierName: fullPo.supplier_name || "Supplier",
              paymentTerms: restoredPayment ?? h.paymentTerms ?? "120 Days",
              freightCharges: restoredFreight ?? h.freightCharges,
              currency: restoredCurrency ?? h.currency,
              buyer: restoredBuyer ?? h.buyer,
              department: restoredDepartment ?? h.department,
              specialInstructions: restoredInstructions ?? h.specialInstructions,
              supplierReference: restoredRef ?? h.supplierReference,
              businessTerms: restoredBusinessTerms ?? h.businessTerms ?? DEFAULT_BUSINESS_TERMS,
            }));
          }
        } else if (restoredPayment || restoredFreight || restoredCurrency || restoredBuyer || restoredDepartment || restoredInstructions || restoredRef || restoredBusinessTerms) {
          setHeader(h => ({
            ...h,
            paymentTerms: restoredPayment ?? h.paymentTerms ?? "120 Days",
            freightCharges: restoredFreight ?? h.freightCharges,
            currency: restoredCurrency ?? h.currency,
            buyer: restoredBuyer ?? h.buyer,
            department: restoredDepartment ?? h.department,
            specialInstructions: restoredInstructions ?? h.specialInstructions,
            supplierReference: restoredRef ?? h.supplierReference,
            businessTerms: restoredBusinessTerms ?? h.businessTerms ?? DEFAULT_BUSINESS_TERMS,
          }));
        }

        // Parse items and detect scale
        const poItems = fullPo.items || [];
        let detectedScale = selectedScaleKey;
        const hasEuSizes = poItems.some((it: any) => {
          const code = it.code || it.item_code || "";
          return /-(3[6-9]|4[0-5])$/.test(code) || (it.size_quantities && Object.keys(it.size_quantities).some(k => ["36","37","38","39","40","41","42","43","44"].includes(k)));
        });
        if (hasEuSizes) {
          detectedScale = "FOOTWEAR_EU";
          setSelectedScaleKey("FOOTWEAR_EU");
          setSizes(SIZE_SCALE_PRESETS["FOOTWEAR_EU"].sizes);
        }

        const activeSizes = SIZE_SCALE_PRESETS[detectedScale]?.sizes || sizes;

        const groupedPoMap = new Map<string, SizewisePOLine>();
        poItems.forEach((item: any, idx: number) => {
          const rawCode = item.code || item.item_code || item.itemCode || item.sku || `ITEM-${idx + 1}`;
          const rawName = item.name || item.product_name || item.product || item.item_name || "Purchased Product";
          const extracted = extractArticleAndColor(
            rawCode,
            rawName,
            item.style || item.style_code,
            item.shade || item.color
          );
          const art = item.article_no || item.provisional_article_no || extracted.article || rawCode;
          const col = extracted.color || item.shade || "";
          const groupKey = `${art.toUpperCase()}:::${col.toUpperCase()}`;

          const sizeQtys: Record<string, number> = {};
          activeSizes.forEach(sz => {
            sizeQtys[sz] = item.sizeQuantities?.[sz] || item.size_quantities?.[sz] || 0;
          });
          let totalQty = activeSizes.reduce((sum, sz) => sum + (sizeQtys[sz] || 0), 0);
          const itemQty = Number(item.quantity || item.qty || 0);
          if (totalQty === 0 && itemQty > 0) {
            const codeStr = item.code || item.item_code || "";
            const szMatch = codeStr.match(/-([A-Za-z0-9]+)$/);
            const matchedSz = szMatch ? szMatch[1].toUpperCase() : null;
            if (matchedSz && activeSizes.includes(matchedSz)) {
              sizeQtys[matchedSz] = itemQty;
              totalQty = itemQty;
            } else {
              const midSz = activeSizes[Math.floor(activeSizes.length / 2)] || activeSizes[0];
              sizeQtys[midSz] = itemQty;
              totalQty = itemQty;
            }
          }
          const rate = parseFloat(item.rate || item.cost_price || item.unit_price || 0);

          // Lookup matching product in catalog index
          const matchedProduct = products.find(
            p => p.id === item.product_id || p.code === rawCode || (item.barcode && p.barcode === item.barcode)
          );
          const matchedVariant = art ? resolveVariantFromIndex(articleCatalogIndex, art, col, "") : undefined;
          const origProduct = matchedProduct || matchedVariant?.originalProduct;
          const fwAttrs = resolveFootwearAttributes(origProduct || item);
          const prevGs1 = (item.gs1_barcode || item.gs1Barcode || extractItemMasterGs1Barcode(origProduct) || "").trim();

          const sizeRatesMap: Record<string, number> = {};
          activeSizes.forEach(sz => {
            if ((sizeQtys[sz] || 0) > 0 && rate > 0) {
              sizeRatesMap[sz] = rate;
            }
          });

          if (!groupedPoMap.has(groupKey)) {
            groupedPoMap.set(groupKey, {
              id: `sw-line-${groupedPoMap.size + 1}`,
              sNo: groupedPoMap.size + 1,
              itemCode: rawCode,
              articleNo: art,
              barcode: item.barcode || origProduct?.barcode || "",
              gs1Barcode: prevGs1,
              product: rawName,
              brand: item.brand || origProduct?.brand || "",
              style: art,
              shade: col,
              unit: item.unit || item.uom || "Pair",
              sizeQuantities: sizeQtys,
              sizeRates: sizeRatesMap,
              totalQty,
              rate,
              stockOnHand: Number(item.stock || item.stockOnHand || origProduct?.stock || 0),
              taxPercent: extractItemMasterGstRate(item) ?? (origProduct ? extractItemMasterGstRate(origProduct) : undefined),
              netValue: computeSizewiseLineNetValue(sizeQtys, sizeRatesMap, rate, activeSizes),
              deliveryDate: item.delivery_date || header.deliveryDate,
              originalProduct: origProduct,
              isNewArticle: item.is_new_article == null ? (!origProduct && !!art) : !!item.is_new_article,
              provisionalCategory: item.category || item.provisional_category || "",
              provisionalHsnCode: item.hsn_code || item.provisional_hsn_code || "",
              provisionalMrp: item.mrp == null ? undefined : Number(item.mrp),
              provisionalSize: item.size || item.provisional_size || "",
              imageUrl: item.imageUrl || origProduct?.primaryImageUrl,
              heelType: fwAttrs.heels !== "—" ? fwAttrs.heels : undefined,
              upperMaterial: fwAttrs.upperMaterial !== "—" ? fwAttrs.upperMaterial : undefined,
              outsoleMaterial: fwAttrs.outsole !== "—" ? fwAttrs.outsole : undefined,
            });
          } else {
            const existing = groupedPoMap.get(groupKey)!;
            activeSizes.forEach(sz => {
              if (sizeQtys[sz]) {
                existing.sizeQuantities[sz] = (existing.sizeQuantities[sz] || 0) + sizeQtys[sz];
                if (rate > 0) {
                  existing.sizeRates = existing.sizeRates || {};
                  existing.sizeRates[sz] = rate;
                }
              }
            });
            existing.totalQty = activeSizes.reduce((sum, sz) => sum + (existing.sizeQuantities[sz] || 0), 0);
            existing.netValue = computeSizewiseLineNetValue(existing.sizeQuantities, existing.sizeRates, existing.rate, activeSizes);
            if (!existing.barcode && (item.barcode || origProduct?.barcode)) {
              existing.barcode = item.barcode || origProduct?.barcode;
            }
            if (!existing.gs1Barcode && prevGs1) {
              existing.gs1Barcode = prevGs1;
            }
            if (!existing.originalProduct && origProduct) existing.originalProduct = origProduct;
            if (!existing.heelType && fwAttrs.heels !== "—") existing.heelType = fwAttrs.heels;
            if (!existing.upperMaterial && fwAttrs.upperMaterial !== "—") existing.upperMaterial = fwAttrs.upperMaterial;
            if (!existing.outsoleMaterial && fwAttrs.outsole !== "—") existing.outsoleMaterial = fwAttrs.outsole;
            if (!existing.imageUrl && (item.imageUrl || origProduct?.primaryImageUrl)) {
              existing.imageUrl = item.imageUrl || origProduct?.primaryImageUrl;
            }
          }
        });

        const newLines: SizewisePOLine[] = Array.from(groupedPoMap.values()).map((l, i) => ({
          ...l,
          sNo: i + 1,
          id: `sw-line-${i + 1}`,
        }));

        if (newLines.length > 0) {
          setLines(newLines);
        }
        setShowRecallModal(false);
        onNotification?.(
          "PO Loaded",
          `Loaded Purchase Order ${fullPo.order_no} (${fullPo.status || "DRAFT"}) into Sizewise Matrix.`,
          "success"
        );
      } catch (err: any) {
        onNotification?.("Load Failed", `Could not recall PO: ${err.message || "Unknown error"}`, "error");
      } finally {
        setSaving(false);
      }
    },
    [selectedScaleKey, sizes, suppliersList, header.commonTaxPercent, header.deliveryDate, onNotification]
  );

  useEffect(() => {
    if (orderToEdit) {
      loadPOForEditing(orderToEdit);
    }
  }, [orderToEdit, loadPOForEditing]);

  const handleNewPO = useCallback(async () => {
    setEditingOrderId(null);
    setEditingOrderNo(null);
    setEditingStatus(null);
    onClearOrderToEdit?.();
    setHeader(h => ({ ...h, orderDate: today }));
    setLines([buildBlankLine(0, sizes, header.deliveryDate, undefined)]);
    try {
      const nextRes: any = await apiFetchV1(
        `/purchase/orders/next-number?prefix=${encodeURIComponent(header.prefix || "PO")}`
      );
      if (nextRes?.suggested_order_no || nextRes?.next_order_no) {
        const sug = String(nextRes.suggested_order_no || nextRes.next_order_no);
        const apiPrefix = nextRes?.prefix ? String(nextRes.prefix) : undefined;
        if (sug.includes("/")) {
          setHeader(h => ({ ...h, prefix: apiPrefix || sug.split("/")[0] || h.prefix, orderNumber: sug }));
        } else if (sug.includes("-")) {
          const lastDash = sug.lastIndexOf("-");
          const pfx = sug.slice(0, lastDash);
          const num = sug.slice(lastDash + 1);
          setHeader(h => ({ ...h, prefix: apiPrefix || pfx || h.prefix, orderNumber: num }));
        } else {
          setHeader(h => ({ ...h, prefix: apiPrefix || h.prefix, orderNumber: sug }));
        }
      } else if (nextRes?.next_number) {
        setHeader(h => ({ ...h, prefix: nextRes?.prefix ? String(nextRes.prefix) : h.prefix, orderNumber: String(nextRes.next_number) }));
      }
    } catch {
      // non-fatal
    }
    onNotification?.("New PO", "Workspace cleared. Ready for new purchase order.", "info");
  }, [header.deliveryDate, header.commonTaxPercent, header.prefix, sizes, onClearOrderToEdit, onNotification]);

  const selectedSupplier = useMemo(
    () => suppliersList.find(s => s.id === header.supplierId) || null,
    [suppliersList, header.supplierId]
  );

  // ── Line helpers ──────────────────────────────────────────────────────
  const updateLine = useCallback(
    (idx: number, patch: Partial<SizewisePOLine>) => {
      setLines(prev =>
        prev.map((line, i) => {
          if (i !== idx) return line;
          const merged = { ...line, ...patch };
          if (patch.rate !== undefined && merged.isNewArticle && merged.provisionalMrpMarkupPercent != null) {
            const calculatedMrp = calculateProfileMrp(
              merged.rate,
              merged.provisionalMrpMarkupPercent,
              merged.provisionalMrpMarginBasis,
              merged.provisionalMrpRounding
            );
            if (calculatedMrp != null) merged.provisionalMrp = calculatedMrp;
          }
          const totalQty = sizes.reduce((s, sz) => s + (merged.sizeQuantities[sz] || 0), 0);
          const netValue = computeSizewiseLineNetValue(merged.sizeQuantities, merged.sizeRates, merged.rate, sizes);
          return { ...merged, totalQty, netValue };
        })
      );
    },
    [sizes]
  );

  const openProvisionalArticleDrawer = (idx: number, fallbackArticle = "") => {
    const line = lines[idx];
    const articleNo = (line?.articleNo || line?.style || line?.itemCode || fallbackArticle).trim();
    setActiveRowIndex(idx);
    setProvisionalArticleDraft({
      articleNo,
      productName: line?.product || "",
      category: line?.provisionalCategory || "",
      brand: line?.brand || "",
      color: line?.shade || "",
      size: line?.provisionalSize || "",
      hsnCode: line?.provisionalHsnCode || "",
      mrp: line?.provisionalMrp == null ? "" : String(line.provisionalMrp),
      uom: line?.unit || "Pcs",
      gstRate: line?.taxPercent == null ? "" : String(line.taxPercent),
      heelType: line?.heelType || "",
      upperMaterial: line?.upperMaterial || "",
      outsoleMaterial: line?.outsoleMaterial || "",
      mrpMarkupPercent: line?.provisionalMrpMarkupPercent == null ? "" : String(line.provisionalMrpMarkupPercent),
      mrpMarginBasis: line?.provisionalMrpMarginBasis || "markup_on_cost",
      mrpRounding: line?.provisionalMrpRounding || "none",
    });
    setArticleLookupQuery(articleNo);
    setArticleDrawerMode("catalog");
    setShowCreateProductDrawer(true);
  };

  const handleArticleChange = useCallback((idx: number, val: string) => {
    const art = val.trim();
    const summary = getArticleSummaryFromIndex(articleCatalogIndex, art);
    if (summary) {
      const availableColors = getAvailableColorsForArticle(articleCatalogIndex, summary.article);
      const currColor = (lines[idx]?.shade || "").toUpperCase();
      const keepColor = availableColors.map(c => c.toUpperCase()).includes(currColor);
      const newShade = keepColor ? currColor : (availableColors.length === 1 ? availableColors[0] : "");
      const matchedVariant = newShade ? resolveVariantFromIndex(articleCatalogIndex, summary.article, newShade, "") : undefined;
      const fwAttrs = resolveFootwearAttributes(matchedVariant?.originalProduct || (summary as any));
      const resolvedTax = matchedVariant?.gstPercentage !== undefined
        ? matchedVariant.gstPercentage
        : (extractItemMasterGstRate(matchedVariant?.originalProduct) ?? summary.gstPercentage);

      const sanitizedQtys = sanitizeSizeQuantitiesForVariant(lines[idx]?.sizeQuantities, summary.article, newShade);
      updateLine(idx, {
        articleNo: summary.article,
        style: summary.article,
        itemCode: lines[idx]?.itemCode || summary.article,
        isNewArticle: false,
        brand: summary.brand || lines[idx]?.brand,
        product: summary.name || lines[idx]?.product,
        rate: summary.costPrice || lines[idx]?.rate,
        taxPercent: resolvedTax,
        imageUrl: summary.imageUrl || lines[idx]?.imageUrl,
        shade: newShade,
        sizeQuantities: sanitizedQtys,
        gs1Barcode: matchedVariant?.gs1Barcode ?? extractItemMasterGs1Barcode(matchedVariant?.originalProduct) ?? summary.gs1Barcode ?? undefined,
        originalProduct: matchedVariant?.originalProduct || lines[idx]?.originalProduct,
        heelType: fwAttrs.heels !== "—" ? fwAttrs.heels : lines[idx]?.heelType,
        upperMaterial: fwAttrs.upperMaterial !== "—" ? fwAttrs.upperMaterial : lines[idx]?.upperMaterial,
        outsoleMaterial: fwAttrs.outsole !== "—" ? fwAttrs.outsole : lines[idx]?.outsoleMaterial,
      });
    } else {
      updateLine(idx, {
        articleNo: val,
        style: val,
        itemCode: lines[idx]?.isNewArticle ? (lines[idx]?.itemCode || val) : val,
        isNewArticle: strictItemMasterOnly ? false : !!art,
        gs1Barcode: undefined,
        originalProduct: undefined,
      });
    }
  }, [articleCatalogIndex, lines, sanitizeSizeQuantitiesForVariant, strictItemMasterOnly, updateLine]);

  const handleColorChange = useCallback((idx: number, val: string) => {
    const shadeVal = val.toUpperCase();
    const art = lines[idx]?.articleNo || lines[idx]?.style;
    const variant = art ? resolveVariantFromIndex(articleCatalogIndex, art, shadeVal, "") : undefined;
    const fwAttrs = resolveFootwearAttributes(variant?.originalProduct);
    const variantSummary = art ? getArticleSummaryFromIndex(articleCatalogIndex, art) : undefined;
    const itemMasterTax = variant
      ? (variant.gstPercentage !== undefined
          ? variant.gstPercentage
          : (extractItemMasterGstRate(variant.originalProduct) ?? variantSummary?.gstPercentage))
      : undefined;
    const sanitizedQtys = art ? sanitizeSizeQuantitiesForVariant(lines[idx]?.sizeQuantities, art, shadeVal) : lines[idx]?.sizeQuantities;
    updateLine(idx, {
      shade: shadeVal,
      ...(sanitizedQtys ? { sizeQuantities: sanitizedQtys } : {}),
      ...(variant ? {
        rate: variant.costPrice || lines[idx]?.rate,
        taxPercent: itemMasterTax,
        imageUrl: variant.imageUrl || lines[idx]?.imageUrl,
        gs1Barcode: variant.gs1Barcode ?? extractItemMasterGs1Barcode(variant.originalProduct) ?? undefined,
        originalProduct: variant.originalProduct || lines[idx]?.originalProduct,
        heelType: fwAttrs.heels !== "—" ? fwAttrs.heels : lines[idx]?.heelType,
        upperMaterial: fwAttrs.upperMaterial !== "—" ? fwAttrs.upperMaterial : lines[idx]?.upperMaterial,
        outsoleMaterial: fwAttrs.outsole !== "—" ? fwAttrs.outsole : lines[idx]?.outsoleMaterial,
      } : {}),
    });
  }, [articleCatalogIndex, lines, sanitizeSizeQuantitiesForVariant, updateLine]);

  // ── Grouped Grid Cell Modification Handlers (Non-destructive to variant identities) ──
  const handleGroupSizeQtyChange = useCallback(
    (group: GroupedSizewiseDisplayRow, sz: string, qty: number) => {
      const targetIdx = group.sizeToLineIndex[sz] !== undefined ? group.sizeToLineIndex[sz] : group.primaryLineIndex;
      const art = (group.articleNo || group.style || "").trim();
      const col = (group.shade || "").trim();
      const szVariant = art && col ? resolveVariantFromIndex(articleCatalogIndex, art, col, sz) : undefined;
      const fallbackRate = szVariant?.costPrice || group.rate || 0;
      setLines(prev =>
        prev.map((line, i) => {
          if (i === targetIdx) {
            const sizeQuantities = { ...line.sizeQuantities, [sz]: qty };
            const sizeRates = { ...(line.sizeRates || {}) };
            if (qty > 0 && (!sizeRates[sz] || sizeRates[sz] <= 0) && fallbackRate > 0) {
              sizeRates[sz] = fallbackRate;
            }
            const itemMasterSizeTax = szVariant?.gstPercentage !== undefined
              ? szVariant.gstPercentage
              : extractItemMasterGstRate(szVariant?.originalProduct);
            const nextTax = isTaxRateMissing(line.taxPercent) ? itemMasterSizeTax : line.taxPercent;
            const sizeGs1 = szVariant?.gs1Barcode ?? extractItemMasterGs1Barcode(szVariant?.originalProduct);
            const nextGs1 = line.gs1Barcode || sizeGs1 || "";
            const totalQty = sizes.reduce((s, s2) => s + (sizeQuantities[s2] || 0), 0);
            const netValue = computeSizewiseLineNetValue(sizeQuantities, sizeRates, line.rate, sizes);
            return { ...line, sizeQuantities, sizeRates, taxPercent: nextTax, gs1Barcode: nextGs1 || line.gs1Barcode, totalQty, netValue };
          }
          // Zero out from other members of the same group to maintain single source of truth for that size
          if (group.memberLineIndices.includes(i) && line.sizeQuantities?.[sz]) {
            const sizeQuantities = { ...line.sizeQuantities, [sz]: 0 };
            const totalQty = sizes.reduce((s, s2) => s + (sizeQuantities[s2] || 0), 0);
            const netValue = computeSizewiseLineNetValue(sizeQuantities, line.sizeRates, line.rate, sizes);
            return { ...line, sizeQuantities, totalQty, netValue };
          }
          return line;
        })
      );
    },
    [sizes, articleCatalogIndex]
  );

  const handleGroupSizeRateChange = useCallback(
    (group: GroupedSizewiseDisplayRow, sz: string, newSizeRate: number) => {
      const targetIdx = group.sizeToLineIndex[sz] !== undefined ? group.sizeToLineIndex[sz] : group.primaryLineIndex;
      const safeRate = Math.max(0, Number(newSizeRate) || 0);
      setLines(prev =>
        prev.map((line, i) => {
          if (i === targetIdx) {
            const sizeRates = { ...(line.sizeRates || {}), [sz]: safeRate };
            const netValue = computeSizewiseLineNetValue(line.sizeQuantities, sizeRates, line.rate, sizes);
            return { ...line, sizeRates, netValue };
          }
          return line;
        })
      );
    },
    [sizes]
  );

  const handleGroupRateChange = useCallback(
    (group: GroupedSizewiseDisplayRow, newRate: number) => {
      setLines(prev =>
        prev.map((line, i) => {
          if (group.memberLineIndices.includes(i)) {
            const updatedSizeRates: Record<string, number> = { ...(line.sizeRates || {}) };
            sizes.forEach((sz) => {
              if (!updatedSizeRates[sz] || updatedSizeRates[sz] === line.rate) {
                updatedSizeRates[sz] = newRate;
              }
            });
            const netValue = computeSizewiseLineNetValue(line.sizeQuantities, updatedSizeRates, newRate, sizes);
            return { ...line, rate: newRate, sizeRates: updatedSizeRates, netValue };
          }
          return line;
        })
      );
    },
    [sizes]
  );

  const handleGroupTaxChange = useCallback(
    (group: GroupedSizewiseDisplayRow, newTax: number | undefined) => {
      setLines(prev =>
        prev.map((line, i) => {
          if (group.memberLineIndices.includes(i)) {
            return { ...line, taxPercent: newTax };
          }
          return line;
        })
      );
    },
    []
  );

  const handleGroupDeliveryDateChange = useCallback(
    (group: GroupedSizewiseDisplayRow, newDate: string) => {
      setLines(prev =>
        prev.map((line, i) => {
          if (group.memberLineIndices.includes(i)) {
            return { ...line, deliveryDate: newDate };
          }
          return line;
        })
      );
    },
    []
  );

  const handleGroupArticleChange = useCallback(
    (group: GroupedSizewiseDisplayRow, newArticle: string) => {
      handleArticleChange(group.primaryLineIndex, newArticle);
      if (group.memberLineIndices.length > 1) {
        const provisional = !!newArticle.trim() && !getArticleSummaryFromIndex(articleCatalogIndex, newArticle);
        setLines(prev =>
          prev.map((line, i) => {
            if (group.memberLineIndices.includes(i) && i !== group.primaryLineIndex) {
              const sanitizedQtys = provisional
                ? line.sizeQuantities
                : sanitizeSizeQuantitiesForVariant(line.sizeQuantities, newArticle, line.shade || "");
              const totalQty = sizes.reduce((s, sz) => s + (sanitizedQtys[sz] || 0), 0);
              return {
                ...line,
                articleNo: newArticle,
                style: newArticle,
                isNewArticle: provisional,
                originalProduct: provisional ? undefined : line.originalProduct,
                sizeQuantities: sanitizedQtys,
                totalQty,
                netValue: computeSizewiseLineNetValue(sanitizedQtys, line.sizeRates, line.rate, sizes),
              };
            }
            return line;
          })
        );
      }
    },
    [articleCatalogIndex, handleArticleChange, sanitizeSizeQuantitiesForVariant, sizes]
  );

  const handleGroupColorChange = useCallback(
    (group: GroupedSizewiseDisplayRow, newColor: string) => {
      handleColorChange(group.primaryLineIndex, newColor);
      if (group.memberLineIndices.length > 1) {
        const upperShade = newColor.toUpperCase();
        setLines(prev =>
          prev.map((line, i) => {
            if (group.memberLineIndices.includes(i) && i !== group.primaryLineIndex) {
              const art = line.articleNo || line.style || "";
              const sanitizedQtys = art
                ? sanitizeSizeQuantitiesForVariant(line.sizeQuantities, art, upperShade)
                : line.sizeQuantities;
              const totalQty = sizes.reduce((s, sz) => s + (sanitizedQtys[sz] || 0), 0);
              return {
                ...line,
                shade: upperShade,
                sizeQuantities: sanitizedQtys,
                totalQty,
                netValue: computeSizewiseLineNetValue(sanitizedQtys, line.sizeRates, line.rate, sizes),
              };
            }
            return line;
          })
        );
      }
    },
    [handleColorChange, sanitizeSizeQuantitiesForVariant, sizes]
  );

  const handleGroupProductChange = useCallback(
    (group: GroupedSizewiseDisplayRow, product: string) => {
      setLines(prev =>
        prev.map((line, index) =>
          group.memberLineIndices.includes(index) ? { ...line, product } : line
        )
      );
    },
    []
  );

  const openArticleMappingReview = useCallback((group: GroupedSizewiseDisplayRow) => {
    const line = lines[group.primaryLineIndex];
    const productName = group.product.trim();
    const options = getArticleMappingOptions(articleCatalogIndex, productName);
    const exactMatch = options.find(option =>
      option.values.productName.trim().toLocaleLowerCase() === productName.toLocaleLowerCase()
    );
    const carrySource = carryForwardDefaults
      ? [...lines.slice(0, group.primaryLineIndex)].reverse().find(candidate =>
        Boolean(candidate.product || candidate.articleNo || candidate.provisionalCategory)
      )
      : undefined;
    const category = recommendArticleCategory(productName) ||
      line?.provisionalCategory ||
      defaultArticleProfile?.category ||
      carrySource?.provisionalCategory ||
      SIZE_SCALE_PRESETS[selectedScaleKey]?.category ||
      "";
    const currentHasArticle = Boolean(line?.articleNo || line?.style || line?.isNewArticle);
    setArticleMappingTarget({
      lineIndices: group.memberLineIndices,
      initialValue: exactMatch?.values || {
        articleNo: group.articleNo || group.style || "",
        productName,
        category,
        brand: line?.brand || defaultArticleProfile?.brand || carrySource?.brand || "",
        hsnCode: line?.provisionalHsnCode || defaultArticleProfile?.hsn_code || carrySource?.provisionalHsnCode || "",
        gstRate: String(currentHasArticle && line?.taxPercent != null
          ? line.taxPercent
          : defaultArticleProfile?.gst_rate ?? line?.taxPercent ?? header.commonTaxPercent),
        unit: defaultArticleProfile?.uom ||
          recommendArticleUom(category, productName, sizes) ||
          carrySource?.unit ||
          (line?.unit && line.unit !== "Pcs" ? line.unit : "") ||
          "Pcs",
        rate: line?.rate ? String(line.rate) : carrySource?.rate ? String(carrySource.rate) : "",
        mrp: line?.provisionalMrp != null
          ? String(line.provisionalMrp)
          : carrySource?.provisionalMrp == null ? "" : String(carrySource.provisionalMrp),
        color: group.shade || "",
        heelType: line?.heelType || defaultArticleProfile?.heel_type || carrySource?.heelType || "",
        upperMaterial: line?.upperMaterial || defaultArticleProfile?.upper_material || carrySource?.upperMaterial || "",
        outsoleMaterial: line?.outsoleMaterial || defaultArticleProfile?.outsole_material || carrySource?.outsoleMaterial || "",
        imageUrl: line?.imageUrl || carrySource?.imageUrl || "",
      },
    });
  }, [articleCatalogIndex, carryForwardDefaults, defaultArticleProfile, header.commonTaxPercent, lines, selectedScaleKey, sizes]);

  const applyArticleMapping = useCallback((value: ArticleMappingDraft, isNewArticle: boolean) => {
    if (!articleMappingTarget) return;
    const articleNo = value.articleNo.trim();
    const rate = Number(value.rate) || 0;
    const mrp = Number(value.mrp) || 0;
    const trimmedGst = value.gstRate.trim();
    const taxPercent = trimmedGst === ""
      ? undefined
      : (Number.isFinite(Number(trimmedGst)) ? Number(trimmedGst) : undefined);
    setLines(prev => prev.map((line, index) => {
      if (!articleMappingTarget.lineIndices.includes(index)) return line;
      const sizeQuantities = line.sizeQuantities || {};
      const totalQty = sizes.reduce((total, size) => total + (sizeQuantities[size] || 0), 0);
      const lineSize = line.provisionalSize ||
        Object.keys(sizeQuantities).find(size => sizeQuantities[size] > 0) ||
        "";
      const existingVariant = !isNewArticle && lineSize
        ? resolveVariantFromIndex(articleCatalogIndex, articleNo, value.color, lineSize)
        : undefined;
      return {
        ...line,
        articleNo,
        style: articleNo,
        itemCode: line.itemCode || articleNo,
        product: value.productName.trim(),
        brand: value.brand.trim(),
        shade: value.color.trim().toUpperCase(),
        unit: value.unit.trim() || "Pcs",
        rate,
        taxPercent,
        provisionalCategory: value.category.trim(),
        provisionalHsnCode: value.hsnCode.trim(),
        provisionalMrp: mrp || undefined,
        heelType: value.heelType.trim(),
        upperMaterial: value.upperMaterial.trim(),
        outsoleMaterial: value.outsoleMaterial.trim(),
        imageUrl: value.imageUrl.trim() || undefined,
        isNewArticle,
        originalProduct: existingVariant?.originalProduct,
        totalQty,
        netValue: totalQty * rate,
      };
    }));
    setArticleMappingTarget(null);
  }, [articleCatalogIndex, articleMappingTarget, sizes]);

  const handleGroupDelete = useCallback(
    (group: GroupedSizewiseDisplayRow) => {
      setLines(prev =>
        {
          const remaining = prev.filter((_, i) => !group.memberLineIndices.includes(i));
          if (remaining.length === 0) {
            return [buildBlankLine(0, sizes, header.deliveryDate, undefined)];
          }
          return remaining.map((line, i) => ({ ...line, sNo: i + 1, id: `sw-line-${i + 1}` }));
        }
      );
    },
    [sizes, header.deliveryDate, header.commonTaxPercent]
  );

  const handleApplyRecommendationToGroup = useCallback(
    (group: GroupedSizewiseDisplayRow, curve: "bell" | "core" | "uniform") => {
      const eligibleSizes = getEligibleAssortmentSizes(group.articleNo || group.style || "", group.shade || "");
      if (eligibleSizes.length === 0) {
        onNotification?.(
          "No Configured Sizes",
          `No Item Master sizes are configured for ${group.articleNo || group.style || "this article"}${group.shade ? ` (${group.shade})` : ""}.`,
          "warning"
        );
        return;
      }
      const eligibleSet = new Set(eligibleSizes);
      const eligibleTotalQty = eligibleSizes.reduce((sum, sz) => sum + (Number(group.sizeQuantities?.[sz]) || 0), 0);
      const targetQty = eligibleTotalQty > 0 ? eligibleTotalQty : (group.totalQty > 0 ? group.totalQty : 12);
      const newQtys = recommendSizeAssortment(eligibleSizes, targetQty, curve);
      setLines(prev => {
        const next = [...prev];
        sizes.forEach(sz => {
          const targetIdx = group.sizeToLineIndex[sz] !== undefined ? group.sizeToLineIndex[sz] : group.primaryLineIndex;
          const nextQty = eligibleSet.has(sz) ? (newQtys[sz] || 0) : 0;
          if (next[targetIdx]) {
            next[targetIdx] = {
              ...next[targetIdx],
              sizeQuantities: {
                ...next[targetIdx].sizeQuantities,
                [sz]: nextQty,
              },
            };
          }
          group.memberLineIndices.forEach(idx => {
            if (idx !== targetIdx && next[idx]?.sizeQuantities?.[sz]) {
              next[idx] = {
                ...next[idx],
                sizeQuantities: {
                  ...next[idx].sizeQuantities,
                  [sz]: 0,
                },
              };
            }
          });
        });
        group.memberLineIndices.forEach(idx => {
          if (next[idx]) {
            const tQty = sizes.reduce((s, sz) => s + (next[idx].sizeQuantities[sz] || 0), 0);
            next[idx] = {
              ...next[idx],
              totalQty: tQty,
              netValue: computeSizewiseLineNetValue(next[idx].sizeQuantities, next[idx].sizeRates, next[idx].rate, sizes),
            };
          }
        });
        return next;
      });
      onNotification?.(
        "Assortment Applied",
        `Applied ${curve.toUpperCase()} curve across ${eligibleSizes.length} configured size(s) for ${group.articleNo || group.style || "article"} (${group.shade || "Standard"}).`,
        "info"
      );
    },
    [getEligibleAssortmentSizes, sizes, onNotification]
  );

  const updateSizeQty = useCallback(
    (lineIdx: number, sz: string, qty: number) => {
      setLines(prev =>
        prev.map((line, i) => {
          if (i !== lineIdx) return line;
          const sizeQuantities = { ...line.sizeQuantities, [sz]: qty };
          const totalQty = sizes.reduce((s, s2) => s + (sizeQuantities[s2] || 0), 0);
          const netValue = totalQty * (line.rate || 0);
          return { ...line, sizeQuantities, totalQty, netValue };
        })
      );
    },
    [sizes]
  );

  const addBlankRow = useCallback(() => {
    setLines(prev => [
      ...prev,
      (() => {
        const source = carryForwardDefaults
          ? (prev[activeRowIndex]?.articleNo || prev[activeRowIndex]?.product
            ? prev[activeRowIndex]
            : [...prev].reverse().find(line => line.articleNo || line.product))
          : undefined;
        const resolvedTax = !isTaxRateMissing(source?.taxPercent)
          ? source?.taxPercent
          : (defaultArticleProfile?.gst_rate == null ? undefined : Number(defaultArticleProfile.gst_rate));
        return {
          ...buildBlankLine(prev.length, sizes, header.deliveryDate, resolvedTax),
          product: source?.product || defaultArticleProfile?.product_name || "",
          brand: source?.brand || defaultArticleProfile?.brand || "",
          unit: source?.unit || defaultArticleProfile?.uom || "Pcs",
          taxPercent: resolvedTax,
          provisionalCategory: source?.provisionalCategory || defaultArticleProfile?.category || "",
          provisionalHsnCode: source?.provisionalHsnCode || defaultArticleProfile?.hsn_code || "",
          heelType: source?.heelType || defaultArticleProfile?.heel_type || "",
          upperMaterial: source?.upperMaterial || defaultArticleProfile?.upper_material || "",
          outsoleMaterial: source?.outsoleMaterial || defaultArticleProfile?.outsole_material || "",
          provisionalMrpMarkupPercent: source?.provisionalMrpMarkupPercent
            ?? (defaultArticleProfile?.mrp_markup_percent == null ? undefined : Number(defaultArticleProfile.mrp_markup_percent)),
          provisionalMrpMarginBasis: source?.provisionalMrpMarginBasis || defaultArticleProfile?.mrp_margin_basis,
          provisionalMrpRounding: source?.provisionalMrpRounding || defaultArticleProfile?.mrp_rounding,
        };
      })(),
    ]);
  }, [activeRowIndex, carryForwardDefaults, defaultArticleProfile, sizes, header.deliveryDate, header.commonTaxPercent]);

  const appendBlankRowAndFocus = useCallback(() => {
    const newLineIndex = lines.length;
    pendingArticleFocusLineIndexRef.current = newLineIndex;
    setActiveRowIndex(newLineIndex);
    addBlankRow();
  }, [addBlankRow, lines.length]);

  const deleteRow = useCallback((idx: number) => {
    setLines(prev => {
      const remaining = prev.filter((_, i) => i !== idx);
      if (remaining.length === 0) {
        return [buildBlankLine(0, sizes, header.deliveryDate, undefined)];
      }
      return remaining.map((line, i) => ({ ...line, sNo: i + 1, id: `sw-line-${i + 1}` }));
    });
  }, [sizes, header.deliveryDate, header.commonTaxPercent]);

  const handleScaleChange = useCallback((newScaleKey: string) => {
    setSelectedScaleKey(newScaleKey);
    const newSizes = SIZE_SCALE_PRESETS[newScaleKey]?.sizes || DEFAULT_SIZEWISE_SIZES;
    setSizes(newSizes);
    setLines(prev =>
      prev.map(line => {
        const newSizeQuantities: Record<string, number> = {};
        newSizes.forEach(sz => {
          newSizeQuantities[sz] = line.sizeQuantities[sz] || 0;
        });
        const totalQty = newSizes.reduce((s, sz) => s + (newSizeQuantities[sz] || 0), 0);
        const netValue = totalQty * (line.rate || 0);
        return {
          ...line,
          sizeQuantities: newSizeQuantities,
          totalQty,
          netValue,
        };
      })
    );
  }, []);

  const applyArticleProfile = useCallback((profile: ArticleCreationProfile) => {
    const target = lines[activeRowIndex];
    if (target?.originalProduct && !target.isNewArticle) {
      onNotification?.("Select a new line", "Article templates can be applied to blank or provisional PO lines.", "warning");
      return;
    }
    if (profile.size_scale_key && profile.size_scale_key !== selectedScaleKey) {
      const preset = SIZE_SCALE_PRESETS[profile.size_scale_key];
      if (!preset || (profile.size_values?.length && profile.size_values.join("|") !== preset.sizes.join("|"))) {
        onNotification?.("Unsupported size scale", "This template uses a custom size scale. Select a supported scale before applying it.", "warning");
        return;
      }
      if (lines.some(line => line.totalQty > 0)) {
        onNotification?.("Size quantities already entered", "Change the PO size scale before entering quantities, then apply this template.", "warning");
        return;
      }
      handleScaleChange(profile.size_scale_key);
    }
    const profileSizes = profile.size_scale_key
      ? SIZE_SCALE_PRESETS[profile.size_scale_key]?.sizes || sizes
      : sizes;
    if (!target) {
      const profileTax = profile.gst_rate == null ? undefined : Number(profile.gst_rate);
      const newLine = {
        ...buildBlankLine(lines.length, profileSizes, header.deliveryDate, profileTax),
        product: profile.product_name || "",
        brand: profile.brand || "",
        unit: profile.uom || "Pcs",
        taxPercent: profileTax,
        provisionalCategory: profile.category || "",
        provisionalHsnCode: profile.hsn_code || "",
        heelType: profile.heel_type || "",
        upperMaterial: profile.upper_material || "",
        outsoleMaterial: profile.outsole_material || "",
        provisionalMrpMarkupPercent: profile.mrp_markup_percent == null ? undefined : Number(profile.mrp_markup_percent),
        provisionalMrpMarginBasis: profile.mrp_margin_basis,
        provisionalMrpRounding: profile.mrp_rounding,
      };
      setLines(prev => [...prev, newLine]);
      setActiveRowIndex(lines.length);
      return;
    }
    updateLine(activeRowIndex, {
      product: target?.product || profile.product_name || "",
      brand: profile.brand || target?.brand || "",
      provisionalCategory: profile.category || target?.provisionalCategory || "",
      provisionalHsnCode: profile.hsn_code || target?.provisionalHsnCode || "",
      taxPercent: profile.gst_rate == null ? target?.taxPercent : Number(profile.gst_rate),
      unit: profile.uom || target?.unit || "Pcs",
      heelType: profile.heel_type || target?.heelType || "",
      upperMaterial: profile.upper_material || target?.upperMaterial || "",
      outsoleMaterial: profile.outsole_material || target?.outsoleMaterial || "",
      provisionalMrpMarkupPercent: profile.mrp_markup_percent == null ? undefined : Number(profile.mrp_markup_percent),
      provisionalMrpMarginBasis: profile.mrp_margin_basis,
      provisionalMrpRounding: profile.mrp_rounding,
      ...(profile.mrp_markup_percent == null || !target.rate
        ? {}
        : { provisionalMrp: calculateProfileMrp(target.rate, Number(profile.mrp_markup_percent), profile.mrp_margin_basis, profile.mrp_rounding) }),
    });
  }, [activeRowIndex, handleScaleChange, header.commonTaxPercent, header.deliveryDate, lines, onNotification, selectedScaleKey, sizes, updateLine]);

  const cloneActiveLine = useCallback(() => {
    const source = lines[activeRowIndex];
    if (!source) return;
    setLines(prev => {
      const index = prev.length;
      return [...prev, {
        ...source,
        id: `sw-line-${index + 1}`,
        sNo: index + 1,
        itemCode: "",
        articleNo: "",
        barcode: "",
        style: "",
        shade: "",
        provisionalSize: undefined,
        sizeQuantities: sizes.reduce<Record<string, number>>((acc, size) => {
          acc[size] = 0;
          return acc;
        }, {}),
        totalQty: 0,
        netValue: 0,
        originalProduct: undefined,
        isNewArticle: true,
        provisionalCategory: source.provisionalCategory || source.originalProduct?.category || "",
        provisionalHsnCode: source.provisionalHsnCode || (source.originalProduct as any)?.hsnCode || (source.originalProduct as any)?.hsn_code || "",
      }];
    });
    setActiveRowIndex(lines.length);
  }, [activeRowIndex, lines, sizes]);

  const populateProductToLine = useCallback(
    (product: Product, rowIdx: number) => {
      const isFootwear =
        product.category?.toLowerCase() === "footwear" ||
        product.unit?.toLowerCase() === "pair" ||
        /shoe|sneaker|slip-on|sandal|boot|footwear|heel|loafer/i.test(product.name || "") ||
        /shoe|sneaker|boot|footwear/i.test(product.category || "");

      const rate = product.costPrice || product.price || 0;
      const taxPercent = extractItemMasterGstRate(product);
      const unit = isFootwear ? "Pair" : (product.unit || "Pcs");

      let currentSizes = sizes;
      if (isFootwear && selectedScaleKey === "APPAREL_ALPHA") {
        const fwSizes = SIZE_SCALE_PRESETS.FOOTWEAR_EU.sizes;
        setSelectedScaleKey("FOOTWEAR_EU");
        setSizes(fwSizes);
        currentSizes = fwSizes;
      }

      const itemCode = product.code || product.id;
      const extracted = extractArticleAndColor(
        itemCode,
        product.name,
        product.styleCode || (product as any).style,
        product.color || (product as any).shade
      );
      const articleNo = (product as any).articleNo || (product as any).article_no || extracted.article || itemCode;
      const imageUrl = (product as any).primaryImageUrl || (product as any).imageUrl || articleImageMap[articleNo] || articleImageMap[itemCode] || "";

      setLines(prev =>
        prev.map((line, i) => {
          const baseLine =
            i === rowIdx
              ? {
                  ...line,
                  itemCode,
                  articleNo,
                  barcode: product.barcode || "",
                  gs1Barcode: extractItemMasterGs1Barcode(product) ?? undefined,
                  product: product.name,
                  brand: product.brand || "",
                  style: product.styleCode || extracted.article || "",
                  shade: product.color || extracted.color || "",
                  unit,
                  rate,
                  taxPercent,
                  stockOnHand: product.stock || 0,
                  originalProduct: product,
                  isNewArticle: false,
                  provisionalCategory: undefined,
                  provisionalHsnCode: undefined,
                  provisionalMrp: undefined,
                  provisionalSize: undefined,
                  imageUrl: imageUrl || line.imageUrl || "",
                }
              : line;

          const sizeQuantities: Record<string, number> = {};
          currentSizes.forEach(sz => {
            sizeQuantities[sz] = baseLine.sizeQuantities[sz] || 0;
          });
          const totalQty = currentSizes.reduce((s, sz) => s + (sizeQuantities[sz] || 0), 0);
          const netValue = totalQty * (baseLine.rate || 0);
          return {
            ...baseLine,
            sizeQuantities,
            totalQty,
            netValue,
          };
        })
      );
    },
    [sizes, selectedScaleKey, header.commonTaxPercent, articleImageMap]
  );

  // ── Phase 3 Handlers: Image Binding & Assortment Curves ────────────────────
  const openImageModal = useCallback((rowIdx: number) => {
    const line = lines[rowIdx];
    if (!line) return;
    const itemCode = line.itemCode || "";
    const articleNo = line.articleNo || line.itemCode || "";
    const color = line.shade || "";
    const currentImage = resolveLineImage(line, articleImageMap);
    setImageModalState({
      isOpen: true,
      rowIndex: rowIdx,
      itemCode,
      articleNo,
      color,
      currentImage,
      scope: color ? "articleColor" : "article",
      isUploading: false,
      isOptimized: Boolean(currentImage && (currentImage.includes("/images/spif-") || currentImage.endsWith(".webp"))),
      uploadError: null,
    });
  }, [lines, articleImageMap, articleCatalogIndex]);

  const handleApplyImage = useCallback((newUrl: string, scope: "articleColor" | "article" | "itemCode" | "rowOnly") => {
    const { rowIndex, itemCode, articleNo, color } = imageModalState;
    if (!newUrl.trim()) return;

    const trimmedColor = (color || "").trim().toLowerCase();

    if (scope === "articleColor" && articleNo && trimmedColor) {
      const compositeKey = `${articleNo}::${trimmedColor}`;
      setArticleImageMap(prev => ({ ...prev, [compositeKey]: newUrl }));
      setLines(prev => prev.map(l => {
        const lArt = (l.articleNo || l.itemCode || "").trim();
        const lColor = (l.shade || "").trim().toLowerCase();
        return (lArt === articleNo && lColor === trimmedColor) ? { ...l, imageUrl: newUrl } : l;
      }));
    } else if (scope === "article" && articleNo) {
      setArticleImageMap(prev => ({ ...prev, [articleNo]: newUrl }));
      setLines(prev => prev.map(l => (l.articleNo === articleNo || l.itemCode === articleNo) ? { ...l, imageUrl: newUrl } : l));
    } else if (scope === "itemCode" && itemCode) {
      setArticleImageMap(prev => ({ ...prev, [itemCode]: newUrl }));
      setLines(prev => prev.map(l => l.itemCode === itemCode ? { ...l, imageUrl: newUrl } : l));
    } else if (rowIndex !== null) {
      setLines(prev => prev.map((l, i) => i === rowIndex ? { ...l, imageUrl: newUrl } : l));
    }
    setImageModalState(s => ({ ...s, isOpen: false }));
    onNotification?.(
      "Image Updated",
      `Product image attached (${scope === "articleColor" ? `Article: ${articleNo} / Color: ${color}` : scope}).`,
      "success"
    );
  }, [imageModalState, onNotification]);

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target?.result as string;
      if (dataUrl) {
        setImageModalState(s => ({
          ...s,
          currentImage: dataUrl,
          isUploading: true,
          uploadError: null,
          isOptimized: false,
        }));

        try {
          const res = await apiFetchV1("/inventory/upload-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image_data: dataUrl }),
          });

          if (res && res.url) {
            setImageModalState(s => ({
              ...s,
              currentImage: res.url,
              isUploading: false,
              isOptimized: true,
              uploadError: null,
            }));
            onNotification?.(
              "Image Uploaded & Converted to WebP",
              `Server optimized into ${res.filename} via SPIF.`,
              "success"
            );
          } else {
            setImageModalState(s => ({
              ...s,
              isUploading: false,
              isOptimized: false,
            }));
          }
        } catch (err) {
          console.warn("Server image upload failed, falling back to local data URL:", err);
          setImageModalState(s => ({
            ...s,
            isUploading: false,
            uploadError: "Saved locally (offline or server upload unavailable)",
          }));
        }
      }
    };
    reader.readAsDataURL(file);
  };

  // ── Phase 5: Batch Upload & Filename Matching Handlers ─────────────────
  const handleProcessBatchFiles = useCallback((files: FileList | File[]) => {
    const fileArray = Array.from(files).filter(f => f.type.startsWith("image/"));
    if (fileArray.length === 0) {
      onNotification?.("No Images", "Please drop or select valid image files (JPG, PNG, WebP).", "warning");
      return;
    }

    const newItems: BatchUploadItem[] = fileArray.map((file, idx) => {
      const match = matchImageFilenameToLines(file.name, lines);
      return {
        id: `batch-item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        lineIndex: match.lineIndex,
        articleNo: match.articleNo,
        shade: match.shade,
        confidence: match.confidence,
        status: "ready",
      };
    });

    setBatchUploadState(prev => ({
      ...prev,
      isOpen: true,
      items: [...prev.items, ...newItems],
    }));
  }, [lines, onNotification]);

  const handleUpdateBatchItemLine = useCallback((itemId: string, lineIdx: number) => {
    const targetLine = lines[lineIdx];
    if (!targetLine) return;
    setBatchUploadState(prev => ({
      ...prev,
      items: prev.items.map(item => item.id === itemId ? {
        ...item,
        lineIndex: lineIdx,
        articleNo: targetLine.articleNo || targetLine.itemCode || "",
        shade: targetLine.shade || "",
        confidence: "exact_composite",
      } : item),
    }));
  }, [lines]);

  const handleRemoveBatchItem = useCallback((itemId: string) => {
    setBatchUploadState(prev => ({
      ...prev,
      items: prev.items.filter(item => {
        if (item.id === itemId) {
          URL.revokeObjectURL(item.previewUrl);
          return false;
        }
        return true;
      }),
    }));
  }, []);

  const handleExecuteBatchUpload = useCallback(async () => {
    const pendingItems = batchUploadState.items.filter(i => i.status !== "uploaded");
    if (pendingItems.length === 0) {
      setBatchUploadState(prev => ({ ...prev, isOpen: false }));
      return;
    }

    setBatchUploadState(prev => ({ ...prev, isProcessing: true, progressPercent: 0 }));

    let completedCount = 0;
    const totalCount = pendingItems.length;

    const queue = [...pendingItems];
    const updatedLineMap: Record<number, string> = {};
    const newArticleMapEntries: Record<string, string> = {};

    const processItem = async (item: BatchUploadItem) => {
      setBatchUploadState(prev => ({
        ...prev,
        items: prev.items.map(i => i.id === item.id ? { ...i, status: "optimizing" } : i),
      }));

      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("File read error"));
          reader.readAsDataURL(item.file);
        });

        let finalUrl = dataUrl;
        try {
          const res = await apiFetchV1("/inventory/upload-image", {
            method: "POST",
            body: JSON.stringify({
              image_data: dataUrl,
              filename: item.file.name,
            }),
          });
          if (res?.url) {
            finalUrl = res.url;
          }
        } catch (serverErr) {
          console.warn(`Server upload failed for ${item.file.name}, using local data URL:`, serverErr);
        }

        if (item.lineIndex >= 0 && item.lineIndex < lines.length) {
          updatedLineMap[item.lineIndex] = finalUrl;
        }
        if (item.articleNo) {
          if (item.shade) {
            newArticleMapEntries[`${item.articleNo}::${item.shade.toLowerCase()}`] = finalUrl;
          }
          newArticleMapEntries[item.articleNo] = finalUrl;
        }

        setBatchUploadState(prev => ({
          ...prev,
          items: prev.items.map(i => i.id === item.id ? { ...i, status: "uploaded", serverUrl: finalUrl } : i),
        }));
      } catch (err: any) {
        setBatchUploadState(prev => ({
          ...prev,
          items: prev.items.map(i => i.id === item.id ? { ...i, status: "failed", error: err?.message || "Upload failed" } : i),
        }));
      } finally {
        completedCount++;
        setBatchUploadState(prev => ({
          ...prev,
          progressPercent: Math.round((completedCount / totalCount) * 100),
        }));
      }
    };

    const poolSize = Math.min(3, queue.length);
    const workers = Array.from({ length: poolSize }, async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) await processItem(next);
      }
    });

    await Promise.all(workers);

    if (Object.keys(updatedLineMap).length > 0) {
      setLines(prev => prev.map((line, idx) => {
        if (updatedLineMap[idx]) {
          return { ...line, imageUrl: updatedLineMap[idx] };
        }
        return line;
      }));
    }

    if (Object.keys(newArticleMapEntries).length > 0) {
      setArticleImageMap(prev => ({ ...prev, ...newArticleMapEntries }));
    }

    onNotification?.(
      "Batch Image Upload Complete",
      `Successfully processed ${completedCount} images with SPIF WebP compression and bound to PO items.`,
      "success"
    );

    setBatchUploadState(prev => ({
      ...prev,
      isProcessing: false,
      isOpen: false,
    }));
  }, [batchUploadState.items, lines, onNotification]);

  const handleApplyRecommendationToRow = useCallback((rowIdx: number, curve: "bell" | "core" | "uniform") => {
    const line = lines[rowIdx];
    if (!line) return;
    const eligibleSizes = getEligibleAssortmentSizes(line.articleNo || line.style || "", line.shade || "");
    if (eligibleSizes.length === 0) {
      onNotification?.(
        "No Configured Sizes",
        `No Item Master sizes are configured for ${line.articleNo || line.style || "this article"}${line.shade ? ` (${line.shade})` : ""}.`,
        "warning"
      );
      return;
    }
    const eligibleSet = new Set(eligibleSizes);
    const targetQty = line.totalQty > 0 ? line.totalQty : 12;
    const rawQtys = recommendSizeAssortment(eligibleSizes, targetQty, curve);
    const newQtys = sizes.reduce<Record<string, number>>((acc, sz) => {
      acc[sz] = eligibleSet.has(sz) ? (rawQtys[sz] || 0) : 0;
      return acc;
    }, {});
    const totalQty = sizes.reduce((s, sz) => s + (newQtys[sz] || 0), 0);
    const netValue = computeSizewiseLineNetValue(newQtys, line.sizeRates, line.rate, sizes);

    setLines(prev => prev.map((l, i) => i === rowIdx ? {
      ...l,
      sizeQuantities: newQtys,
      totalQty,
      netValue,
    } : l));
    setCardAssortmentOpen(null);
    onNotification?.(
      "Assortment Curve Applied",
      `Distributed ${totalQty} units across ${eligibleSizes.length} configured size(s) using ${curve.toUpperCase()} curve.`,
      "info"
    );
  }, [getEligibleAssortmentSizes, lines, sizes, onNotification]);

  const handleApplyBatchRecommendation = useCallback((curve: "bell" | "core" | "uniform") => {
    setLines(prev => {
      const next = [...prev];
      groupedDisplayLines.forEach(group => {
        if (!group.itemCode) return;
        const eligibleSizes = getEligibleAssortmentSizes(group.articleNo || group.style || "", group.shade || "");
        if (eligibleSizes.length === 0) return;
        const eligibleSet = new Set(eligibleSizes);
        const eligibleTotalQty = eligibleSizes.reduce((sum, sz) => sum + (Number(group.sizeQuantities?.[sz]) || 0), 0);
        const targetQty = eligibleTotalQty > 0 ? eligibleTotalQty : (group.totalQty > 0 ? group.totalQty : 12);
        const newQtys = recommendSizeAssortment(eligibleSizes, targetQty, curve);
        sizes.forEach(sz => {
          const targetIdx = group.sizeToLineIndex[sz] !== undefined ? group.sizeToLineIndex[sz] : group.primaryLineIndex;
          const nextQty = eligibleSet.has(sz) ? (newQtys[sz] || 0) : 0;
          if (next[targetIdx]) {
            next[targetIdx] = {
              ...next[targetIdx],
              sizeQuantities: {
                ...next[targetIdx].sizeQuantities,
                [sz]: nextQty,
              },
            };
          }
          group.memberLineIndices.forEach(idx => {
            if (idx !== targetIdx && next[idx]?.sizeQuantities?.[sz]) {
              next[idx] = {
                ...next[idx],
                sizeQuantities: {
                  ...next[idx].sizeQuantities,
                  [sz]: 0,
                },
              };
            }
          });
        });
        group.memberLineIndices.forEach(idx => {
          if (next[idx]) {
            const tQty = sizes.reduce((s, sz) => s + (next[idx].sizeQuantities[sz] || 0), 0);
            next[idx] = {
              ...next[idx],
              totalQty: tQty,
              netValue: computeSizewiseLineNetValue(next[idx].sizeQuantities, next[idx].sizeRates, next[idx].rate, sizes),
            };
          }
        });
      });
      return next;
    });
    setBatchRecommendOpen(false);
    onNotification?.(
      "Batch Assortment Applied",
      `Applied ${curve.toUpperCase()} curve across configured sizes on all line items.`,
      "success"
    );
  }, [getEligibleAssortmentSizes, groupedDisplayLines, sizes, onNotification]);

  // Barcode/search lookup
  const handleBarcodeSearch = (query: string) => {
    if (!query.trim()) return;
    const q = query.trim().toLowerCase();
    const resolvedVariant = resolveByBarcodeOrSkuFromIndex(articleCatalogIndex, query.trim());
    const found = resolvedVariant?.originalProduct || products.find(
      p =>
        (p.barcode && p.barcode.toLowerCase() === q) ||
        (p.code && p.code.toLowerCase() === q) ||
        (p.name && p.name.toLowerCase().includes(q))
    );
    if (found) {
      let targetIdx = lines.findIndex(l => !l.itemCode && l.totalQty === 0);
      if (targetIdx === -1) {
        targetIdx = lines.length;
        addBlankRow();
      }
      setActiveRowIndex(targetIdx);
      populateProductToLine(found, targetIdx);
      setToolbarSearch("");
    } else {
      onNotification?.("Not Found", `No item matching "${query}". Press F2 to browse.`, "warning");
    }
  };

  const handleSelectProduct = useCallback(
    (product: Product) => {
      // Ensure there is at least one row to populate into
      setLines(prev => {
        if (prev.length === 0) {
          return [buildBlankLine(0, sizes, header.deliveryDate, undefined)];
        }
        return prev;
      });
      populateProductToLine(product, activeRowIndex);
      setShowBrowseModal(false);
    },
    [activeRowIndex, populateProductToLine, sizes, header.deliveryDate]
  );

  const handleSelectCatalogArticle = useCallback(
    (product: Product) => {
      populateProductToLine(product, activeRowIndex);
      setShowCreateProductDrawer(false);
    },
    [activeRowIndex, populateProductToLine]
  );

  // ── Phase 1: F2 via useF2Screen ───────────────────────────────────────
  // Per F2 architecture rule: screens register context; they do NOT add
  // window.addEventListener for F2. The platform dispatcher handles the key.
  const f2Adapter = useCallback(
    (result: LookupResult) => {
      // Map the F2 universal lookup result → Product shape and populate
      const rec = result.record as any;
      const mappedProduct: Product = {
        id:         rec.id || rec.variant_id || result.id,
        code:       rec.code || rec.stock_no || rec.article_no || result.returnValue,
        name:       rec.name || rec.product_name || result.displayValue,
        price:      parseFloat(rec.price || rec.sale_price || 0),
        costPrice:  parseFloat(rec.cost_price || 0),
        mrp:        parseFloat(rec.mrp || rec.price || 0),
        barcode:    rec.barcode || "",
        gs1Barcode: rec.gs1_barcode ?? rec.gs1Barcode ?? undefined,
        barcodes:   Array.isArray(rec.barcodes) ? rec.barcodes : undefined,
        brand:      rec.brand || "",
        styleCode:  rec.style_code || rec.style || "",
        color:      rec.color || rec.shade || "",
        size:       rec.size || "",
        stock:      Number(rec.stock || rec.stock_on_hand || 0),
        category:   rec.category || "",
        gstPercentage: extractItemMasterGstRate(rec),
      };
      // Ensure a row exists to populate
      setLines(prev => {
        if (prev.length === 0) {
          return [buildBlankLine(0, sizes, header.deliveryDate, undefined)];
        }
        return prev;
      });
      populateProductToLine(mappedProduct, activeRowIndex);
    },
    [activeRowIndex, populateProductToLine, sizes, header.deliveryDate]
  );

  useF2Screen({
    screenId: "po_sizewise",
    defaultEntity: "general",
    adapter: f2Adapter,
  });

  // Dispatcher reference — used by the F2/Scan button to programmatically
  // trigger the platform lookup (same path as keyboard F2)
  const f2Dispatcher = useF2Dispatcher();

  // ── Phase 2: Governed Row Deletion ────────────────────────────────────
  const requestDeleteRow = useCallback((idx: number) => {
    const line = lines[idx];
    if (!line) return;
    if (!line.itemCode && line.totalQty === 0) {
      deleteRow(idx);
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: `Delete Row #${idx + 1}`,
      message: `Are you sure you want to remove row #${idx + 1} (${line.product || line.itemCode}) with total ${line.totalQty} unit(s)?`,
      confirmLabel: "Delete Row",
      variant: "danger",
      onConfirm: () => deleteRow(idx),
    });
  }, [lines, deleteRow]);

  // ── Phase 2: Governed Scale Change Confirmation ───────────────────────
  const handleScaleSelectChange = useCallback((newScaleKey: string) => {
    if (newScaleKey === selectedScaleKey) return;
    const populatedCount = lines.filter(l => Boolean(l.itemCode && l.totalQty > 0)).length;
    if (populatedCount === 0) {
      handleScaleChange(newScaleKey);
      return;
    }
    const newPreset = SIZE_SCALE_PRESETS[newScaleKey];
    setConfirmModal({
      isOpen: true,
      title: "Change Size Scale Preset?",
      message: `You currently have ${populatedCount} active item(s) in this Purchase Order. Switching to "${newPreset?.label || newScaleKey}" will adjust size columns to (${newPreset?.sizes.join(", ")}). Quantities for sizes outside this range will be cleared. Do you wish to proceed?`,
      confirmLabel: "Switch Scale & Re-map",
      variant: "warning",
      onConfirm: () => handleScaleChange(newScaleKey),
    });
  }, [selectedScaleKey, lines, handleScaleChange]);

  // ── Phase 2: Governed Clear All Rows ──────────────────────────────────
  const requestClearAllLines = useCallback(() => {
    if (lines.length === 0) return;
    setShowMoreActions(false);
    setConfirmModal({
      isOpen: true,
      title: "Clear All Lines?",
      message: "This will remove all items and size quantities from the current Purchase Order.",
      confirmLabel: "Clear All",
      variant: "danger",
      onConfirm: () => {
        setLines([]);
        setActiveRowIndex(0);
      },
    });
  }, [lines.length]);

  // ── Phase 2: Export Matrix CSV ─────────────────────────────────────────
  const handleExportMatrixCSV = useCallback(() => {
    setShowMoreActions(false);
    if (lines.length === 0) {
      onNotification?.("No Data", "No line items to export.", "info");
      return;
    }
    const headers = ["#", "Item Code", "Product", "Brand", "Style", "Shade", ...sizes, "Total Qty", "Rate", "Tax %", "Net Value"];
    const csvRows = [headers.join(",")];
    lines.forEach((l, i) => {
      const row = [
        i + 1,
        `"${l.itemCode}"`,
        `"${(l.product || "").replace(/"/g, '""')}"`,
        `"${l.brand || ""}"`,
        `"${l.style || ""}"`,
        `"${l.shade || ""}"`,
        ...sizes.map(sz => l.sizeQuantities[sz] || 0),
        l.totalQty,
        l.rate,
        l.taxPercent,
        l.netValue,
      ];
      csvRows.push(row.join(","));
    });
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const docNoStr = (header.orderNumber.startsWith(header.prefix) || header.orderNumber.includes("/"))
      ? header.orderNumber
      : `${header.prefix}-${header.orderNumber}`;
    a.download = `${docNoStr.replace(/[/\\]/g, "_")}_matrix.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotification?.("Exported", "Matrix exported to CSV successfully.", "success");
  }, [lines, sizes, header.prefix, header.orderNumber, onNotification]);

  // ── Phase 2: Real Copy Previous PO ─────────────────────────────────────
  const executeCopyPreviousPO = useCallback(async () => {
    setShowMoreActions(false);
    try {
      setSaving(true);
      const res = await apiFetchV1("/purchase/orders/?page=1&page_size=1&sort=created_at&order=desc");
      const list = Array.isArray(res) ? res : res?.items || [];
      const prevOrderSummary = list[0];
      if (!prevOrderSummary) {
        onNotification?.("No History", "No previous purchase orders found to copy.", "info");
        return;
      }
      const fullPo = await apiFetchV1(`/purchase/orders/${prevOrderSummary.id || prevOrderSummary.order_no}`);
      const poItems = fullPo?.items || prevOrderSummary?.items || [];
      if (!poItems || poItems.length === 0) {
        onNotification?.("No Items", `Previous PO (${prevOrderSummary.order_no}) has no line items.`, "warning");
        return;
      }

      if (!header.supplierId && (fullPo.supplier_id || fullPo.supplier)) {
        const found = suppliersList.find(
          s => s.id === fullPo.supplier_id || s.name === fullPo.supplier_name || s.name === fullPo.supplier
        );
        if (found) {
          setHeader(h => ({ ...h, supplierId: found.id, supplierName: found.name }));
        }
      }

      const groupedPoMap = new Map<string, SizewisePOLine>();
      poItems.forEach((item: any, idx: number) => {
        const rawCode = item.code || item.item_code || item.itemCode || item.sku || `ITEM-${idx + 1}`;
        const rawName = item.name || item.product_name || item.product || item.item_name || "Purchased Product";
        const extracted = extractArticleAndColor(
          rawCode,
          rawName,
          item.style || item.style_code,
          item.shade || item.color
        );
        const art = item.article_no || item.provisional_article_no || extracted.article || rawCode;
        const col = extracted.color || item.shade || "";
        const groupKey = `${art.toUpperCase()}:::${col.toUpperCase()}`;

        const sizeQtys: Record<string, number> = {};
        sizes.forEach(sz => {
          sizeQtys[sz] = item.sizeQuantities?.[sz] || item.size_quantities?.[sz] || 0;
        });
        let totalQty = sizes.reduce((sum, sz) => sum + (sizeQtys[sz] || 0), 0);
        const itemQty = Number(item.quantity || item.qty || 0);
        if (totalQty === 0 && itemQty > 0) {
          const codeStr = item.code || item.item_code || "";
          const szMatch = codeStr.match(/-([A-Za-z0-9]+)$/);
          const matchedSz = szMatch ? szMatch[1].toUpperCase() : null;
          if (matchedSz && sizes.includes(matchedSz)) {
            sizeQtys[matchedSz] = itemQty;
            totalQty = itemQty;
          } else {
            const midSz = sizes[Math.floor(sizes.length / 2)] || sizes[0];
            sizeQtys[midSz] = itemQty;
            totalQty = itemQty;
          }
        }
        const rate = parseFloat(item.rate || item.unit_price || item.price || 0);

        // Lookup matching product in catalog index
        const matchedProduct = products.find(
          p => p.id === item.product_id || p.code === rawCode || (item.barcode && p.barcode === item.barcode)
        );
        const matchedVariant = art ? resolveVariantFromIndex(articleCatalogIndex, art, col, "") : undefined;
        const origProduct = matchedProduct || matchedVariant?.originalProduct;
        const fwAttrs = resolveFootwearAttributes(origProduct || item);
        const editGs1 = (item.gs1_barcode || item.gs1Barcode || extractItemMasterGs1Barcode(origProduct) || "").trim();

        if (!groupedPoMap.has(groupKey)) {
          groupedPoMap.set(groupKey, {
            id: `sw-line-${groupedPoMap.size + 1}`,
            sNo: groupedPoMap.size + 1,
            itemCode: rawCode,
            articleNo: art,
            barcode: item.barcode || origProduct?.barcode || "",
            gs1Barcode: editGs1,
            product: rawName,
            brand: item.brand || origProduct?.brand || "",
            style: art,
            shade: col,
            unit: item.unit || item.uom || "Pair",
            sizeQuantities: sizeQtys,
            totalQty,
            rate,
            stockOnHand: Number(item.stock || item.stockOnHand || origProduct?.stock || 0),
            taxPercent: extractItemMasterGstRate(item) ?? (origProduct ? extractItemMasterGstRate(origProduct) : undefined),
            netValue: totalQty * rate,
            deliveryDate: item.delivery_date || header.deliveryDate,
            originalProduct: origProduct,
            isNewArticle: item.is_new_article == null ? (!origProduct && !!art) : !!item.is_new_article,
            provisionalCategory: item.category || item.provisional_category || "",
            provisionalHsnCode: item.hsn_code || item.provisional_hsn_code || "",
            provisionalMrp: item.mrp == null ? undefined : Number(item.mrp),
            provisionalSize: item.size || item.provisional_size || "",
            imageUrl: item.imageUrl || origProduct?.primaryImageUrl,
            heelType: fwAttrs.heels !== "—" ? fwAttrs.heels : undefined,
            upperMaterial: fwAttrs.upperMaterial !== "—" ? fwAttrs.upperMaterial : undefined,
            outsoleMaterial: fwAttrs.outsole !== "—" ? fwAttrs.outsole : undefined,
          });
        } else {
          const existing = groupedPoMap.get(groupKey)!;
          sizes.forEach(sz => {
            if (sizeQtys[sz]) {
              existing.sizeQuantities[sz] = (existing.sizeQuantities[sz] || 0) + sizeQtys[sz];
            }
          });
          existing.totalQty = sizes.reduce((sum, sz) => sum + (existing.sizeQuantities[sz] || 0), 0);
          existing.netValue = existing.totalQty * existing.rate;
          if (!existing.barcode && (item.barcode || origProduct?.barcode)) {
            existing.barcode = item.barcode || origProduct?.barcode;
          }
          if (!existing.gs1Barcode && editGs1) {
            existing.gs1Barcode = editGs1;
          }
          if (!existing.originalProduct && origProduct) existing.originalProduct = origProduct;
          if (!existing.heelType && fwAttrs.heels !== "—") existing.heelType = fwAttrs.heels;
          if (!existing.upperMaterial && fwAttrs.upperMaterial !== "—") existing.upperMaterial = fwAttrs.upperMaterial;
          if (!existing.outsoleMaterial && fwAttrs.outsole !== "—") existing.outsoleMaterial = fwAttrs.outsole;
          if (!existing.imageUrl && (item.imageUrl || origProduct?.primaryImageUrl)) {
            existing.imageUrl = item.imageUrl || origProduct?.primaryImageUrl;
          }
        }
      });

      const newLines: SizewisePOLine[] = Array.from(groupedPoMap.values()).map((l, i) => ({
        ...l,
        sNo: i + 1,
        id: `sw-line-${i + 1}`,
      }));

      setLines(newLines);
      onNotification?.("PO Copied", `Successfully loaded ${newLines.length} item(s) from PO ${prevOrderSummary.order_no || fullPo.order_no}.`, "success");
    } catch (err: any) {
      onNotification?.("Error", `Failed to copy previous PO: ${err.message || "Unknown error"}`, "error");
    } finally {
      setSaving(false);
    }
  }, [sizes, header.supplierId, header.commonTaxPercent, header.deliveryDate, suppliersList, onNotification]);

  const requestCopyPreviousPO = useCallback(() => {
    setShowMoreActions(false);
    const populatedCount = lines.filter(l => Boolean(l.itemCode || l.totalQty > 0)).length;
    if (populatedCount === 0) {
      executeCopyPreviousPO();
      return;
    }
    setConfirmModal({
      isOpen: true,
      title: "Copy Previous Purchase Order?",
      message: `Loading items from the previous Purchase Order will replace the ${populatedCount} item(s) currently in this workspace. Do you wish to continue?`,
      confirmLabel: "Replace & Copy",
      variant: "warning",
      onConfirm: () => executeCopyPreviousPO(),
    });
  }, [lines, executeCopyPreviousPO]);

  // ── Phase 2: Statutory Print Data Mapping ──────────────────────────────
  const printHeader: PurchaseOrderHeader = useMemo(() => {
    const activeTaxRates = lines
      .filter(l => Boolean((l.itemCode || l.articleNo) && l.totalQty > 0))
      .map(l => l.taxPercent);
    const hasMissingLineTax = activeTaxRates.some(tp => isTaxRateMissing(tp));
    const unanimousTax =
      !hasMissingLineTax && activeTaxRates.length > 0 && activeTaxRates.every(tp => Number(tp) === Number(activeTaxRates[0]))
        ? Number(activeTaxRates[0])
        : undefined;
    return {
      documentType: (header.documentType as any) || "Purchase Order",
      prefix: header.prefix,
      orderNumber: header.orderNumber,
      orderDate: header.orderDate,
      supplierId: header.supplierId,
      supplierName: header.supplierName || selectedSupplier?.name || "Selected Supplier",
      billTo: "Main Store",
      deliveryDate: header.deliveryDate,
      leadTimeDays: header.leadTimeDays,
      deliveryLocation: header.deliveryLocation,
      commonTaxPercent: unanimousTax as number,
      paymentTerms: header.paymentTerms || selectedSupplier?.payment_terms || "120 Days",
      freightCharges: header.freightCharges,
      specialInstructions: header.specialInstructions,
      supplierReference: header.supplierReference,
      currency: header.currency,
      buyer: header.buyer,
      department: header.department,
      freightAmount: header.freightAmount,
      otherCharges: header.otherCharges,
      businessTerms: header.businessTerms ?? DEFAULT_BUSINESS_TERMS,
    };
  }, [header, lines, selectedSupplier]);

  const printLineItems: PurchaseOrderLineItem[] = useMemo(() => {
    return lines.filter(l => Boolean((l.itemCode || l.articleNo) && l.totalQty > 0)).flatMap((l, idx) => {
      const effectiveTaxPct = isTaxRateMissing(l.taxPercent) ? undefined : Number(l.taxPercent);
      const calcTaxPct = effectiveTaxPct ?? 0;
      const activeSizes = Object.entries(l.sizeQuantities).filter(([_, qty]) => qty > 0);
      if (activeSizes.length === 0) {
        const lineGs1 = (l.gs1Barcode || extractItemMasterGs1Barcode(l.originalProduct) || "").trim() || undefined;
        return [{
          id: `${l.id}-1`,
          sNo: idx + 1,
          stockNo: l.itemCode,
          barcode: lineGs1,
          product: l.product,
          brand: l.brand,
          style: l.style,
          shade: l.shade,
          size: "",
          fibre: "",
          colourBase: l.shade,
          styling: l.style,
          rate: l.rate,
          orderQty: l.totalQty,
          freeQty: 0,
          unit: l.unit,
          discountPercent: 0,
          discountAmount: 0,
          value: l.totalQty * l.rate,
          stockOnHand: l.stockOnHand,
          taxPercent: effectiveTaxPct as number,
          taxAmount: (l.totalQty * l.rate * calcTaxPct) / 100,
          addOnPercent: 0,
          addOnAmount: 0,
          totalValue: l.netValue + ((l.totalQty * l.rate * calcTaxPct) / 100),
          deliveryDate: l.deliveryDate,
          originalProduct: l.originalProduct,
          imageUrl: l.imageUrl || resolveLineImage(l, articleImageMap),
          photoUrl: l.imageUrl || resolveLineImage(l, articleImageMap),
          heelType: (l as any).heelType || (l as any).heel_type || l.originalProduct?.attributes?.heel_type || (l.originalProduct as any)?.heel_type,
          upperMaterial: (l as any).upperMaterial || (l as any).upper_material || l.originalProduct?.attributes?.upper_material || (l.originalProduct as any)?.upper_material,
          outsoleMaterial: (l as any).outsoleMaterial || (l as any).outsole_material || l.originalProduct?.attributes?.outsole_material || (l.originalProduct as any)?.outsole_material,
        }];
      }
      return activeSizes.map(([sz, qty]) => {
        const effRate = l.sizeRates?.[sz] && l.sizeRates[sz] > 0 ? l.sizeRates[sz] : l.rate;
        const art = (l.articleNo || l.style || "").trim();
        const col = (l.shade || "").trim();
        const szVar = art && col ? resolveVariantFromIndex(articleCatalogIndex, art, col, sz) : undefined;
        const szGs1 = (
          szVar
            ? (szVar.gs1Barcode || extractItemMasterGs1Barcode(szVar.originalProduct) || "")
            : (l.gs1Barcode || "")
        ).trim() || undefined;
        return {
          id: `${l.id}-${sz}`,
          sNo: idx + 1,
          stockNo: l.itemCode,
          barcode: szGs1,
          product: l.product,
          brand: l.brand,
          style: l.style,
          shade: l.shade,
          size: sz,
          fibre: "",
          colourBase: l.shade,
          styling: l.style,
          rate: effRate,
          orderQty: qty,
          freeQty: 0,
          unit: l.unit,
          discountPercent: 0,
          discountAmount: 0,
          value: qty * effRate,
          stockOnHand: l.stockOnHand,
          taxPercent: effectiveTaxPct as number,
          taxAmount: (qty * effRate * calcTaxPct) / 100,
          addOnPercent: 0,
          addOnAmount: 0,
          totalValue: qty * effRate * (1 + calcTaxPct / 100),
          deliveryDate: l.deliveryDate,
          originalProduct: l.originalProduct,
          imageUrl: l.imageUrl || resolveLineImage(l, articleImageMap),
          photoUrl: l.imageUrl || resolveLineImage(l, articleImageMap),
          heelType: (l as any).heelType || (l as any).heel_type || l.originalProduct?.attributes?.heel_type || (l.originalProduct as any)?.heel_type,
          upperMaterial: (l as any).upperMaterial || (l as any).upper_material || l.originalProduct?.attributes?.upper_material || (l.originalProduct as any)?.upper_material,
          outsoleMaterial: (l as any).outsoleMaterial || (l as any).outsole_material || l.originalProduct?.attributes?.outsole_material || (l.originalProduct as any)?.outsole_material,
        };
      });
    });
  }, [lines, articleImageMap, articleCatalogIndex]);

  const printSizePivotRows: PurchaseOrderSizePivotRow[] = useMemo(() => {
    return groupedDisplayLines.filter(g => Boolean((g.itemCode || g.articleNo) && g.totalQty > 0)).map(g => {
      const effectiveGstPct = isTaxRateMissing(g.taxPercent) ? undefined : Number(g.taxPercent);
      return {
        id: g.groupKey,
        sNo: g.sNo,
        articleNo: g.articleNo || g.itemCode,
        product: g.product,
        brand: g.brand,
        style: g.style,
        color: g.shade,
        sizeQuantities: g.sizeQuantities,
        sizeRates: g.sizeRates,
        totalQty: g.totalQty,
        gstPercent: effectiveGstPct as number,
        rate: g.rate,
        totalValue: g.netValue,
        taxAmount: (g.netValue * (effectiveGstPct ?? 0)) / 100,
        imageUrl: g.imageUrl || resolveLineImage({ articleNo: g.articleNo, itemCode: g.itemCode, shade: g.shade }, articleImageMap),
        photoUrl: g.imageUrl || resolveLineImage({ articleNo: g.articleNo, itemCode: g.itemCode, shade: g.shade }, articleImageMap),
        originalProduct: g.originalProduct,
        heelType: (g as any).heelType || (g as any).heel_type || g.originalProduct?.attributes?.heel_type || (g.originalProduct as any)?.heel_type,
        upperMaterial: (g as any).upperMaterial || (g as any).upper_material || g.originalProduct?.attributes?.upper_material || (g.originalProduct as any)?.upper_material,
        outsoleMaterial: (g as any).outsoleMaterial || (g as any).outsole_material || g.originalProduct?.attributes?.outsole_material || (g.originalProduct as any)?.outsole_material,
      };
    });
  }, [groupedDisplayLines, articleImageMap]);

  // ── Import via Global Grid Input & Resolution Standard ──────────────────
  const handleGlobalGridImportCommit = (
    committedRows: ParsedGridRow[],
    mode: GridImportMode
  ) => {
    const incomingLines = mapParsedGridRowsToSizewiseLines(
      committedRows,
      sizes,
      header.deliveryDate,
      undefined,
      mode === "REPLACE" ? 0 : lines.filter((l) => l.itemCode).length
    );

    const updatedLines = mergeSizewisePOLines(lines, incomingLines, mode, sizes);
    setLines(updatedLines);
    setIsGlobalImportOpen(false);
    setInitialImportText(undefined);
    onNotification?.(
      "Import Successful",
      `Processed ${committedRows.length} item(s) into Purchase Order (${mode} mode).`,
      "success"
    );
  };

  // Legacy file picker adapter: route file text directly to GlobalGridImportModal
  const handleExcelImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      if (text) {
        setInitialImportText(text);
        setIsGlobalImportOpen(true);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Intercept table clipboard paste (Ctrl+V) for multi-line or delimited text
  const handleTableContainerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const targetTag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (targetTag === "input" || targetTag === "textarea") {
      return;
    }
    const pastedText = e.clipboardData?.getData("text/plain");
    if (!pastedText) return;

    const isMultiLine = pastedText.includes("\n") || pastedText.includes("\r");
    const isDelimited =
      pastedText.includes("\t") ||
      pastedText.includes(",") ||
      pastedText.includes("~") ||
      pastedText.includes("|");

    if (isMultiLine || isDelimited) {
      e.preventDefault();
      setInitialImportText(pastedText);
      setIsGlobalImportOpen(true);
    }
  };

  // ── Save PO ───────────────────────────────────────────────────────────
  const handleSavePO = async (mode: "draft" | "confirm") => {
    const activeLines = lines.filter(l => (l.itemCode || l.articleNo || l.style) && l.totalQty > 0);
    if (!header.supplierId) {
      onNotification?.("Supplier Required", "Please select a supplier.", "error");
      return;
    }
    if (activeLines.length === 0) {
      onNotification?.("No Items", "Add at least one line item with valid article/code and size quantities.", "error");
      return;
    }
    if (!allowBackdatedPo && !editingOrderId && header.orderDate && header.orderDate !== today) {
      onNotification?.(
        header.orderDate < today ? "Backdated Purchase Order Not Allowed" : "Purchase Order Date Must Be Today",
        `Purchase Order date must always be today's current date (${today}) unless enabled in System Parameters.`,
        "error"
      );
      return;
    }

    // Comprehensive validations
    for (const l of activeLines) {
      const art = (l.articleNo || l.style || "").trim();
      const code = (l.itemCode || "").trim();
      if (!art && !code) {
        onNotification?.("Validation Error", `Row #${l.sNo}: Article / Item Code is required.`, "error");
        return;
      }
      if (l.totalQty <= 0) {
        onNotification?.("Validation Error", `Row #${l.sNo}: Order quantity must be greater than zero.`, "error");
        return;
      }
      if (l.rate < 0) {
        onNotification?.("Validation Error", `Row #${l.sNo}: Unit rate cannot be negative.`, "error");
        return;
      }
      if (isTaxRateMissing(l.taxPercent)) {
        const rowCol = (l.shade || "").trim();
        const hasVariantTaxes = !l.isNewArticle && rowCol && sizes.some(sz => Number(l.sizeQuantities?.[sz]) > 0) &&
          sizes
            .filter(sz => Number(l.sizeQuantities?.[sz]) > 0)
            .every(sz => {
              const szV = resolveVariantFromIndex(articleCatalogIndex, art, rowCol, sz);
              return !isTaxRateMissing(szV?.gstPercentage ?? extractItemMasterGstRate(szV?.originalProduct));
            });
        if (!hasVariantTaxes) {
          onNotification?.(
            "Missing GST / Tax Rate",
            `Row #${l.sNo} (${art || code}): Tax rate is missing in Item Master. Enter a GST % (0-28) or update Item Master; 5% is not applied automatically.`,
            "error"
          );
          return;
        }
      } else if (Number(l.taxPercent) < 0 || Number(l.taxPercent) > 28) {
        onNotification?.("Validation Error", `Row #${l.sNo}: Tax % must be between 0% and 28%.`, "error");
        return;
      }
      if (strictItemMasterOnly) {
        if (l.isNewArticle) {
          onNotification?.(
            "Item Master Setup Required",
            `Row #${l.sNo} (${art || code}): Use only articles, colors, and sizes already set up in Item Master.`,
            "error"
          );
          return;
        }
        const artSummary = getArticleSummaryFromIndex(articleCatalogIndex, art);
        if (!artSummary && !l.originalProduct) {
          onNotification?.(
            "Item Master Setup Required",
            `Row #${l.sNo} (${art || code}): Article '${art || code}' was not found in Item Master.`,
            "error"
          );
          return;
        }
        const col = (l.shade || "").trim();
        const availColors = getAvailableColorsForArticle(articleCatalogIndex, artSummary?.article || art);
        if (col && availColors.length > 0 && !availColors.some(c => c.toUpperCase() === col.toUpperCase())) {
          onNotification?.(
            "Item Master Color Required",
            `Row #${l.sNo}: Color '${col}' is not configured for '${art}' in Item Master. Available colors: ${availColors.join(", ")}.`,
            "error"
          );
          return;
        }
        for (const sz of sizes) {
          const szQty = Number(l.sizeQuantities?.[sz]) || 0;
          if (szQty <= 0) continue;
          const szVariant = col ? resolveVariantFromIndex(articleCatalogIndex, art, col, sz) : undefined;
          if (!szVariant) {
            onNotification?.(
              "Item Master Variant Required",
              `Row #${l.sNo}: Size '${sz}' for '${art}${col ? ` / ${col}` : ""}' is not configured in Item Master.`,
              "error"
            );
            return;
          }
          const szCost = (l.sizeRates?.[sz] !== undefined && l.sizeRates[sz] >= 0) ? l.sizeRates[sz] : l.rate;
          if (szCost < 0) {
            onNotification?.("Validation Error", `Row #${l.sNo} Size ${sz}: Cost cannot be negative.`, "error");
            return;
          }
        }
      } else if (l.isNewArticle && (!l.product?.trim() || !l.provisionalCategory?.trim() || !l.unit?.trim())) {
        onNotification?.(
          "New Article Details Required",
          `Row #${l.sNo}: add a product name, category, and UOM using the New Article details drawer.`,
          "error"
        );
        return;
      }
    }

    setSaving(true);
    try {
      const rawPrefix = (header.prefix || "PO").trim();
      const rawNum = (header.orderNumber || "1").trim();
      const orderNo = (rawNum.startsWith(rawPrefix) || rawNum.includes("/"))
        ? rawNum
        : `${rawPrefix}-${rawNum}`;
      const commercialTerms = {
        payment_terms: header.paymentTerms,
        freight_terms: header.freightCharges,
        delivery_terms: header.deliveryTerms || ((header.freightCharges || "").toLowerCase().includes("buyer") || (header.freightCharges || "").toLowerCase().includes("to-pay") ? "Ex-Factory" : "Door Delivery"),
        currency: header.currency,
        buyer: header.buyer,
        department: header.department,
        special_instructions: header.specialInstructions,
        supplier_reference: header.supplierReference,
        business_terms: header.businessTerms,
        delivery_location: header.deliveryLocation,
        warehouse_id: header.warehouseId,
      };
      const serializedItems = activeLines.flatMap<Record<string, any>>(l => {
        const art = (l.articleNo || l.style || "").trim();
        const col = (l.shade || "").trim();
        const activeSizeEntries = sizes
          .map(sz => [sz, Number(l.sizeQuantities?.[sz]) || 0] as const)
          .filter(([, q]) => q > 0);

        if (activeSizeEntries.length > 0 && !l.isNewArticle) {
          return activeSizeEntries.map(([sz, szQty]) => {
            const szVar = col ? resolveVariantFromIndex(articleCatalogIndex, art, col, sz) : undefined;
            const prodRef = szVar?.originalProduct || l.originalProduct;
            const szRate = (l.sizeRates?.[sz] !== undefined && l.sizeRates[sz] > 0)
              ? l.sizeRates[sz]
              : (szVar?.costPrice || l.rate);
            const itemMasterSzGst =
              szVar?.gstPercentage !== undefined
                ? szVar.gstPercentage
                : extractItemMasterGstRate(prodRef);
            const szGst = !isTaxRateMissing(l.taxPercent)
              ? Number(l.taxPercent)
              : Number(itemMasterSzGst);
            const effectiveCode = szVar?.code || prodRef?.code || `${art}${col ? `-${col}` : ""}-${sz}`;
            const effectiveName = szVar?.name || prodRef?.name || `${art} ${col} (${sz})`;
            const szGs1 = (
              szVar
                ? (szVar.gs1Barcode || extractItemMasterGs1Barcode(szVar.originalProduct) || "")
                : (extractItemMasterGs1Barcode(prodRef) || l.gs1Barcode || "")
            ).trim();
            return {
              product_id: prodRef?.id || undefined,
              variant_id: (prodRef as any)?.item_variant_id || (prodRef as any)?.variant_id || undefined,
              item_id: (prodRef as any)?.item_id || undefined,
              is_new_article: false,
              article_no: art,
              product_name: effectiveName,
              ...(szGs1 ? { gs1_barcode: szGs1, barcode: szGs1 } : {}),
              brand: szVar?.brand || l.brand,
              color: szVar?.color || col,
              size: sz,
              uom: szVar?.unit || l.unit,
              specifications: {
                size: sz,
                size_quantities: { [sz]: szQty },
                cost_tax_mode: costTaxMode,
                heel_type: l.heelType,
                upper_material: l.upperMaterial,
                outsole_material: l.outsoleMaterial,
              },
              code: effectiveCode,
              name: effectiveName,
              product_ref: effectiveCode,
              quantity: szQty,
              cost_price: szRate,
              rate: szRate,
              gst_rate: szGst,
              tax_percent: szGst,
              total_value: szQty * szRate,
              size_quantities: { [sz]: szQty },
              delivery_date: l.deliveryDate,
              unit: szVar?.unit || l.unit,
            };
          });
        }

        const effectiveCode = (l.itemCode || "").trim() || (col ? `${art}-${col}` : art);
        const effectiveName = (l.product || "").trim() || (col ? `${art} ${col}` : art);
        const lineGs1 = (l.gs1Barcode || extractItemMasterGs1Barcode(l.originalProduct) || "").trim();
        return [{
          product_id: !l.isNewArticle ? (l.originalProduct?.id || undefined) : undefined,
          variant_id: !l.isNewArticle ? ((l.originalProduct as any)?.item_variant_id || (l.originalProduct as any)?.variant_id || undefined) : undefined,
          item_id: !l.isNewArticle ? ((l.originalProduct as any)?.item_id || undefined) : undefined,
          is_new_article: !!l.isNewArticle,
          article_no: art,
          product_name: effectiveName,
          ...(lineGs1 ? { gs1_barcode: lineGs1, barcode: lineGs1 } : {}),
          category: l.provisionalCategory,
          brand: l.brand,
          color: col,
          size: l.provisionalSize,
          hsn_code: l.provisionalHsnCode,
          mrp: l.provisionalMrp,
          uom: l.unit,
          specifications: {
            size_quantities: l.sizeQuantities,
            cost_tax_mode: costTaxMode,
            heel_type: l.heelType,
            upper_material: l.upperMaterial,
            outsole_material: l.outsoleMaterial,
          },
          code: effectiveCode,
          name: effectiveName,
          product_ref: effectiveCode,
          quantity: l.totalQty,
          cost_price: l.rate,
          rate: l.rate,
          gst_rate: l.taxPercent,
          tax_percent: l.taxPercent,
          total_value: l.netValue,
          size_quantities: l.sizeQuantities,
          delivery_date: l.deliveryDate,
          unit: l.unit,
        }];
      });

      const payload = {
        order_no: orderNo,
        order_date: header.orderDate,
        supplier_id: header.supplierId,
        warehouse_id: header.warehouseId || undefined,
        delivery_date: header.deliveryDate,
        status: mode === "confirm" ? "confirmed" : "draft",
        commercial_terms: commercialTerms,
        rule_snapshots: {
          commercial_terms: commercialTerms,
          cost_tax_mode: costTaxMode,
        },
        notes: [
          header.specialInstructions && `Instructions: ${header.specialInstructions}`,
          header.paymentTerms && `Payment: ${header.paymentTerms}`,
          header.freightCharges && `Freight: ${header.freightCharges}`,
          (header.deliveryTerms || commercialTerms.delivery_terms) && `Delivery: ${header.deliveryTerms || commercialTerms.delivery_terms}`,
          header.currency && `Currency: ${header.currency}`,
          header.buyer && `Buyer: ${header.buyer}`,
          header.department && `Department: ${header.department}`,
          header.supplierReference && `Ref: ${header.supplierReference}`,
          header.remarks && `Remarks: ${header.remarks}`,
          header.internalNotes && `Internal: ${header.internalNotes}`,
        ]
          .filter(Boolean)
          .join(" | "),
        items: serializedItems,
      };

      let res: any;
      if (editingOrderId) {
        res = await apiFetchV1(`/purchase/orders/${editingOrderId}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
      } else {
        res = await apiFetchV1("/purchase/orders/", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }

      if (!editingOrderId && res?.id) {
        setEditingOrderId(res.id);
        setEditingOrderNo(res.order_no || orderNo);
        setEditingStatus(String(res.status || "DRAFT").toUpperCase());
      }

      if (mode === "confirm") {
        const orderId = editingOrderId || res?.id;
        if (!orderId) {
          throw new Error("PO was saved, but the server did not return an ID for submission.");
        }
        try {
          const statusBeforeConfirmation = String(
            editingOrderId ? editingStatus : (res?.status || "DRAFT")
          ).toUpperCase();
          if (statusBeforeConfirmation !== "SUBMITTED") {
            await apiFetchV1(`/purchase/orders/${orderId}/submit`, { method: "POST" });
          }
          await apiFetchV1(`/purchase/orders/${orderId}/confirm`, {
            method: "POST",
            body: JSON.stringify({ notes: "Confirmed from Sizewise Matrix Studio" }),
          });
          setEditingStatus("CONFIRMED");
        } catch (confirmError: unknown) {
          const message = confirmError instanceof Error ? confirmError.message : "Submission or confirmation failed.";
          onNotification?.(
            "Confirmation Failed",
            `PO ${res?.order_no || orderNo} was saved, but the submit/confirm workflow did not complete: ${message}`,
            "error"
          );
          return;
        }
      }

      if (res?.id || res?.order_no) {
        if (mode === "confirm") onRefreshProducts?.();
        setSavedOrderNo(res.order_no || orderNo);
        onNotification?.(
          mode === "confirm" ? "PO Confirmed" : (editingOrderId ? "Draft Updated" : "Draft Saved"),
          `Purchase Order ${res.order_no || orderNo} ${mode === "confirm" ? "confirmed" : (editingOrderId ? "updated" : "saved as draft")} successfully.`,
          "success"
        );
      }
    } catch (err: any) {
      if (err?.status === 409 || err?.message?.includes("already exists")) {
        const rawPrefix = (header.prefix || "PO").trim();
        const rawNum = (header.orderNumber || "1").trim();
        const attemptedNo = (rawNum.startsWith(rawPrefix) || rawNum.includes("/"))
          ? rawNum
          : `${rawPrefix}-${rawNum}`;
        setDuplicateOrderNo(attemptedNo);
        const sug =
          err?.detail?.suggested_number ||
          err?.body?.detail?.suggested_number ||
          err?.body?.suggested_number ||
          err?.detail?.suggested_order_no ||
          err?.body?.suggested_order_no ||
          null;
        setSuggestedOrderNo(sug);
        onNotification?.("Duplicate PO Number", `PO ${attemptedNo} already exists.${sug ? ` Suggested: ${sug}` : ""}`, "error");
      } else {
        onNotification?.("Save Failed", err?.message || "Failed to save purchase order.", "error");
      }
    } finally {
      setSaving(false);
    }
  };

  // ── Computed totals ───────────────────────────────────────────────────
  const { perSizeTotals, grandTotalQty, grossValue, totalTax, netOrderValue, totalItems, sizePercents } =
    useMemo(
      () => calculateSizewiseSummaryTotals(groupedDisplayLines as any, sizes, header.freightAmount, header.otherCharges),
      [groupedDisplayLines, sizes, header.freightAmount, header.otherCharges]
    );

  const activeLineCount = useMemo(
    () => groupedDisplayLines.filter(g => Boolean(g.itemCode?.trim() || g.articleNo?.trim())).length,
    [groupedDisplayLines]
  );
  const leadTimeDays = header.orderDate && header.deliveryDate
    ? calculateLeadTimeDays(header.orderDate, header.deliveryDate)
    : (Number.isFinite(header.leadTimeDays) ? header.leadTimeDays : 7);
  const canCollapseHeaderDetails = Boolean(header.supplierId && header.deliveryDate);

  // ── Keyboard shortcuts ────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleSavePO("draft");
      }
      if (e.altKey && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        setShowCommercialDrawer(prev => !prev);
      }
      if (e.key === "F4") {
        e.preventDefault();
        updateLine(activeRowIndex, {
          itemCode: "",
          product: "",
          sizeQuantities: sizes.reduce<Record<string, number>>((a, s) => { a[s] = 0; return a; }, {}),
          totalQty: 0,
          netValue: 0,
        });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [activeRowIndex, sizes]);

  // ─────────────────────────────────────────────────────────────────────────
  // JSX
  // ─────────────────────────────────────────────────────────────────────────

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-x-hidden bg-slate-50 text-xs font-sans text-slate-800 dark:bg-slate-900 dark:text-slate-100" role="main">

      {/* ── 1. PO Header Bar ──────────────────────────────────────────────── */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-5 py-2 shrink-0">
        {/* Edit Mode Notification Banner */}
        {editingOrderNo && (
          <div className="mb-2.5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-lg px-3.5 py-1.5 flex items-center justify-between text-xs text-indigo-900 dark:text-indigo-200 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-indigo-600 text-base">edit_note</span>
              <span>Editing Purchase Order:</span>
              <strong className="font-mono bg-indigo-100 dark:bg-indigo-900/80 text-indigo-900 dark:text-indigo-200 px-2 py-0.5 rounded font-bold">{editingOrderNo}</strong>
              <span className="text-slate-400">· Status:</span>
              <span className="font-bold text-[11px] text-slate-700 dark:text-slate-300">{editingStatus || "DRAFT"}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingOrderId(null);
                setEditingOrderNo(null);
                setEditingStatus(null);
                onClearOrderToEdit?.();
                onNotification?.("Exited Edit Mode", "Switched back to new PO workspace.", "info");
              }}
              className="text-xs text-indigo-700 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 font-medium underline flex items-center gap-1 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[13px]">close</span> Exit Edit Mode (New PO)
            </button>
          </div>
        )}

        {/* Title row */}
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center shadow-sm">
                <span className="material-symbols-outlined text-white text-[18px]">shopping_cart</span>
              </div>
              <div>
                <h1 className="font-extrabold text-slate-800 dark:text-slate-100 text-base leading-none">Purchase Order</h1>
                {/* Phase 1: composite read-only document identity — no editable Prefix/Number */}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 font-bold tracking-wide">
                  {(header.orderNumber.startsWith(header.prefix) || header.orderNumber.includes("/"))
                    ? header.orderNumber
                    : `${header.prefix}-${header.orderNumber}`}
                  <span className="font-normal text-slate-400 ml-1">· {header.orderDate}</span>
                </p>
              </div>
            </div>
            {editingStatus ? (
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                editingStatus === "CONFIRMED"
                  ? "text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800"
                  : "text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800"
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${editingStatus === "CONFIRMED" ? "bg-emerald-500" : "bg-amber-500"}`} />
                {editingStatus}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Draft
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded-full">
              <span className="material-symbols-outlined text-[12px]">straighten</span>
              By size
            </span>
          </div>
          {canCollapseHeaderDetails && headerDetailsCollapsed && (
            <div className="hidden min-w-0 flex-1 items-center gap-2 px-4 xl:flex">
              <span
                title={`Supplier: ${selectedSupplier?.name || header.supplierName}`}
                className="max-w-[220px] truncate rounded-md bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Supplier: {selectedSupplier?.name || header.supplierName}
              </span>
              <span className="whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                Delivery: {header.deliveryDate} · {leadTimeDays} days
              </span>
              <button
                type="button"
                onClick={() => setShowCommercialDrawer(prev => !prev)}
                className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
              >
                <span className="material-symbols-outlined text-[14px]">receipt_long</span>
                Terms
              </button>
              <button
                type="button"
                aria-expanded="false"
                onClick={() => setHeaderDetailsCollapsed(false)}
                className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Header Details ▾
              </button>
            </div>
          )}
          {/* Phase 1: header quick actions — Save removed (footer is single save path) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              id="sw-new-po-btn"
              onClick={handleNewPO}
              className="flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-3 py-1.5 rounded-lg transition text-xs shadow-2xs cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-blue-500">add</span> New
            </button>
            <button
              type="button"
              id="sw-open-po-btn"
              onClick={() => { setShowRecallModal(true); fetchRecentOrders(); }}
              className="flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-3 py-1.5 rounded-lg transition text-xs shadow-2xs cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px] text-slate-500">folder_open</span> Open
            </button>
            <button type="button" id="sw-print-po-btn" onClick={() => { setPreviewInitialTemplateId(undefined); setShowPrintPreview(true); }} className="flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-3 py-1.5 rounded-lg transition text-xs shadow-2xs cursor-pointer">
              <span className="material-symbols-outlined text-[16px] text-slate-500">print</span> Print PO
            </button>
            <button type="button" id="sw-print-work-order-btn" onClick={() => { setPreviewInitialTemplateId("supplier-work-order"); setShowPrintPreview(true); }} className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-bold px-3 py-1.5 rounded-lg transition text-xs shadow-2xs cursor-pointer" title="Print separate price-free Supplier Work Order">
              <span className="material-symbols-outlined text-[16px]">assignment</span> Work Order
            </button>
            <button type="button" className="bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 px-2 py-1.5 rounded-lg transition text-xs shadow-2xs">
              <span className="material-symbols-outlined text-[16px]">more_vert</span>
            </button>
          </div>
        </div>

        {/* Document meta fields */}
        {canCollapseHeaderDetails && headerDetailsCollapsed ? (
          <div className="flex min-w-0 flex-wrap items-center gap-3 text-xs xl:hidden">
            <span className="max-w-[260px] truncate font-semibold text-slate-700 dark:text-slate-200">
              Supplier: {selectedSupplier?.name || header.supplierName}
            </span>
            <span className="whitespace-nowrap text-slate-500 dark:text-slate-400">
              Delivery: {header.deliveryDate} · {leadTimeDays} days
            </span>
            <button
              type="button"
              onClick={() => setShowCommercialDrawer(prev => !prev)}
              className="flex h-7 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
            >
              <span className="material-symbols-outlined text-[15px]">receipt_long</span>
              Terms &amp; Delivery
            </button>
            <button
              type="button"
              aria-expanded="false"
              onClick={() => setHeaderDetailsCollapsed(false)}
              className="whitespace-nowrap rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Header Details ▾
            </button>
          </div>
        ) : (
        <div className="flex min-w-0 items-end flex-wrap gap-3">
          {/* Type */}
          <div>
            <label className="block text-[10px] text-slate-400 font-medium mb-0.5">Order type</label>
            <select
              value={header.documentType}
              onChange={e => setHeader(h => ({ ...h, documentType: e.target.value }))}
              className="border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 h-7 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 font-medium text-xs min-w-[140px]"
            >
              <option>Purchase Order</option>
              <option>Indent</option>
            </select>
          </div>
          {/* Phase 1: Document identity — composite read-only badge from Bill Prefix & Numbering System */}
          <div>
            <label className="block text-[10px] text-slate-400 font-medium mb-0.5">Order number (Auto · Locked)</label>
            <div
              id="sw-po-order-number-badge"
              title="Read-only: Assigned automatically from Bill Prefix & Numbering System. Contact your administrator to change series."
              className="inline-flex items-center gap-1.5 h-7 px-3 bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-xs text-slate-700 dark:text-slate-200 select-all cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[13px] text-slate-400">tag</span>
              {(header.orderNumber.startsWith(header.prefix) || header.orderNumber.includes("/"))
                ? header.orderNumber
                : `${header.prefix}-${header.orderNumber}`}
            </div>
          </div>
          {/* Date */}
          <div>
            <label htmlFor="sw-po-order-date" className="block text-[10px] text-slate-400 font-medium mb-0.5">
              Order date {!allowBackdatedPo && <span className="text-slate-400">(Today · Locked)</span>}
            </label>
            <input
              id="sw-po-order-date"
              type="date"
              value={header.orderDate}
              readOnly={!allowBackdatedPo}
              min={!allowBackdatedPo ? today : undefined}
              max={!allowBackdatedPo ? today : undefined}
              title={
                allowBackdatedPo
                  ? "Select Purchase Order date"
                  : "Read-only: Purchase Order date is locked to today's current date (configurable in System Parameters)"
              }
              onKeyDown={e => {
                if (!allowBackdatedPo) e.preventDefault();
              }}
              onChange={e => {
                if (!allowBackdatedPo) return;
                const orderDate = e.target.value;
                setHeader(h => ({
                  ...h,
                  orderDate,
                  leadTimeDays: calculateLeadTimeDays(h.orderDate, h.deliveryDate),
                  deliveryDate: addDaysToDate(orderDate, calculateLeadTimeDays(h.orderDate, h.deliveryDate)),
                }));
              }}
              className={`border border-slate-300 dark:border-slate-700 rounded-lg px-2 h-7 font-mono outline-none text-xs ${
                allowBackdatedPo
                  ? "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:border-indigo-500"
                  : "bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 cursor-not-allowed"
              }`}
            />
          </div>
          {/* Supplier — Proportionate max-w-md (448px) on desktop per Decision D */}
          <div className="flex-1 min-w-[240px] max-w-md">
            <label className="block text-[10px] text-slate-400 font-medium mb-0.5">
              Supplier <span className="text-rose-500">*</span>
            </label>
            <SupplierSelect
              id="sw-supplier-select"
              suppliers={suppliersList}
              value={header.supplierId}
              disabled={suppliersLoading}
              compact={true}
              placeholder={suppliersLoading ? "Loading suppliers..." : "Select or search supplier..."}
              onChange={(supplierId, sel) => {
                const defaults: Partial<CommercialDeliveryData> = {
                  paymentTerms: sel?.payment_terms || (sel?.payment_terms_days ? `${sel.payment_terms_days} Days` : undefined),
                  freightCharges: sel?.freight_terms,
                  deliveryTerms: sel?.delivery_terms || (sel?.freight_terms ? ((sel.freight_terms.toLowerCase().includes("buyer") || sel.freight_terms.toLowerCase().includes("to-pay")) ? "Ex-Factory" : "Door Delivery") : undefined),
                  currency: sel?.currency,
                  buyer: sel?.buyer,
                  department: sel?.department,
                  specialInstructions: sel?.special_instructions !== undefined ? sel.special_instructions : undefined,
                  businessTerms: (sel as any)?.business_terms || sel?.special_instructions || undefined,
                };
                setSupplierCommercialDefaults(defaults);
                setHeader(h => ({
                  ...h,
                  supplierId,
                  supplierName: sel?.name || sel?.company_name || "",
                  paymentTerms: defaults.paymentTerms || h.paymentTerms,
                  freightCharges: defaults.freightCharges || h.freightCharges,
                  deliveryTerms: defaults.deliveryTerms || h.deliveryTerms,
                  currency: defaults.currency || h.currency,
                  buyer: defaults.buyer || h.buyer,
                  department: defaults.department || h.department,
                  specialInstructions: defaults.specialInstructions !== undefined ? defaults.specialInstructions : h.specialInstructions,
                  businessTerms: defaults.businessTerms !== undefined ? defaults.businessTerms : h.businessTerms,
                }));
              }}
            />
          </div>
          {/* Delivery Date */}
          <div>
            <label className="block text-[10px] text-slate-400 font-medium mb-0.5">Delivery Date</label>
            <input
              type="date"
              value={header.deliveryDate}
              onChange={e => setHeader(h => ({
                ...h,
                deliveryDate: e.target.value,
                leadTimeDays: calculateLeadTimeDays(h.orderDate, e.target.value),
              }))}
              className="border border-slate-300 dark:border-slate-700 rounded-lg px-2 h-7 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono outline-none focus:border-indigo-500 text-xs"
            />
          </div>
          {/* Lead Time */}
          <div>
            <label className="block text-[10px] text-slate-400 font-medium mb-0.5">Days until delivery</label>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                step="1"
                list="sw-lead-time-opts"
                value={leadTimeDays}
                onChange={e => {
                  const leadTimeDays = Math.max(0, parseInt(e.target.value, 10) || 0);
                  setHeader(h => ({ ...h, leadTimeDays, deliveryDate: addDaysToDate(h.orderDate, leadTimeDays) }));
                }}
                className="border border-slate-300 dark:border-slate-700 rounded-lg px-2 h-7 w-16 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold font-mono outline-none focus:border-indigo-500 text-xs"
              />
              <datalist id="sw-lead-time-opts">
                {LEAD_TIME_OPTIONS.map(d => <option key={d} value={d} />)}
              </datalist>
              <span className="text-slate-500 font-medium">Days</span>
            </div>
          </div>
          {/* Commercial Terms & Delivery Details Drawer Trigger (Decision B) */}
          <div>
            <label className="block text-[10px] text-slate-400 font-medium mb-0.5">Commercial</label>
            <button
              type="button"
              id="sw-open-commercial-drawer-btn"
              onClick={() => setShowCommercialDrawer(prev => !prev)}
              className="flex items-center gap-1.5 h-7 px-3 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold rounded-lg transition text-xs shadow-2xs cursor-pointer"
              title="Open Commercial & Delivery terms drawer (Alt+C)"
            >
              <span className="material-symbols-outlined text-[15px] text-indigo-600">receipt_long</span>
              <span>Terms & Delivery</span>
              <kbd className="text-[9px] font-mono px-1 py-0.2 bg-indigo-200/60 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 rounded font-bold">Alt+C</kbd>
            </button>
          </div>
          {canCollapseHeaderDetails && (
            <button
              type="button"
              aria-expanded="true"
              onClick={() => setHeaderDetailsCollapsed(true)}
              className="h-7 whitespace-nowrap rounded-lg border border-slate-300 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Header Details ▴
            </button>
          )}
        </div>
        )}

        {/* Sub-tabs */}
        {activeTab !== "items" && (
        <nav className="flex items-center gap-6 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          {[
            { id: "items", label: `1. Items (${activeLineCount})`, icon: "list_alt" },
            { id: "visual", label: `2. Images & Articles (${activeLineCount})`, icon: "photo_library", isNew: true },
            { id: "delivery", label: "3. Delivery & Tax", icon: "local_shipping" },
            { id: "other", label: "4. Other Details", icon: "description" },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              id={`sw-subtab-${tab.id}`}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-1.5 pb-1.5 font-semibold transition-all relative ${
                activeTab === tab.id
                  ? "text-indigo-600 dark:text-indigo-400"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">{tab.icon}</span>
              {tab.label}
              {tab.isNew && (
                <span className="ml-1 text-[9px] bg-rose-500 text-white font-extrabold px-1.5 py-0.2 rounded-full uppercase tracking-wider shadow-2xs">
                  NEW
                </span>
              )}
              {activeTab === tab.id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full" />
              )}
            </button>
          ))}
        </nav>
        )}
      </header>

      {/* ── 2. ITEMS TAB ─────────────────────────────────────────────────── */}
      {activeTab === "items" && (
        <div className="flex min-w-0 flex-1 flex-col min-h-0">

          {/* ── Toolbar (7-Action Budget) ── */}
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2 flex flex-wrap items-center gap-2 shrink-0">
            <nav className="flex shrink-0 items-center gap-3 border-r border-slate-200 pr-3 text-xs dark:border-slate-700">
              {[
                { id: "items", label: `1. Items (${activeLineCount})`, icon: "list_alt" },
                { id: "visual", label: `2. Images & Articles (${activeLineCount})`, icon: "photo_library", isNew: true },
                { id: "delivery", label: "3. Delivery & Tax", icon: "local_shipping" },
                { id: "other", label: "4. Other Details", icon: "description" },
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  id={`sw-subtab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-1 pb-1.5 font-semibold transition-all relative whitespace-nowrap ${
                    activeTab === tab.id
                      ? "text-indigo-600 dark:text-indigo-400"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">{tab.icon}</span>
                  {tab.label}
                  {tab.isNew && (
                    <span className="ml-1 text-[9px] bg-rose-500 text-white font-extrabold px-1.5 py-0.2 rounded-full uppercase tracking-wider shadow-2xs">
                      NEW
                    </span>
                  )}
                  {activeTab === tab.id && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-full" />
                  )}
                </button>
              ))}
            </nav>

            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {/* 1. Scan / Search Barcode (F2) */}
            <div className="relative flex min-w-[200px] max-w-[440px] flex-1 items-center">
              <span className="material-symbols-outlined absolute left-2.5 text-slate-400 text-[15px]">barcode_scanner</span>
              <input
                ref={toolbarSearchRef}
                type="text"
                value={toolbarSearch}
                onChange={e => setToolbarSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") { e.preventDefault(); handleBarcodeSearch(toolbarSearch); }
                }}
                placeholder="Scan Barcode / Search Item (F2)"
                className="w-full pl-8 pr-8 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg text-xs outline-none focus:border-indigo-500 shadow-2xs"
              />
              {toolbarSearch && (
                <button type="button" onClick={() => setToolbarSearch("")} className="absolute right-2 text-slate-400 hover:text-slate-600 text-sm">×</button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowBrowseModal(true)}
              className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-xs"
            >
              <span className="material-symbols-outlined text-[16px]">manage_search</span>
              Item Finder
            </button>

            {/* Grid options and secondary actions */}
            <div className="relative order-last ml-auto" ref={moreMenuRef}>
              <button
                type="button"
                id="sw-toolbar-more-btn"
                onClick={() => setShowMoreActions(prev => !prev)}
                className="flex items-center gap-1 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-2.5 py-1.5 rounded-lg text-xs transition shadow-2xs"
                title="Grid options and actions"
                aria-expanded={showMoreActions}
              >
                <span className="material-symbols-outlined text-[16px] text-slate-500">tune</span>
                <span>Options</span>
                <span className="material-symbols-outlined text-[14px]">expand_more</span>
              </button>

              {showMoreActions && (
                <div className="absolute right-0 top-full z-40 mt-1.5 w-[min(94vw,760px)] rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-800 animate-in fade-in zoom-in-95 duration-100">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <section className="space-y-3">
                      <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Entry settings</h3>
                      <button
                        type="button"
                        onClick={() => {
                          setInitialImportText(undefined);
                          setIsGlobalImportOpen(true);
                          setShowMoreActions(false);
                        }}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
                        title="Universal Grid Import (Excel Paste, CSV, PDT, Barcode Scanner)"
                      >
                        <span className="material-symbols-outlined text-[16px] text-emerald-600">table_view</span>
                        Global Import
                      </button>
                      <input ref={excelInputRef} type="file" accept=".csv,.xlsx,.xls" onChange={handleExcelImport} className="hidden" />

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="flex min-w-0 flex-col gap-1 font-semibold text-slate-600 dark:text-slate-300">
                          Size scale
                          <select
                            id="sw-size-scale-select"
                            value={selectedScaleKey}
                            onChange={e => handleScaleSelectChange(e.target.value)}
                            className="h-8 min-w-0 rounded-lg border border-slate-300 bg-white px-2 font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            {Object.entries(SIZE_SCALE_PRESETS).map(([key, preset]) => (
                              <option key={key} value={key}>{preset.label}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex min-w-0 flex-col gap-1 font-semibold text-slate-600 dark:text-slate-300">
                          Price list
                          <select
                            value={header.priceList}
                            onChange={e => setHeader(h => ({ ...h, priceList: e.target.value }))}
                            className="h-8 min-w-0 rounded-lg border border-slate-300 bg-white px-2 font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            {PRICE_LIST_OPTIONS.map(pl => (
                              <option key={pl} value={pl}>{pl}</option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-700">
                        <label
                          title="Carry defaults forward for new lines in this PO"
                          className="inline-flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300"
                        >
                          <input
                            type="checkbox"
                            checked={carryForwardDefaults}
                            onChange={event => setCarryForwardDefaults(event.target.checked)}
                          />
                          Carry defaults forward
                        </label>
                        <button
                          type="button"
                          aria-expanded={showArticleTemplates}
                          onClick={() => {
                            setShowArticleTemplates(value => !value);
                            setShowMoreActions(false);
                          }}
                          className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                        >
                          Templates {showArticleTemplates ? "▴" : "▾"}
                        </button>
                      </div>
                    </section>

                    <section className="space-y-3">
                      <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Line actions</h3>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={lines.length === 0}
                          onClick={() => {
                            requestDeleteRow(activeRowIndex);
                            setShowMoreActions(false);
                          }}
                          className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-bold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-rose-950/40"
                        >
                          <span className="material-symbols-outlined text-[16px]">delete_sweep</span>
                          Delete Row
                        </button>
                        <div className="relative">
                          <button
                            type="button"
                            id="sw-toolbar-recommend-btn"
                            disabled={lines.length === 0}
                            onClick={() => setBatchRecommendOpen(!batchRecommendOpen)}
                            className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-40 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                            title="Recommend Size Assortment Curves"
                          >
                            <span className="material-symbols-outlined text-[16px] text-amber-600">auto_fix_high</span>
                            Recommend Ratio
                            <span className="material-symbols-outlined text-[14px]">expand_more</span>
                          </button>
                          {batchRecommendOpen && (
                            <div className="absolute left-0 top-full z-50 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                              <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Select Curve Distribution</div>
                              {(["bell", "core", "uniform"] as const).map(curve => (
                                <button
                                  key={curve}
                                  type="button"
                                  onClick={() => {
                                    handleApplyBatchRecommendation(curve);
                                    setShowMoreActions(false);
                                  }}
                                  className="w-full px-3 py-2 text-left font-medium text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-indigo-950/50"
                                >
                                  {curve === "bell" ? "Bell Curve (Standard Retail)" : curve === "core" ? "Core Sizes (Mid-heavy)" : "Uniform (Equal per size)"}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1 border-t border-slate-100 pt-2 dark:border-slate-700">
                        <button
                          type="button"
                          onClick={() => {
                            requestCopyPreviousPO();
                            setShowMoreActions(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-indigo-950/50"
                        >
                          <span className="material-symbols-outlined text-[16px] text-blue-500">content_copy</span>
                          Copy Previous PO
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleExportMatrixCSV();
                            setShowMoreActions(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-slate-700 hover:bg-indigo-50 dark:text-slate-200 dark:hover:bg-indigo-950/50"
                        >
                          <span className="material-symbols-outlined text-[16px] text-emerald-600">download</span>
                          Export Matrix to CSV
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            requestClearAllLines();
                            setShowMoreActions(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <span className="material-symbols-outlined text-[16px] text-rose-500">clear_all</span>
                          Clear All Rows
                        </button>
                      </div>
                    </section>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Add Item */}
            <button
              type="button"
              onClick={addBlankRow}
              className="flex items-center gap-1 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-2xs"
            >
              <span className="material-symbols-outlined text-[16px] text-indigo-500">add</span>
              Add Item
            </button>
            {!strictItemMasterOnly && (
              <button
                type="button"
                onClick={cloneActiveLine}
                disabled={!lines[activeRowIndex]?.product && !lines[activeRowIndex]?.articleNo}
                className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-bold text-indigo-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
                title="Duplicate selected line as a new provisional article"
              >
                Clone line
              </button>
            )}
            <button
              type="button"
              id="sw-quick-qty-tab-btn"
              aria-pressed={skipCostOnTab}
              onClick={() => setSkipCostOnTab(prev => !prev)}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition ${
                skipCostOnTab
                  ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-950/50 dark:text-indigo-200"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
              }`}
              title="When active, Tab jumps directly across Qty cells (use Down Arrow or click to edit size Cost)"
            >
              Quick Qty Tab
            </button>
            </div>

          </div>

          <div hidden={!showArticleTemplates} className="border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900">
              <ArticleProfileControls
                value={{
                  product_name: lines[activeRowIndex]?.product || null,
                  category: lines[activeRowIndex]?.provisionalCategory || null,
                  brand: lines[activeRowIndex]?.brand || null,
                  hsn_code: lines[activeRowIndex]?.provisionalHsnCode || null,
                  gst_rate: lines[activeRowIndex]?.taxPercent ?? header.commonTaxPercent,
                  uom: lines[activeRowIndex]?.unit || null,
                  size_scale_key: selectedScaleKey,
                  size_values: sizes,
                  mrp_markup_percent: lines[activeRowIndex]?.provisionalMrpMarkupPercent
                    ?? (lines[activeRowIndex]?.rate && lines[activeRowIndex]?.provisionalMrp
                      ? Math.max(0, ((lines[activeRowIndex].provisionalMrp || 0) / lines[activeRowIndex].rate - 1) * 100)
                      : null),
                  mrp_margin_basis: lines[activeRowIndex]?.provisionalMrpMarginBasis || "markup_on_cost",
                  mrp_rounding: lines[activeRowIndex]?.provisionalMrpRounding || "none",
                  heel_type: lines[activeRowIndex]?.heelType || null,
                  upper_material: lines[activeRowIndex]?.upperMaterial || null,
                  outsole_material: lines[activeRowIndex]?.outsoleMaterial || null,
                }}
                onApply={applyArticleProfile}
                applyDefaultOnLoad={!initialLines?.length}
                onDefaultLoaded={setDefaultArticleProfile}
                onNotification={onNotification}
              />
          </div>

          {/* ── Missing GST/Tax Rate Warning Banner ── */}
          {missingTaxGroups.length > 0 && (
            <div
              id="sw-missing-tax-banner"
              role="alert"
              className="mx-4 mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-rose-600 dark:text-rose-400">warning</span>
                <span>
                  <strong>Missing GST / Tax Rate ({missingTaxGroups.length} item{missingTaxGroups.length === 1 ? "" : "s"}):</strong>{" "}
                  Tax rate is missing in Item Master for{" "}
                  <span className="font-mono font-bold">
                    {missingTaxGroups.map(g => g.articleNo || g.itemCode || `Row #${g.sNo}`).join(", ")}
                  </span>
                  . Fixed 5% default is not applied automatically — enter Tax % or update Item Master before saving.
                </span>
              </div>
            </div>
          )}

          {/* ── Editable Items Grid ── */}
          <ScrollableGridShell
            className="flex-1 min-h-0 flex flex-col"
            scrollClassName="flex-1 overflow-auto relative focus:outline-none"
            tabIndex={0}
            onPaste={handleTableContainerPaste}
          >
            <table
            className="w-full border-collapse text-xs min-w-[960px]"
              id="sw-items-grid"
            >
              <thead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase text-[10px] font-bold leading-tight tracking-wider border-b border-slate-300 dark:border-slate-700">
                <tr>
                  <th className="px-2 py-1 w-8 min-w-8 md:sticky md:left-0 z-20 text-center border-r border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">#</th>
                  <th className="px-2 py-1 min-w-[170px] md:sticky md:left-8 z-20 bg-slate-100 dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700">
                    Article No.
                  </th>
                  <th className="px-2 py-1 min-w-[120px] border-r border-slate-200 dark:border-slate-700">Color</th>
                  {/* Size columns group header */}
                  <th
                    colSpan={sizes.length + 1}
                    className="px-1 py-0.5 text-center border-r border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300"
                  >
                    Size-wise Order Quantity
                  </th>
                  <th className="px-2 py-1 min-w-[80px] text-right border-r border-slate-200 dark:border-slate-700">Rate (₹)</th>
                  <th className="px-2 py-1 min-w-[75px] text-right border-r border-slate-200 dark:border-slate-700">MRP (₹)</th>
                  <th className="px-2 py-1 min-w-[55px] text-right border-r border-slate-200 dark:border-slate-700">Tax %</th>
                  <th className="px-2 py-1 min-w-[100px] text-right border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 font-bold text-slate-800 dark:text-slate-100">Amount (₹)</th>
                  <th className="px-2 py-1 min-w-[95px] text-center">Action</th>
                </tr>
                {/* Size sub-headers */}
                <tr className="bg-indigo-50 dark:bg-indigo-950/40 border-b border-slate-200 dark:border-slate-700">
                  {/* spacers for fixed left cols */}
                  <td className="w-8 min-w-8 md:sticky md:left-0 z-20 border-r border-slate-200 dark:border-slate-700 bg-slate-200 dark:bg-slate-700" />
                  <td className="md:sticky md:left-8 z-20 border-r border-slate-200 dark:border-slate-700 bg-indigo-50 dark:bg-indigo-950" />
                  <td className="border-r border-slate-200 dark:border-slate-700" />
                  {/* size labels */}
                  {sizes.map(sz => (
                    <th key={sz} className="px-1.5 py-0.5 text-center font-bold font-mono text-indigo-800 dark:text-indigo-300 border-r border-slate-200 dark:border-slate-700 min-w-[70px] w-[70px] text-[11px]">
                      {sz}
                    </th>
                  ))}
                  <th className="px-1.5 py-0.5 text-center font-bold text-indigo-800 dark:text-indigo-300 border-r border-slate-200 dark:border-slate-700 text-[11px] bg-indigo-100 dark:bg-indigo-900/60">
                    Total
                  </th>
                  {/* spacers for right cols */}
                  <td className="border-r border-slate-200 dark:border-slate-700" />
                  <td className="border-r border-slate-200 dark:border-slate-700" />
                  <td className="border-r border-slate-200 dark:border-slate-700" />
                  <td className="border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80" />
                  <td />
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {groupedDisplayLines.map((group, idx) => {
                  const hasItem = !!(group.itemCode || group.articleNo || group.style);
                  const isActive = group.memberLineIndices.includes(activeRowIndex);
                  return (
                    <React.Fragment key={`sw-line-${group.primaryLineIndex}`}>
                    <tr
                      onClick={() => setActiveRowIndex(group.primaryLineIndex)}
                      className={`transition-colors cursor-pointer ${
                        isActive
                          ? "bg-indigo-50/70 dark:bg-indigo-950/50"
                          : hasItem
                          ? "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          : "hover:bg-slate-50/60 dark:hover:bg-slate-800/40 opacity-75 hover:opacity-100"
                      }`}
                    >
                      {/* # */}
                      <td className="p-2 w-8 min-w-8 md:sticky md:left-0 z-20 text-center text-slate-400 dark:text-slate-500 font-mono font-medium border-r border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-[11px]">
                        {group.sNo}
                      </td>

                      {/* Article / SKU */}
                      <td className={`p-1 md:sticky md:left-8 z-20 border-r border-slate-100 dark:border-slate-800 ${isActive ? "bg-indigo-50 dark:bg-indigo-950" : "bg-white dark:bg-slate-900"}`}>
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            id={`sw-article-${idx}`}
                            name={`sw-article-${idx}`}
                            data-f2-entity="variant"
                            aria-label={`Article or code for line ${idx + 1}`}
                            ref={idx === 0 ? firstArticleInputRef : undefined}
                            list="sw-articles-datalist"
                            value={group.articleNo || group.style || group.itemCode}
                            placeholder="Article / Code"
                            onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                            onChange={e => handleGroupArticleChange(group, e.target.value)}
                            className="w-full bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800 text-slate-800 dark:text-slate-100 rounded px-1.5 h-7 font-mono font-bold text-xs outline-none"
                          />
                          {group.isNewArticle && (
                            <span title="New Article (Pending Master Approval)" className="max-w-[68px] shrink-0 truncate rounded bg-amber-100 px-1 py-0.5 text-[8px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              New Article
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => openArticleMappingReview(group)}
                            title={strictItemMasterOnly ? "Review or select Item Master match" : "Review product match or create a provisional article"}
                            aria-label={`Review item mapping for ${group.articleNo || group.itemCode || `line ${idx + 1}`}`}
                            className="shrink-0 rounded border border-indigo-200 px-1.5 py-0.5 text-[9px] font-bold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                          >
                            Map
                          </button>
                        </div>
                        {renderGroupGs1Pill(group)}
                      </td>

                      {/* Color */}
                      {(() => {
                        const rowArt = group.articleNo || group.style;
                        const { configuredColors, hasConfiguredColors, isColorInvalid, checkSizeAvailable } =
                          resolveGroupMatrixAvailability(rowArt, group.shade);
                        const colorVal = (group.shade || "").trim();
                        return (
                          <>
                            <td className="p-1 border-r border-slate-100 dark:border-slate-800">
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-1">
                                  <span className="w-3 h-3 rounded-full border border-slate-300 shrink-0" style={{ backgroundColor: getShadeHex(group.shade) }} />
                                  {strictItemMasterOnly && hasConfiguredColors ? (
                                    <select
                                      id={`sw-shade-${idx}`}
                                      name={`sw-shade-${idx}`}
                                      aria-label={`Color or shade for line ${idx + 1}`}
                                      value={colorVal}
                                      onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                                      onChange={e => handleGroupColorChange(group, e.target.value)}
                                      className={`w-full rounded px-1.5 h-7 text-xs outline-none uppercase font-semibold border ${
                                        isColorInvalid
                                          ? "bg-rose-50 dark:bg-rose-950/40 border-rose-400 text-rose-700 dark:text-rose-300"
                                          : "bg-transparent border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800 text-slate-800 dark:text-slate-100"
                                      }`}
                                    >
                                      <option value="">Select Color...</option>
                                      {isColorInvalid && (
                                        <option value={colorVal}>{colorVal} (Not in Item Master)</option>
                                      )}
                                      {configuredColors.map(col => (
                                        <option key={col} value={col}>{col}</option>
                                      ))}
                                    </select>
                                  ) : (
                                    <>
                                      <input
                                        type="text"
                                        id={`sw-shade-${idx}`}
                                        name={`sw-shade-${idx}`}
                                        aria-label={`Color or shade for line ${idx + 1}`}
                                        list={`sw-colors-list-${idx}`}
                                        value={group.shade || ""}
                                        placeholder="Color"
                                        onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                                        onChange={e => handleGroupColorChange(group, e.target.value)}
                                        className="w-full bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800 text-slate-800 dark:text-slate-100 rounded px-1.5 h-7 text-xs outline-none uppercase"
                                      />
                                      <datalist id={`sw-colors-list-${idx}`}>
                                        {configuredColors.map(col => <option key={col} value={col} />)}
                                      </datalist>
                                    </>
                                  )}
                                </div>
                                {isColorInvalid && (
                                  <span
                                    data-testid={`sw-color-invalid-${idx}`}
                                    className="text-[10px] leading-tight text-rose-600 dark:text-rose-400 font-semibold px-1"
                                  >
                                    Only: {configuredColors.join(", ")}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Size qty + per-size basic cost (Excl. GST) cells */}
                            {sizes.map((sz, sizeIdx) => {
                              const art = rowArt;
                              const isSizeAvailable = checkSizeAvailable(sz);
                              const szQty = group.sizeQuantities[sz] || 0;
                              const szRate = group.sizeRates?.[sz];

                        const focusMatrixTarget = (key: string, fieldType: "qty" | "rate") => {
                          const targetId = getNextMatrixFocusTarget({
                            key,
                            rowIdx: idx,
                            sizeIdx,
                            sizes,
                            rowCount: groupedDisplayLines.length,
                            fieldType,
                          });
                          if (targetId) {
                            const nextEl = document.getElementById(targetId) as HTMLInputElement | null;
                            if (nextEl && !nextEl.disabled) {
                              nextEl.focus();
                              nextEl.select?.();
                              return true;
                            }
                          }
                          return false;
                        };

                        return (
                          <td key={sz} className="p-0.5 border-r border-slate-100 dark:border-slate-800 text-center min-w-[70px] w-[70px] align-top">
                            {!isSizeAvailable && szQty > 0 ? (
                              <div
                                className="flex items-center justify-center gap-0.5 h-6 rounded bg-rose-100/90 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-mono text-xs font-bold px-1 border border-rose-300 dark:border-rose-700"
                                title={`Size '${sz}' is not configured in Item Master — click ✕ to remove stale quantity (${szQty})`}
                              >
                                <span>{szQty}</span>
                                <button
                                  type="button"
                                  aria-label={`Clear unconfigured size ${sz} quantity`}
                                  onClick={() => handleGroupSizeQtyChange(group, sz, 0)}
                                  className="text-[10px] leading-none px-0.5 rounded hover:bg-rose-200 dark:hover:bg-rose-900 cursor-pointer"
                                >
                                  ✕
                                </button>
                              </div>
                            ) : (
                              <input
                                type="number"
                                min="0"
                                id={`sw-qty-${idx}-${sz}`}
                                aria-label={`Quantity for ${art || `row ${idx + 1}`} size ${sz}`}
                                value={szQty || ""}
                                placeholder={isSizeAvailable ? "–" : "✕"}
                                disabled={!isSizeAvailable}
                                title={!isSizeAvailable ? (isColorInvalid ? `Color '${group.shade}' is not configured for ${art}` : `Size ${sz} not available for ${art} in ${group.shade}`) : `Size ${sz} Qty (Arrow keys navigate matrix)`}
                                onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                                onKeyDown={e => {
                                  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
                                    if (focusMatrixTarget(e.key, "qty")) {
                                      e.preventDefault();
                                    }
                                  }
                                }}
                                onChange={e => handleGroupSizeQtyChange(group, sz, parseInt(e.target.value, 10) || 0)}
                                className={`w-full border-none text-center h-6 font-mono font-bold text-xs outline-none ${
                                  !isSizeAvailable
                                    ? "bg-slate-100/70 dark:bg-slate-800/50 text-slate-300 dark:text-slate-600 cursor-not-allowed select-none"
                                    : szQty > 0
                                    ? "bg-transparent text-indigo-700 dark:text-indigo-300 focus:bg-indigo-50 dark:focus:bg-indigo-950/50"
                                    : "bg-transparent text-slate-300 dark:text-slate-600 focus:bg-indigo-50 dark:focus:bg-indigo-950/50"
                                }`}
                              />
                            )}
                            {isSizeAvailable && (
                              <input
                                type="number"
                                min="0"
                                tabIndex={skipCostOnTab ? -1 : undefined}
                                id={`sw-rate-${idx}-${sz}`}
                                aria-label={`Basic cost excluding GST for ${art || `row ${idx + 1}`} size ${sz}`}
                                value={szRate !== undefined && szRate > 0 ? szRate : ""}
                                placeholder={group.rate > 0 ? `₹${group.rate}` : "₹Cost"}
                                title={`Basic cost (Excl. GST) for size ${sz}`}
                                onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                                onKeyDown={e => {
                                  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
                                    if (focusMatrixTarget(e.key, "rate")) {
                                      e.preventDefault();
                                    }
                                  }
                                }}
                                onChange={e => handleGroupSizeRateChange(group, sz, parseFloat(e.target.value) || 0)}
                                className="w-full border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 text-center px-0.5 h-4 font-mono text-[10px] text-slate-600 dark:text-slate-300 outline-none focus:bg-amber-50 dark:focus:bg-amber-950/30"
                              />
                            )}
                          </td>
                        );
                      })}
                          </>
                        );
                      })()}

                      {/* Total Qty */}
                      <td className="p-2 text-center font-mono font-extrabold text-indigo-600 dark:text-indigo-300 bg-indigo-50/60 dark:bg-indigo-950/40 border-r border-slate-100 dark:border-slate-800 text-sm">
                        {group.totalQty || "–"}
                      </td>

                      {/* Rate */}
                      <td className="p-1 border-r border-slate-100 text-right">
                        <input
                          type="number"
                          id={`sw-rate-${idx}`}
                          name={`sw-rate-${idx}`}
                          aria-label={`Purchase rate for line ${idx + 1}`}
                          min="0"
                          value={group.rate || ""}
                          placeholder="0.00"
                          onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                          onChange={e => handleGroupRateChange(group, parseFloat(e.target.value) || 0)}
                          className="w-full bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800 text-slate-800 dark:text-slate-100 rounded px-2 h-7 font-mono font-bold text-xs text-right outline-none"
                        />
                      </td>

                      {/* MRP */}
                      <td className="p-1 border-r border-slate-100 text-right">
                        <input
                          type="number"
                          id={`sw-mrp-${idx}`}
                          name={`sw-mrp-${idx}`}
                          aria-label={`MRP for line ${idx + 1}`}
                          min="0"
                          value={group.provisionalMrp || ""}
                          placeholder="0.00"
                          onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                          onChange={e => {
                            const provisionalMrp = parseFloat(e.target.value) || 0;
                            setLines(prev => prev.map((line, i) =>
                              group.memberLineIndices.includes(i) ? { ...line, provisionalMrp } : line
                            ));
                          }}
                          className="w-full bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-600 focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-800 text-slate-800 dark:text-slate-100 rounded px-2 h-7 font-mono text-xs text-right outline-none"
                        />
                      </td>

                      {/* Tax % */}
                      {(() => {
                        const rowTaxMissing = isTaxRateMissing(group.taxPercent);
                        const activeTaxMissing = (hasItem || group.totalQty > 0) && rowTaxMissing;
                        return (
                          <td className={`p-1 border-r border-slate-100 text-right ${activeTaxMissing ? "bg-rose-50/80 dark:bg-rose-950/30" : ""}`}>
                            <div className="flex items-center justify-end gap-1">
                              {activeTaxMissing && (
                                <span
                                  data-testid={`sw-tax-missing-${idx}`}
                                  title="GST/Tax rate missing in Item Master — enter GST % or configure Item Master"
                                  className="shrink-0 rounded bg-rose-100 px-1 py-0.5 text-[8px] font-bold uppercase text-rose-700 dark:bg-rose-900/60 dark:text-rose-200"
                                >
                                  Missing
                                </span>
                              )}
                              <input
                                type="number"
                                id={`sw-tax-${idx}`}
                                name={`sw-tax-${idx}`}
                                aria-label={`Tax percentage for line ${idx + 1}`}
                                min="0"
                                max="28"
                                placeholder="GST%"
                                value={rowTaxMissing ? "" : group.taxPercent}
                                onFocus={() => setActiveRowIndex(group.primaryLineIndex)}
                                onKeyDown={e => {
                                  if (e.key === "Enter" && idx === groupedDisplayLines.length - 1) {
                                    e.preventDefault();
                                    appendBlankRowAndFocus();
                                  }
                                }}
                                onChange={e => {
                                  const raw = e.target.value.trim();
                                  if (raw === "") {
                                    handleGroupTaxChange(group, undefined);
                                  } else {
                                    const parsed = parseFloat(raw);
                                    handleGroupTaxChange(group, Number.isFinite(parsed) ? parsed : undefined);
                                  }
                                }}
                                className={`w-12 rounded px-1 h-6 font-mono text-xs text-right outline-none ${
                                  activeTaxMissing
                                    ? "border border-rose-400 bg-white text-rose-900 placeholder:text-rose-400 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-100"
                                    : "bg-transparent border-none text-slate-800 dark:text-slate-100"
                                }`}
                              />
                            </div>
                          </td>
                        );
                      })()}

                      {/* Amount */}
                      <td className="p-2 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-100 bg-slate-50/50 dark:bg-slate-800/40 border-r border-slate-100 dark:border-slate-800">
                        {group.netValue > 0
                          ? group.netValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                          : "–"}
                      </td>

                      {/* Actions */}
                      <td className="p-1.5 text-center">
                        {hasItem ? (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              title="Open item details and specifications"
                              onClick={e => {
                                e.stopPropagation();
                                setExpandedSpecsLineIndex(current =>
                                  current === group.primaryLineIndex ? null : group.primaryLineIndex
                                );
                              }}
                              className="px-1.5 py-1 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded"
                            >
                              Details
                            </button>
                            <button
                              type="button"
                              id={`sw-row-recommend-${idx}`}
                              title="Apply Recommended Size Ratio (Bell Curve) to this row"
                              onClick={e => {
                                e.stopPropagation();
                                handleApplyRecommendationToGroup(group, "bell");
                              }}
                              className="flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 bg-amber-50/50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-lg transition cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[12px] text-amber-600">auto_fix_high</span>
                              Ratio
                            </button>
                            <button
                              type="button"
                              title="Change item"
                              onClick={e => { e.stopPropagation(); setActiveRowIndex(group.primaryLineIndex); setShowBrowseModal(true); }}
                              className="flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg transition cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[13px]">visibility</span>
                              View
                            </button>
                            <button
                              type="button"
                              title="Delete row"
                              onClick={e => { e.stopPropagation(); handleGroupDelete(group); }}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded transition cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                          </div>
                        ) : (
                          // Empty row — no actions shown
                          <span className="text-slate-300 text-[10px]">—</span>
                        )}
                      </td>
                    </tr>
                    {expandedSpecsLineIndex === group.primaryLineIndex && (
                      <tr className="bg-slate-50 dark:bg-slate-900/70">
                        <td colSpan={sizes.length + 9} className="border-b border-slate-200 dark:border-slate-700">
                          <ArticleDetailsFields
                            value={{
                              brand: lines[group.primaryLineIndex]?.brand || "",
                              category: lines[group.primaryLineIndex]?.provisionalCategory || "",
                              hsnCode: lines[group.primaryLineIndex]?.provisionalHsnCode || "",
                              heelType: lines[group.primaryLineIndex]?.heelType || "",
                              upperMaterial: lines[group.primaryLineIndex]?.upperMaterial || "",
                              outsoleMaterial: lines[group.primaryLineIndex]?.outsoleMaterial || "",
                              imageUrl: lines[group.primaryLineIndex]?.imageUrl || "",
                            }}
                            onChange={(field, value) => {
                              const updates: Partial<SizewisePOLine> = {};
                              if (field === "brand") updates.brand = value;
                              if (field === "category") updates.provisionalCategory = value;
                              if (field === "hsnCode") updates.provisionalHsnCode = value;
                              if (field === "heelType") updates.heelType = value;
                              if (field === "upperMaterial") updates.upperMaterial = value;
                              if (field === "outsoleMaterial") updates.outsoleMaterial = value;
                              if (field === "imageUrl") updates.imageUrl = value;
                              setLines(prev => prev.map((line, i) =>
                                group.memberLineIndices.includes(i) ? { ...line, ...updates } : line
                              ));
                            }}
                            onChooseImage={() => openImageModal(group.primaryLineIndex)}
                          />
                          <label className="mx-3 mb-3 inline-flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            Delivery date
                            <input
                              type="date"
                              value={lines[group.primaryLineIndex]?.deliveryDate || ""}
                              onChange={event => handleGroupDeliveryDateChange(group, event.target.value)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900"
                            />
                          </label>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })}

                {/* Footer totals row */}
                <tr className="bg-indigo-100 dark:bg-indigo-950 border-t-2 border-indigo-300 dark:border-indigo-700 font-bold">
                  <td className="p-2 w-8 min-w-8 md:sticky md:left-0 z-20 bg-slate-200 dark:bg-slate-800 text-center text-slate-600 dark:text-slate-300 border-r border-indigo-200 dark:border-indigo-800">
                    Σ
                  </td>
                  <td className="p-2 md:sticky md:left-8 z-20 bg-indigo-100 dark:bg-indigo-950 border-r border-indigo-200 dark:border-indigo-800">
                    <button
                      type="button"
                      onClick={addBlankRow}
                      className="flex items-center gap-1 text-indigo-600 hover:text-indigo-700 font-bold text-xs whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-[14px]">add</span>
                      Add Item
                    </button>
                  </td>
                  <td className="p-2 text-right font-bold text-slate-700 dark:text-slate-200 border-r border-indigo-200 dark:border-indigo-800">
                    Total Qty
                  </td>
                  {sizes.map(sz => (
                    <td key={sz} className="p-2 text-center font-mono font-extrabold text-indigo-800 dark:text-indigo-300 border-r border-indigo-200 dark:border-indigo-800 text-sm">
                      {perSizeTotals[sz] || 0}
                    </td>
                  ))}
                  {/* Grand Total */}
                  <td className="p-2 text-center font-mono font-extrabold text-indigo-900 dark:text-indigo-200 bg-indigo-200 dark:bg-indigo-900 border-r border-indigo-300 dark:border-indigo-700 text-base">
                    {grandTotalQty}
                  </td>
                  <td colSpan={4} className="border-r border-indigo-200 dark:border-indigo-800" />
                  <td />
                </tr>
              </tbody>
            </table>
          </ScrollableGridShell>

          {/* ── Compact totals and expandable summaries ── */}
          <PoSizewiseSummaryPanels
            sizes={sizes}
            perSizeTotals={perSizeTotals}
            sizePercents={sizePercents}
            totalItems={totalItems}
            grandTotalQty={grandTotalQty}
            grossValue={grossValue}
            totalTax={totalTax}
            netOrderValue={netOrderValue}
            activeLineCount={activeLineCount}
            showSizeBreakdown={showSizeBreakdown}
            onToggleSizeBreakdown={() => setShowSizeBreakdown(value => !value)}
            ratioDisplay={getSimplifiedRatioString(sizes, perSizeTotals)}
            onApplyBatchRecommendation={handleApplyBatchRecommendation}
            onOpenAttachmentsInfo={() =>
              onNotification?.("Attachments", "Use the Attachments tab to upload documents.", "info")
            }
          />
        </div>
      )}

      {/* ── 2. IMAGES & ARTICLES TAB (VISUAL LOOKBOOK & RECOMMENDATION) ──── */}
      {activeTab === "visual" && (
        <div
          id="sw-visual-lookbook-dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!batchUploadState.isDragging) {
              setBatchUploadState(prev => ({ ...prev, isDragging: true }));
            }
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.currentTarget.contains(e.relatedTarget as Node)) return;
            setBatchUploadState(prev => ({ ...prev, isDragging: false }));
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setBatchUploadState(prev => ({ ...prev, isDragging: false }));
            if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
              handleProcessBatchFiles(e.dataTransfer.files);
            }
          }}
          className="relative flex flex-col flex-1 min-h-0 bg-slate-50/50 dark:bg-slate-900/50"
        >
          {/* Frosted Drag-and-Drop Overlay */}
          {batchUploadState.isDragging && (
            <div className="absolute inset-0 z-50 bg-indigo-900/50 backdrop-blur-xs border-4 border-dashed border-indigo-400 flex flex-col items-center justify-center p-6 text-white pointer-events-none animate-in fade-in duration-150">
              <div className="p-4 bg-white/20 rounded-2xl mb-3 shadow-lg">
                <span className="material-symbols-outlined text-[48px] text-white">cloud_upload</span>
              </div>
              <h3 className="text-xl font-black tracking-wide">Drop Article Photos Here</h3>
              <p className="text-xs text-indigo-100 max-w-md text-center mt-1">
                Batch auto-match filenames to Article # and Colorway with instant SPIF WebP compression
              </p>
            </div>
          )}
          {/* Visual Tab Header & View Toggles */}
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div>
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span className="material-symbols-outlined text-indigo-600 text-[18px]">photo_library</span>
                <span>Product Images & Articles</span>
                <span className="text-[10px] text-slate-400 font-normal normal-case">
                  Visual lookbook and size-wise assortment of all items in this Purchase Order
                </span>
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                <button
                  type="button"
                  id="sw-visual-view-card-btn"
                  onClick={() => setVisualViewMode("card")}
                  className={`flex items-center gap-1 px-3 py-1 rounded-md font-bold transition ${
                    visualViewMode === "card"
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">grid_view</span>
                  Card View
                </button>
                <button
                  type="button"
                  id="sw-visual-view-table-btn"
                  onClick={() => setVisualViewMode("table")}
                  className={`flex items-center gap-1 px-3 py-1 rounded-md font-bold transition ${
                    visualViewMode === "table"
                      ? "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]">table_rows</span>
                  Table View
                </button>
              </div>
            </div>
          </div>

          {/* Action Strip */}
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-2 flex flex-wrap items-center gap-2 shrink-0">
            {/* Search Bar */}
            <div className="relative flex items-center min-w-[240px]">
              <span className="material-symbols-outlined absolute left-2.5 text-slate-400 text-[15px]">search</span>
              <input
                type="text"
                value={visualSearch}
                onChange={e => setVisualSearch(e.target.value)}
                placeholder="Search Item (F2) / Scan Barcode"
                className="w-full pl-8 pr-7 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg text-xs outline-none focus:border-indigo-500 shadow-2xs"
              />
              {visualSearch && (
                <button type="button" onClick={() => setVisualSearch("")} className="absolute right-2 text-slate-400 hover:text-slate-600 text-sm">×</button>
              )}
            </div>

            {/* Add Item */}
            <button
              type="button"
              onClick={addBlankRow}
              className="flex items-center gap-1 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-2xs"
            >
              <span className="material-symbols-outlined text-[16px] text-indigo-500">add</span>
              Add Item
            </button>

            {/* Global Grid Import */}
            <button
              type="button"
              onClick={() => {
                setInitialImportText(undefined);
                setIsGlobalImportOpen(true);
              }}
              className="flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-2xs cursor-pointer"
              title="Universal Grid Import (Excel Paste, CSV, PDT, Barcode Scanner)"
            >
              <span className="material-symbols-outlined text-[16px] text-emerald-600">table_view</span>
              Global Import
            </button>

            {/* Add / Bind Multiple Images */}
            <input
              ref={batchFileInputRef}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleProcessBatchFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />
            <button
              type="button"
              id="sw-batch-upload-btn"
              onClick={() => {
                if (batchUploadState.items.length > 0) {
                  setBatchUploadState(prev => ({ ...prev, isOpen: true }));
                } else {
                  batchFileInputRef.current?.click();
                }
              }}
              className="flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-2xs"
              title="Upload multiple sample photos with automatic filename matching"
            >
              <span className="material-symbols-outlined text-[16px] text-emerald-600">add_photo_alternate</span>
              Add Multiple Images
              {batchUploadState.items.length > 0 && (
                <span className="ml-1 px-1.5 py-0.2 bg-emerald-100 text-emerald-800 text-[10px] font-black rounded-full">
                  {batchUploadState.items.length}
                </span>
              )}
            </button>

            {/* Bulk Recommend Assortment */}
            <div className="relative">
              <button
                type="button"
                id="sw-bulk-recommend-btn"
                onClick={() => setBatchRecommendOpen(!batchRecommendOpen)}
                className="flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 font-bold px-3 py-1.5 rounded-lg text-xs transition shadow-2xs"
              >
                <span className="material-symbols-outlined text-[16px] text-amber-500">auto_fix_high</span>
                Bulk Recommend
                <span className="material-symbols-outlined text-[14px]">expand_more</span>
              </button>

              {batchRecommendOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-56 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl py-1.5 z-40 text-xs animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-1 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    Select Curve Distribution
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApplyBatchRecommendation("bell")}
                    className="w-full text-left px-3 py-2 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-2 font-medium transition"
                  >
                    <span>🔔 Bell Curve (Standard Retail)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyBatchRecommendation("core")}
                    className="w-full text-left px-3 py-2 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-2 font-medium transition"
                  >
                    <span>🎯 Core Sizes (Mid-heavy)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyBatchRecommendation("uniform")}
                    className="w-full text-left px-3 py-2 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-2 font-medium transition"
                  >
                    <span>⚖️ Uniform (Equal per size)</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Visual Items Area */}
          <div className="flex-1 overflow-auto p-4">
            {lines.filter(l => Boolean(l.itemCode)).length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 px-6 text-center select-none bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xs">
                <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800 flex items-center justify-center mb-4 shadow-sm">
                  <span className="material-symbols-outlined text-indigo-500 text-[36px]">photo_library</span>
                </div>
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-1">No visual items in this Purchase Order</h3>
                <p className="text-xs text-slate-400 mb-5 max-w-sm">
                  Add product items and attach article photos to view them in the visual lookbook and apply size ratios.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addBlankRow}
                    className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2 rounded-lg text-xs transition shadow-sm"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    Add Item
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveRowIndex(0);
                      f2Dispatcher.openLookup("variant", f2Adapter);
                    }}
                    className="flex items-center gap-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-bold px-4 py-2 rounded-lg text-xs transition shadow-sm"
                  >
                    <span className="material-symbols-outlined text-[16px] text-indigo-500">manage_search</span>
                    F2 / Scan
                  </button>
                </div>
              </div>
            ) : visualViewMode === "card" ? (
              /* ── Card View ── */
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {groupedDisplayLines.map((group, groupIdx) => {
                  if (!group.itemCode) return null;
                  if (
                    visualSearch &&
                    !group.product.toLowerCase().includes(visualSearch.toLowerCase()) &&
                    !group.itemCode.toLowerCase().includes(visualSearch.toLowerCase()) &&
                    !(group.articleNo && group.articleNo.toLowerCase().includes(visualSearch.toLowerCase())) &&
                    !(group.shade && group.shade.toLowerCase().includes(visualSearch.toLowerCase())) &&
                    !(group.barcode && group.barcode.toLowerCase().includes(visualSearch.toLowerCase()))
                  ) {
                    return null;
                  }

                  const imgUrl = resolveLineImage(group, articleImageMap);

                  return (
                    <div
                      key={`sw-visual-card-${group.primaryLineIndex}`}
                      className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs hover:shadow-md transition overflow-hidden flex flex-col justify-between"
                    >
                      {/* Card Content Top */}
                      <div className="p-4">
                        {/* Header Specs */}
                        <div className="flex items-start justify-between gap-2 mb-3">
                          <div>
                            <div className="text-[10px] text-slate-400 font-mono">Item Code</div>
                            <div className="font-mono font-black text-indigo-900 dark:text-indigo-300 text-sm">{group.itemCode}</div>
                            <h4 className="font-bold text-slate-800 dark:text-slate-100 text-sm mt-0.5 leading-tight">{group.product}</h4>
                            
                            {/* Color & Specification Pills */}
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                                <span
                                  className="w-2.5 h-2.5 rounded-full inline-block border border-amber-400 shadow-2xs shrink-0"
                                  style={{ backgroundColor: getShadeHex(group.shade) }}
                                />
                                <span>Color:</span>
                                <span className="font-extrabold uppercase">{group.shade || "Standard"}</span>
                              </span>
                              {group.brand && (
                                <span className="text-[10px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600 font-medium">
                                  Brand: {group.brand}
                                </span>
                              )}
                              {group.style && (
                                <span className="text-[10px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-700 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-600 font-medium">
                                  Style: {group.style}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <span className="font-mono text-indigo-700 dark:text-indigo-300 font-bold uppercase text-[9px] bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800 px-2 py-0.5 rounded">
                              {group.unit || "PAIR"}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleGroupDelete(group)}
                              title="Delete Item"
                              className="text-slate-400 hover:text-rose-600 transition p-1"
                            >
                              <span className="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                          </div>
                        </div>

                        {/* Card Body: Image Column (Left) + Size Matrix Column (Right) */}
                        <div className="flex flex-col md:flex-row gap-4">
                          {/* Left Column: Image & Article Badge & Color Swatches */}
                          <div className="w-full md:w-44 shrink-0 flex flex-col items-center">
                            <div
                              onClick={() => imgUrl ? setZoomLightboxUrl(imgUrl) : openImageModal(group.primaryLineIndex)}
                              className="w-full h-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 relative group cursor-pointer overflow-hidden flex items-center justify-center shadow-inner"
                            >
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt={group.product}
                                  className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                                />
                              ) : (
                                <div className="text-center p-3">
                                  <span className="material-symbols-outlined text-slate-300 text-[36px]">add_a_photo</span>
                                  <p className="text-[10px] text-slate-400 mt-1 font-medium">Add Article Image</p>
                                </div>
                              )}

                              {/* Hover Overlay */}
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openImageModal(group.primaryLineIndex);
                                  }}
                                  className="bg-white/90 hover:bg-white text-slate-900 rounded-lg p-1.5 shadow-sm text-[11px] font-bold flex items-center gap-1"
                                >
                                  <span className="material-symbols-outlined text-[14px]">photo_camera</span>
                                  Change
                                </button>
                                {imgUrl && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setZoomLightboxUrl(imgUrl);
                                    }}
                                    className="bg-white/90 hover:bg-white text-slate-900 rounded-lg p-1.5 shadow-sm text-[11px] font-bold"
                                  >
                                    <span className="material-symbols-outlined text-[14px]">zoom_in</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Article & Color Badges */}
                            <div className="mt-2 w-full flex flex-col gap-1.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <span className="py-0.5 px-1.5 bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 truncate max-w-[90px]" title={group.articleNo || group.itemCode}>
                                  Art: {group.articleNo || group.itemCode}
                                </span>
                                <span className="py-0.5 px-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded text-[10px] font-bold text-amber-900 dark:text-amber-200 truncate flex items-center gap-1 max-w-[90px]" title={group.shade || "Standard"}>
                                  <span className="w-2 h-2 rounded-full inline-block shrink-0" style={{ backgroundColor: getShadeHex(group.shade) }} />
                                  {group.shade || "Std"}
                                </span>
                              </div>
                              {renderGroupGs1Pill(group, true)}

                              {/* Quick Color Input / Selector */}
                              {(() => {
                                const cardArt = group.articleNo || group.style;
                                const { configuredColors, hasConfiguredColors, isColorInvalid } =
                                  resolveGroupMatrixAvailability(cardArt, group.shade);
                                const allowedSwatches = strictItemMasterOnly && hasConfiguredColors
                                  ? COLOR_SWATCHES.filter(sw => configuredColors.some(c => c.toUpperCase() === sw.name.toUpperCase()))
                                  : COLOR_SWATCHES;
                                return (
                                  <>
                                    <div className="flex items-center gap-1 px-0.5">
                                      <span className="text-[9px] text-slate-400 font-bold uppercase shrink-0">Color:</span>
                                      {strictItemMasterOnly && hasConfiguredColors ? (
                                        <select
                                          value={(group.shade || "").trim()}
                                          onChange={e => handleGroupColorChange(group, e.target.value)}
                                          className={`w-full py-0.5 px-1.5 text-[10px] font-bold border rounded outline-none text-center ${
                                            isColorInvalid
                                              ? "border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"
                                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:border-indigo-500"
                                          }`}
                                          title="Select configured Color / Shade"
                                        >
                                          <option value="">Select Color...</option>
                                          {isColorInvalid && (
                                            <option value={(group.shade || "").trim()}>{(group.shade || "").trim()} (Not in Item Master)</option>
                                          )}
                                          {configuredColors.map(col => (
                                            <option key={col} value={col}>{col}</option>
                                          ))}
                                        </select>
                                      ) : (
                                        <input
                                          type="text"
                                          value={group.shade || ""}
                                          placeholder="e.g. Tan, Black"
                                          onChange={e => handleGroupColorChange(group, e.target.value)}
                                          className="w-full py-0.5 px-1.5 text-[10px] font-bold border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 text-center"
                                          title="Directly edit Color / Shade"
                                        />
                                      )}
                                    </div>

                                    {/* Swatches Row */}
                                    {allowedSwatches.length > 0 && (
                                      <div className="flex items-center justify-center gap-1 pt-0.5">
                                        {allowedSwatches.map((sw, swIdx) => (
                                          <button
                                            key={swIdx}
                                            type="button"
                                            title={`Set Color to ${sw.name}`}
                                            onClick={() => handleGroupColorChange(group, sw.name)}
                                            className={`w-3.5 h-3.5 rounded-full border border-slate-300 shadow-2xs hover:scale-125 transition ${
                                              (group.shade || "").toLowerCase() === sw.name.toLowerCase() ? "ring-2 ring-indigo-600 ring-offset-1 scale-110" : ""
                                            }`}
                                            style={{ backgroundColor: sw.hex }}
                                          />
                                        ))}
                                      </div>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>

                          {/* Right Column: Size Matrix Table & Financials */}
                          <div className="flex-1 flex flex-col justify-between min-w-0">
                            {/* Embedded Size Matrix Table */}
                            <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-lg">
                              <table className="w-full text-xs text-center border-collapse">
                                <thead>
                                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 font-bold text-[10px]">
                                    <th className="py-1 px-1.5 text-left border-r border-slate-200 dark:border-slate-700 w-12">Size</th>
                                    {sizes.map(sz => (
                                      <th key={sz} className="py-1 px-1 border-r border-slate-200 dark:border-slate-700 font-mono text-indigo-900 dark:text-indigo-300">
                                        {sz}
                                      </th>
                                    ))}
                                    <th className="py-1 px-1.5 font-bold text-slate-700 dark:text-slate-200 bg-indigo-50/50 dark:bg-indigo-950/40">Total</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr>
                                    <td className="py-1 px-1.5 text-left font-bold text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-700 text-[10px]">
                                      Qty
                                    </td>
                                    {sizes.map(sz => {
                                      const cardAvail = resolveGroupMatrixAvailability(group.articleNo || group.style, group.shade).checkSizeAvailable(sz);
                                      return (
                                        <td key={sz} className="p-0.5 border-r border-slate-200 dark:border-slate-700">
                                          <input
                                            type="number"
                                            min="0"
                                            disabled={!cardAvail}
                                            value={cardAvail ? (group.sizeQuantities[sz] ?? 0) : 0}
                                            onChange={e => {
                                              const v = Math.max(0, parseInt(e.target.value) || 0);
                                              handleGroupSizeQtyChange(group, sz, v);
                                            }}
                                            className={`w-9 h-6 text-center font-mono font-bold border rounded text-xs outline-none ${
                                              !cardAvail
                                                ? "bg-slate-100 dark:bg-slate-800/50 text-slate-300 dark:text-slate-600 border-slate-200 dark:border-slate-700 cursor-not-allowed"
                                                : "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 focus:border-indigo-500 focus:bg-indigo-50/20 dark:focus:bg-indigo-950/30"
                                            }`}
                                          />
                                        </td>
                                      );
                                    })}
                                    <td className="py-1 px-1.5 font-mono font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50/50 dark:bg-indigo-950/40">
                                      {group.totalQty}
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>

                            {/* "Or Recommend" Assortment Button & Financials */}
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                              <div className="relative">
                                <button
                                  type="button"
                                  onClick={() => setCardAssortmentOpen(cardAssortmentOpen === groupIdx ? null : groupIdx)}
                                  className="flex items-center gap-1 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 px-2.5 py-1 rounded-lg text-[11px] font-bold transition shadow-2xs"
                                >
                                  <span className="material-symbols-outlined text-[14px] text-amber-600">auto_fix_high</span>
                                  Recommend Ratio
                                  <span className="material-symbols-outlined text-[13px]">expand_more</span>
                                </button>

                                {cardAssortmentOpen === groupIdx && (
                                  <div className="absolute left-0 bottom-full mb-1 w-48 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl py-1 z-30 text-xs animate-in fade-in zoom-in-95 duration-100">
                                    <button
                                      type="button"
                                      onClick={() => handleApplyRecommendationToGroup(group, "bell")}
                                      className="w-full text-left px-3 py-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-2 font-medium"
                                    >
                                      <span>🔔 Bell Curve (Gaussian)</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleApplyRecommendationToGroup(group, "core")}
                                      className="w-full text-left px-3 py-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-2 font-medium"
                                    >
                                      <span>🎯 Core Sizes (Mid-heavy)</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleApplyRecommendationToGroup(group, "uniform")}
                                      className="w-full text-left px-3 py-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-2 font-medium"
                                    >
                                      <span>⚖️ Uniform (Equal per size)</span>
                                    </button>
                                  </div>
                                )}
                              </div>

                              <div className="text-right">
                                <div className="text-[10px] text-slate-400">
                                  Rate: <span className="font-mono text-slate-700 font-bold">₹{group.rate.toFixed(2)}</span>
                                </div>
                                <div className="text-xs font-mono font-black text-indigo-950 dark:text-indigo-200">
                                  Net Value: ₹{group.netValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* ── Table View ── */
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-[11px]">
                      <th className="p-2 text-center w-8">#</th>
                      <th className="p-2 text-center w-12">Photo</th>
                      <th className="p-2">Item Code</th>
                      <th className="p-2">Article No</th>
                      <th className="p-2 w-28">Color / Shade</th>
                      {sizes.map(sz => (
                        <th key={sz} className="p-2 text-center font-mono text-indigo-900 w-12">
                          {sz}
                        </th>
                      ))}
                      <th className="p-2 text-center font-bold bg-indigo-50/50 dark:bg-indigo-950/40 text-slate-700 dark:text-slate-200 w-16">Total Qty</th>
                      <th className="p-2 text-right w-20">Rate (₹)</th>
                      <th className="p-2 text-right w-24">Net Value (₹)</th>
                      <th className="p-2 text-center w-12">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {groupedDisplayLines.map((group, idx) => {
                      if (!group.itemCode) return null;
                      const imgUrl = resolveLineImage(group, articleImageMap);
                      return (
                        <tr key={`sw-visual-row-${group.primaryLineIndex}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-700/50 transition">
                          <td className="p-2 text-center text-slate-400 font-mono">{idx + 1}</td>
                          <td className="p-1 text-center">
                            <button
                              type="button"
                              onClick={() => openImageModal(group.primaryLineIndex)}
                              className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center mx-auto overflow-hidden hover:border-indigo-500 shadow-2xs"
                            >
                              {imgUrl ? (
                                <img
                                  src={imgUrl}
                                  alt={group.itemCode}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    e.currentTarget.src = imageNotAvailablePlaceholder;
                                    e.currentTarget.onerror = null;
                                  }}
                                />
                              ) : (
                                <span className="material-symbols-outlined text-slate-400 text-[18px]">add_photo_alternate</span>
                              )}
                            </button>
                          </td>
                          <td className="p-2 font-mono font-bold text-indigo-900 dark:text-indigo-300">{group.itemCode}</td>
                          <td className="p-2 font-mono font-semibold text-slate-700 dark:text-slate-300">{group.articleNo || group.itemCode}</td>
                          <td className="p-2 whitespace-nowrap">
                            {(() => {
                              const tblAvail = resolveGroupMatrixAvailability(group.articleNo || group.itemCode, group.shade);
                              return (
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className="w-3 h-3 rounded-full inline-block border border-slate-300 shadow-2xs shrink-0"
                                    style={{ backgroundColor: getShadeHex(group.shade) }}
                                  />
                                  {strictItemMasterOnly && tblAvail.hasConfiguredColors ? (
                                    <select
                                      value={(group.shade || "").trim()}
                                      onChange={e => handleGroupColorChange(group, e.target.value)}
                                      className={`w-24 px-1 py-0.5 border rounded text-xs font-bold outline-none ${
                                        tblAvail.isColorInvalid
                                          ? "border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300"
                                          : "border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:border-indigo-500 bg-white dark:bg-slate-900"
                                      }`}
                                      title="Select configured Color"
                                    >
                                      <option value="">Select Color...</option>
                                      {tblAvail.isColorInvalid && (
                                        <option value={(group.shade || "").trim()}>{(group.shade || "").trim()} (Not in Item Master)</option>
                                      )}
                                      {tblAvail.configuredColors.map(col => (
                                        <option key={col} value={col}>{col}</option>
                                      ))}
                                    </select>
                                  ) : (
                                    <input
                                      type="text"
                                      value={group.shade || ""}
                                      placeholder="Color"
                                      onChange={e => handleGroupColorChange(group, e.target.value)}
                                      className="w-20 px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 bg-white dark:bg-slate-900"
                                      title="Edit Color"
                                    />
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          {sizes.map(sz => {
                            const tblSizeAvail = resolveGroupMatrixAvailability(group.articleNo || group.itemCode, group.shade).checkSizeAvailable(sz);
                            return (
                              <td key={sz} className="p-1 text-center">
                                <input
                                  type="number"
                                  min="0"
                                  disabled={!tblSizeAvail}
                                  value={tblSizeAvail ? (group.sizeQuantities[sz] ?? 0) : 0}
                                  onChange={e => {
                                    const v = Math.max(0, parseInt(e.target.value) || 0);
                                    handleGroupSizeQtyChange(group, sz, v);
                                  }}
                                  className={`w-10 h-6 text-center font-mono font-bold border rounded text-xs outline-none ${
                                    !tblSizeAvail
                                      ? "bg-slate-100 dark:bg-slate-800/50 text-slate-300 dark:text-slate-600 border-slate-200 dark:border-slate-700 cursor-not-allowed"
                                      : "bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 focus:border-indigo-500"
                                  }`}
                                />
                              </td>
                            );
                          })}
                          <td className="p-2 text-center font-mono font-black text-indigo-700 dark:text-indigo-300 bg-indigo-50/50 dark:bg-indigo-950/40">
                            {group.totalQty}
                          </td>
                          <td className="p-2 text-right font-mono font-bold text-slate-700 dark:text-slate-200">
                            {group.rate.toFixed(2)}
                          </td>
                          <td className="p-2 text-right font-mono font-black text-indigo-950 dark:text-indigo-200">
                            ₹{group.netValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleGroupDelete(group)}
                              className="text-slate-400 hover:text-rose-600 p-1 transition"
                            >
                              <span className="material-symbols-outlined text-[16px]">delete</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Bottom Summary Bar for Visual View */}
          <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-4 py-3 shrink-0 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-400">
              <span className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-indigo-600">bar_chart</span>
                All Items Summary (Images View)
              </span>
              <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
              <span>Total Items: <strong className="text-slate-800 dark:text-slate-100">{totalItems}</strong></span>
              <span>Total Qty: <strong className="text-slate-800 dark:text-slate-100 font-mono">{grandTotalQty}</strong></span>
              <span>Gross: <strong className="text-slate-800 dark:text-slate-100 font-mono">₹{grossValue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
              <span>Tax: <strong className="text-slate-800 dark:text-slate-100 font-mono">₹{totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
              <span>Net PO Value: <strong className="text-indigo-700 dark:text-indigo-300 font-black text-sm font-mono">₹{netOrderValue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong></span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleSavePO("draft")}
                className="px-3.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-transparent dark:border-slate-700 text-xs font-bold rounded-lg transition"
              >
                Save Draft
              </button>
              <button
                type="button"
                onClick={() => handleSavePO("confirm")}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition"
              >
                <span className="material-symbols-outlined text-[16px]">check_circle</span>
                Save & confirm order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 3. DELIVERY & TAX TAB ─────────────────────────────────────────── */}
      {activeTab === "delivery" && (
        <section className="px-6 py-5 max-w-2xl space-y-4 text-xs overflow-y-auto flex-1">
          <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs space-y-3">
            <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm mb-2">Delivery Details</h3>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Receiving warehouse</label>
              {availableWarehouses.length > 0 ? (
                <select
                  value={header.warehouseId || ""}
                  onChange={e => {
                    const selId = e.target.value;
                    const wh = availableWarehouses.find(w => w.id === selId);
                    setHeader(h => ({
                      ...h,
                      warehouseId: selId,
                      deliveryLocation: wh ? `${wh.code} - ${wh.name}` : selId,
                    }));
                  }}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 font-medium"
                >
                  {availableWarehouses.map(w => (
                    <option key={w.id} value={w.id}>
                      [{w.code}] {w.name} {w.is_central_godown ? "⭐" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={header.deliveryLocation}
                  onChange={e => setHeader(h => ({ ...h, deliveryLocation: e.target.value }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-500 mb-1">Common Tax %</label>
                <input
                  type="number"
                  min="0"
                  value={header.commonTaxPercent}
                  onChange={e => {
                    const v = parseFloat(e.target.value) || 0;
                    setHeader(h => ({ ...h, commonTaxPercent: v }));
                    setLines(prev => prev.map(l => ({ ...l, taxPercent: v })));
                  }}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono font-bold outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Freight Amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={header.freightAmount}
                  onChange={e => setHeader(h => ({ ...h, freightAmount: parseFloat(e.target.value) || 0 }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono font-bold outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Other Charges (₹)</label>
              <input
                type="number"
                min="0"
                value={header.otherCharges}
                onChange={e => setHeader(h => ({ ...h, otherCharges: parseFloat(e.target.value) || 0 }))}
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-mono font-bold outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </section>
      )}

      {/* ── 4. OTHER DETAILS TAB ──────────────────────────────────────────── */}
      {activeTab === "other" && (
        <section className="px-6 py-5 max-w-2xl space-y-4 text-xs overflow-y-auto flex-1">
          <div className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs space-y-3">
            <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm mb-2">Commercial Terms</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-500 mb-1">Payment Terms</label>
                <select
                  id="sw-payment-terms-select"
                  value={header.paymentTerms}
                  onChange={e => setHeader(h => ({ ...h, paymentTerms: e.target.value }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-medium outline-none focus:border-indigo-500"
                >
                  <option>Immediate</option>
                  <option>15 Days</option>
                  <option>30 Days</option>
                  <option>45 Days</option>
                  <option>60 Days</option>
                  <option>90 Days</option>
                  <option>120 Days</option>
                  <option>Cash on Delivery</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Freight Terms</label>
                <input
                  id="sw-freight-terms-input"
                  type="text"
                  value={header.freightCharges}
                  onChange={e => setHeader(h => ({ ...h, freightCharges: e.target.value }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Currency</label>
                <select
                  id="sw-currency-select"
                  value={header.currency}
                  onChange={e => setHeader(h => ({ ...h, currency: e.target.value }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-medium outline-none focus:border-indigo-500"
                >
                  <option value="INR - Indian Rupee">INR - Indian Rupee</option>
                  <option value="USD - US Dollar">USD - Dollar</option>
                  <option value="EUR - Euro">EUR - Euro</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Supplier Reference</label>
                <input
                  id="sw-supplier-ref-input"
                  type="text"
                  value={header.supplierReference}
                  onChange={e => setHeader(h => ({ ...h, supplierReference: e.target.value }))}
                  placeholder="Supplier PO / Quotation No."
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Buyer</label>
                <input
                  id="sw-buyer-input"
                  type="text"
                  value={header.buyer}
                  onChange={e => setHeader(h => ({ ...h, buyer: e.target.value }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Department</label>
                <input
                  id="sw-department-input"
                  type="text"
                  value={header.department}
                  onChange={e => setHeader(h => ({ ...h, department: e.target.value }))}
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 h-8 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-500 mb-1">Special Instructions</label>
              <textarea
                id="sw-special-instructions-input"
                rows={3}
                value={header.specialInstructions}
                onChange={e => setHeader(h => ({ ...h, specialInstructions: e.target.value }))}
                placeholder="Add special instructions for the supplier…"
                className="w-full border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 resize-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-medium text-slate-500 mb-1">Remarks</label>
                <textarea
                  rows={3}
                  value={header.remarks}
                  onChange={e => setHeader(h => ({ ...h, remarks: e.target.value }))}
                  placeholder="Add remarks for supplier"
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500 resize-none"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-500 mb-1">Internal Notes (Not Printed)</label>
                <textarea
                  rows={3}
                  value={header.internalNotes}
                  onChange={e => setHeader(h => ({ ...h, internalNotes: e.target.value }))}
                  placeholder="Internal notes visible only to staff"
                  className="w-full border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 outline-none focus:border-indigo-500 resize-none italic"
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ── 409 Duplicate Banner ────────────────────────────────────────── */}
      {duplicateOrderNo && (
        <aside className="mx-5 mb-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-4 py-2 rounded-xl flex items-center gap-3 text-xs shrink-0">
          <span className="material-symbols-outlined text-amber-600 text-[18px]">warning</span>
          <span className="text-amber-900 dark:text-amber-200 font-medium">
            Purchase Order <strong>{duplicateOrderNo}</strong> already exists.
          </span>
          {suggestedOrderNo && (
            <button
              type="button"
              onClick={() => {
                if (suggestedOrderNo.includes("/")) {
                  setHeader(h => ({ ...h, orderNumber: suggestedOrderNo }));
                } else if (suggestedOrderNo.includes("-")) {
                  const lastDash = suggestedOrderNo.lastIndexOf("-");
                  const pfx = suggestedOrderNo.slice(0, lastDash);
                  const num = suggestedOrderNo.slice(lastDash + 1);
                  setHeader(h => ({ ...h, prefix: pfx || h.prefix, orderNumber: num }));
                } else {
                  setHeader(h => ({ ...h, orderNumber: suggestedOrderNo }));
                }
                setDuplicateOrderNo(null);
                setSuggestedOrderNo(null);
              }}
              className="ml-2 bg-blue-600 text-white font-bold px-3 py-1 rounded text-xs hover:bg-blue-700 transition"
            >
              Use {suggestedOrderNo}
            </button>
          )}
          <button
            type="button"
            onClick={() => { setDuplicateOrderNo(null); setSuggestedOrderNo(null); }}
            className="ml-auto text-amber-700 hover:text-amber-900 font-bold text-sm"
          >
            ×
          </button>
        </aside>
      )}

      {/* ── Post-save Modal ─────────────────────────────────────────────── */}
      {savedOrderNo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-[480px] max-w-full p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                <span className="material-symbols-outlined text-[28px]">check_circle</span>
              </div>
              <div>
                <h2 className="font-bold text-slate-800 dark:text-slate-100 text-base">Purchase Order Saved</h2>
                <p className="text-xs text-slate-500 font-mono mt-0.5">{savedOrderNo} committed successfully.</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { icon: "add_circle", label: "Create Another", color: "blue", action: () => { setSavedOrderNo(null); setLines([]); } },
                { icon: "local_shipping", label: "Receive GRN", color: "emerald", action: () => { setSavedOrderNo(null); onNavigateTab?.("grn-studio"); } },
                { icon: "print", label: "Print PO", color: "amber", action: () => { setSavedOrderNo(null); setShowPrintPreview(true); } },
              ].map(btn => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={btn.action}
                  className={`flex flex-col items-center justify-center gap-1.5 bg-${btn.color}-50 hover:bg-${btn.color}-100 border border-${btn.color}-200 rounded-xl py-3 px-2 font-bold text-xs text-${btn.color}-700 transition`}
                >
                  <span className="material-symbols-outlined text-[22px]">{btn.icon}</span>
                  {btn.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              id="sw-post-save-dismiss-btn"
              onClick={() => setSavedOrderNo(null)}
              className="text-xs text-slate-400 hover:text-slate-600 underline self-center cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* ── Action Footer ───────────────────────────────────────────────── */}
      <footer className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-6 py-2.5 flex items-center justify-between shrink-0 shadow-lg sticky bottom-0 z-20 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-lg px-4 py-1.5 font-bold transition shadow-2xs"
          >
            Cancel
          </button>
          <span className="text-slate-300">|</span>
          <span className="text-slate-500 font-mono">
            {selectedSupplier ? selectedSupplier.name : "No supplier"} ·
            {activeLineCount} item{activeLineCount !== 1 ? "s" : ""} ·
            {grandTotalQty} units
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            id="sw-save-draft-btn"
            disabled={saving}
            onClick={() => handleSavePO("draft")}
            className="bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-lg px-4 py-1.5 font-bold transition shadow-2xs disabled:opacity-50 cursor-pointer"
          >
            {saving ? "Saving…" : (editingOrderId ? "Update Draft" : "Save Draft")}
          </button>
          <button
            type="button"
            id="sw-save-confirm-btn"
            disabled={saving}
            onClick={() => handleSavePO("confirm")}
            className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-5 py-1.5 font-bold transition shadow-xs disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">check_circle</span>
            {editingOrderId ? "Update & confirm order" : "Save & confirm order"}
          </button>
        </div>
      </footer>

      {/* ── Product Browse Modal ─────────────────────────────────────────── */}
      <ArticleMappingReviewDialog
        isOpen={Boolean(articleMappingTarget)}
        initialValue={articleMappingTarget?.initialValue || {
          articleNo: "",
          productName: "",
          category: "",
          brand: "",
          hsnCode: "",
          gstRate: "",
          unit: "Pcs",
          rate: "",
          mrp: "",
          color: "",
          heelType: "",
          upperMaterial: "",
          outsoleMaterial: "",
          imageUrl: "",
        }}
        options={articleMappingOptions}
        strictItemMasterOnly={strictItemMasterOnly}
        onClose={() => setArticleMappingTarget(null)}
        onApply={applyArticleMapping}
      />
      <PurchBrowseDlg
        products={products}
        isOpen={showBrowseModal}
        onClose={() => setShowBrowseModal(false)}
        onSelectProduct={handleSelectProduct}
        vendorId={header.supplierId || undefined}
        transactionDate={header.orderDate || undefined}
      />

      {showCreateProductDrawer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40" onMouseDown={() => setShowCreateProductDrawer(false)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="New article details"
            className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-2xl dark:bg-slate-900"
            onMouseDown={event => event.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {strictItemMasterOnly ? "Select Item Master Article" : "Select or Add Article"}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {strictItemMasterOnly
                    ? "Search and link an existing Item Master item. Creating new items inside a PO is disabled."
                    : "Existing catalog items link now. New articles stay provisional until PO approval."}
                </p>
              </div>
              <button type="button" onClick={() => setShowCreateProductDrawer(false)} aria-label="Close article details">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              Search Item Master
              <input
                aria-label="Search existing articles"
                value={articleLookupQuery}
                onChange={event => setArticleLookupQuery(event.target.value)}
                placeholder="Article, SKU, barcode, or product name"
                className="rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </label>
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto">
              {articleLookupResults.map(product => {
                const dimensions = extractProductDimensions(product);
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleSelectCatalogArticle(product)}
                    className="w-full rounded border border-slate-200 px-3 py-2 text-left hover:border-indigo-400 hover:bg-indigo-50 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                      {dimensions.article} · {product.code}
                    </span>
                    <span className="block truncate text-xs text-slate-600 dark:text-slate-300">
                      {product.name}
                    </span>
                    <span className="block text-[10px] text-slate-500">
                      {[product.brand, dimensions.color, dimensions.size].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                );
              })}
              {articleLookupQuery.trim() && articleLookupResults.length === 0 && (
                <p className="rounded bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800">
                  No matching Item Master article. You can add it provisionally to this PO.
                </p>
              )}
              {!articleLookupQuery.trim() && (
                <p className="px-1 py-2 text-xs text-slate-500">
                  Search by article number, SKU, barcode, or product name.
                </p>
              )}
            </div>
            {articleDrawerMode === "catalog" ? (
              strictItemMasterOnly ? (
                <div className="mt-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  Strict Item Master mode is active: add new articles, colors, or sizes in Item Master first. Inline PO item creation is disabled.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setArticleDrawerMode("new")}
                  className="mt-4 w-full rounded border border-indigo-300 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/30"
                >
                  Add new provisional article
                </button>
              )
            ) : (
              <>
                <div className="mt-4 mb-3 flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">New Article</h3>
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                      Pending Master Approval · saved only on this PO until approval
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setArticleDrawerMode("catalog")}
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                  >
                    Back
                  </button>
                </div>
                <p className="mb-3 text-[11px] text-slate-500 dark:text-slate-400">
                  Search/select a known value in each field, or type a new one. New values are saved only with this PO.
                </p>
                {provisionalArticleExists && (
                  <p className="mb-3 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    This article already exists in Item Master. Select the catalog result above instead of adding a duplicate.
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <ArticleProfileControls
                    value={{
                      product_name: provisionalArticleDraft.productName || null,
                      category: provisionalArticleDraft.category || null,
                      brand: provisionalArticleDraft.brand || null,
                      hsn_code: provisionalArticleDraft.hsnCode || null,
                      gst_rate: provisionalArticleDraft.gstRate ? Number(provisionalArticleDraft.gstRate) : null,
                      uom: provisionalArticleDraft.uom || null,
                      size_scale_key: selectedScaleKey,
                      size_values: sizes,
                      mrp_markup_percent: provisionalArticleDraft.mrpMarkupPercent
                        ? Number(provisionalArticleDraft.mrpMarkupPercent)
                        : null,
                      mrp_margin_basis: provisionalArticleDraft.mrpMarginBasis,
                      mrp_rounding: provisionalArticleDraft.mrpRounding,
                      heel_type: provisionalArticleDraft.heelType || null,
                      upper_material: provisionalArticleDraft.upperMaterial || null,
                      outsole_material: provisionalArticleDraft.outsoleMaterial || null,
                    }}
                    onApply={profile => setProvisionalArticleDraft(draft => {
                      const mrp = profile.mrp_markup_percent == null
                        ? undefined
                        : calculateProfileMrp(
                            lines[activeRowIndex]?.rate || 0,
                            Number(profile.mrp_markup_percent),
                            profile.mrp_margin_basis,
                            profile.mrp_rounding
                          );
                      return {
                        ...draft,
                        productName: profile.product_name || draft.productName,
                        category: profile.category || draft.category,
                        brand: profile.brand || draft.brand,
                        hsnCode: profile.hsn_code || draft.hsnCode,
                        gstRate: profile.gst_rate == null ? draft.gstRate : String(profile.gst_rate),
                        uom: profile.uom || draft.uom,
                        heelType: profile.heel_type || draft.heelType,
                        upperMaterial: profile.upper_material || draft.upperMaterial,
                        outsoleMaterial: profile.outsole_material || draft.outsoleMaterial,
                        mrp: mrp == null ? draft.mrp : String(mrp),
                        mrpMarkupPercent: profile.mrp_markup_percent == null ? draft.mrpMarkupPercent : String(profile.mrp_markup_percent),
                        mrpMarginBasis: profile.mrp_margin_basis || draft.mrpMarginBasis,
                        mrpRounding: profile.mrp_rounding || draft.mrpRounding,
                      };
                    })}
                    applyDefaultOnLoad={!provisionalArticleDraft.productName && !provisionalArticleDraft.category}
                    onNotification={onNotification}
                  />
                  {([
                    ["articleNo", "Article number", true],
                    ["productName", "Product name", true],
                    ["category", "Category", true],
                    ["brand", "Brand", false],
                    ["color", "Color", false],
                    ["size", "Variant / size", false],
                    ["hsnCode", "HSN code", false],
                    ["mrp", "MRP", false],
                    ["gstRate", "GST rate (%)", false],
                    ["uom", "UOM", true],
                    ["heelType", "Heel type", false],
                    ["upperMaterial", "Upper material", false],
                    ["outsoleMaterial", "Outsole material", false],
                  ] as const).map(([field, label, required]) => (
                    <label key={field} className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {label}{required ? " *" : ""}
                      <input
                        type={field === "mrp" || field === "gstRate" ? "number" : "text"}
                        list={field === "mrp" || field === "gstRate" ? undefined : `po-provisional-${field}-options`}
                        min={field === "mrp" || field === "gstRate" ? "0" : undefined}
                        step={field === "mrp" || field === "gstRate" ? "0.01" : undefined}
                        required={required}
                        value={provisionalArticleDraft[field]}
                        onChange={event => {
                          const value = event.target.value;
                          setProvisionalArticleDraft(draft => ({ ...draft, [field]: value }));
                          if (field === "articleNo") setArticleLookupQuery(value);
                        }}
                        className="rounded border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      {field !== "mrp" && field !== "gstRate" && (
                        <datalist id={`po-provisional-${field}-options`}>
                          {provisionalFieldSuggestions[field].map(value => (
                            <option key={value} value={value} />
                          ))}
                        </datalist>
                      )}
                    </label>
                  ))}
                </div>
              </>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateProductDrawer(false)}
                className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              {articleDrawerMode === "new" && (
                <button
                  type="button"
                  onClick={() => {
                    const profileMrp = provisionalArticleDraft.mrpMarkupPercent
                      ? calculateProfileMrp(
                          lines[activeRowIndex]?.rate || 0,
                          Number(provisionalArticleDraft.mrpMarkupPercent),
                          provisionalArticleDraft.mrpMarginBasis,
                          provisionalArticleDraft.mrpRounding
                        )
                      : undefined;
                    updateLine(activeRowIndex, {
                      articleNo: provisionalArticleDraft.articleNo.trim(),
                      style: provisionalArticleDraft.articleNo.trim(),
                      itemCode: lines[activeRowIndex]?.itemCode || provisionalArticleDraft.articleNo.trim(),
                      product: provisionalArticleDraft.productName.trim(),
                      brand: provisionalArticleDraft.brand.trim(),
                      shade: provisionalArticleDraft.color.trim(),
                      provisionalCategory: provisionalArticleDraft.category.trim(),
                      provisionalHsnCode: provisionalArticleDraft.hsnCode.trim(),
                      provisionalMrp: provisionalArticleDraft.mrp
                        ? Number(provisionalArticleDraft.mrp)
                        : profileMrp || 0,
                      provisionalMrpMarkupPercent: provisionalArticleDraft.mrpMarkupPercent
                        ? Number(provisionalArticleDraft.mrpMarkupPercent)
                        : undefined,
                      provisionalMrpMarginBasis: provisionalArticleDraft.mrpMarginBasis,
                      provisionalMrpRounding: provisionalArticleDraft.mrpRounding,
                      provisionalSize: provisionalArticleDraft.size.trim(),
                      unit: provisionalArticleDraft.uom.trim(),
                      taxPercent: provisionalArticleDraft.gstRate.trim() !== ""
                        ? Number(provisionalArticleDraft.gstRate)
                        : lines[activeRowIndex]?.taxPercent,
                      heelType: provisionalArticleDraft.heelType.trim(),
                      upperMaterial: provisionalArticleDraft.upperMaterial.trim(),
                      outsoleMaterial: provisionalArticleDraft.outsoleMaterial.trim(),
                      isNewArticle: true,
                      originalProduct: undefined,
                    });
                    setShowCreateProductDrawer(false);
                  }}
                  disabled={
                    provisionalArticleExists ||
                    !provisionalArticleDraft.articleNo.trim() ||
                    !provisionalArticleDraft.productName.trim() ||
                    !provisionalArticleDraft.category.trim() ||
                    !provisionalArticleDraft.uom.trim()
                  }
                  className="rounded bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Save PO Line
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ── Phase 2: Statutory Print Preview Modal ───────────────────────── */}
      <POPrintPreviewModal
        isOpen={showPrintPreview}
        onClose={() => { setShowPrintPreview(false); setPreviewInitialTemplateId(undefined); }}
        header={printHeader}
        lineItems={printLineItems}
        sizePivotRows={printSizePivotRows}
        activeTab="pivot"
        vendor={selectedSupplier}
        initialTemplateId={previewInitialTemplateId}
      />

      {/* ── Phase 2: In-App Confirmation Modal (Replaces window.confirm) ── */}
      {confirmModal.isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md overflow-hidden transform transition-all">
            <div className="p-6">
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                    confirmModal.variant === "danger"
                      ? "bg-rose-100 text-rose-600"
                      : confirmModal.variant === "warning"
                      ? "bg-amber-100 text-amber-600"
                      : "bg-indigo-100 text-indigo-600"
                  }`}
                >
                  <span className="material-symbols-outlined text-[22px]">
                    {confirmModal.variant === "danger" ? "warning" : confirmModal.variant === "warning" ? "priority_high" : "help"}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <h3 id="confirm-dialog-title" className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {confirmModal.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {confirmModal.message}
                  </p>
                </div>
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-900/60 px-6 py-3 border-t border-slate-100 dark:border-slate-700 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                className="px-4 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold shadow-2xs transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const cb = confirmModal.onConfirm;
                  setConfirmModal(prev => ({ ...prev, isOpen: false }));
                  cb();
                }}
                className={`px-4 py-1.5 rounded-lg text-white text-xs font-semibold shadow-xs transition ${
                  confirmModal.variant === "danger"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : confirmModal.variant === "warning"
                    ? "bg-amber-600 hover:bg-amber-700"
                    : "bg-indigo-600 hover:bg-indigo-700"
                }`}
              >
                {confirmModal.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Phase 3: Product Image Binding Modal ── */}
      {imageModalState.isOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="image-modal-title"
        >
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between bg-slate-50/50 dark:bg-slate-900/40">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-indigo-600 text-[20px]">add_photo_alternate</span>
                <h3 id="image-modal-title" className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  Attach Product Image
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setImageModalState(s => ({ ...s, isOpen: false }))}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Product Reference */}
              <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800 rounded-xl p-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-indigo-400 font-mono">Article No</div>
                  <div className="font-mono font-black text-indigo-950 dark:text-indigo-200 text-sm">
                    {imageModalState.articleNo || imageModalState.itemCode}
                  </div>
                </div>
                {imageModalState.color && (
                  <div className="text-center">
                    <div className="text-[10px] text-indigo-400 font-mono">Color / Shade</div>
                    <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-100/70 border border-amber-200 text-xs font-bold text-amber-900">
                      <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: getShadeHex(imageModalState.color) }} />
                      {imageModalState.color}
                    </div>
                  </div>
                )}
                <div className="text-right">
                  <div className="text-[10px] text-indigo-400 font-mono">Item Code</div>
                  <div className="font-mono font-bold text-slate-700 dark:text-slate-300">{imageModalState.itemCode}</div>
                </div>
              </div>

              {/* Preview Thumbnail */}
              <div className="flex flex-col items-center gap-2">
                <div className="w-44 h-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-center overflow-hidden relative shadow-inner">
                  {imageModalState.currentImage ? (
                    <img
                      src={imageModalState.currentImage}
                      alt="Preview"
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = imageNotAvailablePlaceholder;
                        e.currentTarget.onerror = null;
                      }}
                    />
                  ) : (
                    <img
                      src={imageNotAvailablePlaceholder}
                      alt="No Image Available"
                      className="w-full h-full object-contain p-2"
                    />
                  )}
                  {imageModalState.isUploading && (
                    <div className="absolute inset-0 bg-slate-900/60 flex flex-col items-center justify-center text-white backdrop-blur-[1px]">
                      <span className="material-symbols-outlined animate-spin text-[26px]">progress_activity</span>
                      <span className="text-[10px] font-bold mt-1 tracking-wide">Optimizing WebP...</span>
                    </div>
                  )}
                </div>

                {/* Status Badges */}
                {imageModalState.isOptimized && (
                  <div className="flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-md py-0.5 px-2 font-medium">
                    <span className="material-symbols-outlined text-[13px] text-emerald-600">verified</span>
                    <span>Persisted Server WebP</span>
                  </div>
                )}
                {imageModalState.uploadError && (
                  <div className="flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-md py-0.5 px-2 font-medium">
                    <span className="material-symbols-outlined text-[13px] text-amber-600">info</span>
                    <span>{imageModalState.uploadError}</span>
                  </div>
                )}
              </div>

              {/* Upload Local File or Paste URL */}
              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Image Source
                </label>
                <div className="flex items-center gap-2">
                  <label className={`flex-1 cursor-pointer flex items-center justify-center gap-1.5 py-2 px-3 border border-slate-300 dark:border-slate-600 border-dashed rounded-lg bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium transition text-xs ${imageModalState.isUploading ? "opacity-50 pointer-events-none" : ""}`}>
                    <span className="material-symbols-outlined text-[16px] text-indigo-600">upload_file</span>
                    <span>Upload & Optimize Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageFileUpload}
                      className="hidden"
                      disabled={imageModalState.isUploading}
                    />
                  </label>
                  {imageModalState.currentImage && (
                    <button
                      type="button"
                      onClick={() => setImageModalState(s => ({ ...s, currentImage: "", isOptimized: false }))}
                      className="px-2.5 py-2 border border-slate-200 hover:bg-rose-50 text-rose-600 rounded-lg transition"
                      title="Clear photo"
                      disabled={imageModalState.isUploading}
                    >
                      <span className="material-symbols-outlined text-[16px]">delete</span>
                    </button>
                  )}
                </div>

                <div className="pt-1">
                  <span className="text-[10px] text-slate-400 font-medium block mb-1">Or paste remote Image URL:</span>
                  <input
                    type="url"
                    value={imageModalState.currentImage}
                    onChange={e => setImageModalState(s => ({ ...s, currentImage: e.target.value, isOptimized: false }))}
                    placeholder="https://example.com/shoe-photo.jpg"
                    className="w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs outline-none focus:border-indigo-500 font-mono"
                    disabled={imageModalState.isUploading}
                  />
                </div>
              </div>

              {/* Propagation Scope Options */}
              <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3 space-y-2">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Apply Image Scope:</div>
                {imageModalState.color && (
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="radio"
                      name="imageScope"
                      checked={imageModalState.scope === "articleColor"}
                      onChange={() => setImageModalState(s => ({ ...s, scope: "articleColor" }))}
                      className="text-indigo-600"
                    />
                    <span>
                      <strong>Article "{imageModalState.articleNo || imageModalState.itemCode}" + Color "{imageModalState.color}"</strong> (Recommended for footwear colorways)
                    </span>
                  </label>
                )}
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="imageScope"
                    checked={imageModalState.scope === "article"}
                    onChange={() => setImageModalState(s => ({ ...s, scope: "article" }))}
                    className="text-indigo-600"
                  />
                  <span>
                    All items with Article "{imageModalState.articleNo || imageModalState.itemCode}"
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="imageScope"
                    checked={imageModalState.scope === "itemCode"}
                    onChange={() => setImageModalState(s => ({ ...s, scope: "itemCode" }))}
                    className="text-indigo-600"
                  />
                  <span>This Item Code only ({imageModalState.itemCode})</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="imageScope"
                    checked={imageModalState.scope === "rowOnly"}
                    onChange={() => setImageModalState(s => ({ ...s, scope: "rowOnly" }))}
                    className="text-indigo-600"
                  />
                  <span>This line item only</span>
                </label>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900/60 px-5 py-3 border-t border-slate-100 dark:border-slate-700 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImageModalState(s => ({ ...s, isOpen: false }))}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold shadow-2xs transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleApplyImage(imageModalState.currentImage, imageModalState.scope)}
                disabled={imageModalState.isUploading}
                className={`px-4 py-1.5 rounded-lg text-white bg-indigo-600 hover:bg-indigo-700 text-xs font-bold shadow-xs transition flex items-center gap-1.5 ${imageModalState.isUploading ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                {imageModalState.isUploading ? (
                  <>
                    <span className="material-symbols-outlined animate-spin text-[14px]">progress_activity</span>
                    <span>Optimizing...</span>
                  </>
                ) : (
                  <span>Save & Apply Image</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Phase 3: Zoom Lightbox Modal ── */}
      {zoomLightboxUrl && (
        <div
          className="fixed inset-0 z-60 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6 cursor-zoom-out"
          onClick={() => setZoomLightboxUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="relative max-w-3xl max-h-[85vh] bg-white/10 rounded-2xl p-2 border border-white/20 shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
            <img
              src={zoomLightboxUrl}
              alt="High-Res Zoom"
              className="max-w-full max-h-[80vh] object-contain rounded-xl mx-auto"
            />
            <button
              type="button"
              onClick={() => setZoomLightboxUrl(null)}
              className="absolute top-4 right-4 bg-black/60 hover:bg-black text-white rounded-full p-1.5 transition"
              title="Close (Esc)"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>
      )}

      {/* ── Phase 5: Multi-Image Batch Upload & Auto-Binding Modal ── */}
      {batchUploadState.isOpen && (
        <div
          className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            id="sw-batch-upload-modal-dialog"
            className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 border border-indigo-200 flex items-center justify-center text-indigo-600">
                  <span className="material-symbols-outlined text-[24px]">collections</span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                      Batch Photo Upload & Auto-Binding
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      {batchUploadState.items.length} image{batchUploadState.items.length !== 1 ? "s" : ""}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Filenames are automatically analyzed to bind Article # and Colorway to PO line items.
                  </p>
                </div>
              </div>
              <button
                type="button"
                id="sw-batch-modal-close-btn"
                disabled={batchUploadState.isProcessing}
                onClick={() => setBatchUploadState(prev => ({ ...prev, isOpen: false }))}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {/* In-Modal Additional Files Dropstrip */}
            <div className="bg-indigo-50/50 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-800 px-6 py-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200 font-medium">
                <span className="material-symbols-outlined text-indigo-600 text-[18px]">info</span>
                <span>Review line item bindings below before optimizing & persisting to SPIF WebP.</span>
              </div>
              <button
                type="button"
                onClick={() => batchFileInputRef.current?.click()}
                disabled={batchUploadState.isProcessing}
                className="flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-bold disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[15px]">add</span>
                Add More Images
              </button>
            </div>

            {/* Items Table / List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-3 min-h-[200px] max-h-[50vh]">
              {batchUploadState.items.length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <span className="material-symbols-outlined text-[48px] text-slate-300 mb-2">image_search</span>
                  <p className="text-xs">No images in batch queue. Drag & drop files or click Add More Images.</p>
                </div>
              ) : (
                batchUploadState.items.map((item) => {
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-4 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl hover:border-indigo-300 transition shadow-2xs"
                    >
                      {/* Thumbnail */}
                      <div className="relative w-14 h-14 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-700 shrink-0">
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      {/* File Details */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate" title={item.file.name}>
                            {item.file.name}
                          </span>
                          <span className="text-[10px] text-slate-400 shrink-0">
                            {(item.file.size / 1024).toFixed(1)} KB
                          </span>
                        </div>

                        {/* Match Confidence Tag */}
                        <div className="flex items-center gap-2 mt-1">
                          {item.confidence === "exact_composite" && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                              <span className="material-symbols-outlined text-[12px]">verified</span>
                              Exact Article + Color
                            </span>
                          )}
                          {item.confidence === "article_only" && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                              <span className="material-symbols-outlined text-[12px]">search</span>
                              Article Matched
                            </span>
                          )}
                          {item.confidence === "color_only" && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                              <span className="material-symbols-outlined text-[12px]">palette</span>
                              Color Matched
                            </span>
                          )}
                          {item.confidence === "none" && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-600">
                              <span className="material-symbols-outlined text-[12px]">edit</span>
                              Manual Target
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Target PO Line Selector */}
                      <div className="w-64 shrink-0">
                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">
                          Target PO Line
                        </label>
                        <select
                          disabled={batchUploadState.isProcessing || item.status === "uploaded"}
                          value={item.lineIndex}
                          onChange={e => handleUpdateBatchItemLine(item.id, Number(e.target.value))}
                          className="w-full text-xs font-semibold px-2 py-1.5 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-indigo-500 disabled:opacity-50"
                        >
                          {groupedDisplayLines.map((g, gIdx) => {
                            const desc = g.product || g.style || `Item ${gIdx + 1}`;
                            const art = g.articleNo || g.itemCode || "No Article";
                            const col = g.shade ? ` (${g.shade})` : "";
                            return (
                              <option key={g.groupKey || g.id || gIdx} value={g.primaryLineIndex}>
                                #{gIdx + 1}: {art}{col} — {desc.slice(0, 20)}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      {/* Status Indicator */}
                      <div className="w-28 text-center shrink-0">
                        {item.status === "ready" && (
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-700 px-2.5 py-1 rounded-md">
                            Ready
                          </span>
                        )}
                        {item.status === "optimizing" && (
                          <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-md flex items-center justify-center gap-1">
                            <span className="material-symbols-outlined animate-spin text-[14px]">refresh</span>
                            SPIF WebP...
                          </span>
                        )}
                        {item.status === "uploaded" && (
                          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-md flex items-center justify-center gap-1">
                            <span className="material-symbols-outlined text-[14px]">check_circle</span>
                            Optimized
                          </span>
                        )}
                        {item.status === "failed" && (
                          <span className="text-[11px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 rounded-md" title={item.error}>
                            Failed
                          </span>
                        )}
                      </div>

                      {/* Remove Button */}
                      <button
                        type="button"
                        disabled={batchUploadState.isProcessing}
                        onClick={() => handleRemoveBatchItem(item.id)}
                        className="text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-red-50 transition disabled:opacity-30"
                        title="Remove from batch"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Processing Progress Bar */}
            {batchUploadState.isProcessing && (
              <div className="bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 px-6 py-2">
                <div className="flex items-center justify-between text-xs mb-1 font-semibold text-slate-700 dark:text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined animate-spin text-indigo-600 text-[14px]">sync</span>
                    Optimizing images with SPIF & saving to server WebP storage...
                  </span>
                  <span>{batchUploadState.progressPercent}%</span>
                </div>
                <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-indigo-600 h-full transition-all duration-200"
                    style={{ width: `${batchUploadState.progressPercent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Modal Footer */}
            <div className="bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 px-6 py-3.5 flex items-center justify-between shrink-0">
              <span className="text-xs text-slate-500 font-medium">
                {batchUploadState.items.filter(i => i.status === "uploaded").length} of {batchUploadState.items.length} uploaded
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  id="sw-batch-modal-cancel-btn"
                  disabled={batchUploadState.isProcessing}
                  onClick={() => setBatchUploadState(prev => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-lg transition disabled:opacity-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  id="sw-batch-upload-confirm-btn"
                  disabled={batchUploadState.isProcessing || batchUploadState.items.length === 0}
                  onClick={handleExecuteBatchUpload}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[16px]">cloud_upload</span>
                  <span>Upload & Auto-Bind All ({batchUploadState.items.length})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── SMRITI Global Grid Input & Import Standard Modal ───────────────── */}
      <GlobalGridImportModal
        isOpen={isGlobalImportOpen}
        onClose={() => {
          setIsGlobalImportOpen(false);
          setInitialImportText(undefined);
        }}
        profile={GRID_PROFILES.PURCHASE}
        title="Purchase Order Sizewise Items Import & Resolution"
        initialRawText={initialImportText}
        existingRowCount={lines.filter((l) => l.itemCode).length}
        onCommit={handleGlobalGridImportCommit}
      />

      {/* ── Recall PO Modal ──────────────────────────────────────────────── */}
      {showRecallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-lg overflow-hidden animate-fade-in flex flex-col max-h-[85vh]">
            <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-indigo-400 text-lg">history_edu</span>
                <h3 className="font-bold text-sm">Recall Purchase Order for Editing</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRecallModal(false)}
                className="text-slate-400 hover:text-white transition"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Enter PO Number or Identity Code
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    id="sw-recall-order-input"
                    value={recallSearchQuery}
                    onChange={e => setRecallSearchQuery(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter" && recallSearchQuery.trim()) {
                        loadPOForEditing(recallSearchQuery.trim());
                      }
                    }}
                    placeholder="e.g. PO-2026-0001 or PO-001"
                    className="flex-1 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:border-indigo-500 outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    id="sw-recall-submit-btn"
                    disabled={!recallSearchQuery.trim() || saving}
                    onClick={() => loadPOForEditing(recallSearchQuery.trim())}
                    className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition disabled:opacity-50 cursor-pointer"
                  >
                    Recall
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Recent Purchase Orders
                  </span>
                  <button
                    type="button"
                    onClick={fetchRecentOrders}
                    className="text-[11px] text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[13px]">refresh</span> Refresh
                  </button>
                </div>

                {recentOrdersLoading ? (
                  <div className="p-4 text-center text-xs text-slate-400">Loading recent orders…</div>
                ) : recentOrders.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200 dark:border-slate-700">
                    No recent purchase orders found.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg max-h-56 overflow-y-auto">
                    {recentOrders.map((ord: any) => (
                      <div
                        key={ord.id || ord.order_no}
                        onClick={() => loadPOForEditing(ord.order_no || ord.id)}
                        className="px-3.5 py-2 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/40 cursor-pointer transition flex items-center justify-between group"
                      >
                        <div>
                          <div className="font-mono font-bold text-xs text-indigo-600 group-hover:text-indigo-800">
                            {ord.order_no}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                            {ord.supplier_name || ord.supplier_id || "Supplier"}
                          </div>
                        </div>
                        <div className="text-right">
                          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            (ord.status || "").toUpperCase() === "CONFIRMED"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}>
                            {ord.status || "DRAFT"}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                            ₹{Number(ord.total_amount || ord.grand_total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 px-5 py-3 flex justify-between items-center text-xs text-slate-500 dark:text-slate-400">
              <span>Recalling a PO populates its items and size quantities into the matrix.</span>
              <button
                type="button"
                onClick={() => setShowRecallModal(false)}
                className="px-3 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-lg transition cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Common Colors Datalist for Fast Autocomplete ──────────────────── */}
      <datalist id="sw-common-colors-list">
        {COMMON_RETAIL_COLORS.map(col => (
          <option key={col} value={col} />
        ))}
      </datalist>

      {/* ── Indexed Articles Datalist for Fast Autocomplete ────────────────── */}
      <datalist id="sw-articles-datalist">
        {articleCatalogIndex.articles.map(art => {
          const label = getArticleDisplayLabelFromIndex(articleCatalogIndex, art);
          return <option key={art} value={art} label={label}>{label}</option>;
        })}
      </datalist>
      <datalist id="sw-product-names-datalist">
        {articleCatalogIndex.articles.map(art => {
          const summary = getArticleSummaryFromIndex(articleCatalogIndex, art);
          if (!summary?.name) return null;
          const label = `${summary.name} · ${art}`;
          return <option key={art} value={summary.name} label={label}>{label}</option>;
        })}
      </datalist>

      {/* ── Commercial & Delivery Slide-Over Drawer (Decision B) ─────────── */}
      <CommercialDeliveryDrawer
        isOpen={showCommercialDrawer}
        onClose={() => setShowCommercialDrawer(false)}
        data={{
          paymentTerms: header.paymentTerms || "120 Days",
          freightCharges: header.freightCharges,
          deliveryTerms: header.deliveryTerms || ((header.freightCharges || "").toLowerCase().includes("buyer") || (header.freightCharges || "").toLowerCase().includes("to-pay") ? "Ex-Factory" : "Door Delivery"),
          freightAmount: header.freightAmount,
          currency: header.currency,
          buyer: header.buyer,
          department: header.department,
          specialInstructions: header.specialInstructions,
          supplierReference: header.supplierReference,
          deliveryDate: header.deliveryDate,
          deliveryLocation: header.deliveryLocation,
          warehouseId: header.warehouseId,
          leadTimeDays: header.leadTimeDays,
          otherCharges: header.otherCharges,
          remarks: header.remarks,
          internalNotes: header.internalNotes,
          priceList: header.priceList,
          businessTerms: header.businessTerms ?? DEFAULT_BUSINESS_TERMS,
        }}
        onChange={(updated) => setHeader(h => ({ ...h, ...updated }))}
        supplierName={header.supplierName}
        supplierCode={suppliersList.find(s => s.id === header.supplierId)?.code}
        supplierCommercialDefaults={supplierCommercialDefaults}
        onResetToDefaults={() => {
          if (supplierCommercialDefaults) {
            setHeader(h => ({
              ...h,
              paymentTerms: supplierCommercialDefaults.paymentTerms || h.paymentTerms,
              freightCharges: supplierCommercialDefaults.freightCharges || h.freightCharges,
              deliveryTerms: supplierCommercialDefaults.deliveryTerms || h.deliveryTerms,
              currency: supplierCommercialDefaults.currency || h.currency,
              buyer: supplierCommercialDefaults.buyer || h.buyer,
              department: supplierCommercialDefaults.department || h.department,
              specialInstructions: supplierCommercialDefaults.specialInstructions !== undefined ? supplierCommercialDefaults.specialInstructions : h.specialInstructions,
            }));
          }
        }}
      />

      {barcodeModalTarget && (
        <SizewiseGs1BarcodesModal
          isOpen={Boolean(barcodeModalTarget)}
          article={barcodeModalTarget.article}
          shade={barcodeModalTarget.shade}
          entries={
            getBarcodesForArticleColor(
              articleCatalogIndex,
              barcodeModalTarget.article,
              barcodeModalTarget.shade,
              barcodeModalTarget.fallbackGs1
            ).entries
          }
          sizeQuantities={barcodeModalTarget.sizeQuantities}
          onClose={() => setBarcodeModalTarget(null)}
        />
      )}
    </div>
  );
};

export default PoSizewiseTab;
