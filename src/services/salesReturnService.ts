/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.16.0
 * Created      : 2026-08-29
 * Modified     : 2026-08-29
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { apiFetchV1 } from "../lib/apiFetchV1";

export interface SalesReturnContextLine {
  invoice_item_id: string;
  product_id: string;
  code: string;
  name: string;
  original_quantity: number;
  returned_quantity: number;
  remaining_quantity: number;
  unit_price: number;
  gst_rate: number;
  tax_amount: number;
  total_amount: number;
}

export interface SalesReturnPolicySummary {
  policy_id: string;
  policy_version: number;
  resolution_scope: string;
  return_window_days: number;
  allowed_refund_modes: string[];
  allowed_return_reasons: string[];
  supervisor_threshold: number;
}

export interface SalesReturnContext {
  invoice_id: string;
  invoice_no: string;
  invoice_date: string;
  status: string;
  customer?: {
    id: string;
    name: string;
    phone?: string;
    email?: string;
    outstanding?: number;
  };
  payment_context?: {
    payment_mode: string;
  };
  branch_id?: string;
  terminal_id?: string;
  shift_id?: string;
  lines: SalesReturnContextLine[];
  effective_policy: SalesReturnPolicySummary;
}

export interface SalesReturnItemPayload {
  sales_invoice_item_id?: string;
  product_id: string;
  code: string;
  name: string;
  quantity: number;
  price: number;
  gst_rate?: number;
  tax_amount?: number;
  total_amount?: number;
  reason_code?: string;
  condition?: "GOOD" | "DEFECTIVE" | "DAMAGED";
  salesperson_id?: string;
}

export interface SalesReturnCreatePayload {
  id: string;
  return_no: string;
  original_invoice_id?: string | null;
  return_reference_type?: "WITH_REFERENCE" | "WITHOUT_REFERENCE";
  exchange_invoice_id?: string | null;
  credit_note_number?: string;
  date?: string;
  reason_code?: string;
  reason?: string;
  customer_id?: string | null;
  refund_mode?: "CASH" | "CREDIT_NOTE" | "ORIGINAL_PAYMENT" | "STORE_CREDIT";
  supervisor_auth_token?: string;
  supervisor_auth_tokens?: Record<string, string>;
  is_blind_return?: boolean;
  tax_total?: number;
  grand_total?: number;
  status?: string;
  items: SalesReturnItemPayload[];
}

export interface SalesReturnPreviewRequestItem {
  product_id: string;
  sales_invoice_item_id?: string | number;
  quantity: number;
}

export interface SalesReturnPreviewLineResult {
  invoice_item_id: string;
  product_id: string;
  quantity: number;
  tax_amount: number;
  total_amount: number;
}

export interface SalesReturnPreviewResponse {
  invoice_id: string;
  lines: SalesReturnPreviewLineResult[];
  tax_total: number;
  grand_total: number;
  supervisor_threshold: number;
  threshold_exceeded: boolean;
  required_actions: string[];
}

export interface BlindReturnPreviewRequestItem {
  product_id: string;
  quantity: number;
  override_rate?: number;
  condition?: "GOOD" | "DEFECTIVE" | "DAMAGED";
  reason_code?: string;
  salesperson_id?: string;
}

export interface BlindReturnPreviewLineResult {
  product_id: string;
  code: string;
  name: string;
  quantity: number;
  catalog_unit_price: number;
  applied_unit_price: number;
  gst_rate: number;
  tax_amount: number;
  total_amount: number;
  rate_altered: boolean;
  lsq_applied: boolean;
}

export interface BlindReturnPreviewResponse {
  lines: BlindReturnPreviewLineResult[];
  tax_total: number;
  grand_total: number;
  supervisor_threshold: number;
  threshold_exceeded: boolean;
  required_actions: string[];
  allow_rate_alteration_wor: boolean;
  apply_lsq_for_return_wor: boolean;
  min_val_for_credit_note: number;
  below_min_credit_note_value: boolean;
  reuse_credit_note: boolean;
}

export interface CustomerInvoiceSummary {
  invoice_id: string;
  invoice_no: string;
  date: string;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  grand_total: number;
  payment_mode?: string;
  status: string;
  item_count: number;
}

export interface CreditNoteRecord {
  id: string;
  credit_note_no: string;
  sales_return_id: string;
  customer_id?: string | null;
  exchange_invoice_id?: string | null;
  issued_amount: number;
  redeemed_amount: number;
  remaining_balance: number;
  status: "OPEN" | "PARTIALLY_USED" | "REDEEMED" | "EXPIRED" | "VOID";
  reuse_allowed: boolean;
  expires_at?: string | null;
  created_at?: string | null;
}

