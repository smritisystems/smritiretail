"""Add receipt-level PSV grouping, line snapshots, and retry idempotency.

Revision ID: v1605
Revises: v1604
# @migration_target('tenant')
"""

import sqlalchemy as sa

from alembic import op

revision = "v1605"
down_revision = "v1604"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "psv_receipts",
        sa.Column("receipt_id", sa.String(50), primary_key=True),
        sa.Column("receipt_number", sa.String(50), nullable=False),
        sa.Column(
            "company_id",
            sa.String(50),
            sa.ForeignKey("companies.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "invoice_id",
            sa.String(50),
            sa.ForeignKey("sales_invoices.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("psv_party_id", sa.String(50), nullable=False),
        sa.Column("invoice_no", sa.String(50), nullable=False),
        sa.Column("party_name_snapshot", sa.String(255), nullable=False),
        sa.Column("client_idempotency_key", sa.String(100), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(30), nullable=False),
        sa.Column("receipt_reference", sa.String(100), nullable=True),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column("submitted_by", sa.String(50), nullable=False),
        sa.Column("reviewed_by", sa.String(50), nullable=True),
        sa.Column("review_remarks", sa.Text(), nullable=True),
        sa.Column(
            "revision_of_receipt_id",
            sa.String(50),
            sa.ForeignKey("psv_receipts.receipt_id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("company_id", "receipt_number", name="uq_psv_receipts_company_number"),
        sa.UniqueConstraint(
            "company_id",
            "client_idempotency_key",
            name="uq_psv_receipts_company_idempotency",
        ),
    )
    op.create_index("ix_psv_receipts_company_id", "psv_receipts", ["company_id"])
    op.create_index("ix_psv_receipts_invoice_id", "psv_receipts", ["invoice_id"])
    op.create_index("ix_psv_receipts_psv_party_id", "psv_receipts", ["psv_party_id"])
    op.create_index("ix_psv_receipts_status", "psv_receipts", ["status"])
    op.create_index(
        "ix_psv_receipts_revision_of_receipt_id",
        "psv_receipts",
        ["revision_of_receipt_id"],
    )
    op.create_index(
        "idx_psv_receipts_company_status_date",
        "psv_receipts",
        ["company_id", "status", "submitted_at"],
    )

    op.create_table(
        "psv_receipt_lines",
        sa.Column("receipt_line_id", sa.String(50), primary_key=True),
        sa.Column(
            "receipt_id",
            sa.String(50),
            sa.ForeignKey("psv_receipts.receipt_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("invoice_line_id", sa.String(50), nullable=False),
        sa.Column("sku", sa.String(100), nullable=False),
        sa.Column("product_name", sa.String(255), nullable=False),
        sa.Column("style_code", sa.String(100), nullable=True),
        sa.Column("color", sa.String(100), nullable=True),
        sa.Column("size", sa.String(100), nullable=True),
        sa.Column("expected_qty", sa.Numeric(12, 4), nullable=False),
        sa.Column("good_qty", sa.Numeric(12, 4), nullable=False),
        sa.Column("damaged_qty", sa.Numeric(12, 4), nullable=False),
        sa.Column("damaged_reason", sa.Text(), nullable=True),
        sa.Column("scanned_barcode_counts", sa.JSON(), nullable=False),
        sa.Column("prefilled_barcode_counts", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint(
            "receipt_id",
            "invoice_line_id",
            name="uq_psv_receipt_lines_receipt_invoice_line",
        ),
    )
    op.create_index("ix_psv_receipt_lines_receipt_id", "psv_receipt_lines", ["receipt_id"])
    op.create_index(
        "idx_psv_receipt_lines_invoice_line",
        "psv_receipt_lines",
        ["invoice_line_id"],
    )

    op.add_column(
        "psv_stock_events",
        sa.Column(
            "receipt_id",
            sa.String(50),
            sa.ForeignKey("psv_receipts.receipt_id", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.create_index("ix_psv_stock_events_receipt_id", "psv_stock_events", ["receipt_id"])


def downgrade() -> None:
    op.drop_index("ix_psv_stock_events_receipt_id", table_name="psv_stock_events")
    op.drop_column("psv_stock_events", "receipt_id")
    op.drop_index("idx_psv_receipt_lines_invoice_line", table_name="psv_receipt_lines")
    op.drop_index("ix_psv_receipt_lines_receipt_id", table_name="psv_receipt_lines")
    op.drop_table("psv_receipt_lines")
    op.drop_index("idx_psv_receipts_company_status_date", table_name="psv_receipts")
    op.drop_index("ix_psv_receipts_revision_of_receipt_id", table_name="psv_receipts")
    op.drop_index("ix_psv_receipts_status", table_name="psv_receipts")
    op.drop_index("ix_psv_receipts_psv_party_id", table_name="psv_receipts")
    op.drop_index("ix_psv_receipts_invoice_id", table_name="psv_receipts")
    op.drop_index("ix_psv_receipts_company_id", table_name="psv_receipts")
    op.drop_table("psv_receipts")
