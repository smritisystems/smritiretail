"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Alembic Tenant Migration — Unreferenced Blind Returns & Credit Note Ledger

Revision ID: v1627_blind_returns_and_credit_notes
Revises: v1626_cost_mask_cipher_and_pos_params
# @migration_target('tenant')
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1627_blind_returns_and_credit_notes"
down_revision: str | Sequence[str] | None = "v1626_cost_mask_cipher_and_pos_params"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    # 1. Extend sales_returns for unreferenced (blind) returns and exchange bill links
    op.alter_column(
        "sales_returns",
        "original_invoice_id",
        existing_type=sa.String(50),
        nullable=True,
    )
    op.add_column(
        "sales_returns",
        sa.Column(
            "return_reference_type",
            sa.String(30),
            nullable=False,
            server_default="WITH_REFERENCE",
        ),
    )
    op.add_column(
        "sales_returns",
        sa.Column(
            "exchange_invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "sales_returns",
        sa.Column("reason_code", sa.String(50), nullable=True),
    )
    op.create_check_constraint(
        "ck_sales_returns_reference_type",
        "sales_returns",
        "return_reference_type IN ('WITH_REFERENCE', 'WITHOUT_REFERENCE')",
    )
    op.create_index(
        "idx_sales_returns_exchange_inv",
        "sales_returns",
        ["exchange_invoice_id"],
    )

    # 2. Extend sales_return_items for return reason codes, stock condition, and staff clawback attribution
    op.add_column(
        "sales_return_items",
        sa.Column("reason_code", sa.String(50), nullable=True),
    )
    op.add_column(
        "sales_return_items",
        sa.Column(
            "condition",
            sa.String(20),
            nullable=False,
            server_default="GOOD",
        ),
    )
    op.add_column(
        "sales_return_items",
        sa.Column("salesperson_id", sa.String(50), nullable=True),
    )
    op.create_check_constraint(
        "ck_sales_return_items_condition",
        "sales_return_items",
        "condition IN ('GOOD', 'DEFECTIVE', 'DAMAGED')",
    )

    # 3. Create canonical credit_notes ledger table
    op.create_table(
        "credit_notes",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column(
            "uuid",
            sa.String(36),
            nullable=False,
            unique=True,
            server_default=text("gen_random_uuid()::text"),
        ),
        sa.Column(
            "company_id",
            sa.String(50),
            sa.ForeignKey("companies.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "branch_id",
            sa.String(50),
            sa.ForeignKey("branches.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("credit_note_no", sa.String(100), nullable=False),
        sa.Column(
            "sales_return_id",
            sa.String(50),
            sa.ForeignKey("sales_returns.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "customer_id",
            sa.String(50),
            sa.ForeignKey("customers.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "exchange_invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("issued_amount", sa.Numeric(15, 2), nullable=False),
        sa.Column(
            "redeemed_amount",
            sa.Numeric(15, 2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column("remaining_balance", sa.Numeric(15, 2), nullable=False),
        sa.Column(
            "status",
            sa.String(25),
            nullable=False,
            server_default="OPEN",
        ),
        sa.Column(
            "reuse_allowed",
            sa.Boolean(),
            nullable=False,
            server_default=text("true"),
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=text("now()"),
        ),
        sa.Column(
            "modified_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=text("now()"),
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=text("true"),
        ),
        sa.Column(
            "is_deleted",
            sa.Boolean(),
            nullable=False,
            server_default=text("false"),
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
        sa.UniqueConstraint("company_id", "credit_note_no", name="uq_credit_notes_company_no"),
        sa.CheckConstraint(
            "issued_amount >= 0 AND redeemed_amount >= 0 AND remaining_balance >= 0",
            name="ck_credit_notes_non_negative",
        ),
        sa.CheckConstraint(
            "redeemed_amount + remaining_balance = issued_amount",
            name="ck_credit_notes_balance_equation",
        ),
        sa.CheckConstraint(
            "status IN ('OPEN', 'PARTIALLY_USED', 'REDEEMED', 'EXPIRED', 'VOID')",
            name="ck_credit_notes_status",
        ),
    )
    op.create_index("idx_credit_notes_company", "credit_notes", ["company_id"])
    op.create_index("idx_credit_notes_return", "credit_notes", ["sales_return_id"])
    op.create_index("idx_credit_notes_customer", "credit_notes", ["customer_id"])
    op.create_index("idx_credit_notes_no", "credit_notes", ["credit_note_no"])

    # 4. Seed Sales Return Store Policy Parameters
    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_boolean, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'SP-GLOBAL-AllowRateAlterationWOR-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'AllowRateAlterationWOR',
                'SMRITI.BILLING.RETURN.ALLOW_RATE_ALTERATION_WOR',
                '11. Billing',
                'Billing',
                'Allow cashier or supervisor to alter the unit refund rate on unreferenced (without bill) sales returns.',
                'Boolean',
                'Variable',
                'COMMON',
                FALSE,
                'GLOBAL',
                FALSE,
                911,
                'false',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_boolean = COALESCE(system_parameters.val_boolean, EXCLUDED.val_boolean),
                modified_at = NOW();
            """
        )
    )

    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_boolean, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'SP-GLOBAL-ApplyLSQForReturnWOR-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'ApplyLSQForReturnWOR',
                'SMRITI.BILLING.RETURN.APPLY_LSQ_FOR_RETURN_WOR',
                '11. Billing',
                'Billing',
                'Automatically apply the catalog lowest selling rate and promo guard when valuing unreferenced returns.',
                'Boolean',
                'Variable',
                'COMMON',
                TRUE,
                'GLOBAL',
                FALSE,
                912,
                'true',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_boolean = COALESCE(system_parameters.val_boolean, EXCLUDED.val_boolean),
                modified_at = NOW();
            """
        )
    )

    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_decimal, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'SP-GLOBAL-MinValForCreditNote-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'MinValForCreditNote',
                'SMRITI.BILLING.RETURN.MIN_VAL_FOR_CREDIT_NOTE',
                '11. Billing',
                'Billing',
                'Minimum refund value eligible for issuing a formal redeemable Credit Note before cash settlement is advised.',
                'Decimal',
                'Variable',
                'COMMON',
                100.0000,
                'GLOBAL',
                FALSE,
                913,
                '100.00',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_decimal = COALESCE(system_parameters.val_decimal, EXCLUDED.val_decimal),
                modified_at = NOW();
            """
        )
    )

    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_boolean, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'SP-GLOBAL-ReUseCreditNote-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'ReUseCreditNote',
                'SMRITI.BILLING.RETURN.REUSE_CREDIT_NOTE',
                '11. Billing',
                'Billing',
                'Allow remaining Credit Note balance after partial exchange or billing redemption to stay OPEN for future visits.',
                'Boolean',
                'Variable',
                'COMMON',
                TRUE,
                'GLOBAL',
                FALSE,
                914,
                'true',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_boolean = COALESCE(system_parameters.val_boolean, EXCLUDED.val_boolean),
                modified_at = NOW();
            """
        )
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(
        sa.text(
            "DELETE FROM system_parameters WHERE id IN ("
            "'SP-GLOBAL-AllowRateAlterationWOR-COMMON',"
            "'SP-GLOBAL-ApplyLSQForReturnWOR-COMMON',"
            "'SP-GLOBAL-MinValForCreditNote-COMMON',"
            "'SP-GLOBAL-ReUseCreditNote-COMMON'"
            ")"
        )
    )

    op.drop_index("idx_credit_notes_no", table_name="credit_notes")
    op.drop_index("idx_credit_notes_customer", table_name="credit_notes")
    op.drop_index("idx_credit_notes_return", table_name="credit_notes")
    op.drop_index("idx_credit_notes_company", table_name="credit_notes")
    op.drop_table("credit_notes")

    op.drop_constraint("ck_sales_return_items_condition", "sales_return_items", type_="check")
    op.drop_column("sales_return_items", "salesperson_id")
    op.drop_column("sales_return_items", "condition")
    op.drop_column("sales_return_items", "reason_code")

    op.drop_index("idx_sales_returns_exchange_inv", table_name="sales_returns")
    op.drop_constraint("ck_sales_returns_reference_type", "sales_returns", type_="check")
    op.drop_column("sales_returns", "reason_code")
    op.drop_column("sales_returns", "exchange_invoice_id")
    op.drop_column("sales_returns", "return_reference_type")
    # Note: restoring NOT NULL on original_invoice_id would fail if blind return rows exist,
    # so only clean environments without NULL rows will restore NOT NULL cleanly.
    op.alter_column(
        "sales_returns",
        "original_invoice_id",
        existing_type=sa.String(50),
        nullable=False,
    )
