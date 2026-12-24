"""Create customer_price_groups master table, seed defaults, and add price_group_code to customer_policies.

Revision ID: v1613_customer_price_groups_master
Revises: v1612_po_allow_backdated_sysparam
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1613_customer_price_groups_master"
down_revision: str | Sequence[str] | None = "v1612_po_allow_backdated_sysparam"
branch_labels: str | Sequence[str] | None = None
depends_on = None

_SEED_PRICE_GROUPS = [
    {
        "id": "cpg-cpp",
        "uuid": "b2200001-0001-4000-8000-000000000001",
        "code": "CPP",
        "description": "Platinum Privilege",
        "payment_terms": "PT",
        "credit_days": 60,
        "credit_limit": 500000.00,
        "dest_tax_type": "Local",
        "is_factor_by_class": True,
        "allow_credit_invoice": True,
        "allow_cash_invoice": True,
        "tax_exclusive_invoice": False,
        "is_tax_inclusive": True,
        "allow_misc_issue": False,
    },
    {
        "id": "cpg-ti",
        "uuid": "b2200001-0001-4000-8000-000000000002",
        "code": "TI",
        "description": "Tech Infotech Ltd",
        "payment_terms": "Net 30",
        "credit_days": 30,
        "credit_limit": 250000.00,
        "dest_tax_type": "Local",
        "is_factor_by_class": False,
        "allow_credit_invoice": True,
        "allow_cash_invoice": True,
        "tax_exclusive_invoice": False,
        "is_tax_inclusive": True,
        "allow_misc_issue": False,
    },
    {
        "id": "cpg-vip",
        "uuid": "b2200001-0001-4000-8000-000000000003",
        "code": "VIP",
        "description": "Platinum Retail",
        "payment_terms": "Immediate",
        "credit_days": 0,
        "credit_limit": 50000.00,
        "dest_tax_type": "Local",
        "is_factor_by_class": False,
        "allow_credit_invoice": True,
        "allow_cash_invoice": True,
        "tax_exclusive_invoice": False,
        "is_tax_inclusive": True,
        "allow_misc_issue": False,
    },
    {
        "id": "cpg-corp",
        "uuid": "b2200001-0001-4000-8000-000000000004",
        "code": "CORP",
        "description": "Standard Corporate",
        "payment_terms": "Net 45",
        "credit_days": 45,
        "credit_limit": 1000000.00,
        "dest_tax_type": "Interstate",
        "is_factor_by_class": True,
        "allow_credit_invoice": True,
        "allow_cash_invoice": True,
        "tax_exclusive_invoice": True,
        "is_tax_inclusive": False,
        "allow_misc_issue": True,
    },
    {
        "id": "cpg-retail",
        "uuid": "b2200001-0001-4000-8000-000000000005",
        "code": "RETAIL",
        "description": "Walk-In Standard",
        "payment_terms": "Immediate",
        "credit_days": 0,
        "credit_limit": 0.00,
        "dest_tax_type": "Local",
        "is_factor_by_class": False,
        "allow_credit_invoice": False,
        "allow_cash_invoice": True,
        "tax_exclusive_invoice": False,
        "is_tax_inclusive": True,
        "allow_misc_issue": False,
    },
]


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "customer_price_groups" not in tables:
        op.create_table(
            "customer_price_groups",
            sa.Column("id", sa.String(length=50), primary_key=True),
            sa.Column("uuid", sa.String(length=50), nullable=False),
            sa.Column("company_id", sa.String(length=50), nullable=True),
            sa.Column("branch_id", sa.String(length=50), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("modified_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_by", sa.String(length=50), nullable=True),
            sa.Column("updated_by", sa.String(length=50), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(length=50), nullable=True),
            sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("code", sa.String(length=20), nullable=False),
            sa.Column("description", sa.String(length=120), nullable=False),
            sa.Column("payment_terms", sa.String(length=50), nullable=False, server_default="PT"),
            sa.Column("credit_days", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("credit_limit", sa.Numeric(15, 2), nullable=False, server_default="0.00"),
            sa.Column("dest_tax_type", sa.String(length=50), nullable=False, server_default="Local"),
            sa.Column("is_factor_by_class", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("allow_credit_invoice", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("allow_cash_invoice", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("tax_exclusive_invoice", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("is_tax_inclusive", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("allow_misc_issue", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="Active"),
        )
        op.create_index("ix_customer_price_groups_code", "customer_price_groups", ["code"])
        op.execute(
            sa.text(
                "CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_price_groups_company_code_active "
                "ON customer_price_groups (company_id, code) WHERE is_deleted = false"
            )
        )

    if "customer_policies" in tables:
        policy_cols = {c["name"] for c in inspector.get_columns("customer_policies")}
        if "price_group_code" not in policy_cols:
            op.add_column("customer_policies", sa.Column("price_group_code", sa.String(length=50), nullable=True))
            op.create_index("ix_customer_policies_price_group_code", "customer_policies", ["price_group_code"])

    for pg in _SEED_PRICE_GROUPS:
        op.execute(
            sa.text(
                """
                INSERT INTO customer_price_groups (
                    id, uuid, company_id, branch_id, created_at, modified_at,
                    is_active, is_deleted, version, code, description, payment_terms,
                    credit_days, credit_limit, dest_tax_type, is_factor_by_class,
                    allow_credit_invoice, allow_cash_invoice, tax_exclusive_invoice,
                    is_tax_inclusive, allow_misc_issue, status
                )
                SELECT
                    :id, :uuid, NULL, NULL, NOW(), NOW(),
                    TRUE, FALSE, 1, :code, :description, :payment_terms,
                    :credit_days, :credit_limit, :dest_tax_type, :is_factor_by_class,
                    :allow_credit_invoice, :allow_cash_invoice, :tax_exclusive_invoice,
                    :is_tax_inclusive, :allow_misc_issue, 'Active'
                WHERE NOT EXISTS (
                    SELECT 1 FROM customer_price_groups
                    WHERE code = :code AND company_id IS NULL AND is_deleted = FALSE
                )
                """
            ).bindparams(**pg)
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "customer_policies" in tables:
        policy_cols = {c["name"] for c in inspector.get_columns("customer_policies")}
        if "price_group_code" in policy_cols:
            op.drop_index("ix_customer_policies_price_group_code", table_name="customer_policies")
            op.drop_column("customer_policies", "price_group_code")
    if "customer_price_groups" in tables:
        op.execute(sa.text("DROP INDEX IF EXISTS uq_customer_price_groups_company_code_active"))
        op.drop_index("ix_customer_price_groups_code", table_name="customer_price_groups")
        op.drop_table("customer_price_groups")
