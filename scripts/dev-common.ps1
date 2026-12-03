$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$RunDirectory = Join-Path $ProjectRoot '.run'
$FinanceDirectory = Join-Path $ProjectRoot 'services/financial-data'
$AgentDirectory = Join-Path $ProjectRoot 'apps/agent-server'
$WebDirectory = Join-Path $ProjectRoot 'apps/web'
$VenvPython = Join-Path $FinanceDirectory '.venv/Scripts/python.exe'

function Get-DevBindings {
    $configPath = Join-Path $PSScriptRoot 'dev-config.mjs'
    $result = & node $configPath --bindings
    if ($LASTEXITCODE -ne 0) { throw 'Invalid development configuration. Check the root .env.' }
    return ($result | ConvertFrom-Json)
}

function Enter-DevLock {
    New-Item -ItemType Directory -Path $RunDirectory -Force | Out-Null
    try {
        return [IO.File]::Open((Join-Path $RunDirectory 'services.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        throw 'Another FinScope setup, start or stop command is running.'
    }
}

function Get-ServiceRecordPath([string]$Name) {
    return (Join-Path $RunDirectory "$Name.pid")
}

function Get-ManagedProcess([string]$Name) {
    $recordPath = Get-ServiceRecordPath $Name
    if (-not (Test-Path -LiteralPath $recordPath)) { return }
    $record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
    $process = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq $record.name -and
        [string]$process.StartTime.ToUniversalTime().Ticks -eq $record.started) { return $process }
}

function Stop-ManagedService([string]$Name) {
    $recordPath = Get-ServiceRecordPath $Name
    $process = Get-ManagedProcess $Name
    if ($process) {
        # A Windows virtualenv launcher can have a Python child. Stop only this verified tree.
        $result = & taskkill.exe /PID $process.Id /T /F 2>&1
        if ($LASTEXITCODE -ne 0 -and (Get-ManagedProcess $Name)) {
            throw "Unable to stop FinScope $Name process tree. $result"
        }
        if (-not $process.WaitForExit(5000)) { throw "FinScope $Name did not exit." }
        Write-Host "Stopped $Name (PID $($process.Id))."
    }
    if (Test-Path -LiteralPath $recordPath) { Remove-Item -LiteralPath $recordPath }
}

function Get-ServiceOrigin($Binding) {
    return "http://$($Binding.host):$($Binding.port)"
}

function Get-ServiceHealth([string]$Name, $Binding) {
    $origin = Get-ServiceOrigin $Binding
    $params = @{ UseBasicParsing = $true; TimeoutSec = 8; MaximumRedirection = 0 }
    switch ($Name) {
        'finance' {
            $result = Invoke-RestMethod @params -Uri "$origin/health"
            if ($result.service -ne 'financial-data' -or $result.status -ne 'ok' -or $result.sqlite -ne 'ok') {
                throw 'FastAPI or SQLite health check failed.'
            }
            return $result
        }
        'agent' {
            $result = Invoke-RestMethod @params -Uri "$origin/api/health"
            if ($result.service -ne 'agent-server' -or $result.node -ne 'ok' -or -not $result.pi.ready) {
                throw 'Node or Pi health check failed.'
            }
            return $result
        }
        'web' {
            $result = Invoke-WebRequest @params -Uri "$origin/"
            if ($result.StatusCode -ne 200 -or $result.Content -notlike '*<div id="root"></div>*') {
                throw 'React entry page health check failed.'
            }
            return $result.StatusCode
        }
    }
}

function Test-AggregateHealth($Bindings) {
    $params = @{ UseBasicParsing = $true; TimeoutSec = 70; MaximumRedirection = 0 }
    $result = Invoke-RestMethod @params -Uri "$(Get-ServiceOrigin $Bindings.agent)/api/system/status"
    if ($result.node -ne 'ok' -or -not $result.pi.ready -or $result.financial.fastapi -ne 'ok' -or
        $result.financial.sqlite -ne 'ok' -or $result.phase -ne 'STEP 01') {
        throw "Node aggregate health check failed. FastAPI=$($result.financial.fastapi), SQLite=$($result.financial.sqlite), code=$($result.financial.code)"
    }
    $proxied = Invoke-RestMethod @params -Uri "$(Get-ServiceOrigin $Bindings.web)/api/system/status"
    if ($proxied.node -ne 'ok' -or -not $proxied.pi.ready -or $proxied.financial.fastapi -ne 'ok' -or
        $proxied.financial.sqlite -ne 'ok' -or $proxied.phase -ne 'STEP 01') {
        throw 'Vite proxy aggregate health check failed.'
    }
}
