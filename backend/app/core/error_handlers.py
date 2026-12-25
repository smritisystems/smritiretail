"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.16.0
Created      : 2026-07-11
Modified     : 2026-07-12
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import datetime
from datetime import timezone
import traceback
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.errors import SmritiErrorResponse, build_error_response
from app.core.item_master_validation import ItemMasterValidationMapper, is_item_master_endpoint

# Setup templates path using absolute resolution relative to app
templates_dir = Path(__file__).resolve().parent.parent / "templates"
templates = Jinja2Templates(directory=str(templates_dir))


def build_enhanced_json(status_code: int, response_model: SmritiErrorResponse) -> dict:
    """Helper to build enhanced, backward-compatible SMRITI HREP JSON object."""
    content = response_model.model_dump()
    content.update({
        "success": False,
        "status": status_code,
        "title": response_model.error.title,
        "message": response_model.error.explanation,
        "suggested_action": response_model.error.suggested_action,
        "error_code": response_model.error.error_code,
        "reference_id": response_model.error.reference_id,
        "timestamp": datetime.datetime.now(timezone.utc).isoformat() + "Z",
        "documentation": "/docs"
    })
    return content


def dispatch_response(request: Request, exc: Exception | None, status_code: int, response_model: SmritiErrorResponse):
    """Dynamically route the exception to HTML page or JSON object based on content negotiation."""
    accept = request.headers.get("accept", "")
    if "text/html" in accept:
        stack_trace = ""
        if settings.ENVIRONMENT == "development" and exc and status_code >= 500:
            stack_trace = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
            
        request_id = getattr(request.state, "request_id", None)
        timestamp = datetime.datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        
        return templates.TemplateResponse(
            request=request,
            name="errors/error.html",
            context={
                "status_code": status_code,
                "title": response_model.error.title,
                "explanation": response_model.error.explanation,
                "suggested_action": response_model.error.suggested_action,
                "reference_id": response_model.error.reference_id,
                "error_code": response_model.error.error_code,
                "env": settings.ENVIRONMENT,
                "request_id": request_id,
                "timestamp": timestamp,
                "exception_type": type(exc).__name__ if exc else "N/A",
                "stack_trace": stack_trace,
            },
            status_code=status_code
        )
        
    exc_headers = getattr(exc, "headers", None) if exc else None
    return JSONResponse(status_code=status_code, content=build_enhanced_json(status_code, response_model), headers=exc_headers)


async def validation_exception_handler(request: Request, exc: RequestValidationError):
    # ── Item Master endpoints: return structured field-level 422 response ──
    if is_item_master_endpoint(request.url.path):
        structured = ItemMasterValidationMapper.build_422_response(exc.errors())
        return JSONResponse(status_code=422, content=structured)

    # ── All other endpoints: legacy HREP single-message response ──
    errors = []
    for err in exc.errors():
        loc = " -> ".join(str(loc_val) for loc_val in err.get("loc", []))
        msg = err.get("msg", "Invalid value")
        errors.append(f"{loc}: {msg}")

    explanation = "The input data provided was invalid. Details: " + "; ".join(errors)
    res = build_error_response(
        error_code="SMRITI-VAL-001",
        custom_explanation=explanation,
        reference_msg=str(exc)
    )
    return dispatch_response(request, exc, 422, res)


