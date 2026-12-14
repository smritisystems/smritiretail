"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-14
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from typing import Any, List, Optional


class InvoiceItemMock:
    """In-memory invoice line item fixture compatible with InvoicePdfService."""

    def __init__(
        self,
        line_no: int,
        code: str,
        name: str,
        qty: Any,
        price: Any,
        mrp: Any,
        disc_pct: Any,
        taxable_value: Any,
        hsn_code: str,
        gst_rate: Any,
        tax_amount: Any,
        cgst_amount: Any,
        sgst_amount: Any,
        igst_amount: Any,
        total_amount: Any,
    ) -> None:
        self.line_no = line_no
        self.code = code
        self.name = name
        self.quantity = qty
        self.price = price
        self.mrp = mrp
        self.disc_pct = disc_pct
        self.taxable_value = taxable_value
        self.hsn_code = hsn_code
        self.gst_rate = gst_rate
        self.tax_amount = tax_amount
        self.cgst_amount = cgst_amount
        self.sgst_amount = sgst_amount
        self.igst_amount = igst_amount
        self.total_amount = total_amount


class InvoiceMock:
    """In-memory invoice header fixture compatible with InvoicePdfService."""

    def __init__(
        self,
        id: Any,
        invoice_no: str,
        date: Any,
        sis_code: str,
        pos_state: str,
        po_reference: str,
        eway_bill_no: Optional[str],
        customer_name: str,
        customer_gstin: str,
        site_name: str,
        billing_address: str,
        shipping_address: str,
        taxable_value: Any,
        tax_total: Any,
        grand_total: Any,
        is_interstate: bool,
        bank_name: str,
        account_no: str,
        ifsc_code: str,
        bank_branch: str,
        items: List[InvoiceItemMock],
        dispatch_from_snapshot: Optional[Any] = None,
    ) -> None:
        self.id = id
        self.invoice_no = invoice_no
        self.date = date
        self.sis_code = sis_code
        self.pos_state = pos_state
        self.po_reference = po_reference
        self.eway_bill_no = eway_bill_no
        self.customer_name = customer_name
        self.customer_gstin = customer_gstin
        self.site_name = site_name
        self.billing_address = billing_address
        self.shipping_address = shipping_address
        self.taxable_value = taxable_value
        self.tax_total = tax_total
        self.grand_total = grand_total
        self.is_interstate = is_interstate
        self.bank_name = bank_name
        self.account_no = account_no
        self.ifsc_code = ifsc_code
        self.bank_branch = bank_branch
        self.items = items
        self.dispatch_from_snapshot = dispatch_from_snapshot
        self.status = "COMPLETED"
        self.reverse_charge = False
        self.is_reverse_charge = False
        self.irn = None
        self.signed_qr_payload = None
        self.e_invoice_status = "NOT_APPLICABLE"
