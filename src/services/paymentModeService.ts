/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Payment Mode Master Service & Checkout Adapter
 */

import { apiFetchV1 } from "../lib/apiFetchV1";

export interface CaptureFieldRule {
  key: string;
  label: string;
  field_type: string;
  required: boolean;
}

export interface PaymentModeRecord {
  id: string;
  code: string;
  name: string;
  parent_tender_type: string;
  shoper_pay_mode_type?: number | null;
  sub_code?: string | null;
  is_enabled: boolean;
  is_default: boolean;
  allow_in_pos: boolean;
  allow_in_b2b: boolean;
  allow_in_refund: boolean;
  count_as_cash_sale: boolean;
  serial_no_applicable: boolean;
  percentage_of_bill_cap?: number | null;
  min_amount?: number | null;
  max_amount?: number | null;
  mdr_pct: number;
  acquirer_name?: string | null;
  settlement_account_id?: string | null;
  requires_submission: boolean;
  requires_realisation: boolean;
  mask_digits: number;
  capture_fields_json: CaptureFieldRule[];
  sort_order: number;
  notes?: string | null;
}

export const FALLBACK_POS_PAYMENT_MODES: PaymentModeRecord[] = [
  { id: "pm-cash", code: "CASH", name: "Cash", parent_tender_type: "CASH", shoper_pay_mode_type: 1, is_enabled: true, is_default: true, allow_in_pos: true, allow_in_b2b: true, allow_in_refund: true, count_as_cash_sale: true, serial_no_applicable: false, mdr_pct: 0, requires_submission: false, requires_realisation: false, mask_digits: 0, capture_fields_json: [], sort_order: 10 },
  { id: "pm-upi", code: "UPI", name: "UPI / QR Instant", parent_tender_type: "UPI", shoper_pay_mode_type: null, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: true, allow_in_refund: true, count_as_cash_sale: false, serial_no_applicable: false, mdr_pct: 0, acquirer_name: "NPCI / Store QR", requires_submission: false, requires_realisation: false, mask_digits: 0, capture_fields_json: [{ key: "ref_no", label: "UTR / UPI Ref No.", field_type: "text", required: true }], sort_order: 20 },
  { id: "pm-cc", code: "CREDIT_CARD", name: "Credit Card", parent_tender_type: "CARD", shoper_pay_mode_type: 2, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: true, allow_in_refund: true, count_as_cash_sale: false, serial_no_applicable: false, mdr_pct: 1.8, acquirer_name: "Bank EDC", requires_submission: true, requires_realisation: true, mask_digits: 4, capture_fields_json: [{ key: "card_last4", label: "Card Last 4 Digits", field_type: "text", required: true }, { key: "auth_code", label: "Auth Code", field_type: "text", required: true }], sort_order: 30 },
  { id: "pm-dc", code: "DEBIT_CARD", name: "Debit Card", parent_tender_type: "CARD", shoper_pay_mode_type: 3, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: true, allow_in_refund: true, count_as_cash_sale: false, serial_no_applicable: false, mdr_pct: 0.9, acquirer_name: "Bank EDC", requires_submission: true, requires_realisation: true, mask_digits: 4, capture_fields_json: [{ key: "card_last4", label: "Card Last 4 Digits", field_type: "text", required: true }], sort_order: 40 },
  { id: "pm-chq", code: "CHEQUE", name: "Cheque", parent_tender_type: "CHEQUE", shoper_pay_mode_type: 6, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: true, allow_in_refund: false, count_as_cash_sale: false, serial_no_applicable: false, mdr_pct: 0, requires_submission: true, requires_realisation: true, mask_digits: 0, capture_fields_json: [{ key: "cheque_no", label: "Cheque Number", field_type: "text", required: true }, { key: "bank_name", label: "Drawee Bank", field_type: "text", required: true }], sort_order: 50 },
  { id: "pm-cn", code: "CREDIT_NOTE", name: "Credit Note", parent_tender_type: "CREDIT_NOTE", shoper_pay_mode_type: 8, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: true, allow_in_refund: false, count_as_cash_sale: false, serial_no_applicable: true, mdr_pct: 0, requires_submission: false, requires_realisation: false, mask_digits: 0, capture_fields_json: [{ key: "ref_no", label: "Credit Note No.", field_type: "text", required: true }], sort_order: 70 },
  { id: "pm-gv", code: "GIFT_VOUCHER", name: "Gift Voucher", parent_tender_type: "GIFT_VOUCHER", shoper_pay_mode_type: 5, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: false, allow_in_refund: false, count_as_cash_sale: false, serial_no_applicable: true, mdr_pct: 0, requires_submission: true, requires_realisation: false, mask_digits: 0, capture_fields_json: [{ key: "voucher_serial", label: "Voucher Serial No.", field_type: "text", required: true }], sort_order: 80 },
  { id: "pm-loy", code: "LOYALTY", name: "Reward Points", parent_tender_type: "LOYALTY", shoper_pay_mode_type: 9, is_enabled: true, is_default: false, allow_in_pos: true, allow_in_b2b: false, allow_in_refund: true, count_as_cash_sale: false, serial_no_applicable: false, percentage_of_bill_cap: 50, mdr_pct: 0, requires_submission: false, requires_realisation: false, mask_digits: 0, capture_fields_json: [], sort_order: 90 },
];

export function mapModeCodeToSettlementLabel(code: string, name?: string): string {
  const c = String(code || "").toUpperCase();
  if (c === "CASH") return "Cash";
  if (c === "CREDIT_CARD") return "Credit Card";
  if (c === "DEBIT_CARD") return "Debit Card";
  if (c === "UPI") return "UPI";
  if (c === "CHEQUE") return "Cheque";
  if (c === "CREDIT_NOTE") return "Credit Note";
  if (c === "GIFT_VOUCHER") return "Gift Voucher";
  if (c === "LOYALTY") return "Reward Points";
  if (c === "DISCOUNT_CARD") return "Discount Card";
  if (c === "ADVANCE_RECEIPT") return "Advance Receipt";
  if (c === "ON_ACCOUNT" || c === "CREDIT") return "On Account";
  return name || c;
}

class PaymentModeService {
  private cache: PaymentModeRecord[] | null = null;
  private inflight: Promise<PaymentModeRecord[]> | null = null;

  invalidate(): void {
    this.cache = null;
  }

  async list(opts?: { activeOnly?: boolean; channel?: "pos" | "b2b" | "refund"; force?: boolean }): Promise<PaymentModeRecord[]> {
    const force = Boolean(opts?.force);
    if (!force && this.cache && !opts?.channel && !opts?.activeOnly) {
      return this.cache;
    }

    const params = new URLSearchParams();
    if (opts?.activeOnly) params.set("active_only", "true");
    if (opts?.channel) params.set("channel", opts.channel);
    const qs = params.toString() ? `?${params.toString()}` : "";

    const loadAll = async (): Promise<PaymentModeRecord[]> => {
      try {
        const res = await apiFetchV1(`/payment-modes${qs}`);
        const list = Array.isArray(res) ? (res as PaymentModeRecord[]) : [];
        if (!opts?.channel && !opts?.activeOnly) {
          this.cache = list;
        }
        return list.length > 0 ? list : FALLBACK_POS_PAYMENT_MODES;
      } catch {
        return FALLBACK_POS_PAYMENT_MODES;
      } finally {
        this.inflight = null;
      }
    };

    if (!qs && !force && this.inflight) {
      return this.inflight;
    }
    const p = loadAll();
    if (!qs) this.inflight = p;
    return p;
  }
}

export const paymentModeService = new PaymentModeService();
