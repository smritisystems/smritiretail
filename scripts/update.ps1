param(
    [switch]$ReleasePackage,
    [switch]$PreBackupCompleted
)

# Project      : SMRITI Retail OS
# Author       : Jawahar Ramkripal Mallah
# Email        : support@smritibooks.com
# Websites     : smritibooks.com | erpnbook.com | aitdl.com
# Version      : 3.16.0
# Created      : 2026-09-23
# Modified     : 2026-09-23
# Copyright    : (c) SMRITIBooks.com. All Rights Reserved.
# License      : Proprietary Commercial Software
# Classification: Internal

Write-Host "=====================================================================" -ForegroundColor Cyan
Write-Host " SMRITI Retail OS - Non-Destructive System Update" -ForegroundColor Green
Write-Host "=====================================================================" -ForegroundColor Cyan

# Ensure execution from repository root
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot
Write-Host "  Working Directory: $repoRoot" -ForegroundColor Gray
$updateScriptPath = $PSCommandPath
$updateScriptHash = (Get-FileHash -LiteralPath $updateScriptPath -Algorithm SHA256).Hash

if ($ReleasePackage) {
    $manifestPath = Join-Path $repoRoot ".smriti-release.json"
    if (-not (Test-Path -LiteralPath $manifestPath)) {
        Write-Host "  [FAIL] Release manifest is missing. Update aborted." -ForegroundColor Red
        exit 1
    }
    try {
        $releaseManifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json -ErrorAction Stop
    } catch {
        Write-Host "  [FAIL] Release manifest is invalid. Update aborted." -ForegroundColor Red
        exit 1
    }
    if ($releaseManifest.branch -ne "smritiNX" -or $releaseManifest.commit -notmatch '^[0-9a-f]{40}$') {
        Write-Host "  [FAIL] Release manifest does not identify a valid smritiNX commit. Update aborted." -ForegroundColor Red
        exit 1
    }
    Write-Host "  [OK] Running clean release package $($releaseManifest.commit)." -ForegroundColor Green
} else {
    # Refuse unsafe checkouts before creating a backup or changing code.
    $currentBranch = (git branch --show-current 2>&1 | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $currentBranch -ne "smritiNX") {
        Write-Host "  [FAIL] Updates require the smritiNX branch. No files or services were changed." -ForegroundColor Red
        exit 1
    }

    $trackedChanges = git status --porcelain --untracked-files=no
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] Could not inspect Git status. Update aborted." -ForegroundColor Red
        exit 1
    }
    if ($trackedChanges) {
        Write-Host "  [FAIL] Tracked files have local changes. Commit or preserve them before updating; nothing was discarded." -ForegroundColor Red
        exit 1
    }

    foreach ($gitState in @("MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "sequencer")) {
        $gitStatePath = git rev-parse --git-path $gitState
        if ($LASTEXITCODE -ne 0) {
            Write-Host "  [FAIL] Could not inspect Git operation state. Update aborted." -ForegroundColor Red
            exit 1
        }
        if (Test-Path -LiteralPath $gitStatePath) {
            Write-Host "  [FAIL] A Git merge or rebase is in progress. Finish or safely abort it before updating." -ForegroundColor Red
            exit 1
        }
    }

    git fetch --quiet origin
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] Could not fetch origin. Update aborted without changing code." -ForegroundColor Red
        exit 1
    }

    git show-ref --quiet --verify refs/remotes/origin/smritiNX
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] origin/smritiNX is unavailable. Update aborted." -ForegroundColor Red
        exit 1
    }

    $localOnlyCommits = git rev-list --count origin/smritiNX..HEAD
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] Could not compare local and remote history. Update aborted." -ForegroundColor Red
        exit 1
    }
    $localOnlyCount = 0
    if (-not [int]::TryParse(($localOnlyCommits | Out-String).Trim(), [ref]$localOnlyCount)) {
        Write-Host "  [FAIL] Could not parse local/remote commit counts. Update aborted." -ForegroundColor Red
        exit 1
    }
    if ($localOnlyCount -gt 0) {
        Write-Host "  [FAIL] Local-only commits exist; automatic update would risk losing or conflicting with local code. Integrate changes first." -ForegroundColor Red
        exit 1
    }
}

