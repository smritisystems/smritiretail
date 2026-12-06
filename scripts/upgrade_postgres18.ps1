<#
.SYNOPSIS
Safely migrates a SMRITI Docker PostgreSQL 15-17 volume to PostgreSQL 18.7.

.DESCRIPTION
Creates a logical backup with pg_dumpall, preserves the old Docker volume,
creates a fresh PostgreSQL 18.7 volume, restores the dump, and verifies
server_version_num exactly equals 180007.
#>

param(
    [string]$ComposeFile = "docker-compose.yml",
    [string]$DatabaseService = "smriti-db",
    [string]$DatabaseContainer = "smriti-db",
    [ValidateSet("18.7")][string]$TargetVersion = "18.7",
    [string[]]$ApplicationServices = @("smriti-web", "smriti-api"),
    [string]$PackagePath = "",
    [string]$ExpectedPackageSha256 = "",
    [string]$DumpDirectory = ""
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

function Write-Step([string]$Message) {
    Write-Host "  [INFO] $Message" -ForegroundColor Cyan
}

function Write-Ok([string]$Message) {
    Write-Host "  [OK] $Message" -ForegroundColor Green
}

function Get-EnvValue([string]$Key) {
    $envFile = Join-Path $repoRoot ".env"
    if (Test-Path -LiteralPath $envFile) {
        foreach ($line in [System.IO.File]::ReadAllLines($envFile)) {
            $match = [regex]::Match($line, '^\s*' + [regex]::Escape($Key) + '\s*=\s*(.*)$')
            if ($match.Success) {
                $value = $match.Groups[1].Value.Trim()
                if ($value.Length -ge 2) {
                    if (($value.StartsWith('"') -and $value.EndsWith('"')) -or
                        ($value.StartsWith("'") -and $value.EndsWith("'"))) {
                        $value = $value.Substring(1, $value.Length - 2)
                    }
                }
                return $value
            }
        }
    }
    $processValue = [System.Environment]::GetEnvironmentVariable($Key, "Process")
    if (-not [string]::IsNullOrWhiteSpace($processValue)) {
        return $processValue
    }
    return ""
}

function Set-EnvValue([string]$Key, [string]$Value) {
    $envFile = Join-Path $repoRoot ".env"
    $lines = New-Object 'System.Collections.Generic.List[string]'
    if (Test-Path -LiteralPath $envFile) {
        foreach ($line in [System.IO.File]::ReadAllLines($envFile)) {
            $lines.Add($line)
        }
    }
    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*='
    $found = $false
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ([regex]::IsMatch($lines[$i], $pattern)) {
            $lines[$i] = "$Key=$Value"
            $found = $true
        }
    }
    if (-not $found) {
        $lines.Add("$Key=$Value")
    }
    [System.IO.File]::WriteAllLines(
        $envFile,
        $lines.ToArray(),
        [System.Text.UTF8Encoding]::new($false)
    )
}

