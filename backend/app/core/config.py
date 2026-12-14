"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.82.0
Created      : 2026-07-11
Modified     : 2026-10-15
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import os
import re
import sys
import json
import socket
import asyncio
from pathlib import Path
from urllib.parse import urlparse, urlunparse
from pydantic_settings import BaseSettings
try:
    from dotenv import load_dotenv
    _cfg_file = Path(__file__).resolve()
    # F:\SMRITRretailNX\backend\app\core\config.py -> parents[3] is F:\SMRITRretailNX
    _env_candidates = [
        _cfg_file.parents[3] / ".env",
        Path(".env").resolve(),
        Path("../.env").resolve(),
    ]
    for _p in _env_candidates:
        if _p.exists():
            load_dotenv(str(_p), override=False)
            if not os.getenv("JWT_SECRET_KEY"):
                load_dotenv(str(_p), override=True)
            break
except ImportError:
    pass


def _is_port_open(host: str, port: int, timeout: float = 0.8) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _is_postgres_server(host: str, port: int, user: str = "postgres", password: str = "postgres", database: str = "postgres", timeout: float = 0.8) -> bool:
    if not _is_port_open(host, port, timeout=timeout):
        return False

    try:
        import psycopg2
        conn = psycopg2.connect(
            host=host,
            port=port,
            user=user,
            password=password,
            dbname=database,
            connect_timeout=int(max(1, timeout))
        )
        conn.close()
        return True
    except Exception:
        return False


def _replace_url_port(conn_str: str, port_int: int) -> str:
    parsed = urlparse(conn_str)
    if parsed.scheme not in {"postgresql", "postgresql+asyncpg"}:
        return conn_str

    hostname = parsed.hostname or ""
    if not hostname:
        return conn_str

    if parsed.username:
        auth = parsed.username
        if parsed.password:
            auth += f":{parsed.password}"
        netloc = f"{auth}@{hostname}:{port_int}"
    else:
        netloc = f"{hostname}:{port_int}"

    if parsed.port is None:
        netloc = netloc

    return urlunparse(parsed._replace(netloc=netloc))


def _resolve_local_dev_postgres_url(conn_str: str) -> str:
    parsed = urlparse(conn_str)
    if parsed.scheme not in {"postgresql", "postgresql+asyncpg"}:
        return conn_str

    host = parsed.hostname or ""
    if host not in {"127.0.0.1", "localhost"}:
        return conn_str

    port = parsed.port or 5432

    probe_user = parsed.username or "postgres"
    probe_password = parsed.password or "postgres"

    if _is_postgres_server(host, port, user=probe_user, password=probe_password):
        return conn_str

    # WSL IP probe: skip entirely on cloud / Linux production deployments unless IS_WSL is explicitly enabled
    if os.environ.get("IS_WSL", "").lower() in {"1", "true", "yes"} or (
        sys.platform == "win32" and os.environ.get("ENVIRONMENT", "development").lower() not in {"production", "staging", "test"}
    ):
        try:
            import subprocess
            out = subprocess.check_output(["wsl", "-d", "docker-desktop", "-e", "/sbin/ip", "addr"], text=True, stderr=subprocess.DEVNULL)
            for line in out.splitlines():
                line = line.strip()
                if line.startswith("inet "):
                    ip = line.split()[1].split("/")[0]
                    if ip != "127.0.0.1" and _is_postgres_server(ip, port, user=probe_user, password=probe_password):
                        auth = ""
                        if parsed.username:
                            auth = parsed.username
                            if parsed.password:
                                auth += f":{parsed.password}"
                            auth += "@"
                        netloc = f"{auth}{ip}:{port}"
                        return urlunparse(parsed._replace(netloc=netloc))
        except Exception:
            pass

    for alt_port in (5432, 2781, 2782, 5434):
        if alt_port == port:
            continue
        if _is_postgres_server(host, alt_port, user=probe_user, password=probe_password):
            return _replace_url_port(conn_str, alt_port)

    return conn_str


_root_dir = Path(__file__).resolve().parent.parent.parent.parent
_root_env_path = _root_dir / ".env"


