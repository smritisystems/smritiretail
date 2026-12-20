"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-20
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

@SmritiCapability(
    entity="item",
    capability="item.catalog",
    role="ADAPTER",
    canonicalOwner="src/components/itemMaster/ItemMasterWs.tsx"
)
"""

import json
import socket
import uuid as uuid_pkg
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

try:
    from zoneinfo import ZoneInfo
    KOLKATA_TZ = ZoneInfo("Asia/Kolkata")
except Exception:
    KOLKATA_TZ = timezone(timedelta(hours=5, minutes=30))

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from ..api.deps import TenantContext
from ..models.auth import User
from ..models.barcode import BarcodeLayout, BarcodePrintJob, PrintHistory
from ..models.system import SystemConfig
from ..models.tenant import Company
from ..schemas.barcode import (
    BarcodeLayoutCreate,
    BarcodeLayoutResponse,
    BarcodeLayoutUpdate,
    PrintHistoryResponse,
    PrinterSettingsRequest,
    PrintRequest,
)
from ..schemas.barcode_job import (
    PrintJobAckRequest,
    PrintJobCreateRequest,
    PrintJobResponse,
    PrintJobStatusUpdateRequest,
)
from .barcode_engine import BarcodeCompiler, ProtocolType
from .grn_barcode_print_guard import enforce_grn_print_authorization
from .printer_service import PrinterService


def serialize_layout(l: BarcodeLayout) -> BarcodeLayoutResponse:
    """Serialize a BarcodeLayout ORM row into API response schema."""
    elements = []
    prn_template = None
    if l.elements_json:
        try:
            data = json.loads(l.elements_json)
            if isinstance(data, dict):
                elements = data.get("elements", [])
                prn_template = data.get("prn_template")
            elif isinstance(data, list):
                elements = data
        except Exception:
            pass
    return BarcodeLayoutResponse(
        id=l.id,
        name=l.name,
        widthMm=float(l.width_mm),
        heightMm=float(l.height_mm),
        columns=l.columns or 1,
        isDefault=l.is_default or False,
        elements=elements,
        prnTemplate=prn_template,
    )


def generate_footwear_3stub_zpl(
    item: Dict[str, Any],
    company_name: str = "",
    company_address: str = "",
    company_email: str = "",
    default_mfg_date: Optional[str] = None,
) -> str:
    """
    Renders 100mm x 50.7mm 3-Part Footwear Box Label with dual tear-off counter/inventory stubs.
    Preserves byte-for-byte geometry and reverse print blocks from smriti_barcodes_2026-10-08.prn.
    """
    barcode = str(item.get("barcode") or "").strip()
    if not barcode:
        cand = str(item.get("code") or item.get("item_code") or "").strip()
        if cand and not cand.startswith("SKU-") and not cand.startswith("PROD-"):
            barcode = cand
        else:
            barcode = "8904551005335"

    raw_art = str(
        item.get("style_code")
        or item.get("style")
        or item.get("article")
        or item.get("article_no")
        or ""
    ).strip()
    if not raw_art:
        cand = str(item.get("code") or item.get("item_code") or "").strip()
        if cand and not cand.startswith("SKU-") and not cand.startswith("PROD-"):
            raw_art = cand
        else:
            raw_art = "CH-30-K"
    art_no = raw_art
    art_no_padded = f"{raw_art:<12}" if len(raw_art) < 12 else raw_art

    attrs = item.get("attributes") or {}
    size = str(item.get("size") or attrs.get("size") or "").strip()
    color = str(item.get("color") or item.get("shade") or attrs.get("color") or "").strip().upper()

    mrp_val = item.get("mrp", item.get("price", 0.0))
    try:
        mrp_str = f"{int(float(mrp_val))}"
    except Exception:
        mrp_str = str(mrp_val)

    brand_val = str(item.get("brand") or attrs.get("brand") or company_name or "").strip().upper()
    mfg_date = item.get("mfg_date") or default_mfg_date or datetime.now(timezone.utc).strftime("%m/%y")
    net_contents = str(item.get("net_contents") or "NET CONTENTS:1 Pair Footwear").strip()

    return f"""<xpml><page quantity='0' pitch='50.7 mm'></xpml>^XA
