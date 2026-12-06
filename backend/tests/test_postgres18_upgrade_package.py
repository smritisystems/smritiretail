import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]


def test_postgres18_upgrade_manifest():
    manifest = json.loads(
        (ROOT / "scripts" / "postgres18.7-manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["major"] == 18
    assert manifest["minor"] == 7
    assert manifest["server_version_num"] == 180007
    assert manifest["docker_tag"] == "postgres:18.7-alpine"
    assert manifest["upgrade_source_majors"] == [15, 16, 17]


def test_postgres18_is_pinned_in_deployment_configs():
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    compose_dev = (ROOT / "docker-compose.dev.yml").read_text(encoding="utf-8")
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")

    assert "postgres:18.7-alpine" in compose
    assert "postgres:18.7-alpine" in compose_dev
    assert "postgres:18.7-alpine" in ci


def test_postgres18_upgrade_bridge_has_safety_checks():
    script = (ROOT / "scripts" / "upgrade_postgres18.ps1").read_text(
        encoding="utf-8"
    )
    assert "pg_dumpall" in script
    assert "SHA256" in script
    assert "180007" in script
    assert "backupVolume" in script
    assert "postgres18.7-manifest.json" in script
