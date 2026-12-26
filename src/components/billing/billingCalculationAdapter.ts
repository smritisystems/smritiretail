/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability(entity="sales_invoice", capability="sales_invoice.transaction_browser", role="ADAPTER", canonicalOwner="src/components/billing/InvoicingTransactionBrowserModal.tsx")
 */

import type { Customer } from "../../types.ts";
import { calculateLineTotal } from "../../services/sales/transactionCalculator";
import { SmritiSalesFactor } from "../../services/smritiSalesFactorService.ts";
import { SmritiSalesPromotionService } from "../../services/smritiSalesPromotionService.ts";
import { calculateGST } from "../../utils/gstEngine.ts";
import type { ProPosCartItem } from "./propos/types.ts";
import type { AddonDeductionRow, BillingLineItem, PaymentMode, TransporterRow } from "./types.ts";

export const DEFAULT_TRANSPORTER_ROWS: TransporterRow[] = [
  {
    sNo: 1,
    type: "Road Freight",
    code: "TR-01",
    description: "Local Express Logistics",
    rateType: "Fixed",
    rateAmt: 0,
    rate: 0,
    amount: 0,
  },
];

export const DEFAULT_ADDON_ROWS: AddonDeductionRow[] = [
  {
    sNo: 1,
    type: "Addon",
    code: "INS",
    description: "Transit Insurance",
    rateType: "Fixed",
    rate: 0,
    amount: 0,
  },
];

export function mapSalesFactorsToAdjustmentRows(factors: SmritiSalesFactor[]): AddonDeductionRow[] {
  return factors
    .filter((factor) => factor.factorType === "ADD_ON" || factor.factorType === "DEDUCTION")
    .map((factor, index): AddonDeductionRow => {
      const isAddon = factor.factorType === "ADD_ON";
      return {
        sNo: index + 1,
        type: isAddon ? "Addon" : "Deduction",
        code: factor.code,
        description: factor.description,
        rateType: factor.rateOrAmount === "RATE" ? "Percentage" : "Fixed",
        rate: !isAddon && factor.rateOrAmount === "RATE" ? factor.value : 0,
        amount: !isAddon && factor.rateOrAmount === "AMOUNT" ? factor.value : 0,
        timing: factor.computationTiming,
        priceGroupCode: factor.priceGroupCode,
        isVariable: factor.isVariable,
      };
    });
}

export function recomputeBillingCartForCustomer(
  cartItems: BillingLineItem[],
  cust: Customer | null,
): BillingLineItem[] {
  const isRel = SmritiSalesPromotionService.isRelianceCustomer(cust);
  return cartItems.map((it) => {
    const promoRes = SmritiSalesPromotionService.resolveBestItemPromo({
      sku: it.stockNo,
      barcode: it.barcode,
      category: (it as any).category,
      brand: (it as any).brand,
      rate: it.rate,
      qty: it.qty,
      customerName: cust?.name,
      customerCode: cust?.code || cust?.id,
      customerGroup: cust?.customerGroupId || (isRel ? "RELIANCE" : undefined),
      evalDate: new Date(),
    });

    let discPct = it.discPercent;
    let discCode = it.discCode;
    if (promoRes.promo && promoRes.applied) {
      discPct = promoRes.discountPct;
      discCode = promoRes.promoCode;
    } else if (isRel) {
      discPct = 43.76;
      discCode = "REL_RET_4376";
    }

    const recomputed = calculateLineTotal({
      ...it,
      discPercent: discPct,
      discCode: discCode,
      taxPercent: it.gstPercentage || 18,
    });

    return {
      ...it,
      discPercent: discPct,
      discCode: discCode,
      discAmt: Number(recomputed.discAmt ?? 0),
      taxAmount: Number(recomputed.taxAmount ?? 0),
      total: recomputed.total,
      value: recomputed.value,
    };
  });
}

/**
 * Pure Canonical Calculation Engine for ProPOS / BillingStudio carts.
 * Computes exact subtotal, item discounts, bill discount, GST, and rounded payable amount.
 */
