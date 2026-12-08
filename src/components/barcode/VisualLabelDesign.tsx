/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.17
 * Created      : 2026-08-25
 * Modified     : 2026-10-29 (v6.99.17 — WYSIWYG thermal test label body portal & #root suppression)
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Source Module: SMRITI WYSIWYG Thermal Barcode Label Designer
 */

import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Product } from "../../types.ts";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { ThermalBarcodeSvg } from "./ThermalBarcodeSvg.tsx";
import {
  Sliders,
  Printer,
  Save,
  RefreshCw,
  Plus,
  Trash2,
  Eye,
  Code,
  Download,
  CheckCircle2,
  AlertCircle,
  Move,
  Type,
  Barcode,
  Layers,
  Sparkles,
  ArrowLeft
} from "lucide-react";
import { dispatchToQzTray, isQzTrayEnabled } from "../../utils/qzTrayClient.ts";

export interface VisualLabelElement {
  id: string;
  type: "text" | "barcode" | "badge" | "line";
  field:
    | "brand"
    | "product_name"
    | "style_code"
    | "barcode"
    | "mrp"
    | "selling_price"
    | "cost_mask"
    | "size_color"
    | "hsn_code"
    | "custom_text";
  label: string;
  xMm: number;
  yMm: number;
  widthMm?: number;
  heightMm?: number;
  fontSizePt: number;
  fontWeight: "normal" | "bold" | "extrabold";
  textAlign: "left" | "center" | "right";
  staticText?: string;
  prefix?: string;
  suffix?: string;
  isVisible: boolean;
}

export interface LabelSizePreset {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  columns: number;
  description: string;
}

const STANDARD_PRESETS: LabelSizePreset[] = [
  { id: "100x50-3stub", name: "100mm × 50.7mm (Tattly Threads Footwear 3-Stub)", widthMm: 100, heightMm: 50.7, columns: 1, description: "Tattly Threads Footwear Box Tag with Dual Tear-Off Stubs" },
  { id: "50x25", name: "50mm × 25mm (Standard 1-Up)", widthMm: 50, heightMm: 25, columns: 1, description: "Standard Apparel & Retail Barcode Tag" },
  { id: "38x25", name: "38mm × 25mm (Compact 2-Up)", widthMm: 38, heightMm: 25, columns: 2, description: "Supermarket & Grocery Shelf Sticker" },
  { id: "100x50", name: "100mm × 50mm (Shipping Dispatch)", widthMm: 100, heightMm: 50, columns: 1, description: "Master Carton & Logistics Label" },
  { id: "35x15", name: "35mm × 15mm (Jewelry Dumbbell)", widthMm: 35, heightMm: 15, columns: 1, description: "Jewelry, Optical & Watch Mini Tag" },
];

