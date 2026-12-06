$ErrorActionPreference = "Stop"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker CLI is required for the PostgreSQL upgrade integration test."
}

$token = [Guid]::NewGuid().ToString("N").Substring(0, 10)
$project = "smriti-pg18-upgrade-test-$token"
$root = Join-Path $env:TEMP $project
$scripts = Join-Path $root "scripts"
$composeFile = Join-Path $root "docker-compose.yml"
$sourceVolume = "${project}_source"
$container = "${project}-db"
$sourceMajor = 16
$sourceImage = "postgres:{0}-alpine" -f $sourceMajor
$composeName = "smriti_pg18_upgrade_test_$token"
$oldCompose = @"
services:
  smriti-db:
    image: $sourceImage
    container_name: $container
    environment:
      POSTGRES_USER: `${POSTGRES_USER}
      POSTGRES_PASSWORD: `${POSTGRES_PASSWORD}
      POSTGRES_DB: `${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: [CMD-SHELL, 'pg_isready -U postgres -d upgrade_test']
      interval: 2s
      timeout: 2s
      retries: 30
  smriti-web:
    image: alpine:3.20
    command: ["sh", "-c", "sleep 600"]
    volumes:
      - smriti-app-data:/tmp/data
  smriti-api:
    image: alpine:3.20
    command: ["sh", "-c", "sleep 600"]
    volumes:
      - smriti-api-data:/tmp/data
volumes:
  pgdata:
    name: `${POSTGRES_VOLUME_NAME}
  smriti-app-data:
    name: $($project)_app_data
  smriti-api-data:
    name: $($project)_api_data
"@

try {
    New-Item -ItemType Directory -Path $scripts -Force | Out-Null
    Copy-Item (Join-Path $PSScriptRoot "upgrade_postgres18.ps1") $scripts
    Copy-Item (Join-Path $PSScriptRoot "postgres18.7-manifest.json") $scripts

    $envContent = @"
POSTGRES_USER=postgres
POSTGRES_PASSWORD=UpgradeTest-$token-Only
POSTGRES_DB=upgrade_test
POSTGRES_VOLUME_NAME=$sourceVolume
"@
    [System.IO.File]::WriteAllText(
        (Join-Path $root ".env"),
        $envContent,
        [System.Text.UTF8Encoding]::new($false)
    )
    [System.IO.File]::WriteAllText(
        $composeFile,
        $oldCompose,
        [System.Text.UTF8Encoding]::new($false)
    )

    $env:COMPOSE_PROJECT_NAME = $composeName
    docker compose -f $composeFile up -d smriti-db smriti-web smriti-api
    if ($LASTEXITCODE -ne 0) {
        throw "Could not start the isolated PostgreSQL $sourceMajor source."
    }

    $healthy = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $health = docker inspect $container --format "{{.State.Health.Status}}" 2>$null
        if ($health -eq "healthy") {
            $healthy = $true
            break
        }
        Start-Sleep -Seconds 2
    }
    if (-not $healthy) {
        throw "The isolated PostgreSQL source did not become healthy."
    }

    $stableConnections = 0
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        $probe = docker compose -f $composeFile exec -T smriti-db psql `
            -U postgres -d upgrade_test -At -c "SELECT 1" 2>&1
        if ($LASTEXITCODE -eq 0 -and ($probe | Out-String).Trim() -eq "1") {
            $stableConnections++
            if ($stableConnections -ge 3) {
                break
            }
        }
        else {
            $stableConnections = 0
        }
        Start-Sleep -Seconds 2
    }
    if ($stableConnections -lt 3) {
        throw "The isolated PostgreSQL source did not accept stable SQL connections."
    }

    docker compose -f $composeFile exec -T smriti-db psql `
        -U postgres -d upgrade_test -v ON_ERROR_STOP=1 `
        -c "CREATE TABLE migration_probe (value text); INSERT INTO migration_probe VALUES ('preserved'); CREATE ROLE migration_probe_role LOGIN PASSWORD 'upgrade-test-role-password';"
    if ($LASTEXITCODE -ne 0) {
        throw "Could not seed the isolated PostgreSQL source."
    }

    $manifest = Get-Content -LiteralPath (Join-Path $scripts "postgres18.7-manifest.json") -Raw |
        ConvertFrom-Json
    $newCompose = @"
services:
  smriti-db:
    image: $($manifest.docker_image)
    container_name: $container
    environment:
      POSTGRES_USER: `${POSTGRES_USER}
      POSTGRES_PASSWORD: `${POSTGRES_PASSWORD}
      POSTGRES_DB: `${POSTGRES_DB}
    volumes:
      - pgdata:/var/lib/postgresql
    healthcheck:
      test: [CMD-SHELL, 'pg_isready -U `${POSTGRES_USER} -d `${POSTGRES_DB} && psql -U `${POSTGRES_USER} -d `${POSTGRES_DB} -tAc "SHOW server_version_num" | grep -Eq "^18[0-9]{4}$"']
      interval: 2s
      timeout: 2s
      retries: 30
  smriti-web:
    image: alpine:3.20
    command: ["sh", "-c", "sleep 600"]
    volumes:
      - smriti-app-data:/tmp/data
  smriti-api:
    image: alpine:3.20
    command: ["sh", "-c", "sleep 600"]
    volumes:
      - smriti-api-data:/tmp/data
