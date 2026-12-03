import hashlib
import json
import re
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, time
from decimal import Decimal
from typing import Optional, TypedDict

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.inventory import Product
from app.models.item_master import ItemBarcode, ItemVariant
from app.models.psv import (
    PSVPartnerSalesReport,
    PSVPartnerSalesReportLine,
    PSVParty,
    PSVStockBalance,
)
from app.models.tenant import Company
from app.schemas.psv import (
    PSVPartnerSalesReportCreateReq,
    PSVPartnerSalesReportLineRecord,
    PSVPartnerSalesReportPreviewLine,
    PSVPartnerSalesReportPreviewResponse,
    PSVPartnerSalesReportRecord,
)
from app.services.psv_projection import PSVProjectionService


class _AggregatedLine(TypedDict):
    quantity: Decimal
    reported_sales_amount: Decimal
    source_row_count: int


class PSVPartnerSalesReportService:
    MAX_PERIOD_DAYS = 366

    @staticmethod
    def _normalize_barcode(value: str) -> str:
        return re.sub(r"\s+", "", value.strip()).upper()

    @classmethod
    def _aggregate_rows(cls, req: PSVPartnerSalesReportCreateReq) -> dict[str, _AggregatedLine]:
        aggregated: dict[str, _AggregatedLine] = {}
        for row in req.rows:
            barcode = cls._normalize_barcode(row.barcode)
            if not barcode:
                raise HTTPException(status_code=422, detail="Every report row must contain a barcode.")
            entry = aggregated.get(barcode)
            if entry is None:
                aggregated[barcode] = {
                    "quantity": row.quantity,
                    "reported_sales_amount": row.reported_sales_amount,
                    "source_row_count": 1,
                }
            else:
                entry["quantity"] += row.quantity
                entry["reported_sales_amount"] += row.reported_sales_amount
                entry["source_row_count"] += 1
        return aggregated

    @staticmethod
    def _fingerprint(
        party_id: str,
        period_start: date,
        period_end: date,
        aggregated: dict[str, _AggregatedLine],
    ) -> str:
        canonical_rows = [
            {
                "barcode": barcode,
                "quantity": str(values["quantity"]),
                "reported_sales_amount": str(values["reported_sales_amount"]),
            }
            for barcode, values in sorted(aggregated.items())
        ]
        fingerprint_payload = {
            "party_id": party_id,
            "period_start": period_start.isoformat(),
            "period_end": period_end.isoformat(),
            "rows": canonical_rows,
        }
        return hashlib.sha256(
            json.dumps(fingerprint_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()

    @staticmethod
    def _report_record(report: PSVPartnerSalesReport) -> PSVPartnerSalesReportRecord:
        return PSVPartnerSalesReportRecord(
            report_id=report.report_id,
            party_id=report.psv_party_id,
            party_name=report.party_name_snapshot,
            period_start=report.period_start,
            period_end=report.period_end,
            status=report.status,
            revision_no=report.revision_no,
            revision_of_report_id=report.revision_of_report_id,
            submitted_by=report.submitted_by,
            submitted_at=report.submitted_at,
            reviewed_by=report.reviewed_by,
            reviewed_at=report.reviewed_at,
            review_remarks=report.review_remarks,
            total_quantity=sum((line.quantity for line in report.lines), Decimal("0.0000")),
            total_reported_sales_amount=sum(
                (line.reported_sales_amount for line in report.lines),
                Decimal("0.00"),
            ),
            lines=[
                PSVPartnerSalesReportLineRecord(
                    line_id=line.line_id,
                    barcode=line.barcode,
                    sku=line.sku,
                    product_name_snapshot=line.product_name_snapshot,
                    quantity=line.quantity,
                    reported_sales_amount=line.reported_sales_amount,
                    source_row_count=line.source_row_count,
                )
                for line in report.lines
            ],
        )

    @classmethod
    async def _resolve_barcode(cls, session: AsyncSession, company_id: str, barcode: str):
        normalized = cls._normalize_barcode(barcode)
        candidates = {barcode.strip(), normalized}
        barcode_rows = (
            await session.execute(
                select(ItemBarcode, ItemVariant.id, ItemVariant.variant_sku, ItemVariant.variant_name)
                .join(ItemVariant, ItemVariant.id == ItemBarcode.variant_id)
                .where(
                    ItemBarcode.company_id == company_id,
                    ItemBarcode.is_deleted.is_(False),
                    ItemBarcode.retired_at.is_(None),
                    ItemBarcode.status == "ASSIGNED",
                    or_(
                        ItemBarcode.barcode.in_(candidates),
                        ItemBarcode.barcode_normalized.in_(candidates),
                    ),
                )
            )
        ).all()
        variant_matches = {
            variant_id: (variant_sku, variant_name)
            for _, variant_id, variant_sku, variant_name in barcode_rows
            if variant_sku
        }
        if len(variant_matches) == 1:
            variant_id, (variant_sku, variant_name) = next(iter(variant_matches.items()))
            products = (
                await session.execute(
                    select(Product)
                    .where(
                        Product.company_id == company_id,
                        Product.item_variant_id == variant_id,
                        Product.is_active.is_(True),
                        Product.is_deleted.is_(False),
                        Product.sku.is_not(None),
                    )
                )
            ).scalars().all()
            product_skus = {product.sku for product in products}
            if len(product_skus) > 1:
                return {"status": "AMBIGUOUS"}
            product = products[0] if products else None
            sku = product.sku if product else variant_sku
            return {
                "status": "MATCHED",
                "sku": sku,
                "product_id": product.id if product else None,
                "product_name": product.name if product else variant_name,
            }
        if len(variant_matches) > 1:
            return {"status": "AMBIGUOUS"}

        legacy_products = (
            await session.execute(
                select(Product).where(
                    Product.company_id == company_id,
                    Product.barcode.in_(candidates),
                    Product.sku.is_not(None),
                    Product.is_active.is_(True),
                    Product.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        legacy_skus = {product.sku for product in legacy_products}
        if len(legacy_skus) == 1:
            product = legacy_products[0]
            return {
                "status": "MATCHED",
                "sku": product.sku,
                "product_id": product.id,
                "product_name": product.name,
            }
        if len(legacy_skus) > 1:
            return {"status": "AMBIGUOUS"}
        return {"status": "UNMATCHED"}

    @classmethod
    async def preview(
        cls,
        session: AsyncSession,
        company_id: str,
        req: PSVPartnerSalesReportCreateReq,
    ) -> PSVPartnerSalesReportPreviewResponse:
        if req.period_start > req.period_end:
            raise HTTPException(status_code=422, detail="Report start date must be on or before its end date.")
        if (req.period_end - req.period_start).days + 1 > cls.MAX_PERIOD_DAYS:
            raise HTTPException(status_code=422, detail="A partner sales report period cannot exceed 366 days.")

        party = (
            await session.execute(
                select(PSVParty).where(
                    PSVParty.id == req.party_id,
                    PSVParty.company_id == company_id,
                )
            )
        ).scalar_one_or_none()
        if not party:
            raise HTTPException(status_code=404, detail="Partner not found in the current company.")

        revision_parent: Optional[PSVPartnerSalesReport] = None
        if req.revision_of_report_id:
            revision_parent = (
                await session.execute(
                    select(PSVPartnerSalesReport).where(
                        PSVPartnerSalesReport.report_id == req.revision_of_report_id,
                        PSVPartnerSalesReport.company_id == company_id,
                    )
                )
            ).scalar_one_or_none()
            if (
                not revision_parent
                or revision_parent.status != "RETURNED"
                or revision_parent.psv_party_id != party.id
                or revision_parent.period_start != req.period_start
                or revision_parent.period_end != req.period_end
            ):
                raise HTTPException(
                    status_code=409,
                    detail="A correction must reference a returned report for the same partner and period.",
                )
            existing_revision = (
                await session.execute(
                    select(PSVPartnerSalesReport.report_id).where(
                        PSVPartnerSalesReport.company_id == company_id,
                        PSVPartnerSalesReport.revision_of_report_id == revision_parent.report_id,
                    )
                )
            ).scalar_one_or_none()
            if existing_revision:
                raise HTTPException(status_code=409, detail="This returned report already has a correction.")

        aggregated = cls._aggregate_rows(req)
        fingerprint = cls._fingerprint(party.id, req.period_start, req.period_end, aggregated)

        duplicate = (
            await session.execute(
                select(PSVPartnerSalesReport).where(
                    PSVPartnerSalesReport.company_id == company_id,
                    PSVPartnerSalesReport.psv_party_id == party.id,
                    PSVPartnerSalesReport.report_fingerprint == fingerprint,
                )
            )
        ).scalar_one_or_none()
        overlap_stmt = select(PSVPartnerSalesReport).where(
            PSVPartnerSalesReport.company_id == company_id,
            PSVPartnerSalesReport.psv_party_id == party.id,
            PSVPartnerSalesReport.period_start <= req.period_end,
            PSVPartnerSalesReport.period_end >= req.period_start,
        )
        if revision_parent:
            overlap_stmt = overlap_stmt.where(PSVPartnerSalesReport.report_id != revision_parent.report_id)
        overlaps = (await session.execute(overlap_stmt)).scalars().all()
        active_conflict = next(
            (
                report for report in overlaps
                if report.status in {"AWAITING_APPROVAL", "APPROVED"}
                or (report.status == "RETURNED" and report.report_id != req.revision_of_report_id)
            ),
            None,
        )

        matched_skus: dict[str, dict] = {}
        preview_lines = []
        total_quantity = Decimal("0.0000")
        total_amount = Decimal("0.00")
        for barcode, values in sorted(aggregated.items()):
            resolution = await cls._resolve_barcode(session, company_id, barcode)
            if resolution["status"] == "MATCHED":
                matched_skus[resolution["sku"]] = resolution
            preview_lines.append(
                {
                    "barcode": barcode,
                    "quantity": values["quantity"],
                    "reported_sales_amount": values["reported_sales_amount"],
                    "source_row_count": values["source_row_count"],
                    "resolution_status": resolution["status"],
                    "sku": resolution.get("sku"),
                    "product_name": resolution.get("product_name"),
                    "available_qty": Decimal("0.0000"),
                    "stock_warning": False,
                }
            )
            total_quantity += values["quantity"]
            total_amount += values["reported_sales_amount"]

        availability = {}
        if matched_skus:
            balance_rows = (
                await session.execute(
                    select(PSVStockBalance).where(
                        PSVStockBalance.company_id == company_id,
                        PSVStockBalance.psv_party_id == party.id,
                        PSVStockBalance.sku.in_(list(matched_skus)),
                    )
                )
            ).scalars().all()
            availability = {balance.sku: balance.current_balance for balance in balance_rows}

        required_by_sku: dict[str, Decimal] = defaultdict(lambda: Decimal("0.0000"))
        for line in preview_lines:
            if line["sku"]:
                required_by_sku[line["sku"]] += line["quantity"]
        for line in preview_lines:
            if line["sku"]:
                available = availability.get(line["sku"], Decimal("0.0000"))
                line["available_qty"] = available
                line["stock_warning"] = required_by_sku[line["sku"]] > available

        can_submit = (
            all(line["resolution_status"] == "MATCHED" for line in preview_lines)
            and not duplicate
            and not active_conflict
        )
        return PSVPartnerSalesReportPreviewResponse(
            party_id=party.id,
            period_start=req.period_start,
            period_end=req.period_end,
            lines=preview_lines,
            total_quantity=total_quantity,
            total_reported_sales_amount=total_amount,
            is_duplicate=duplicate is not None,
            duplicate_report_id=duplicate.report_id if duplicate else None,
            period_conflict_report_id=active_conflict.report_id if active_conflict else None,
            can_submit=can_submit,
        )

    @classmethod
    async def submit(
        cls,
        session: AsyncSession,
        company_id: str,
        user_id: str,
        req: PSVPartnerSalesReportCreateReq,
    ) -> PSVPartnerSalesReportRecord:
        preview = await cls.preview(session, company_id, req)
        if not preview.can_submit:
            if preview.is_duplicate:
                raise HTTPException(
                    status_code=409,
                    detail={"message": "This report was already submitted.", "report_id": preview.duplicate_report_id},
                )
            if preview.period_conflict_report_id:
                raise HTTPException(
                    status_code=409,
                    detail={
                        "message": "This period already has a partner report; return it before submitting a correction.",
                        "report_id": preview.period_conflict_report_id,
                    },
                )
            raise HTTPException(
                status_code=422,
                detail="Resolve all unmatched or ambiguous barcodes before submitting this report.",
            )

        party = (
            await session.execute(
                select(PSVParty).where(
                    PSVParty.id == req.party_id,
                    PSVParty.company_id == company_id,
                )
            )
        ).scalar_one()
        rows_by_barcode = cls._aggregate_rows(req)
        fingerprint = cls._fingerprint(party.id, req.period_start, req.period_end, rows_by_barcode)

        revision_no = 0
        if req.revision_of_report_id:
            parent = (
                await session.execute(
                    select(PSVPartnerSalesReport).where(
                        PSVPartnerSalesReport.report_id == req.revision_of_report_id,
                        PSVPartnerSalesReport.company_id == company_id,
                        PSVPartnerSalesReport.status == "RETURNED",
                    )
                )
            ).scalar_one()
            revision_no = parent.revision_no + 1

        report = PSVPartnerSalesReport(
            report_id=f"psvsr_{uuid.uuid4().hex[:16]}",
            company_id=company_id,
            psv_party_id=party.id,
            party_name_snapshot=party.name,
            period_start=req.period_start,
            period_end=req.period_end,
            report_fingerprint=fingerprint,
            revision_no=revision_no,
            revision_of_report_id=req.revision_of_report_id,
            status="AWAITING_APPROVAL",
            submitted_by=user_id,
            submitted_at=datetime.now(UTC),
        )
        session.add(report)
        for barcode, values in sorted(rows_by_barcode.items()):
            resolution = await cls._resolve_barcode(session, company_id, barcode)
            if resolution["status"] != "MATCHED":
                raise HTTPException(status_code=422, detail=f"Barcode {barcode} is no longer uniquely mapped.")
            session.add(
                PSVPartnerSalesReportLine(
                    line_id=f"psvsl_{uuid.uuid4().hex[:16]}",
                    report_id=report.report_id,
                    barcode=barcode,
                    sku=resolution["sku"],
                    product_id=resolution["product_id"],
                    product_name_snapshot=resolution["product_name"] or resolution["sku"],
                    quantity=values["quantity"],
                    reported_sales_amount=values["reported_sales_amount"],
                    source_row_count=values["source_row_count"],
                )
            )
        try:
            await session.commit()
        except IntegrityError:
            await session.rollback()
            existing = (
                await session.execute(
                    select(PSVPartnerSalesReport)
                    .where(
                        PSVPartnerSalesReport.company_id == company_id,
                        PSVPartnerSalesReport.psv_party_id == party.id,
                        PSVPartnerSalesReport.report_fingerprint == fingerprint,
                    )
                    .options(selectinload(PSVPartnerSalesReport.lines))
                )
            ).scalar_one_or_none()
            if existing:
                return cls._report_record(existing)
            raise HTTPException(
                status_code=409,
                detail="A report for this partner and period was submitted concurrently.",
            )
        report = (
            await session.execute(
                select(PSVPartnerSalesReport)
                .where(PSVPartnerSalesReport.report_id == report.report_id)
                .options(selectinload(PSVPartnerSalesReport.lines))
            )
        ).scalar_one()
        return cls._report_record(report)

    @classmethod
    async def list_reports(
        cls,
        session: AsyncSession,
        company_id: str,
        status: Optional[str],
        party_id: Optional[str],
        limit: int,
        offset: int,
    ):
        stmt = select(PSVPartnerSalesReport).where(PSVPartnerSalesReport.company_id == company_id)
        count_stmt = select(func.count(PSVPartnerSalesReport.report_id)).where(
            PSVPartnerSalesReport.company_id == company_id
        )
        if status:
            stmt = stmt.where(PSVPartnerSalesReport.status == status)
            count_stmt = count_stmt.where(PSVPartnerSalesReport.status == status)
        if party_id:
            stmt = stmt.where(PSVPartnerSalesReport.psv_party_id == party_id)
            count_stmt = count_stmt.where(PSVPartnerSalesReport.psv_party_id == party_id)
        total = await session.scalar(count_stmt) or 0
        reports = (
            await session.execute(
                stmt.options(selectinload(PSVPartnerSalesReport.lines))
                .order_by(PSVPartnerSalesReport.submitted_at.desc())
                .limit(limit)
                .offset(offset)
            )
        ).scalars().all()
        return [cls._report_record(report) for report in reports], total

    @classmethod
    async def get_report(
        cls,
        session: AsyncSession,
        company_id: str,
        report_id: str,
    ) -> PSVPartnerSalesReportRecord:
        report = (
            await session.execute(
                select(PSVPartnerSalesReport)
                .where(
                    PSVPartnerSalesReport.report_id == report_id,
                    PSVPartnerSalesReport.company_id == company_id,
                )
                .options(selectinload(PSVPartnerSalesReport.lines))
            )
        ).scalar_one_or_none()
        if not report:
            raise HTTPException(status_code=404, detail="Partner sales report not found.")
        return cls._report_record(report)

    @classmethod
    async def review_report(
        cls,
        session: AsyncSession,
        company_id: str,
        report_id: str,
        reviewed_by: str,
        action: str,
        remarks: Optional[str],
    ) -> PSVPartnerSalesReportRecord:
        report = (
            await session.execute(
                select(PSVPartnerSalesReport)
                .where(
                    PSVPartnerSalesReport.report_id == report_id,
                    PSVPartnerSalesReport.company_id == company_id,
                )
                .options(selectinload(PSVPartnerSalesReport.lines))
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not report:
            raise HTTPException(status_code=404, detail="Partner sales report not found.")
        if report.status != "AWAITING_APPROVAL":
            raise HTTPException(status_code=409, detail="Only reports awaiting approval can be reviewed.")

        if action == "return":
            if not (remarks or "").strip():
                raise HTTPException(status_code=422, detail="Manager remarks are required when returning a report.")
            report.status = "RETURNED"
            report.review_remarks = remarks.strip()
            report.reviewed_by = reviewed_by
            report.reviewed_at = datetime.now(UTC)
            await session.commit()
            return await cls.get_report(session, company_id, report_id)

        required_by_sku: dict[str, Decimal] = defaultdict(lambda: Decimal("0.0000"))
        for line in report.lines:
            required_by_sku[line.sku] += line.quantity
        balances = (
            await session.execute(
                select(PSVStockBalance)
                .where(
                    PSVStockBalance.company_id == company_id,
                    PSVStockBalance.psv_party_id == report.psv_party_id,
                    PSVStockBalance.sku.in_(list(required_by_sku)),
                )
                .with_for_update()
            )
        ).scalars().all()
        balance_by_sku = {balance.sku: balance for balance in balances}
        shortages = [
            sku for sku, quantity in required_by_sku.items()
            if sku not in balance_by_sku or balance_by_sku[sku].current_balance < quantity
        ]
        if shortages:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": "Reported sales exceed the partner's available projected stock.",
                    "skus": shortages,
                },
            )

        company = (
            await session.execute(select(Company).where(Company.id == company_id))
        ).scalar_one_or_none()
        if not company:
            raise HTTPException(status_code=404, detail="Company not found for the current tenant.")
        party = (
            await session.execute(
                select(PSVParty).where(
                    PSVParty.id == report.psv_party_id,
                    PSVParty.company_id == company_id,
                )
            )
        ).scalar_one()
        event_date = datetime.combine(report.period_end, time.max, tzinfo=UTC)
        report.status = "APPROVED"
        report.reviewed_by = reviewed_by
        report.reviewed_at = datetime.now(UTC)
        report.review_remarks = (remarks or "").strip() or None
        await session.flush()

        for line in report.lines:
            await PSVProjectionService.project_psv_stock_event(
                psv_session=session,
                commit=False,
                event_payload={
                    "source_event_id": f"psv-sales-report:{report.report_id}:{line.line_id}",
                    "correlation_id": report.report_id,
                    "company_id": company_id,
                    "company_code": company.company_code or company.identity_code or company.id,
                    "source_database": "PSV_PARTNER_REPORT",
                    "source_document_type": "PARTNER_SALES_REPORT",
                    "source_document_id": report.report_id,
                    "source_document_line_id": line.line_id,
                    "psv_party_id": party.id,
                    "host_customer_id": party.host_customer_id,
                    "delivery_location_id": party.delivery_location_id,
                    "store_code_snapshot": party.store_code,
                    "invoice_id": None,
                    "reported_by": report.submitted_by,
                    "approval_status": "APPROVED",
                    "approval_reason": f"Partner sales report approved by {reviewed_by}.",
                    "sku": line.sku,
                    "product_id": line.product_id,
                    "movement_type": "SOLD_THROUGH",
                    "quantity": line.quantity,
                    "source_event_created_at": report.submitted_at,
                    "event_date": event_date,
                },
            )

        await session.commit()
        refreshed = (
            await session.execute(
                select(PSVPartnerSalesReport)
                .where(PSVPartnerSalesReport.report_id == report_id)
                .options(selectinload(PSVPartnerSalesReport.lines))
            )
        ).scalar_one()
        return cls._report_record(refreshed)
