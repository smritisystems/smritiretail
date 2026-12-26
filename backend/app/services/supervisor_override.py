"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Security Control — Supervisor Override Tokens, Rate Limiting & Lockout
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Any, Deque, Dict, Iterable, Optional, Tuple

import jwt
from fastapi import HTTPException, status
from jwt.exceptions import PyJWTError
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..core.config import settings
from ..db.session import _is_testing, async_session
from ..models.auth import RefreshTokenBlacklist, UserRole

logger = logging.getLogger("smriti.supervisor_override")

SUPERVISOR_ROLES = frozenset({
    UserRole.SYSADMIN,
    UserRole.ADMIN,
    UserRole.MANAGER,
    UserRole.STORE_MANAGER,
})

SUPERVISOR_OVERRIDE_TTL_SECONDS = 120
PIN_RATE_LIMIT_MAX_ATTEMPTS = 10
PIN_RATE_LIMIT_WINDOW_SECONDS = 60
PIN_LOCKOUT_THRESHOLD = 5
PIN_LOCKOUT_SECONDS = 900

BILLING_OVERRIDE_ACTIONS = frozenset({
    "PRICE_OVERRIDE",
    "DISCOUNT_OVERRIDE",
    "ADJUSTMENT_OVERRIDE",
    "CREDIT_OVERRIDE",
    "PO_OVERBILLING",
})

RETURN_OVERRIDE_ACTIONS = frozenset({
    "SALES_RETURN_OVERRIDE",
    "HIGH_VALUE_RETURN",
    "BLIND_RETURN",
    "EXPIRED_RETURN_WINDOW",
})

_state_lock = threading.Lock()
_rate_limit_windows: Dict[Tuple[str, str, str], Deque[float]] = defaultdict(deque)
_failed_attempts: Dict[Tuple[str, str], int] = defaultdict(int)
_lockouts: Dict[Tuple[str, str], float] = {}
_consumed_override_jtis: Dict[str, float] = {}


def reset_supervisor_pin_security_state() -> None:
    """Clear in-memory rate-limit, lockout, and consumed-JTI state (for isolated unit tests)."""
    with _state_lock:
        _rate_limit_windows.clear()
        _failed_attempts.clear()
        _lockouts.clear()
        _consumed_override_jtis.clear()


def normalize_action_type(action_type: str) -> str:
    """Normalize and validate an override action type string."""
    normalized = (action_type or "").strip().upper()
    if not normalized or len(normalized) > 64:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid supervisor override action type.",
        )
    return normalized


def enforce_supervisor_pin_rate_limit(
    company_id: str,
    requester_user_id: str,
    client_ip: str = "unknown",
    *,
    now_ts: Optional[float] = None,
) -> None:
    """Enforce rolling-window per-requester/IP rate limiting on supervisor PIN attempts."""
    now = now_ts if now_ts is not None else time.time()
    key = (company_id, requester_user_id, client_ip or "unknown")
    with _state_lock:
        bucket = _rate_limit_windows[key]
        cutoff = now - PIN_RATE_LIMIT_WINDOW_SECONDS
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= PIN_RATE_LIMIT_MAX_ATTEMPTS:
            retry_after = max(1, int(PIN_RATE_LIMIT_WINDOW_SECONDS - (now - bucket[0])) + 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many supervisor verification requests. Please wait before trying again.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)


def ensure_supervisor_not_locked(
    company_id: str,
    username: str,
    db_locked_until: Optional[datetime] = None,
    *,
    now_ts: Optional[float] = None,
) -> None:
    """Raise HTTP 429 if the supervisor target account is currently locked out."""
    now = now_ts if now_ts is not None else time.time()
    key = (company_id, (username or "").strip().lower())

    lock_remaining = 0
    with _state_lock:
        locked_until_ts = _lockouts.get(key)
        if locked_until_ts is not None:
            if now < locked_until_ts:
                lock_remaining = max(1, int(locked_until_ts - now))
            else:
                _lockouts.pop(key, None)
                _failed_attempts.pop(key, None)

    if db_locked_until is not None:
        if db_locked_until.tzinfo is None:
            db_locked_until = db_locked_until.replace(tzinfo=timezone.utc)
        db_remaining = int(db_locked_until.timestamp() - now)
        if db_remaining > lock_remaining:
            lock_remaining = db_remaining

    if lock_remaining > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Supervisor PIN verification is temporarily locked due to repeated invalid attempts. Try again later.",
            headers={"Retry-After": str(lock_remaining)},
        )


