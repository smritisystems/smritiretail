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
Classification: Tenant Database Migration — Complete Legacy Rebrand to SMRITI Retail OS (SMRT)

Revision ID: v1631_rebrand_legacy_shoper_to_smrt
Revises: v1630_heal_sales_order_items_drift
# @migration_target('tenant')
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1631_rebrand_legacy_shoper_to_smrt"
down_revision: str | Sequence[str] | None = "v1630_heal_sales_order_items_drift"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def _sanitize_system_parameters(bind) -> None:
    tables = set(sa.inspect(bind).get_table_names())
    if "system_parameters" not in tables:
        return

    code_renames = [
        ("SHOPERAppSeg", "SMRTAppSeg", "SMRITI.SETUP.SMRT_APP_SEG"),
        ("SHOPEREnv", "SMRTEnv", "SMRITI.SETUP.SMRT_ENV"),
        ("SHOPERSysDt", "SMRTSysDt", "SMRITI.SETUP.SMRT_SYS_DT"),
        ("SHOPERSysStat", "SMRTSysStat", "SMRITI.SETUP.SMRT_SYS_STAT"),
        ("ShoperImageFilePath", "SmrtImageFilePath", "SMRITI.CATALOG.ITEM.SMRT_IMAGE_FILE_PATH"),
        (
            "PTFileLoadingFromShoperINPath",
            "PTFileLoadingFromSmrtINPath",
            "SMRITI.STOCK.INWARDS.PT_FILE_LOADING_FROM_SMRT_IN_PATH",
        ),
    ]
    for old_code, new_code, new_canon in code_renames:
        bind.execute(
            text(
                """
                UPDATE system_parameters
                SET param_code = :new_code,
                    canonical_code = :new_canon
                WHERE param_code = :old_code
                """
            ),
            {"old_code": old_code, "new_code": new_code, "new_canon": new_canon},
        )
        bind.execute(
            text(
                """
                UPDATE system_parameters sp
                SET id = LEFT(REPLACE(sp.id, :old_code, :new_code), 50)
                WHERE sp.id LIKE '%' || :old_code || '%'
                  AND NOT EXISTS (
                      SELECT 1 FROM system_parameters dup
                      WHERE dup.id = LEFT(REPLACE(sp.id, :old_code, :new_code), 50)
                  )
                """
            ),
            {"old_code": old_code, "new_code": new_code},
        )

    # Clean descriptions, values, and default values across all seeded parameter tiers
    bind.execute(
        text(
            r"""
            UPDATE system_parameters
            SET
                description = REGEXP_REPLACE(
                    REGEXP_REPLACE(
                        REGEXP_REPLACE(
                            REGEXP_REPLACE(
                                REGEXP_REPLACE(
                                    REGEXP_REPLACE(
                                        REGEXP_REPLACE(
                                            description,
                                            '\s*\(Shoper9[^)]*\)',
                                            '',
                                            'gi'
                                        ),
                                        'Shoper-Care',
                                        'SMRITI Support',
                                        'gi'
                                    ),
                                    'Shoper-style',
                                    'SMRITI-standard',
                                    'gi'
                                ),
                                'ShoperDate',
                                'SmrtDate',
                                'gi'
                            ),
                            '\ySHOPER\y',
                            'SMRITI Retail OS',
                            'gi'
                        ),
                        '\yShoper9\y',
                        'SMRITI Retail OS',
                        'gi'
                    ),
                    '\yShoper\y',
                    'SMRITI Retail OS',
                    'gi'
                ),
                val_text = CASE
                    WHEN val_text IS NULL THEN NULL
                    ELSE REGEXP_REPLACE(
                        REGEXP_REPLACE(
                            REGEXP_REPLACE(
                                REGEXP_REPLACE(
                                    REGEXP_REPLACE(
                                        REGEXP_REPLACE(
                                            REGEXP_REPLACE(
                                                REGEXP_REPLACE(val_text, 'C:\\Shoper72\\', 'C:\\SmrtRetailOS\\', 'gi'),
                                                'C:\\Shop723\\', 'C:\\SmrtRetailOS\\', 'gi'
                                            ),
                                            'D:\\SHOPER7\\', 'D:\\SMRT\\', 'gi'
                                        ),
                                        'C:\\shoper7\\', 'C:\\smrt\\', 'gi'
                                    ),
                                    'ShoperControl\.', 'SmrtControl.', 'gi'
                                ),
                                'shoper40col\.', 'smrt40col.', 'gi'
                            ),
                            'shpr_hhh_', 'smrt_hhh_', 'gi'
                        ),
                        'shfm02', 'smfm02', 'gi'
                    )
                END,
                default_value = CASE
                    WHEN default_value IS NULL THEN NULL
                    ELSE REGEXP_REPLACE(
                        REGEXP_REPLACE(
                            REGEXP_REPLACE(
                                REGEXP_REPLACE(
                                    REGEXP_REPLACE(
                                        REGEXP_REPLACE(
                                            REGEXP_REPLACE(
                                                REGEXP_REPLACE(
                                    default_value, 'C:\\Shoper72\\', 'C:\\SmrtRetailOS\\', 'gi'
                                ),
                                                'C:\\Shop723\\', 'C:\\SmrtRetailOS\\', 'gi'
                                            ),
                                            'D:\\SHOPER7\\', 'D:\\SMRT\\', 'gi'
                                        ),
                                        'C:\\shoper7\\', 'C:\\smrt\\', 'gi'
                                    ),
                                    'ShoperControl\.', 'SmrtControl.', 'gi'
                                ),
                                'shoper40col\.', 'smrt40col.', 'gi'
                            ),
                            'shpr_hhh_', 'smrt_hhh_', 'gi'
                        ),
                        'shfm02', 'smfm02', 'gi'
                    )
                END
            WHERE description ~* 'shoper|shop723|shpr'
               OR COALESCE(val_text, '') ~* 'shoper|shop723|shpr'
               OR COALESCE(default_value, '') ~* 'shoper|shop723|shpr'
            """
        )
    )


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    # 1. Rename payment_modes.shoper_pay_mode_type -> smrt_pay_mode_type
    if "payment_modes" in tables:
        pm_cols = {c["name"] for c in insp.get_columns("payment_modes")}
        if "shoper_pay_mode_type" in pm_cols and "smrt_pay_mode_type" not in pm_cols:
            op.alter_column("payment_modes", "shoper_pay_mode_type", new_column_name="smrt_pay_mode_type")
        bind.execute(
            text(
                """
                UPDATE payment_modes
                SET notes = REGEXP_REPLACE(notes, 'Legacy Shoper', 'Legacy SMRITI Retail OS', 'gi')
                WHERE notes ~* 'shoper'
                """
            )
        )

    # 2. Rename chain_node_policies.shoper_comp_code / shoper_environment -> smrt_comp_code / smrt_environment
    if "chain_node_policies" in tables:
        cnp_cols = {c["name"] for c in insp.get_columns("chain_node_policies")}
        if "shoper_comp_code" in cnp_cols and "smrt_comp_code" not in cnp_cols:
            op.alter_column("chain_node_policies", "shoper_comp_code", new_column_name="smrt_comp_code")
        if "shoper_environment" in cnp_cols and "smrt_environment" not in cnp_cols:
            op.alter_column("chain_node_policies", "shoper_environment", new_column_name="smrt_environment")

    # 3. Sanitize system_parameters codes, descriptions, and default file paths
    _sanitize_system_parameters(bind)

    # 4. Rebrand smriti_identity_alias.source_system = 'SHOPER9' -> 'SMRT_LEGACY'
    if "smriti_identity_alias" in tables:
        bind.execute(
            text(
                """
                UPDATE smriti_identity_alias
                SET source_system = 'SMRT_LEGACY'
                WHERE source_system = 'SHOPER9'
                """
            )
        )

    # 5. Rebrand saved F9 dashboard category if any
    if "dashboards" in tables:
        bind.execute(
            text(
                """
                UPDATE dashboards
                SET category = 'SMRITI_F9_DASHBOARD'
                WHERE category = 'SHOPER_F9_DASHBOARD'
                """
            )
        )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())

    if "chain_node_policies" in tables:
        cnp_cols = {c["name"] for c in insp.get_columns("chain_node_policies")}
        if "smrt_comp_code" in cnp_cols and "shoper_comp_code" not in cnp_cols:
            op.alter_column("chain_node_policies", "smrt_comp_code", new_column_name="shoper_comp_code")
        if "smrt_environment" in cnp_cols and "shoper_environment" not in cnp_cols:
            op.alter_column("chain_node_policies", "smrt_environment", new_column_name="shoper_environment")

    if "payment_modes" in tables:
        pm_cols = {c["name"] for c in insp.get_columns("payment_modes")}
        if "smrt_pay_mode_type" in pm_cols and "shoper_pay_mode_type" not in pm_cols:
            op.alter_column("payment_modes", "smrt_pay_mode_type", new_column_name="shoper_pay_mode_type")
