/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Track 1D — Fast Raw ESC/POS 40/80-Col Thermal Receipt DSL Engine
 */

export type ThermalWidthCols = 40 | 80;

export interface ThermalReceiptItemInput {
  name: string;
  sku?: string;
  hsnCode?: string;
  qty: number;
  rate: number;
  discount?: number;
  taxRate?: number;
  taxAmount?: number;
  lineTotal: number;
}

export interface ThermalTaxSlabInput {
  taxRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

export interface ThermalTenderInput {
  mode: string;
  amount: number;
  reference?: string;
}

export interface ThermalReceiptDslInput {
  widthCols: ThermalWidthCols;
  storeName: string;
  branchName?: string;
  storeAddress?: string;
  storeGstin?: string;
  storePhone?: string;
  documentTitle?: string;
  invoiceNo: string;
  invoiceDate: string;
  registerCode?: string;
  cashierName?: string;
  customerName?: string;
  customerPhone?: string;
  customerGstin?: string;
  isInterstate?: boolean;
  isTaxInclusive?: boolean;
  items: ThermalReceiptItemInput[];
  taxSlabs?: ThermalTaxSlabInput[];
  tenders?: ThermalTenderInput[];
  subtotal: number;
  totalDiscount?: number;
  totalTax: number;
  roundOff?: number;
  grandTotal: number;
  tenderedAmount?: number;
  changeDue?: number;
  footerNote?: string;
}

function fmtMoney(v: number | undefined): string {
  return (Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100).toFixed(2);
}

function fmtQty(v: number | undefined): string {
  const n = Number(v || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, "");
}

function clip(text: string, width: number): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean.length <= width) return clean;
  if (width <= 1) return clean.slice(0, width);
  return `${clean.slice(0, width - 1)}.`;
}

function wrapLines(text: string, width: number): string[] {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const words = clean.split(" ");
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if (w.length > width) {
      if (cur) {
        out.push(cur);
        cur = "";
      }
      for (let i = 0; i < w.length; i += width) {
        out.push(w.slice(i, i + width));
      }
    } else if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= width) {
      cur = `${cur} ${w}`;
    } else {
      out.push(cur);
      cur = w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function center(text: string, width: number): string {
  const s = clip(text, width);
  const padTotal = Math.max(0, width - s.length);
  const left = Math.floor(padTotal / 2);
  const right = padTotal - left;
  return `${" ".repeat(left)}${s}${" ".repeat(right)}`.slice(0, width);
}

function lr(left: string, right: string, width: number): string {
  const r = clip(right, width);
  const maxLeft = Math.max(0, width - r.length - 1);
  const l = clip(left, maxLeft);
  const gap = Math.max(1, width - l.length - r.length);
  return `${l}${" ".repeat(gap)}${r}`.slice(0, width);
}

function padLeft(val: string, width: number): string {
  return val.length >= width ? val.slice(0, width) : `${" ".repeat(width - val.length)}${val}`;
}

function padRight(val: string, width: number): string {
  return val.length >= width ? val.slice(0, width) : `${val}${" ".repeat(width - val.length)}`;
}

function deriveSlabs(input: ThermalReceiptDslInput): ThermalTaxSlabInput[] {
  if (input.taxSlabs && input.taxSlabs.length > 0) return input.taxSlabs;
  const buckets = new Map<number, { taxable: number; tax: number }>();
  const inclusive = input.isTaxInclusive !== false;
  for (const it of input.items) {
    const rate = Math.round(Number(it.taxRate || 0) * 100) / 100;
    const tax = Number(it.taxAmount || 0);
    const total = Number(it.lineTotal || 0);
    const taxable = inclusive ? total - tax : total;
    const cur = buckets.get(rate) || { taxable: 0, tax: 0 };
    cur.taxable += taxable;
    cur.tax += tax;
    buckets.set(rate, cur);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, agg]) => {
      const taxTot = Math.round(agg.tax * 100) / 100;
      const half = Math.round((taxTot / 2) * 100) / 100;
      return {
        taxRate: rate,
        taxableValue: Math.round(agg.taxable * 100) / 100,
        cgst: input.isInterstate ? 0 : half,
        sgst: input.isInterstate ? 0 : Math.round((taxTot - half) * 100) / 100,
        igst: input.isInterstate ? taxTot : 0,
        totalTax: taxTot,
      };
    });
}

