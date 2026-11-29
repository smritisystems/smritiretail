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
        $tempPath = "$envPath.update.tmp"
        try {
            $existingAcl = $null
            if (Test-Path -LiteralPath $envPath) {
                $existingAcl = Get-Acl -LiteralPath $envPath
            }
            [System.IO.File]::WriteAllLines(
                $tempPath,
                $envLines.ToArray(),
                [System.Text.UTF8Encoding]::new($false)
            )
            if ($existingAcl) {
                Set-Acl -LiteralPath $tempPath -AclObject $existingAcl
            }
            Move-Item -LiteralPath $tempPath -Destination $envPath -Force
            Write-Host "  [OK] Preserved existing configuration and recovered missing values locally (secret values hidden)." -ForegroundColor Green
        } catch {
            if (Test-Path -LiteralPath $tempPath) {
                Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue
            }
            Write-Host "  [FAIL] Could not safely save the recovered configuration to .env." -ForegroundColor Red
            return $false
        }
    }

    if ($unresolved.Count -gt 0) {
        Write-Host "  [FAIL] Could not safely recover these required values from the existing configuration or containers: $($unresolved -join ', ')." -ForegroundColor Red
        Write-Host "  No replacement secrets were generated; databases and encryption keys must not be rotated automatically." -ForegroundColor Yellow
        return $false
    }

    return $true
}

# 1. Pull Git Repository Updates
Write-Host "`n[1/6] Pulling latest repository updates..." -ForegroundColor Yellow
# Discard transient runtime log changes so git pull is never blocked
git checkout -- backend/app/logs/*.jsonl 2>$null
git pull origin smritiNX
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [WARNING] 'git pull origin smritiNX' returned status $LASTEXITCODE. Trying default 'git pull'..." -ForegroundColor Yellow
    git pull
}
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [WARNING] Git pull reported non-zero status. Proceeding with local code..." -ForegroundColor Yellow
} else {
    Write-Host "  [OK] Git pull successful." -ForegroundColor Green
    $pulledScriptHash = (Get-FileHash -LiteralPath $updateScriptPath -Algorithm SHA256).Hash
    if ($pulledScriptHash -ne $updateScriptHash) {
        Write-Host "  [OK] Update script changed; restarting with the downloaded version..." -ForegroundColor Green
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $updateScriptPath
        exit $LASTEXITCODE
    }
}

# 2. Validate Compose Configuration
Write-Host "`n[2/6] Preserving and validating production configuration..." -ForegroundColor Yellow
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

# 3. Rebuild Containers
Write-Host "`n[3/6] Rebuilding container images..." -ForegroundColor Yellow
docker compose build
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Docker build failed." -ForegroundColor Red
    exit 1
}

# 4. Restart Services Safely (Non-Destructive)
Write-Host "`n[4/6] Restarting services with preserved volumes..." -ForegroundColor Yellow
docker compose up -d
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [FAIL] Failed to start services." -ForegroundColor Red
    exit 1
}

# 5. Canonical Database Bootstrap Engine (Control + Multi-Tenant Migrations & Seeding)
Write-Host "`n[5/6] Executing SMRITI Canonical Database Bootstrap Engine..." -ForegroundColor Yellow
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

# 6. Service Health Probe
Write-Host "`n[6/6] Running health verification..." -ForegroundColor Yellow
& "$PSScriptRoot\health.ps1"

Write-Host "=====================================================================" -ForegroundColor Green
Write-Host " SMRITI Retail OS update completed successfully!" -ForegroundColor Green
Write-Host "=====================================================================`n" -ForegroundColor Green
