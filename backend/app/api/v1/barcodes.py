"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.0
Created      : 2026-08-25
Modified     : 2026-08-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import traceback
from typing import Any, List, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_current_user, get_tenant_context, TenantContext
from ...services.barcodes_engine import BarcodesEngine
from ...schemas.barcodes import (
    BarcodeGenerateRequest,
    BarcodeGenerateResponse,
    BarcodeValidateRequest,
    BarcodeValidateResponse,
    LabelCompileRequest,
    LabelCompileResponse,
    BatchLabelPrintRequest,
    BatchLabelPrintResponse,
    PrintHistoryQueryResponse,
)

router = APIRouter()


def _extract_user_info(current_user: Any) -> Tuple[str, str]:
    if isinstance(current_user, dict):
        comp_id = current_user.get("company_id", "COMP-001")
        user_id = current_user.get("sub", "usr-system")
    else:
        comp_id = getattr(current_user, "company_id", "COMP-001") or "COMP-001"
        user_id = getattr(current_user, "id", None) or getattr(current_user, "username", "usr-system")
    return comp_id, user_id


# ============================================================================
# BARCODE GENERATION & VALIDATION ENDPOINTS
# ============================================================================

@router.post("/generate", response_model=BarcodeGenerateResponse, summary="Generate Checksummed Barcode Value")
async def generate_barcode(
    req: BarcodeGenerateRequest,
    current_user: Any = Depends(get_current_user),
):
    """Generates a valid, checksum-verified barcode value across symbologies (EAN13, UPC_A, CODE128, QR_CODE)."""
    try:
        return BarcodesEngine.generate_barcode_value(req)
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/placeholder", summary="Generate System-Governed Placeholder Barcode")
async def get_placeholder_barcode(
    prefix: Optional[str] = Query("S", description="Barcode prefix (e.g. S, GEN, SMRITI, SKU, or empty for bare token)"),
    allow_no_prefix: bool = Query(True, description="Whether an empty prefix emits a bare hex token"),
    current_user: Any = Depends(get_current_user),
):
    """
    [DISCONTINUED - ADR-001 / R-01]
    Runtime synthetic barcode generation is discontinued.
    Barcodes must be officially assigned or left unassigned.
    """
    raise HTTPException(
        status_code=400,
        detail="Synthetic placeholder barcode generation has been discontinued per SMRITI Item Master Governance (ADR-001/R-01). Official barcodes must be assigned or left unassigned.",
    )


@router.post("/validate", response_model=BarcodeValidateResponse, summary="Validate Barcode Checksum")
async def validate_barcode(
    req: BarcodeValidateRequest,
    current_user: Any = Depends(get_current_user),
):
    """Validates barcode format and check digit integrity."""
    return BarcodesEngine.validate_barcode_checksum(req)


# ============================================================================
# COMPILATION & PRINT ENDPOINTS
# ============================================================================

@router.post("/compile", response_model=LabelCompileResponse, summary="Compile Thermal Label Commands")
async def compile_label(
    req: LabelCompileRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    """Compiles product context into raw printer command streams (ZPL-II, TSPL, ESC/POS) scaled to DPI."""
    from ...services.grn_barcode_print_guard import enforce_grn_print_authorization

    auth_map = await enforce_grn_print_authorization(
        db,
        tenant_ctx,
        current_user,
        source_type=req.source_type,
        grn_id=req.grn_id,
        reprint_reason=req.reprint_reason,
        override_reason=req.override_reason,
        items=[{"code": req.item_code, "barcode": req.barcode, "qty": 1}],
    )
    if any(v.get("overridden") for v in auth_map.values()):
        await db.commit()
    try:
        return BarcodesEngine.compile_label_stream(req)
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/print/batch", response_model=BatchLabelPrintResponse, status_code=status.HTTP_201_CREATED, summary="Dispatch Batch Label Print Job")
async def dispatch_batch_print(
    req: BatchLabelPrintRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    """Dispatches batch label printing and records immutable PrintHistory audit entries."""
    from ...services.grn_barcode_print_guard import enforce_grn_print_authorization

    await enforce_grn_print_authorization(
        db,
        tenant_ctx,
        current_user,
        source_type=req.source_type,
        grn_id=req.grn_id,
        reprint_reason=req.reprint_reason,
        override_reason=req.override_reason,
        items=[
            {"code": it.item_code, "barcode": it.barcode, "qty": it.quantity}
            for it in req.items
        ],
    )
    try:
        company_id, user_id = _extract_user_info(current_user)
        return await BarcodesEngine.dispatch_batch_print_job(
            session=db,
            company_id=company_id,
            req=req,
            created_by=user_id,
        )
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/history", response_model=List[PrintHistoryQueryResponse], summary="Query Print History Ledger")
async def get_print_history(
    limit: int = Query(50, ge=1, le=500),
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """Fetches recent label print history audit logs."""
    company_id, _ = _extract_user_info(current_user)
    return await BarcodesEngine.query_print_history(db, company_id, limit=limit)
