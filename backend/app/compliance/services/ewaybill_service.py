"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.35.0
Created      : 2026-08-28
Modified     : 2026-08-28
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="compliance", capability="compliance.ewaybill", role="CANONICAL")

SMRITI Government Integration Platform (SGIP) — E-Way Bill Service Orchestrator.
Coordinates statutory ₹50,000 threshold evaluation, NIC EWB Part A & Part B generation,
export payload builders, Rule 55 Delivery Challan generation, distance calculation,
vehicle updates, and audit logging.
"""

import json
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import TenantContext
from app.compliance.connectors.ewaybill.connector import EWayBillConnector
from app.compliance.connectors.ewaybill.payloads import build_generate_payload
from app.compliance.exceptions import PolicyViolationException
from app.compliance.models.compliance import ComplianceAuditLog
from app.compliance.schemas.compliance import (
    EWayBillGenerationRequest,
    EWayBillResponse,
    CancelComplianceDocRequest,
)
from app.core.config import settings
from app.core.gst_engine import GST_STATE_CODES
from app.models.crm import Customer
from app.models.distribution import EWayBill
from app.models.identity_registry import SmritiIdentityAlias
from app.models.inventory import Product, StockTransfer, Warehouse
from app.models.sales import SalesInvoice
from app.models.tenant import Company
from app.services.company_policy_service import CompanyPolicyService
from app.services.identity.engine import IdentityEngine

# Statutory Indian GSTIN validation pattern & canonical reference alias
GSTIN_REGEX = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$")
GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
VALID_GST_STATE_CODES = GST_STATE_CODES


def compute_gstin_checksum(gstin14: str) -> str:
    """Calculate the 15th statutory check character using GSTN Luhn Mod 36 algorithm."""
    total = 0
    for i, ch in enumerate(gstin14.upper()):
        cval = GSTIN_CHARS.index(ch)
        factor = 1 if (i % 2 == 0) else 2
        prod = cval * factor
        quotient, remainder = divmod(prod, 36)
        total += quotient + remainder
    check_val = (36 - (total % 36)) % 36
    return GSTIN_CHARS[check_val]


def is_valid_gstin_checksum(gstin: str) -> bool:
    """Verify statutory checksum digit on 15-character GSTIN."""
    if not gstin or len(gstin) != 15:
        return False
    try:
        return compute_gstin_checksum(gstin[:14]) == gstin[14].upper()
    except (ValueError, KeyError, IndexError):
        return False


class EWayBillService:
    """
    High-level business service for NIC E-Way Bill operations.
    Orchestrates statutory 2026 E-Way Bill lifecycle, entity persistence,
    and audit tracking.
    """

    STATUTORY_THRESHOLD_INR = 50000.00

    def __init__(
        self,
        db: AsyncSession,
        tenant_ctx: Optional[TenantContext] = None,
        connector: Optional[EWayBillConnector] = None,
        *,
        tenant: Optional[TenantContext] = None,
    ) -> None:
        resolved_tenant = tenant_ctx or tenant
        self.db = db
        self.tenant_ctx = resolved_tenant
        self.tenant = resolved_tenant
        self.connector = connector or EWayBillConnector()

    async def _get_company(self) -> Optional[Company]:
        company_id = self.tenant_ctx.company_id if self.tenant_ctx else None
        if not company_id:
            return None
        res = await self.db.execute(
            select(Company).where(
                Company.id == company_id,
                Company.is_deleted == False,
            )
        )
        return res.scalar_one_or_none()

    async def _batch_load_products(self, product_ids: List[str]) -> Dict[str, Product]:
        """Batch load products in a single SQL query to prevent N+1 overhead."""
        unique_ids = list(set(pid for pid in product_ids if pid))
        if not unique_ids:
            return {}
        res = await self.db.execute(
            select(Product).where(Product.id.in_(unique_ids))
        )
        return {p.id: p for p in res.scalars().all()}

    def _validate_gstin(self, gstin: Optional[str], label: str = "GSTIN") -> Tuple[bool, Optional[str]]:
        """Validate format, state code, and Mod 36 checksum of statutory GSTIN."""
        if not gstin or gstin == "URP":
            return True, None
        if not GSTIN_REGEX.match(gstin):
            return False, f"Invalid {label} format '{gstin}'. Expected 15-character alphanumeric GSTIN."
        state_prefix = gstin[:2]
        if state_prefix not in VALID_GST_STATE_CODES:
            return False, f"Invalid State Code '{state_prefix}' in {label} '{gstin}'."
        if not is_valid_gstin_checksum(gstin):
            expected = compute_gstin_checksum(gstin[:14])
            return False, f"Invalid {label} checksum in '{gstin}'. Expected check digit '{expected}', got '{gstin[14]}'."
        return True, None

    @staticmethod
    def _validate_transport_completeness(
        trans_distance_km: Optional[int],
        trans_mode: str,
        vehicle_no: Optional[str],
        lr_number: Optional[str],
    ) -> None:
        if trans_distance_km is None:
            raise HTTPException(status_code=422, detail="E-Way Bill requires a transport distance.")
        if trans_mode == "1" and not vehicle_no:
            raise HTTPException(status_code=422, detail="E-Way Bill requires a vehicle number for road transport.")
        if trans_mode in {"2", "3", "4"} and not lr_number:
            raise HTTPException(status_code=422, detail="E-Way Bill requires a transport document number for non-road transport.")

    @classmethod
    def requires_eway_bill(cls, invoice_value: float, is_interstate: bool = False) -> bool:
        """
        Determines whether an invoice legally mandates an E-Way Bill.
        Statutory Rule: Required if Total Invoice Value >= ₹50,000 or mandatory interstate transit.
        """
        return invoice_value >= cls.STATUTORY_THRESHOLD_INR or (is_interstate and invoice_value > 0)

    async def generate_ewaybill(self, request: EWayBillGenerationRequest) -> EWayBillResponse:
        """
        Generates statutory E-Way Bill via NIC connector with database entity persistence and audit logging.
        """
        start_time = time.time()
        
        raw_payload = {
            "supplyType": "O",
            "subSupplyType": "1",
            "docType": request.doc_type,
            "docNo": request.doc_no,
            "document_date": request.document_date,
            "fromGstin": request.from_gstin,
            "toGstin": request.to_gstin,
            "from_trade_name": request.from_trade_name or "",
            "from_addr1": request.from_addr1 or "",
            "from_addr2": request.from_addr2 or "",
            "from_place": request.from_place or "",
            "from_state_code": request.from_state_code or int(request.from_gstin[:2]),
            "actual_from_state_code": request.actual_from_state_code or request.from_state_code or int(request.from_gstin[:2]),
            "from_pincode": request.from_pincode,
            "to_trade_name": request.to_trade_name or "",
            "to_addr1": request.to_addr1 or "",
            "to_addr2": request.to_addr2 or "",
            "to_place": request.to_place or "",
            "to_state_code": request.to_state_code or int(request.to_gstin[:2]) if request.to_gstin != "URP" else 96,
            "actual_to_state_code": request.actual_to_state_code or request.to_state_code or (int(request.to_gstin[:2]) if request.to_gstin != "URP" else 96),
            "to_pincode": request.to_pincode,
            "total_invoice_value": request.total_invoice_value,
            "total_taxable_amount": request.total_taxable_amount or request.total_invoice_value,
            "cgst_amount": request.cgst_amount,
            "sgst_amount": request.sgst_amount,
            "igst_amount": request.igst_amount,
            "cess_amount": request.cess_amount,
            "other_value": request.other_value,
            "cess_non_advol_value": request.cess_non_advol_value,
            "trans_distance_km": request.trans_distance_km,
            "trans_mode": request.trans_mode,
            "transporterId": request.transporter_id or "",
            "transporterName": request.transporter_name or "",
            "trans_doc_no": request.trans_doc_no or "",
            "trans_doc_date": request.trans_doc_date or "",
            "vehicleNo": request.vehicle_no or "",
            "vehicle_type": request.vehicle_type,
            "transaction_type": request.trans_type,
            "items": [item.model_dump() for item in request.items],
        }

        if settings.EWAYBILL_LIVE_ENABLED:
            if not request.items:
                raise PolicyViolationException("SGIP-EWB-VAL-007: Item details are required for live NIC submission.")
            payload = build_generate_payload(raw_payload)
        else:
            payload = {
                "supplyType": raw_payload["supplyType"],
                "subSupplyType": raw_payload["subSupplyType"],
                "docType": raw_payload["docType"],
                "docNo": raw_payload["docNo"],
                "fromGstin": raw_payload["fromGstin"],
                "toGstin": raw_payload["toGstin"],
                "fromPincode": raw_payload["from_pincode"],
                "toPincode": raw_payload["to_pincode"],
                "totInvValue": raw_payload["total_invoice_value"],
                "transDistance": raw_payload["trans_distance_km"],
                "transporterId": raw_payload["transporterId"],
                "transporterName": raw_payload["transporterName"],
                "vehicleNo": raw_payload["vehicleNo"],
            }

        # Authenticate
        credentials = (
            {"username": settings.EWAYBILL_USERNAME, "password": settings.EWAYBILL_PASSWORD}
            if settings.EWAYBILL_LIVE_ENABLED
            else {"username": "TEST_EWB_USER", "password": "TEST_EWB_PASSWORD"}
        )
        token = self.connector.authenticate(credentials)
        result = self.connector.submit(payload, token=token)
        duration_ms = int((time.time() - start_time) * 1000)

        # Parse statutory timestamps
        ewb_date_dt = datetime.strptime(result["eway_bill_date"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        valid_upto_dt = datetime.strptime(result["valid_upto"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)

        # Record or update canonical EWayBill database entity
        stmt = select(EWayBill).where(
            (EWayBill.invoice_id == request.invoice_id) | (EWayBill.document_no == request.doc_no)
        )
        existing_res = await self.db.execute(stmt)
        ewb_record = existing_res.scalars().first()

        if not ewb_record:
            company_id = self.tenant_ctx.company_id if self.tenant_ctx else None
            branch_id = self.tenant_ctx.branch_id if self.tenant_ctx else None
            tech_id, identity_code = await IdentityEngine.allocate_internal(
                session=self.db,
                entity_type="EWAY_BILL",
                tenant_id=company_id,
                company_id=company_id,
                branch_id=branch_id,
                purpose="ENTITY_CREATION",
            )
            ewb_record = EWayBill(
                id=tech_id,
                identity_code=identity_code,
                eway_bill_no=result["eway_bill_no"],
                document_type=request.doc_type or "INVOICE",
                document_id=request.invoice_id,
                document_no=request.doc_no,
                invoice_id=request.invoice_id,
                supply_type=payload.get("supplyType", "O"),
                sub_supply_type=int(payload.get("subSupplyType", 1)),
                trans_type=request.trans_type or 1,
                gstin_from=request.from_gstin,
                gstin_to=request.to_gstin,
                dispatch_from_gstin=request.dispatch_from_gstin or request.from_gstin,
                dispatch_from_trade_name=request.dispatch_from_trade_name,
                dispatch_from_place=request.dispatch_from_place,
                dispatch_from_pincode=request.dispatch_from_pincode or request.from_pincode,
                dispatch_from_state_code=request.dispatch_from_state_code,
                dispatch_from_addr1=request.dispatch_from_addr1,
                dispatch_from_addr2=request.dispatch_from_addr2,
                ship_to_gstin=request.ship_to_gstin or request.to_gstin,
                ship_to_trade_name=request.ship_to_trade_name,
                ship_to_place=request.ship_to_place,
                ship_to_pincode=request.ship_to_pincode or request.to_pincode,
                ship_to_state_code=request.ship_to_state_code,
                ship_to_addr1=request.ship_to_addr1,
                ship_to_addr2=request.ship_to_addr2,
                total_taxable_amount=request.total_taxable_amount or request.total_invoice_value,
                cgst_amount=request.cgst_amount or 0.0,
                sgst_amount=request.sgst_amount or 0.0,
                igst_amount=request.igst_amount or 0.0,
                consignment_value=request.total_invoice_value,
                document_value=request.total_invoice_value,
                main_hsn_code=request.main_hsn_code,
                distance_km=result["trans_distance_km"],
                transporter_id=result.get("transporter_id"),
                transporter_name=payload.get("transporterName"),
                vehicle_no=result.get("vehicle_no"),
                vehicle_number=result.get("vehicle_no"),
                part_b_status="UPDATED" if result.get("vehicle_no") else "PENDING",
                irn=request.irn,
                ewb_date=ewb_date_dt,
                valid_from=ewb_date_dt,
                valid_until=valid_upto_dt,
                status="GENERATED",
                company_id=company_id,
                branch_id=branch_id,
            )
            self.db.add(ewb_record)
        else:
            ewb_record.eway_bill_no = result["eway_bill_no"]
            ewb_record.status = "GENERATED"
            ewb_record.ewb_date = ewb_date_dt
            ewb_record.valid_from = ewb_date_dt
            ewb_record.valid_until = valid_upto_dt
            ewb_record.distance_km = result["trans_distance_km"]
            ewb_record.vehicle_no = result.get("vehicle_no")
            ewb_record.vehicle_number = result.get("vehicle_no")
            ewb_record.transporter_id = result.get("transporter_id")
            ewb_record.part_b_status = "UPDATED" if result.get("vehicle_no") else "PENDING"
            if request.irn:
                ewb_record.irn = request.irn

        # Ingest statutory government eway_bill_no into alias registry via IdentityEngine
        if result.get("eway_bill_no"):
            company_id = self.tenant_ctx.company_id if self.tenant_ctx else None
            branch_id = self.tenant_ctx.branch_id if self.tenant_ctx else None
            await IdentityEngine.register_alias(
                session=self.db,
                entity_type="EWAY_BILL",
                entity_id=ewb_record.id,
                alias_code=str(result["eway_bill_no"]).strip().upper(),
                alias_type="STATUTORY_ID",
                source_system="NIC_EWAY",
                canonical_identity_code=ewb_record.identity_code,
                company_id=company_id,
                branch_id=branch_id,
                notes="Statutory E-Way Bill Number generated via NIC connector",
                created_by="NIC_CONNECTOR",
            )

        # Record Audit Log
        audit_log = ComplianceAuditLog(
            id=f"AUD-{uuid.uuid4().hex[:12].upper()}",
            service_id="ewaybill",
            endpoint="/api/v1/compliance/ewaybill/generate",
            request_payload=json.dumps({"doc_no": request.doc_no, "from_gstin": request.from_gstin}),
            response_payload=json.dumps({"ewb_no": result.get("eway_bill_no"), "status": result.get("status")}),
            status_code=200,
            duration_ms=duration_ms,
            company_id=self.tenant_ctx.company_id if self.tenant_ctx else None,
            branch_id=self.tenant_ctx.branch_id if self.tenant_ctx else None,
        )
        self.db.add(audit_log)
        await self.db.commit()

        return EWayBillResponse(
            status="SUCCESS",
            id=ewb_record.id,
            identity_code=ewb_record.identity_code,
            invoice_id=request.invoice_id,
            doc_no=request.doc_no,
            eway_bill_no=result["eway_bill_no"],
            eway_bill_date=result["eway_bill_date"],
            valid_upto=result["valid_upto"],
            trans_distance_km=result["trans_distance_km"],
            vehicle_no=result.get("vehicle_no"),
            transporter_id=result.get("transporter_id"),
            status_code=result["status_code"],
        )

    async def cancel_ewaybill(self, req: CancelComplianceDocRequest) -> Dict[str, Any]:
        """
        Cancels an active E-Way Bill within 24 hours and synchronizes database status.
        """
        credentials = (
            {"username": settings.EWAYBILL_USERNAME, "password": settings.EWAYBILL_PASSWORD}
            if settings.EWAYBILL_LIVE_ENABLED
            else {"username": "TEST_EWB_USER", "password": "TEST_EWB_PASSWORD"}
        )
        token = self.connector.authenticate(credentials)
        result = self.connector.cancel(document_no=req.document_no, reason=req.reason, token=token)

        # Update canonical EWayBill record if present
        stmt = select(EWayBill).where(EWayBill.eway_bill_no == req.document_no)
        existing_res = await self.db.execute(stmt)
        ewb = existing_res.scalar_one_or_none()
        if ewb:
            ewb.status = "CANCELLED"
            ewb.cancel_date = datetime.now(timezone.utc)
            ewb.cancel_remarks = req.reason

        audit_log = ComplianceAuditLog(
            id=f"AUD-{uuid.uuid4().hex[:12].upper()}",
            service_id="ewaybill",
            endpoint="/api/v1/compliance/ewaybill/cancel",
            request_payload=json.dumps({"ewb_no": req.document_no, "reason": req.reason}),
            response_payload=json.dumps(result),
            status_code=200,
            duration_ms=10,
            company_id=self.tenant_ctx.company_id if self.tenant_ctx else None,
            branch_id=self.tenant_ctx.branch_id if self.tenant_ctx else None,
        )
        self.db.add(audit_log)
        await self.db.commit()
        return result

    async def generate_transfer_eway_bill_payload(
        self,
        transfer_id: str,
        trans_distance_km: int = 50,
        trans_mode: str = "1",
        vehicle_type: str = "R",
        strict_validation: Optional[bool] = None,
        require_complete_data: bool = False,
        vehicle_no: Optional[str] = None,
        lr_number: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Generate export-ready NIC GST E-Way Bill JSON payload for Inter-Godown Stock Transfer (Delivery Challan).
        Batch queries products to guarantee high performance on multi-item consignments.
        """
        is_strict = True if settings.STRICT_STATUTORY_MODE else bool(strict_validation)
        if require_complete_data:
            self._validate_transport_completeness(trans_distance_km, trans_mode, vehicle_no, lr_number)

        res = await self.db.execute(
            select(StockTransfer).where(
                StockTransfer.id == transfer_id,
                StockTransfer.company_id == self.tenant_ctx.company_id,
                StockTransfer.is_deleted == False,
            ).options(selectinload(StockTransfer.items))
        )
        transfer = res.scalar_one_or_none()
        if not transfer:
            raise HTTPException(status_code=404, detail=f"Stock transfer {transfer_id} not found.")

        src_wh = (
            await self.db.execute(select(Warehouse).where(Warehouse.id == transfer.source_warehouse_id))
        ).scalar_one_or_none()
        dst_wh = (
            await self.db.execute(select(Warehouse).where(Warehouse.id == transfer.dest_warehouse_id))
        ).scalar_one_or_none()

        company = await self._get_company()
        company_gstin = (getattr(company, "gst_number", None) or getattr(company, "gstin", None)) if company else None
        if not company_gstin:
            raise HTTPException(status_code=422, detail="SMRITI-STAT-001: E-Way Bill requires a configured company GSTIN.")
        company_name = company.name if company else "SMRITI Enterprise"
        company_state_code = int(company_gstin[:2]) if len(company_gstin) >= 2 and company_gstin[:2].isdigit() else None
        if not company_state_code:
            raise HTTPException(status_code=422, detail="SMRITI-STAT-001: Unable to determine supplier state code from company GSTIN.")

        warnings: List[str] = []
        is_valid_gstin, gstin_err = self._validate_gstin(company_gstin, "Company GSTIN")
        if not is_valid_gstin:
            if is_strict:
                raise HTTPException(status_code=422, detail=f"SMRITI-STAT-001: {gstin_err}")
            warnings.append(gstin_err)

        if not transfer.vehicle_number and not vehicle_no and trans_mode == "1":
            msg = "Missing vehicle number for Road Transport."
            if is_strict:
                raise HTTPException(status_code=422, detail=f"SMRITI-STAT-004: {msg}")
            warnings.append(msg)

        products_map = await self._batch_load_products([it.product_id for it in transfer.items if it.product_id])
        items_payload = []
        total_taxable_value = 0.0
        for item_no, item in enumerate(transfer.items, start=1):
            product = products_map.get(item.product_id)
            prod_name = product.name if product else f"Product {item.product_id}"
            raw_hsn = getattr(product, "hsn_code", None) or getattr(product, "hsn", None)
            if not raw_hsn or not str(raw_hsn).strip().isdigit() or len(str(raw_hsn).strip()) not in (2, 4, 6, 8):
                if is_strict:
                    raise HTTPException(status_code=422, detail=f"SMRITI-STAT-002: Product '{prod_name}' has missing or invalid statutory HSN code.")
                hsn_code = 8471
                warnings.append(f"Product '{prod_name}' missing HSN; defaulted to 8471.")
            else:
                hsn_code = int(str(raw_hsn).strip())

            unit_cost = float(item.unit_cost or 100.0)
            qty = float(item.quantity_dispatched or 1.0)
            taxable_amt = round(qty * unit_cost, 2)
            total_taxable_value += taxable_amt

            items_payload.append({
                "itemNo": item_no,
                "productName": prod_name,
                "productDesc": f"{prod_name} (Batch: {item.batch_no})",
                "hsnCode": hsn_code,
                "quantity": qty,
                "qtyUnit": "NOS",
                "taxableAmount": taxable_amt,
                "cgstRate": 0.0,
                "sgstRate": 0.0,
                "igstRate": 0.0,
                "cessRate": 0.0,
            })

        doc_date = transfer.created_at.strftime("%d/%m/%Y") if transfer.created_at else datetime.now().strftime("%d/%m/%Y")
        threshold_value = await CompanyPolicyService.get_effective_compliance_threshold_decimal(
            self.db,
            "EWAY_BILL_THRESHOLD_INR",
            (transfer.created_at or datetime.now()).date(),
        )
        is_threshold_applicable = total_taxable_value >= float(threshold_value)

        return {
            "version": "1.0.0",
            "compliance": {
                "status": "VALID" if not warnings else "WITH_WARNINGS",
                "warnings": warnings,
                "mandatory_threshold_applicable": is_threshold_applicable,
                "threshold_rule": "Rule 138 CGST Rules (Mandatory for consignment value >= ₹50,000)",
                "schema_specification": "NIC GST E-Way Bill Bulk Upload JSON Schema v1.0.0",
                "portal_integration_status": "EXPORT_READY",
            },
            "billLists": [
                {
                    "userGstin": company_gstin,
                    "supplyType": "O",
                    "subSupplyType": "8",
                    "subSupplyDesc": "Inter-Godown Branch Transfer",
                    "docType": "CHL",
                    "docNo": transfer.transfer_no,
                    "docDate": doc_date,
                    "transType": "1",
                    "fromGstin": company_gstin,
                    "fromTrdName": company_name,
                    "fromAddr1": src_wh.address if src_wh and src_wh.address else "Central Warehouse Road",
                    "fromAddr2": src_wh.name if src_wh else "Godown A",
                    "fromPlace": src_wh.city if src_wh and src_wh.city else "Mumbai",
                    "fromPincode": int(src_wh.pincode) if src_wh and src_wh.pincode and src_wh.pincode.isdigit() else 400001,
                    "actFromStateCode": company_state_code,
                    "fromStateCode": company_state_code,
                    "toGstin": company_gstin,
                    "toTrdName": company_name,
                    "toAddr1": dst_wh.address if dst_wh and dst_wh.address else "Branch Retail Hub",
                    "toAddr2": dst_wh.name if dst_wh else "Godown B",
                    "toPlace": dst_wh.city if dst_wh and dst_wh.city else "Pune",
                    "toPincode": int(dst_wh.pincode) if dst_wh and dst_wh.pincode and dst_wh.pincode.isdigit() else 411001,
                    "actToStateCode": company_state_code,
                    "toStateCode": company_state_code,
                    "totalValue": round(total_taxable_value, 2),
                    "cgstValue": 0.0,
                    "sgstValue": 0.0,
                    "igstValue": 0.0,
                    "cessValue": 0.0,
                    "totInvValue": round(total_taxable_value, 2),
                    "transporterId": "",
                    "transporterName": transfer.transporter_name or "Internal Logistics",
                    "transDocNo": lr_number or transfer.lr_number or "",
                    "transDocDate": doc_date,
                    "transMode": trans_mode,
                    "transDistance": trans_distance_km,
                    "vehicleNo": vehicle_no or transfer.vehicle_number or "MH-04-TR-1000",
                    "vehicleType": vehicle_type,
                    "itemList": items_payload,
                }
            ],
        }

    async def generate_delivery_challan(
        self,
        transfer_id: str,
        strict_validation: Optional[bool] = None,
    ) -> Dict[str, Any]:
        """Generate statutory Delivery Challan (Rule 55 CGST Rules 2017) for inter-godown transfers."""
        is_strict = True if settings.STRICT_STATUTORY_MODE else bool(strict_validation)

        res = await self.db.execute(
            select(StockTransfer).where(
                StockTransfer.id == transfer_id,
                StockTransfer.company_id == self.tenant_ctx.company_id,
                StockTransfer.is_deleted == False,
            ).options(selectinload(StockTransfer.items))
        )
        transfer = res.scalar_one_or_none()
        if not transfer:
            raise HTTPException(status_code=404, detail=f"Stock transfer {transfer_id} not found.")

        src_wh = (
            await self.db.execute(select(Warehouse).where(Warehouse.id == transfer.source_warehouse_id))
        ).scalar_one_or_none()
        dst_wh = (
            await self.db.execute(select(Warehouse).where(Warehouse.id == transfer.dest_warehouse_id))
        ).scalar_one_or_none()

        company = await self._get_company()
        company_gstin = (getattr(company, "gst_number", None) or getattr(company, "gstin", None) or "") if company else ""

        if is_strict:
            is_valid_gst, gst_err = self._validate_gstin(company_gstin, "Company GSTIN")
            if not is_valid_gst:
                raise HTTPException(status_code=422, detail=f"SMRITI-STAT-001: {gst_err}")
            if not src_wh or not (src_wh.address or src_wh.city) or not dst_wh or not (dst_wh.address or dst_wh.city):
                raise HTTPException(status_code=422, detail="SMRITI-STAT-005: Source or destination godown is missing registered dispatch location.")

        products_map = await self._batch_load_products([it.product_id for it in transfer.items if it.product_id])
        items = []
        total_qty = 0.0
        total_val = 0.0

        for item in transfer.items:
            prod = products_map.get(item.product_id)
            prod_name = prod.name if prod else item.product_id
            raw_hsn = getattr(prod, "hsn_code", None) or getattr(prod, "hsn", None)
            if not raw_hsn or not str(raw_hsn).strip().isdigit() or len(str(raw_hsn).strip()) not in (2, 4, 6, 8):
                if is_strict:
                    raise HTTPException(status_code=422, detail=f"SMRITI-STAT-002: Product '{prod_name}' has missing or invalid statutory HSN code.")
                hsn_str = "8471"
            else:
                hsn_str = str(raw_hsn).strip()

            qty = float(item.quantity_dispatched)
            rate = float(item.unit_cost)
            amt = round(qty * rate, 2)
            total_qty += qty
            total_val += amt

            items.append({
                "product_id": item.product_id,
                "product_name": prod_name,
                "hsn": hsn_str,
                "batch_no": item.batch_no,
                "quantity": qty,
                "rate": rate,
                "amount": amt,
            })

        return {
            "challan_title": "DELIVERY CHALLAN",
            "statutory_subtitle": "Issued under Rule 55 of CGST Rules, 2017",
            "declaration": "Supply of goods on inter-branch/godown transfer without consideration.",
            "challan_no": f"DC/{transfer.transfer_no}",
            "transfer_no": transfer.transfer_no,
            "date": transfer.created_at.strftime("%d-%b-%Y") if transfer.created_at else datetime.now().strftime("%d-%b-%Y"),
            "company": {
                "name": company.name if company else "SMRITI Enterprise",
                "gstin": company_gstin,
                "address": getattr(company, "address", "Corporate Head Office") if company else "Corporate Head Office",
            },
            "dispatch_from": {
                "warehouse_id": src_wh.id if src_wh else transfer.source_warehouse_id,
                "name": src_wh.name if src_wh else "Source Godown",
                "code": src_wh.code if src_wh else "WH-SRC",
                "address": src_wh.address if src_wh else "Source Address",
            },
            "dispatch_to": {
                "warehouse_id": dst_wh.id if dst_wh else transfer.dest_warehouse_id,
                "name": dst_wh.name if dst_wh else "Destination Godown",
                "code": dst_wh.code if dst_wh else "WH-DST",
                "address": dst_wh.address if dst_wh else "Destination Address",
            },
            "transport": {
                "transporter_name": transfer.transporter_name or "Internal Logistics",
                "vehicle_number": transfer.vehicle_number or "MH-04-TR-1000",
                "lr_number": transfer.lr_number or "N/A",
                "e_way_bill_no": transfer.e_way_bill_no or "N/A",
            },
            "items": items,
            "summary": {
                "total_quantity": total_qty,
                "total_value": round(total_val, 2),
            },
        }

    async def generate_invoice_eway_bill_payload(
        self,
        invoice_id: str,
        transporter_name: Optional[str] = None,
        transporter_id: Optional[str] = None,
        vehicle_no: Optional[str] = None,
        lr_number: Optional[str] = None,
        trans_distance_km: Optional[int] = 50,
        trans_mode: str = "1",
        vehicle_type: str = "R",
        strict_validation: Optional[bool] = None,
        require_complete_data: bool = False,
    ) -> Dict[str, Any]:
        """Generate export-ready NIC GST E-Way Bill JSON payload for B2B Sales Invoices."""
        is_strict = True if settings.STRICT_STATUTORY_MODE else bool(strict_validation)
        if require_complete_data:
            is_strict = True
            self._validate_transport_completeness(trans_distance_km, trans_mode, vehicle_no, lr_number)

        res = await self.db.execute(
            select(SalesInvoice).where(
                SalesInvoice.id == invoice_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted == False,
            ).options(selectinload(SalesInvoice.items))
        )
        invoice = res.scalar_one_or_none()
        if not invoice:
            raise HTTPException(status_code=404, detail=f"Sales invoice {invoice_id} not found.")

        customer = (
            await self.db.execute(
                select(Customer).options(selectinload(Customer.gst_registrations)).where(Customer.id == invoice.customer_id)
            )
        ).scalar_one_or_none()
        company = await self._get_company()

        company_gstin = (getattr(company, "gst_number", None) or getattr(company, "gstin", None)) if company else None
        if not company_gstin:
            raise HTTPException(status_code=422, detail="SMRITI-STAT-001: E-Way Bill requires a configured company GSTIN.")
        company_name = company.name if company else "SMRITI Enterprise"
        company_state_code = int(company_gstin[:2]) if len(company_gstin) >= 2 and company_gstin[:2].isdigit() else None
        if not company_state_code:
            raise HTTPException(status_code=422, detail="SMRITI-STAT-001: Unable to determine supplier state code from company GSTIN.")

        customer_gstin = getattr(invoice, "customer_gstin", None) or (
            (getattr(customer, "canonical_gstin", None) or getattr(customer, "gstin", None) or "URP") if customer else "URP"
        )
        customer_name = getattr(invoice, "customer_name", None) or (customer.name if customer else None)
        if is_strict and not customer_name:
            raise HTTPException(status_code=422, detail="E-Way Bill requires a customer legal or trade name.")
        customer_name = customer_name or ""
        customer_state_code = (
            int(customer_gstin[:2])
            if customer_gstin and customer_gstin != "URP" and len(customer_gstin) >= 2 and customer_gstin[:2].isdigit()
            else company_state_code
        )
        is_inter_state = company_state_code != customer_state_code

        warnings: List[str] = []
        is_valid_gst, gst_err = self._validate_gstin(company_gstin, "Company GSTIN")
        if not is_valid_gst:
            if is_strict:
                raise HTTPException(status_code=422, detail=f"SMRITI-STAT-001: {gst_err}")
            warnings.append(gst_err)

        if customer_gstin != "URP":
            is_valid_cgst, cgst_err = self._validate_gstin(customer_gstin, "Customer GSTIN")
            if not is_valid_cgst:
                if is_strict:
                    raise HTTPException(status_code=422, detail=f"SMRITI-STAT-001: {cgst_err}")
                warnings.append(cgst_err)

        products_map = await self._batch_load_products([it.product_id for it in invoice.items if it.product_id])
        items_payload = []
        for item_no, item in enumerate(invoice.items, start=1):
            prod = products_map.get(item.product_id)
            prod_name = item.name or (prod.name if prod else f"Product {item.product_id}")
            raw_hsn = getattr(item, "hsn_code", None) or getattr(prod, "hsn_code", None) or getattr(prod, "hsn", None)
            if not raw_hsn or not str(raw_hsn).strip().isdigit() or len(str(raw_hsn).strip()) not in (2, 4, 6, 8):
                if is_strict:
                    raise HTTPException(status_code=422, detail=f"SMRITI-STAT-002: Product '{prod_name}' has missing or invalid statutory HSN code.")
                hsn_code = 8471
                warnings.append(f"Product '{prod_name}' missing HSN; defaulted to 8471.")
            else:
                hsn_code = int(str(raw_hsn).strip())

            taxable_amt = float(getattr(item, "taxable_value", None) or (item.price * item.quantity))
            gst_rate = float(item.gst_rate or 18.0)
            items_payload.append({
                "itemNo": item_no,
                "productName": prod_name,
                "productDesc": f"{prod_name} (Batch: {item.batch_no or 'DEFAULT'})",
                "hsnCode": hsn_code,
                "quantity": float(item.quantity),
                "qtyUnit": "NOS",
                "taxableAmount": round(taxable_amt, 2),
                "cgstRate": 0.0 if is_inter_state else gst_rate / 2.0,
                "sgstRate": 0.0 if is_inter_state else gst_rate / 2.0,
                "igstRate": gst_rate if is_inter_state else 0.0,
                "cessRate": 0.0,
            })

        doc_date = invoice.created_at.strftime("%d/%m/%Y") if invoice.created_at else datetime.now().strftime("%d/%m/%Y")
        tax_tot = float(invoice.tax_total or 0.0)
        cgst_val = 0.0 if is_inter_state else round(tax_tot / 2.0, 2)
        sgst_val = 0.0 if is_inter_state else round(tax_tot / 2.0, 2)
        igst_val = round(tax_tot, 2) if is_inter_state else 0.0
        taxable_tot = float(getattr(invoice, "taxable_value", None) or (invoice.grand_total - invoice.tax_total))
        threshold_value = await CompanyPolicyService.get_effective_compliance_threshold_decimal(
            self.db,
            "EWAY_BILL_THRESHOLD_INR",
            (invoice.created_at or datetime.now()).date(),
        )
        is_threshold_applicable = float(invoice.grand_total) >= float(threshold_value)

        disp_snap = getattr(invoice, "dispatch_from_snapshot", None) or {}
        comp_pin = 400003
        has_disp = bool(disp_snap and (disp_snap.get("address_line1") or disp_snap.get("city") or disp_snap.get("pincode")))
        company_address = getattr(company, "address", None) if company else None
        if is_strict and not has_disp and not company_address:
            raise HTTPException(status_code=422, detail="E-Way Bill requires a configured dispatch address or invoice dispatch snapshot.")
        disp_addr1 = (disp_snap.get("address_line1") or company_address or "")[:120]
        disp_addr2 = (disp_snap.get("address_line2") or disp_snap.get("location_name") or "")[:120]
        disp_place = (disp_snap.get("city") or getattr(company, "city", None) or "")[:50]
        comp_place = (getattr(company, "city", None) or "").strip().lower()
        if is_strict and not disp_place:
            raise HTTPException(status_code=422, detail="E-Way Bill requires a dispatch place.")

        raw_disp_pin = disp_snap.get("pincode")
        if is_strict and not (raw_disp_pin and str(raw_disp_pin).isdigit()):
            raise HTTPException(status_code=422, detail="E-Way Bill requires a dispatch pincode.")
        disp_pin = int(raw_disp_pin) if (raw_disp_pin and str(raw_disp_pin).isdigit()) else comp_pin

        raw_disp_sc = disp_snap.get("state_code")
        act_from_state = int(raw_disp_sc) if (raw_disp_sc and str(raw_disp_sc).isdigit()) else company_state_code

        deliv_snap = getattr(invoice, "delivery_location_snapshot", None) or {}
        deliv_gstin = getattr(invoice, "delivery_gstin", None) or deliv_snap.get("gstin") or customer_gstin
        if is_strict and not (deliv_snap.get("pincode") and str(deliv_snap.get("pincode")).isdigit()):
            raise HTTPException(status_code=422, detail="E-Way Bill requires a delivery pincode.")
        if is_strict and not (getattr(customer, "address", None) or getattr(invoice, "shipping_address", None) or getattr(invoice, "billing_address", None)):
            raise HTTPException(status_code=422, detail="E-Way Bill requires a delivery address.")
        if is_strict and not (getattr(customer, "city", None) or getattr(invoice, "pos_state", None)):
            raise HTTPException(status_code=422, detail="E-Way Bill requires a delivery place.")
        act_to_state = int(deliv_gstin[:2]) if (deliv_gstin and len(deliv_gstin) >= 2 and deliv_gstin[:2].isdigit()) else customer_state_code

        is_dispatch_diff = has_disp and (
            disp_pin != comp_pin
            or act_from_state != company_state_code
            or (comp_place and disp_place.strip().lower() != comp_place)
        )
        is_ship_diff = act_to_state != customer_state_code
        if is_dispatch_diff and is_ship_diff:
            trans_type = 4
        elif is_dispatch_diff:
            trans_type = 3
        elif is_ship_diff:
            trans_type = 2
        else:
            trans_type = 1

        return {
            "version": "1.0.0",
            "compliance": {
                "status": "VALID" if not warnings else "WITH_WARNINGS",
                "warnings": warnings,
                "mandatory_threshold_applicable": is_threshold_applicable,
                "threshold_rule": "Rule 138 CGST Rules (Mandatory for consignment value >= ₹50,000)",
                "schema_specification": "NIC GST E-Way Bill Bulk Upload JSON Schema v1.0.0",
                "portal_integration_status": "EXPORT_READY",
            },
            "billLists": [
                {
                    "userGstin": company_gstin,
                    "supplyType": "O",
                    "subSupplyType": "1",
                    "docType": "INV",
                    "docNo": invoice.invoice_no,
                    "docDate": doc_date,
                    "transType": trans_type,
                    "fromGstin": company_gstin,
                    "fromTrdName": company_name,
                    "fromStateCode": company_state_code,
                    "fromAddr1": disp_addr1,
                    "fromAddr2": disp_addr2,
                    "fromPlace": disp_place,
                    "fromPincode": disp_pin,
                    "actualFromStateCode": act_from_state,
                    "actFromStateCode": act_from_state,
                    "toGstin": customer_gstin,
                    "toTrdName": customer_name,
                    "toAddr1": (getattr(customer, "address", None) or getattr(invoice, "shipping_address", None) or getattr(invoice, "billing_address", None) or "")[:120],
                    "toAddr2": (getattr(invoice, "site_name", None) or "")[:120],
                    "toPlace": (getattr(customer, "city", None) or getattr(invoice, "pos_state", None) or "")[:50],
                    "toPincode": int(deliv_snap.get("pincode")) if (deliv_snap.get("pincode") and str(deliv_snap.get("pincode")).isdigit()) else None,
                    "actualToStateCode": act_to_state,
                    "actToStateCode": act_to_state,
                    "toStateCode": customer_state_code,
                    "totalValue": round(taxable_tot, 2),
                    "cgstValue": cgst_val,
                    "sgstValue": sgst_val,
                    "igstValue": igst_val,
                    "cessValue": 0.0,
                    "totInvValue": float(invoice.grand_total),
                    "transporterId": transporter_id or "",
                    "transporterName": transporter_name or "",
                    "transDocNo": lr_number or "",
                    "transDocDate": doc_date,
                    "transMode": trans_mode,
                    "transDistance": trans_distance_km or 50,
                    "vehicleNo": vehicle_no or "",
                    "vehicleType": vehicle_type,
                    "itemList": items_payload,
                }
            ],
        }