class Settings(BaseSettings):
    PROJECT_NAME: str = "SMRITI Retail OS"
    VERSION: str = "6.99.33"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"
    
    # Priority defaults
    PORT: int = 8000
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:2781/smritisys"
    JWT_SECRET_KEY: str  # Remove default — raise error if missing
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480      # 8 hours — covers a full retail shift without interruption
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7          # 7-day sliding window refresh
    INTERNAL_SERVICE_KEY: str  # Remove default — raise error if missing

    
    # Platform profiles
    EDITION: str = "Enterprise Edition"
    ORGANIZATION: str = "AITDL NETWORKS"
    ALLOWED_ORIGINS: list[str] = [
        "https://tattlythreads.smritisys.com",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8101",
        "http://127.0.0.1:8101",
        "http://localhost:8102",
        "http://127.0.0.1:8102",
        "http://localhost:5000",
        "http://127.0.0.1:5000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ]
    ALLOWED_ORIGIN_REGEX: str = (
        r"^https?://(10\.\d{1,3}\.\d{1,3}\.\d{1,3}"
        r"|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}"
        r"|192\.168\.\d{1,3}\.\d{1,3}"
        r"|[a-zA-Z0-9-]+\.local)(:\d+)?$"
        r"|^https://([a-zA-Z0-9-]+\.)*smritisys\.com$"
    )

    # Feature Flags for Transactional Core Cutover
    USE_FASTAPI_SALES: bool = False
    USE_FASTAPI_PURCHASE: bool = False
    USE_FASTAPI_POS: bool = False

    # Multi-Database Platform Architecture v1.1 Configuration
    USE_MULTI_DB_ROUTER: bool = False
    # Statutory Compliance Configuration
    STRICT_STATUTORY_MODE: bool = False

    # NIC E-Way Bill v1.03 integration. Live calls remain disabled until explicitly configured.
    EWAYBILL_LIVE_ENABLED: bool = False
    EWAYBILL_BASE_URL: str = "https://ewb-apisandbox.nic.in/ewbv1"
    EWAYBILL_CLIENT_ID: str | None = None
    EWAYBILL_CLIENT_SECRET: str | None = None
    EWAYBILL_GSTIN: str | None = None
    EWAYBILL_USERNAME: str | None = None
    EWAYBILL_PASSWORD: str | None = None
    EWAYBILL_PUBLIC_KEY: str | None = None
    EWAYBILL_TIMEOUT_SECONDS: float = 30.0

    # Report Scheduler Daemon — asyncio background dispatch engine
    # Set REPORT_SCHEDULER_ENABLED=true in .env or container env to activate.
    REPORT_SCHEDULER_ENABLED: bool = False
    REPORT_SCHEDULER_POLL_SECONDS: int = 60

    # Backup & Disaster Recovery Scheduler Daemon — asyncio background worker
    # Automatically triggers off-hours backups and retention pruning.
    BACKUP_SCHEDULER_ENABLED: bool = True
    BACKUP_SCHEDULER_POLL_SECONDS: int = 60


    model_config = {
        "env_file": (str(_root_env_path), ".env"),
        "case_sensitive": True,
        "extra": "ignore"
    }

def load_settings() -> Settings:
    # Single-source production rule: JWT_SECRET_KEY and INTERNAL_SERVICE_KEY must come from the
    # runtime environment/deployment secret source. No hardcoded production fallback is allowed.
    base_settings = Settings()

    if not base_settings.JWT_SECRET_KEY:
        raise ValueError("JWT_SECRET_KEY is required. Set it via the runtime environment or deployment secret manager.")
    if not base_settings.INTERNAL_SERVICE_KEY:
        raise ValueError("INTERNAL_SERVICE_KEY is required. Set it via the runtime environment or deployment secret manager.")
    
    # 2. Layer JSON configs from smriti-config.json
    root_dir = Path(__file__).resolve().parent.parent.parent.parent
    config_json_path = root_dir / "smriti-config.json"
    
    json_data = {}
    if config_json_path.exists():
        try:
            with open(config_json_path, "r", encoding="utf-8") as f:
                json_data = json.load(f)
        except Exception as e:
            print(f"[SDIC Settings] Failed to parse smriti-config.json: {e}")
            
    # Map json variables to settings if not explicitly overridden by environment variables
    db_url = os.getenv("DATABASE_URL")
    if not db_url and "database" in json_data and "connectionString" in json_data["database"]:
        # Convert standard postgresql:// to postgresql+asyncpg:// for SQLAlchemy asyncpg
        conn_str = json_data["database"]["connectionString"]
        if conn_str.startswith("postgresql://"):
            conn_str = conn_str.replace("postgresql://", "postgresql+asyncpg://", 1)
        base_settings.DATABASE_URL = conn_str

    # Prefer an explicit DATABASE_URL environment override.
    if db_url:
        base_settings.DATABASE_URL = db_url
    else:
        postgres_port = os.getenv("POSTGRES_PORT")
        if postgres_port:
            try:
                port_int = int(postgres_port)
                base_settings.DATABASE_URL = _replace_url_port(base_settings.DATABASE_URL, port_int)
            except ValueError:
                pass

    # Ensure DATABASE_URL uses asyncpg driver
    if base_settings.DATABASE_URL.startswith("postgresql://"):
        base_settings.DATABASE_URL = base_settings.DATABASE_URL.replace("postgresql://", "postgresql+asyncpg://", 1)

    env = base_settings.ENVIRONMENT.strip().lower()
    is_local_dev = env in {"development", "local", "test"} or (env == "" and Path(__file__).resolve().parents[4].joinpath(".git").exists())
    if is_local_dev and base_settings.DATABASE_URL.startswith("postgresql+asyncpg://"):
        base_settings.DATABASE_URL = _resolve_local_dev_postgres_url(base_settings.DATABASE_URL)

    strict_env = os.getenv("STRICT_STATUTORY_MODE")
    if strict_env is not None:
        base_settings.STRICT_STATUTORY_MODE = strict_env.strip().lower() in ("true", "1", "yes")
    elif env in {"production", "prod"}:
        base_settings.STRICT_STATUTORY_MODE = True

    # Fail closed on insecure secrets in production
    if env in {"production", "prod"}:
        insecure_jwt_markers = {"dev-test", "development", "dev_test", "default", "example", "change_me"}
        if not base_settings.JWT_SECRET_KEY or len(base_settings.JWT_SECRET_KEY) < 32 or any(m in base_settings.JWT_SECRET_KEY.lower() for m in insecure_jwt_markers):
            raise ValueError(
                "SECURITY FAULT: Production mode requires a dedicated, cryptographically strong JWT_SECRET_KEY (min 32 chars) from the runtime secret store."
            )
        insecure_key_markers = {"dev-test", "development", "dev_test", "default", "example", "change_me"}
        if not base_settings.INTERNAL_SERVICE_KEY or len(base_settings.INTERNAL_SERVICE_KEY) < 32 or any(m in base_settings.INTERNAL_SERVICE_KEY.lower() for m in insecure_key_markers):
            raise ValueError(
                "SECURITY FAULT: Production mode requires a dedicated, cryptographically strong INTERNAL_SERVICE_KEY (min 32 chars) from the runtime secret store."
            )
        pg_pwd = os.getenv("POSTGRES_PASSWORD") or ""
        if not pg_pwd or pg_pwd == "postgres" or ":postgres@" in base_settings.DATABASE_URL:
            raise ValueError(
                "SECURITY FAULT: Production mode requires a dedicated, non-default POSTGRES_PASSWORD. Default credentials 'postgres:postgres' forbidden in production."
            )

    return base_settings

import sys as _sys

def _abort_with_config_error(message: str) -> None:
    """
    Print a clear, human-readable SMRITI startup configuration error and exit.
    Never expose raw Pydantic / Python tracebacks to the operator.
    """
    border = "=" * 70
    print("", flush=True)
    print(border, flush=True)
    print("  SMRITI STARTUP ERROR — Configuration Problem", flush=True)
    print(border, flush=True)
    print(flush=True)
    for line in message.strip().splitlines():
        print(f"  {line}", flush=True)
    print(flush=True)
    print("  Refer to the SMRITI Installation Guide or your .env file.", flush=True)
    print("  Contact: support@smritibooks.com", flush=True)
    print(border, flush=True)
    print("", flush=True)
    _sys.exit(1)


try:
    from pydantic import ValidationError as _PydanticValidationError
    try:
        settings = load_settings()
    except _PydanticValidationError as _pve:
        # Pydantic raises this when a required field (JWT_SECRET_KEY or
        # INTERNAL_SERVICE_KEY) is completely absent from the environment.
        missing = [e["loc"][0] for e in _pve.errors() if e.get("type") == "missing"]
        if missing:
            _abort_with_config_error(
                "Required secret keys are not set in your .env file:\n"
                + "\n".join(f"  - {f}" for f in missing)
                + "\n\n"
                "To generate secure values, run:\n"
                "  python -c \"import secrets; print(secrets.token_hex(32))\""
                "\n\n"
                "Then set them in your .env file:\n"
                "  JWT_SECRET_KEY=<generated-value>\n"
                "  INTERNAL_SERVICE_KEY=<generated-value>"
            )
        else:
            _abort_with_config_error(
                "Configuration validation failed:\n" + str(_pve)
            )
    except ValueError as _ve:
        _abort_with_config_error(str(_ve))
except ImportError:
    # pydantic not installed yet — let the import error propagate naturally
    settings = load_settings()

BaseDir = Path(__file__).resolve().parent.parent.parent.parent


def is_trusted_request_origin(origin: str | None, request: object) -> bool:
    """Validate browser Origin against explicit allowlist, same-origin Host, and ALLOWED_ORIGIN_REGEX."""
    if not origin:
        return False
    if origin in settings.ALLOWED_ORIGINS:
        return True
    url = getattr(request, "url", None)
    if url is not None and origin == f"{url.scheme}://{url.netloc}":
        return True
    regex_pat = (getattr(settings, "ALLOWED_ORIGIN_REGEX", None) or "").strip()
    if regex_pat:
        try:
            if re.match(regex_pat, origin):
                return True
        except re.error:
            pass
    return False
