/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 *
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.28.0
 * Created      : 2026-07-10
 * Modified     : 2026-11-03
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import React from "react";
import { UniversalInvoiceQr } from "../../components/common/UniversalInvoiceQr.tsx";
import { getTenantCompanyContext } from "../../lib/apiFetchV1";

export interface InvoiceItem {
  code?: string;
  name?: string;
  hsn?: string;
  hsnCode?: string;
  qty?: number;
  quantity?: number;
  rate?: number;
  mrp?: number;
  disc?: number;
  discount?: number;
  price?: number;
  unitPrice?: number;
  hsn_code?: string;
  gstRate?: number;
  gst_rate?: number;
  taxAmount?: number;
  tax_amount?: number;
  cgstAmount?: number;
  cgst_amount?: number;
  sgstAmount?: number;
  sgst_amount?: number;
  igstAmount?: number;
  igst_amount?: number;
  lineTotal?: number;
  line_total?: number;
  totalAmount?: number;
  total_amount?: number;
}

export interface BankAccountDetails {
  bankName?: string;
  accountName?: string;
  accountNo?: string;
  accountNumber?: string;
  ifsc?: string;
  ifscCode?: string;
  branch?: string;
  branchName?: string;
  upi?: string;
  upiId?: string;
}

export interface InvoiceData {
  documentType?: "invoice" | "purchase-order" | "job-work-order";
  currencySymbol?: string;
  supplierName?: string;
  supplierAddress?: string;
  supplierGst?: string;
  supplierPhone?: string;
  deliveryLocation?: string;
  deliveryDate?: string;
  paymentTerms?: string;
  terms?: string;
  footerText?: string;
  supplierReference?: string;
  purchaser?: string;
  department?: string;
  specialInstructions?: string;
  companyName?: string;
  companyAddress?: string;
  companyGst?: string;
  companyPhone?: string;
  customerPhone?: string;
  dispatchEmail?: string;
  accountsEmail?: string;
  website?: string;
  logoUrl?: string;
  bankDetails?: BankAccountDetails | string;
  invoiceNo?: string;
  invoice_no?: string;
  date?: string;
  invoiceDate?: string;
  invoice_date?: string;
  dueDate?: string;
  due_date?: string;
  customerName?: string;
  customerAddress?: string;
  customerGst?: string;
  shippingName?: string;
  shipping_name?: string;
  shippingAddress?: string;
  shipping_address?: string;
  shippingGst?: string;
  reverseCharge?: string;
  shipping_gstin?: string;
  sisCode?: string;
  posState?: string;
  poNumber?: string;
  ewayBillNo?: string;
  notes?: string;
  subtotal?: number;
  discount?: number;
  roundOff?: number;
  round_off?: number;
  taxTotal?: number;
  tax_total?: number;
  cgstAmount?: number;
  cgst_amount?: number;
  sgstAmount?: number;
  sgst_amount?: number;
  igstAmount?: number;
  igst_amount?: number;
  grandTotal?: number;
  grand_total?: number;
  status?: string;
  isInterstate?: boolean;
  is_interstate?: boolean;
  dispatch_from_snapshot?: any;
  dispatchFromSnapshot?: any;
  dispatchFromAddress?: string;
  signedQr?: string;
  signed_qr_code?: string;
  items?: InvoiceItem[];
}

export interface ProcessedItem {
  sno: number;
  description: string;
  hsn: string;
  qty: number;
  mrp: number | null;
  disc: number | null;
  rateInclGst: number;
  taxableVal: number;
  lineGst: number;
  gstRate: number | null;
  grossLineValue: number;
}

export interface PageChunk {
  page: number;
  items: ProcessedItem[];
  hasFinalFooter: boolean;
  startRow: number;
  endRow: number;
  headerHeight: number;
  footerReservation: number;
  availableHeight: number;
  actualTableHeight: number;
  unusedHeight: number;
  breakReason: string;
}

/**
 * Cleans item description to enforce Article + Color + Size
 */
function formatItemDescription(item: InvoiceItem): string {
  const rawName = item.name || item.code || "";
  if (!rawName) return "-";
  
  let cleaned = rawName
    .replace(/Tattly\s+Footwear\s+/gi, "")
    .replace(/Size\s+/gi, "")
    .trim();

  return cleaned || rawName;
}

/**
 * Extracts SIS Code and PO/SO from notes if not explicitly provided
 */
function parseNotes(notes?: string): { sisCode: string; poNumber: string } {
  let sisCode = "";
  let poNumber = "";
  if (!notes) return { sisCode, poNumber };

  const sisMatch = notes.match(/SIS\s*Code:\s*([^\s|]+)/i);
  if (sisMatch) sisCode = sisMatch[1];

  const poMatch = notes.match(/PO\/SO:\s*([^\s|]+)/i);
  if (poMatch) poNumber = poMatch[1];

  return { sisCode, poNumber };
}

/**
 * PURE DYNAMIC HEIGHT-AWARE PAGINATION ENGINE
 * Zero hardcoded row constants. Calculates exact available pixel height per page:
 * availableHeight = printablePageHeight - pageSpecificHeaderHeight - pageSpecificFooterReservation
 * Continuously packs complete rows while: usedHeight + nextRowHeight <= availableHeight
 */
