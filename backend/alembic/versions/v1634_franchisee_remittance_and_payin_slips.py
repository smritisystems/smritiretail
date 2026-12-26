"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-27
Modified     : 2026-12-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Alembic Tenant Migration — Franchisee Remittances & Pay-in Slips

Revision ID: v1634_franchisee_remittance_and_payin_slips
Revises: v1633_retail_floor_advice_walkin_service
# @migration_target('tenant')
Create Date: 2026-12-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text
from sqlalchemy.dialects import postgresql

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1634_franchisee_remittance_and_payin_slips"
down_revision: str | Sequence[str] | None = "v1633_retail_floor_advice_walkin_service"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def _base_columns() -> list[sa.Column]:
    return [
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column("uuid", sa.String(36), nullable=False, unique=True, server_default=text("gen_random_uuid()::text")),
        sa.Column("company_id", sa.String(50), sa.ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("branch_id", sa.String(50), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP")),
        sa.Column("modified_at", sa.DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP")),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=text("true")),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=text("false")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
    ]


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.create_table(
        "franchisee_remittances",
        *_base_columns(),
        sa.Column("remittance_no", sa.String(40), nullable=False),
        sa.Column("remittance_date", sa.Date(), nullable=False, server_default=text("CURRENT_DATE")),
        sa.Column(
            "franchisee_branch_id",
            sa.String(50),
            sa.ForeignKey("branches.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("franchisee_name", sa.String(200), nullable=False),
        sa.Column("payment_mode", sa.String(30), nullable=False, server_default="BANK_TRANSFER"),
        sa.Column("reference_no", sa.String(100), nullable=True),
        sa.Column("amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="SUBMITTED"),
        sa.Column("verified_by", sa.String(50), nullable=True),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.CheckConstraint("amount > 0", name="ck_franchisee_remittances_amount_pos"),
        sa.CheckConstraint("status IN ('SUBMITTED', 'VERIFIED', 'REJECTED')", name="ck_franchisee_remittances_status"),
        sa.UniqueConstraint("company_id", "remittance_no", name="uq_franchisee_remittances_company_no"),
    )
    op.create_index("idx_fran_remit_company_branch", "franchisee_remittances", ["company_id", "franchisee_branch_id"])

    op.create_table(
        "franchisee_payin_slips",
        *_base_columns(),
        sa.Column("slip_no", sa.String(40), nullable=False),
        sa.Column("deposit_date", sa.Date(), nullable=False, server_default=text("CURRENT_DATE")),
        sa.Column(
            "franchisee_branch_id",
            sa.String(50),
            sa.ForeignKey("branches.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("franchisee_name", sa.String(200), nullable=False),
        sa.Column(
            "bank_account_id",
            sa.String(50),
            sa.ForeignKey("company_bank_accounts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("bank_name", sa.String(160), nullable=False),
        sa.Column("cash_amount", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("cheque_amount", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
        sa.Column("total_amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("cheque_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("denomination_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="GENERATED"),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.CheckConstraint("total_amount > 0", name="ck_franchisee_payin_slips_total_pos"),
        sa.CheckConstraint("status IN ('GENERATED', 'DEPOSITED', 'CLEARED')", name="ck_franchisee_payin_slips_status"),
        sa.UniqueConstraint("company_id", "slip_no", name="uq_franchisee_payin_slips_company_no"),
    )
    op.create_index("idx_fran_payin_company_branch", "franchisee_payin_slips", ["company_id", "franchisee_branch_id"])


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_index("idx_fran_payin_company_branch", table_name="franchisee_payin_slips")
    op.drop_table("franchisee_payin_slips")
    op.drop_index("idx_fran_remit_company_branch", table_name="franchisee_remittances")
    op.drop_table("franchisee_remittances")
