import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_postgres18_upgrade_manifest():
    manifest = json.loads(
        (ROOT / "scripts" / "postgres18.7-manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["major"] == 18
    assert manifest["minor"] == 7
    assert manifest["server_version_num"] == 180007
    assert manifest["docker_tag"] == "postgres:18.7-alpine"
    assert manifest["docker_digest"].startswith("sha256:")
    assert len(manifest["docker_digest"]) == len("sha256:") + 64
    assert manifest["docker_image"] == (
        f'{manifest["docker_tag"]}@{manifest["docker_digest"]}'
    )
    assert manifest["upgrade_source_majors"] == [15, 16, 17]


def test_postgres18_is_pinned_in_deployment_configs():
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    compose_dev = (ROOT / "docker-compose.dev.yml").read_text(encoding="utf-8")
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")

    image = json.loads(
        (ROOT / "scripts" / "postgres18.7-manifest.json").read_text(
            encoding="utf-8"
        )
    )["docker_image"]
    assert image in compose
    assert image in compose_dev
    assert image in ci


def test_postgres18_upgrade_bridge_has_safety_checks():
    script = (ROOT / "scripts" / "upgrade_postgres18.ps1").read_text(
        encoding="utf-8"
    )
    assert "pg_dumpall" in script
    assert "SHA256" in script
    assert "180007" in script
    assert "backupVolume" in script
    assert "postgres18.7-manifest.json" in script


def test_update_entrypoints_back_up_before_pulling_code():
    windows_update = (ROOT / "scripts" / "update.ps1").read_text(encoding="utf-8")
    shell_update = (ROOT / "scripts" / "update.sh").read_text(encoding="utf-8")

    assert windows_update.index("-BackupOnly") < windows_update.index("git pull origin smritiNX")
    assert shell_update.index("--backup-only") < shell_update.index("git pull origin smritiNX")
