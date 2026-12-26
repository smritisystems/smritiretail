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
Classification: Control Plane Migration — Complete Legacy Rebrand to SMRITI Retail OS (SMRT)

Revision ID: v1632_control_rebrand_shoper_to_smrt
Revises: v1609_system_parameters_menu_control_scope
# @migration_target('control')
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1632_control_rebrand_shoper_to_smrt"
down_revision: str | Sequence[str] | None = "v1609_system_parameters_menu_control_scope"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)

    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())

    if "system_parameters" in tables:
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
                                                    REGEXP_REPLACE(
                                                        val_text, 'C:\\Shoper72\\', 'C:\\SmrtRetailOS\\', 'gi'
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


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)
