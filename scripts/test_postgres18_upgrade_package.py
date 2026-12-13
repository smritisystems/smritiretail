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


def test_postgres_upgrade_helper_runs_in_an_isolated_process():
    update = (ROOT / "scripts" / "update.ps1").read_text(encoding="utf-8")

    assert "& powershell.exe -NoProfile -ExecutionPolicy Bypass" in update
    assert '-File (Join-Path $PSScriptRoot "upgrade_postgres18.ps1")' in update


def test_baseline_crm_seeder_skips_control_plane_schema():
    seeder = (ROOT / "backend" / "app" / "db" / "seed_baseline_users.py").read_text(
        encoding="utf-8"
    )

    assert 'await _seed_crm_data(db, "COMP-001")' not in seeder
    assert "Skipping control-plane CRM baseline seed; CRM data is tenant-owned." in seeder
    assert "await _seed_crm_data(cdb, target_comp_id)" in seeder
    assert "Tenant CRM baseline seeding was incomplete for:" in seeder


def test_update_entrypoints_back_up_before_updating_code():
    windows_update = (ROOT / "scripts" / "update.ps1").read_text(encoding="utf-8")
    shell_update = (ROOT / "scripts" / "update.sh").read_text(encoding="utf-8")

    assert windows_update.index("Creating mandatory verified database backup") < windows_update.index(
        "git merge --ff-only origin/smritiNX"
    )
    assert shell_update.index("--backup-only") < shell_update.index(
        "git merge --ff-only origin/smritiNX"
    )


def test_release_update_preserves_legacy_bind_mounted_backups():
    release_update = (ROOT / "scripts" / "release_update.ps1").read_text(encoding="utf-8")

    assert 'Destination -eq "/app/backups"' in release_update
    assert 'Join-Path $sourceRoot "backend\\backups"' in release_update
    assert "docker volume create $backupVolume" in release_update
    assert "docker volume ls -q" in release_update
    assert "docker volume inspect $backupVolume" not in release_update
    assert "cp -a /source/. /backup/" in release_update
    assert "copiedFileCount -ne $backupFileCount" in release_update


def test_release_update_can_backup_when_existing_api_is_unhealthy():
    update = (ROOT / "scripts" / "update.ps1").read_text(encoding="utf-8")

    assert 'State.Status -eq "running"' in update
    assert "docker compose build smriti-api" in update
    assert "docker compose run --rm --no-deps --entrypoint python smriti-api" in update
    assert "/workspace/scripts/auto_migrate.py --db all --backup-only" in update


def test_release_update_uses_single_directory_and_temp_staging():
    release_update = (ROOT / "scripts" / "release_update.ps1").read_text(encoding="utf-8")

    assert '$stagePath = Join-Path $tempRoot "stage"' in release_update
    assert "$sourceName-release-" not in release_update
    assert "Update completed successfully in single directory: $sourceRoot" in release_update
    assert "Remove-Item -LiteralPath $tempRoot -Recurse -Force" in release_update


def test_update_recovers_when_running_container_workspace_mount_missing():
    release_update = (ROOT / "scripts" / "release_update.ps1").read_text(encoding="utf-8")
    update = (ROOT / "scripts" / "update.ps1").read_text(encoding="utf-8")

    assert "docker exec smriti-api test -f /workspace/scripts/auto_migrate.py" in release_update
    assert "docker exec smriti-api test -f /workspace/scripts/auto_migrate.py" in update
    assert "docker compose run --rm --no-deps --entrypoint python smriti-api" in release_update
