<#
.SYNOPSIS
  Run the microservice production stack on this machine (fully isolated from
  the real Supabase database and Render: own Postgres, RabbitMQ, Redis).

.EXAMPLE
  .\deploy\scripts\local.ps1 up          # build + start everything, print URLs
  .\deploy\scripts\local.ps1 frontend    # Next.js dev server against the local gateway
  .\deploy\scripts\local.ps1 status
  .\deploy\scripts\local.ps1 logs core-service
  .\deploy\scripts\local.ps1 import      # refresh local data from Supabase (read-only there)
  .\deploy\scripts\local.ps1 stop        # stop containers, keep data
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('up', 'stop', 'status', 'logs', 'frontend', 'import', 'help')]
  [string]$Command = 'help',
  [Parameter(Position = 1)]
  [string]$Service,
  [switch]$NoBuild,
  [switch]$Yes
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$DeployDir = Join-Path $RepoRoot 'deploy'
$EnvFile = Join-Path $DeployDir '.env.local-test'
$ComposeArgs = @('compose', '-f', 'docker-compose.prod.yml', '-f', 'docker-compose.local-test.yml', '--env-file', '.env.local-test')
$Services = @('core-service', 'notification-service', 'billing-service', 'ai-service', 'interview-service', 'gateway', 'postgres', 'rabbitmq', 'redis')

function Write-Step([string]$Text) { Write-Host "==> $Text" -ForegroundColor Cyan }

function Invoke-Compose {
  param([string[]]$Arguments)
  Push-Location $DeployDir
  try {
    & docker @ComposeArgs @Arguments
    if ($LASTEXITCODE -ne 0) { throw "docker compose $($Arguments -join ' ') failed (exit $LASTEXITCODE)" }
  } finally { Pop-Location }
}

# `docker info` writes to stderr when the daemon is down; with $ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 turns that into a terminating error, so probe with 'Continue'.
function Test-DockerRunning {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    docker info 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
  } catch {
    return $false
  } finally {
    $ErrorActionPreference = $previous
  }
}

function Assert-Docker {
  if (Test-DockerRunning) { return }
  $desktop = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
  if (-not (Test-Path $desktop)) { throw 'Docker is not running and Docker Desktop was not found.' }
  Write-Step 'Starting Docker Desktop...'
  Start-Process $desktop
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 3
    if (Test-DockerRunning) { return }
  }
  throw 'Docker did not start within 3 minutes.'
}

function Assert-EnvFile {
  if (Test-Path $EnvFile) { return }
  Write-Step 'Creating deploy/.env.local-test from backend/.env and ai-service/.env'
  node (Join-Path $PSScriptRoot 'make-local-env.js')
  if ($LASTEXITCODE -ne 0) { throw 'Could not create deploy/.env.local-test' }
}

function Assert-Branch {
  $branch = git -C $RepoRoot rev-parse --abbrev-ref HEAD
  if ($branch -ne 'feat/microservice-split') {
    Write-Warning "Current branch is '$branch'. The microservice stack lives on feat/microservice-split."
  }
}

function Get-EnvValue([string]$File, [string]$Name) {
  $line = Get-Content $File | Where-Object { $_ -match "^$Name=" } | Select-Object -First 1
  if (-not $line) { return $null }
  return ($line -replace "^$Name=", '').Trim('"', "'", ' ')
}

function Show-Status {
  Invoke-Compose @('ps', '--format', 'table {{.Service}}\t{{.Status}}')
}

function Show-Urls {
  $rabbitPassword = Get-EnvValue $EnvFile 'RABBITMQ_PASSWORD'
  Write-Host ''
  Write-Host 'Local microservice stack is up:' -ForegroundColor Green
  Write-Host '  API (gateway)      http://127.0.0.1:8088/api        health: /api/health'
  Write-Host '  Interview service  http://127.0.0.1:8089'
  Write-Host '  RabbitMQ queues    off-by-default UI; list queues with: docker compose ... exec rabbitmq rabbitmqctl list_queues (enable the UI: see deploy/README.md)'
  Write-Host '  Postgres           127.0.0.1:5434  user: postgres   DBs: core_db, billing_db, notification_db'
  Write-Host ''
  Write-Host 'Next: .\deploy\scripts\local.ps1 frontend   then open http://localhost:3000 (localhost, not 127.0.0.1)'
  if (-not $rabbitPassword) { Write-Warning 'RABBITMQ_PASSWORD missing in deploy/.env.local-test' }
}