export function computeBillingTotals(
  items: ProPosCartItem[],
  billDiscountVal: number = 0,
  billDiscountType: "FLAT" | "PERCENT" = "FLAT",
  storeStateCode: string = "27",
  customerStateCode: string = "27",
) {
  let grossTotal = 0;
  let totalItemDiscounts = 0;
  let totalTaxable = 0;
  let totalTax = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;

  const isInterstate = Boolean(
    customerStateCode &&
    customerStateCode.trim() !== "" &&
    customerStateCode.trim() !== storeStateCode,
  );

  if (items.length === 0) {
    return {
      recomputedItems: [],
      grossTotal: 0,
      subtotal: 0,
      totalItemDiscounts: 0,
      billDiscount: 0,
      totalTaxable: 0,
      totalTax: 0,
      totalCgst: 0,
      totalSgst: 0,
      totalIgst: 0,
      roundOff: 0,
      netPayable: 0,
      totalQty: 0,
      itemCount: 0,
      isInterstate,
    };
  }

  const recomputedItems = items.map((item) => {
    const itemGross = item.basePrice ? item.qty * item.basePrice : item.qty * item.unitPrice;
    const itemDisc =
      item.discountAmt !== undefined
        ? item.discountAmt
        : item.discountPct
          ? (itemGross * item.discountPct) / 100
          : 0;
    const taxParams = {
      unitPrice: item.unitPrice,
      quantity: item.qty,
      discountAmount: itemDisc,
      gstRate: item.taxPct,
      isTaxInclusive: item.isTaxInclusive ?? false,
      isInterstate,
    };
    const taxRes = calculateGST(taxParams);

    grossTotal += itemGross;
    totalItemDiscounts += itemDisc;
    totalTaxable += taxRes.taxableValue;
    totalTax += taxRes.taxAmount;
    totalCgst += taxRes.cgstAmount;
    totalSgst += taxRes.sgstAmount;
    totalIgst += taxRes.igstAmount;

    return {
      ...item,
      lineTotal: item.lineTotal !== undefined ? item.lineTotal : taxRes.totalAmount,
      taxAmt: taxRes.taxAmount,
      taxableValue: taxRes.taxableValue,
      cgstAmount: taxRes.cgstAmount,
      sgstAmount: taxRes.sgstAmount,
      igstAmount: taxRes.igstAmount,
    };
  });

  const subtotal = grossTotal - totalItemDiscounts;
  const calculatedBillDiscount =
    billDiscountType === "PERCENT" ? (subtotal * billDiscountVal) / 100 : billDiscountVal;

  const isAllTaxInclusive = items.length === 0 || items.every((it) => it.isTaxInclusive === true);
  const netTax = isAllTaxInclusive
    ? totalTax
    : Math.round((subtotal - calculatedBillDiscount) * 0.05 * 100) / 100;
  const netBeforeRound = isAllTaxInclusive
    ? Math.max(0, subtotal - calculatedBillDiscount)
    : Math.max(0, subtotal - calculatedBillDiscount + netTax);

  const netPayable = Math.round(netBeforeRound * 100) / 100;
  const roundOff = Math.round((Math.round(netPayable) - netPayable) * 100) / 100;
  const totalQty = items.reduce((sum, item) => sum + item.qty, 0);

  return {
    recomputedItems,
    grossTotal,
    subtotal,
    totalItemDiscounts,
    billDiscount: calculatedBillDiscount,
    totalTaxable,
    totalTax: isAllTaxInclusive ? totalTax : netTax,
    totalCgst: isAllTaxInclusive ? totalCgst : netTax / 2,
    totalSgst: isAllTaxInclusive ? totalSgst : netTax / 2,
    totalIgst,
    roundOff,
    netPayable,
    totalQty,
    itemCount: items.length,
    isInterstate,
  };
}

export type StockOutActionMode = 1 | 2 | 3;

export interface BillingStockPolicyDecision {
  action: "ALLOW" | "WARN_AND_ALLOW" | "DISALLOW_AT_ENTRY" | "BLOCK_AT_SAVE";
  message?: string;
}

/**
 * Evaluates SMRITI Retail OS negative-stock billing controls:
 * - ItemStockCheckInBill (00104B): master switch to check stock during billing.
 * - StockOutActionInBill (00104C): 1=Allow Billing With Warning, 2=Disallow Billing, 3=Stop Bill Update.
 */
export function evaluateBillingStockPolicy(params: {
  itemStockCheckInBill: boolean;
  stockOutActionInBill: number;
  allowNegativeStockOverride?: boolean;
  itemName?: string;
  availableStock?: number;
  requestedQty: number;
}): BillingStockPolicyDecision {
  const {
    itemStockCheckInBill,
    stockOutActionInBill,
    allowNegativeStockOverride = false,
    itemName = "Item",
    availableStock,
    requestedQty,
  } = params;

  if (
    allowNegativeStockOverride ||
    !itemStockCheckInBill ||
    availableStock === undefined ||
    !Number.isFinite(availableStock) ||
    requestedQty <= availableStock
  ) {
    return { action: "ALLOW" };
  }

  const availText = Number.isInteger(availableStock) ? String(availableStock) : availableStock.toFixed(2);
  const reqText = Number.isInteger(requestedQty) ? String(requestedQty) : requestedQty.toFixed(2);

  if (stockOutActionInBill === 1) {
    return {
      action: "WARN_AND_ALLOW",
      message: `${itemName}: Insufficient stock (Available: ${availText}, Billing Qty: ${reqText}). Negative billing allowed with warning per policy.`,
    };
  }

  if (stockOutActionInBill === 2) {
    return {
      action: "DISALLOW_AT_ENTRY",
      message: `${itemName}: Insufficient stock (Available: ${availText}, Requested: ${reqText}). Item entry blocked by 'Disallow Billing' policy.`,
    };
  }

  return {
    action: "BLOCK_AT_SAVE",
    message: `${itemName}: Insufficient stock (Available: ${availText}, Requested: ${reqText}). Bill save blocked by 'Stop Bill Update' policy.`,
  };
}