export function renderThermalReceiptLines(input: ThermalReceiptDslInput): string[] {
  const w: ThermalWidthCols = input.widthCols === 40 ? 40 : 80;
  const hr = "-".repeat(w);
  const dbl = "=".repeat(w);
  const lines: string[] = [];

  // 1. Header
  lines.push(center((input.storeName || "SMRITI RETAIL STORE").toUpperCase(), w));
  if (input.branchName) lines.push(center(input.branchName, w));
  if (input.storeAddress) {
    for (const ln of wrapLines(input.storeAddress, w)) {
      lines.push(center(ln, w));
    }
  }
  if (input.storeGstin) lines.push(center(`GSTIN: ${input.storeGstin}`, w));
  if (input.storePhone) lines.push(center(`Ph: ${input.storePhone}`, w));
  lines.push(dbl);
  lines.push(center((input.documentTitle || "TAX INVOICE").toUpperCase(), w));
  lines.push(hr);

  // 2. Metadata
  lines.push(lr(`Bill: ${input.invoiceNo}`, `Dt: ${input.invoiceDate}`, w));
  if (input.registerCode || input.cashierName) {
    lines.push(lr(`Till: ${input.registerCode || "-"}`, `By: ${input.cashierName || "Cashier"}`, w));
  }
  const custLine = `Cust: ${input.customerName || "Walk-in Customer"}`;
  lines.push(input.customerPhone ? lr(custLine, input.customerPhone, w) : clip(custLine, w));
  if (input.customerGstin) lines.push(clip(`Cust GSTIN: ${input.customerGstin}`, w));
  lines.push(hr);

  // 3. Fixed-Width Item Table
  let totalQty = 0;
  if (w === 40) {
    lines.push(padRight("ITEM / PARTICULARS", 40));
    lines.push(`${padLeft("QTY", 5)} ${padLeft("RATE", 9)} ${padLeft("DISC", 8)} ${padLeft("AMOUNT", 15)}`);
    lines.push(hr);
    input.items.forEach((it, idx) => {
      totalQty += Number(it.qty || 0);
      const title = `${idx + 1}.${it.name}${it.hsnCode ? ` [${it.hsnCode}]` : ""}`;
      lines.push(clip(title, 40));
      const discStr = Number(it.discount || 0) > 0 ? fmtMoney(it.discount) : "-";
      lines.push(
        `${padLeft(fmtQty(it.qty), 5)} ${padLeft(fmtMoney(it.rate), 9)} ${padLeft(discStr, 8)} ${padLeft(fmtMoney(it.lineTotal), 15)}`.slice(0, 40),
      );
    });
  } else {
    lines.push(
      `${padLeft("SN", 2)} ${padRight("ITEM DESCRIPTION", 30)} ${padRight("HSN", 8)} ${padLeft("QTY", 6)} ${padLeft("RATE", 10)} ${padLeft("DISC", 8)} ${padLeft("AMOUNT", 10)}`,
    );
    lines.push(hr);
    input.items.forEach((it, idx) => {
      totalQty += Number(it.qty || 0);
      const discStr = Number(it.discount || 0) > 0 ? fmtMoney(it.discount) : "-";
      lines.push(
        `${padLeft(String(idx + 1), 2)} ${padRight(clip(it.name, 30), 30)} ${padRight(clip(it.hsnCode || "-", 8), 8)} ${padLeft(fmtQty(it.qty), 6)} ${padLeft(fmtMoney(it.rate), 10)} ${padLeft(discStr, 8)} ${padLeft(fmtMoney(it.lineTotal), 10)}`.slice(0, 80),
      );
    });
  }
  lines.push(hr);

  // 4. Totals & GST Slab Summary
  lines.push(lr(`Items: ${input.items.length}  Qty: ${fmtQty(totalQty)}`, `Subtotal: ${fmtMoney(input.subtotal)}`, w));
  if (Number(input.totalDiscount || 0) > 0) {
    lines.push(lr("Total Discount", `-${fmtMoney(input.totalDiscount)}`, w));
  }
  if (Math.round(Number(input.roundOff || 0) * 100) !== 0) {
    const ro = Number(input.roundOff || 0);
    lines.push(lr("Round Off", ro > 0 ? `+${fmtMoney(ro)}` : fmtMoney(ro), w));
  }
  lines.push(dbl);
  lines.push(lr("NET PAYABLE (INR)", fmtMoney(input.grandTotal), w));
  lines.push(dbl);

  const slabs = deriveSlabs(input);
  if (slabs.length > 0) {
    lines.push(clip("GST TAX SLAB SUMMARY", w));
    if (w === 40) {
      if (input.isInterstate) {
        lines.push(`${padLeft("GST%", 5)} ${padLeft("TAXABLE", 11)} ${padLeft("IGST", 10)} ${padLeft("TAX", 11)}`);
        for (const s of slabs) {
          lines.push(
            `${padLeft(`${fmtQty(s.taxRate)}%`, 5)} ${padLeft(fmtMoney(s.taxableValue), 11)} ${padLeft(fmtMoney(s.igst), 10)} ${padLeft(fmtMoney(s.totalTax), 11)}`.slice(0, 40),
          );
        }
      } else {
        lines.push(`${padLeft("GST%", 5)} ${padLeft("TAXABLE", 11)} ${padLeft("CGST", 10)} ${padLeft("SGST", 11)}`);
        for (const s of slabs) {
          lines.push(
            `${padLeft(`${fmtQty(s.taxRate)}%`, 5)} ${padLeft(fmtMoney(s.taxableValue), 11)} ${padLeft(fmtMoney(s.cgst), 10)} ${padLeft(fmtMoney(s.sgst), 11)}`.slice(0, 40),
          );
        }
      }
    } else if (input.isInterstate) {
      lines.push(`${padLeft("SLAB", 6)} ${padLeft("TAXABLE VALUE", 18)} ${padLeft("IGST AMT", 18)} ${padLeft("TOTAL TAX", 35)}`);
      for (const s of slabs) {
        lines.push(
          `${padLeft(`${fmtQty(s.taxRate)}%`, 6)} ${padLeft(fmtMoney(s.taxableValue), 18)} ${padLeft(fmtMoney(s.igst), 18)} ${padLeft(fmtMoney(s.totalTax), 35)}`.slice(0, 80),
        );
      }
    } else {
      lines.push(`${padLeft("SLAB", 6)} ${padLeft("TAXABLE VALUE", 18)} ${padLeft("CGST AMT", 16)} ${padLeft("SGST AMT", 16)} ${padLeft("TOTAL TAX", 20)}`);
      for (const s of slabs) {
        lines.push(
          `${padLeft(`${fmtQty(s.taxRate)}%`, 6)} ${padLeft(fmtMoney(s.taxableValue), 18)} ${padLeft(fmtMoney(s.cgst), 16)} ${padLeft(fmtMoney(s.sgst), 16)} ${padLeft(fmtMoney(s.totalTax), 20)}`.slice(0, 80),
        );
      }
    }
    lines.push(lr(input.isTaxInclusive !== false ? "Total GST Included" : "Total GST", fmtMoney(input.totalTax), w));
    lines.push(hr);
  }

  // 5. Tender Breakdown
  if (input.tenders && input.tenders.length > 0) {
    lines.push(clip("TENDER DETAILS", w));
    for (const t of input.tenders) {
      const label = `  ${t.mode.toUpperCase()}${t.reference ? ` (${t.reference})` : ""}`;
      lines.push(lr(label, fmtMoney(t.amount), w));
    }
  }
  if (Number(input.tenderedAmount || 0) > 0) {
    lines.push(lr("Amount Tendered", fmtMoney(input.tenderedAmount), w));
  }
  if (Number(input.changeDue || 0) > 0) {
    lines.push(lr("Change Returned", fmtMoney(input.changeDue), w));
  }
  lines.push(hr);

  // 6. Footer
  for (const ln of wrapLines(input.footerNote || "Thank you for shopping with us!", w)) {
    lines.push(center(ln, w));
  }
  lines.push(center("SMRITI Retail OS · Fast-Thermal", w));

  return lines.map((ln) => ln.slice(0, w));
}

export function renderThermalReceiptText(input: ThermalReceiptDslInput): string {
  return renderThermalReceiptLines(input).join("\n");
}

export function buildEscPosPlainStream(input: ThermalReceiptDslInput): string {
  const lines = renderThermalReceiptLines(input);
  const escInit = "\x1b@";
  const escHeaderOn = "\x1ba\x01\x1bE\x01";
  const escHeaderOff = "\x1bE\x00\x1ba\x00";
  const escCut = "\n\n\n\n\x1dV\x42\x03";
  if (lines.length === 0) return `${escInit}${escCut}`;
  return `${escInit}${escHeaderOn}${lines[0]}\n${escHeaderOff}${lines.slice(1).join("\n")}\n${escCut}`;
}