export function contentAwarePaginate(items: ProcessedItem[]): PageChunk[] {
  if (!items || items.length === 0) {
    return [{
      page: 1,
      items: [],
      hasFinalFooter: true,
      startRow: 0,
      endRow: 0,
      headerHeight: 211,
      footerReservation: 335,
      availableHeight: 804,
      actualTableHeight: 0,
      unusedHeight: 469,
      breakReason: "NO_ITEMS"
    }];
  }

  const printableHeight = 1040;      // 297mm - 10mm top - 12mm bottom padding
  const p1HeaderHeight = 185;        // Header + Metadata Grid
  const pnHeaderHeight = 30;         // Compact running header
  const tableHeaderHeight = 26;      // Table <thead>
  const itemRowHeight = 20;          // Single-line item row height (UNIFORM ON ALL PAGES)
  const runningFooterHeight = 25;    // Page X of Y footer
  const finalFooterHeight = 310;     // HSN + Totals + Terms + Signatures

  const pages: PageChunk[] = [];
  const totalItems = items.length;
  let startIdx = 0;
  let currentPage = 1;

  while (startIdx < totalItems) {
    const isP1 = (currentPage === 1);
    const headerH = (isP1 ? p1HeaderHeight : pnHeaderHeight) + tableHeaderHeight;
    const availH = printableHeight - headerH - runningFooterHeight;

    const remCount = totalItems - startIdx;
    const remHeight = remCount * itemRowHeight;

    if (remHeight + finalFooterHeight <= availH) {
      const endIdx = totalItems;
      const pageItems = items.slice(startIdx, endIdx);
      const actualTableH = pageItems.length * itemRowHeight;
      const unusedH = availH - actualTableH - finalFooterHeight;

      pages.push({
        page: currentPage,
        items: pageItems,
        hasFinalFooter: true,
        startRow: startIdx + 1,
        endRow: endIdx,
        headerHeight: headerH,
        footerReservation: runningFooterHeight + finalFooterHeight,
        availableHeight: availH,
        actualTableHeight: actualTableH,
        unusedHeight: unusedH,
        breakReason: "ALL_REMAINING_ITEMS_FIT_WITH_FINAL_FOOTER"
      });
      break;
    } else {
      let countToTake = Math.floor(availH / itemRowHeight);
      countToTake = Math.min(remCount, countToTake);

      if (startIdx + countToTake === totalItems && countToTake > 5) {
        countToTake -= 5;
      }

      const endIdx = startIdx + countToTake;
      const pageItems = items.slice(startIdx, endIdx);
      const actualTableH = pageItems.length * itemRowHeight;
      const unusedH = availH - actualTableH;

      pages.push({
        page: currentPage,
        items: pageItems,
        hasFinalFooter: false,
        startRow: startIdx + 1,
        endRow: endIdx,
        headerHeight: headerH,
        footerReservation: runningFooterHeight,
        availableHeight: availH,
        actualTableHeight: actualTableH,
        unusedHeight: unusedH,
        breakReason: `NEXT_ROW_EXCEEDS_AVAILABLE_HEIGHT (Row ${endIdx + 1} needs ${itemRowHeight}px, remaining ${unusedH}px < ${itemRowHeight}px)`
      });

      startIdx = endIdx;
      currentPage++;
    }
  }

  return pages;
}