# Create a verified database recovery point before changing code or services.
Write-Host "`n[PRE-UPDATE] Creating mandatory verified database backup..." -ForegroundColor Yellow
if ($PreBackupCompleted) {
    Write-Host "  [OK] Verified pre-update database backup already completed before workspace sync." -ForegroundColor Green
} elseif ($ReleasePackage) {
    $apiRunning = $false
    $apiInspection = & docker inspect smriti-api 2>$null
    if ($LASTEXITCODE -eq 0) {
        try {
            $apiContainers = @(ConvertFrom-Json -InputObject ($apiInspection -join [Environment]::NewLine) -ErrorAction Stop)
        } catch {
            Write-Host "  [FAIL] Could not parse the API container state. Backup was not started." -ForegroundColor Red
            exit 1
        }
        if ($apiContainers.Count -eq 1 -and $apiContainers[0].State.Status -eq "running") {
            $apiRunning = $true
            if ($null -ne $apiContainers[0].State.Health -and
                $apiContainers[0].State.Health.Status -ne "healthy") {
                $apiRunning = $false
            }
        }
    }

    if ($apiRunning) {
        & docker exec smriti-api test -f /workspace/scripts/auto_migrate.py 2>$null
        if ($LASTEXITCODE -eq 0) {
            docker exec -i smriti-api python /workspace/scripts/auto_migrate.py --db all --backup-only
        } else {
            Write-Host "  [INFO] Existing container /workspace bind mount is missing scripts/auto_migrate.py; running backup from current single directory..." -ForegroundColor Yellow
            docker compose run --rm --no-deps --entrypoint python smriti-api `
                /workspace/scripts/auto_migrate.py --db all --backup-only
        }
    } else {
        Write-Host "  [INFO] Existing API is unhealthy; building and running the verified release backup job without restarting services." -ForegroundColor Yellow
        docker compose build smriti-api
        if ($LASTEXITCODE -ne 0) {
            Write-Host "  [FAIL] Clean release API image build failed. No database or running service was changed." -ForegroundColor Red
            exit 1
        }
        docker compose run --rm --no-deps --entrypoint python smriti-api `
            /workspace/scripts/auto_migrate.py --db all --backup-only
    }
} else {
    $migrationScriptPath = Join-Path $PSScriptRoot "migrate.ps1"
    if (-not (Test-Path -LiteralPath $migrationScriptPath)) {
        Write-Host "  [FAIL] Backup runner is missing. Update aborted without changing code or services." -ForegroundColor Red
        exit 1
    }
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $migrationScriptPath -BackupOnly
}
if (-not $PreBackupCompleted -and $LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Verified pre-update database backup failed. Update aborted." -ForegroundColor Red
    Write-Host "  Start PostgreSQL and the SMRITI API, resolve the backup error, then retry." -ForegroundColor Yellow
    exit 1
}
if (-not $PreBackupCompleted) {
    Write-Host "  [OK] Verified pre-update database backup completed." -ForegroundColor Green
}

function Test-UsableEnvironmentValue {
    param([AllowNull()][string]$Value)

    if ([string]::IsNullOrWhiteSpace($Value)) {
        return $false
    }

    $normalized = $Value.Trim()
    if ($normalized.Length -ge 2 -and
        (($normalized.StartsWith("'") -and $normalized.EndsWith("'")) -or
         ($normalized.StartsWith('"') -and $normalized.EndsWith('"')))) {
        $normalized = $normalized.Substring(1, $normalized.Length - 2)
    }

    return -not [string]::IsNullOrWhiteSpace($normalized) -and
        $normalized -notmatch '^(?i:CHANGE_ME|GENERATE_|PLACEHOLDER|\$\{)'
}

function Get-EnvironmentFileValue {
    param(
        [System.Collections.Generic.List[string]]$Lines,
        [string]$Name
    )

    $pattern = '^\s*(?:export\s+)?' + [regex]::Escape($Name) + '\s*=\s*(.*)$'
    $value = $null
    foreach ($line in $Lines) {
        $match = [regex]::Match($line, $pattern)
        if ($match.Success) {
            $value = $match.Groups[1].Value.Trim()
        }
    }

    if ($null -eq $value) {
        return $null
    }

    $singleQuoted = $value.Length -ge 2 -and $value.StartsWith("'") -and $value.EndsWith("'")
    $doubleQuoted = $value.Length -ge 2 -and $value.StartsWith('"') -and $value.EndsWith('"')
    if ($singleQuoted -or $doubleQuoted) {
        $value = $value.Substring(1, $value.Length - 2)
        if ($singleQuoted) {
            return $value.Replace("\'", "'")
        }
        return $value.Replace('\"', '"').Replace('\\', '\')
    }

    return $value
}

function Set-EnvironmentFileValue {
    param(
        [System.Collections.Generic.List[string]]$Lines,
        [string]$Name,
        [string]$Value
    )

    if ($Value -match '[\r\n]') {
        throw "Environment value for $Name contains a newline and cannot be persisted safely."
    }

    $literal = "'" + $Value.Replace("'", "\'") + "'"
    $pattern = '^\s*(?:export\s+)?' + [regex]::Escape($Name) + '\s*='
    $found = $false
    for ($index = 0; $index -lt $Lines.Count; $index++) {
        if ([regex]::IsMatch($Lines[$index], $pattern)) {
            $Lines[$index] = "$Name=$literal"
            $found = $true
        }
    }

    if (-not $found) {
        $Lines.Add("$Name=$literal")
    }
}

function Write-EnvironmentFile {
    param(
        [string]$Path,
        [System.Collections.Generic.List[string]]$Lines
    )

    $tempPath = "$Path.update.tmp"
    try {
        $existingAcl = $null
        if (Test-Path -LiteralPath $Path) {
            $existingAcl = Get-Acl -LiteralPath $Path
        }
        [System.IO.File]::WriteAllLines(
            $tempPath,
            $Lines.ToArray(),
            [System.Text.UTF8Encoding]::new($false)
        )
        if ($existingAcl) {
            Set-Acl -LiteralPath $tempPath -AclObject $existingAcl
        }
        Move-Item -LiteralPath $tempPath -Destination $Path -Force
        return $true
    } catch {
        if (Test-Path -LiteralPath $tempPath) {
            Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue
        }
        return $false
    }
}

function New-StrongEnvironmentSecret {
    $bytes = New-Object byte[] 32
    $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $generator.GetBytes($bytes)
    } finally {
        $generator.Dispose()
    }
    return [System.BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
}

function Get-ContainerEnvironmentValue {
    param(
        [string]$ContainerName,
        [string]$Name,
        [bool]$RequireHealthy = $false
    )

    $inspectOutput = & docker inspect $ContainerName 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $inspectOutput) {
        return $null
    }

    try {
        $containerInfo = @(
            ConvertFrom-Json -InputObject ($inspectOutput -join "`n") -ErrorAction Stop
        )
    } catch {
        Write-Host "  [WARNING] Could not read configuration metadata for container $ContainerName." -ForegroundColor Yellow
        return $null
    }

    if ($containerInfo.Count -eq 0 -or -not $containerInfo[0].Config.Env) {
        return $null
    }
    if ($RequireHealthy -and $containerInfo[0].State.Health.Status -ne "healthy") {
        return $null
    }

    $prefix = "$Name="
    foreach ($entry in $containerInfo[0].Config.Env) {
        if ($entry.StartsWith($prefix, [System.StringComparison]::Ordinal)) {
            return $entry.Substring($prefix.Length)
        }
    }

    return $null
}

function Sync-ProductionEnvironment {
    $envPath = Join-Path $repoRoot ".env"
    $envLines = New-Object 'System.Collections.Generic.List[string]'
    if (Test-Path -LiteralPath $envPath) {
        foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
            $envLines.Add($line)
        }
    }

    $changed = $false
    $environmentFileValue = Get-EnvironmentFileValue -Lines $envLines -Name "ENVIRONMENT"
    $environmentProcessValue = [System.Environment]::GetEnvironmentVariable("ENVIRONMENT", "Process")
    if (Test-UsableEnvironmentValue $environmentProcessValue) {
        $environmentValue = $environmentProcessValue
        $environmentSource = "process"
    } elseif (Test-UsableEnvironmentValue $environmentFileValue) {
        $environmentValue = $environmentFileValue
        $environmentSource = "file"
    } else {
        $environmentValue = "production"
        $environmentSource = "default"
    }

    if ($environmentSource -ne "file" -and
        (-not (Test-UsableEnvironmentValue $environmentFileValue) -or
         $environmentFileValue -ne $environmentValue)) {
        Set-EnvironmentFileValue -Lines $envLines -Name "ENVIRONMENT" -Value $environmentValue
        $changed = $true
    }
    if ($environmentSource -eq "file") {
        [System.Environment]::SetEnvironmentVariable("ENVIRONMENT", $null, "Process")
    } else {
        [System.Environment]::SetEnvironmentVariable("ENVIRONMENT", $environmentValue, "Process")
    }

    $requiredSecrets = @(
        [pscustomobject]@{ Name = "POSTGRES_PASSWORD"; Containers = @("smriti-api", "smriti-db") },
        [pscustomobject]@{ Name = "JWT_SECRET_KEY"; Containers = @("smriti-api") },
        [pscustomobject]@{ Name = "INTERNAL_SERVICE_KEY"; Containers = @("smriti-api") },
        [pscustomobject]@{ Name = "SGIP_VAULT_MASTER_KEY"; Containers = @("smriti-api") },
        [pscustomobject]@{ Name = "MSSQL_SA_PASSWORD"; Containers = @("smriti-mssql"); RequireHealthy = $true }
    )
    $unresolved = New-Object 'System.Collections.Generic.List[string]'

    foreach ($secret in $requiredSecrets) {
        $fileValue = Get-EnvironmentFileValue -Lines $envLines -Name $secret.Name
        $processValue = [System.Environment]::GetEnvironmentVariable($secret.Name, "Process")
        $resolvedValue = $null
        $valueSource = $null

        if (Test-UsableEnvironmentValue $processValue) {
            $resolvedValue = $processValue
            $valueSource = "process"
        } elseif (Test-UsableEnvironmentValue $fileValue) {
            $resolvedValue = $fileValue
            $valueSource = "file"
        } else {
            foreach ($containerName in $secret.Containers) {
                $candidate = Get-ContainerEnvironmentValue -ContainerName $containerName -Name $secret.Name -RequireHealthy ([bool]$secret.RequireHealthy)
                if (Test-UsableEnvironmentValue $candidate) {
                    $resolvedValue = $candidate
                    $valueSource = "container"
                    break
                }
            }
        }

        if (-not (Test-UsableEnvironmentValue $resolvedValue)) {
            $unresolved.Add($secret.Name)
            [System.Environment]::SetEnvironmentVariable($secret.Name, $null, "Process")
            continue
        }

        if ($valueSource -ne "file" -and
            (-not (Test-UsableEnvironmentValue $fileValue) -or $fileValue -ne $resolvedValue)) {
            Set-EnvironmentFileValue -Lines $envLines -Name $secret.Name -Value $resolvedValue
            $changed = $true
        }
        if ($valueSource -eq "file") {
            [System.Environment]::SetEnvironmentVariable($secret.Name, $null, "Process")
        } else {
            [System.Environment]::SetEnvironmentVariable($secret.Name, $resolvedValue, "Process")
        }
    }

    if ($changed) {
        if (-not (Write-EnvironmentFile -Path $envPath -Lines $envLines)) {
            Write-Host "  [FAIL] Could not safely save the recovered configuration to .env." -ForegroundColor Red
            return $false
        }
        Write-Host "  [OK] Preserved existing configuration and recovered missing values locally (secret values hidden)." -ForegroundColor Green
    }

    if ($unresolved.Count -gt 0) {
        Write-Host "  [FAIL] Could not safely recover these required values from the existing configuration or containers: $($unresolved -join ', ')." -ForegroundColor Red
        Write-Host "  No replacement secrets were generated; databases and encryption keys must not be rotated automatically." -ForegroundColor Yellow
        return $false
    }

    return $true
}