^SZ2^JMA
^MCY^PMN
^PW804
^JZY
^LH0,0^LRN
^XZ
<xpml></page></xpml><xpml><page quantity='1' pitch='50.7 mm'></xpml>^XA
^FO346,305
^BY2^BCN,66,N,N^FD{barcode}^FS
^FT390,399
^CI0
^AAN,27,15^FD{barcode}^FS
^FT772,357
^A0B,34,46^FD{brand_val}^FS
^FT355,271
^ADN,18,10^FD{company_address}^FS
^FT355,289
^ADN,18,10^FD{company_email}^FS
^FO627,62
^GB70,67,67^FS
^FT627,116
^A0N,65,72^FR^FD{size}^FS
^FT405,111
^A0N,37,49^FD{color}^FS
^FO416,15
^GB284,47,47^FS
^FT416,54
^A0N,45,44^FR^FD{art_no}     ^FS
^FO332,13
^GB367,117,3^FS
^FO334,57
^GB337,0,3^FS
^FT490,199
^A0N,17,23^FD |(Incl of all taxes)^FS
^FT488,175
^A0N,42,56^FD{mrp_str}/-^FS
^FT408,170
^A0N,28,38^FDMRP:^FS
^FT355,199
^A0N,17,23^FDMFG.Dt.:{mfg_date}^FS
^FT355,215
^ABN,11,7^FD{net_contents}^FS
^FT340,41
^A0N,17,23^FDArt.No.^FS
^FT340,103
^A0N,17,23^FDColor:^FS
^FO34,112
^BY1^BCN,30,N,N^FD{barcode}^FS
^FT26,165
^A0N,25,34^FD{barcode}^FS
^FO37,47
^GB70,67,67^FS
^FT37,101
^A0N,65,72^FR^FD{size}^FS
^FT116,63
^A0N,28,38^FD{color}^FS
^FT37,34
^A0N,28,27^FD{art_no}^FS
^FT17,146
^ABB,11,7^FD{brand_val}^FS
^FT116,84
^A0N,20,27^FDMRP:{mrp_str}/-^FS
^FT116,101
^A0N,17,23^FD(Incl of all taxes)^FS
^FO33,338
^BY1^BCN,30,N,N^FD{barcode}^FS
^FT26,394
^A0N,25,34^FD{barcode}^FS
^FO33,274
^GB70,67,67^FS
^FT33,328
^A0N,65,72^FR^FD{size}^FS
^FT116,289
^A0N,28,38^FD{color}^FS
^FT33,260
^A0N,28,27^FD{art_no}^FS
^FT16,372
^ABB,11,7^FD{brand_val}^FS
^FT116,310
^A0N,20,27^FDMRP:{mrp_str}/-^FS
^FT116,327
^A0N,17,23^FD(Incl of all taxes)^FS
^FO731,0
^GB0,405,3^FS
^FO324,236
^GB407,0,3^FS
^FT355,261
^A0N,20,27^FDMKTD.By:{company_name}^FS
^PQ1,0,1,Y
^XZ
<xpml></page></xpml><xpml><end/></xpml>"""


def _serialize_print_job(
    job: BarcodePrintJob,
    tenant_id: Optional[str],
    *,
    template_name: Optional[str] = None,
    include_stream: bool = False,
    svg_preview: Optional[str] = None,
) -> PrintJobResponse:
    """Serialize a BarcodePrintJob ORM record to PrintJobResponse."""
    return PrintJobResponse(
        id=job.id,
        tenant_id=tenant_id,
        company_id=job.company_id,
        branch_id=job.branch_id,
        requested_by=job.requested_by,
        printer_id=job.printer_id,
        template_id=job.template_id,
        template_name=template_name,
        target_dpi=job.target_dpi,
        target_protocol=job.target_protocol,
        total_items=job.total_items,
        total_labels=job.total_labels,
        status=job.status,
        payload_stream=job.payload_stream if include_stream else None,
        payload_hash=job.payload_hash,
        svg_preview=svg_preview,
        error_message=job.error_message,
        created_at=job.created_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
    )


class BarcodeRouterService:
    """Persistence and stream-dispatch orchestration for barcode router endpoints."""

    @staticmethod
    async def list_layouts(db: AsyncSession, company_id: str) -> List[BarcodeLayoutResponse]:
        q = select(BarcodeLayout).where(
            BarcodeLayout.company_id == company_id,
            BarcodeLayout.is_deleted == False,
        )
        res = await db.execute(q)
        layouts = res.scalars().all()
        layout_responses = [serialize_layout(l) for l in layouts]
        existing_ids = {lr.id for lr in layout_responses}
        if "lay-footwear-100x50-3stub" not in existing_ids:
            layout_responses.insert(
                0,
                BarcodeLayoutResponse(
                    id="lay-footwear-100x50-3stub",
                    name="Footwear Box Label — 100x50.7mm",
                    widthMm=100.0,
                    heightMm=50.7,
                    columns=1,
                    isDefault=True,
                    elements=[],
                    prnTemplate=None,
                ),
            )
        return layout_responses

    @staticmethod
    async def create_layout(
        db: AsyncSession,
        company_id: str,
        branch_id: Optional[str],
        username: str,
        req: BarcodeLayoutCreate,
    ) -> BarcodeLayoutResponse:
        if req.isDefault:
            q = select(BarcodeLayout).where(
                BarcodeLayout.company_id == company_id,
                BarcodeLayout.is_default == True,
                BarcodeLayout.is_deleted == False,
            )
            res = await db.execute(q)
            for d in res.scalars().all():
                d.is_default = False

        new_id = f"lay-{int(datetime.now(timezone.utc).timestamp())}"
        elements_data = {"elements": req.elements or [], "prn_template": req.prnTemplate}
        layout = BarcodeLayout(
            id=new_id,
            name=req.name,
            width_mm=req.widthMm,
            height_mm=req.heightMm,
            columns=req.columns or 1,
            is_default=req.isDefault or False,
            elements_json=json.dumps(elements_data),
            company_id=company_id,
            branch_id=branch_id,
            created_by=username,
            updated_by=username,
        )
        db.add(layout)
        await db.commit()
        await db.refresh(layout)
        return serialize_layout(layout)

    @staticmethod
    async def update_layout(
        db: AsyncSession,
        layout_id: str,
        company_id: str,
        username: str,
        req: BarcodeLayoutUpdate,
    ) -> BarcodeLayoutResponse:
        layout = await db.get(BarcodeLayout, layout_id)
        if not layout or layout.is_deleted or layout.company_id != company_id:
            raise HTTPException(status_code=404, detail="Barcode layout design not found.")

        if req.isDefault:
            q = select(BarcodeLayout).where(
                BarcodeLayout.company_id == company_id,
                BarcodeLayout.is_default == True,
                BarcodeLayout.id != layout_id,
                BarcodeLayout.is_deleted == False,
            )
            res = await db.execute(q)
            for d in res.scalars().all():
                d.is_default = False
            layout.is_default = True

        if req.name is not None:
            layout.name = req.name
        if req.widthMm is not None:
            layout.width_mm = req.widthMm
        if req.heightMm is not None:
            layout.height_mm = req.heightMm
        if req.columns is not None:
            layout.columns = req.columns

        if req.elements is not None or req.prnTemplate is not None:
            elements = req.elements
            prn_template = req.prnTemplate
            try:
                old_data = json.loads(layout.elements_json)
                if isinstance(old_data, dict):
                    if elements is None:
                        elements = old_data.get("elements", [])
                    if prn_template is None:
                        prn_template = old_data.get("prn_template")
            except Exception:
                pass
            layout.elements_json = json.dumps({"elements": elements or [], "prn_template": prn_template})

        layout.updated_by = username
        layout.modified_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(layout)
        return serialize_layout(layout)

    @staticmethod
    async def delete_layout(
        db: AsyncSession,
        layout_id: str,
        company_id: str,
        username: str,
    ) -> Dict[str, Any]:
        layout = await db.get(BarcodeLayout, layout_id)
        if not layout or layout.is_deleted or layout.company_id != company_id:
            raise HTTPException(status_code=404, detail="Barcode layout design not found.")

        layout.is_deleted = True
        layout.is_active = False
        layout.deleted_at = datetime.now(timezone.utc)
        layout.deleted_by = username
        await db.commit()
        return {"success": True}

    @staticmethod
    async def authorize_print(
        db: AsyncSession,
        tenant_ctx: TenantContext,
        current_user: User,
        req: PrintRequest,
    ) -> Dict[str, Any]:
        auth_map = await enforce_grn_print_authorization(
            db,
            tenant_ctx,
            current_user,
            source_type=req.source_type,
            grn_id=req.grn_id,
            reprint_reason=req.reprint_reason,
            override_reason=req.override_reason,
            items=req.items,
        )
        if any(v.get("overridden") for v in auth_map.values()):
            await db.commit()
        return {"authorized": True, "items": auth_map}

    @staticmethod
    async def print_labels(
        db: AsyncSession,
        tenant_ctx: TenantContext,
        current_user: User,
        req: PrintRequest,
    ) -> Dict[str, Any]:
        grn_auth_map = await enforce_grn_print_authorization(
            db,
            tenant_ctx,
            current_user,
            source_type=req.source_type,
            grn_id=req.grn_id,
            reprint_reason=req.reprint_reason,
            override_reason=req.override_reason,
            items=req.items,
        )
        layout_id_requested = req.layout_id or req.layoutId
        layout = None
        if layout_id_requested:
            layout = await db.get(BarcodeLayout, layout_id_requested)
            if not layout:
                q_lay = select(BarcodeLayout).where(
                    BarcodeLayout.name == layout_id_requested,
                    BarcodeLayout.company_id == tenant_ctx.company_id,
                    BarcodeLayout.is_deleted == False,
                )
                layout = (await db.execute(q_lay)).scalars().first()

        elements = []
        prn_template = req.templateContent or req.prnTemplate
        layout_width = 50.0
        layout_height = 25.0

        if layout:
            layout_width = float(layout.width_mm or 50.0)
            layout_height = float(layout.height_mm or 25.0)
            if layout.elements_json:
                try:
                    data = json.loads(layout.elements_json)
                    if isinstance(data, dict):
                        elements = data.get("elements", [])
                        if not prn_template:
                            prn_template = data.get("prn_template")
                    elif isinstance(data, list):
                        elements = data
                except Exception:
                    pass
        elif not layout_id_requested or layout_id_requested in (
            "default",
            "lay-footwear-100x50-3stub",
            "lay-premium-zpl",
            "tattly-threads-footwear-100x50.7",
        ):
            layout_width = 100.0
            layout_height = 50.7

        is_footwear_layout = (
            not layout_id_requested
            or layout_id_requested in (
                "default",
                "lay-footwear-100x50-3stub",
                "lay-premium-zpl",
                "tattly-threads-footwear-100x50.7",
            )
            or (
                layout
                and layout.id in ("lay-footwear-100x50-3stub", "lay-premium-zpl", "tattly-threads-footwear-100x50.7")
            )
            or (layout and abs(layout_width - 100.0) < 2.0 and abs(layout_height - 50.7) < 2.0 and not prn_template)
        )

        configured_printer = await PrinterService.get_configured_printer(db, company_id=tenant_ctx.company_id)
        connection_type = configured_printer.get("connection_type", "TCP")
        printer_ip = configured_printer.get("ip", "192.168.1.200")
        printer_port = int(configured_printer.get("port", 9100))
        usb_target = configured_printer.get("usb_target", "LPT1")

        company_trade_name = None
        company_address = None
        company_email = None

        if is_footwear_layout or prn_template:
            cfg_q = select(SystemConfig).where(
                SystemConfig.company_id == tenant_ctx.company_id,
                SystemConfig.is_deleted == False,
            )
            cfgs = (await db.execute(cfg_q)).scalars().all()
            cfg_map = {c.key: c.value for c in cfgs}

            company_trade_name = cfg_map.get("business_trade_name") or cfg_map.get("legal_metrology_marketer")
            if not company_trade_name:
                comp_row = (await db.execute(select(Company).where(Company.id == tenant_ctx.company_id))).scalars().first()
                company_trade_name = comp_row.name or "" if comp_row else ""

            company_address = cfg_map.get("legal_metrology_address") or cfg_map.get("business_address") or ""
            company_email = cfg_map.get("legal_metrology_email") or cfg_map.get("customer_care_email") or ""

        if getattr(req, "saveAsPrn", False):
            active_dispatch_mode = "prn"
        elif req.dispatch_mode or req.dispatchMode:
            active_dispatch_mode = (req.dispatch_mode or req.dispatchMode).lower().strip()
        else:
            active_dispatch_mode = configured_printer.get("dispatch_mode", "server_tcp")

        target_printer_name = str(
            req.targetPrinter or getattr(req, "target_printer", None) or configured_printer.get("printer_name", "") or ""
        )
        req_lang = str(getattr(req, "printer_language", None) or req.language or "").lower().strip()
        is_dpl = (
            req_lang == "dpl"
            or "dpl" in target_printer_name.lower()
            or "honeywell" in target_printer_name.lower()
            or "ih-2" in target_printer_name.lower()
        )

        full_raw_stream_list = []
        log_entries = []

        for item_idx, item in enumerate(req.items):
            grn_meta = grn_auth_map.get(item_idx, {})
            prod_name = item.get("name", "Product")
            prod_code = item.get("code", "000000")
            prod_price = float(item.get("price", 0.0))
            prod_mrp = float(item.get("mrp", prod_price))
            qty = int(item.get("qty", 1))

            attrs = item.get("attributes") or {}
            prod_size = str(item.get("size") or attrs.get("size") or "").strip()
            prod_color = str(
                item.get("color") or item.get("shade") or attrs.get("color") or attrs.get("colour") or item.get("colour") or ""
            ).strip().upper()
            prod_style = str(
                item.get("style") or item.get("style_code") or item.get("article") or item.get("article_no") or ""
            ).strip()
            if not prod_style:
                cand = str(item.get("code") or item.get("item_code") or "").strip()
                prod_style = cand if (cand and not cand.startswith("SKU-") and not cand.startswith("PROD-")) else "CH-30-K"

            prod_barcode = str(grn_meta.get("barcode") or item.get("barcode") or "").strip()
            if not prod_barcode:
                cand = str(item.get("code") or item.get("item_code") or "").strip()
                prod_barcode = cand if (cand and not cand.startswith("SKU-") and not cand.startswith("PROD-")) else "8904551005335"

            if is_footwear_layout:
                if is_dpl:
                    raw_stream = PrinterService.generate_dpl_footwear_label(
                        barcode=prod_barcode,
                        size=prod_size,
                        color=prod_color,
                        style=prod_style,
                        mrp=prod_mrp,
                        pkd_date=item.get("pkd_date") or item.get("mfg_date"),
                        brand=company_trade_name or item.get("brand") or "",
                        company_address=company_address or "",
                        company_email=company_email or "",
                    )
                else:
                    raw_stream = generate_footwear_3stub_zpl(
                        item=item,
                        company_name=company_trade_name or "",
                        company_address=company_address or "",
                        company_email=company_email or "",
                    )
            elif prn_template:
                mfg_date = datetime.now(KOLKATA_TZ).strftime("%m/%y")
                mrp_val = item.get("mrp", item.get("price", 0.0))
                try:
                    mrp_str = f"{int(float(mrp_val))}"
                except Exception:
                    mrp_str = str(mrp_val)

                brand_val = item.get("brand") or "SMRITI"
                if not brand_val or brand_val == "SMRITI":
                    brand_val = attrs.get("brand") or "SMRITI"

                raw_stream = prn_template
                raw_art = str(
                    item.get("style_code") or item.get("style") or item.get("code") or item.get("item_code") or ""
                ).strip()
                art_no_padded = f"{raw_art:<12}" if len(raw_art) < 12 else raw_art

                raw_stream = raw_stream.replace("{mfg_date}", mfg_date)
                raw_stream = raw_stream.replace("{pkd_date}", mfg_date)
                raw_stream = raw_stream.replace("{mrp}", mrp_str)
                raw_stream = raw_stream.replace("{brand}", brand_val)
                raw_stream = raw_stream.replace("{style}", raw_art)
                raw_stream = raw_stream.replace("{style_code}", raw_art)
                raw_stream = raw_stream.replace("{art_no}", raw_art)
                raw_stream = raw_stream.replace("{art_no_padded}", art_no_padded)
                raw_stream = raw_stream.replace("{color}", prod_color)
                raw_stream = raw_stream.replace("{colour}", prod_color)
                raw_stream = raw_stream.replace("{barcode}", prod_barcode)
                raw_stream = raw_stream.replace("{size}", prod_size)
                raw_stream = raw_stream.replace("{company_name}", company_trade_name or "")
                raw_stream = raw_stream.replace("{address}", company_address or "")
                raw_stream = raw_stream.replace("{email}", company_email or "")
                raw_stream = raw_stream.replace(
                    "{net_contents}", str(item.get("net_contents") or "NET CONTENTS:1 Pair Footwear")
                )

                for key, val in item.items():
                    if val is not None:
                        raw_stream = raw_stream.replace(f"{{{key}}}", str(val))
                        raw_stream = raw_stream.replace(f"{{{key.lower()}}}", str(val))

                if isinstance(attrs, dict):
                    for k, v in attrs.items():
                        if v is not None:
                            raw_stream = raw_stream.replace(f"{{{k}}}", str(v))
                            raw_stream = raw_stream.replace(f"{{{k.lower()}}}", str(v))
            elif is_dpl:
                raw_stream = PrinterService.generate_dpl_label(
                    item_code=prod_code,
                    barcode=prod_barcode or prod_code,
                    name=prod_name,
                    price=prod_price,
                    mrp=prod_mrp,
                    size=prod_size,
                    color=prod_color,
                    brand=company_trade_name or item.get("brand") or "SMRITI",
                    width_mm=layout_width,
                    height_mm=layout_height,
                )
            else:
                zpl_parts = ["^XA", f"^PW{int(layout_width * 8)}", f"^LL{int(layout_height * 8)}"]
                for el in elements:
                    type_val = el.get("type")
                    x = int(el.get("x", 0) * 8)
                    y = int(el.get("y", 0) * 8)
                    field = el.get("field")

                    if field == "name":
                        text_val = prod_name
                    elif field == "code":
                        text_val = prod_code
                    elif field == "price":
                        text_val = f"Rs.{prod_price:.2f}"
                    elif field == "mrp":
                        text_val = f"MRP: Rs.{prod_mrp:.2f}"
                    elif field == "size":
                        text_val = f"Size: {prod_size}"
                    elif field == "color":
                        text_val = f"Color: {prod_color}"
                    else:
                        text_val = el.get("staticText", "")

                    if type_val == "text":
                        zpl_parts.append(f"^FO{x},{y}^A0N,24,24^FD{text_val}^FS")
                    elif type_val == "barcode":
                        zpl_parts.append(f"^FO{x},{y}^BY2^BCN,60,Y,N,N^FD{prod_code}^FS")

                zpl_parts.append("^XZ")
                raw_stream = "\n".join(zpl_parts)

            for _ in range(qty):
                full_raw_stream_list.append(raw_stream)

            history_id = f"prn-log-{int(datetime.now(timezone.utc).timestamp())}-{uuid_pkg.uuid4().hex[:4]}"
            log_entries.append(
                PrintHistory(
                    id=history_id,
                    user=current_user.username,
                    item_code=prod_code,
                    item_name=prod_name,
                    barcode=prod_barcode or item.get("barcode", prod_code),
                    quantity=qty,
                    status="Pending" if active_dispatch_mode == "qz_tray" else "Success",
                    error_message="Awaiting QZ Tray client execution" if active_dispatch_mode == "qz_tray" else None,
                    grn_id=grn_meta.get("grn_id") or req.grn_id,
                    grn_item_id=grn_meta.get("grn_item_id"),
                    reprint_reason=grn_meta.get("reprint_reason") or req.reprint_reason,
                    company_id=tenant_ctx.company_id,
                    branch_id=tenant_ctx.branch_id,
                    created_by=current_user.username,
                    updated_by=current_user.username,
                )
            )

        error_msg = None
        print_status = "Pending" if active_dispatch_mode == "qz_tray" else "Success"

        if full_raw_stream_list and active_dispatch_mode == "server_tcp":
            payload = "\n".join(full_raw_stream_list)
            try:
                if connection_type == "USB":
                    if usb_target.upper().startswith("COM") or "/" in usb_target or "\\" in usb_target:
                        with open(usb_target, "wb") as f:
                            f.write(payload.encode("utf-8"))
                    else:
                        try:
                            import win32print
                            hPrinter = win32print.OpenPrinter(usb_target)
                            try:
                                win32print.StartDocPrinter(hPrinter, 1, ("SMRITI Barcode Label", None, "RAW"))
                                try:
                                    win32print.StartPagePrinter(hPrinter)
                                    win32print.WritePrinter(hPrinter, payload.encode("utf-8"))
                                    win32print.EndPagePrinter(hPrinter)
                                finally:
                                    win32print.EndDocPrinter(hPrinter)
                            finally:
                                win32print.ClosePrinter(hPrinter)
                        except ImportError:
                            with open("simulated_printer_output.txt", "ab") as f:
                                f.write(payload.encode("utf-8"))
                else:
                    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                        s.settimeout(5.0)
                        s.connect((printer_ip, printer_port))
                        s.sendall(payload.encode("utf-8"))
            except Exception as e:
                error_msg = str(e)
                print_status = "Failed"

        for entry in log_entries:
            if active_dispatch_mode == "server_tcp":
                if print_status == "Failed":
                    entry.status = "Failed"
                    entry.error_message = error_msg
            elif active_dispatch_mode == "prn":
                entry.status = "Success"
                entry.error_message = "PRN File Generated"
            elif active_dispatch_mode == "qz_tray":
                entry.status = "Pending"
                entry.error_message = "Awaiting QZ Tray client execution"
            db.add(entry)

        await db.commit()

        if active_dispatch_mode == "prn":
            return {
                "success": True,
                "dispatch_mode": "prn",
                "message": f"Generated PRN script for {len(full_raw_stream_list)} labels successfully.",
                "prn_content": "\n".join(full_raw_stream_list) if full_raw_stream_list else "",
            }

        if active_dispatch_mode == "qz_tray":
            primary_job_id = log_entries[0].id if log_entries else f"prn-qz-{int(datetime.now(timezone.utc).timestamp())}"
            target_prn = req.targetPrinter or (configured_printer.get("usb_target") if configured_printer else None)
            return {
                "success": True,
                "dispatch_mode": "qz_tray",
                "job_id": primary_job_id,
                "job_ids": [e.id for e in log_entries],
                "language": "dpl" if is_dpl else (req.language or "zpl"),
                "payload": "\n".join(full_raw_stream_list) if full_raw_stream_list else "",
                "encoding": "utf-8",
                "suggested_printer": target_prn,
                "message": f"Generated {len(full_raw_stream_list)} labels for QZ Tray local dispatch.",
            }

        target_str = f"USB port {usb_target}" if connection_type == "USB" else f"IP {printer_ip}:{printer_port}"
        if print_status == "Failed":
            raise HTTPException(
                status_code=400,
                detail=f"Label stream generated but failed to dispatch to printer at {target_str}. Error: {error_msg}",
            )

        return {
            "success": True,
            "dispatch_mode": "server_tcp",
            "message": f"Printed {len(full_raw_stream_list)} labels successfully.",
            "printer": target_str,
        }

    @staticmethod
    async def ack_print_history(
        db: AsyncSession,
        job_id: str,
        company_id: str,
        username: str,
        req: PrintJobAckRequest,
    ) -> Dict[str, Any]:
        q = select(PrintHistory).where(
            PrintHistory.id == job_id,
            PrintHistory.company_id == company_id,
        )
        history = (await db.execute(q)).scalars().first()
        if not history:
            raise HTTPException(status_code=404, detail="Print job not found.")

        history.status = "Success" if req.success else "Failed"
        if req.success:
            printer_info = req.printer_name or req.printerName or "QZ Tray"
            history.error_message = f"Printed via QZ Tray ({printer_info})"
        else:
            history.error_message = req.error_message or req.errorMessage or "QZ Tray dispatch failed"

        history.updated_at = datetime.now(timezone.utc)
        history.updated_by = username
        await db.commit()

        return {
            "success": True,
            "job_id": job_id,
            "status": history.status,
            "message": f"Print job {job_id} status updated to {history.status}.",
        }

    @staticmethod
    async def list_print_history(db: AsyncSession, company_id: str) -> List[PrintHistoryResponse]:
        q = (
            select(PrintHistory)
            .where(PrintHistory.company_id == company_id, PrintHistory.is_deleted == False)
            .order_by(PrintHistory.created_at.desc())
            .limit(100)
        )
        histories = (await db.execute(q)).scalars().all()
        return [
            PrintHistoryResponse(
                id=h.id,
                user=h.user,
                itemCode=h.item_code,
                itemName=h.item_name,
                barcode=h.barcode,
                quantity=h.quantity,
                status=h.status,
                errorMessage=h.error_message,
                createdAt=h.created_at,
            )
            for h in histories
        ]

    @staticmethod
    async def save_printer_settings(
        db: AsyncSession,
        company_id: str,
        req: PrinterSettingsRequest,
    ) -> Dict[str, Any]:
        comp_key = f"printer_connection_{company_id}"
        obj = (await db.execute(select(SystemConfig).where(SystemConfig.key == comp_key))).scalars().first()

        val_dict = {
            "connection_type": req.connection_type or "TCP",
            "ip": req.ip,
            "port": req.port,
            "usb_target": req.usb_target,
            "dispatch_mode": req.print_dispatch_mode or "server_tcp",
        }
        val_json = json.dumps(val_dict)

        if obj:
            obj.value = val_json
        else:
            db.add(
                SystemConfig(
                    id=f"cfg-{int(datetime.now(timezone.utc).timestamp())}",
                    key=comp_key,
                    value=val_json,
                    category="Printing",
                )
            )

        if req.print_dispatch_mode:
            mode_key = f"print_dispatch_mode_{company_id}"
            mode_obj = (await db.execute(select(SystemConfig).where(SystemConfig.key == mode_key))).scalars().first()
            if mode_obj:
                mode_obj.value = req.print_dispatch_mode
            else:
                db.add(
                    SystemConfig(
                        id=f"cfg-mode-{int(datetime.now(timezone.utc).timestamp())}",
                        key=mode_key,
                        value=req.print_dispatch_mode,
                        category="Printing",
                    )
                )

        await db.commit()
        return {
            "success": True,
            "connection_type": req.connection_type,
            "ip": req.ip,
            "port": req.port,
            "usb_target": req.usb_target,
            "print_dispatch_mode": req.print_dispatch_mode or "server_tcp",
        }

    @staticmethod
    async def create_print_job(
        db: AsyncSession,
        tenant_ctx: TenantContext,
        current_user: User,
        request: PrintJobCreateRequest,
    ) -> PrintJobResponse:
        grn_auth_map = await enforce_grn_print_authorization(
            db,
            tenant_ctx,
            current_user,
            source_type=request.source_type,
            grn_id=request.grn_id,
            reprint_reason=request.reprint_reason,
            override_reason=request.override_reason,
            items=[it.model_dump() for it in request.items],
        )
        resolved_grn_id = request.grn_id
        for item_idx, it in enumerate(request.items):
            meta = grn_auth_map.get(item_idx)
            if meta:
                if meta.get("barcode"):
                    it.barcode = meta["barcode"]
                if meta.get("grn_item_id"):
                    it.grn_item_id = meta["grn_item_id"]
                if not resolved_grn_id and meta.get("grn_id"):
                    resolved_grn_id = meta["grn_id"]

        if request.idempotency_key:
            stmt = select(BarcodePrintJob).where(BarcodePrintJob.idempotency_key == request.idempotency_key)
            existing_job = (await db.execute(stmt)).scalars().first()
            if existing_job:
                return _serialize_print_job(
                    existing_job,
                    tenant_ctx.tenant_id,
                    template_name=existing_job.template_id,
                    include_stream=True,
                )

        proto = ProtocolType.ZPL
        proto_str = (request.protocol or "ZPL").upper()
        if proto_str == "DPL":
            proto = ProtocolType.DPL
        elif proto_str == "SVG":
            proto = ProtocolType.SVG

        try:
            compilation = BarcodeCompiler.compile(
                template_id=request.template_id,
                items=request.items,
                protocol=proto,
                dpi=request.dpi,
            )
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Label compilation error: {str(e)}")

        job_id = f"job-{uuid_pkg.uuid4().hex[:12]}"
        requested_by = current_user.username or current_user.email or "operator"
        new_job = BarcodePrintJob(
            id=job_id,
            company_id=tenant_ctx.company_id,
            branch_id=tenant_ctx.branch_id,
            idempotency_key=request.idempotency_key,
            requested_by=requested_by,
            printer_id=request.printer_id,
            template_id=compilation.template_id,
            target_dpi=compilation.dpi,
            target_protocol=proto.value,
            total_items=compilation.total_items,
            total_labels=compilation.total_labels,
            status="READY",
            payload_hash=compilation.payload_hash,
            payload_stream=compilation.payload_stream,
            source_type=(request.source_type or "GRN").upper(),
            grn_id=resolved_grn_id,
            reprint_reason=request.reprint_reason,
            labels_metadata=json.dumps([
                {
                    "code": it.code,
                    "barcode": it.barcode,
                    "qty": it.qty,
                    "grn_item_id": it.grn_item_id,
                }
                for it in request.items
            ]),
        )

        db.add(new_job)
        for item_idx, it in enumerate(request.items):
            meta = grn_auth_map.get(item_idx, {})
            db.add(
                PrintHistory(
                    id=f"prn-joblog-{job_id[-8:]}-{item_idx}",
                    user=requested_by,
                    item_code=it.code or "",
                    item_name=it.name or it.code or "Item",
                    barcode=it.barcode or "",
                    quantity=int(it.qty or 1),
                    status="Success",
                    error_message=None,
                    grn_id=meta.get("grn_id") or resolved_grn_id,
                    grn_item_id=meta.get("grn_item_id") or it.grn_item_id,
                    reprint_reason=meta.get("reprint_reason") or request.reprint_reason,
                    company_id=tenant_ctx.company_id,
                    branch_id=tenant_ctx.branch_id,
                    created_by=requested_by,
                    updated_by=requested_by,
                )
            )
        await db.commit()
        await db.refresh(new_job)

        return _serialize_print_job(
            new_job,
            tenant_ctx.tenant_id,
            template_name=compilation.template_name,
            include_stream=True,
            svg_preview=compilation.svg_preview,
        )

    @staticmethod
    async def list_print_jobs(
        db: AsyncSession,
        tenant_id: Optional[str],
        limit: int,
        offset: int,
    ) -> List[PrintJobResponse]:
        stmt = select(BarcodePrintJob).order_by(BarcodePrintJob.created_at.desc()).limit(limit).offset(offset)
        jobs = (await db.execute(stmt)).scalars().all()
        return [_serialize_print_job(j, tenant_id, include_stream=False) for j in jobs]

    @staticmethod
    async def get_print_job(
        db: AsyncSession,
        tenant_id: Optional[str],
        job_id: str,
    ) -> PrintJobResponse:
        stmt = select(BarcodePrintJob).where(BarcodePrintJob.id == job_id)
        job = (await db.execute(stmt)).scalars().first()
        if not job:
            raise HTTPException(status_code=404, detail="Print job not found.")
        return _serialize_print_job(job, tenant_id, include_stream=True)

    @staticmethod
    async def update_print_job_status(
        db: AsyncSession,
        tenant_id: Optional[str],
        job_id: str,
        body: PrintJobStatusUpdateRequest,
    ) -> PrintJobResponse:
        stmt = select(BarcodePrintJob).where(BarcodePrintJob.id == job_id)
        job = (await db.execute(stmt)).scalars().first()
        if not job:
            raise HTTPException(status_code=404, detail="Print job not found.")

        job.status = body.status.upper()
        if body.error_message:
            job.error_message = body.error_message
        if job.status == "PRINTING" and not job.started_at:
            job.started_at = datetime.now(timezone.utc)
        elif job.status in ("COMPLETED", "FAILED", "CANCELLED"):
            job.completed_at = datetime.now(timezone.utc)

        await db.commit()
        await db.refresh(job)
        return _serialize_print_job(job, tenant_id, include_stream=False)

    @staticmethod
    async def acknowledge_barcode_print_job(
        db: AsyncSession,
        tenant_id: Optional[str],
        job_id: str,
        body: PrintJobAckRequest,
    ) -> PrintJobResponse:
        stmt = select(BarcodePrintJob).where(BarcodePrintJob.id == job_id)
        job = (await db.execute(stmt)).scalars().first()
        if not job:
            raise HTTPException(status_code=404, detail="Print job not found.")

        if body.success:
            job.status = "COMPLETED"
        else:
            job.status = "FAILED"
            job.error_message = body.error_message or body.errorMessage or "Spooler dispatch error"

        if body.printer_name or body.printerName:
            job.printer_id = body.printer_name or body.printerName

        job.completed_at = datetime.now(timezone.utc)
        if not job.started_at:
            job.started_at = job.completed_at

        await db.commit()
        await db.refresh(job)
        return _serialize_print_job(job, tenant_id, include_stream=False)
