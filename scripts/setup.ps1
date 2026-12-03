[CmdletBinding()]
param([string]$PythonCommand = 'python')

. (Join-Path $PSScriptRoot 'dev-common.ps1')

$nodeVersion = & node --version
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 24) {
    throw 'Node.js 24 or newer is required.'
}
Get-Command npm.cmd -ErrorAction Stop | Out-Null
& $PythonCommand -c 'import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)'
if ($LASTEXITCODE -ne 0) { throw 'Python 3.12 or newer is required.' }

$lock = Enter-DevLock
try {
    foreach ($name in @('web', 'agent', 'finance')) {
        if (Get-ManagedProcess $name) { throw 'Stop the running FinScope services before reinstalling dependencies.' }
    }
    $envPath = Join-Path $ProjectRoot '.env'
    if (-not (Test-Path -LiteralPath $envPath)) {
        [IO.File]::Copy((Join-Path $ProjectRoot '.env.example'), $envPath, $false)
    }
    Get-DevBindings | Out-Null

    foreach ($directory in @($WebDirectory, $AgentDirectory)) {
        & npm.cmd --prefix $directory ci --no-fund --no-audit
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed for $directory" }
    }

    if (-not (Test-Path -LiteralPath $VenvPython)) {
        & $PythonCommand -m venv (Join-Path $FinanceDirectory '.venv')
        if ($LASTEXITCODE -ne 0) { throw 'Python virtual environment creation failed.' }
    }
    & $VenvPython -m pip --disable-pip-version-check install -r (Join-Path $FinanceDirectory 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
    Write-Host 'FinScope dependencies and development configuration are ready.'
} finally {
    $lock.Dispose()
}
