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
Classification: Unit Tests — HO Chain Stores & Multi-Brand/Multi-Principal Visibility Engine
"""

import sys
from pathlib import Path

workspace_root = Path(__file__).resolve().parents[2]
backend_dir = workspace_root / "backend"
for p in [str(workspace_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

from app.api.v1.chain_stores import ChainBranchUpsertRequest, VisibilityProfileUpsertRequest
from app.db.ownership import TABLE_OWNERSHIP, TableOwner
from app.models.chain_governance import ChainNodePolicy, VisibilityScopeProfile
from app.services.visibility_scope_svc import EffectiveVisibilityScope, VisibilityScopeService


def test_chain_governance_table_ownership_and_models():
    assert TABLE_OWNERSHIP["chain_node_policies"] == TableOwner.TENANT
    assert TABLE_OWNERSHIP["visibility_scope_profiles"] == TableOwner.TENANT
    assert ChainNodePolicy.__tablename__ == "chain_node_policies"
    assert VisibilityScopeProfile.__tablename__ == "visibility_scope_profiles"


def test_chain_branch_and_visibility_payload_validation():
    req = ChainBranchUpsertRequest(
        code="HO-MUM",
        name="Mumbai Head Office",
        chain_node_type="HEAD_OFFICE",
        visibility_group_code="MUMBAI_WEST",
        allow_goods_inward=False,
        allow_goods_outward=True,
        shoper_comp_code="A01",
    )
    assert req.chain_node_type == "HEAD_OFFICE"
    assert req.allow_goods_inward is False

    prof = VisibilityProfileUpsertRequest(
        profile_code="CAMPUS_PROMOTER_MUM",
        name="Campus Promoter - Mumbai",
        subject_type="PROMOTER",
        subject_id="usr-101",
        scope_mode="SCOPED",
        allowed_brands=["CAMPUS"],
        allowed_principal_ids=["party-campus"],
        allowed_visibility_groups=["MUMBAI_WEST"],
        mask_cost_and_margin=True,
    )
    assert prof.mask_cost_and_margin is True


def test_visibility_scope_service_product_and_location_isolation():
    scope = EffectiveVisibilityScope(
        scope_mode="SCOPED",
        allowed_visibility_groups={"MUMBAI_WEST"},
        allowed_branch_ids={"br-001"},
        allowed_brands={"CAMPUS"},
        allowed_principal_ids={"party-campus"},
        resolved_principal_brands={"CAMPUS"},
        resolved_principal_codes={"V-CAMPUS"},
        mask_cost_and_margin=True,
    )

    assert VisibilityScopeService.product_allowed(scope, brand="Campus", category="Footwear", sku="CMP-01", vendor_code="V-CAMPUS") is True
    assert VisibilityScopeService.product_allowed(scope, brand="Woodland", category="Footwear", sku="WDL-01", vendor_code="V-WDL") is False

    assert VisibilityScopeService.location_allowed(scope, branch_id="br-001", visibility_group_code="MUMBAI_WEST") is True
    assert VisibilityScopeService.location_allowed(scope, branch_id="br-002", visibility_group_code="MUMBAI_WEST") is False
    assert VisibilityScopeService.location_allowed(scope, branch_id="br-001", visibility_group_code="DELHI_NCR") is False