function Rotate-DefaultPostgresPassword {
    $envPath = Join-Path $repoRoot ".env"
    $envLines = New-Object 'System.Collections.Generic.List[string]'
    if (Test-Path -LiteralPath $envPath) {
        foreach ($line in [System.IO.File]::ReadAllLines($envPath)) {
            $envLines.Add($line)
        }
    }

    $configuredPassword = [System.Environment]::GetEnvironmentVariable("POSTGRES_PASSWORD", "Process")
    if (-not (Test-UsableEnvironmentValue $configuredPassword)) {
        $configuredPassword = Get-EnvironmentFileValue -Lines $envLines -Name "POSTGRES_PASSWORD"
    }
    if ($configuredPassword -cne "postgres") {
        return $true
    }

    $databasePassword = Get-ContainerEnvironmentValue -ContainerName "smriti-db" -Name "POSTGRES_PASSWORD"
    if ($databasePassword -cne $configuredPassword) {
        Write-Host "  [FAIL] The database's existing password cannot be verified; refusing to rotate it automatically." -ForegroundColor Red
        return $false
    }

    $databaseUser = Get-ContainerEnvironmentValue -ContainerName "smriti-db" -Name "POSTGRES_USER"
    if (-not (Test-UsableEnvironmentValue $databaseUser)) {
        $databaseUser = "postgres"
    }
    $configuredUser = [System.Environment]::GetEnvironmentVariable("POSTGRES_USER", "Process")
    if (-not (Test-UsableEnvironmentValue $configuredUser)) {
        $configuredUser = Get-EnvironmentFileValue -Lines $envLines -Name "POSTGRES_USER"
    }
    if ((Test-UsableEnvironmentValue $configuredUser) -and $configuredUser -cne $databaseUser) {
        Write-Host "  [FAIL] The configured PostgreSQL user does not match the existing database; refusing to rotate credentials." -ForegroundColor Red
        return $false
    }

    Write-Host "  [INFO] Securing the legacy default PostgreSQL credential; existing data will be preserved." -ForegroundColor Yellow
    docker compose up -d smriti-db
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] Could not start the existing PostgreSQL service for the credential update." -ForegroundColor Red
        return $false
    }

    $databaseReady = $false
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        $healthStatus = & docker inspect --format "{{.State.Health.Status}}" smriti-db 2>$null
        if ($LASTEXITCODE -eq 0 -and $healthStatus -and $healthStatus.Trim() -eq "healthy") {
            $databaseReady = $true
            break
        }
        Start-Sleep -Seconds 2
    }
    if (-not $databaseReady) {
        Write-Host "  [FAIL] PostgreSQL did not become healthy; no database password was changed." -ForegroundColor Red
        return $false
    }

    $newPassword = New-StrongEnvironmentSecret
    $quotedUser = $databaseUser.Replace('"', '""')
    $alterPasswordSql = "ALTER ROLE `"$quotedUser`" WITH PASSWORD '$newPassword';"
    $alterPasswordSql | docker compose exec -T smriti-db psql -U $databaseUser -d postgres -v ON_ERROR_STOP=1
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] PostgreSQL rejected the automatic credential update; .env was not changed." -ForegroundColor Red
        return $false
    }

    Set-EnvironmentFileValue -Lines $envLines -Name "POSTGRES_PASSWORD" -Value $newPassword
    $databaseUrl = Get-EnvironmentFileValue -Lines $envLines -Name "DATABASE_URL"
    $legacyUrlPattern = '^(?<prefix>[^:]+://[^:/\s]+:)postgres(?<suffix>@.*)$'
    if (Test-UsableEnvironmentValue $databaseUrl) {
        $databaseUrlMatch = [regex]::Match($databaseUrl, $legacyUrlPattern, [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
        if ($databaseUrlMatch.Success) {
            $updatedDatabaseUrl = $databaseUrlMatch.Groups["prefix"].Value + $newPassword + $databaseUrlMatch.Groups["suffix"].Value
            Set-EnvironmentFileValue -Lines $envLines -Name "DATABASE_URL" -Value $updatedDatabaseUrl
        }
    }
    if (-not (Write-EnvironmentFile -Path $envPath -Lines $envLines)) {
        $rollbackSql = "ALTER ROLE `"$quotedUser`" WITH PASSWORD '$configuredPassword';"
        $rollbackSql | docker compose exec -T smriti-db psql -U $databaseUser -d postgres -v ON_ERROR_STOP=1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  [FAIL] Could not save .env; the PostgreSQL password change was rolled back." -ForegroundColor Red
        } else {
            Write-Host "  [CRITICAL] Could not save .env or roll back PostgreSQL. Preserve the running database and contact support." -ForegroundColor Red
        }
        return $false
    }

    [System.Environment]::SetEnvironmentVariable("POSTGRES_PASSWORD", $newPassword, "Process")
    Write-Host "  [OK] Replaced the legacy PostgreSQL default with a generated secret stored locally in .env." -ForegroundColor Green
    return $true
}

