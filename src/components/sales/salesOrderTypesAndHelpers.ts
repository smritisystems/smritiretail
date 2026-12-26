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

import type { SalesLineItem, SalesTransaction } from "../../domain/sales/transaction";
import { recomputeTransaction } from "../../services/sales/transactionCalculator";

export interface SalesOrderItem {
  id: string;
  productId?: string;
  itemId?: string;
  variantId?: string;
  stockNo: string;
  barcode?: string;
  description: string;
  hsn?: string;
  rate: number;
  quantity: number;
  uom?: string;
  value: number;
  discCode?: string;
  discQty?: number;
  discPercent?: number;
  discAmount?: number;
  taxPercent?: number;
  taxAmount?: number;
  total: number;
  salesStaff?: string;
  gstRate?: number;
  availableStock?: number;
  pricingWarning?: string;
  pricingSource?: string;
  discountSource?: string;
  itemRemarks?: string;
  measurementsJson?: Record<string, any> | null;
}

export interface Customer {
  id: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  credit_limit?: number;
  credit_used?: number;
}

export interface StockItem {
  id: string;
  productId?: string;
  itemId?: string;
  variantId?: string;
  code: string;
  barcode?: string;
  description: string;
  category?: string;
  rate: number;
  onhand?: number;
  hsn?: string;
  uom?: string;
}

export interface SalesOrderFormData {
  id?: string;
  docPrefix: string;
  docNumber: string;
  docDate: string;
  docTime: string;
  deliveryDate?: string;
  trialDate?: string;
  referenceNo: string;
  deliveryTerms: string;
  paymentTerms: string;
  orderStatus: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerGstin?: string;
  salesStaff: string;
  remarks: string;
  items: SalesOrderItem[];
  totalSalesValue: number;
  totalDiscount: number;
  totalTax: number;
  netAmount: number;
  autoReserveStock?: boolean;
  initialAdvanceAmount?: number;
  initialAdvanceMode?: string;
  initialAdvanceRef?: string;
  afterSaveAction?: "save" | "save_and_bill";
}

export type SalesOrderItemMasterResolution = {
  product_id?: string | number;
  item_id?: string | number;
  variant_id?: string | number;
  sku?: string;
  barcode?: string;
  name?: string;
  selling_price?: number | string;
  mrp?: number | string;
  tax_rate?: number | string;
  hsn_code?: string;
  uom?: string;
};

export type SalesOrderPricingResolution = {
  effective_unit_price: number;
  pricing_level: string;
  pricing_source: string;
  fallback_applied: boolean;
  warning?: string | null;
  default_discount_percent: number;
  discount_source: string;
  allow_discount_override: boolean;
  allow_rate_override: boolean;
  available_stock?: number | null;
};

export const toSharedSalesLineItem = (item: SalesOrderItem): SalesLineItem => ({
  id: item.id || `line-${Math.random().toString(36).slice(2, 9)}`,
  productId: item.productId,
  stockNo: item.stockNo,
  barcode: item.barcode || item.stockNo,
  itemDescription: item.description || item.stockNo || "Item",
  qty: Number(item.quantity || 0),
  rate: Number(item.rate || 0),
  value: Number(item.value || 0),
  discPercent: Number(item.discPercent || 0),
  discAmt: Number(item.discAmount || 0),
  taxPercent: Number(item.taxPercent || 0),
  taxAmount: Number(item.taxAmount || 0),
  total: Number(item.total || 0),
});

export const getSalesOrderSummary = (items: SalesOrderItem[], formData: Partial<SalesOrderFormData>) => {
  const transaction: SalesTransaction = {
    docType: "sales_order",
    docPrefix: formData.docPrefix || "SO",
    docNumber: formData.docNumber || "",
    docDate: formData.docDate || new Date().toISOString().split("T")[0],
    docTime: formData.docTime || new Date().toTimeString().slice(0, 5),
    customerId: formData.customerId,
    customerCode: formData.customerCode,
    customerName: formData.customerName,
    referenceNo: formData.referenceNo,
    deliveryTerms: formData.deliveryTerms,
    paymentTerms: formData.paymentTerms,
    orderStatus: formData.orderStatus,
    remarks: formData.remarks,
    items: items.map(toSharedSalesLineItem),
    subtotal: 0,
    discountTotal: 0,
    taxTotal: 0,
    netAmount: 0,
  };

  const recomputed = recomputeTransaction(transaction);

  return {
    totalSalesValue: recomputed.subtotal,
    totalDiscount: recomputed.discountTotal,
    totalTax: recomputed.taxTotal,
    netAmount: recomputed.netAmount,
    totalItems: items.length,
    totalQuantity: items.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
  };
};
