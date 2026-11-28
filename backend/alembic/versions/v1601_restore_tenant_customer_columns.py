"""Restore tenant customer fields missing from cloned control-plane schemas.

Revision ID: v1601_restore_tenant_customer_columns
Revises: v1599_flag_legacy_gst_12_items_for_review
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1601_restore_tenant_customer_columns"
down_revision: str | Sequence[str] | None = "v1599_flag_legacy_gst_12_items_for_review"
branch_labels: str | Sequence[str] | None = ("tenant",)
depends_on = None


CUSTOMER_COLUMNS = (
    sa.Column("religion", sa.String(50), nullable=True),
    sa.Column("ethnicity", sa.String(50), nullable=True),
    sa.Column("age_group", sa.String(30), nullable=True),
    sa.Column("profession", sa.String(100), nullable=True),
    sa.Column("customer_type", sa.String(30), nullable=True),
    sa.Column("profile_notes", sa.Text(), nullable=True),
    sa.Column("company_code", sa.String(50), nullable=True),
    sa.Column("environment", sa.String(30), nullable=True),
    sa.Column("flat_file_format", sa.String(50), nullable=True),
    sa.Column("delimiter", sa.String(10), nullable=True),
    sa.Column("buying_factor", sa.Numeric(10, 4), nullable=True),
    sa.Column("selling_factor", sa.Numeric(10, 4), nullable=True),
    sa.Column("is_dependant", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    sa.Column("gender", sa.String(20), nullable=True),
    sa.Column("date_of_birth", sa.Date(), nullable=True),
    sa.Column("is_married", sa.Boolean(), nullable=True),
    sa.Column("wedding_anniversary", sa.Date(), nullable=True),
    sa.Column("lst_number", sa.String(50), nullable=True),
    sa.Column("lst_date", sa.Date(), nullable=True),
    sa.Column("cst_number", sa.String(50), nullable=True),
    sa.Column("cst_date", sa.Date(), nullable=True),
    sa.Column("pan_number", sa.String(10), nullable=True),
    sa.Column("is_pre_sale_form_applicable", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    sa.Column("pre_sale_form_name", sa.String(100), nullable=True),
    sa.Column("is_post_sale_form_applicable", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    sa.Column("post_sale_form_name", sa.String(100), nullable=True),
)


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    inspector = sa.inspect(op.get_bind())
    if "customers" not in inspector.get_table_names():
        return

    existing_columns = {column["name"] for column in inspector.get_columns("customers")}
    for column in CUSTOMER_COLUMNS:
        if column.name not in existing_columns:
            op.add_column("customers", column)


def downgrade() -> None:
    raise RuntimeError(
        "Revision v1601 is a forward-only tenant schema repair. "
        "Restore a verified database backup instead of dropping customer fields."
    )