function Wait-Healthy {
  Write-Step 'Waiting for services to become healthy...'
  for ($i = 0; $i -lt 60; $i++) {
    Push-Location $DeployDir
    try { $rows = & docker @ComposeArgs ps --format '{{.Service}}={{.Health}}' } finally { Pop-Location }
    $pending = $rows | Where-Object { $_ -match '=(starting|unhealthy)$' }
    if (-not $pending) { return }
    Start-Sleep -Seconds 5
  }
  Write-Warning 'Some services are still not healthy:'
  Show-Status
}

switch ($Command) {
  'up' {
    Assert-Branch
    Assert-Docker
    Assert-EnvFile
    if ($NoBuild) {
      Write-Step 'Starting containers'
      Invoke-Compose @('up', '-d')
    } else {
      Write-Step 'Building images and starting containers (first run takes a few minutes)'
      Invoke-Compose @('up', '-d', '--build')
    }
    Wait-Healthy
    Show-Status
    Show-Urls
  }
  'stop' {
    Write-Step 'Stopping containers (data is kept)'
    Invoke-Compose @('stop')
  }
  'status' { Show-Status }
  'logs' {
    if ($Service -and ($Services -notcontains $Service)) { throw "Unknown service '$Service'. One of: $($Services -join ', ')" }
    $logArgs = @('logs', '-f', '--tail', '200')
    if ($Service) { $logArgs += $Service }
    Invoke-Compose $logArgs
  }
  'frontend' {
    $env:NEXT_PUBLIC_API_URL = 'http://127.0.0.1:8088/api'
    Write-Step "Frontend with NEXT_PUBLIC_API_URL=$($env:NEXT_PUBLIC_API_URL) -> open http://localhost:3000"
    npm --prefix (Join-Path $RepoRoot 'frontend') run dev
  }
  'import' {
    Assert-Docker
    Assert-EnvFile
    $supabaseUrl = Get-EnvValue (Join-Path $RepoRoot 'backend\.env') 'DIRECT_URL'
    if (-not $supabaseUrl) { throw 'DIRECT_URL not found in backend/.env (Supabase session pooler URL).' }
    if (-not $Yes) {
      Write-Host 'This replaces ALL data in the LOCAL databases (core_db, billing_db, notification_db)'
      Write-Host 'with a fresh copy from Supabase. Supabase itself is only read.'
      $answer = Read-Host 'Continue? (y/N)'
      if ($answer -notin @('y', 'Y', 'yes')) { Write-Host 'Cancelled.'; return }
    }
    # Git Bash, not WSL's C:\Windows\System32\bash.exe (no Docker/psql paths there).
    $bash = @(
      'C:\Program Files\Git\bin\bash.exe',
      (Get-Command bash -All -ErrorAction SilentlyContinue | Where-Object { $_.Source -notmatch 'System32' } | Select-Object -First 1 -ExpandProperty Source)
    ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $bash) { throw 'Git Bash not found (needed for the import script).' }
    $env:SUPABASE_DB_URL = $supabaseUrl
    $env:COMPOSE_FILES = '-f docker-compose.prod.yml -f docker-compose.local-test.yml --env-file .env.local-test'
    try {
      & $bash (Join-Path $DeployDir 'scripts/import-from-supabase.sh')
      if ($LASTEXITCODE -ne 0) { throw "Import failed (exit $LASTEXITCODE)" }
    } finally {
      Remove-Item Env:SUPABASE_DB_URL -ErrorAction SilentlyContinue
      Remove-Item Env:COMPOSE_FILES -ErrorAction SilentlyContinue
    }
  }
  default {
    Get-Help $PSCommandPath -Examples
  }
}
