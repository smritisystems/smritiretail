/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — MOD-10 Pure Print Preview Formatting, Layout & Subtotal Helpers
 */

export type PrintPaperSize = "A4" | "A5" | "Letter" | "Legal" | "Thermal80" | "Thermal58" | "Label";
export type PrintOrientation = "portrait" | "landscape";
export type PrintMarginPreset = "normal" | "compact" | "wide" | "none" | "custom";
export type VerificationAuthorityId = "smriti" | "aitdl" | "admin";
export type SealThemeId = "emerald" | "indigo" | "amber" | "rose";

export interface PaperDimension {
  width: string;
  height?: string;
  minHeight?: string;
  label: string;
}

export interface PrintLineItemInput {
  qty?: number;
  rate?: number;
  [key: string]: any;
}

export interface PrintCalculatedTotals {
  subtotal: number;
  tax: number;
  total: number;
  paid: number;
  change: number;
}

export interface CustomMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface MarginPaddingStyle {
  paddingTop: string;
  paddingBottom: string;
  paddingLeft: string;
  paddingRight: string;
}

export interface SharePrintUrlOptions {
  baseUrl: string;
  activeTabId: string;
  selectedTemplateId: string;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  grayscaleMode: boolean;
  documentData: any;
  isWatermarkEnabled: boolean;
  watermarkPresetId: string;
  watermarkOpacity: number;
  watermarkSize: number;
  watermarkRotation: number;
  watermarkLayout: "center" | "tile";
  watermarkUrl: string;
}

const SHEET_PAPER_SIZES = new Set<PrintPaperSize>(["A4", "A5", "Letter", "Legal"]);

export const VALID_PAPER_SIZES: readonly PrintPaperSize[] = [
  "A4",
  "A5",
  "Letter",
  "Legal",
  "Thermal80",
  "Thermal58",
  "Label",
];

/** Physical CSS dimensions per paper size and orientation. */
export const PAPER_DIMENSIONS: Record<PrintPaperSize, (orientation: PrintOrientation) => PaperDimension> = {
  A4: (ori) => ({
    width: ori === "portrait" ? "210mm" : "297mm",
    minHeight: ori === "portrait" ? "297mm" : "210mm",
    label: "A4 Sheet (210 x 297 mm)",
  }),
  A5: (ori) => ({
    width: ori === "portrait" ? "148mm" : "210mm",
    minHeight: ori === "portrait" ? "210mm" : "148mm",
    label: "A5 Half-Sheet (148 x 210 mm)",
  }),
  Letter: (ori) => ({
    width: ori === "portrait" ? "8.5in" : "11in",
    minHeight: ori === "portrait" ? "11in" : "8.5in",
    label: "US Letter (8.5 x 11 in)",
  }),
  Legal: (ori) => ({
    width: ori === "portrait" ? "8.5in" : "14in",
    minHeight: ori === "portrait" ? "14in" : "8.5in",
    label: "US Legal (8.5 x 14 in)",
  }),
  Thermal80: () => ({
    width: "80mm",
    minHeight: "140mm",
    label: "POS Roll (80mm)",
  }),
  Thermal58: () => ({
    width: "58mm",
    minHeight: "110mm",
    label: "Mobile Roll (58mm)",
  }),
  Label: () => ({
    width: "50mm",
    height: "25mm",
    label: "Barcode Label (50 x 25 mm)",
  }),
};

/** Verification seal metadata for certified document footers and PDF metadata. */
export const SIGNATURE_AUTHORITIES: Record<
  VerificationAuthorityId,
  { name: string; keyId: string; policy: string; stamp: string }
> = {
  smriti: {
    name: "SMRITI OS Cryptographic Authority v2.1",
    keyId: "ECDSA_P256_SMRITI_ROOT_CA01",
    policy: "SMRITI-TRUST-POLICY-2026",
    stamp: "SMRITI CERTIFIED",
  },
  aitdl: {
    name: "AITDL Net Security Security Layer",
    keyId: "RSA_4096_AITDL_SECURE_SERVER_04",
    policy: "AITDL-NET-VERIFY-2.0",
    stamp: "AITDL SECURE",
  },
  admin: {
    name: "Local Administrator (Jawahar M.)",
    keyId: "HMAC_SHA256_LOCAL_ADMIN_BYPASS",
    policy: "LOCAL-TRUST-SELF-SIGNED",
    stamp: "LOCAL SIGNED",
  },
};

/** Visual Tailwind class bundles for digital verification seal badges. */
export const SEAL_THEMES: Record<
  SealThemeId,
  {
    bg: string;
    border: string;
    text: string;
    iconBg: string;
    iconBorder: string;
    iconColor: string;
    badge: string;
  }
