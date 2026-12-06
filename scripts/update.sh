#!/usr/bin/env bash
# Project      : SMRITI Retail OS
# Author       : Jawahar Ramkripal Mallah
# Email        : support@smritibooks.com
# Websites     : smritibooks.com | erpnbook.com | aitdl.com
# Version      : 3.17.3
# Created      : 2026-09-23
# Modified     : 2026-10-27
# Copyright    : (c) SMRITIBooks.com. All Rights Reserved.
# License      : Proprietary Commercial Software
# Classification: Internal
# Change       : UMGP-001 — Added mandatory preflight backup before migrations;
#                upgraded step count 5→6; replaced silent || true migration
#                failures with hard-fail + actionable recovery instructions.

set -e

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${CYAN}=====================================================================${NC}"
echo -e "${GREEN} SMRITI Retail OS - Non-Destructive System Update${NC}"
echo -e "${CYAN}=====================================================================${NC}"

# Ensure execution from repository root
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
echo -e "  Working Directory: ${REPO_ROOT}"

# Refuse unsafe checkouts before creating a backup or changing code.
CURRENT_BRANCH="$(git branch --show-current)"
if [ "$CURRENT_BRANCH" != "smritiNX" ]; then
    echo -e "  ${RED}[FAIL] Updates require the smritiNX branch. No files or services were changed.${NC}"
    exit 1
fi

if ! tracked_changes="$(git status --porcelain --untracked-files=no)"; then
    echo -e "  ${RED}[FAIL] Could not inspect Git status. Update aborted.${NC}"
    exit 1
fi

if [ -n "$tracked_changes" ]; then
    echo -e "  ${RED}[FAIL] Tracked files have local changes. Commit or preserve them before updating; nothing was discarded.${NC}"
    exit 1
fi

for git_state in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply sequencer; do
    git_state_path="$(git rev-parse --git-path "$git_state")"
    if [ -e "$git_state_path" ]; then
        echo -e "  ${RED}[FAIL] A Git merge or rebase is in progress. Finish or safely abort it before updating.${NC}"
        exit 1
    fi
done

if ! git fetch --quiet origin; then
    echo -e "  ${RED}[FAIL] Could not fetch origin. Update aborted without changing code.${NC}"
    exit 1
fi

if ! git show-ref --quiet --verify refs/remotes/origin/smritiNX; then
    echo -e "  ${RED}[FAIL] origin/smritiNX is unavailable. Update aborted.${NC}"
    exit 1
fi

LOCAL_ONLY_COMMITS="$(git rev-list --count origin/smritiNX..HEAD)"
if [ "$LOCAL_ONLY_COMMITS" -gt 0 ]; then
    echo -e "  ${RED}[FAIL] Local-only commits exist; automatic update would risk losing or conflicting with local code. Integrate changes first.${NC}"
    exit 1
fi

# --- Step 1: Preflight Backup (UMGP-001 Mandatory) ---
echo -e "\n${YELLOW}[1/6] Pre-Update Backup (mandatory — UMGP-001)...${NC}"
# Creates verified pg_dump snapshots with SHA-256 manifest BEFORE any
# code changes, schema changes, or container restarts. Failure aborts update.
PYTHON_BIN="${REPO_ROOT}/.venv/bin/python"
if [ ! -f "$PYTHON_BIN" ]; then PYTHON_BIN="python3"; fi
if "$PYTHON_BIN" scripts/auto_migrate.py --backup-only; then
    echo -e "  ${GREEN}[OK] Pre-migration backup completed.${NC}"
    echo -e "  ${GREEN}      Snapshot: backend/backups/pre_migration/${NC}"
else
    echo -e "  ${RED}[FAIL] Pre-migration backup failed. Update ABORTED to protect data.${NC}"
    echo -e "  ${YELLOW}  Recovery:${NC}"
    echo -e "  ${YELLOW}    1. Verify PostgreSQL reachable: check .env POSTGRES_HOST/PORT${NC}"
    echo -e "  ${YELLOW}    2. Re-run once DB is accessible: ./scripts/update.sh${NC}"
    exit 1
fi

# --- Step 2: Git Pull ---
echo -e "\n${YELLOW}[2/6] Pulling latest repository updates...${NC}"
if ! git merge --ff-only origin/smritiNX; then
    echo -e "  ${RED}[FAIL] Fast-forward update failed. No fallback pull was attempted; inspect Git status and recover before retrying.${NC}"
    exit 1
fi

# --- Step 3: Docker Build ---
echo -e "\n${YELLOW}[3/6] Rebuilding container images...${NC}"
docker compose build

# --- Step 4: Service Restart ---
echo -e "\n${YELLOW}[4/6] Restarting services with preserved volumes...${NC}"
docker compose up -d

# --- Step 5: Database Migration via Bootstrap Engine ---
echo -e "\n${YELLOW}[5/6] Applying database migrations (bootstrap engine)...${NC}"
# bootstrap_engine.py is the canonical migration orchestrator:
# - Runs Alembic to head on smritisys (control plane)
# - Discovers all tenant DBs from company_database_registries
# - Creates missing tenant DBs and migrates them to head
# - Applies baseline data seeds idempotently
if ! docker compose exec -T smriti-api python -m app.db.bootstrap_engine; then
    echo -e "  ${RED}[FAIL] Database bootstrap/migration failed. Services are running on pre-migration code.${NC}"
    echo -e "  ${YELLOW}  Recovery options:${NC}"
    echo -e "  ${YELLOW}    1. View logs    : docker compose logs smriti-api${NC}"
    echo -e "  ${YELLOW}    2. Verify only  : ${PYTHON_BIN} scripts/auto_migrate.py --verify-only${NC}"
    echo -e "  ${YELLOW}    3. Auto rollback: ${PYTHON_BIN} scripts/auto_migrate.py --auto-rollback${NC}"
    echo -e "  ${YELLOW}    4. Manual restore: see backend/backups/pre_migration/ for dump paths${NC}"
    exit 1
fi

# --- Step 6: Health Verification ---
echo -e "\n${YELLOW}[6/6] Running health verification...${NC}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$SCRIPT_DIR/health.sh"

echo -e "${GREEN}=====================================================================${NC}"
echo -e "${GREEN} SMRITI Retail OS update completed successfully!${NC}"
echo -e "${GREEN}=====================================================================${NC}\n"