if (-not $ReleasePackage) {
    Write-Host "`n[1/8] Pulling latest repository updates..." -ForegroundColor Yellow
    git merge --ff-only origin/smritiNX
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] Fast-forward update failed. No fallback pull was attempted; inspect Git status and recover before retrying." -ForegroundColor Red
        exit 1
    }
    Write-Host "  [OK] Git fast-forward update successful." -ForegroundColor Green
    $pulledScriptHash = (Get-FileHash -LiteralPath $updateScriptPath -Algorithm SHA256).Hash
    if ($pulledScriptHash -ne $updateScriptHash) {
        Write-Host "  [OK] Update script changed; restarting with the downloaded version..." -ForegroundColor Green
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $updateScriptPath
        exit $LASTEXITCODE
    }
} else {
    Write-Host "`n[1/8] Updating repository files safely inside the single application directory ($repoRoot)..." -ForegroundColor Yellow
}

# 2. Validate Compose Configuration
Write-Host "`n[2/8] Preserving and validating production configuration..." -ForegroundColor Yellow
if (-not (Sync-ProductionEnvironment)) {
    exit 1
}
docker compose config --quiet
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Docker Compose configuration is incomplete." -ForegroundColor Red
    Write-Host "  Review the Compose error above. No secrets were generated or database credentials rotated." -ForegroundColor Yellow
    exit 1
}
Write-Host "  [OK] Required Compose values are configured." -ForegroundColor Green

