"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Domain Service — Fast Raw ESC/POS 40/80-Col Thermal Receipt DSL (Track 1D)
"""

from __future__ import annotations

import base64
import time
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator


ThermalWidthCols = Literal[40, 80]


class ThermalReceiptItemLine(BaseModel):
    name: str
    sku: Optional[str] = None
    hsn_code: Optional[str] = None
    qty: Decimal = Decimal("1.00")
    rate: Decimal = Decimal("0.00")
    mrp: Optional[Decimal] = None
    discount: Decimal = Decimal("0.00")
    tax_rate: Decimal = Decimal("0.00")
    tax_amount: Decimal = Decimal("0.00")
    line_total: Decimal = Decimal("0.00")


class ThermalTaxSlabRow(BaseModel):
    tax_rate: Decimal
    taxable_value: Decimal
    cgst: Decimal = Decimal("0.00")
    sgst: Decimal = Decimal("0.00")
    igst: Decimal = Decimal("0.00")
    total_tax: Decimal = Decimal("0.00")


class ThermalTenderRow(BaseModel):
    mode: str
    amount: Decimal
    reference: Optional[str] = None


class ThermalReceiptPayload(BaseModel):
    width_cols: int = Field(80, description="40 (58mm roll) or 80 (80mm roll)")
    store_name: str = "SMRITI Retail Store"
    branch_name: Optional[str] = None
    store_address: Optional[str] = None
    store_gstin: Optional[str] = None
    store_phone: Optional[str] = None
    document_title: str = "TAX INVOICE"
    invoice_no: str
    invoice_date: str
    register_code: Optional[str] = None
    cashier_name: Optional[str] = None
    customer_name: str = "Walk-in Customer"
    customer_phone: Optional[str] = None
    customer_gstin: Optional[str] = None
    is_interstate: bool = False
    is_tax_inclusive: bool = True
    items: List[ThermalReceiptItemLine] = Field(default_factory=list)
    tax_slabs: List[ThermalTaxSlabRow] = Field(default_factory=list)
    tenders: List[ThermalTenderRow] = Field(default_factory=list)
    subtotal: Decimal = Decimal("0.00")
    total_discount: Decimal = Decimal("0.00")
    total_tax: Decimal = Decimal("0.00")
    round_off: Decimal = Decimal("0.00")
    grand_total: Decimal = Decimal("0.00")
    tendered_amount: Decimal = Decimal("0.00")
    change_due: Decimal = Decimal("0.00")
    footer_note: str = "Thank you for shopping with us!"

    @field_validator("width_cols")
    @classmethod
    def validate_width(cls, v: int) -> int:
        if v not in (40, 80):
            raise ValueError("width_cols must be either 40 or 80.")
        return v


def _q2(val: Any) -> Decimal:
    return Decimal(str(val or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _fmt_qty(val: Any) -> str:
    d = Decimal(str(val or 0))
    if d == d.to_integral_value():
        return str(int(d))
    return f"{d:.2f}".rstrip("0").rstrip(".")


def _fmt_money(val: Any) -> str:
    return f"{_q2(val):.2f}"


def _clip(text: str, width: int) -> str:
    clean = " ".join((text or "").split())
    if len(clean) <= width:
        return clean
    if width <= 1:
        return clean[:width]
    return clean[: width - 1] + "."


def _wrap_lines(text: str, width: int) -> List[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    words = clean.split(" ")
    lines: List[str] = []
    cur = ""
    for w in words:
        if len(w) > width:
            if cur:
                lines.append(cur)
                cur = ""
            for i in range(0, len(w), width):
                lines.append(w[i : i + width])
        elif not cur:
            cur = w
        elif len(cur) + 1 + len(w) <= width:
            cur = f"{cur} {w}"
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _center(text: str, width: int) -> str:
    clipped = _clip(text, width)
    return clipped.center(width)[:width]


def _lr(left: str, right: str, width: int) -> str:
    r_str = _clip(right, width)
    max_left = max(0, width - len(r_str) - 1)
    l_str = _clip(left, max_left)
    spaces = max(1, width - len(l_str) - len(r_str))
    line = f"{l_str}{' ' * spaces}{r_str}"
    return line[:width]


def _compute_slabs_if_missing(payload: ThermalReceiptPayload) -> List[ThermalTaxSlabRow]:
    if payload.tax_slabs:
        return payload.tax_slabs
    buckets: Dict[Decimal, Dict[str, Decimal]] = {}
    for item in payload.items:
        rate = _q2(item.tax_rate)
        tax = _q2(item.tax_amount)
        line_total = _q2(item.line_total)
        taxable = (line_total - tax).quantize(Decimal("0.01")) if payload.is_tax_inclusive else line_total
        if rate not in buckets:
            buckets[rate] = {"taxable": Decimal("0.00"), "tax": Decimal("0.00")}
        buckets[rate]["taxable"] += taxable
        buckets[rate]["tax"] += tax

    rows: List[ThermalTaxSlabRow] = []
    for rate in sorted(buckets.keys()):
        txbl = _q2(buckets[rate]["taxable"])
        tot = _q2(buckets[rate]["tax"])
        if payload.is_interstate:
            rows.append(ThermalTaxSlabRow(tax_rate=rate, taxable_value=txbl, igst=tot, total_tax=tot))
        else:
            half = (tot / Decimal("2")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            rows.append(
                ThermalTaxSlabRow(
                    tax_rate=rate,
                    taxable_value=txbl,
                    cgst=half,
                    sgst=(tot - half).quantize(Decimal("0.01")),
                    total_tax=tot,
                )
            )
    return rows


def render_thermal_receipt_lines(payload: ThermalReceiptPayload) -> List[str]:
    """
    Renders a declarative monospaced 40-col or 80-col Thermal Receipt DSL.
    Guarantees every line has length <= payload.width_cols.
    Sections:
      1. Header
      2. Metadata
      3. Fixed-Width Item Table
      4. GST Tax Slab Summary
      5. Tender Breakdown
      6. Footer
    """
    w = payload.width_cols
    hr = "-" * w
    dbl = "=" * w
    lines: List[str] = []

    # 1. HEADER SECTION
    lines.append(_center(payload.store_name.upper(), w))
    if payload.branch_name:
        lines.append(_center(payload.branch_name, w))
    if payload.store_address:
        for ln in _wrap_lines(payload.store_address, w):
            lines.append(_center(ln, w))
    if payload.store_gstin:
        lines.append(_center(f"GSTIN: {payload.store_gstin}", w))
    if payload.store_phone:
        lines.append(_center(f"Ph: {payload.store_phone}", w))
    lines.append(dbl)
    lines.append(_center(payload.document_title.upper(), w))
    lines.append(hr)

    # 2. METADATA SECTION
    lines.append(_lr(f"Bill: {payload.invoice_no}", f"Dt: {payload.invoice_date}", w))
    if payload.register_code or payload.cashier_name:
        reg_lbl = f"Till: {payload.register_code or '-'}"
        csh_lbl = f"By: {payload.cashier_name or 'Cashier'}"
        lines.append(_lr(reg_lbl, csh_lbl, w))
    cust_line = f"Cust: {payload.customer_name}"
    if payload.customer_phone:
        lines.append(_lr(cust_line, payload.customer_phone, w))
    else:
        lines.append(_clip(cust_line, w))
    if payload.customer_gstin:
        lines.append(_clip(f"Cust GSTIN: {payload.customer_gstin}", w))
    lines.append(hr)

    # 3. FIXED-WIDTH ITEM TABLE SECTION
    total_qty = Decimal("0")
    if w == 40:
        # 40-col: Line1 Item name, Line2 QTY(5) RATE(10) DISC(8) AMT(13) + 4 gaps = 40
        lines.append(f"{'ITEM / PARTICULARS':<40}")
        lines.append(f"{'QTY':>5} {'RATE':>9} {'DISC':>8} {'AMOUNT':>15}")
        lines.append(hr)
        for idx, it in enumerate(payload.items, start=1):
            total_qty += Decimal(str(it.qty or 0))
            title = f"{idx}.{it.name}"
            if it.hsn_code:
                title += f" [{it.hsn_code}]"
            lines.append(_clip(title, 40))
            q_s = _fmt_qty(it.qty)
            r_s = _fmt_money(it.rate)
            d_s = _fmt_money(it.discount) if _q2(it.discount) > 0 else "-"
            a_s = _fmt_money(it.line_total)
            lines.append(f"{q_s:>5} {r_s:>9} {d_s:>8} {a_s:>15}"[:40])
    else:
        # 80-col: SN(3) + ITEM(31) + HSN(8) + QTY(6) + RATE(10) + DISC(8) + AMT(10) + 6 spaces = 80
        lines.append(
            f"{'SN':>2} {'ITEM DESCRIPTION':<30} {'HSN':<8} {'QTY':>6} {'RATE':>10} {'DISC':>8} {'AMOUNT':>10}"
        )
        lines.append(hr)
        for idx, it in enumerate(payload.items, start=1):
            total_qty += Decimal(str(it.qty or 0))
            sn_s = f"{idx:>2}"
            nm_s = _clip(it.name, 30)
            hsn_s = _clip(it.hsn_code or "-", 8)
            q_s = _fmt_qty(it.qty)
            r_s = _fmt_money(it.rate)
            d_s = _fmt_money(it.discount) if _q2(it.discount) > 0 else "-"
            a_s = _fmt_money(it.line_total)
            lines.append(
                f"{sn_s} {nm_s:<30} {hsn_s:<8} {q_s:>6} {r_s:>10} {d_s:>8} {a_s:>10}"[:80]
            )
    lines.append(hr)

    # 4. TOTALS + GST TAX SLAB SUMMARY SECTION
    lines.append(_lr(f"Items: {len(payload.items)}  Qty: {_fmt_qty(total_qty)}", f"Subtotal: {_fmt_money(payload.subtotal)}", w))
    if _q2(payload.total_discount) > 0:
        lines.append(_lr("Total Discount", f"-{_fmt_money(payload.total_discount)}", w))
    if _q2(payload.round_off) != Decimal("0.00"):
        ro = _q2(payload.round_off)
        ro_str = f"+{_fmt_money(ro)}" if ro > 0 else _fmt_money(ro)
        lines.append(_lr("Round Off", ro_str, w))
    lines.append(dbl)
    lines.append(_lr("NET PAYABLE (INR)", _fmt_money(payload.grand_total), w))
    lines.append(dbl)

    slabs = _compute_slabs_if_missing(payload)
    if slabs:
        lines.append(_clip("GST TAX SLAB SUMMARY", w))
        if w == 40:
            if payload.is_interstate:
                lines.append(f"{'GST%':>5} {'TAXABLE':>11} {'IGST':>10} {'TAX':>11}")
                for s in slabs:
                    lines.append(
                        f"{_fmt_qty(s.tax_rate)+'%':>5} {_fmt_money(s.taxable_value):>11} {_fmt_money(s.igst):>10} {_fmt_money(s.total_tax):>11}"[:40]
                    )
            else:
                lines.append(f"{'GST%':>5} {'TAXABLE':>11} {'CGST':>10} {'SGST':>11}")
                for s in slabs:
                    lines.append(
                        f"{_fmt_qty(s.tax_rate)+'%':>5} {_fmt_money(s.taxable_value):>11} {_fmt_money(s.cgst):>10} {_fmt_money(s.sgst):>11}"[:40]
                    )
        else:
            if payload.is_interstate:
                lines.append(f"{'SLAB':>6} {'TAXABLE VALUE':>18} {'IGST AMT':>18} {'TOTAL TAX':>35}")
                for s in slabs:
                    lines.append(
                        f"{_fmt_qty(s.tax_rate)+'%':>6} {_fmt_money(s.taxable_value):>18} {_fmt_money(s.igst):>18} {_fmt_money(s.total_tax):>35}"[:80]
                    )
            else:
                lines.append(f"{'SLAB':>6} {'TAXABLE VALUE':>18} {'CGST AMT':>16} {'SGST AMT':>16} {'TOTAL TAX':>20}")
                for s in slabs:
                    lines.append(
                        f"{_fmt_qty(s.tax_rate)+'%':>6} {_fmt_money(s.taxable_value):>18} {_fmt_money(s.cgst):>16} {_fmt_money(s.sgst):>16} {_fmt_money(s.total_tax):>20}"[:80]
                    )
        lines.append(_lr("Total GST Included" if payload.is_tax_inclusive else "Total GST", _fmt_money(payload.total_tax), w))
        lines.append(hr)

    # 5. TENDER BREAKDOWN SECTION
    if payload.tenders:
        lines.append(_clip("TENDER DETAILS", w))
        for t in payload.tenders:
            label = f"  {t.mode.upper()}" + (f" ({t.reference})" if t.reference else "")
            lines.append(_lr(label, _fmt_money(t.amount), w))
    if _q2(payload.tendered_amount) > 0:
        lines.append(_lr("Amount Tendered", _fmt_money(payload.tendered_amount), w))
    if _q2(payload.change_due) > 0:
        lines.append(_lr("Change Returned", _fmt_money(payload.change_due), w))
    lines.append(hr)

    # 6. FOOTER SECTION
    for ln in _wrap_lines(payload.footer_note, w):
        lines.append(_center(ln, w))
    lines.append(_center("SMRITI Retail OS · Fast-Thermal", w))

    return [ln[:w] for ln in lines]


def render_thermal_receipt_text(payload: ThermalReceiptPayload) -> str:
    return "\n".join(render_thermal_receipt_lines(payload))


def render_thermal_receipt_escpos(payload: ThermalReceiptPayload) -> bytes:
    """
    Wraps the deterministic 40/80-col Thermal Receipt DSL into raw ESC/POS bytes
    ready for QZ Tray / USB-COM / TCP raw printer dispatch without PDF generation.
    """
    lines = render_thermal_receipt_lines(payload)
    buf = bytearray()
    # ESC @ (Initialize printer)
    buf.extend(b"\x1b@")
    # Center + Emphasized ON for Store Header line 0
    if lines:
        buf.extend(b"\x1ba\x01\x1bE\x01")
        buf.extend((lines[0] + "\n").encode("ascii", errors="replace"))
        buf.extend(b"\x1bE\x00\x1ba\x00")
        body = "\n".join(lines[1:]) + "\n"
        buf.extend(body.encode("ascii", errors="replace"))
    # Feed 4 lines + GS V 66 3 (Partial paper cut)
    buf.extend(b"\n\n\n\n\x1dV\x42\x03")
    return bytes(buf)


def build_thermal_preview_response(payload: ThermalReceiptPayload) -> Dict[str, Any]:
    t0 = time.perf_counter()
    lines = render_thermal_receipt_lines(payload)
    text = "\n".join(lines)
    raw_bytes = render_thermal_receipt_escpos(payload)
    render_ms = round((time.perf_counter() - t0) * 1000.0, 3)
    return {
        "width_cols": payload.width_cols,
        "invoice_no": payload.invoice_no,
        "plain_text": text,
        "lines": lines,
        "line_count": len(lines),
        "escpos_base64": base64.b64encode(raw_bytes).decode("ascii"),
        "byte_length": len(raw_bytes),
        "render_ms": render_ms,
    }
