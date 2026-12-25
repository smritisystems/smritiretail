"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Services — Multi-Brand & Multi-Principal Visibility Engine
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.auth import User, UserRole
from ..models.chain_governance import VisibilityScopeProfile
from ..models.party import Party
from ..models.purchase import Supplier
from ..models.vendor_product_assignment import VendorProductAssignment


@dataclass
class EffectiveVisibilityScope:
    scope_mode: str = "ALL_ACCESS"  # ALL_ACCESS | SCOPED
    profile_code: str = "HO_DEFAULT"
    profile_name: str = "Full Chain Access"
    allowed_visibility_groups: Set[str] = field(default_factory=set)
    allowed_branch_ids: Set[str] = field(default_factory=set)
    allowed_warehouse_ids: Set[str] = field(default_factory=set)
    allowed_customer_store_ids: Set[str] = field(default_factory=set)
    allowed_brands: Set[str] = field(default_factory=set)
    allowed_principal_ids: Set[str] = field(default_factory=set)
    allowed_categories: Set[str] = field(default_factory=set)
    resolved_principal_brands: Set[str] = field(default_factory=set)
    resolved_principal_skus: Set[str] = field(default_factory=set)
    resolved_principal_styles: Set[str] = field(default_factory=set)
    resolved_principal_codes: Set[str] = field(default_factory=set)
    mask_cost_and_margin: bool = False
    allow_cross_chain_stock_view: bool = True

    def to_dict(self) -> Dict[str, Any]:
        return {
            "scope_mode": self.scope_mode,
            "profile_code": self.profile_code,
            "profile_name": self.profile_name,
            "allowed_visibility_groups": sorted(self.allowed_visibility_groups),
            "allowed_branch_ids": sorted(self.allowed_branch_ids),
            "allowed_warehouse_ids": sorted(self.allowed_warehouse_ids),
            "allowed_customer_store_ids": sorted(self.allowed_customer_store_ids),
            "allowed_brands": sorted(self.allowed_brands),
            "allowed_principal_ids": sorted(self.allowed_principal_ids),
            "allowed_categories": sorted(self.allowed_categories),
            "mask_cost_and_margin": self.mask_cost_and_margin,
            "allow_cross_chain_stock_view": self.allow_cross_chain_stock_view,
        }


def _norm_set(values: Optional[List[str]]) -> Set[str]:
    return {str(v).strip() for v in (values or []) if v and str(v).strip()}


def _lower_set(values: Set[str]) -> Set[str]:
    return {v.casefold() for v in values if v}