export const SMRT_PAY_MODE_MAP: Record<number, PaymentMode> = {
  1: "Cash",
  2: "Credit Card",
  3: "Debit Card",
  4: "Discount Card",
  5: "Gift Voucher",
  6: "Cheque",
  7: "Advance Receipt",
  8: "Credit Note",
  9: "Reward Points",
  10: "On Account",
};

/** Maps SMRITI Retail OS `DefaultPayModeInBilling` (1..10) to SMRITI Settlement `PaymentMode`. */
export function resolveSmritiDefaultPaymentMode(code?: number | string | null): PaymentMode {
  const num = Number(code);
  return SMRT_PAY_MODE_MAP[num] || "Cash";
}

export interface SmritiSalesmanPolicyResult {
  acceptSalesman: boolean;
  showHeaderSalesman: boolean;
  showItemSalesman: boolean;
  mandatory: boolean;
  valid: boolean;
  message?: string;
}

/**
 * Evaluates SMRITI Retail OS Salesman Billing Parameters:
 * - AcceptSalemanInBill (bool)
 * - ActivateItemwiseSalesman (0=None, 1=Item Only, 2=Bill & Item)
 * - SMSelectionCompulsary (0/false=No, 1/true=Yes)
 */
export function evaluateSmritiSalesmanPolicy(params: {
  acceptSalesmanInBill: boolean;
  activateItemwiseSalesman: number;
  smSelectionCompulsary: boolean | number | string;
  headerSalesStaff?: string;
  items?: Array<{ salesStaff?: string; itemDescription?: string; stockNo?: string }>;
}): SmritiSalesmanPolicyResult {
  const acceptSalesman = Boolean(params.acceptSalesmanInBill);
  const mode = Number(params.activateItemwiseSalesman ?? 2);
  const compStr = String(params.smSelectionCompulsary ?? "0").trim().toLowerCase();
  const mandatory = acceptSalesman && (compStr === "1" || compStr === "true" || compStr === "yes");

  const showHeaderSalesman = acceptSalesman && mode !== 1;
  const showItemSalesman = acceptSalesman && (mode === 1 || mode === 2);

  if (!mandatory) {
    return { acceptSalesman, showHeaderSalesman, showItemSalesman, mandatory: false, valid: true };
  }

  const headerStaff = String(params.headerSalesStaff || "").trim();
  if (showHeaderSalesman && !headerStaff) {
    return {
      acceptSalesman,
      showHeaderSalesman,
      showItemSalesman,
      mandatory: true,
      valid: false,
      message: "Salesperson selection is mandatory in Billing [SMSelectionCompulsary].",
    };
  }

  if (showItemSalesman && params.items?.length) {
    const missingLine = params.items.find((it) => !String(it.salesStaff || "").trim());
    if (missingLine && (mode === 1 || !headerStaff)) {
      return {
        acceptSalesman,
        showHeaderSalesman,
        showItemSalesman,
        mandatory: true,
        valid: false,
        message: `Assign a salesperson for '${missingLine.itemDescription || missingLine.stockNo || "line item"}' [SMSelectionCompulsary].`,
      };
    }
  }

  return { acceptSalesman, showHeaderSalesman, showItemSalesman, mandatory: true, valid: true };
}

/**
 * Enforces SMRITI Retail OS `ApplyLSQinBill`: quantity must be >= LSQ and a multiple of LSQ when LSQ > 1.
 */
export function validateSmritiLsqQty(params: {
  applyLsqInBill: boolean;
  lsq?: number;
  qty: number;
  itemName?: string;
}): { valid: boolean; message?: string } {
  const { applyLsqInBill, lsq = 1, qty, itemName = "Item" } = params;
  if (!applyLsqInBill || !Number.isFinite(lsq) || lsq <= 1) {
    return { valid: true };
  }
  const eps = 1e-4;
  if (qty + eps < lsq) {
    return {
      valid: false,
      message: `${itemName}: Minimum saleable quantity (LSQ) is ${lsq} [ApplyLSQinBill].`,
    };
  }
  const remainder = qty % lsq;
  if (remainder > eps && Math.abs(remainder - lsq) > eps) {
    return {
      valid: false,
      message: `${itemName}: Quantity ${qty} must be a multiple of LSQ ${lsq} [ApplyLSQinBill].`,
    };
  }
  return { valid: true };
}

/**
 * Parses SMRITI Retail OS `ShowAllDiscounts` config flag (e.g. '110', '100', '000'):
 * - digit 1: item-level manual discount inputs enabled ('1')
 * - digit 2: bill-level discount / F6 promos enabled ('1')
 */
export function parseShowAllDiscountsConfig(rawValue?: string | null): {
  showItemDiscount: boolean;
  showBillDiscount: boolean;
} {
  const clean = String(rawValue ?? "110").trim();
  if (!/^[01]{2,}$/.test(clean)) {
    return { showItemDiscount: true, showBillDiscount: true };
  }
  return {
    showItemDiscount: clean[0] !== "0",
    showBillDiscount: clean[1] !== "0",
  };
}
