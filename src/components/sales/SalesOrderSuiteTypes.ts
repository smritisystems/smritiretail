/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Suite Types
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

export interface SalesOrderItemRecord {
  id: number;
  order_id: string;
  product_id: string;
  item_id?: string | null;
  variant_id?: string | null;
  code: string;
  name: string;
  quantity: number | string;
  price: number | string;
  discount_percent?: number | string;
  discount_amount?: number | string;
  hsn_code?: string | null;
  gst_rate?: number | string;
  tax_amount?: number | string;
  total_amount?: number | string;
  ean?: string | null;
  color?: string | null;
  size?: string | null;
  uom?: string | null;
  mrp?: number | string | null;
  billed_quantity?: number | string;
  pending_quantity?: number | string;
  line_status?: string;
  closure_reason?: string | null;
  closed_at?: string | null;
  closed_by?: string | null;
  item_remarks?: string | null;
  measurements_json?: Record<string, unknown> | null;
}

export interface SalesOrderAdvanceRecord {
  id: string;
  order_id: string;
  customer_id?: string | null;
  shift_id?: string | null;
  payment_mode_id?: string | null;
  receipt_no: string;
  reason_code: string;
  tender_type: string;
  amount: number | string;
  adjusted_amount: number | string;
  refunded_amount: number | string;
  reference_no?: string | null;
  remarks?: string | null;
  status: string;
  received_by?: string | null;
  received_at?: string | null;
  adjusted_invoice_id?: string | null;
}

export interface SalesOrderRecord {
  id: string;
  order_no: string;
  date: string;
  delivery_date?: string | null;
  trial_date?: string | null;
  customer_id?: string | null;
  customer_name: string;
  customer_gstin?: string | null;
  po_number?: string | null;
  site_code?: string | null;
  site_name?: string | null;
  delivery_address?: string | null;
  delivery_terms?: string | null;
  payment_terms?: string | null;
  salesperson_id?: string | null;
  remarks?: string | null;
  basic_total?: number | string;
  tax_total: number | string;
  grand_total: number | string;
  total_qty?: number | string;
  billed_qty?: number | string;
  billed_value?: number | string;
  pending_qty?: number | string;
  pending_value?: number | string;
  advance_paid_total?: number | string;
  advance_adjusted_total?: number | string;
  advance_available_total?: number | string;
  reserved_qty_total?: number | string;
  status: string;
  fulfillment_status?: string;
  is_interstate?: boolean;
  po_metadata?: Record<string, unknown>;
  items: SalesOrderItemRecord[];
  advances?: SalesOrderAdvanceRecord[];
}

export interface SalesOrderRecallRecord {
  id: string;
  order_no: string;
  date: string;
  delivery_date?: string | null;
  trial_date?: string | null;
  customer_id?: string | null;
  customer_name: string;
  customer_phone?: string | null;
  customer_gstin?: string | null;
  po_number?: string | null;
  total_qty: number | string;
  billed_qty: number | string;
  pending_qty: number | string;
  grand_total: number | string;
  pending_value: number | string;
  advance_paid_total: number | string;
  advance_adjusted_total: number | string;
  advance_available_total: number | string;
  status: string;
  fulfillment_status: string;
  line_count: number;
}
