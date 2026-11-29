"""Persist provisional article details on purchase order lines.

Revision ID: v1603
Revises: v1602
# @migration_target('tenant')
"""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "v1603"
down_revision = "v1602"
branch_labels = None
depends_on = None


_LINE_COLUMNS = (
    ("is_new_article", sa.Column("is_new_article", sa.Boolean(), nullable=False, server_default=sa.text("false"))),
    ("provisional_article_no", sa.Column("provisional_article_no", sa.String(100), nullable=True)),
    ("provisional_category", sa.Column("provisional_category", sa.String(100), nullable=True)),
    ("provisional_brand", sa.Column("provisional_brand", sa.String(100), nullable=True)),
    ("provisional_color", sa.Column("provisional_color", sa.String(50), nullable=True)),
    ("provisional_size", sa.Column("provisional_size", sa.String(50), nullable=True)),
    ("provisional_hsn_code", sa.Column("provisional_hsn_code", sa.String(15), nullable=True)),
    ("provisional_mrp", sa.Column("provisional_mrp", sa.Numeric(15, 2), nullable=True)),
    ("provisional_uom", sa.Column("provisional_uom", sa.String(50), nullable=True)),
    (
        "provisional_specs",
        sa.Column(
            "provisional_specs",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    ),
)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "purchase_order_items" not in inspector.get_table_names():
        return

    columns = {column["name"]: column for column in inspector.get_columns("purchase_order_items")}
    if "product_id" in columns and not columns["product_id"]["nullable"]:
        op.alter_column(
            "purchase_order_items",
            "product_id",
            existing_type=columns["product_id"]["type"],
            nullable=True,
        )

    for name, column in _LINE_COLUMNS:
        if name not in columns:
            op.add_column("purchase_order_items", column)

    indexes = {index["name"] for index in sa.inspect(bind).get_indexes("purchase_order_items")}
    if "ix_purchase_order_items_provisional_article_no" not in indexes:
        op.create_index(
            "ix_purchase_order_items_provisional_article_no",
            "purchase_order_items",
            ["provisional_article_no"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "purchase_order_items" not in inspector.get_table_names():
        return

    null_product_lines = bind.execute(
        sa.text("SELECT 1 FROM purchase_order_items WHERE product_id IS NULL LIMIT 1")
    ).first()
    if null_product_lines:
        raise RuntimeError(
            "Cannot downgrade v1603 while provisional PO lines without a Product remain."
        )

    indexes = {index["name"] for index in inspector.get_indexes("purchase_order_items")}
    if "ix_purchase_order_items_provisional_article_no" in indexes:
        op.drop_index("ix_purchase_order_items_provisional_article_no", table_name="purchase_order_items")

    columns = {column["name"] for column in inspector.get_columns("purchase_order_items")}
    for name, _ in reversed(_LINE_COLUMNS):
        if name in columns:
            op.drop_column("purchase_order_items", name)

    product_column = next(
        (column for column in inspector.get_columns("purchase_order_items") if column["name"] == "product_id"),
        None,
    )
    if product_column and product_column["nullable"]:
        op.alter_column(
            "purchase_order_items",
            "product_id",
            existing_type=product_column["type"],
            nullable=False,
        )