async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    # ── Path B: Item Master dynamic attribute 422 normalisation ──────────────
    # AttributesService / IM-001 raise HTTPException(422, detail=dict).
    # Intercept here and convert to the same ITEM_MASTER_VALIDATION_ERROR
    # structured contract as the Pydantic (Path A) handler.
    # Scope is strictly Item Master endpoints; all other 422s fall through.
    if exc.status_code == 422 and is_item_master_endpoint(request.url.path):
        detail = exc.detail
        # detail is a dict with {"message": ..., "errors": [...]} or IM-001 string
        if isinstance(detail, dict):
            structured = ItemMasterValidationMapper.build_dynamic_attr_422_response(detail)
            if structured is not None:
                return JSONResponse(status_code=422, content=structured)
        # detail is a plain string (e.g. IM-001 block message)
        elif isinstance(detail, str) and ("IM-001" in detail or "Style" in detail or "required" in detail.lower()):
            structured = ItemMasterValidationMapper.build_dynamic_attr_422_response(
                {"errors": [detail]}
            )
            if structured is not None:
                return JSONResponse(status_code=422, content=structured)

    # ── Path C: Master Delete Guard / Structured Conflict (409) normalisation ──
    if exc.status_code == 409 and isinstance(exc.detail, dict) and "linked_records" in exc.detail:
        payload = dict(exc.detail)
        payload["success"] = False
        payload["status"] = 409
        explanation = payload.get("message") or payload.get("detail") or "Data conflict occurred."
        payload["error"] = {
            "title": "Deletion Blocked",
            "explanation": explanation,
            "suggested_action": payload.get("suggested_action") or "Remove or retire the linked records before deleting.",
            "reference_id": "SMRITI-VAL-003",
            "error_code": payload.get("code") or "SMRITI-VAL-003",
        }
        return JSONResponse(status_code=409, content=payload)

    # Map HTTP status codes to standard SMRITI families

    if exc.status_code == 400:
        code = "SMRITI-VAL-001"
        title = "Bad Request"
    elif exc.status_code == 401:
        code = "SMRITI-AUTH-001"
        title = "Authentication Required"
    elif exc.status_code == 403:
        code = "SMRITI-PERM-001"
        title = "Access Denied"
    elif exc.status_code == 404:
        code = "SMRITI-VAL-001"
        title = "Page Not Found"
    elif exc.status_code == 405:
        code = "SMRITI-VAL-001"
        title = "Method Not Allowed"
    elif exc.status_code == 409:
        code = "SMRITI-DATA-001"
        title = "Data Conflict"
    elif exc.status_code == 429:
        code = "SMRITI-NET-001"
        title = "Too Many Requests"
    elif exc.status_code == 503:
        code = "SMRITI-NET-001"
        title = "Service Temporarily Unavailable"
    else:
        code = "SMRITI-SYS-001"
        title = None  # Use dictionary default
        
    detail_dict = exc.detail if isinstance(exc.detail, dict) else None
    resolved_code = (
        str(detail_dict.get("error_code") or detail_dict.get("code"))
        if detail_dict and (detail_dict.get("error_code") or detail_dict.get("code"))
        else code
    )
    resolved_title = (
        str(detail_dict.get("title"))
        if detail_dict and detail_dict.get("title")
        else title
    )
    resolved_action = (
        str(detail_dict.get("suggested_action"))
        if detail_dict and detail_dict.get("suggested_action")
        else None
    )
    resolved_ref = (
        str(detail_dict.get("explanation") or detail_dict.get("message") or exc.detail)
        if detail_dict
        else str(exc.detail)
    )

    res = build_error_response(
        error_code=resolved_code,
        custom_explanation=exc.detail,
        custom_action=resolved_action,
        reference_msg=resolved_ref,
        custom_title=resolved_title
    )
    return dispatch_response(request, exc, exc.status_code, res)


async def db_exception_handler(request: Request, exc: SQLAlchemyError):
    from app.core.logging import logger
    logger.error("[SMRITI DB] SQLAlchemyError: %s", repr(exc), exc_info=True)
    res = build_error_response(
        error_code="SMRITI-DATA-001",
        custom_explanation="A database operations conflict occurred or referential integrity check failed.",
        reference_msg=str(exc)
    )
    return dispatch_response(request, exc, 400, res)


async def generic_exception_handler(request: Request, exc: Exception):
    from app.core.logging import logger
    logger.error("[SMRITI UNCAUGHT EXCEPTION] %s: %s", type(exc).__name__, repr(exc), exc_info=True)
    res = build_error_response(
        error_code="SMRITI-SYS-001",
        custom_explanation="An internal server error occurred while processing the request.",
        reference_msg=str(exc)
    )
    return dispatch_response(request, exc, 500, res)


async def invoice_render_error_handler(request: Request, exc: Exception):
    from app.services.invoice_errors import InvoiceRenderError
    if isinstance(exc, InvoiceRenderError):
        return JSONResponse(
            status_code=422,
            content={
                "success": False,
                "error": {
                    "code": exc.code,
                    "title": exc.title,
                    "explanation": exc.explanation,
                    "suggested_action": exc.suggested_action,
                },
                "detail": {
                    "code": exc.code,
                    "title": exc.title,
                    "explanation": exc.explanation,
                    "suggested_action": exc.suggested_action,
                }
            },
        )
    return await generic_exception_handler(request, exc)


def register_error_handlers(app: FastAPI):
    """Registers standard SMRITI HREP error handlers on the FastAPI application."""
    from app.services.invoice_errors import InvoiceRenderError
    app.add_exception_handler(InvoiceRenderError, invoice_render_error_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(StarletteHTTPException, http_exception_handler)
    app.add_exception_handler(SQLAlchemyError, db_exception_handler)
    app.add_exception_handler(Exception, generic_exception_handler)