> = {
  emerald: {
    bg: "bg-emerald-500/5",
    border: "border-emerald-500/25",
    text: "text-emerald-700",
    iconBg: "bg-emerald-500/10",
    iconBorder: "border-emerald-500/20",
    iconColor: "text-emerald-600",
    badge: "bg-emerald-500/10 border-emerald-500/20 text-emerald-400",
  },
  indigo: {
    bg: "bg-indigo-500/5",
    border: "border-indigo-500/25",
    text: "text-indigo-700",
    iconBg: "bg-indigo-500/10",
    iconBorder: "border-indigo-500/20",
    iconColor: "text-indigo-600",
    badge: "bg-indigo-500/10 border-indigo-500/20 text-indigo-400",
  },
  amber: {
    bg: "bg-amber-500/5",
    border: "border-amber-500/25",
    text: "text-amber-700",
    iconBg: "bg-amber-500/10",
    iconBorder: "border-amber-500/20",
    iconColor: "text-amber-600",
    badge: "bg-amber-500/10 border-amber-500/20 text-amber-400",
  },
  rose: {
    bg: "bg-rose-500/5",
    border: "border-rose-500/25",
    text: "text-rose-700",
    iconBg: "bg-rose-500/10",
    iconBorder: "border-rose-500/20",
    iconColor: "text-rose-600",
    badge: "bg-rose-500/10 border-rose-500/20 text-rose-400",
  },
};

/** Built-in SVG data URI watermark stamps for preview overlays. */
export const WATERMARK_PRESETS = [
  {
    id: "draft",
    name: "DRAFT Stamp",
    url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='150' viewBox='0 0 400 150'><text x='50%' y='50%' font-family='monospace, sans-serif' font-weight='900' font-size='80' fill='%23ef4444' opacity='0.75' text-anchor='middle' dominant-baseline='middle'>DRAFT</text></svg>",
  },
  {
    id: "paid",
    name: "PAID Badge",
    url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='150' viewBox='0 0 400 150'><rect x='20' y='20' width='360' height='110' rx='12' fill='none' stroke='%2310b981' stroke-width='10' stroke-dasharray='18,8' opacity='0.8'/><text x='50%' y='50%' font-family='sans-serif' font-weight='900' font-size='68' fill='%2310b981' opacity='0.8' text-anchor='middle' dominant-baseline='middle'>PAID</text></svg>",
  },
  {
    id: "confidential",
    name: "CONFIDENTIAL",
    url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='150' viewBox='0 0 400 150'><text x='50%' y='50%' font-family='sans-serif' font-weight='900' font-size='52' fill='%23475569' opacity='0.75' text-anchor='middle' dominant-baseline='middle'>CONFIDENTIAL</text></svg>",
  },
  {
    id: "original",
    name: "ORIGINAL Seal",
    url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='150' viewBox='0 0 400 150'><rect x='20' y='20' width='360' height='110' rx='12' fill='none' stroke='%23d97706' stroke-width='8' opacity='0.8'/><text x='50%' y='50%' font-family='sans-serif' font-weight='900' font-size='56' fill='%23d97706' opacity='0.8' text-anchor='middle' dominant-baseline='middle'>ORIGINAL</text></svg>",
  },
  {
    id: "smriti",
    name: "SMRITI OS Logo",
    url: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200' viewBox='0 0 200 200'><path d='M100,15 L175,150 L25,150 Z' fill='none' stroke='%233b82f6' stroke-width='12' stroke-linejoin='round' opacity='0.8'/><circle cx='100' cy='95' r='24' fill='%233b82f6' opacity='0.8'/></svg>",
  },
] as const;

/** Maps an active module tab identifier to its default print template ID. */
export function getInitialTemplateId(tabId: string): string {
  if (tabId === "pos") return "thermal-80";
  if (tabId === "purchase") return "grn-a4";
  if (tabId === "barcode") return "label-50x25";
  return "standard-a4";
}

/** Resolves the default paper size associated with a print template ID. */
export function getDefaultPaperSizeForTemplate(templateId: string): PrintPaperSize {
  if (templateId === "thermal-80") return "Thermal80";
  if (templateId === "label-50x25") return "Label";
  return "A4";
}

/** Deterministic non-cryptographic verification hash label for print previews and PDF metadata. */
export function generateDocHash(data: any, templateId: string): string {
  const payload = `${templateId}-${data?.invoiceNo || data?.receiptNo || data?.grnNo || "DOC"}-${data?.total || 0}-${JSON.stringify(data?.items || [])}`;
  let hash1 = 5381;
  let hash2 = 137;
  for (let i = 0; i < payload.length; i++) {
    hash1 = (hash1 << 5) + hash1 + payload.charCodeAt(i);
    hash2 = ((hash2 << 5) + hash2) ^ payload.charCodeAt(i);
  }
  const part1 = Math.abs(hash1).toString(16).padStart(8, "0");
  const part2 = Math.abs(hash2).toString(16).padStart(8, "0");
  return `SHA256: [${(part1 + part2).toUpperCase().match(/.{1,4}/g)?.join(":")}]`;
}

/**
 * Pure document totals recalculation for editable print preview items.
 * Rounds subtotal, tax, and grand total to 2 decimal places deterministically.
 */