class VisibilityScopeService:
    """
    Resolves Multi-Brand, Multi-Principal, and Chain Visibility constraints
    for a user / role / promoter / franchisee without leaking restricted brands or landed cost.
    """

    @classmethod
    async def resolve_for_user(
        cls,
        db: AsyncSession,
        company_id: str,
        user: Optional[User],
    ) -> EffectiveVisibilityScope:
        if not user:
            return EffectiveVisibilityScope(scope_mode="SCOPED", mask_cost_and_margin=True)

        role_val = str(getattr(user.role, "value", user.role) or "").upper()
        user_id = str(getattr(user, "id", "") or "")

        profiles = (
            await db.execute(
                select(VisibilityScopeProfile).where(
                    VisibilityScopeProfile.company_id == company_id,
                    VisibilityScopeProfile.is_active.is_(True),
                    VisibilityScopeProfile.is_deleted.is_(False),
                )
            )
        ).scalars().all()

        # Precedence: exact USER override -> PROMOTER/FRANCHISEE/PRINCIPAL subject -> ROLE match
        matched: Optional[VisibilityScopeProfile] = None
        for p in profiles:
            if p.subject_type == "USER" and p.subject_id == user_id:
                matched = p
                break
        if not matched:
            for p in profiles:
                if p.subject_type in {"PROMOTER", "FRANCHISEE", "PRINCIPAL"} and p.subject_id in {user_id, role_val}:
                    matched = p
                    break
        if not matched:
            for p in profiles:
                if p.subject_type == "ROLE" and (p.subject_id or "").upper() == role_val:
                    matched = p
                    break

        # Parse User.allowed_branches fallback
        user_allowed_branches: Set[str] = set()
        raw_ab = getattr(user, "allowed_branches", None)
        if raw_ab:
            try:
                parsed = json.loads(raw_ab) if isinstance(raw_ab, str) else raw_ab
                if isinstance(parsed, list):
                    user_allowed_branches = _norm_set(parsed)
            except Exception:
                pass

        if not matched:
            is_priv = role_val in {"SYSADMIN", "ADMIN", "MANAGER"}
            return EffectiveVisibilityScope(
                scope_mode="ALL_ACCESS" if is_priv and not user_allowed_branches else "SCOPED",
                profile_code="ROLE_DEFAULT",
                profile_name="HO Full Access" if is_priv else "Store Scoped Default",
                allowed_branch_ids=user_allowed_branches,
                mask_cost_and_margin=not is_priv,
                allow_cross_chain_stock_view=True,
            )

        scope = EffectiveVisibilityScope(
            scope_mode=(matched.scope_mode or "SCOPED").upper(),
            profile_code=matched.profile_code,
            profile_name=matched.name,
            allowed_visibility_groups=_norm_set(matched.allowed_visibility_groups),
            allowed_branch_ids=_norm_set(matched.allowed_branch_ids) | user_allowed_branches,
            allowed_warehouse_ids=_norm_set(matched.allowed_warehouse_ids),
            allowed_customer_store_ids=_norm_set(matched.allowed_customer_store_ids),
            allowed_brands=_norm_set(matched.allowed_brands),
            allowed_principal_ids=_norm_set(matched.allowed_principal_ids),
            allowed_categories=_norm_set(matched.allowed_categories),
            mask_cost_and_margin=bool(matched.mask_cost_and_margin),
            allow_cross_chain_stock_view=bool(matched.allow_cross_chain_stock_view),
        )

        # Resolve Multi-Principal assignments (VendorProductAssignment + Party/Supplier codes)
        if scope.allowed_principal_ids:
            vpa_rows = (
                await db.execute(
                    select(VendorProductAssignment).where(
                        VendorProductAssignment.company_id == company_id,
                        VendorProductAssignment.is_deleted.is_(False),
                        VendorProductAssignment.is_active.is_(True),
                        or_(
                            VendorProductAssignment.vendor_party_id.in_(list(scope.allowed_principal_ids)),
                            VendorProductAssignment.legacy_supplier_id.in_(list(scope.allowed_principal_ids)),
                        ),
                    )
                )
            ).scalars().all()
            for vpa in vpa_rows:
                lvl = (vpa.assignment_level or "").upper()
                code = (vpa.assignment_target_code or "").strip()
                name = (vpa.assignment_target_name or "").strip()
                if lvl == "BRAND":
                    if code:
                        scope.resolved_principal_brands.add(code)
                    if name:
                        scope.resolved_principal_brands.add(name)
                elif lvl == "STYLE":
                    if code:
                        scope.resolved_principal_styles.add(code)
                elif lvl in {"SKU", "ARTICLE", "MODEL"}:
                    if code:
                        scope.resolved_principal_skus.add(code)

            party_rows = (
                await db.execute(
                    select(Party).where(
                        Party.company_id == company_id,
                        Party.id.in_(list(scope.allowed_principal_ids)),
                    )
                )
            ).scalars().all()
            for pt in party_rows:
                if pt.party_code:
                    scope.resolved_principal_codes.add(pt.party_code.strip())
                if pt.legal_name:
                    scope.resolved_principal_codes.add(pt.legal_name.strip())

            sup_rows = (
                await db.execute(
                    select(Supplier).where(
                        Supplier.company_id == company_id,
                        Supplier.id.in_(list(scope.allowed_principal_ids)),
                    )
                )
            ).scalars().all()
            for sp in sup_rows:
                if getattr(sp, "vendor_code", None):
                    scope.resolved_principal_codes.add(sp.vendor_code.strip())
                if sp.name:
                    scope.resolved_principal_codes.add(sp.name.strip())

        return scope

    @staticmethod
    def product_allowed(
        scope: EffectiveVisibilityScope,
        *,
        brand: Optional[str] = None,
        category: Optional[str] = None,
        sku: Optional[str] = None,
        style_code: Optional[str] = None,
        vendor_code: Optional[str] = None,
    ) -> bool:
        if scope.scope_mode == "ALL_ACCESS":
            return True

        brand_l = (brand or "").strip().casefold()
        cat_l = (category or "").strip().casefold()
        sku_l = (sku or "").strip().casefold()
        style_l = (style_code or "").strip().casefold()
        vendor_l = (vendor_code or "").strip().casefold()

        if scope.allowed_categories:
            if cat_l not in _lower_set(scope.allowed_categories):
                return False

        if scope.allowed_brands:
            if brand_l not in _lower_set(scope.allowed_brands):
                return False

        if scope.allowed_principal_ids:
            p_brands = _lower_set(scope.resolved_principal_brands)
            p_styles = _lower_set(scope.resolved_principal_styles)
            p_skus = _lower_set(scope.resolved_principal_skus)
            p_codes = _lower_set(scope.resolved_principal_codes)
            p_ids = _lower_set(scope.allowed_principal_ids)
            matched = (
                (brand_l and brand_l in p_brands)
                or (style_l and style_l in p_styles)
                or (sku_l and sku_l in p_skus)
                or (vendor_l and (vendor_l in p_codes or vendor_l in p_ids))
            )
            if not matched:
                return False

        return True

    @staticmethod
    def location_allowed(
        scope: EffectiveVisibilityScope,
        *,
        branch_id: Optional[str] = None,
        warehouse_id: Optional[str] = None,
        customer_store_id: Optional[str] = None,
        visibility_group_code: Optional[str] = None,
    ) -> bool:
        if scope.scope_mode == "ALL_ACCESS":
            return True

        if scope.allowed_visibility_groups:
            vg = (visibility_group_code or "").strip().casefold()
            if vg not in _lower_set(scope.allowed_visibility_groups):
                return False

        has_explicit_nodes = bool(
            scope.allowed_branch_ids or scope.allowed_warehouse_ids or scope.allowed_customer_store_ids
        )
        if has_explicit_nodes:
            if branch_id and branch_id in scope.allowed_branch_ids:
                return True
            if warehouse_id and warehouse_id in scope.allowed_warehouse_ids:
                return True
            if customer_store_id and customer_store_id in scope.allowed_customer_store_ids:
                return True
            return False

        return True