volumes:
  pgdata:
    name: `${POSTGRES_VOLUME_NAME}
  smriti-app-data:
    name: $($project)_app_data
  smriti-api-data:
    name: $($project)_api_data
"@
    [System.IO.File]::WriteAllText(
        $composeFile,
        $newCompose,
        [System.Text.UTF8Encoding]::new($false)
    )

    & powershell.exe -NoProfile -ExecutionPolicy Bypass `
        -File (Join-Path $scripts "upgrade_postgres18.ps1") `
        -ComposeFile $composeFile `
        -DatabaseService "smriti-db" `
        -DatabaseContainer $container `
        -DumpDirectory (Join-Path $root "backup")
    if ($LASTEXITCODE -ne 0) {
        throw "The PostgreSQL upgrade bridge returned exit code $LASTEXITCODE."
    }

    $serverVersion = docker compose -f $composeFile exec -T smriti-db psql `
        -U postgres -d postgres -At -c "SHOW server_version_num;"
    if ($LASTEXITCODE -ne 0 -or ($serverVersion | Out-String).Trim() -ne "180007") {
        throw "The migrated cluster is not PostgreSQL 18.7."
    }

    $migratedValue = docker compose -f $composeFile exec -T smriti-db psql `
        -U postgres -d upgrade_test -At -c "SELECT value FROM migration_probe;"
    if ($LASTEXITCODE -ne 0 -or ($migratedValue | Out-String).Trim() -ne "preserved") {
        throw "The migration probe row was not restored."
    }

    $migratedRole = docker compose -f $composeFile exec -T smriti-db psql `
        -U postgres -d postgres -At `
        -c "SELECT rolname FROM pg_roles WHERE rolname = 'migration_probe_role';"
    if ($LASTEXITCODE -ne 0 -or ($migratedRole | Out-String).Trim() -ne "migration_probe_role") {
        throw "The migration probe role was not restored."
    }

    foreach ($service in @("smriti-web", "smriti-api")) {
        $serviceContainer = docker compose -f $composeFile ps -aq $service
        if ($serviceContainer) {
            $isRunning = docker inspect $serviceContainer --format "{{.State.Running}}"
            if ($isRunning -ne "false") {
                throw "Application service $service was not stopped during migration."
            }
        }
    }

    Write-Host "PostgreSQL upgrade integration test passed: $serverVersion" -ForegroundColor Green
}
finally {
    $cleanupErrorPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    if (Test-Path -LiteralPath $composeFile) {
        docker compose -f $composeFile down 2>&1 | Out-Null
    }
    docker rm -f $container 2>&1 | Out-Null

    $volumeCandidates = @($sourceVolume, "${project}_app_data", "${project}_api_data")
    $testVolumes = docker volume ls -q --filter "name=$sourceVolume"
    foreach ($volume in @($volumeCandidates) + @($testVolumes)) {
        if (
            $volume -eq $sourceVolume -or
            $volume -eq "${project}_app_data" -or
            $volume -eq "${project}_api_data" -or
            $volume.StartsWith("${sourceVolume}_pg")
        ) {
            docker volume rm $volume 2>&1 | Out-Null
        }
    }

    if (Test-Path -LiteralPath $root) {
        Remove-Item -LiteralPath $root -Recurse -Force
    }
    Remove-Item Env:\COMPOSE_PROJECT_NAME -ErrorAction SilentlyContinue
    $ErrorActionPreference = $cleanupErrorPreference
}