const DEFAULT_ELEMENTS: VisualLabelElement[] = [
  {
    id: "el_brand",
    type: "text",
    field: "brand",
    label: "Brand Header",
    xMm: 2,
    yMm: 2,
    fontSizePt: 8,
    fontWeight: "extrabold",
    textAlign: "left",
    prefix: "",
    suffix: "",
    isVisible: true
  },
  {
    id: "el_cost_mask",
    type: "text",
    field: "cost_mask",
    label: "Cost Cipher Code",
    xMm: 36,
    yMm: 2,
    fontSizePt: 7,
    fontWeight: "bold",
    textAlign: "right",
    prefix: "C:",
    suffix: "",
    isVisible: true
  },
  {
    id: "el_product",
    type: "text",
    field: "product_name",
    label: "Product Name & Style",
    xMm: 2,
    yMm: 6,
    fontSizePt: 7.5,
    fontWeight: "bold",
    textAlign: "left",
    prefix: "",
    suffix: "",
    isVisible: true
  },
  {
    id: "el_barcode",
    type: "barcode",
    field: "barcode",
    label: "Barcode Symbol",
    xMm: 3,
    yMm: 10,
    widthMm: 44,
    heightMm: 9,
    fontSizePt: 7,
    fontWeight: "normal",
    textAlign: "center",
    isVisible: true
  },
  {
    id: "el_size_color",
    type: "text",
    field: "size_color",
    label: "Size & Colour Attributes",
    xMm: 2,
    yMm: 20,
    fontSizePt: 6.5,
    fontWeight: "bold",
    textAlign: "left",
    prefix: "",
    suffix: "",
    isVisible: true
  },
  {
    id: "el_mrp",
    type: "text",
    field: "mrp",
    label: "MRP Price (Incl Taxes)",
    xMm: 28,
    yMm: 20,
    fontSizePt: 7.5,
    fontWeight: "extrabold",
    textAlign: "right",
    prefix: "MRP: ₹",
    suffix: "",
    isVisible: true
  }
];

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: "prod_001",
    code: "TSH-NAV-001",
    name: "Classic Cotton Polo T-Shirt",
    brand: "SMRITI LUXE",
    styleCode: "PL-NAVY-L",
    color: "Navy Blue",
    size: "L",
    category: "Apparel",
    mrp: 799.00,
    price: 699.00,
    costPrice: 350.00,
    barcode: "8901234567890",
    hsnCode: "61091000",
    stock: 45
  },
  {
    id: "prod_002",
    code: "DNM-SLM-002",
    name: "Slim Fit Stretch Denim Jeans",
    brand: "DENIM CO",
    styleCode: "SLIM-32-BLU",
    color: "Indigo Wash",
    size: "32",
    category: "Apparel",
    mrp: 1999.00,
    price: 1699.00,
    costPrice: 850.00,
    barcode: "8909876543210",
    hsnCode: "62034200",
    stock: 28
  },
  {
    id: "prod_003",
    code: "SHR-FRM-003",
    name: "Executive Formal Cotton Shirt",
    brand: "RAYMOND",
    styleCode: "EXE-WHT-40",
    color: "White",
    size: "40",
    category: "Apparel",
    mrp: 1499.00,
    price: 1299.00,
    costPrice: 620.00,
    barcode: "8901122334455",
    hsnCode: "62052000",
    stock: 19
  }
];

interface VisualLabelDesignerProps {
  onBackToPrinting?: () => void;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info") => void;
}

