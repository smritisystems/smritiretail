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

from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import (
    get_company_db,
    get_current_user,
    get_db,
    get_tenant_context,
    normalize_company_id,
)
from ...core.tenant_context import TenantContext
from ...db.session import get_company_sessionmaker, resolve_company_database_name
from ...models.auth import User
from ...services.communicator_engine import CommunicatorEngine
from ...schemas.communicator import (
    CommChannel,
    CommTemplateCreate,
    CommTemplateUpdate,
    CommTemplateResponse,
    SendMessageRequest,
    SendMessageResponse,
    BatchSendRequest,
    BatchSendResponse,
    CommLogListResponse,
    WebhookDeliveryEventRequest,
    WebhookDeliveryEventResponse,
    CommProvidersResponse,
)

router = APIRouter()


@router.post("/send", response_model=SendMessageResponse)
async def send_single_message(
    req: SendMessageRequest,
    current_user: User = Depends(get_current_user),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    session: AsyncSession = Depends(get_company_db),
):
    """
    Dispatches a single transactional, OTP, or promotional message across WhatsApp, SMS, Email, or Push.
    """
    company_id = tenant_ctx.company_id
    user_id = getattr(current_user, "id", None)
    try:
        return await CommunicatorEngine.send_message(
            session=session,
            company_id=company_id,
            req=req,
            user_id=user_id,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Message dispatch error: {str(e)}")


@router.post("/send/batch", response_model=BatchSendResponse)
async def send_batch_messages(
    req: BatchSendRequest,
    current_user: User = Depends(get_current_user),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    session: AsyncSession = Depends(get_company_db),
):
    """
    Dispatches batch notifications using a pre-registered template with variable interpolation.
    """
    company_id = tenant_ctx.company_id
    user_id = getattr(current_user, "id", None)
    try:
        return await CommunicatorEngine.send_batch(
            session=session,
            company_id=company_id,
            req=req,
            user_id=user_id,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Batch dispatch error: {str(e)}")


@router.get("/templates", response_model=List[CommTemplateResponse])
async def list_communication_templates(
    channel: Optional[CommChannel] = Query(None, description="Filter by channel (WHATSAPP, SMS, EMAIL, PUSH)"),
    search: Optional[str] = Query(None, description="Search template name or code"),
    _current_user: User = Depends(get_current_user),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    session: AsyncSession = Depends(get_company_db),
):
    """
    Lists registered communication templates for the tenant company.
    """
    company_id = tenant_ctx.company_id
    templates = await CommunicatorEngine.list_templates(
        session=session,
        company_id=company_id,
        channel=channel,
        search_query=search,
    )
    return [
        CommTemplateResponse(
            id=t.id,
            name=t.name,
            code=t.code,
            channel=CommChannel(t.channel),
            subject_template=t.subject_template,
            body_template=t.body_template,
            status=t.status,
            description=t.description,
            created_at=t.created_at,
        )
        for t in templates
    ]


@router.post("/templates", response_model=CommTemplateResponse)
async def create_communication_template(
    req: CommTemplateCreate,
    current_user: User = Depends(get_current_user),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    session: AsyncSession = Depends(get_company_db),
):
    """
    Registers a new standardized notification template.
    """
    company_id = tenant_ctx.company_id
    user_id = getattr(current_user, "id", None)
    try:
        t = await CommunicatorEngine.create_template(
            session=session,
            company_id=company_id,
            req=req,
            user_id=user_id,
        )
        return CommTemplateResponse(
            id=t.id,
            name=t.name,
            code=t.code,
            channel=CommChannel(t.channel),
            subject_template=t.subject_template,
            body_template=t.body_template,
            status=t.status,
            description=t.description,
            created_at=t.created_at,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))


@router.put("/templates/{template_id}", response_model=CommTemplateResponse)
async def update_communication_template(
    template_id: str,
    req: CommTemplateUpdate,
    current_user: User = Depends(get_current_user),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    session: AsyncSession = Depends(get_company_db),
):
    """
    Updates an existing communication template.
    """
    company_id = tenant_ctx.company_id
    user_id = getattr(current_user, "id", None)
    try:
        t = await CommunicatorEngine.update_template(
            session=session,
            company_id=company_id,
            template_id=template_id,
            req=req,
            user_id=user_id,
        )
        return CommTemplateResponse(
            id=t.id,
            name=t.name,
            code=t.code,
            channel=CommChannel(t.channel),
            subject_template=t.subject_template,
            body_template=t.body_template,
            status=t.status,
            description=t.description,
            created_at=t.created_at,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))


@router.get("/logs", response_model=CommLogListResponse)
async def list_communication_logs(
    channel: Optional[str] = Query(None),
    recipient: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(50, ge=1, le=200),
    _current_user: User = Depends(get_current_user),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    session: AsyncSession = Depends(get_company_db),
):
    """
    Queries immutable communication audit logs.
    """
    company_id = tenant_ctx.company_id
    return await CommunicatorEngine.list_logs(
        session=session,
        company_id=company_id,
        channel=channel,
        recipient=recipient,
        status_filter=status_filter,
        limit=limit,
    )


@router.post("/webhook/{provider}", response_model=WebhookDeliveryEventResponse)
async def receive_delivery_webhook(
    provider: str,
    request: Request,
    company_id: str | None = Query(
        None,
        description="Optional company hint when multiple companies share a provider webhook",
    ),
    control_db: AsyncSession = Depends(get_db),
):
    """
    Inbound webhook receiver for provider status callbacks (Meta WhatsApp, Twilio, SES, FCM).
    Verifies cryptographic provider signatures and resolves target company strictly from trusted configuration.
    """
    raw_body = await request.body()
    raw_hint = (
        company_id
        or request.headers.get("x-company-id")
        or request.headers.get("x-company-code")
    )
    normalized_hint = normalize_company_id(raw_hint) if raw_hint else None

    resolved_company_id = await CommunicatorEngine.resolve_and_verify_webhook(
        control_db=control_db,
        provider=provider,
        raw_body=raw_body,
        headers=dict(request.headers),
        request_url=str(request.url),
        company_hint=normalized_hint,
    )

    try:
        event = WebhookDeliveryEventRequest.model_validate_json(raw_body)
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid webhook delivery payload.",
        ) from exc

    if CommunicatorEngine.canonicalize_provider(event.provider) != CommunicatorEngine.canonicalize_provider(provider):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Webhook payload provider does not match endpoint provider.",
        )

    target_db_name = await resolve_company_database_name(resolved_company_id)
    if target_db_name == "smritisys":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Routing invariant violated: webhook cannot target control-plane database.",
        )

    session_factory = get_company_sessionmaker(target_db_name)
    async with session_factory() as tenant_session:
        return await CommunicatorEngine.process_delivery_webhook(
            session=tenant_session,
            company_id=resolved_company_id,
            event=event,
        )


@router.get("/providers", response_model=CommProvidersResponse)
async def list_active_providers(
    current_user: User = Depends(get_current_user),
):
    """
    Lists communication providers and their active status.
    """
    return CommunicatorEngine.get_providers_info()
