/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.32.0
 * Created      : 2026-07-10
 * Modified     : 2026-08-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Target UI    : Tag & Barcode Label Printing Studio (SMRITI 9 Professional Terminal)
 */

import React, { useState } from "react";
import { TagLabelPrintingTab } from "./barcode/TagLabelPrintingTa.tsx";
import { VisualLabelDesigner } from "./barcode/VisualLabelDesign.tsx";
import { BarcodeScriptGenerationView } from "./barcode/BarcodeScriptGenVi.tsx";
import { PrintLabelsStudio } from "./barcode/PrintLabelsStudio.tsx";
import {
  BARCODE_STUDIO_TABS,
  getNextStudioTabId,
  type BarcodeStudioTabId,
} from "./barcode/barcodePrintHelpers.ts";
import { Product } from "../types.ts";
import { Printer, Sliders, Code, LayoutDashboard } from "lucide-react";
import { Badge } from "./ui/index.ts";

interface BarcodeStudioTabProps {
  currentUser?: { role: string; name: string } | null;
  products?: Product[];
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info") => void;
  onClose?: () => void;
}

const TAB_ICONS: Record<BarcodeStudioTabId, React.ReactNode> = {
  "print-studio": <LayoutDashboard size={14} />,
  "visual-designer": <Sliders size={14} />,
  "batch-print": <Printer size={14} />,
  "script-compiler": <Code size={14} />,
};

export const BarcodeStudioTab: React.FC<BarcodeStudioTabProps> = ({
  currentUser,
  products = [],
  onNotification,
  onClose
}) => {
  const [subTab, setSubTab] = useState<BarcodeStudioTabId>("print-studio");
  const activeMeta = BARCODE_STUDIO_TABS.find((t) => t.id === subTab) ?? BARCODE_STUDIO_TABS[0];

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const next = getNextStudioTabId(subTab, event.key);
    if (!next) return;
    event.preventDefault();
    setSubTab(next);
    const nextButton = document.getElementById(`barcode-studio-tab-${next}`);
    nextButton?.focus();
  };

  return (
    <div className="h-full flex flex-col bg-theme-base text-theme-body select-none overflow-hidden">
      {/* Unified Studio Sub-Navigation Bar */}
      <div className="min-h-11 bg-theme-surface-1 border-b border-theme-divider px-3 md:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 z-30">
        <div
          role="tablist"
          aria-label="Barcode studio workspaces"
          className="flex items-center gap-1 overflow-x-auto max-w-full"
        >
          {BARCODE_STUDIO_TABS.map((tab) => {
            const selected = subTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`barcode-studio-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`barcode-studio-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setSubTab(tab.id)}
                onKeyDown={handleTabKeyDown}
                title={tab.guidance}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  selected
                    ? "bg-theme-primary text-white shadow-sm font-bold"
                    : "text-theme-muted hover:text-theme-body hover:bg-theme-surface-2"
                }`}
              >
                {TAB_ICONS[tab.id]}
                <span>{tab.label}</span>
                <Badge
                  tone={selected ? "neutral" : "info"}
                  className={selected ? "!bg-white/20 !text-white !border-white/30" : ""}
                >
                  {tab.badge}
                </Badge>
              </button>
            );
          })}
        </div>

        <div className="hidden lg:flex items-center gap-2 text-[11px] text-theme-muted">
          <span>{activeMeta.guidance}</span>
          <span className="font-mono text-[10px] opacity-75">v6.99</span>
        </div>
      </div>

      {/* Main SubTab Content Area */}
      <div
        id={`barcode-studio-panel-${subTab}`}
        role="tabpanel"
        aria-labelledby={`barcode-studio-tab-${subTab}`}
        className="flex-1 overflow-hidden"
      >
        {subTab === "print-studio" && (
          <PrintLabelsStudio
            currentUser={currentUser}
            onNotification={onNotification}
            onNavigateToDesigner={() => setSubTab("visual-designer")}
          />
        )}

        {subTab === "visual-designer" && (
          <VisualLabelDesigner
            onBackToPrinting={() => setSubTab("print-studio")}
            onNotification={onNotification}
          />
        )}

        {subTab === "batch-print" && (
          <TagLabelPrintingTab
            currentUser={currentUser}
            products={products}
            onNotification={onNotification}
            onClose={onClose}
          />
        )}

        {subTab === "script-compiler" && (
          <BarcodeScriptGenerationView
            onBackToPrinting={() => setSubTab("print-studio")}
            onNotification={onNotification}
          />
        )}
      </div>
    </div>
  );
};

export default BarcodeStudioTab;