export interface SalesReturnResponse {
  id: string;
  return_no: string;
  original_invoice_id?: string | null;
  return_reference_type?: string;
  exchange_invoice_id?: string | null;
  credit_note_number?: string;
  date: string;
  reason_code?: string;
  reason?: string;
  tax_total: number;
  grand_total: number;
  status: string;
  refund_mode?: string;
  customer_id?: string;
  idempotency_key?: string;
  policy_id?: string;
  policy_version?: number;
  policy_scope?: string;
  policy_snapshot?: any;
  items: any[];
}

export class SalesReturnService {
  /**
   * Fetches authoritative sales return context for an invoice from the backend.
   * Includes remaining returnable quantities, customer details, and resolved policy.
   */
  static async getReturnContext(invoiceId: string): Promise<SalesReturnContext> {
    const cleanId = encodeURIComponent(invoiceId.trim());
    return await apiFetchV1<SalesReturnContext>(`/sales/invoices/${cleanId}/return-context`);
  }

  /**
   * Computes server-authoritative return amounts, GST split, and required supervisor actions.
   */
  static async previewReturn(
    invoiceId: string,
    items: SalesReturnPreviewRequestItem[],
    isBlindReturn: boolean = false
  ): Promise<SalesReturnPreviewResponse> {
    const cleanId = encodeURIComponent(invoiceId.trim());
    return await apiFetchV1<SalesReturnPreviewResponse>(`/sales/invoices/${cleanId}/return-preview`, {
      method: "POST",
      body: JSON.stringify({ items, is_blind_return: isBlindReturn }),
    });
  }

  /**
   * Submits a sales return request to the backend with atomic validation,
   * transaction-safe numbering, stock replenishment, and refund ledger adapter.
   */
  static async createSalesReturn(
    payload: SalesReturnCreatePayload,
    idempotencyKey?: string
  ): Promise<SalesReturnResponse> {
    const headers: Record<string, string> = {};
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }

    return await apiFetchV1<SalesReturnResponse>("/sales/returns/", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  }

  /**
   * Lists historical sales returns for the active tenant branch.
   */
  static async listSalesReturns(): Promise<SalesReturnResponse[]> {
    return await apiFetchV1<SalesReturnResponse[]>("/sales/returns/");
  }

  /**
   * Lost-receipt customer mobile lookup for referenced returns.
   */
  static async findInvoicesByPhone(phone: string, limit: number = 15): Promise<CustomerInvoiceSummary[]> {
    const cleanPhone = encodeURIComponent(phone.trim());
    return await apiFetchV1<CustomerInvoiceSummary[]>(
      `/sales/invoices/by-customer-phone?phone=${cleanPhone}&limit=${limit}`
    );
  }

  /**
   * Computes server-authoritative preview for an unreferenced (without-bill) sales return.
   */
  static async previewBlindReturn(
    items: BlindReturnPreviewRequestItem[],
    customerId?: string | null,
    refundMode: string = "CREDIT_NOTE"
  ): Promise<BlindReturnPreviewResponse> {
    return await apiFetchV1<BlindReturnPreviewResponse>("/sales/returns/blind-preview", {
      method: "POST",
      body: JSON.stringify({
        customer_id: customerId || undefined,
        items,
        refund_mode: refundMode,
      }),
    });
  }

  /**
   * Fetch redeemable Credit Note balance & eligibility by Credit Note number.
   */
  static async getCreditNote(creditNoteNo: string): Promise<CreditNoteRecord> {
    const cleanNo = encodeURIComponent(creditNoteNo.trim());
    return await apiFetchV1<CreditNoteRecord>(`/sales/credit-notes/${cleanNo}`);
  }

  /**
   * Atomically redeem a Credit Note balance against an exchange / sales invoice.
   */
  static async redeemCreditNote(
    creditNoteNo: string,
    invoiceId: string,
    amount?: number
  ): Promise<CreditNoteRecord> {
    const cleanNo = encodeURIComponent(creditNoteNo.trim());
    return await apiFetchV1<CreditNoteRecord>(`/sales/credit-notes/${cleanNo}/redeem`, {
      method: "POST",
      body: JSON.stringify({
        invoice_id: invoiceId,
        amount: amount != null && amount > 0 ? Number(amount.toFixed(2)) : undefined,
      }),
    });
  }
}
