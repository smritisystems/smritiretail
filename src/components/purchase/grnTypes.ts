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
 * Capability    : @SmritiCapability(entity="inward_cost_component", capability="purchase.landed_cost_engine", role="ADAPTER", canonicalOwner="src/components/purchase/InwardCostDock.tsx")
 */

import { ParsedGridRow } from "../../services/gridInput/types";
import type { InwardCostItem } from "./types/inwardCost.ts";
import {
  calculateManualLineAllocations,
  type ManualAllocationsMap,
} from "./manualAllocation.ts";

export interface PurchaseOrderItemOption {
  id: string;
  product_id?: string;
  item_id?: string;
  code?: string;
  name?: string;
  description?: string;
  quantity?: number;
  cost_price?: number;
  unit_price?: number;
  gst_rate?: number;
  mrp?: number;
  size?: string;
  color?: string;
  received_qty?: number | string;
  pending_qty?: number | string;
}

export interface PurchaseOrderOption {
  id: string;
  order_no?: string;
  order_number?: string;
  supplier_id: string;
  supplier_name?: string;
  status: string;
  subtotal?: number;
  grand_total?: number;
  total_amount?: number;
  delivery_terms?: string;
  deliveryTerms?: string;
  freight_terms?: string;
  freightCharges?: string;
  payment_terms?: string;
  paymentTerms?: string;
  collection_type?: string;
  collectionType?: string;
  season?: string;
  special_instructions?: string;
  specialInstructions?: string;
  commercial_terms?: any;
  notes?: string;
  items?: PurchaseOrderItemOption[];
}

export interface GrnLineRow {
  rowId: string;
  product_id: string;
  item_id: string;
  code: string;
  name: string;
  size: string;
  color: string;
  quantity_ordered: number;
  quantity_received: number;
  quantity_damaged: number;
  purchase_order_line_id?: string;
  remaining_quantity?: number;
  cost_price: number; // Contract PO Rate
  invoice_rate: number; // Supplier Invoice Billed Rate
  trade_discount: number; // Item trade discount per unit
  gst_rate: number;
  mrp?: number;
  batch_no?: string;
  batch_id?: string;
  warehouse_location_id?: string;
}

export interface GrnLineMetric {
  accepted: number;
  netRate: number;
  lineNetVal: number;
}

export interface GrnLineAllocation {
  allocatedAmount: number;
  addonPerUnit: number;
  landedCost: number;
}

export interface GrnDesktopLineLike {
  quantity_ordered: number;
  quantity_received: number;
  quantity_damaged: number;
  cost_price: number;
  invoice_rate: number;
  trade_discount: number;
  gst_rate: number;
  addon_before_tax?: number;
  addon_after_tax?: number;
  deduction_before_tax?: number;
  deduction_after_tax?: number;
}

export interface GrnDesktopTotals {
  totalDocQty: number;
  totalActQty: number;
  totalDamageQty: number;
  totalSoundQty: number;
  totalValue: number;
  totalDiscount: number;
  totalAcceptedValue: number;
  totalTaxAmount: number;
  totalAddons: number;
  totalDeductions: number;
  docTotal: number;
  totalDamageValue: number;
  totalDamageGst: number;
}

/**
 * Map parsed grid rows and resolved products into canonical GrnLineRow items.
 * If active PO lines are present, matching lines link contract cost_price and quantity_ordered.
 */