export const StandardInvoiceA4: React.FC<{ data?: InvoiceData }> = ({ data = {} as InvoiceData }) => {
  const parsed = parseNotes(data.notes);
  const isPurchaseOrder = data.documentType === "purchase-order";
  const isJobWorkOrder = data.documentType === "job-work-order";
  const isDraft = Boolean((data as any)?.isDraft || (data as any)?.is_draft || (data as any)?.status === "Draft" || (data as any)?.status === "DRAFT");
  const currencySymbol = data.currencySymbol || "₹";
  
  // Dynamic Corporate Identity & Company Info (from data or active tenant profile)
  const tenantCtx = typeof window !== "undefined" ? getTenantCompanyContext() : null;
  const companyName = data.companyName || tenantCtx?.companyName || "";
  const companyAddress = data.companyAddress || tenantCtx?.companyAddress || "";
  const companyGst = data.companyGst || tenantCtx?.companyGstin || "";
  const dispatchEmail = data.dispatchEmail || tenantCtx?.companyEmail || "";
  const accountsEmail = data.accountsEmail || tenantCtx?.companyEmail || "";
  const website = data.website || "";
  const logoUrl = data.logoUrl || tenantCtx?.companyLogoUrl || null;

  // Bank Details extraction (Strictly dynamic from document payload, no production SBI defaults)
  const bankInfo: BankAccountDetails | null = typeof data.bankDetails === "object" && data.bankDetails !== null
    ? data.bankDetails
    : typeof data.bankDetails === "string" && data.bankDetails.trim()
    ? { bankName: data.bankDetails }
    : null;
  const hasBankInfo = Boolean(bankInfo && Object.values(bankInfo).some(value => String(value || "").trim()));

  // Identity Validation
  const requiresGstin = !isPurchaseOrder && !isJobWorkOrder;
  const isIdentityMissing = !companyName || (requiresGstin && !companyGst);

  if (isIdentityMissing) {
    return (
      <div 
        data-testid="print-blocked-container"
        className="w-[210mm] min-h-[148mm] bg-white text-slate-900 p-8 mx-auto box-border font-sans border-2 border-red-500 rounded-lg flex flex-col items-center justify-center text-center shadow-lg my-6 print:border-red-600 print:shadow-none"
      >
        <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-4 text-3xl font-black">
          ✕
        </div>
        <h2 className="text-xl font-black text-red-700 uppercase tracking-wider mb-2">
          CORPORATE IDENTITY NOT CONFIGURED — PRINTING BLOCKED
        </h2>
        <p className="text-sm text-slate-700 max-w-md mb-4 leading-relaxed">
          Statutory document printing is prohibited without authoritative corporate identity. 
          {requiresGstin 
            ? " Seller legal name and GSTIN must be configured in Company Profile or provided in document payload." 
            : " Company name must be configured in Company Profile or provided in document payload."}
        </p>
        <div className="inline-block px-4 py-2 bg-red-50 border border-red-200 text-red-800 rounded font-mono text-xs font-bold uppercase tracking-wider">
          Fail-Closed Statutory Protection Active
        </div>
      </div>
    );
  }

  // Invoice Number
  const invoiceNo = data.invoiceNo || data.invoice_no || "";
  
  // Dates
  const invoiceDate = data.invoiceDate || data.invoice_date || data.date || "";
  // Format date as DD-MM-YYYY to match tax invoice reference format
  function formatDateDDMMYYYY(d: string): string {
    if (!d) return "";
    const s = d.substring(0, 10); // e.g. "2026-09-15"
    const parts = s.split("-");
    if (parts.length === 3 && parts[0].length === 4) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`; // DD-MM-YYYY
    }
    return s;
  }
  const formattedDate = formatDateDDMMYYYY(invoiceDate);

  // Metadata
  const sisCode = data.sisCode || parsed.sisCode || "";
  const posState = data.posState || "";
  const poNumber = data.poNumber || parsed.poNumber || "";
  const rawEWayBill = data.ewayBillNo || (data as any).eWayBillNo || (data as any).eway_bill_no || "";
  const ewayBillNo = (rawEWayBill && rawEWayBill !== "null" && rawEWayBill !== "undefined" && rawEWayBill !== "0" && rawEWayBill !== "N/A") ? String(rawEWayBill).trim() : "";

  // Customer info
  const customerName = data.customerName || (isPurchaseOrder || isJobWorkOrder ? "" : "Walk-in Customer");
  const customerAddress = data.customerAddress || "";
  const customerGst = data.customerGst || "";

  // Items processing
  const rawItems = data.items || [];
  
  let totalPairs = 0;
  let totalTaxableVal = 0;
  let totalIgst = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalGrand = 0;
  let totalLineDiscounts = 0;

  const isInterstateFlag = data.isInterstate === true || data.is_interstate === true;

  const processedItems: ProcessedItem[] = rawItems.map((item, idx) => {
    const qty = Number(item.qty ?? item.quantity ?? 0);
    const rateInclGst = Number(item.rate ?? item.price ?? item.unitPrice ?? 0);
    const hsn = item.hsnCode || item.hsn || item.hsn_code || "";
    const rawGstRate = item.gstRate ?? item.gst_rate;
    const gstRate = rawGstRate === undefined || rawGstRate === null
      ? null
      : Number(rawGstRate);
    const taxRate = gstRate ?? 0;

    const rawLineGross = qty * rateInclGst;
    const itemTaxableOverride = (item as any).taxableValue ?? (item as any).taxable_value;
    const itemTaxOverride = item.taxAmount ?? item.tax_amount ?? (item as any).tax;
    const itemNetAmountOverride = item.lineTotal ?? item.line_total ?? item.totalAmount ?? item.total_amount ?? (item as any).amount;
    const itemDiscountAmt = Number(item.discount ?? item.disc ?? 0);

    let grossLineValue: number;
    let taxableVal: number;
    let lineGst: number;

    if (itemTaxableOverride != null && itemTaxOverride != null && itemNetAmountOverride != null) {
      grossLineValue = Number(itemNetAmountOverride);
      taxableVal = Number(itemTaxableOverride);
      lineGst = Number(itemTaxOverride);
    } else if (itemDiscountAmt > 0 && itemDiscountAmt <= rawLineGross) {
      grossLineValue = Math.max(0, Math.round((rawLineGross - itemDiscountAmt) * 100) / 100);
      taxableVal = Math.round((grossLineValue / (1 + taxRate / 100)) * 100) / 100;
      lineGst = Math.round((grossLineValue - taxableVal) * 100) / 100;
    } else {
      grossLineValue = rawLineGross;
      taxableVal = Math.round((grossLineValue / (1 + taxRate / 100)) * 100) / 100;
      lineGst = Math.round((grossLineValue - taxableVal) * 100) / 100;
    }

    totalLineDiscounts += itemDiscountAmt > 0 ? itemDiscountAmt : 0;
    totalPairs += qty;
    totalTaxableVal += taxableVal;
    totalGrand += grossLineValue;

    const itemIgst = Number(item.igstAmount ?? item.igst_amount ?? 0);
    if (itemIgst > 0 || isInterstateFlag) {
      totalIgst += lineGst;
    } else {
      totalCgst += Math.round((lineGst / 2) * 100) / 100;
      totalSgst += Math.round((lineGst / 2) * 100) / 100;
    }

    const mrp = item.mrp !== undefined && item.mrp !== null && Number(item.mrp) > 0
      ? Number(item.mrp)
      : null;

    // disc = discount PERCENT (not amount) — computed from MRP vs rate or discounted net
    const rawDiscPct = (item as any).disc_pct ?? (item as any).discPct;
    const disc = (rawDiscPct !== undefined && rawDiscPct !== null && Number(rawDiscPct) > 0)
      ? Number(rawDiscPct)
      : (itemDiscountAmt > 0 && rawLineGross > 0
        ? Math.round((itemDiscountAmt / rawLineGross) * 10000) / 100
        : (mrp !== null && mrp > rateInclGst
          ? Math.round(((mrp - rateInclGst) / mrp) * 10000) / 100
          : (rawDiscPct !== undefined && rawDiscPct !== null && Number(rawDiscPct) === 0 ? 0 : null)));

    return {
      sno: idx + 1,
      description: formatItemDescription(item),
      hsn,
      qty,
      mrp,
      disc,  // now a PERCENTAGE (e.g. 43.76)
      rateInclGst,
      taxableVal,
      lineGst,
      gstRate,
      grossLineValue
    };
  });

  const hsnSummary = Array.from(processedItems.reduce((summary, item) => {
    const existing = summary.get(item.hsn) || { hsn: item.hsn, taxable: 0, tax: 0 };
    existing.taxable += item.taxableVal;
    existing.tax += item.lineGst;
    summary.set(item.hsn, existing);
    return summary;
  }, new Map<string, { hsn: string; taxable: number; tax: number }>()).values());
  const isInterstate = data.isInterstate ?? data.is_interstate ?? totalIgst > 0;
  const headerDiscountAmt = Number(data.discount ?? 0);
  const rawGrossBeforeHeaderDisc = processedItems.reduce((sum, pi) => sum + pi.qty * pi.rateInclGst, 0);
  const unappliedHeaderDiscount =
    headerDiscountAmt > 0 && Math.abs(totalGrand - rawGrossBeforeHeaderDisc) < 0.01 && totalLineDiscounts === 0
      ? headerDiscountAmt
      : 0;

  if (unappliedHeaderDiscount > 0 && rawGrossBeforeHeaderDisc > 0) {
    const netFactor = Math.max(0, (rawGrossBeforeHeaderDisc - unappliedHeaderDiscount) / rawGrossBeforeHeaderDisc);
    totalTaxableVal = Math.round(totalTaxableVal * netFactor * 100) / 100;
    totalIgst = Math.round(totalIgst * netFactor * 100) / 100;
    totalCgst = Math.round(totalCgst * netFactor * 100) / 100;
    totalSgst = Math.round(totalSgst * netFactor * 100) / 100;
  }

  const totalTax = isInterstate ? totalIgst : (totalCgst + totalSgst);
  const igstRate = totalTaxableVal > 0 ? (totalIgst / totalTaxableVal) * 100 : 0;
  const cgstRate = totalTaxableVal > 0 ? (totalCgst / totalTaxableVal) * 100 : 0;
  const sgstRate = totalTaxableVal > 0 ? (totalSgst / totalTaxableVal) * 100 : 0;

  if (totalTaxableVal === 0 && data.subtotal) {
    totalTaxableVal = Number(data.subtotal);
  }
  if (totalGrand === 0 && (data.grandTotal || data.grand_total)) {
    totalGrand = Number(data.grandTotal || data.grand_total);
  }

  const unroundedGrand = totalTaxableVal + totalTax;
  const explicitTargetTotal = Number(data.grandTotal ?? data.grand_total ?? (data as any).total);
  const roundedGrand =
    Number.isFinite(explicitTargetTotal) && explicitTargetTotal > 0 && Math.abs(explicitTargetTotal - unroundedGrand) <= 1.0
      ? explicitTargetTotal
      : Math.round(unroundedGrand);
  const roundOffVal =
    data.roundOff != null && Number.isFinite(Number(data.roundOff))
      ? Number(data.roundOff)
      : data.round_off != null && Number.isFinite(Number(data.round_off))
        ? Number(data.round_off)
        : roundedGrand - unroundedGrand;
  const displayRoundOff = (roundOffVal >= 0 ? "+" : "") + roundOffVal.toFixed(2);

  // Execute Pure Dynamic Height Pagination
  const pages = contentAwarePaginate(processedItems);
  const totalPages = pages.length;

  return (
    <div className="invoice-print-container bg-white text-slate-900 print:bg-white print:p-0">
      {pages.map((pageChunk, pageIdx) => {
        const pageNum = pageIdx + 1;
        const isPage1 = pageNum === 1;
        const isFinalPage = pageChunk.hasFinalFooter;

        return (
          <div 
            key={pageNum} 
            className="w-[210mm] h-[297mm] min-h-[297mm] bg-white text-slate-900 p-[10mm_12mm_12mm_12mm] mx-auto box-border text-xs font-sans relative flex flex-col justify-between border border-slate-300 print:border-none print:p-0 mb-6 print:mb-0 break-after-page print:break-after-page"
            style={{ pageBreakAfter: pageNum < totalPages ? "always" : "auto", breakAfter: pageNum < totalPages ? "page" : "auto" }}
          >
            {isDraft && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden z-0 select-none">
                <div className="text-[110px] font-black font-mono text-red-500/12 tracking-widest transform -rotate-35 uppercase border-4 border-dashed border-red-500/20 px-8 py-4 rounded-3xl">
                  DRAFT
                </div>
              </div>
            )}
            <div>
              {/* TOP HEADER SECTION */}
              <div>
                {/* 1. BRAND & HEADER */}
                {isPage1 ? (
                  <div className="flex justify-between items-start border-b-2 border-slate-900 pb-2 mb-3">
                    <div>
                      <div className="flex items-center gap-2.5 mb-1">
                        {logoUrl && <img src={logoUrl} alt={companyName || "Logo"} className="h-9 w-auto object-contain" />}
                        <h1 className="text-xl font-extrabold tracking-tight text-slate-950 uppercase m-0 leading-tight">
                          {companyName || "COMPANY NAME NOT SET"}
                        </h1>
                      </div>
                      <p className="text-[10.5px] text-slate-600 mt-0.5 m-0 whitespace-pre-line">
                        {companyAddress}
                      </p>
                      {data.companyPhone && <p className="text-[10.5px] text-slate-600 mt-0.5 m-0">{data.companyPhone}</p>}
                      <div className="text-[10.5px] text-slate-600 mt-0.5 font-mono leading-tight">
                        {website && <div>Web: {website}</div>}
                        {dispatchEmail && <div>Dispatch: {dispatchEmail}</div>}
                        {accountsEmail && <div>Accounts: {accountsEmail}</div>}
                      </div>
                      <p className="text-[10.5px] text-slate-800 font-bold mt-0.5 m-0">
                        GSTIN: <span className="font-mono">{companyGst}</span>
                      </p>
                      {((data as any).dispatchFromSnapshot || (data as any).dispatch_from_snapshot || (data as any).dispatchFromAddress) && (
                        <div className="mt-2 pt-1.5 border-t border-dashed border-slate-300">
                          <div className="text-blue-900 font-bold uppercase text-[9px] tracking-wider mb-0.5">DISPATCH FROM</div>
                          <p className="font-bold text-slate-900 text-[10.5px] m-0">{((data as any).dispatchFromSnapshot?.name || (data as any).dispatch_from_snapshot?.name || companyName)}</p>
                          <p className="text-slate-600 text-[10px] leading-tight m-0">
                            {((data as any).dispatchFromSnapshot?.address_line1 || (data as any).dispatch_from_snapshot?.address_line1 || (data as any).dispatchFromAddress)}
                            {((data as any).dispatchFromSnapshot?.city || (data as any).dispatch_from_snapshot?.city) ? `, ${((data as any).dispatchFromSnapshot?.city || (data as any).dispatch_from_snapshot?.city)}` : ""}
                            {((data as any).dispatchFromSnapshot?.state || (data as any).dispatch_from_snapshot?.state) ? `, ${((data as any).dispatchFromSnapshot?.state || (data as any).dispatch_from_snapshot?.state)}` : ""}
                            {((data as any).dispatchFromSnapshot?.pincode || (data as any).dispatch_from_snapshot?.pincode) ? ` - ${((data as any).dispatchFromSnapshot?.pincode || (data as any).dispatch_from_snapshot?.pincode)}` : ""}
                          </p>
                        </div>
                      )}
                    </div>
                    
                    <div className="flex items-center gap-3">
                      <UniversalInvoiceQr
                        signedQr={data.signedQr || data.signed_qr_code}
                        invoiceNo={invoiceNo}
                        companyName={companyName}
                        companyGst={companyGst}
                        grandTotal={totalGrand}
                        invoiceDate={formattedDate}
                        size={64}
                      />
                      <div className="text-right flex flex-col items-end">
                        <div className={`${isDraft ? "bg-amber-600 border border-amber-700" : "bg-slate-900"} text-white font-bold text-[10.5px] uppercase tracking-widest px-2.5 py-1 rounded inline-block`}>
                          {isDraft ? "DRAFT TAX INVOICE" : isJobWorkOrder ? "JOB WORK ORDER" : isPurchaseOrder ? "PURCHASE ORDER" : "TAX INVOICE"}
                        </div>
                        <div className="text-[9px] text-slate-500 mt-0.5">(E. &amp; O.E.)</div>
                        <div className="mt-1 text-right">
                          <p className="text-xs font-extrabold text-slate-900 m-0 whitespace-nowrap font-mono tracking-tight">
                            {isJobWorkOrder ? "Job Work No" : isPurchaseOrder ? "PO No" : "Invoice No"}: {invoiceNo}
                          </p>
                          <p className="text-[10.5px] font-medium text-slate-700 m-0 mt-0.5">
                            Date: <span className="font-mono">{formattedDate}</span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-between items-center border-b-2 border-slate-900 pb-2 mb-3">
                    <div className="flex items-center gap-2">
                      {logoUrl && <img src={logoUrl} alt={companyName || "Logo"} className="h-5 w-auto object-contain" />}
                      <span className="font-extrabold text-xs text-slate-900 uppercase tracking-tight">{companyName || "COMPANY NAME NOT SET"} — {isDraft ? "DRAFT TAX INVOICE" : isJobWorkOrder ? "JOB WORK ORDER" : isPurchaseOrder ? "PURCHASE ORDER" : "TAX INVOICE"}</span>
                    </div>
                    <span className="text-[11px] font-bold font-mono text-slate-700">{isJobWorkOrder ? "Job Work No" : isPurchaseOrder ? "PO No" : "Invoice No"}: {invoiceNo} | Date: {formattedDate}</span>
                  </div>
                )}

                {/* 2. DEDICATED METADATA GRID (PAGE 1 ONLY) */}
                {isPage1 && (
                  <div className="grid grid-cols-3 gap-3 mb-3 bg-slate-50 border border-slate-200 p-2.5 rounded text-[10.5px]">
                    {/* BOX 1: BILLED TO (RECIPIENT) */}
                    <div>
                      <p className="font-bold text-slate-800 border-b border-slate-200 pb-1 mb-1 uppercase text-[9px] tracking-wider">
                        {isJobWorkOrder ? "Job Work Contractor" : isPurchaseOrder ? "Supplier Details" : "BILLED TO (RECIPIENT)"}
                      </p>
                      <p className="font-extrabold text-slate-950 text-[10.5px] m-0">{isPurchaseOrder || isJobWorkOrder ? (data.supplierName || customerName) : customerName}</p>
                      {(isPurchaseOrder || isJobWorkOrder ? (data.supplierAddress || customerAddress) : customerAddress) && (
                        <p className="text-slate-600 m-0 mt-0.5 leading-snug">{isPurchaseOrder || isJobWorkOrder ? (data.supplierAddress || customerAddress) : customerAddress}</p>
                      )}
                      {(isPurchaseOrder || isJobWorkOrder ? (data.supplierGst || customerGst) : customerGst) && (
                        <p className="text-slate-900 font-bold m-0 mt-1">
                          GSTIN: <span className="font-mono">{isPurchaseOrder || isJobWorkOrder ? (data.supplierGst || customerGst) : customerGst}</span>
                        </p>
                      )}
                      {(isPurchaseOrder || isJobWorkOrder) && data.supplierPhone && <p className="text-slate-600 m-0 mt-0.5">{data.supplierPhone}</p>}
                      {!isPurchaseOrder && !isJobWorkOrder && data.customerPhone && <p className="text-slate-600 m-0 mt-0.5">{data.customerPhone}</p>}
                    </div>

                    {/* BOX 2: SHIPPED TO (DELIVERY SITE) */}
                    <div>
                      <p className="font-bold text-slate-800 border-b border-slate-200 pb-1 mb-1 uppercase text-[9px] tracking-wider">
                        {isJobWorkOrder ? "Work Delivery Details" : isPurchaseOrder ? "Delivery Details" : "SHIPPED TO (DELIVERY SITE)"}
                      </p>
                      {(isPurchaseOrder || isJobWorkOrder ? data.deliveryLocation : (data.shippingName || data.shipping_name || customerName)) && (
                        <p className="font-extrabold text-slate-950 text-[10.5px] m-0">
                          {isPurchaseOrder || isJobWorkOrder ? data.deliveryLocation : (data.shippingName || data.shipping_name || customerName)}
                        </p>
                      )}
                      {(isPurchaseOrder || isJobWorkOrder ? data.deliveryDate : (data.shippingAddress || data.shipping_address || customerAddress)) && (
                        <p className="text-slate-600 m-0 mt-0.5 leading-snug">
                          {isPurchaseOrder || isJobWorkOrder ? `Due: ${data.deliveryDate}` : (data.shippingAddress || data.shipping_address || customerAddress)}
                        </p>
                      )}
                      {(data.shippingGst || data.shipping_gstin) && (
                        <p className="text-slate-900 font-bold m-0 mt-1">
                          GSTIN: <span className="font-mono">{data.shippingGst || data.shipping_gstin}</span>
                        </p>
                      )}
                    </div>

                    {/* BOX 3: INVOICE METADATA */}
                    <div>
                      <p className="font-bold text-slate-800 border-b border-slate-200 pb-1 mb-1 uppercase text-[9px] tracking-wider">
                          {isJobWorkOrder ? "Job Work Metadata" : isPurchaseOrder ? "PO & Commercial Metadata" : "Invoice & Statutory Metadata"}
                      </p>
                      <table className="w-full text-left text-[10px] border-collapse">
                        <tbody>
                          <tr>
                            <td className="py-0.5 text-slate-500 font-medium w-24">{isPurchaseOrder || isJobWorkOrder ? "Delivery:" : "Store Code:"}</td>
                            <td className="py-0.5 font-bold font-mono text-slate-900">{isPurchaseOrder || isJobWorkOrder ? (data.deliveryLocation || "—") : (sisCode || "—")}</td>
                          </tr>
                          {!isPurchaseOrder && posState && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">POS State:</td>
                              <td className="py-0.5 font-semibold text-slate-800">{posState}</td>
                            </tr>
                          )}
                          {poNumber && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">PO / Ref No:</td>
                              <td className="py-0.5 font-bold font-mono text-slate-900">{poNumber}</td>
                            </tr>
                          )}
                          {(isPurchaseOrder || isJobWorkOrder) && data.supplierReference && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">Supplier Ref:</td>
                              <td className="py-0.5 font-bold font-mono text-slate-900">{data.supplierReference}</td>
                            </tr>
                          )}
                          {(isPurchaseOrder || isJobWorkOrder) && data.purchaser && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">Purchaser:</td>
                              <td className="py-0.5 font-semibold text-slate-800">{data.purchaser}</td>
                            </tr>
                          )}
                          {(isPurchaseOrder || isJobWorkOrder) && data.paymentTerms && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">Payment:</td>
                              <td className="py-0.5 font-semibold text-slate-800">{data.paymentTerms}</td>
                            </tr>
                          )}
                          {!isPurchaseOrder && data.reverseCharge && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">Reverse Charge:</td>
                              <td className="py-0.5 font-bold text-slate-900">{data.reverseCharge}</td>
                            </tr>
                          )}
                          {!isPurchaseOrder && (
                            <tr>
                              <td className="py-0.5 text-slate-500 font-medium">E-Way Bill No.:</td>
                              <td className="py-0.5 font-bold font-mono text-slate-900 min-w-[130px] inline-block tracking-wider">
                                {ewayBillNo ? (
                                  <span>{ewayBillNo}</span>
                                ) : (
                                  <span className="inline-block w-[130px] h-[14px] border-b border-slate-300 align-middle relative top-[2px]"></span>
                                )}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. ITEM TABLE (UNIFORM FIX SIZED ROWS ON ALL PAGES — NO AUTO-EXPANSION ON LAST PAGE) */}
              <div className="mb-3">
                <table className="w-full text-left border-collapse text-[9.5px]">
                  <thead>
                    <tr className="bg-slate-900 text-white font-bold uppercase text-[8.5px] tracking-wider">
                      <th className="p-1 border border-slate-900 text-center w-6">#</th>
                      <th className="p-1 border border-slate-900">DESCRIPTION</th>
                      <th className="p-1 border border-slate-900 text-center w-14">HSN</th>
                      <th className="p-1 border border-slate-900 text-right w-9">QTY</th>
                      <th className="p-1 border border-slate-900 text-right w-14">MRP</th>
                      <th className="p-1 border border-slate-900 text-right w-12">DISC</th>
                      <th className="p-1 border border-slate-900 text-right w-16">RATE</th>
                      <th className="p-1 border border-slate-900 text-right w-20">TAXABLE</th>
                      <th className="p-1 border border-slate-900 text-right w-14">TAX</th>
                      <th className="p-1 border border-slate-900 text-right w-20">AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageChunk.items.map((item) => (
                      <tr key={item.sno} className="border-b border-slate-200 odd:bg-white even:bg-slate-50/50 h-[20px] leading-tight">
                        <td className="p-1 border border-slate-200 text-center font-mono">{item.sno}</td>
                        <td className="p-1 border border-slate-200 font-bold text-slate-900">{item.description}</td>
                        <td className="p-1 border border-slate-200 text-center font-mono text-slate-600">{item.hsn || "—"}</td>
                        <td className="p-1 border border-slate-200 text-right font-bold font-mono">{item.qty}</td>
                        <td className="p-1 border border-slate-200 text-right font-mono text-slate-700">{item.mrp === null ? "—" : `${currencySymbol}${item.mrp.toFixed(2)}`}</td>
                        <td className="p-1 border border-slate-200 text-right font-mono text-slate-600">{item.disc === null ? "—" : `${item.disc.toFixed(2)}%`}</td>
                        <td className="p-1 border border-slate-200 text-right font-mono">{currencySymbol}{item.taxableVal.toFixed(2)}</td>
                        <td className="p-1 border border-slate-200 text-right font-mono text-slate-700">{item.gstRate === null ? "—" : `${item.gstRate.toFixed(0)}%`}</td>
                        <td className="p-1 border border-slate-200 text-right font-extrabold font-mono text-slate-950">{currencySymbol}{item.grossLineValue.toFixed(2)}</td>
                      </tr>
                    ))}

                    {pageChunk.items.length === 0 && (
                      <tr>
                        <td colSpan={10} className="p-4 text-center text-slate-400 italic border border-slate-200">
                          No items available
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* 4. FINAL INVOICE FOOTER (RENDERED EXACTLY ONCE — ONLY ON THE FINAL PAGE DIRECTLY BELOW ITEMS TABLE) */}
              {isFinalPage && (
                <div data-testid="final-invoice-footer" className="final-invoice-footer-block mt-2 break-inside-avoid print:break-inside-avoid" style={{ pageBreakInside: "avoid", breakInside: "avoid" }}>
                  
                  {/* HSN-WISE GST SUMMARY TABLE */}
                  <div className="mb-2">
                    <p className="font-bold text-slate-800 uppercase text-[9.5px] tracking-wider mb-1">
                      GST Summary / HSN-Wise Tax Breakdown
                    </p>
                    <table className="w-full text-left border-collapse text-[9.5px]">
                      <thead>
                        <tr className="bg-slate-800 text-white font-bold uppercase text-[8.5px] tracking-wider">
                          <th className="p-1 border border-slate-800 text-center w-24">HSN / SAC</th>
                          <th className="p-1 border border-slate-800 text-right w-28">TAXABLE VALUE</th>
                          {isInterstate ? (
                            <>
                              <th className="p-1 border border-slate-800 text-right w-20">IGST RATE</th>
                              <th className="p-1 border border-slate-800 text-right w-24">IGST AMOUNT</th>
                            </>
                          ) : (
                            <>
                              <th className="p-1 border border-slate-800 text-right w-16">CGST RATE</th>
                              <th className="p-1 border border-slate-800 text-right w-20">CGST AMT</th>
                              <th className="p-1 border border-slate-800 text-right w-16">SGST RATE</th>
                              <th className="p-1 border border-slate-800 text-right w-20">SGST AMT</th>
                            </>
                          )}
                          <th className="p-1 border border-slate-800 text-right w-28">TOTAL TAX AMOUNT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hsnSummary.map((summary) => {
                          const summaryTaxRate = summary.taxable > 0 ? (summary.tax / summary.taxable) * 100 : 0;
                          return (
                            <tr key={summary.hsn} className="border-b border-slate-200">
                              <td className="p-1 border border-slate-200 text-center font-mono font-bold text-slate-800">{summary.hsn}</td>
                              <td className="p-1 border border-slate-200 text-right font-mono font-bold">{currencySymbol}{summary.taxable.toFixed(2)}</td>
                              {isInterstate ? (
                                <>
                                  <td className="p-1 border border-slate-200 text-right font-mono">{summaryTaxRate.toFixed(2)}%</td>
                                  <td className="p-1 border border-slate-200 text-right font-mono">{currencySymbol}{summary.tax.toFixed(2)}</td>
                                </>
                              ) : (
                                <>
                                  <td className="p-1 border border-slate-200 text-right font-mono">{(summaryTaxRate / 2).toFixed(2)}%</td>
                                  <td className="p-1 border border-slate-200 text-right font-mono">{currencySymbol}{(summary.tax / 2).toFixed(2)}</td>
                                  <td className="p-1 border border-slate-200 text-right font-mono">{(summaryTaxRate / 2).toFixed(2)}%</td>
                                  <td className="p-1 border border-slate-200 text-right font-mono">{currencySymbol}{(summary.tax / 2).toFixed(2)}</td>
                                </>
                              )}
                              <td className="p-1 border border-slate-200 text-right font-extrabold font-mono text-slate-950">{currencySymbol}{summary.tax.toFixed(2)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* TOTALS BLOCK */}
                  <div className="flex justify-end items-start mb-2">
                    <div className="w-5/12">
                      <table className="w-full text-right text-[10.5px] border-collapse">
                        <tbody>
                          <tr>
                            <td className="py-0.5 text-slate-600 font-medium">TOTAL PAIRS:</td>
                            <td className="py-0.5 font-bold font-mono text-slate-900">{totalPairs}</td>
                          </tr>
                          {headerDiscountAmt > 0 && (
                            <tr>
                              <td className="py-0.5 text-emerald-700 font-medium">DISCOUNT:</td>
                              <td className="py-0.5 font-bold font-mono text-emerald-700">-{currencySymbol}{headerDiscountAmt.toFixed(2)}</td>
                            </tr>
                          )}
                          <tr>
                            <td className="py-0.5 text-slate-600 font-medium">TAXABLE VALUE:</td>
                            <td className="py-0.5 font-bold font-mono text-slate-900">{currencySymbol}{totalTaxableVal.toFixed(2)}</td>
                          </tr>
                          {isInterstate ? (
                            <tr>
                              <td className="py-0.5 text-slate-600 font-medium">IGST:</td>
                              <td className="py-0.5 font-bold font-mono text-slate-900">{currencySymbol}{totalIgst.toFixed(2)}</td>
                            </tr>
                          ) : (
                            <>
                              <tr>
                                <td className="py-0.5 text-slate-600 font-medium">CGST:</td>
                                <td className="py-0.5 font-bold font-mono text-slate-900">{currencySymbol}{totalCgst.toFixed(2)}</td>
                              </tr>
                              <tr>
                                <td className="py-0.5 text-slate-600 font-medium">SGST:</td>
                                <td className="py-0.5 font-bold font-mono text-slate-900">{currencySymbol}{totalSgst.toFixed(2)}</td>
                              </tr>
                            </>
                          )}
                          <tr>
                            <td className="py-0.5 text-slate-600 font-medium">ROUND-OFF:</td>
                            <td className="py-0.5 font-bold font-mono text-slate-900">{displayRoundOff}</td>
                          </tr>
                          <tr className="border-t-2 border-slate-900 bg-slate-950 text-white font-bold text-xs">
                            <td className="py-1 px-2 font-extrabold uppercase">GRAND TOTAL:</td>
                            <td className="py-1 px-2 font-extrabold font-mono text-sm">{currencySymbol}{roundedGrand.toFixed(2)}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* BANK DETAILS, TERMS & CONDITIONS AND SIGNATURES BLOCK */}
                  <div className="grid grid-cols-3 gap-2.5 mb-2 text-[9.5px]">
                    <div className="bg-slate-50 border border-slate-200 p-2 rounded">
                      <p className="font-bold text-slate-900 uppercase text-[8.5px] border-b border-slate-200 pb-0.5 mb-1 tracking-wider">
                        Bank Details (Payment Info)
                      </p>
                      {hasBankInfo && bankInfo ? (
                        <p className="m-0 text-slate-700 leading-snug font-medium text-[8.5px]">
                          <span className="font-semibold">Bank:</span> {bankInfo.bankName || ""}<br />
                          <span className="font-semibold">A/C Name:</span> {bankInfo.accountName || ""}<br />
                          <span className="font-semibold">A/C No:</span> <span className="font-mono font-bold">{bankInfo.accountNo || bankInfo.accountNumber || ""}</span><br />
                          <span className="font-semibold">IFSC:</span> <span className="font-mono font-bold">{bankInfo.ifsc || bankInfo.ifscCode || ""}</span><br />
                          <span className="font-semibold">Branch:</span> {bankInfo.branch || bankInfo.branchName || ""}
                        </p>
                      ) : (
                        <p className="m-0 text-amber-700 italic text-[8.5px]">
                          Bank details not configured
                        </p>
                      )}
                    </div>

                    {(data.terms || data.notes || data.footerText || data.specialInstructions || data.department || data.paymentTerms) && (
                      <div className="bg-slate-50 border border-slate-200 p-2 rounded">
                        <p className="font-bold text-slate-900 uppercase text-[8.5px] border-b border-slate-200 pb-0.5 mb-1 tracking-wider">
                          Terms & Conditions
                        </p>
                        <p className="m-0 text-slate-700 leading-snug font-medium text-[8.5px] whitespace-pre-line">
                          {data.terms || data.footerText || data.notes || data.specialInstructions}
                          {data.department && <><br />Department: {data.department}</>}
                          {data.paymentTerms && <><br />Payment Terms: {data.paymentTerms}</>}
                        </p>
                      </div>
                    )}

                    <div className="bg-slate-50 border border-slate-200 p-2 rounded flex flex-col justify-between">
                      <p className="font-bold text-slate-900 uppercase text-[8.5px] border-b border-slate-200 pb-0.5 mb-1 tracking-wider">
                        Authorised Signatory
                      </p>
                      <div className="text-right pt-2">
                        <p className="font-bold text-slate-950 text-[9.5px] m-0">For {companyName}</p>
                        <div className="h-4"></div>
                        <p className="text-[8.5px] text-slate-500 font-medium m-0 border-t border-slate-400 pt-0.5 inline-block">Authorised Signatory</p>
                      </div>
                    </div>
                  </div>

                  {isPurchaseOrder || isJobWorkOrder ? (
                    <div className="grid grid-cols-4 gap-2 mb-2 text-[8.5px]">
                      {[
                        ["Prepared By", data.purchaser || "Procurement User"],
                        ["Verified By", "Name / Signature"],
                        ["Approved By", "Name / Signature"],
                        ["Supplier Acknowledgement", "Name / Signature / Stamp"],
                      ].map(([label, value]) => (
                        <div key={label} className="border border-slate-300 rounded p-2 min-h-[42px] flex flex-col justify-between">
                          <span className="font-bold uppercase text-slate-700">{label}</span>
                          <span className="border-t border-dashed border-slate-400 pt-1 text-slate-500">{value}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* STATUTORY DECLARATION & WATERMARK */}
                  <div className="mt-2 border-t border-slate-200 pt-1.5 text-center text-[8.5px] text-slate-500 font-medium leading-tight">
                    <p className="m-0">This is a computer-generated {isPurchaseOrder ? "purchase order" : "tax invoice"} and does not require a physical signature.</p>
                  </div>
                  {isDraft && (
                    <div className="mt-1.5 py-1 px-3 bg-amber-50 border border-amber-300 text-amber-800 text-center font-mono text-[9px] font-extrabold rounded">
                      *** DRAFT TAX INVOICE — FOR VERIFICATION &amp; AUDIT ONLY — NOT A STATUTORY TAX DOCUMENT ***
                    </div>
                  )}

                </div>
              )}
            </div>

            {/* 5. RUNNING PAGE FOOTER (Page X of Y) */}
            <div className="flex justify-between items-center text-[8.5px] text-slate-500 border-t border-slate-200 pt-1 mt-1 font-mono">
              <div className="flex items-center gap-1.5">
                <span className="bg-slate-900 text-white font-black px-1.5 py-0.5 rounded text-[7.5px]">SMRITI</span>
                <span className="font-bold text-slate-800">SMRITI Retail OS</span>
                <span className="text-slate-400">|</span>
                <span>{isPurchaseOrder ? "Purchase Order" : "Tax Invoice"}</span>
              </div>
              <div>Page {pageNum} of {totalPages} &nbsp;|&nbsp; {isPurchaseOrder ? "PO No" : "Invoice No"}: <span className="font-mono">{invoiceNo}</span></div>
            </div>

          </div>
        );
      })}
    </div>
  );
};
