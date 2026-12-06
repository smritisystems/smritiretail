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

    $shortCommit = $commit.Substring(0, 8)
    $timestamp = Get-Date -Format "yyyyMMddHHmmss"
    $stageName = "$sourceName-release-$shortCommit-$timestamp"
    $stagePath = Join-Path $sourceParent $stageName
    if (Test-Path -LiteralPath $stagePath) {
        throw "Release destination already exists; refusing to overwrite it: $stagePath"
    }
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

    foreach ($localConfig in @(".env", "smriti-config.json")) {
        $sourceConfig = Join-Path $sourceRoot $localConfig
        if (Test-Path -LiteralPath $sourceConfig -PathType Leaf) {
            Copy-Item -LiteralPath $sourceConfig -Destination (Join-Path $stagePath $localConfig) -Force
        }
    }

    $sourceUploads = Join-Path $sourceRoot "static\uploads"
    if (Test-Path -LiteralPath $sourceUploads) {
        $uploadItem = Get-Item -LiteralPath $sourceUploads -Force
        if (($uploadItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
            throw "The local static\uploads path is a reparse point; refusing to copy data outside the checkout."
        }
        $stageUploads = Join-Path $stagePath "static\uploads"
        New-Item -ItemType Directory -Path $stageUploads -Force | Out-Null
        & robocopy $sourceUploads $stageUploads /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /XJ /NP /NFL /NDL /NJH /NJS
        if ($LASTEXITCODE -ge 8) {
            throw "Could not preserve local uploads (robocopy exit code $LASTEXITCODE)."
        }
    }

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

    Write-Host "Release staged at: $stagePath"
    Write-Host "Release commit: $commit"
    if ($StageOnly) {
        Write-Host "Stage-only mode: no Docker containers or databases were changed."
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

    $databaseVolume = Get-DockerVolumeName -Container $database -Destination "/var/lib/postgresql"
    $legacyDatabaseVolume = Get-DockerVolumeName -Container $database -Destination "/var/lib/postgresql/data"
    $configuredDatabaseVolume = Get-EnvFileValue -Path (Join-Path $stagePath ".env") -Name "POSTGRES_VOLUME_NAME" -DefaultValue "smriti_db_volume"
    if ($databaseVolume -eq $configuredDatabaseVolume) {
        Write-Host "Verified PostgreSQL volume $configuredDatabaseVolume at the PostgreSQL 18 data mount."
    } elseif ($legacyDatabaseVolume -eq $configuredDatabaseVolume) {
        $databaseUser = Get-EnvFileValue -Path (Join-Path $stagePath ".env") -Name "POSTGRES_USER" -DefaultValue "postgres"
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

    $backupVolume = Get-EnvFileValue -Path (Join-Path $stagePath ".env") -Name "BACKUP_VOLUME_NAME" -DefaultValue "smriti_backup_volume"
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
    $configuredMssqlVolume = Get-EnvFileValue -Path (Join-Path $stagePath ".env") -Name "MSSQL_VOLUME_NAME" -DefaultValue "smriti_mssql_volume"
    if (-not [string]::IsNullOrWhiteSpace($mssqlVolume) -and $mssqlVolume -ne $configuredMssqlVolume) {
        throw "The configured SQL Server volume does not match the existing volume; refusing to risk a data fork."
    }
    & docker volume inspect $configuredMssqlVolume *> $null
    if ($LASTEXITCODE -ne 0) {
        throw "Required SQL Server volume $configuredMssqlVolume does not exist."
    }

    $env:COMPOSE_PROJECT_NAME = $composeProject
    Push-Location $stagePath
    try {
        & docker compose config --quiet
        if ($LASTEXITCODE -ne 0) {
            throw "The staged release has an invalid Docker Compose configuration."
        }

        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $stagePath "scripts\update.ps1") -ReleasePackage
        if ($LASTEXITCODE -ne 0) {
            throw "The staged update failed. The original checkout was retained at $sourceRoot."
        }
    } finally {
        Pop-Location
    }

    $envTempPath = Join-Path $sourceRoot ".env.release.tmp"
    try {
        Copy-Item -LiteralPath (Join-Path $stagePath ".env") -Destination $envTempPath -Force
        Move-Item -LiteralPath $envTempPath -Destination $envPath -Force
    } catch {
        throw "Services updated, but the local launcher could not synchronize the updated .env. Keep the staged release at $stagePath and contact support."
    }

    Write-Host "Update completed successfully. Previous checkout retained at: $sourceRoot"
    Write-Host "Active release directory: $stagePath"
} catch {
    Write-Host "[FAIL] $($_.Exception.Message)" -ForegroundColor Red
    Write-Host "The original checkout was not merged, reset, or deleted." -ForegroundColor Yellow
    if ($stagePath -and (Test-Path -LiteralPath $stagePath)) {
        Write-Host "Staged directory retained for inspection: $stagePath" -ForegroundColor Yellow
    }
    exit 1
} finally {
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}