export const VisualLabelDesigner: React.FC<VisualLabelDesignerProps> = ({
  onBackToPrinting,
  onNotification
}) => {
  const [selectedPreset, setSelectedPreset] = useState<LabelSizePreset>(STANDARD_PRESETS[0]);
  const [labelWidthMm, setLabelWidthMm] = useState<number>(100);
  const [labelHeightMm, setLabelHeightMm] = useState<number>(50.7);
  const [elements, setElements] = useState<VisualLabelElement[]>(DEFAULT_ELEMENTS);
  const [selectedElementId, setSelectedElementId] = useState<string>("el_brand");
  const [selectedSampleIndex, setSelectedSampleIndex] = useState<number>(0);
  const [saving, setSaving] = useState<boolean>(false);
  const [layoutName, setLayoutName] = useState<string>("Tattly Threads Footwear 100x50.7mm");
  const [showZplCode, setShowZplCode] = useState<boolean>(false);
  const [canvasZoom, setCanvasZoom] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);

  // Cipher map for Cost Mask preview (0->A, 1->B... 9->J)
  const [cipherMap, setCipherMap] = useState<Record<string, string>>({
    "0": "A", "1": "B", "2": "C", "3": "D", "4": "E",
    "5": "F", "6": "G", "7": "H", "8": "I", "9": "J"
  });

  const activeProduct = SAMPLE_PRODUCTS[selectedSampleIndex] || SAMPLE_PRODUCTS[0];

  // Fetch governed cipher policy on mount (list query avoids noisy 404 when not yet provisioned per tenant)
  useEffect(() => {
    const fetchCipherPolicy = async () => {
      try {
        const policies = await apiFetchV1("/api/v1/governed-logic/policies");
        const matched = Array.isArray(policies)
          ? policies.find((p: any) => p?.code === "POLICY_BARCODE_COST_MASK")
          : policies?.parameters?.encoding_map
            ? policies
            : null;
        if (matched?.parameters?.encoding_map) {
          setCipherMap(matched.parameters.encoding_map);
        }
      } catch (err) {
        // Fallback to default 0->A
      }
    };
    fetchCipherPolicy();
  }, []);

  const selectedElement = elements.find(el => el.id === selectedElementId) || elements[0];

  const handleSelectPreset = (preset: LabelSizePreset) => {
    setSelectedPreset(preset);
    setLabelWidthMm(preset.widthMm);
    setLabelHeightMm(preset.heightMm);
    if (preset.id === "100x50-3stub") {
      setLayoutName("Tattly Threads Footwear 100x50.7mm");
    } else {
      setLayoutName(`Standard Tag ${preset.widthMm}x${preset.heightMm}`);
    }
  };

  const handleUpdateSelectedElement = (updates: Partial<VisualLabelElement>) => {
    setElements(prev =>
      prev.map(el => (el.id === selectedElementId ? { ...el, ...updates } : el))
    );
  };

  const handleToggleVisibility = (id: string) => {
    setElements(prev =>
      prev.map(el => (el.id === id ? { ...el, isVisible: !el.isVisible } : el))
    );
  };

  // Convert cost price to cipher code
  const getEncodedCost = (costNum?: number) => {
    const num = Math.floor(costNum || 0).toString();
    return num.split("").map(d => cipherMap[d] || d).join("");
  };

  // Get dynamic element text
  const getElementValue = (el: VisualLabelElement): string => {
    let val = "";
    switch (el.field) {
      case "brand":
        val = activeProduct.brand || "SMRITI";
        break;
      case "product_name":
        val = activeProduct.name || "Item Description";
        break;
      case "style_code":
        val = (activeProduct as any).style_code || activeProduct.styleCode || activeProduct.code || "";
        break;
      case "barcode":
        val = activeProduct.barcode || activeProduct.code || "8901234567890";
        break;
      case "mrp":
        val = (activeProduct.mrp ?? 0).toFixed(2);
        break;
      case "selling_price":
        val = (activeProduct.price ?? activeProduct.mrp ?? 0).toFixed(2);
        break;
      case "cost_mask":
        val = getEncodedCost(activeProduct.costPrice);
        break;
      case "size_color":
        val = `${activeProduct.size || "Free"} / ${activeProduct.color || "Standard"}`;
        break;
      case "hsn_code":
        val = activeProduct.hsnCode || "";
        break;
      case "custom_text":
        val = el.staticText || "SMRITI RETAIL OS";
        break;
      default:
        val = "";
    }
    return `${el.prefix || ""}${val}${el.suffix || ""}`;
  };

  // Generate ZPL Script
  const generateZpl = (): string => {
    const dpi = 203; // 8 dots/mm
    const lines: string[] = [
      "^XA",
      `^PW${Math.round(labelWidthMm * 8)}`,
      `^LL${Math.round(labelHeightMm * 8)}`,
      "^LH0,0"
    ];

    elements.filter(el => el.isVisible).forEach(el => {
      const dotX = Math.round(el.xMm * 8);
      const dotY = Math.round(el.yMm * 8);

      if (el.type === "barcode") {
        const bcHeight = Math.round((el.heightMm || 10) * 8);
        lines.push(`^FO${dotX},${dotY}^BY2,2,${bcHeight}^BCN,${bcHeight},Y,N,N^FD${activeProduct.barcode || activeProduct.code}^FS`);
      } else {
        const fontH = Math.round(el.fontSizePt * 2.8);
        const fontW = Math.round(fontH * 0.85);
        lines.push(`^FO${dotX},${dotY}^A0N,${fontH},${fontW}^FD${getElementValue(el)}^FS`);
      }
    });

    lines.push("^XZ");
    return lines.join("\n");
  };

  // Save layout template to backend
  const handleSaveLayout = async () => {
    setSaving(true);
    try {
      await apiFetchV1("/api/v1/barcode/layouts", {
        method: "POST",
        body: JSON.stringify({
          name: layoutName,
          widthMm: labelWidthMm,
          heightMm: labelHeightMm,
          columns: selectedPreset.columns,
          isDefault: true,
          elements: elements,
          prnTemplate: generateZpl()
        })
      });
      onNotification?.("Layout Saved", `Successfully saved template "${layoutName}".`, "success");
    } catch (err: any) {
      onNotification?.("Save Error", err.message || "Failed to save layout.", "error");
    } finally {
      setSaving(false);
    }
  };

  // Direct print test
  const handlePrintTest = async () => {
    if (isQzTrayEnabled()) {
      try {
        const zpl = generateZpl();
        const res = await dispatchToQzTray({
          job_id: `test-label-${Date.now()}`,
          payload: zpl,
          language: "zpl",
          encoding: "UTF-8"
        });
        if (res.success) {
          onNotification?.("QZ Tray Print", "Dispatched test label to thermal printer.", "success");
        } else {
          window.print();
        }
      } catch (err) {
        window.print();
      }
    } else {
      window.print();
    }
  };

  const printableLabelSticker = (
    <div id="visual-label-designer-print-area" className="hidden print:block bg-white text-black font-sans">
      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page {
            size: ${labelWidthMm}mm ${labelHeightMm}mm;
            margin: 0;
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
            background: #ffffff !important;
          }
          #visual-label-designer-print-area {
            position: static !important;
            display: block !important;
            width: ${labelWidthMm}mm !important;
            height: ${labelHeightMm}mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            overflow: hidden !important;
          }
          .visual-label-print-sticker {
            position: relative !important;
            width: ${labelWidthMm}mm !important;
            height: ${labelHeightMm}mm !important;
            margin: 0 !important;
            padding: 1.5mm !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
        }
      `}} />
      <div className="visual-label-print-sticker">
        {elements
          .filter(el => el.isVisible)
          .map(el => {
            const leftMm = el.xMm;
            const topMm = el.yMm;
            return (
              <div
                key={el.id}
                style={{
                  position: "absolute",
                  left: `${leftMm}mm`,
                  top: `${topMm}mm`,
                  fontSize: `${el.fontSizePt}pt`,
                  fontWeight: el.fontWeight === "extrabold" ? 900 : el.fontWeight === "bold" ? 700 : 400,
                  textAlign: el.textAlign,
                  lineHeight: 1.1,
                  color: "#000000",
                }}
              >
                {el.type === "barcode" ? (
                  <ThermalBarcodeSvg
                    value={activeProduct.barcode || activeProduct.code}
                    widthMm={el.widthMm || 44}
                    heightMm={el.heightMm || 9}
                    showText={true}
                  />
                ) : (
                  <span>{getElementValue(el)}</span>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );

  const mountedPrintable = typeof document !== "undefined" && document?.body && typeof (document.body as any).appendChild === "function"
    ? createPortal(printableLabelSticker, document.body)
    : printableLabelSticker;

  return (
    <div className="h-full flex flex-col bg-theme-base text-theme-body select-none overflow-hidden font-sans">
      {mountedPrintable}
      {/* Top Application Bar */}
      <header className="h-14 border-b border-theme-divider bg-theme-surface-1 flex justify-between items-center px-4 shrink-0 shadow-xs z-20">
        <div className="flex items-center gap-3">
          {onBackToPrinting && (
            <button
              type="button"
              onClick={onBackToPrinting}
              className="p-1.5 hover:bg-theme-surface-2 rounded-lg text-theme-muted hover:text-theme-body flex items-center gap-1.5 text-xs font-semibold transition"
            >
              <ArrowLeft size={16} />
              <span>Back to Batch Terminal</span>
            </button>
          )}
          <div className="h-4 w-px bg-theme-divider"></div>
          <div className="flex items-center gap-2">
            <Sliders size={18} className="text-theme-primary" />
            <h2 className="font-display font-bold text-sm text-theme-body">WYSIWYG Thermal Label Designer</h2>
            <span className="text-[10px] font-mono font-bold bg-theme-primary/10 text-theme-primary px-2 py-0.5 rounded border border-theme-primary/25">
              {labelWidthMm}mm × {labelHeightMm}mm
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowZplCode(!showZplCode)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all flex items-center gap-1.5 ${
              showZplCode
                ? "bg-theme-primary text-white border-theme-primary shadow-sm"
                : "bg-theme-surface-2 text-theme-body hover:bg-theme-surface-3 border-theme-divider"
            }`}
          >
            <Code size={14} />
            <span>{showZplCode ? "Hide ZPL Code" : "View ZPL Code"}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintTest}
            className="px-3.5 py-1.5 bg-theme-surface-2 hover:bg-theme-surface-3 text-theme-body border border-theme-divider rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 shadow-sm"
          >
            <Printer size={14} className="text-theme-primary" />
            <span>Test Print</span>
          </button>

          <button
            type="button"
            onClick={handleSaveLayout}
            disabled={saving}
            className="px-4 py-1.5 bg-theme-primary hover:bg-theme-primary-hover text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 shadow-md"
          >
            <Save size={14} />
            <span>{saving ? "Saving..." : "Save Layout"}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Frame */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Column: Preset Sizes & Element Layer List */}
        <aside className="w-80 bg-theme-surface-1 border-r border-theme-divider flex flex-col p-4 gap-4 overflow-y-auto shrink-0">
          {/* Label Presets */}
          <div className="space-y-2">
            <label className="text-[11px] font-mono font-bold text-theme-muted uppercase tracking-wider block">
              Label Size Preset
            </label>
            <div className="space-y-1.5">
              {STANDARD_PRESETS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all ${
                    selectedPreset.id === preset.id
                      ? "bg-theme-primary/10 border-theme-primary text-theme-primary font-bold"
                      : "bg-theme-surface-2 border-theme-divider text-theme-body hover:bg-theme-surface-3"
                  }`}
                >
                  <div className="text-xs font-semibold">{preset.name}</div>
                  <div className="text-[10px] text-theme-muted">{preset.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Sample Product Switcher */}
          <div className="space-y-1.5 pt-2 border-t border-theme-divider">
            <label className="text-[11px] font-mono font-bold text-theme-muted uppercase tracking-wider block">
              Live Preview Product
            </label>
            <select
              value={selectedSampleIndex}
              onChange={e => setSelectedSampleIndex(parseInt(e.target.value) || 0)}
              className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg text-xs py-2 px-2.5 text-theme-body focus:outline-none focus:border-theme-focus"
            >
              {SAMPLE_PRODUCTS.map((p, idx) => (
                <option key={p.id} value={idx}>
                  {p.brand} - {p.name} (₹{p.mrp})
                </option>
              ))}
            </select>
          </div>

          {/* Elements & Layers List */}
          <div className="space-y-2 pt-2 border-t border-theme-divider flex-1">
            <div className="flex justify-between items-center">
              <label className="text-[11px] font-mono font-bold text-theme-muted uppercase tracking-wider">
                Visual Elements ({elements.filter(e => e.isVisible).length})
              </label>
            </div>

            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {elements.map(el => (
                <div
                  key={el.id}
                  onClick={() => setSelectedElementId(el.id)}
                  className={`p-2 rounded-lg border flex items-center justify-between cursor-pointer transition-all ${
                    selectedElementId === el.id
                      ? "bg-theme-primary/15 border-theme-primary text-theme-primary font-semibold"
                      : "bg-theme-surface-2 border-theme-divider text-theme-body hover:bg-theme-surface-3"
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs">
                    {el.type === "barcode" ? (
                      <Barcode size={14} className="text-theme-primary shrink-0" />
                    ) : (
                      <Type size={14} className="text-theme-muted shrink-0" />
                    )}
                    <span className="truncate max-w-[140px]">{el.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      handleToggleVisibility(el.id);
                    }}
                    className={`p-1 rounded text-xs ${
                      el.isVisible ? "text-theme-primary" : "text-theme-muted opacity-40"
                    }`}
                  >
                    <Eye size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Column: Live Visual Canvas Preview */}
        <main className="flex-1 flex flex-col items-center justify-center p-6 bg-theme-surface-2/40 overflow-auto relative">
          {/* Label Canvas Dimensions & Zoom/Grid Toolbar */}
          <div className="mb-4 flex flex-wrap items-center justify-center gap-3 text-xs text-theme-muted font-mono">
            <span>Canvas: {labelWidthMm}mm × {labelHeightMm}mm (300 DPI Thermal Scale)</span>
            <div className="inline-flex items-center gap-1 rounded-lg border border-theme-border bg-theme-surface-1 px-1.5 py-0.5">
              {[0.75, 1, 1.25, 1.5].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setCanvasZoom(z)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-bold transition ${
                    canvasZoom === z
                      ? "bg-theme-primary text-white"
                      : "text-theme-muted hover:text-theme-body"
                  }`}
                >
                  {Math.round(z * 100)}%
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowGrid((prev) => !prev)}
              aria-pressed={showGrid}
              className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold transition ${
                showGrid
                  ? "bg-theme-primary/10 border-theme-primary text-theme-primary"
                  : "bg-theme-surface-1 border-theme-border text-theme-muted"
              }`}
            >
              {showGrid ? "mm Grid: ON" : "mm Grid: OFF"}
            </button>
          </div>

          {/* Interactive Thermal Sticker Canvas */}
          <div
            style={{
              width: `${labelWidthMm * 8.5 * canvasZoom}px`,
              height: `${labelHeightMm * 8.5 * canvasZoom}px`,
              maxWidth: "900px",
              backgroundImage: showGrid
                ? `radial-gradient(circle, rgba(100,116,139,0.28) 1px, transparent 1px)`
                : undefined,
              backgroundSize: showGrid ? `${5 * 8.5 * canvasZoom}px ${5 * 8.5 * canvasZoom}px` : undefined,
            }}
            className="bg-white text-black rounded-sm border-2 border-theme-primary shadow-2xl relative overflow-hidden transition-all select-none p-2 shrink-0"
          >
            {elements
              .filter(el => el.isVisible)
              .map(el => {
                const isSelected = el.id === selectedElementId;
                const leftPx = el.xMm * 8.5 * canvasZoom;
                const topPx = el.yMm * 8.5 * canvasZoom;

                return (
                  <div
                    key={el.id}
                    onClick={() => setSelectedElementId(el.id)}
                    style={{
                      left: `${leftPx}px`,
                      top: `${topPx}px`,
                      fontSize: `${el.fontSizePt * 1.3 * canvasZoom}px`,
                      fontWeight: el.fontWeight === "extrabold" ? 900 : el.fontWeight === "bold" ? 700 : 400,
                      textAlign: el.textAlign,
                    }}
                    className={`absolute cursor-pointer leading-tight transition-all ${
                      isSelected
                        ? "outline-2 outline-dashed outline-theme-primary bg-theme-primary/10 z-10"
                        : "hover:outline-1 hover:outline-dashed hover:outline-gray-400"
                    }`}
                  >
                    {el.type === "barcode" ? (
                      <div className="flex flex-col items-center">
                        <ThermalBarcodeSvg
                          value={activeProduct.barcode || activeProduct.code}
                          widthMm={(el.widthMm || 44) * canvasZoom}
                          heightMm={(el.heightMm || 9) * canvasZoom}
                          showText={true}
                        />
                      </div>
                    ) : (
                      <span>{getElementValue(el)}</span>
                    )}
                  </div>
                );
              })}
          </div>

          {/* ZPL Raw Script Modal / Drawer */}
          {showZplCode && (
            <div className="absolute inset-x-4 bottom-4 h-64 bg-slate-900 text-slate-200 rounded-xl p-4 border border-slate-700 shadow-2xl font-mono text-xs overflow-auto flex flex-col">
              <div className="flex justify-between items-center mb-2 pb-2 border-b border-slate-800">
                <span className="font-bold text-emerald-400">Generated ZPL Industrial Script</span>
                <span className="text-slate-400 text-[11px]">{labelWidthMm}mm × {labelHeightMm}mm (203 DPI)</span>
              </div>
              <pre className="flex-1 overflow-auto text-emerald-300 select-text leading-relaxed">
                {generateZpl()}
              </pre>
            </div>
          )}
        </main>

        {/* Right Column: Element Property Inspector */}
        <aside className="w-80 bg-theme-surface-1 border-l border-theme-divider flex flex-col p-4 gap-4 overflow-y-auto shrink-0">
          <div className="flex items-center gap-2 border-b border-theme-divider pb-2">
            <Sliders size={16} className="text-theme-primary" />
            <h3 className="font-display font-bold text-xs text-theme-body uppercase tracking-wider">
              Element Inspector
            </h3>
          </div>

          {selectedElement && (
            <div className="space-y-3.5 text-xs">
              <div>
                <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                  Element Name
                </label>
                <div className="p-2 bg-theme-surface-2 rounded-lg font-semibold text-theme-body border border-theme-divider">
                  {selectedElement.label} ({selectedElement.field})
                </div>
              </div>

              {/* Position Coordinates (mm) */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                    X Position (mm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={labelWidthMm}
                    step="0.5"
                    value={selectedElement.xMm}
                    onChange={e => handleUpdateSelectedElement({ xMm: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2.5 font-mono text-theme-body text-center focus:outline-none focus:border-theme-focus"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                    Y Position (mm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={labelHeightMm}
                    step="0.5"
                    value={selectedElement.yMm}
                    onChange={e => handleUpdateSelectedElement({ yMm: parseFloat(e.target.value) || 0 })}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2.5 font-mono text-theme-body text-center focus:outline-none focus:border-theme-focus"
                  />
                </div>
              </div>

              {/* Typography */}
              {selectedElement.type !== "barcode" && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                        Font Size (pt)
                      </label>
                      <input
                        type="number"
                        min="5"
                        max="24"
                        value={selectedElement.fontSizePt}
                        onChange={e => handleUpdateSelectedElement({ fontSizePt: parseFloat(e.target.value) || 8 })}
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2.5 font-mono text-theme-body text-center focus:outline-none focus:border-theme-focus"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                        Font Weight
                      </label>
                      <select
                        value={selectedElement.fontWeight}
                        onChange={e => handleUpdateSelectedElement({ fontWeight: e.target.value as any })}
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2 text-theme-body focus:outline-none focus:border-theme-focus"
                      >
                        <option value="normal">Normal</option>
                        <option value="bold">Bold</option>
                        <option value="extrabold">Extra Bold</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                      Prefix & Suffix
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Prefix (e.g. MRP: ₹)"
                        value={selectedElement.prefix || ""}
                        onChange={e => handleUpdateSelectedElement({ prefix: e.target.value })}
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2 text-theme-body focus:outline-none focus:border-theme-focus text-[11px]"
                      />
                      <input
                        type="text"
                        placeholder="Suffix"
                        value={selectedElement.suffix || ""}
                        onChange={e => handleUpdateSelectedElement({ suffix: e.target.value })}
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2 text-theme-body focus:outline-none focus:border-theme-focus text-[11px]"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Barcode Dimensions */}
              {selectedElement.type === "barcode" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                      Width (mm)
                    </label>
                    <input
                      type="number"
                      min="10"
                      max={labelWidthMm}
                      value={selectedElement.widthMm || 44}
                      onChange={e => handleUpdateSelectedElement({ widthMm: parseFloat(e.target.value) || 44 })}
                      className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2.5 font-mono text-theme-body text-center focus:outline-none focus:border-theme-focus"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-mono text-theme-muted uppercase tracking-wider block mb-1">
                      Height (mm)
                    </label>
                    <input
                      type="number"
                      min="5"
                      max={labelHeightMm}
                      value={selectedElement.heightMm || 9}
                      onChange={e => handleUpdateSelectedElement({ heightMm: parseFloat(e.target.value) || 9 })}
                      className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg py-1.5 px-2.5 font-mono text-theme-body text-center focus:outline-none focus:border-theme-focus"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

export default VisualLabelDesigner;
