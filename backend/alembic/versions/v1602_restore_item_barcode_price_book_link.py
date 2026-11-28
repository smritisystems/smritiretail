"""Restore item barcode price-book entry link.

Revision ID: v1602
Revises: v1601
# @migration_target('tenant')
"""

from alembic import op
import sqlalchemy as sa


revision = "v1602"
down_revision = "v1601_restore_tenant_customer_columns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "items" in tables:
        item_columns = {column["name"] for column in inspector.get_columns("items")}
        for name, column in (
            ("gender", sa.Column("gender", sa.String(30), nullable=True)),
            ("purchase_class", sa.Column("purchase_class", sa.String(100), nullable=True)),
            ("product_type", sa.Column("product_type", sa.String(100), nullable=True)),
            ("design_attribute", sa.Column("design_attribute", sa.String(100), nullable=True)),
            ("heel_type", sa.Column("heel_type", sa.String(100), nullable=True)),
            ("outsole_material", sa.Column("outsole_material", sa.String(100), nullable=True)),
            ("collection_type", sa.Column("collection_type", sa.String(100), nullable=True)),
            ("upper_material", sa.Column("upper_material", sa.String(100), nullable=True)),
        ):
            if name not in item_columns:
                op.add_column("items", column)
        inspector = sa.inspect(bind)
        tables = set(inspector.get_table_names())
    if "product_batch_stocks" in tables:
        batch_columns = {column["name"] for column in inspector.get_columns("product_batch_stocks")}
        if "variant_id" not in batch_columns:
            op.add_column("product_batch_stocks", sa.Column("variant_id", sa.String(50), nullable=True))
    if "item_barcodes" not in tables:
        op.create_table(
            "item_barcodes",
            sa.Column("id", sa.String(length=50), primary_key=True),
            sa.Column("uuid", sa.String(length=36), nullable=True),
            sa.Column("company_id", sa.String(length=50), nullable=False),
            sa.Column("branch_id", sa.String(length=50), nullable=True),
            sa.Column("item_id", sa.String(length=50), nullable=True),
            sa.Column("variant_id", sa.String(length=50), nullable=True),
            sa.Column("price_book_entry_id", sa.String(length=50), nullable=True),
            sa.Column("barcode", sa.String(length=100), nullable=False),
            sa.Column("barcode_normalized", sa.String(length=100), nullable=True),
            sa.Column("barcode_type", sa.String(length=30), nullable=False, server_default="EAN13"),
            sa.Column("barcode_purpose", sa.String(length=20), nullable=False, server_default="RETAIL"),
            sa.Column("encoding_standard", sa.String(length=20), nullable=False, server_default="NONE"),
            sa.Column("is_primary", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("is_tax_inclusive", sa.Boolean(), nullable=True),
            sa.Column("least_saleable_qty", sa.Numeric(10, 4), nullable=True),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="ASSIGNED"),
            sa.Column("source", sa.String(length=30), nullable=False, server_default="MANUAL"),
            sa.Column("source_reference", sa.String(length=100), nullable=True),
            sa.Column("assigned_at", sa.Date(), nullable=True),
            sa.Column("assigned_by", sa.String(length=100), nullable=True),
            sa.Column("retired_at", sa.Date(), nullable=True),
            sa.Column("retirement_reason", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("modified_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_by", sa.String(length=100), nullable=True),
            sa.Column("updated_by", sa.String(length=100), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
            sa.Column("is_deleted", sa.Boolean(), nullable=False, server_default=sa.text("false")),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("deleted_by", sa.String(length=100), nullable=True),
            sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        )
        bind.execute(sa.text(
            'CREATE UNIQUE INDEX IF NOT EXISTS uq_barcodes_company_barcode '
            'ON item_barcodes(company_id, barcode)'
        ))
        inspector = sa.inspect(bind)
        tables = set(inspector.get_table_names())
    if "item_barcodes" not in tables:
        return

    columns = {column["name"] for column in inspector.get_columns("item_barcodes")}
    if "price_book_entry_id" not in columns:
        op.add_column(
            "item_barcodes",
            sa.Column("price_book_entry_id", sa.String(length=50), nullable=True),
        )
        inspector = sa.inspect(bind)

    indexes = {index["name"] for index in inspector.get_indexes("item_barcodes")}
    if "ix_item_barcodes_price_book_entry_id" not in indexes:
        op.create_index(
            "ix_item_barcodes_price_book_entry_id",
            "item_barcodes",
            ["price_book_entry_id"],
            unique=False,
        )

    constraints = {constraint["name"] for constraint in inspector.get_foreign_keys("item_barcodes")}
    if (
        "fk_item_barcodes_price_book_entry" not in constraints
        and "price_book_entries" in tables
    ):
        op.create_foreign_key(
            "fk_item_barcodes_price_book_entry",
            "item_barcodes",
            "price_book_entries",
            ["price_book_entry_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "item_barcodes" not in tables:
        return

    constraints = {constraint["name"] for constraint in inspector.get_foreign_keys("item_barcodes")}
    if "fk_item_barcodes_price_book_entry" in constraints:
        # UMGP:DESTRUCTIVE_APPROVED
        op.drop_constraint(
            "fk_item_barcodes_price_book_entry",
            "item_barcodes",
            type_="foreignkey",
        )

    indexes = {index["name"] for index in inspector.get_indexes("item_barcodes")}
    if "ix_item_barcodes_price_book_entry_id" in indexes:
        # UMGP:DESTRUCTIVE_APPROVED
        op.drop_index(
            "ix_item_barcodes_price_book_entry_id",
            table_name="item_barcodes",
        )

    columns = {column["name"] for column in inspector.get_columns("item_barcodes")}
    if "price_book_entry_id" in columns:
        # UMGP:DESTRUCTIVE_APPROVED
        op.drop_column("item_barcodes", "price_book_entry_id")
