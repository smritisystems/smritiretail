"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.43.5
Created      : 2026-09-14
Modified     : 2026-09-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import os
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_, and_
from fastapi import HTTPException

from ..models.system_parameter import SystemParameter
from ..schemas.system_parameter import (
    SystemParameterBatchSaveItem,
    SystemParameterResponse,
)


class SystemParameterService:
    """
    SMRITI System Parameters Governance Service.

    Provides profile seeding (RETAIL vs DISTRIBUTOR), 4-tier hierarchical resolution
    (Terminal > Branch > Company > Global), and 5-tier mutability governance
    (Fixed, Installation, One Time, Variable, Hidden).

    Dual-Key Resolution (ADR-042):
      - SMRITI.DOMAIN.FEATURE format keys are resolved via the `canonical_code` column.
      - Legacy SMRITI Retail OS PascalCase keys are resolved via the `param_code` column.
      - Both key types are valid and backward-compatible at every call site.
    """

    _canonical_map_cache: Optional[Dict[str, str]] = None  # param_code -> canonical_code
    _lookups_map_cache: Optional[Dict[str, List[Dict[str, Any]]]] = None  # param_code -> options list

    _SUPPLEMENTAL_LOCATION_PARAMS: list[dict[str, Any]] = [
        {
            "paramCode": "LocationApplicable",
            "canonicalCode": "SMRITI.STOCK.LOCATION.LOCATION_APPLICABLE",
            "category": "20. Batch / Grade / Location",
            "categoryDescription": "Batch / Grade / Location",
            "description": (
                "Enable multi-location / godown stock tracking within each branch "
                "(SMRITI Retail OS Policy)"
            ),
            "type": "B",
            "displayOrder": 1,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "0"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "1"},
        },
        {
            "paramCode": "LocationCaption",
            "canonicalCode": "SMRITI.STOCK.LOCATION.LOCATION_CAPTION",
            "category": "20. Batch / Grade / Location",
            "categoryDescription": "Batch / Grade / Location",
            "description": (
                "Display caption for storage locations across Billing, GRN, Shifting & Stock "
                "reports (e.g. Godown, Floor, Rack)"
            ),
            "type": "T",
            "displayOrder": 2,
            "retailDefaults": {"Fixed": "Variable", "Txt": "Godown"},
            "distributorDefaults": {"Fixed": "Variable", "Txt": "Godown"},
        },
        {
            "paramCode": "AllowCurrStockEditinShifting",
            "canonicalCode": "SMRITI.STOCK.SHIFTING.ALLOW_CURR_STOCK_EDIT",
            "category": "20. Batch / Grade / Location",
            "categoryDescription": "Batch / Grade / Location",
            "description": (
                "Allow live current-stock display and adjustment checks during Stock Shifting "
                "(SMRITI Retail OS Policy)"
            ),
            "type": "B",
            "displayOrder": 3,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "0"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "0"},
        },
        {
            "paramCode": "WmsAdvancedMode",
            "canonicalCode": "SMRITI.STOCK.WMS.ADVANCED_MODE",
            "category": "20. Batch / Grade / Location",
            "categoryDescription": "Batch / Grade / Location",
            "description": (
                "Show enterprise WMS tools (Wave Picking, Bin Slotting, Dock Doors, RF Terminal). "
                "Keep OFF for simple SMRITI-standard retail operations."
            ),
            "type": "B",
            "displayOrder": 4,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "0"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "0"},
        },
        {
            "paramCode": "EnableServiceLocation",
            "canonicalCode": "SMRITI.DELIVERY.ENABLE_SERVICE_LOCATION",
            "category": "22. Delivery Process",
            "categoryDescription": "Delivery Process",
            "description": (
                "Allow cashier at billing counter to dispatch/deliver from another godown or "
                "remote location (SMRITI Retail OS Policy)"
            ),
            "type": "B",
            "displayOrder": 1,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "0"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "1"},
        },
        {
            "paramCode": "PolicyCostMaskCipher",
            "canonicalCode": "SMRITI.CATALOG.PRICING.POLICY_COST_MASK_CIPHER",
            "category": "04. Item Master",
            "categoryDescription": "Item Master",
            "description": (
                "10-character digit substitution cipher (0..9) used to mask item cost prices "
                "for POS cashiers and thermal labels."
            ),
            "type": "T",
            "displayOrder": 901,
            "retailDefaults": {"Fixed": "Variable", "Txt": "ABCDEFGHIJ"},
            "distributorDefaults": {"Fixed": "Variable", "Txt": "ABCDEFGHIJ"},
        },
        {
            "paramCode": "InstantCashCheckoutF7",
            "canonicalCode": "SMRITI.BILLING.INSTANT_CASH_CHECKOUT_F7",
            "category": "11. Billing",
            "categoryDescription": "Billing",
            "description": (
                "When ON, F7 executes immediate Exact Cash checkout. When OFF, F7 opens "
                "the Settlement modal pre-selected on Cash."
            ),
            "type": "B",
            "displayOrder": 902,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "1"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "1"},
        },
        {
            "paramCode": "AllowRateAlterationWOR",
            "canonicalCode": "SMRITI.BILLING.RETURN.ALLOW_RATE_ALTERATION_WOR",
            "category": "11. Billing",
            "categoryDescription": "Billing",
            "description": (
                "Allow cashier or supervisor to alter the unit refund rate on unreferenced "
                "(without bill) sales returns."
            ),
            "type": "B",
            "displayOrder": 911,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "0"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "0"},
        },
        {
            "paramCode": "ApplyLSQForReturnWOR",
            "canonicalCode": "SMRITI.BILLING.RETURN.APPLY_LSQ_FOR_RETURN_WOR",
            "category": "11. Billing",
            "categoryDescription": "Billing",
            "description": (
                "Automatically apply the catalog lowest selling rate and promo guard when "
                "valuing unreferenced returns."
            ),
            "type": "B",
            "displayOrder": 912,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "1"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "1"},
        },
        {
            "paramCode": "MinValForCreditNote",
            "canonicalCode": "SMRITI.BILLING.RETURN.MIN_VAL_FOR_CREDIT_NOTE",
            "category": "11. Billing",
            "categoryDescription": "Billing",
            "description": (
                "Minimum refund value eligible for issuing a formal redeemable Credit Note "
                "before cash settlement is advised."
            ),
            "type": "C",
            "displayOrder": 913,
            "retailDefaults": {"Fixed": "Variable", "Cur": "100.00"},
            "distributorDefaults": {"Fixed": "Variable", "Cur": "100.00"},
        },
        {
            "paramCode": "ReUseCreditNote",
            "canonicalCode": "SMRITI.BILLING.RETURN.REUSE_CREDIT_NOTE",
            "category": "11. Billing",
            "categoryDescription": "Billing",
            "description": (
                "Allow remaining Credit Note balance after partial exchange or billing "
                "redemption to stay OPEN for future visits."
            ),
            "type": "B",
            "displayOrder": 914,
            "retailDefaults": {"Fixed": "Variable", "Boolean": "1"},
            "distributorDefaults": {"Fixed": "Variable", "Boolean": "1"},
        },
    ]

    _BUILTIN_LOOKUPS_FALLBACK: Dict[str, List[Dict[str, Any]]] = {
        "StockOutActionInBill": [
            {"value": 1, "label": "Allow Billing With Warning"},
            {"value": 2, "label": "Disallow Billing"},
            {"value": 3, "label": "Stop Bill Update"},
        ],
        "ActivateItemwiseSalesman": [
            {"value": 0, "label": "Do not activate Itemwise Salesman"},
            {"value": 1, "label": "Activate Only Itemwise Salesman"},
            {"value": 2, "label": "Activate Bill Level And Item Level Salesman"},
        ],
        "DefaultPayModeInBilling": [
            {"value": 1, "label": "Cash"},
            {"value": 2, "label": "Credit Card"},
            {"value": 3, "label": "Debit Card"},
            {"value": 4, "label": "Discount Card"},
            {"value": 5, "label": "Gift Coupon"},
            {"value": 6, "label": "Cheques"},
            {"value": 7, "label": "Advance Receipts"},
            {"value": 8, "label": "Credit Note"},
            {"value": 9, "label": "Reward Points"},
            {"value": 10, "label": "ON-ACC"},
        ],
        "CustomerInsertionsOnTheFly": [
            {"value": 1, "label": "Never Allow Insertions"},
            {"value": 2, "label": "Always allow insertions"},
            {"value": 3, "label": "Only through Max Swipe"},
            {"value": 4, "label": "Never allow Insertions But Permit entry in the customer Name field"},
        ],
        "SMSelectionCompulsary": [
            {"value": 0, "label": "No"},
            {"value": 1, "label": "Yes"},
        ],
    }

    @classmethod
    def _get_lookups_map(cls) -> Dict[str, List[Dict[str, Any]]]:
        """
        Returns the param_code -> lookup options list mapping loaded from sysparam_lookups.json
        (SMRITI Retail OS SysParamLookUp), merged with built-in fallbacks.
        """
        if cls._lookups_map_cache is not None:
            return cls._lookups_map_cache

        lookups_file = cls._get_blueprint_dir() / "sysparam_lookups.json"
        merged: Dict[str, List[Dict[str, Any]]] = dict(cls._BUILTIN_LOOKUPS_FALLBACK)
        if lookups_file.exists():
            with open(lookups_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            for code, opts in (data.get("lookups") or {}).items():
                if isinstance(opts, list) and opts:
                    merged[code] = opts
        cls._lookups_map_cache = merged
        return cls._lookups_map_cache

    @staticmethod
    def _format_default_value(data_type: str, raw_val: Any) -> Optional[str]:
        """Normalize typed default values into a stable string for DB storage and UI diffing."""
        if raw_val is None:
            return None
        if data_type == "Boolean":
            return "true" if bool(raw_val) else "false"
        return str(raw_val)

    @classmethod
    def _get_blueprint_dir(cls) -> Path:
        """
        Resolves the repository directory holding legacy blueprints across both
        host development environments and containerized Docker environments (/workspace).
        """
        candidates = [
            Path(os.environ["SDIC_REPOSITORY_ROOT"]) if os.environ.get("SDIC_REPOSITORY_ROOT") else None,
            Path("/workspace"),
            Path(__file__).resolve().parents[3],
            Path(__file__).resolve().parents[2],
            Path.cwd(),
        ]
        for candidate in candidates:
            if candidate:
                bp_dir = candidate / "docs" / "legacy_blueprints" / "smrt_legacy"
                if bp_dir.exists():
                    return bp_dir
        return Path("docs/legacy_blueprints/smrt_legacy")

    @classmethod
    def _get_blueprint_path(cls) -> Path:
        return cls._get_blueprint_dir() / "parameters.json"

    @classmethod
    def _get_canonical_map(cls) -> Dict[str, str]:
        """
        Returns the canonical param_code -> canonical_code mapping.
        Loaded once from canonical_mapping.json, then cached in memory.
        Falls back to re-deriving from parameters.json if the pre-built file
        is absent (e.g. clean-checkout without the generated file).
        """
        if cls._canonical_map_cache is not None:
            return cls._canonical_map_cache

        supplemental_map = {
            p["paramCode"]: p["canonicalCode"]
            for p in cls._SUPPLEMENTAL_LOCATION_PARAMS
            if p.get("canonicalCode")
        }

        mapping_file = cls._get_blueprint_dir() / "canonical_mapping.json"
        if mapping_file.exists():
            with open(mapping_file, "r", encoding="utf-8") as f:
                loaded = json.load(f)
            loaded.update(supplemental_map)
            cls._canonical_map_cache = loaded
            return cls._canonical_map_cache

        # Fallback: derive at runtime from parameters.json
        domain_map = {
            "01. Setup": "SETUP", "02. Franchisee": "FRANCHISE",
            "03. Item Classification": "CATALOG.CLASSIFICATION", "04. Item Master": "CATALOG.ITEM",
            "05. Customer": "CUSTOMER", "06. Tax": "TAX",
            "07. Purchase Order": "PURCHASE.ORDER", "08. Physical Stock": "STOCK.PHYSICAL",
            "09. Inwards": "STOCK.INWARDS", "10. Outwards": "STOCK.OUTWARDS",
            "11. Billing": "BILLING", "12. Slips": "SLIPS",
            "13. POS Device": "TERMINAL", "14. Bill - Printing": "BILLING.PRINT",
            "15. Reports": "REPORTS", "16. Browse": "UI.BROWSE",
            "17. House Keeping": "HOUSEKEEPING", "18. Walkin": "CUSTOMER.WALKIN",
            "19. Misc": "MISC", "20. Batch / Grade / Location": "STOCK.LOCATION",
            "21. Data Sync.": "SYNC", "22. Delivery Process": "DELIVERY",
        }

        def _to_upper_snake(name: str) -> str:
            s = re.sub(r"([A-Z]+)([A-Z][a-z])", r"\1_\2", name)
            s = re.sub(r"([a-z\d])([A-Z])", r"\1_\2", s)
            return s.replace("-", "_").replace(" ", "_").replace(".", "_").upper()

        bp = cls._get_blueprint_path()
        if bp.exists():
            with open(bp, "r", encoding="utf-8") as f:
                data = json.load(f)
            mapping: Dict[str, str] = {}
            for p in data.get("parameters", []):
                code = p["paramCode"]
                cat = p.get("category", "01. Setup")
                domain = domain_map.get(cat, "MISC")
                mapping[code] = f"SMRITI.{domain}.{_to_upper_snake(code)}"
            mapping.update(supplemental_map)
            cls._canonical_map_cache = mapping
        else:
            cls._canonical_map_cache = dict(supplemental_map)

        return cls._canonical_map_cache

    @staticmethod
    def _is_canonical_key(key: str) -> bool:
        """Returns True if key is a SMRITI dot-notation canonical code (SMRITI.*)."""
        return key.startswith("SMRITI.")

    @classmethod
    async def seed_default_parameters(
        cls,
        db: AsyncSession,
        profile: str = "RETAIL",
        company_id: Optional[str] = None,
        overwrite_existing: bool = False,
    ) -> int:
        """
        Seeds parameters from parameters.json for a company or GLOBAL template.
        Respects profile variances (Retail vs Distributor).
        """
        blueprint_file = cls._get_blueprint_path()
        if not blueprint_file.exists():
            raise HTTPException(
                status_code=500,
                detail={
                    "code": "SMRITI-FILE-001",
                    "title": "Blueprint Missing",
                    "explanation": f"System parameters blueprint not found at {blueprint_file}",
                    "suggested_action": "Verify repository docs/legacy_blueprints directory.",
                },
            )

        with open(blueprint_file, "r", encoding="utf-8") as f:
            data = json.load(f)

        profile_normalized = (profile or "RETAIL").upper()
        variances = {v["paramCode"]: v for v in data.get("profileVariances", [])}
        merged_params: Dict[str, dict[str, Any]] = {}
        for item in list(data.get("parameters", [])) + list(cls._SUPPLEMENTAL_LOCATION_PARAMS):
            code = item.get("paramCode")
            if code:
                merged_params[code] = item
        params_data = list(merged_params.values())

        # Validate target company existence if provided to prevent foreign key constraint violations
        target_company_id = company_id
        if target_company_id:
            from ..models.tenant import Company
            comp_exists = await db.scalar(
                select(Company.id).where(Company.id == target_company_id)
            )
            if not comp_exists:
                target_company_id = None

        # Fetch existing parameters for this company / scope
        comp_filter = (
            SystemParameter.company_id.is_(None)
            if target_company_id is None
            else (SystemParameter.company_id == target_company_id)
        )
        query = select(SystemParameter).where(
            comp_filter,
            SystemParameter.terminal_id == "COMMON",
        )
        res = await db.execute(query)
        existing_params = {p.param_code: p for p in res.scalars().all()}

        lookups_map = cls._get_lookups_map()
        count = 0
        for p in params_data:
            p_code = p["paramCode"]
            category = p.get("category", "01. General")
            category_name = p.get("categoryDescription", category)
            descr = p.get("description", p_code)
            raw_type = p.get("type", "T")
            try:
                display_order = int(p.get("displayOrder") or 0)
            except (ValueError, TypeError):
                display_order = 0

            # Determine profile variance defaults
            has_variance = p_code in variances
            if profile_normalized == "DISTRIBUTOR":
                defs = p.get("distributorDefaults", {}) or p.get("retailDefaults", {})
                profile_type = "DISTRIBUTOR" if has_variance else "COMMON"
            else:
                defs = p.get("retailDefaults", {}) or p.get("distributorDefaults", {})
                profile_type = "RETAIL" if has_variance else "COMMON"

            mutability = defs.get("Fixed", "Variable")
            if mutability not in ("Fixed", "Installation", "One Time", "Variable", "Hidden"):
                mutability = "Variable"

            # Parse type & value
            if raw_type == "B":
                data_type = "Boolean"
                raw_val = defs.get("Boolean") == "1"
            elif raw_type == "I":
                data_type = "Integer"
                try:
                    raw_val = int(defs.get("Intg") or 0)
                except (ValueError, TypeError):
                    raw_val = 0
            elif raw_type in ("S", "C"):
                data_type = "Decimal"
                curr = defs.get("Cur") if defs.get("Cur") not in (None, "") else defs.get("Sng")
                cleaned = str(curr or "").replace("$", "").replace("₹", "").strip()
                try:
                    raw_val = float(cleaned) if cleaned else 0.0
                except (ValueError, TypeError):
                    raw_val = 0.0
            elif raw_type == "D":
                data_type = "Date"
                raw_val = defs.get("Dt") or None
            else:
                data_type = "Text"
                raw_val = defs.get("Txt") or ""

            default_str = cls._format_default_value(data_type, raw_val)
            options_list = lookups_map.get(p_code)

            if p_code in existing_params:
                existing = existing_params[p_code]
                if overwrite_existing and not existing.is_locked and existing.mutability != "Fixed":
                    existing.data_type = data_type
                    existing.mutability = mutability
                    existing.category = category
                    existing.category_name = category_name
                    existing.description = descr
                    existing.profile_type = profile_type
                    existing.display_order = display_order
                    existing.default_value = default_str
                    existing.options_json = options_list
                    existing.set_value(raw_val)
                    # Backfill canonical_code if not yet set
                    if not existing.canonical_code:
                        existing.canonical_code = cls._get_canonical_map().get(p_code)
                    count += 1
            else:
                comp_tag = target_company_id or "GLOBAL"
                rec_id = f"SP-{comp_tag}-{p_code}"[:50]
                canonical_code = cls._get_canonical_map().get(p_code)
                new_param = SystemParameter(
                    id=rec_id,
                    company_id=target_company_id,
                    branch_id=None,
                    param_code=p_code,
                    canonical_code=canonical_code,
                    category=category,
                    category_name=category_name,
                    description=descr,
                    data_type=data_type,
                    mutability=mutability,
                    profile_type=profile_type,
                    scope_level="COMPANY" if target_company_id else "GLOBAL",
                    terminal_id="COMMON",
                    is_locked=False,
                    display_order=display_order,
                    default_value=default_str,
                    options_json=options_list,
                )
                new_param.set_value(raw_val)
                db.add(new_param)
                existing_params[p_code] = new_param
                count += 1

        await db.commit()
        return count

    @classmethod
    async def get_parameters(
        cls,
        db: AsyncSession,
        company_id: Optional[str] = None,
        category: Optional[str] = None,
        profile_type: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[SystemParameter]:
        """
        Fetches parameters matching scope, category, or search filters.
        """
        query = select(SystemParameter).where(
            or_(
                SystemParameter.company_id == company_id,
                SystemParameter.company_id.is_(None),
            )
        )
        if category:
            query = query.where(SystemParameter.category == category)
        if profile_type:
            query = query.where(
                or_(
                    SystemParameter.profile_type == profile_type,
                    SystemParameter.profile_type == "COMMON",
                )
            )
        if search:
            s = f"%{search.strip()}%"
            query = query.where(
                or_(
                    SystemParameter.param_code.ilike(s),
                    SystemParameter.description.ilike(s),
                )
            )

        query = query.order_by(
            SystemParameter.category.asc(),
            SystemParameter.display_order.asc(),
            SystemParameter.param_code.asc(),
        )
        res = await db.execute(query)
        return res.scalars().all()

    @classmethod
    async def resolve_parameter(
        cls,
        db: AsyncSession,
        param_code: str,
        company_id: Optional[str] = None,
        terminal_id: str = "COMMON",
        branch_id: Optional[str] = None,
    ) -> Optional[SystemParameter]:
        """
        Resolves a parameter using 4-tier hierarchy:
        1. Terminal-specific (company_id + terminal_id)
        2. Branch-specific (company_id + branch_id + COMMON terminal)
        3. Company-specific (company_id + COMMON terminal)
        4. Global template (company_id IS NULL + COMMON terminal)

        Dual-key resolution (ADR-042):
          - If param_code starts with 'SMRITI.' it is matched against the
            `canonical_code` column.
          - All other keys are matched against `param_code` (SMRITI PascalCase key).
        """
        is_canonical = cls._is_canonical_key(param_code)
        col = SystemParameter.canonical_code if is_canonical else SystemParameter.param_code

        # Tier 1: Terminal specific
        if terminal_id and terminal_id != "COMMON" and company_id:
            res = await db.execute(
                select(SystemParameter).where(
                    SystemParameter.company_id == company_id,
                    SystemParameter.terminal_id == terminal_id,
                    col == param_code,
                )
            )
            p = res.scalar_one_or_none()
            if p:
                return p

        # Tier 2: Branch specific
        if branch_id and company_id:
            res = await db.execute(
                select(SystemParameter).where(
                    SystemParameter.company_id == company_id,
                    SystemParameter.branch_id == branch_id,
                    SystemParameter.terminal_id == "COMMON",
                    col == param_code,
                )
            )
            p = res.scalar_one_or_none()
            if p:
                return p

        # Tier 3: Company specific
        if company_id:
            res = await db.execute(
                select(SystemParameter).where(
                    SystemParameter.company_id == company_id,
                    SystemParameter.terminal_id == "COMMON",
                    col == param_code,
                )
            )
            p = res.scalar_one_or_none()
            if p:
                return p

        # Tier 4: Global
        res = await db.execute(
            select(SystemParameter).where(
                SystemParameter.company_id.is_(None),
                SystemParameter.terminal_id == "COMMON",
                col == param_code,
            )
        )
        return res.scalar_one_or_none()

    @classmethod
    async def resolve_parameters_map(
        cls,
        db: AsyncSession,
        company_id: Optional[str] = None,
        terminal_id: str = "COMMON",
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Returns a resolved dictionary map of parameter code to effective value
        plus metadata definitions, respecting hierarchical precedence.
        """
        # Load all parameters relevant to this scope
        conditions = [SystemParameter.company_id.is_(None)]
        if company_id:
            conditions.append(SystemParameter.company_id == company_id)

        query = select(SystemParameter).where(or_(*conditions))
        res = await db.execute(query)
        all_params = res.scalars().all()

        # Group by scope precedence
        global_map: Dict[str, SystemParameter] = {}
        company_map: Dict[str, SystemParameter] = {}
        branch_map: Dict[str, SystemParameter] = {}
        terminal_map: Dict[str, SystemParameter] = {}

        for p in all_params:
            code = p.param_code
            if p.company_id is None:
                global_map[code] = p
            elif p.terminal_id == terminal_id and terminal_id != "COMMON":
                terminal_map[code] = p
            elif p.branch_id == branch_id and branch_id is not None and p.terminal_id == "COMMON":
                branch_map[code] = p
            elif p.terminal_id == "COMMON":
                company_map[code] = p

        # Merge with precedence: Global -> Company -> Branch -> Terminal
        resolved: Dict[str, SystemParameter] = {}
        resolved.update(global_map)
        resolved.update(company_map)
        resolved.update(branch_map)
        resolved.update(terminal_map)

        values_map = {code: p.effective_value for code, p in resolved.items()}
        defs_map = {
            code: {
                "id": p.id,
                "param_code": p.param_code,
                "canonical_code": p.canonical_code,  # SMRITI.DOMAIN.FEATURE dot-notation key
                "category": p.category,
                "category_name": p.category_name,
                "description": p.description,
                "data_type": p.data_type,
                "mutability": p.mutability,
                "profile_type": p.profile_type,
                "effective_value": p.effective_value,
                "scope_level": p.scope_level,
                "terminal_id": p.terminal_id,
                "is_locked": p.is_locked,
                "display_order": int(getattr(p, "display_order", 0) or 0),
                "default_value": getattr(p, "default_value", None),
                "options_json": getattr(p, "options_json", None),
            }
            for code, p in resolved.items()
        }

        return {
            "values": values_map,
            "definitions": defs_map,
            "count": len(values_map),
        }

    @classmethod
    async def resolve_billing_stock_policy(
        cls,
        db: AsyncSession,
        company_id: Optional[str] = None,
        terminal_id: str = "COMMON",
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Resolves SMRITI Retail OS billing stock-out controls with 4-tier scope precedence:
          - ItemStockCheckInBill (bool, default True)
          - StockOutActionInBill (int: 1=Allow With Warning, 2=Disallow Billing, 3=Stop Bill Update; default 3)
        """
        resolved_map = await cls.resolve_parameters_map(
            db=db,
            company_id=company_id,
            terminal_id=terminal_id,
            branch_id=branch_id,
        )
        values = resolved_map.get("values", {})
        raw_check = values.get("ItemStockCheckInBill", True)
        if isinstance(raw_check, str):
            check_enabled = raw_check.strip().lower() in {"1", "true", "yes", "t"}
        else:
            check_enabled = bool(raw_check)

        raw_action = values.get("StockOutActionInBill", 3)
        try:
            stock_out_action = int(raw_action)
        except (TypeError, ValueError):
            stock_out_action = 3

        allow_negative_stock = (not check_enabled) or (stock_out_action == 1)
        return {
            "item_stock_check_in_bill": check_enabled,
            "stock_out_action_in_bill": stock_out_action,
            "allow_negative_stock": allow_negative_stock,
        }

    @classmethod
    async def update_parameter(
        cls,
        db: AsyncSession,
        param_code: str,
        value: Any,
        company_id: Optional[str] = None,
        terminal_id: str = "COMMON",
        branch_id: Optional[str] = None,
        scope_level: str = "COMPANY",
        updated_by: Optional[str] = None,
    ) -> SystemParameter:
        """
        Updates a system parameter enforcing 5-tier mutability rules.
        """
        # Dual-key: canonical SMRITI.* or legacy param_code
        is_canonical = cls._is_canonical_key(param_code)
        col = SystemParameter.canonical_code if is_canonical else SystemParameter.param_code

        query = select(SystemParameter).where(
            SystemParameter.company_id == company_id,
            col == param_code,
            SystemParameter.terminal_id == terminal_id,
        )
        if branch_id:
            query = query.where(SystemParameter.branch_id == branch_id)
        res = await db.execute(query)
        param = res.scalar_one_or_none()

        if not param:
            # Fallback to resolved record to copy metadata
            resolved = await cls.resolve_parameter(
                db, param_code, company_id=company_id, terminal_id="COMMON"
            )
            if not resolved:
                raise HTTPException(
                    status_code=404,
                    detail={
                        "code": "SMRITI-PARAM-404",
                        "title": "Parameter Not Found",
                        "explanation": f"System parameter '{param_code}' does not exist.",
                        "suggested_action": "Verify parameter code and seed defaults if necessary.",
                    },
                )

            comp_tag = company_id or "GLOBAL"
            legacy_code = resolved.param_code  # canonical PascalCase parameter key
            rec_id = f"SP-{comp_tag}-{legacy_code}-{terminal_id}"[:50]
            param = SystemParameter(
                id=rec_id,
                company_id=company_id,
                branch_id=branch_id,
                param_code=legacy_code,
                canonical_code=resolved.canonical_code,  # inherit from resolved record
                category=resolved.category,
                category_name=resolved.category_name,
                description=resolved.description,
                data_type=resolved.data_type,
                mutability=resolved.mutability,
                profile_type=resolved.profile_type,
                scope_level=scope_level,
                terminal_id=terminal_id,
                is_locked=resolved.is_locked,
                display_order=int(getattr(resolved, "display_order", 0) or 0),
                default_value=getattr(resolved, "default_value", None),
                options_json=getattr(resolved, "options_json", None),
            )
            db.add(param)

        # Mutability Enforcement
        mutability = param.mutability
        if mutability == "Fixed":
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "SMRITI-PARAM-001",
                    "title": "Immutable Fixed Parameter",
                    "explanation": f"Parameter '{param_code}' has Fixed mutability and cannot be modified.",
                    "suggested_action": "Fixed parameters represent permanent system constraints.",
                },
            )
        elif mutability == "Hidden":
            # Allowed only if called by admin/internal with updated_by
            if not updated_by or updated_by.lower() in ("guest", "anonymous"):
                raise HTTPException(
                    status_code=403,
                    detail={
                        "code": "SMRITI-PARAM-004",
                        "title": "Access Restricted",
                        "explanation": f"Parameter '{param_code}' is Hidden and cannot be modified by standard users.",
                        "suggested_action": "Administrative privileges required.",
                    },
                )
        elif mutability == "Installation":
            if param.is_locked:
                raise HTTPException(
                    status_code=400,
                    detail={
                        "code": "SMRITI-PARAM-002",
                        "title": "Installation Parameter Locked",
                        "explanation": f"Parameter '{param_code}' was already configured during installation.",
                        "suggested_action": "Installation parameters are locked once configured.",
                    },
                )
        elif mutability == "One Time":
            if param.is_locked:
                raise HTTPException(
                    status_code=400,
                    detail={
                        "code": "SMRITI-PARAM-003",
                        "title": "One-Time Parameter Locked",
                        "explanation": f"Parameter '{param_code}' has already been set and cannot be changed again.",
                        "suggested_action": "One-time parameters can only be updated once.",
                    },
                )

        # Validate cipher parameters strictly before mutation
        if param.param_code == "PolicyCostMaskCipher":
            from ..utils.cost_mask import validate_cost_mask_cipher
            try:
                value = validate_cost_mask_cipher(None if value is None else str(value))
            except ValueError as exc:
                raise HTTPException(
                    status_code=422,
                    detail={
                        "code": "SMRITI-PARAM-005",
                        "title": "Invalid Cost Mask Cipher",
                        "explanation": str(exc),
                        "suggested_action": "Enter exactly 10 distinct non-whitespace characters representing digits 0 through 9.",
                    },
                )

        # Apply value
        param.set_value(value)
        param.updated_by = updated_by or "system"
        param.modified_at = datetime.now(timezone.utc)
        param.version = (param.version or 1) + 1

        # If mutability is Installation or One Time, lock on update
        if mutability in ("Installation", "One Time"):
            param.is_locked = True

        await db.commit()
        await db.refresh(param)
        return param

    @classmethod
    async def save_batch(
        cls,
        db: AsyncSession,
        items: List[SystemParameterBatchSaveItem],
        company_id: Optional[str] = None,
        updated_by: Optional[str] = None,
    ) -> int:
        """
        Saves a batch of parameters in a single transaction.
        """
        count = 0
        for item in items:
            await cls.update_parameter(
                db=db,
                param_code=item.param_code,
                value=item.value,
                company_id=company_id,
                terminal_id=item.terminal_id or "COMMON",
                branch_id=item.branch_id,
                scope_level=item.scope_level or "COMPANY",
                updated_by=updated_by,
            )
            count += 1
        return count