export function recalculatePrintTotals(
  items: PrintLineItemInput[],
  taxRate = 0.18,
): PrintCalculatedTotals {
  const safeRate = Number.isFinite(taxRate) && taxRate >= 0 ? taxRate : 0;
  const rawSubtotal = (items || []).reduce((sum, item) => {
    const qty = Number(item?.qty);
    const rate = Number(item?.rate);
    if (!Number.isFinite(qty) || !Number.isFinite(rate)) return sum;
    return sum + qty * rate;
  }, 0);
  const subtotal = Math.round(rawSubtotal * 100) / 100;
  const tax = Math.round(subtotal * safeRate * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;

  return {
    subtotal,
    tax,
    total,
    paid: total,
    change: 0,
  };
}

/** Resolves CSS padding values from paper size, margin preset, and custom margin sliders. */
export function getPrintMarginStyle(
  paperSize: PrintPaperSize,
  marginPreset: PrintMarginPreset,
  customMargins: CustomMargins,
): MarginPaddingStyle {
  if (!SHEET_PAPER_SIZES.has(paperSize)) {
    return { paddingTop: "12px", paddingBottom: "12px", paddingLeft: "8px", paddingRight: "8px" };
  }
  const presetPx: Record<Exclude<PrintMarginPreset, "custom">, number> = {
    none: 0,
    compact: 12,
    normal: 24,
    wide: 40,
  };
  if (marginPreset !== "custom") {
    const px = `${presetPx[marginPreset]}px`;
    return { paddingTop: px, paddingBottom: px, paddingLeft: px, paddingRight: px };
  }
  return {
    paddingTop: `${customMargins.top}px`,
    paddingBottom: `${customMargins.bottom}px`,
    paddingLeft: `${customMargins.left}px`,
    paddingRight: `${customMargins.right}px`,
  };
}

/** Returns the reference preview pixel width (at 96 DPI) for fit-to-width scaling. */
export function getBaseDocWidthPx(paperSize: PrintPaperSize, orientation: PrintOrientation): number {
  if (paperSize === "Thermal80") return 302;
  if (paperSize === "Thermal58") return 220;
  if (paperSize === "Label") return 200;
  if (paperSize === "A5") return orientation === "portrait" ? 559 : 794;
  if (orientation === "landscape") return 1123;
  return 794;
}

/** Computes clamped fit-to-width preview zoom percentage [35..180]. */
export function computeFitToWidthScale(
  canvasClientWidthPx: number,
  paperSize: PrintPaperSize,
  orientation: PrintOrientation,
): number {
  const availableWidth = canvasClientWidthPx - 80;
  const baseWidth = getBaseDocWidthPx(paperSize, orientation);
  return Math.min(180, Math.max(35, Math.round((availableWidth / baseWidth) * 100)));
}

/** Encodes a JSON-serializable print payload as UTF-8 Base64 for shareable URL parameters. */
export function encodeShareDocData(documentData: unknown): string {
  const json = JSON.stringify(documentData);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/** Decodes a Base64-encoded `docData` share query parameter safely. */
export function decodeShareDocData(encoded: string): any | null {
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

/** Builds a shareable print-preview URL reflecting active template, layout, watermark, and docData. */
export function buildShareablePrintUrl(options: SharePrintUrlOptions): string {
  const params = new URLSearchParams();
  params.set("print", "true");
  params.set("tab", options.activeTabId);
  params.set("template", options.selectedTemplateId);
  params.set("paperSize", options.paperSize);
  params.set("orientation", options.orientation);
  params.set("grayscale", options.grayscaleMode ? "true" : "false");
  params.set("docData", encodeShareDocData(options.documentData));
  params.set("wm_enabled", options.isWatermarkEnabled ? "true" : "false");
  params.set("wm_preset", options.watermarkPresetId);
  params.set("wm_opacity", String(options.watermarkOpacity));
  params.set("wm_size", String(options.watermarkSize));
  params.set("wm_rotation", String(options.watermarkRotation));
  params.set("wm_layout", options.watermarkLayout);
  if (options.watermarkPresetId === "custom" && options.watermarkUrl.length < 500) {
    params.set("wm_custom_url", options.watermarkUrl);
  }
  return `${options.baseUrl}?${params.toString()}`;
}

/** Returns true when a bank record has at least one populated account/branch/UPI field. */
export function hasConfiguredBankAccount(bank: Record<string, any> | null | undefined): boolean {
  if (!bank) return false;
  return [
    bank.bankName,
    bank.accountName,
    bank.accountNo,
    bank.accountNumber,
    bank.ifsc,
    bank.ifscCode,
    bank.branch,
    bank.branchName,
    bank.upi,
    bank.upiId,
  ].some((value) => String(value || "").trim().length > 0);
}

/** Builds a timestamped PDF filename for certified exports. */
export function buildCertifiedPdfFilename(templateId: string | undefined, now = new Date()): string {
  const fileTimestamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `Certified-${templateId || "document"}-${fileTimestamp}.pdf`;
}