# 2.5. Upgrade PostgreSQL to exact 18.7 when an older cluster is detected.
Write-Host "`n[2.5/8] Enforcing PostgreSQL 18.7 upgrade policy..." -ForegroundColor Yellow
& powershell.exe -NoProfile -ExecutionPolicy Bypass `
    -File (Join-Path $PSScriptRoot "upgrade_postgres18.ps1") `
    -ComposeFile "docker-compose.yml" `
    -DatabaseService "smriti-db" `
    -DatabaseContainer "smriti-db"
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] PostgreSQL 18.7 upgrade bridge failed. Existing data was not replaced." -ForegroundColor Red
    exit 1
}

# 3. Rebuild Containers
Write-Host "`n[3/8] Rebuilding container images..." -ForegroundColor Yellow
docker compose build
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Docker build failed." -ForegroundColor Red
    exit 1
}

# Check production backend settings before changing running services.
Write-Host "`n[4/8] Checking production backend configuration..." -ForegroundColor Yellow
docker compose run --rm --no-deps `
    -e "POSTGRES_PASSWORD=smriti-update-preflight-only" `
    -e "DATABASE_URL=postgresql://postgres:smriti-update-preflight-only@smriti-db:5432/smritisys" `
    --entrypoint python smriti-api -c "from app.core.config import settings"
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Backend production settings are invalid. Running services were not restarted." -ForegroundColor Red
    exit 1
}
Write-Host "  [OK] Backend production settings passed validation." -ForegroundColor Green

# The previous release used this default. Change the actual role and local .env together.
Write-Host "`n[5/8] Securing legacy database credentials..." -ForegroundColor Yellow
if ($ReleasePackage) {
    Write-Host "  [OK] Credential rotation is disabled for this release update, as requested." -ForegroundColor Green
} elseif (-not (Rotate-DefaultPostgresPassword)) {
    exit 1
}