def record_supervisor_pin_failure(
    company_id: str,
    username: str,
    *,
    now_ts: Optional[float] = None,
) -> Tuple[int, Optional[datetime]]:
    """Increment failure count for (company_id, username) and trigger lockout at threshold."""
    now = now_ts if now_ts is not None else time.time()
    key = (company_id, (username or "").strip().lower())
    with _state_lock:
        count = _failed_attempts[key] + 1
        _failed_attempts[key] = count
        if count >= PIN_LOCKOUT_THRESHOLD:
            locked_until_ts = now + PIN_LOCKOUT_SECONDS
            _lockouts[key] = locked_until_ts
            return count, datetime.fromtimestamp(locked_until_ts, tz=timezone.utc)
        return count, None


def clear_supervisor_pin_failures(company_id: str, username: str) -> None:
    """Clear in-memory failure/lockout state upon successful verification."""
    key = (company_id, (username or "").strip().lower())
    with _state_lock:
        _failed_attempts.pop(key, None)
        _lockouts.pop(key, None)


def create_supervisor_override_token(
    *,
    company_id: str,
    user_id: str,
    supervisor_user_id: str,
    supervisor_id: str,
    action_type: str,
    supervisor_role: Optional[str] = None,
    reference_id: Optional[str] = None,
    max_amount: Optional[Decimal | float | int | str] = None,
    ttl_seconds: int = SUPERVISOR_OVERRIDE_TTL_SECONDS,
) -> Tuple[str, str, datetime]:
    """
    Mint a signed, short-lived, single-use JWT bound to company, requesting user,
    authorizing supervisor, normalized action type, and optional document/amount scope.
    """
    normalized_action = normalize_action_type(action_type)
    if not company_id or not user_id or not supervisor_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override context is incomplete.",
        )

    now = datetime.now(timezone.utc)
    exp = now + timedelta(seconds=max(1, ttl_seconds))
    jti = uuid.uuid4().hex
    payload: Dict[str, Any] = {
        "type": "supervisor_override",
        "jti": jti,
        "company_id": company_id,
        "user_id": user_id,
        "supervisor_user_id": supervisor_user_id,
        "supervisor_id": supervisor_id,
        "supervisor_role": supervisor_role or "",
        "action_type": normalized_action,
        "iat": int(now.timestamp()),
        "exp": exp,
    }
    clean_ref = str(reference_id or "").strip()
    if clean_ref:
        payload["reference_id"] = clean_ref
    if max_amount is not None:
        try:
            payload["max_amount"] = str(Decimal(str(max_amount)).quantize(Decimal("0.01")))
        except (InvalidOperation, ValueError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid maximum override amount.",
            ) from None
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, jti, exp


def _prune_consumed_cache(now_ts: float) -> None:
    expired = [k for k, exp_ts in _consumed_override_jtis.items() if exp_ts <= now_ts]
    for k in expired:
        _consumed_override_jtis.pop(k, None)


async def _check_or_burn_jti_in_control_db(
    db: AsyncSession,
    jti_db_key: str,
    supervisor_user_id: str,
    exp_dt: datetime,
    *,
    consume: bool,
) -> bool:
    """
    Check or atomically consume `jti_db_key` in control-plane `refresh_token_blacklist`.
    Returns True if already used; False if fresh (and burned when consume=True).
    """
    if not consume:
        existing = (
            await db.execute(
                select(RefreshTokenBlacklist.id)
                .where(RefreshTokenBlacklist.token_jti == jti_db_key)
                .limit(1)
            )
        ).scalar_one_or_none()
        return existing is not None

    bind = getattr(db, "bind", None)
    dialect_name = getattr(getattr(bind, "dialect", None), "name", "")
    if dialect_name == "postgresql":
        try:
            async with db.begin_nested():
                stmt = (
                    pg_insert(RefreshTokenBlacklist)
                    .values(
                        id=str(uuid.uuid4()),
                        token_jti=jti_db_key,
                        user_id=supervisor_user_id,
                        revoked_at=datetime.now(timezone.utc),
                        expires_at=exp_dt,
                    )
                    .on_conflict_do_nothing(index_elements=["token_jti"])
                    .returning(RefreshTokenBlacklist.id)
                )
                inserted_id = (await db.execute(stmt)).scalar_one_or_none()
                if inserted_id is None:
                    return True
            await db.commit()
            return False
        except IntegrityError as exc:
            logger.warning("Supervisor override PostgreSQL nonce store failed closed on IntegrityError.")
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisor override authorization has already been used or could not be persisted.",
            ) from exc

    try:
        async with db.begin_nested():
            existing = (
                await db.execute(
                    select(RefreshTokenBlacklist.id)
                    .where(RefreshTokenBlacklist.token_jti == jti_db_key)
                    .limit(1)
                )
            ).scalar_one_or_none()
            if existing is not None:
                return True
            db.add(
                RefreshTokenBlacklist(
                    token_jti=jti_db_key,
                    user_id=supervisor_user_id,
                    expires_at=exp_dt,
                )
            )
            await db.flush()
        await db.commit()
        return False
    except IntegrityError as exc:
        logger.warning("Supervisor override DB nonce store failed closed on IntegrityError.")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override authorization has already been used or could not be persisted.",
        ) from exc


