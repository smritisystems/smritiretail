param(
    [switch]$StageOnly
)

$ErrorActionPreference = "Stop"
$sourceRoot = Split-Path -Parent $PSScriptRoot
$sourceRoot = [System.IO.Path]::GetFullPath($sourceRoot)
$sourceParent = Split-Path -Parent $sourceRoot
$sourceName = Split-Path -Leaf $sourceRoot
$envPath = Join-Path $sourceRoot ".env"

function Invoke-Git {
    param([string[]]$Arguments)

    $output = & git @Arguments 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw "Git command failed: $($output -join "`n")"
    }
    return $output
}

function Get-EnvFileValue {
    param(
        [string]$Path,
        [string]$Name,
        [string]$DefaultValue = ""
    )

    if (-not (Test-Path -LiteralPath $Path)) {
        return $DefaultValue
    }
    $pattern = '^\s*(?:export\s+)?' + [regex]::Escape($Name) + '\s*=\s*(.*)$'
    foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
        $match = [regex]::Match($line, $pattern)
        if ($match.Success) {
            $value = $match.Groups[1].Value.Trim()
            if ($value.Length -ge 2 -and
                (($value.StartsWith('"') -and $value.EndsWith('"')) -or
                 ($value.StartsWith("'") -and $value.EndsWith("'")))) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            return $value
        }
    }
    return $DefaultValue
}

function Get-DockerContainer {
    param(
        [string]$ContainerName,
        [bool]$Required = $true
    )

    $inspection = & docker inspect $ContainerName 2>$null
    if ($LASTEXITCODE -ne 0) {
        if ($Required) {
            throw "Required container $ContainerName could not be inspected."
        }
        return $null
    }

    try {
        $containers = @(ConvertFrom-Json -InputObject ($inspection -join [Environment]::NewLine) -ErrorAction Stop)
    } catch {
        throw "Docker returned invalid inspection data for container $ContainerName."
    }
    if ($containers.Count -ne 1) {
        throw "Docker returned an unexpected number of inspection results for container $ContainerName."
    }
    return $containers[0]
}

function Get-DockerComposeProject {
    param([object]$Container)

    $projectLabel = $Container.Config.Labels.PSObject.Properties["com.docker.compose.project"]
    if ($null -eq $projectLabel) {
        return ""
    }
    return [string]$projectLabel.Value
}

function Get-DockerVolumeName {
    param(
        [object]$Container,
        [string]$Destination
    )

    $mount = $Container.Mounts |
        Where-Object { $_.Type -eq "volume" -and $_.Destination -eq $Destination } |
        Select-Object -First 1
    if ($null -eq $mount) {
        return ""
    }
    return [string]$mount.Name
}

function Assert-ContainerBelongsToProject {
    param(
        [string]$ContainerName,
        [string]$ProjectName,
        [bool]$Required
    )

    $container = Get-DockerContainer -ContainerName $ContainerName -Required:$Required
    if ($null -eq $container) {
        return
    }
    if (-not [bool]$container.State.Running) {
        throw "Container $ContainerName is not running; refusing to update."
    }

    $containerProject = Get-DockerComposeProject -Container $container
    if ($containerProject -ne $ProjectName) {
        throw "Container $ContainerName belongs to a different or unknown Compose project; refusing to replace it."
    }
}

if (-not (Test-Path -LiteralPath $envPath)) {
    throw "The local .env file is missing. Nothing was staged or changed."
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git is required to download the private release."
}

$remote = (Invoke-Git -Arguments @("-C", $sourceRoot, "remote", "get-url", "origin") | Out-String).Trim()
$allowedRemote = '^(?:https://github\.com/smritisystems/smritiretail(?:\.git)?|git@github\.com:smritisystems/smritiretail(?:\.git)?)$'
if ($remote -notmatch $allowedRemote) {
    throw "The origin URL is not the expected SMRITI Retail GitHub repository; refusing to fetch."
}

$tempRoot = Join-Path $env:TEMP ("smriti-release-" + [guid]::NewGuid().ToString("N"))
$clonePath = Join-Path $tempRoot "repository"
$archivePath = Join-Path $tempRoot "release.zip"
$stagePath = ""

try {
    New-Item -ItemType Directory -Path $tempRoot -ErrorAction Stop | Out-Null
    Write-Host "Fetching sanitized smritiNX release from the private repository..."
    Invoke-Git -Arguments @(
        "clone", "--quiet", "--depth", "1", "--single-branch",
        "--branch", "smritiNX", $remote, $clonePath
    ) | Out-Null

    $commit = (Invoke-Git -Arguments @("-C", $clonePath, "rev-parse", "HEAD") | Out-String).Trim()
    if ($commit -notmatch '^[0-9a-f]{40}$') {
        throw "The fetched release commit ID is invalid."
    }

    $trackedPaths = Invoke-Git -Arguments @("-C", $clonePath, "ls-tree", "-r", "--name-only", "HEAD")
    $forbiddenPaths = @($trackedPaths | Where-Object {
        $_ -match '(?i)(?:^|/)[^/]+\.(?:pem|key|p12|pfx)$' -or
        $_ -match '(?i)(?:^|/)(?:backups?|Backup)/.*\.(?:sql|dump)$'
    })
    if ($forbiddenPaths.Count -gt 0) {
        throw "The remote branch contains a prohibited private key or database backup; release staging was refused."
    }

    Invoke-Git -Arguments @("-C", $clonePath, "archive", "--format=zip", "--output=$archivePath", "HEAD") | Out-Null
    if (-not (Test-Path -LiteralPath $archivePath)) {
        throw "Git did not produce the release archive."
    }

    # Stage strictly inside $env:TEMP so the customer keeps a single application directory only.
    $stagePath = Join-Path $tempRoot "stage"
    New-Item -ItemType Directory -Path $stagePath -ErrorAction Stop | Out-Null
    Expand-Archive -LiteralPath $archivePath -DestinationPath $stagePath -ErrorAction Stop

    $excludedRoots = @("artifacts", "audit", "exports", "backups", "Backup")
    $excludedRootSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    $excludedCount = 0
    foreach ($root in $excludedRoots) {
        $rootPrefix = "$root/"
        $rootFiles = @($trackedPaths | Where-Object { $_.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase) })
        if ($rootFiles.Count -gt 0) {
            [void]$excludedRootSet.Add($root)
            $excludedCount += $rootFiles.Count
            $rootPath = Join-Path $stagePath $root
            if (Test-Path -LiteralPath $rootPath) {
                Remove-Item -LiteralPath $rootPath -Recurse -Force
            }
        }
    }

    $excludedFiles = @($trackedPaths | Where-Object {
        $_ -match '(?i)\.(?:xlsx|xls|docx|pptx|pdf)$' -or
        $_ -match '(?i)(?:^|/)(?:audit_output|audit_report|pytest_output|test_results|validation_report)[^/]*\.(?:csv|json|md|txt)$' -or
        $_ -match '(?i)(?:^|/)[^/]*(?:_audit_report|_audit_summary|_test_results)[^/]*\.(?:csv|json|md|txt)$'
    })
    foreach ($relativePath in $excludedFiles) {
        $relativeRoot = ($relativePath -split '/', 2)[0]
        if ($excludedRootSet.Contains($relativeRoot)) {
            continue
        }
        $absolutePath = [System.IO.Path]::GetFullPath((Join-Path $stagePath ($relativePath -replace '/', '\')))
        $stagePrefix = $stagePath.TrimEnd('\') + '\'
        if (-not $absolutePath.StartsWith($stagePrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "A release file path escaped the staging directory; refusing to remove it."
        }
        if (Test-Path -LiteralPath $absolutePath -PathType Leaf) {
            Remove-Item -LiteralPath $absolutePath -Force
            $excludedCount++
        }
    }
    if ($excludedCount -gt 0) {
        Write-Host "Excluded $excludedCount office-document and audit/test artifact files from the client package."
    }

    Write-Host "Release prepared in temporary staging directory (single target directory: $sourceRoot)"
    Write-Host "Release commit: $commit"
    if ($StageOnly) {
        Write-Host "Stage-only mode: temporary staging verified at $stagePath; no application files, Docker containers, or databases were changed."
        exit 0
    }

    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        throw "Docker is required to apply the staged release."
    }

    $database = Get-DockerContainer -ContainerName "smriti-db"
    if (-not [bool]$database.State.Running) {
        throw "The existing smriti-db container is not running; refusing to update."
    }
    $databaseHealth = ""
    if ($null -ne $database.State.Health) {
        $databaseHealth = [string]$database.State.Health.Status
    }
    if ($databaseHealth -ne "healthy") {
        throw "The existing PostgreSQL container is not healthy; refusing to update."
    }

    $composeProject = Get-DockerComposeProject -Container $database
    if ([string]::IsNullOrWhiteSpace($composeProject)) {
        throw "Could not determine the existing Compose project; refusing to risk creating a separate database."
    }
    foreach ($container in @("smriti-api", "smriti-web")) {
        Assert-ContainerBelongsToProject -ContainerName $container -ProjectName $composeProject -Required $true
    }
    Assert-ContainerBelongsToProject -ContainerName "smriti-mssql" -ProjectName $composeProject -Required $false

    if (-not (Test-Path -LiteralPath (Join-Path $stagePath "scripts\update.ps1")) -or
        -not (Test-Path -LiteralPath (Join-Path $stagePath "docker-compose.yml"))) {
        throw "The downloaded release is missing required update files."
    }

    $manifest = [ordered]@{
        branch = "smritiNX"
        commit = $commit
        created_utc = [DateTime]::UtcNow.ToString("o")
    }
    $manifestPath = Join-Path $stagePath ".smriti-release.json"
    [System.IO.File]::WriteAllText(
        $manifestPath,
        ($manifest | ConvertTo-Json -Depth 3),
        [System.Text.UTF8Encoding]::new($false)
    )

    $databaseVolume = Get-DockerVolumeName -Container $database -Destination "/var/lib/postgresql"
    $legacyDatabaseVolume = Get-DockerVolumeName -Container $database -Destination "/var/lib/postgresql/data"
    $configuredDatabaseVolume = Get-EnvFileValue -Path $envPath -Name "POSTGRES_VOLUME_NAME" -DefaultValue "smriti_db_volume"
    if ($databaseVolume -eq $configuredDatabaseVolume) {
        Write-Host "Verified PostgreSQL volume $configuredDatabaseVolume at the PostgreSQL 18 data mount."
    } elseif ($legacyDatabaseVolume -eq $configuredDatabaseVolume) {
        $databaseUser = Get-EnvFileValue -Path $envPath -Name "POSTGRES_USER" -DefaultValue "postgres"
        $sourceVersionOutput = & docker exec smriti-db psql -U $databaseUser -d postgres -At -c "SHOW server_version_num;" 2>$null
        $sourceVersion = 0
        if ($LASTEXITCODE -ne 0 -or
            -not [int]::TryParse(($sourceVersionOutput | Out-String).Trim(), [ref]$sourceVersion)) {
            throw "Could not verify the PostgreSQL version for the legacy data mount; refusing to update."
        }
        $sourceMajor = [int][math]::Floor($sourceVersion / 10000)
        if ($sourceMajor -notin @(15, 16, 17)) {
            throw "The legacy PostgreSQL data mount is supported only for the verified 15-to-18.7 migration; refusing to update."
        }
        Write-Host "Verified legacy PostgreSQL volume $configuredDatabaseVolume and source major $sourceMajor; the release migration bridge will create the PostgreSQL 18.7 target volume."
    } else {
        throw "The configured PostgreSQL volume does not match the running database volume; refusing to risk a data fork."
    }

    $backupVolume = Get-EnvFileValue -Path $envPath -Name "BACKUP_VOLUME_NAME" -DefaultValue "smriti_backup_volume"
    $volumeNames = & docker volume ls -q 2>$null
    if ($LASTEXITCODE -ne 0) {
        throw "Could not enumerate Docker volumes; refusing to alter the backup mount."
    }
    if ($volumeNames -notcontains $backupVolume) {
        $apiContainer = Get-DockerContainer -ContainerName "smriti-api"
        $backupMount = @($apiContainer.Mounts |
            Where-Object { $_.Destination -eq "/app/backups" } |
            Select-Object -First 1)
        if ($backupMount.Count -eq 0 -or $backupMount[0].Type -ne "bind") {
            throw "Required external backup volume $backupVolume is missing and no legacy bind-mounted backup directory can be preserved."
        }

        $backupSource = [System.IO.Path]::GetFullPath([string]$backupMount[0].Source).TrimEnd('\')
        $expectedBackupSource = [System.IO.Path]::GetFullPath((Join-Path $sourceRoot "backend\backups")).TrimEnd('\')
        if (-not $backupSource.Equals($expectedBackupSource, [System.StringComparison]::OrdinalIgnoreCase)) {
            throw "The legacy backup bind mount does not point to the expected local backend\backups directory; refusing to create a different backup target."
        }
        if (-not (Test-Path -LiteralPath $backupSource -PathType Container)) {
            throw "The legacy backup bind-mount source is unavailable; refusing to replace it."
        }

        $backupSourceItem = Get-Item -LiteralPath $backupSource -Force
        $backupSourceItems = @(Get-ChildItem -LiteralPath $backupSource -Recurse -Force)
        if (($backupSourceItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0 -or
            @($backupSourceItems | Where-Object {
                ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0
            }).Count -gt 0) {
            throw "The legacy backup bind directory contains a reparse point; refusing to copy data outside its source."
        }
        $backupFileCount = @($backupSourceItems | Where-Object { -not $_.PSIsContainer }).Count

        & docker volume create $backupVolume | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Could not create external backup volume $backupVolume; the legacy backup directory was left unchanged."
        }
        & docker run --rm `
            -v "${backupSource}:/source:ro" `
            -v "${backupVolume}:/backup" `
            alpine:3.20 sh -c "cp -a /source/. /backup/"
        if ($LASTEXITCODE -ne 0) {
            throw "Could not copy the legacy backup directory into $backupVolume; the original bind directory was left unchanged."
        }

        $copiedFileCountText = & docker run --rm `
            -v "${backupVolume}:/backup:ro" `
            alpine:3.20 sh -c "find /backup -type f | wc -l"
        $copiedFileCount = 0
        if ($LASTEXITCODE -ne 0 -or
            -not [int]::TryParse(($copiedFileCountText | Out-String).Trim(), [ref]$copiedFileCount) -or
            $copiedFileCount -ne $backupFileCount) {
            throw "The backup volume copy verification failed; the original bind directory was left unchanged."
        }
        Write-Host "Created external backup volume $backupVolume and verified $copiedFileCount existing backup file(s); the original bind directory remains unchanged."
    }

    $mssqlContainer = Get-DockerContainer -ContainerName "smriti-mssql" -Required:$false
    $mssqlVolume = ""
    if ($null -ne $mssqlContainer) {
        $mssqlVolume = Get-DockerVolumeName -Container $mssqlContainer -Destination "/var/opt/mssql"
    }
    $configuredMssqlVolume = Get-EnvFileValue -Path $envPath -Name "MSSQL_VOLUME_NAME" -DefaultValue "smriti_mssql_volume"
    if (-not [string]::IsNullOrWhiteSpace($mssqlVolume) -and $mssqlVolume -ne $configuredMssqlVolume) {
        throw "The configured SQL Server volume does not match the existing volume; refusing to risk a data fork."
    }
    & docker volume inspect $configuredMssqlVolume *> $null
    if ($LASTEXITCODE -ne 0) {
        throw "Required SQL Server volume $configuredMssqlVolume does not exist."
    }

    $env:COMPOSE_PROJECT_NAME = $composeProject

    # Create the mandatory pre-update DB backup BEFORE modifying any file in $sourceRoot.
    # If the running smriti-api container's /workspace bind mount pointed to a deleted release folder,
    # run an ephemeral compose job mounting the single directory ($sourceRoot) or temporary stage cleanly.
    Write-Host "`n[PRE-UPDATE] Creating mandatory verified database backup..."
    Push-Location $sourceRoot
    try {
        & docker exec smriti-api test -f /workspace/scripts/auto_migrate.py 2>$null
        if ($LASTEXITCODE -eq 0) {
            & docker exec -i smriti-api python /workspace/scripts/auto_migrate.py --db all --backup-only
        } elseif (Test-Path -LiteralPath (Join-Path $sourceRoot "scripts\auto_migrate.py")) {
            Write-Host "  [INFO] Existing container /workspace mount was missing scripts/auto_migrate.py; running backup from single directory ($sourceRoot)..."
            & docker compose run --rm --no-deps --entrypoint python smriti-api `
                /workspace/scripts/auto_migrate.py --db all --backup-only
        } else {
            Write-Host "  [INFO] Running backup via staged auto_migrate.py into single directory ($sourceRoot)..."
            & docker compose run --rm --no-deps -v "${stagePath}\scripts\auto_migrate.py:/workspace/scripts/auto_migrate.py:ro" --entrypoint python smriti-api `
                /workspace/scripts/auto_migrate.py --db all --backup-only
        }
        if ($LASTEXITCODE -ne 0) {
            throw "Verified pre-update database backup failed. Update aborted; directory ($sourceRoot) was not modified."
        }
    } finally {
        Pop-Location
    }

    # Sync sanitized release files into the single target directory ($sourceRoot), preserving local state.
    Write-Host "Updating single directory in-place: $sourceRoot"
    $excludeDirs = @(
        (Join-Path $sourceRoot ".git"),
        (Join-Path $sourceRoot "static\uploads"),
        (Join-Path $sourceRoot "backend\backups"),
        (Join-Path $sourceRoot "logs"),
        (Join-Path $sourceRoot "node_modules"),
        (Join-Path $sourceRoot ".venv"),
        (Join-Path $sourceRoot ".pytest_cache")
    )
    $robocopyArgs = @(
        $stagePath, $sourceRoot,
        "/E", "/COPY:DAT", "/DCOPY:DAT", "/R:2", "/W:1", "/NP", "/NFL", "/NDL", "/NJH", "/NJS",
        "/XD"
    ) + $excludeDirs + @("/XF", ".env", ".env.*", "smriti-config.json")
    & robocopy @robocopyArgs
    if ($LASTEXITCODE -ge 8) {
        throw "Could not synchronize clean release into $sourceRoot (robocopy exit code $LASTEXITCODE)."
    }

    Push-Location $sourceRoot
    try {
        & docker compose config --quiet
        if ($LASTEXITCODE -ne 0) {
            throw "The updated release has an invalid Docker Compose configuration."
        }

        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $sourceRoot "scripts\update.ps1") -ReleasePackage -PreBackupCompleted
        if ($LASTEXITCODE -ne 0) {
            throw "The single-directory release update failed inside $sourceRoot."
        }
    } finally {
        Pop-Location
    }

    Write-Host "Update completed successfully in single directory: $sourceRoot"
} catch {
    Write-Host "[FAIL] $($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally {
    if (-not $StageOnly -and (Test-Path -LiteralPath $tempRoot)) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
}