function Get-ServerVersionNumber {
    param(
        [string]$User,
        [string]$Database = "postgres"
    )
    $output = docker compose -f $ComposeFile exec -T $DatabaseService psql `
        -U $User -d $Database -At -c "SHOW server_version_num;" 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Could not query PostgreSQL server_version_num: $output"
    }
    $text = ($output | Select-Object -First 1).ToString().Trim()
    $number = 0
    if (-not [int]::TryParse($text, [ref]$number)) {
        throw "Invalid PostgreSQL server_version_num: $text"
    }
    return $number
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker CLI is required."
}

if ($PackagePath) {
    if (-not (Test-Path -LiteralPath $PackagePath)) {
        throw "PostgreSQL package not found: $PackagePath"
    }
    $actualSha = (Get-FileHash -LiteralPath $PackagePath -Algorithm SHA256).Hash.ToUpperInvariant()
    if (-not $ExpectedPackageSha256) {
        throw "ExpectedPackageSha256 is required when PackagePath is supplied."
    }
    $expectedSha = $ExpectedPackageSha256.Trim().ToUpperInvariant()
    if ($actualSha -ne $expectedSha) {
        throw "SHA-256 mismatch for PostgreSQL package. Expected $expectedSha, got $actualSha."
    }
    Write-Ok "Package SHA-256 verified: $actualSha"
}

$manifestPath = Join-Path $repoRoot "scripts\postgres18.7-manifest.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if (
    $manifest.server_version_num -ne 180007 -or
    $manifest.docker_tag -ne "postgres:$TargetVersion-alpine" -or
    $manifest.docker_digest -notmatch '^sha256:[a-f0-9]{64}$' -or
    $manifest.docker_image -ne "$($manifest.docker_tag)@$($manifest.docker_digest)"
) {
    throw "PostgreSQL 18.7 manifest is invalid."
}

Write-Step "Pulling and verifying $($manifest.docker_image)..."
docker pull $manifest.docker_image
if ($LASTEXITCODE -ne 0) {
    throw "Could not pull $($manifest.docker_tag)."
}
$imageInfo = docker image inspect $manifest.docker_image --format "{{json .RepoDigests}}" 2>&1
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($imageInfo | Out-String))) {
    throw "Could not inspect Docker image identity."
}
$repoDigests = ($imageInfo -join "") | ConvertFrom-Json
$actualDigests = @(
    $repoDigests | ForEach-Object {
        if ($_ -match '@(?<digest>sha256:[a-f0-9]{64})$') {
            $Matches.digest
        }
    }
)
if ($actualDigests -notcontains $manifest.docker_digest) {
    throw "Pulled Docker image digest does not match the PostgreSQL 18.7 manifest."
}
Write-Ok "Docker image digest verified: $($manifest.docker_digest)"

$databaseUser = Get-EnvValue "POSTGRES_USER"
if ([string]::IsNullOrWhiteSpace($databaseUser)) { $databaseUser = "postgres" }
$databasePassword = Get-EnvValue "POSTGRES_PASSWORD"
if ([string]::IsNullOrWhiteSpace($databasePassword)) {
    throw "POSTGRES_PASSWORD is required."
}

$containerRunning = docker inspect $DatabaseContainer --format "{{.State.Running}}" 2>$null
if ($containerRunning -ne "true") {
    throw "Database container $DatabaseContainer must be running before migration."
}
$sourceVersion = Get-ServerVersionNumber -User $databaseUser

$sourceMajor = [int][math]::Floor($sourceVersion / 10000)
if ($sourceVersion -eq 180007) {
    Write-Ok "PostgreSQL 18.7 is already active; no cluster migration is needed."
    exit 0
}
if ($sourceVersion -gt 0 -and $sourceMajor -notin $manifest.upgrade_source_majors) {
    throw "Unsupported source PostgreSQL major $sourceMajor. Logical upgrade supports 15, 16, or 17."
}

Write-Step "Detected source PostgreSQL major $sourceMajor (server_version_num=$sourceVersion)."

$composeServices = docker compose -f $ComposeFile config --services
if ($LASTEXITCODE -ne 0) {
    throw "Could not enumerate Docker Compose services."
}
$servicesToStop = @($ApplicationServices | Where-Object { $composeServices -contains $_ })
if ($servicesToStop.Count -gt 0) {
    Write-Step "Stopping application services before the consistent database backup..."
    docker compose -f $ComposeFile stop @servicesToStop
    if ($LASTEXITCODE -ne 0) {
        throw "Could not stop application services before migration."
    }
}

$timestamp = Get-Date -Format "yyyyMMddHHmmssfff"
$sourceVolume = Get-EnvValue "POSTGRES_VOLUME_NAME"
if ([string]::IsNullOrWhiteSpace($sourceVolume)) { $sourceVolume = "smriti_db_volume" }
$backupVolume = "${sourceVolume}_pg${sourceMajor}_backup_${timestamp}"
$targetVolume = "${sourceVolume}_pg18_7_${timestamp}"
$migrationUser = "smriti_pg18_migration"
$migrationDatabase = "smriti_pg18_migration"

if ([string]::IsNullOrWhiteSpace($DumpDirectory)) {
    $DumpDirectory = Join-Path $env:TEMP "smriti-postgres18"
}
New-Item -ItemType Directory -Path $DumpDirectory -Force | Out-Null
$dumpPath = Join-Path $DumpDirectory "pg_dumpall-$timestamp.sql"

Write-Step "Creating logical pg_dumpall backup..."
$dumpOutput = docker compose -f $ComposeFile exec -T $DatabaseService `
    pg_dumpall -U $databaseUser
if ($LASTEXITCODE -ne 0) {
    throw "pg_dumpall failed: $($dumpOutput -join "`n")"
}
[System.IO.File]::WriteAllLines(
    $dumpPath,
    $dumpOutput,
    [System.Text.UTF8Encoding]::new($false)
)
$dumpSize = (Get-Item -LiteralPath $dumpPath).Length
if ($dumpSize -lt 32) {
    throw "Logical dump is unexpectedly small ($dumpSize bytes); refusing to continue."
}

$dumpSha = (Get-FileHash -LiteralPath $dumpPath -Algorithm SHA256).Hash
Write-Ok "Logical dump created and SHA-256 recorded: $dumpSha"

Write-Step "Stopping source PostgreSQL before copying its volume..."
docker compose -f $ComposeFile stop $DatabaseService
if ($LASTEXITCODE -ne 0) {
    throw "Could not stop source PostgreSQL after the logical backup."
}

Write-Step "Backing up old volume $sourceVolume to $backupVolume..."
docker volume inspect $sourceVolume *> $null
if ($LASTEXITCODE -ne 0) {
    throw "Source volume $sourceVolume does not exist."
}
docker volume create $backupVolume | Out-Null
docker run --rm `
    -v "${sourceVolume}:/source:ro" `
    -v "${backupVolume}:/backup" `
    alpine:3.20 sh -c "cp -a /source/. /backup/"
if ($LASTEXITCODE -ne 0) {
    throw "Could not back up source PostgreSQL volume."
}

docker volume create $targetVolume | Out-Null
Set-EnvValue "POSTGRES_VOLUME_NAME" $targetVolume
$env:POSTGRES_VOLUME_NAME = $targetVolume
$env:POSTGRES_USER = $migrationUser
$env:POSTGRES_DB = $migrationDatabase

Write-Step "Starting PostgreSQL 18.7 in target volume $targetVolume..."
docker compose -f $ComposeFile up -d $DatabaseService
if ($LASTEXITCODE -ne 0) {
    throw "Could not start PostgreSQL 18.7 target container."
}

$ready = $false
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    $state = docker inspect $DatabaseContainer --format "{{.State.Health.Status}}" 2>$null
    if ($state -eq "healthy") { $ready = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $ready) {
    throw "PostgreSQL 18.7 did not become healthy; source backup remains in $backupVolume."
}

$targetServerVersion = Get-ServerVersionNumber -User $migrationUser -Database $migrationDatabase
if ($targetServerVersion -ne 180007) {
    throw "Post-migration server_version_num=$targetServerVersion; exact PostgreSQL 18.7 required."
}

Write-Step "Restoring logical dump into PostgreSQL 18.7..."
Get-Content -LiteralPath $dumpPath -Raw | docker compose -f $ComposeFile exec -T $DatabaseService `
    psql -U $migrationUser -d $migrationDatabase -v ON_ERROR_STOP=1
if ($LASTEXITCODE -ne 0) {
    throw "Logical restore failed. Old volume was backed up to $backupVolume."
}

$quotedPassword = $databasePassword.Replace("'", "''")
docker compose -f $ComposeFile exec -T $DatabaseService psql `
    -U $migrationUser -d $migrationDatabase -v ON_ERROR_STOP=1 `
    -c "ALTER ROLE `"$databaseUser`" WITH PASSWORD '$quotedPassword';"
if ($LASTEXITCODE -ne 0) {
    throw "Could not restore the configured PostgreSQL role password."
}

Write-Ok "PostgreSQL migration complete."
Write-Ok "Source data backup: Docker volume $backupVolume"
Write-Ok "PostgreSQL 18.7 target: Docker volume $targetVolume"
Write-Ok "Dump SHA-256: $dumpSha"
Write-Ok "Logical dump retained at: $dumpPath"
