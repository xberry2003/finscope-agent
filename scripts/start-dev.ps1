[CmdletBinding()]
param([ValidateSet('all', 'finance', 'agent', 'web')][string]$Service = 'all')

. (Join-Path $PSScriptRoot 'dev-common.ps1')

$bindings = Get-DevBindings
$node = (Get-Command node.exe -ErrorAction Stop).Source
$launch = @{
    finance = @{ exe = $VenvPython; args = '-m app'; directory = $FinanceDirectory }
    agent = @{ exe = $node; args = 'src/server.ts'; directory = $AgentDirectory }
    web = @{ exe = $node; args = 'node_modules/vite/bin/vite.js'; directory = $WebDirectory }
}
$selected = if ($Service -eq 'all') { @('finance', 'agent', 'web') } else { @($Service) }
$started = [Collections.Generic.List[string]]::new()
$lock = Enter-DevLock
try {
    foreach ($name in $selected) {
        $binding = $bindings.$name
        $origin = Get-ServiceOrigin $binding
        $recordPath = Get-ServiceRecordPath $name
        if (Get-ManagedProcess $name) {
            Get-ServiceHealth $name $binding | Out-Null
            Write-Host "$name already healthy at $origin"
            continue
        }
        $portProbe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $binding.port)
        try { $portProbe.Start() } catch { throw "Port $($binding.port) is unavailable for $name." }
        finally { $portProbe.Stop() }

        $spec = $launch[$name]
        $process = Start-Process -FilePath $spec.exe -ArgumentList $spec.args -WorkingDirectory $spec.directory `
            -RedirectStandardOutput (Join-Path $RunDirectory "$name.stdout.log") `
            -RedirectStandardError (Join-Path $RunDirectory "$name.stderr.log") -WindowStyle Hidden -PassThru
        if ($process.HasExited) { throw "$name exited during launch. See .run/$name.stderr.log." }
        $record = @{ pid = $process.Id; started = [string]$process.StartTime.ToUniversalTime().Ticks; name = $process.ProcessName }
        try {
            [IO.File]::WriteAllText("$recordPath.tmp", ($record | ConvertTo-Json -Compress))
            Move-Item -LiteralPath "$recordPath.tmp" -Destination $recordPath -Force
        } catch {
            if (-not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F | Out-Null }
            throw
        }
        $started.Add($name)

        $deadline = [DateTime]::UtcNow.AddSeconds(30)
        while ($true) {
            if (-not (Get-ManagedProcess $name)) { throw "$name exited. See .run/$name.stderr.log." }
            try {
                Get-ServiceHealth $name $binding | Out-Null
                break
            } catch {
                if ([DateTime]::UtcNow -ge $deadline) { throw "$name is not healthy. See .run/$name.stderr.log. $($_.Exception.Message)" }
                Start-Sleep -Milliseconds 300
            }
        }
        Write-Host "$name healthy at $origin"
    }
    if ($Service -eq 'all') {
        Test-AggregateHealth $bindings
        Write-Host 'Full health chain verified through Vite and Node.'
    }
} catch {
    for ($index = $started.Count - 1; $index -ge 0; $index--) {
        try { Stop-ManagedService $started[$index] } catch { Write-Warning $_.Exception.Message }
    }
    throw
} finally {
    $lock.Dispose()
}
