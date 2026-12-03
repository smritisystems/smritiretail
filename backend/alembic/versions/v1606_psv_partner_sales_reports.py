"""Add staged partner sales reports to PSV.

Revision ID: v1606
Revises: v1605
# @migration_target('tenant')
"""

import sqlalchemy as sa

from alembic import op

revision = "v1606"
down_revision = "v1605"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "psv_partner_sales_reports",
        sa.Column("report_id", sa.String(50), primary_key=True),
        sa.Column(
            "company_id",
            sa.String(50),
            sa.ForeignKey("companies.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "psv_party_id",
            sa.String(50),
            sa.ForeignKey("psv_parties.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("party_name_snapshot", sa.String(255), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("report_fingerprint", sa.String(64), nullable=False),
        sa.Column("revision_no", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "revision_of_report_id",
            sa.String(50),
            sa.ForeignKey("psv_partner_sales_reports.report_id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("status", sa.String(30), nullable=False, server_default="AWAITING_APPROVAL"),
        sa.Column("submitted_by", sa.String(50), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_by", sa.String(50), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_remarks", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            "company_id",
            "psv_party_id",
            "report_fingerprint",
            name="uq_psv_sales_reports_company_party_fingerprint",
        ),
        sa.UniqueConstraint(
            "company_id",
            "psv_party_id",
            "period_start",
            "period_end",
            "revision_no",
            name="uq_psv_sales_reports_company_party_period_revision",
        ),
    )
    op.create_index("ix_psv_partner_sales_reports_company_id", "psv_partner_sales_reports", ["company_id"])
    op.create_index("ix_psv_partner_sales_reports_psv_party_id", "psv_partner_sales_reports", ["psv_party_id"])
    op.create_index("ix_psv_partner_sales_reports_status", "psv_partner_sales_reports", ["status"])
    op.create_index(
        "ix_psv_partner_sales_reports_revision_of_report_id",
        "psv_partner_sales_reports",
        ["revision_of_report_id"],
    )
    op.create_index(
        "idx_psv_sales_reports_company_status_date",
        "psv_partner_sales_reports",
        ["company_id", "status", "submitted_at"],
    )

    op.create_table(
        "psv_partner_sales_report_lines",
        sa.Column("line_id", sa.String(50), primary_key=True),
        sa.Column(
            "report_id",
            sa.String(50),
            sa.ForeignKey("psv_partner_sales_reports.report_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("barcode", sa.String(100), nullable=False),
        sa.Column("sku", sa.String(100), nullable=False),
        sa.Column("product_id", sa.String(50), sa.ForeignKey("products.id", ondelete="SET NULL"), nullable=True),
        sa.Column("product_name_snapshot", sa.String(255), nullable=False),
        sa.Column("quantity", sa.Numeric(12, 4), nullable=False),
        sa.Column("reported_sales_amount", sa.Numeric(15, 2), nullable=False),
        sa.Column("source_row_count", sa.Integer(), nullable=False, server_default="1"),
        sa.UniqueConstraint("report_id", "barcode", name="uq_psv_sales_report_lines_barcode"),
    )
    op.create_index(
        "ix_psv_partner_sales_report_lines_report_id",
        "psv_partner_sales_report_lines",
        ["report_id"],
    )
    op.create_index(
        "ix_psv_partner_sales_report_lines_product_id",
        "psv_partner_sales_report_lines",
        ["product_id"],
    )
    op.create_index("idx_psv_sales_report_lines_sku", "psv_partner_sales_report_lines", ["sku"])


def downgrade() -> None:
    op.drop_index("idx_psv_sales_report_lines_sku", table_name="psv_partner_sales_report_lines")
    op.drop_index("ix_psv_partner_sales_report_lines_product_id", table_name="psv_partner_sales_report_lines")
    op.drop_index("ix_psv_partner_sales_report_lines_report_id", table_name="psv_partner_sales_report_lines")
    op.drop_table("psv_partner_sales_report_lines")
    op.drop_index("idx_psv_sales_reports_company_status_date", table_name="psv_partner_sales_reports")
    op.drop_index("ix_psv_partner_sales_reports_revision_of_report_id", table_name="psv_partner_sales_reports")
    op.drop_index("ix_psv_partner_sales_reports_status", table_name="psv_partner_sales_reports")
    op.drop_index("ix_psv_partner_sales_reports_psv_party_id", table_name="psv_partner_sales_reports")
    op.drop_index("ix_psv_partner_sales_reports_company_id", table_name="psv_partner_sales_reports")
    op.drop_table("psv_partner_sales_reports")