async def verify_supervisor_override_token(
    *,
    token: Optional[str],
    expected_company_id: str,
    expected_user_id: Optional[str],
    expected_actions: Optional[Iterable[str]] = None,
    expected_references: Optional[Iterable[str]] = None,
    actual_amount: Optional[Decimal | float | int | str] = None,
    require_reference_binding: bool = False,
    require_max_amount_binding: bool = False,
    control_db: Optional[AsyncSession] = None,
    consume: bool = True,
    commit_on_consume: bool = False,
) -> Dict[str, Any]:
    """
    Verify signature, short-lived expiry, company binding, operator user binding,
    action scope, and cross-worker single-use consumption on the server.
    """
    raw = (token or "").strip()
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override authorization token is required.",
        )

    try:
        payload = jwt.decode(
            raw,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override authorization is invalid or has expired.",
        ) from None

    if payload.get("type") != "supervisor_override":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid supervisor override token type.",
        )

    jti = str(payload.get("jti") or "").strip()
    token_company = str(payload.get("company_id") or "").strip()
    token_user = str(payload.get("user_id") or "").strip()
    token_action = str(payload.get("action_type") or "").strip().upper()
    supervisor_user_id = str(payload.get("supervisor_user_id") or "").strip()
    exp_ts = float(payload.get("exp") or 0)

    if not jti or not token_company or not token_user or not token_action or not supervisor_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override token is missing required binding claims.",
        )

    if token_company != expected_company_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override token does not match the active company.",
        )

    if not expected_user_id or token_user != expected_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override token is not valid for the requesting user.",
        )

    if expected_actions is not None:
        allowed_set = {str(a).strip().upper() for a in expected_actions if a}
        if token_action not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Supervisor override token action '{token_action}' is not permitted for this operation.",
            )

    allowed_refs = {str(r).strip() for r in (expected_references or []) if r is not None and str(r).strip()}
    token_ref = str(payload.get("reference_id") or "").strip()
    if require_reference_binding:
        if not token_ref:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisor override token is missing required invoice or document reference binding.",
            )
        if not allowed_refs or token_ref not in allowed_refs:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisor override token does not match this invoice or document reference.",
            )
    elif expected_references is not None and token_ref and allowed_refs and token_ref not in allowed_refs:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override token does not match this invoice or document reference.",
        )

    raw_max_amt = payload.get("max_amount")
    if require_max_amount_binding and raw_max_amt is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override token is missing required maximum approved amount binding.",
        )
    if raw_max_amt is not None:
        try:
            bound_max_amt = Decimal(str(raw_max_amt))
        except (InvalidOperation, ValueError):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisor override token contains an invalid maximum amount claim.",
            ) from None
        if actual_amount is not None:
            try:
                actual_dec = Decimal(str(actual_amount))
            except (InvalidOperation, ValueError):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid transaction amount for supervisor override validation.",
                ) from None
            if actual_dec > bound_max_amt:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Transaction amount exceeds the supervisor override maximum approved limit.",
                )
        elif require_max_amount_binding:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Transaction amount is required to validate supervisor override limit.",
            )

    now_ts = time.time()
    jti_db_key = f"supovr:{jti}"
    exp_dt = datetime.fromtimestamp(exp_ts, tz=timezone.utc)

    with _state_lock:
        _prune_consumed_cache(now_ts)
        if jti in _consumed_override_jtis:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Supervisor override authorization has already been used.",
            )

    already_used = False
    if isinstance(control_db, AsyncSession):
        already_used = await _check_or_burn_jti_in_control_db(
            control_db,
            jti_db_key,
            supervisor_user_id,
            exp_dt,
            consume=consume,
        )
    else:
        try:
            async with async_session() as own_ctrl_db:
                await own_ctrl_db.execute(text("SELECT 1"))
                already_used = await _check_or_burn_jti_in_control_db(
                    own_ctrl_db,
                    jti_db_key,
                    supervisor_user_id,
                    exp_dt,
                    consume=consume,
                )
        except Exception as db_exc:
            if not _is_testing():
                logger.error("Control-plane nonce store unavailable during override verification: %s", db_exc)
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Authorization verification service is temporarily unavailable.",
                ) from db_exc
            logger.debug("Using in-process nonce cache in isolated unit test without DB: %s", db_exc)

    if already_used:
        with _state_lock:
            _consumed_override_jtis[jti] = exp_ts
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Supervisor override authorization has already been used.",
        )

    if consume and commit_on_consume and isinstance(control_db, AsyncSession) and hasattr(control_db, "commit"):
        await control_db.commit()

    if consume:
        with _state_lock:
            if jti in _consumed_override_jtis:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Supervisor override authorization has already been used.",
                )
            _consumed_override_jtis[jti] = exp_ts

    return payload
