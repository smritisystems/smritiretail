/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

export type BarcodeStudioTabId =
  | "print-studio"
  | "visual-designer"
  | "batch-print"
  | "script-compiler";

export interface BarcodeStudioTabMeta {
  id: BarcodeStudioTabId;
  label: string;
  badge: string;
  guidance: string;
}

export const BARCODE_STUDIO_TABS: BarcodeStudioTabMeta[] = [
  {
    id: "print-studio",
    label: "Print Labels Studio",
    badge: "Primary",
    guidance: "Unified multi-source PO, GRN & Item Master queue with sanitizer and live sheet/thermal print.",
  },
  {
    id: "visual-designer",
    label: "Visual Label Designer",
    badge: "Canvas",
    guidance: "Drag-and-drop thermal tag layout editor for mm-accurate label templates.",
  },
  {
    id: "batch-print",
    label: "Batch Tag & Barcode Printing",
    badge: "Classic Range / PT",
    guidance: "High-speed F2 stock range filter, .PT file import, and thermal roll portal printing.",
  },
  {
    id: "script-compiler",
    label: "PRN / ZPL Script Compiler",
    badge: "Raw Script",
    guidance: "Direct ZPL, TSPL, and DPL command generator for raw industrial printers.",
  },
];

/**
 * Keyboard navigation helper for horizontal WAI-ARIA tablists.
 */
export function getNextStudioTabId(
  current: BarcodeStudioTabId,
  key: string
): BarcodeStudioTabId | null {
  const ids = BARCODE_STUDIO_TABS.map((t) => t.id);
  const idx = ids.indexOf(current);
  if (idx < 0) return null;
  if (key === "ArrowRight") return ids[(idx + 1) % ids.length];
  if (key === "ArrowLeft") return ids[(idx - 1 + ids.length) % ids.length];
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  return null;
}

/**
 * Normalizes a tag print count to a safe bounded positive integer [1..10000].
 */
export function normalizeBarcodePrintCount(rawQty: number | string | undefined): number {
  const parsed = typeof rawQty === "string" ? parseInt(rawQty, 10) : Number(rawQty);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(10000, Math.floor(parsed));
}

/**
 * Formats an MRP display string consistently across print studios.
 */
export function formatBarcodeMrpTag(mrp: number | undefined, includeTaxes = true): string {
  const safe = Number.isFinite(mrp) && (mrp ?? 0) > 0 ? Number(mrp) : 0;
  const formatted = Number.isInteger(safe) ? `${safe}/-` : `${safe.toFixed(2)}/-`;
  return includeTaxes ? `MRP: ₹${formatted} (Incl. of all taxes)` : `MRP: ₹${formatted}`;
}
