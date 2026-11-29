"""Add tenant-scoped article creation profiles.

Revision ID: v1604
Revises: v1603
# @migration_target('tenant')
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "v1604"
down_revision = "v1603"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "article_creation_profiles",
        sa.Column("id", sa.String(50), primary_key=True),
        sa.Column("uuid", sa.String(36), nullable=False, unique=True),
        sa.Column("company_id", sa.String(50), sa.ForeignKey("companies.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("branch_id", sa.String(50), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("modified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.String(100), nullable=True),
        sa.Column("updated_by", sa.String(100), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_by", sa.String(100), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("name_key", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("product_name", sa.String(255), nullable=True),
        sa.Column("category", sa.String(100), nullable=True),
        sa.Column("brand", sa.String(100), nullable=True),
        sa.Column("hsn_code", sa.String(15), nullable=True),
        sa.Column("gst_rate", sa.Numeric(5, 2), nullable=True),
        sa.Column("tax_category", sa.String(30), nullable=True),
        sa.Column("uom", sa.String(30), nullable=True),
        sa.Column("size_scale_key", sa.String(80), nullable=True),
        sa.Column("size_values", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("heel_type", sa.String(100), nullable=True),
        sa.Column("upper_material", sa.String(100), nullable=True),
        sa.Column("outsole_material", sa.String(100), nullable=True),
        sa.Column("specifications", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("mrp_markup_percent", sa.Numeric(7, 3), nullable=True),
        sa.Column("mrp_margin_basis", sa.String(30), nullable=False, server_default=sa.text("'markup_on_cost'")),
        sa.Column("mrp_rounding", sa.String(30), nullable=False, server_default=sa.text("'none'")),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.CheckConstraint(
            "gst_rate IS NULL OR (gst_rate >= 0 AND gst_rate <= 100)",
            name="ck_article_creation_profiles_gst_rate",
        ),
        sa.CheckConstraint(
            "mrp_markup_percent IS NULL OR mrp_markup_percent >= 0",
            name="ck_article_creation_profiles_mrp_markup",
        ),
    )
    op.create_index(
        "uq_article_creation_profiles_company_name",
        "article_creation_profiles",
        ["company_id", "name_key"],
        unique=True,
        postgresql_where=sa.text("is_deleted = false"),
    )
    op.create_index(
        "uq_article_creation_profiles_default_company",
        "article_creation_profiles",
        ["company_id"],
        unique=True,
        postgresql_where=sa.text("is_default = true AND is_active = true AND is_deleted = false"),
    )


def downgrade() -> None:
    raise RuntimeError(
        "SMRITI Migration Safety Abort: Cannot downgrade v1604. "
        "Rollback would discard saved article creation profiles. "
        "Restore a verified backup or apply a forward migration instead."
    )