export function mapParsedGridRowsToGrnLines(
  rows: ParsedGridRow[],
  existingPoLines: GrnLineRow[] = []
): GrnLineRow[] {
  return rows.map((r, idx) => {
    const p = r.resolvedProduct;
    const barcode = (r.mappedValues.barcode || "").trim();
    const sku = (r.mappedValues.sku || (p ? p.sku : "") || barcode).trim();
    const name = (r.mappedValues.name || (p ? p.name : "") || `Inward Item ${sku}`).trim();
    const size = (r.mappedValues.size || (p ? (p as any).size : "") || "M").trim();
    const color = (r.mappedValues.color || (p ? (p as any).color : "") || "Standard").trim();

    const qtyReceived = Math.max(0, Number(r.mappedValues.quantity) || 1);
    const qtyDamaged = Math.max(0, Number(r.mappedValues.damagedQty) || 0);

    let invRate = Number(r.mappedValues.costPrice);
    if (!Number.isFinite(invRate) || invRate <= 0) {
      invRate = p?.costPrice
        ? Number(p.costPrice)
        : p?.sellingPrice
          ? Number(p.sellingPrice)
          : (p as any)?.cost_price
            ? Number((p as any).cost_price)
            : 0;
    }

    let mrp = Number(r.mappedValues.mrp);
    if (!Number.isFinite(mrp) || mrp <= 0) {
      mrp = p?.mrp ? Number(p.mrp) : invRate > 0 ? Math.round(invRate * 1.5 * 100) / 100 : 0;
    }

    let gstRate = Number(r.mappedValues.taxRate);
    if (!Number.isFinite(gstRate) || gstRate <= 0) {
      gstRate = p?.taxRate ? Number(p.taxRate) : (p as any)?.gst_rate ? Number((p as any).gst_rate) : 18;
    }

    const resolvedProductId = p?.productId || (p as any)?.id || "";
    const resolvedItemId = p?.itemId || (p as any)?.item_id || resolvedProductId || "";

    const match = existingPoLines.find(
      po =>
        (po.code && po.code.toLowerCase() === sku.toLowerCase()) ||
        (barcode && po.code && po.code.toLowerCase() === barcode.toLowerCase()) ||
        (resolvedProductId && po.product_id && po.product_id === resolvedProductId) ||
        (po.name && po.name.toLowerCase() === name.toLowerCase())
    );

    const contractCost = match ? match.cost_price : invRate;
    const qtyOrdered = match ? match.quantity_ordered : 0;
    const finalProductId = resolvedProductId || match?.product_id || "";
    const finalItemId = resolvedItemId || match?.item_id || "";

    return {
      rowId: `grn-import-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      product_id: finalProductId,
      item_id: finalItemId,
      code: sku,
      name,
      size,
      color,
      quantity_ordered: qtyOrdered,
      quantity_received: qtyReceived,
      quantity_damaged: qtyDamaged,
      purchase_order_line_id: match?.purchase_order_line_id,
      remaining_quantity: match?.remaining_quantity,
      cost_price: contractCost,
      invoice_rate: invRate,
      trade_discount: 0,
      gst_rate: gstRate,
      mrp,
    };
  });
}

/**
 * Pure merge utility for GRN inward lines supporting APPEND, MERGE, and REPLACE modes.
 */
export function mergeGrnLines(
  existing: GrnLineRow[],
  incoming: GrnLineRow[],
  mode: "APPEND" | "MERGE" | "REPLACE"
): GrnLineRow[] {
  if (mode === "REPLACE") {
    return incoming;
  }
  if (mode === "APPEND") {
    return [...existing, ...incoming];
  }

  const result = existing.map(line => ({ ...line }));
  for (const inc of incoming) {
    const idx = result.findIndex(
      e =>
        (e.code && inc.code && e.code.toLowerCase() === inc.code.toLowerCase()) ||
        (e.product_id && inc.product_id && e.product_id === inc.product_id)
    );
    if (idx >= 0) {
      result[idx] = {
        ...result[idx],
        quantity_received: result[idx].quantity_received + inc.quantity_received,
        quantity_damaged: result[idx].quantity_damaged + inc.quantity_damaged,
        invoice_rate: inc.invoice_rate > 0 ? inc.invoice_rate : result[idx].invoice_rate,
        mrp: inc.mrp && inc.mrp > 0 ? inc.mrp : result[idx].mrp,
      };
    } else {
      result.push(inc);
    }
  }
  return result;
}

/**
 * Compute accepted qty, net billed rate, and line net value for GRN studio lines.
 */
export function computeGrnReceiptLineMetrics(grnLines: GrnLineRow[]): GrnLineMetric[] {
  return grnLines.map(row => {
    const accepted = Math.max(0, row.quantity_received - row.quantity_damaged);
    const netRate = Math.max(0, row.invoice_rate - row.trade_discount);
    const lineNetVal = accepted * netRate;
    return { accepted, netRate, lineNetVal };
  });
}

/**
 * Compute landed cost allocation per GRN studio row across manual/quantity/value methods.
 */
export function computeGrnLineAllocations({
  grnLines,
  lineMetrics,
  costItems,
  allocationMethod,
  manualAllocations,
  totalAddons,
  totalPurchaseValue,
  totalAcceptedUnits,
  defaultBaseMethod,
}: {
  grnLines: GrnLineRow[];
  lineMetrics: GrnLineMetric[];
  costItems: InwardCostItem[];
  allocationMethod: string;
  manualAllocations: ManualAllocationsMap;
  totalAddons: number;
  totalPurchaseValue: number;
  totalAcceptedUnits: number;
  defaultBaseMethod: "VALUE" | "QUANTITY";
}): GrnLineAllocation[] {
  if (allocationMethod === "manual") {
    return calculateManualLineAllocations({
      grnLines,
      costItems,
      manualAllocations,
      defaultBaseMethod,
    });
  }

  if (totalAddons <= 0 || totalPurchaseValue <= 0) {
    return grnLines.map(r => ({
      allocatedAmount: 0,
      addonPerUnit: 0,
      landedCost: r.invoice_rate - r.trade_discount,
    }));
  }

  return grnLines.map((_, idx) => {
    const { accepted, netRate, lineNetVal } = lineMetrics[idx];
    if (accepted <= 0) {
      return { allocatedAmount: 0, addonPerUnit: 0, landedCost: netRate };
    }

    const share =
      allocationMethod === "quantity"
        ? totalAcceptedUnits > 0
          ? accepted / totalAcceptedUnits
          : 0
        : totalPurchaseValue > 0
          ? lineNetVal / totalPurchaseValue
          : 0;

    const allocatedAmount = Math.round(totalAddons * share * 100) / 100;
    const addonPerUnit = Math.round((allocatedAmount / accepted) * 100) / 100;
    const landedCost = Math.round((netRate + addonPerUnit) * 100) / 100;

    return { allocatedAmount, addonPerUnit, landedCost };
  });
}

/**
 * Compute Purchase Price Variance (PPV) lines comparing invoice_rate vs contract cost_price.
 */
export function computeGrnPpvLines(grnLines: GrnLineRow[]) {
  return grnLines
    .map(row => {
      const variancePerUnit = row.invoice_rate - row.cost_price;
      const accepted = Math.max(0, row.quantity_received - row.quantity_damaged);
      const totalPpv = variancePerUnit * accepted;
      return {
        row,
        variancePerUnit,
        totalPpv,
        accepted,
        hasVariance: Math.abs(variancePerUnit) > 0.001,
      };
    })
    .filter(x => x.hasVariance);
}

/**
 * Shared summary totals calculator for GrnDesktopTerminal.
 */
export function computeGrnDesktopTotals(grnLines: GrnDesktopLineLike[]): GrnDesktopTotals {
  let totalDocQty = 0;
  let totalActQty = 0;
  let totalDamageQty = 0;
  let totalValue = 0;
  let totalDiscount = 0;
  let totalAcceptedValue = 0;
  let totalTaxAmount = 0;
  let totalAddons = 0;
  let totalDeductions = 0;
  let totalDamageValue = 0;
  let totalDamageGst = 0;

  for (const r of grnLines) {
    const qtyOrdered = r.quantity_ordered || r.quantity_received || 0;
    const qtyReceived = r.quantity_received || 0;
    const qtyDamaged = r.quantity_damaged || 0;
    const soundQty = Math.max(0, qtyReceived - qtyDamaged);
    const rate = r.cost_price || r.invoice_rate || 0;
    const lineVal = qtyReceived * rate;
    const discPct = Math.min(100, Math.max(0, r.trade_discount || 0));
    const lineDiscount = (lineVal * discPct) / 100;
    const taxable = Math.max(0, lineVal - lineDiscount);
    const gstRate = r.gst_rate || 0;
    const dmgVal = qtyDamaged * rate;

    totalDocQty += qtyOrdered;
    totalActQty += qtyReceived;
    totalDamageQty += qtyDamaged;
    totalValue += lineVal;
    totalDiscount += lineDiscount;
    totalAcceptedValue += soundQty * rate;
    totalTaxAmount += (taxable * gstRate) / 100;
    totalAddons += (r.addon_before_tax || 0) + (r.addon_after_tax || 0);
    totalDeductions += (r.deduction_before_tax || 0) + (r.deduction_after_tax || 0);
    totalDamageValue += dmgVal;
    totalDamageGst += (dmgVal * gstRate) / 100;
  }

  const totalSoundQty = Math.max(0, totalActQty - totalDamageQty);
  const docTotal = Math.max(0, totalValue - totalDiscount + totalTaxAmount + totalAddons - totalDeductions);

  return {
    totalDocQty,
    totalActQty,
    totalDamageQty,
    totalSoundQty,
    totalValue,
    totalDiscount,
    totalAcceptedValue,
    totalTaxAmount,
    totalAddons,
    totalDeductions,
    docTotal,
    totalDamageValue,
    totalDamageGst,
  };
}
