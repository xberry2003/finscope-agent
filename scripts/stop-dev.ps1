[CmdletBinding()]
param([ValidateSet('all', 'finance', 'agent', 'web')][string]$Service = 'all')

. (Join-Path $PSScriptRoot 'dev-common.ps1')

$selected = if ($Service -eq 'all') { @('web', 'agent', 'finance') } else { @($Service) }
$lock = Enter-DevLock
$failed = $false
try {
    foreach ($name in $selected) {
        try { Stop-ManagedService $name } catch { $failed = $true; Write-Warning $_.Exception.Message }
    }
} finally {
    $lock.Dispose()
}
if ($failed) { throw 'One or more FinScope services could not be stopped.' }
