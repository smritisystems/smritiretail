import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import validate_version_ssot as version_ssot


class VersionSsoTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        root = Path(self.temp_dir.name)
        self.package_json = root / "package.json"
        self.package_lock = root / "package-lock.json"
        self.config_py = root / "config.py"
        self.frontend_version = root / "version.ts"
        self.changelog = root / "CHANGELOG.md"

        self.package_json.write_text(
            json.dumps({"name": "sample", "version": "1.2.2"}, indent=2) + "\n",
            encoding="utf-8",
        )
        self.package_lock.write_text(
            json.dumps(
                {
                    "name": "sample",
                    "version": "1.2.2",
                    "lockfileVersion": 3,
                    "packages": {"": {"name": "sample", "version": "1.2.2"}},
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
        self.config_py.write_text('VERSION: str = "1.2.2"\n', encoding="utf-8")
        self.frontend_version.write_text(
            'export const APP_VERSION = "1.2.2";\n'
            'export const ENTERPRISE_BILLING_SUITE_VERSION = "1.2.2";\n',
            encoding="utf-8",
        )
        self.changelog.write_text(
            "<!-- internal notes -->\n## [1.2.3] - 2026-01-01\n",
            encoding="utf-8",
        )

        self.paths = patch.multiple(
            version_ssot,
            PACKAGE_JSON_PATH=self.package_json,
            PACKAGE_LOCK_PATH=self.package_lock,
            CONFIG_PY_PATH=self.config_py,
            FRONTEND_VERSION_PATH=self.frontend_version,
            CHANGELOG_PATH=self.changelog,
        )
        self.paths.start()
        self.addCleanup(self.paths.stop)
        self.addCleanup(self.temp_dir.cleanup)

    def test_sync_updates_every_version_anchor(self) -> None:
        version_ssot.synchronize_version_files("1.2.3")

        self.assertEqual(version_ssot.get_package_json_version(), "1.2.3")
        self.assertEqual(version_ssot.get_package_lock_top_level_version(), "1.2.3")
        self.assertEqual(version_ssot.get_package_lock_version(), "1.2.3")
        self.assertEqual(version_ssot.get_config_py_version(), "1.2.3")
        self.assertEqual(version_ssot.get_frontend_version(), "1.2.3")
        self.assertEqual(version_ssot.get_changelog_version(), "1.2.3")
        self.assertEqual(version_ssot.collect_mismatches(), [])

    def test_release_bump_updates_metadata_and_adds_visible_changelog_entry(self) -> None:
        version = version_ssot.bump_release_version("patch", "Release notes here.")

        self.assertEqual(version, "1.2.4")
        self.assertTrue(
            self.changelog.read_text(encoding="utf-8").startswith(
                "## [1.2.4] - "
            )
        )
        self.assertEqual(version_ssot.get_changelog_version(), "1.2.4")
        self.assertEqual(version_ssot.collect_mismatches(), [])
        self.assertIn("- Release notes here.", self.changelog.read_text(encoding="utf-8"))

    def test_invalid_explicit_version_is_rejected_without_writing(self) -> None:
        original_package = self.package_json.read_text(encoding="utf-8")
        with self.assertRaises(ValueError):
            version_ssot.bump_release_version("v1.2.4")

        self.assertEqual(
            self.package_json.read_text(encoding="utf-8"),
            original_package,
        )

    def test_release_bump_must_be_greater_than_current_version(self) -> None:
        original_package = self.package_json.read_text(encoding="utf-8")
        with self.assertRaises(ValueError):
            version_ssot.bump_release_version("1.2.2")

        self.assertEqual(
            self.package_json.read_text(encoding="utf-8"),
            original_package,
        )


if __name__ == "__main__":
    unittest.main()
