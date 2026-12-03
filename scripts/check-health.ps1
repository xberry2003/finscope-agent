[CmdletBinding()]
param()

. (Join-Path $PSScriptRoot 'dev-common.ps1')

$bindings = Get-DevBindings
$failed = $false
foreach ($name in @('web', 'agent', 'finance')) {
    try {
        Get-ServiceHealth $name $bindings.$name | Out-Null
        Write-Host "$name healthy at $(Get-ServiceOrigin $bindings.$name)"
    } catch {
        $failed = $true
        Write-Warning "$name health check failed. $($_.Exception.Message)"
    }
}
try {
    Test-AggregateHealth $bindings
    Write-Host 'Node aggregate and Vite proxy health checks passed.'
} catch {
    $failed = $true
    Write-Warning $_.Exception.Message
}
if ($failed) { throw 'FinScope health check failed.' }