# 6. Restart Services Safely (Non-Destructive)
Write-Host "`n[6/8] Restarting services with preserved volumes..." -ForegroundColor Yellow
docker compose config --quiet
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Docker Compose configuration became invalid after credential migration." -ForegroundColor Red
    exit 1
}
docker compose up -d
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Failed to start services." -ForegroundColor Red
    exit 1
}

# 7. Canonical Database Bootstrap Engine (Control + Multi-Tenant Migrations & Seeding)
Write-Host "`n[7/8] Executing SMRITI Canonical Database Bootstrap Engine..." -ForegroundColor Yellow
$bootstrapOutput = docker compose exec -T smriti-api python -m app.db.bootstrap_engine 2>&1
if ($LASTEXITCODE -eq 0) {
    Write-Host "  [OK] Canonical database bootstrap completed (control plane & tenant databases verified)." -ForegroundColor Green
} else {
    Write-Host "  [FAIL] Database bootstrap failed." -ForegroundColor Red
    Write-Host ($bootstrapOutput | Out-String) -ForegroundColor Red
    exit 1
}

# 4b. Enforce Single-Location Default Mode across all tenant databases
Write-Host "  Setting single-location mode as default across all databases..." -ForegroundColor Gray
$tenantDbs = docker compose exec -T smriti-db psql -U postgres -d postgres -At -c "SELECT datname FROM pg_database WHERE datname LIKE 'smriti%' AND datistemplate=false;" 2>$null
if ($tenantDbs) {
    $dbList = $tenantDbs -split "`r?`n" | Where-Object { $_ -and $_.Trim() -ne "" }
    foreach ($tdb in $dbList) {
        $tdb = $tdb.Trim()
        docker compose exec -T smriti-db psql -U postgres -d $tdb -c "
            INSERT INTO feature_flags (id, uuid, key, name, category, description, is_global_enabled, company_overrides, is_active, is_deleted, version)
            VALUES ('ff_bin_loc_mgr','ff_bin_loc_mgr','BIN_LOCATION_MANAGEMENT','Bin Location Management','INVENTORY','Manage bins and locations',false,'{}'::jsonb,true,false,1)
            ON CONFLICT (key) DO UPDATE SET is_global_enabled=false, company_overrides='{}'::jsonb;
            UPDATE system_parameters SET val_boolean=false WHERE param_code='MultiLocationsPresent';
        " 2>$null | Out-Null
    }
}

# 8. Service Health Probe
Write-Host "`n[8/8] Running health verification..." -ForegroundColor Yellow
try {
    & "$PSScriptRoot\health.ps1"
} catch {
    Write-Host "  [FAIL] One or more post-update health checks failed." -ForegroundColor Red
    exit 1
}

Write-Host "=====================================================================" -ForegroundColor Green
Write-Host " SMRITI Retail OS update completed successfully!" -ForegroundColor Green
Write-Host "=====================================================================`n" -ForegroundColor Green
