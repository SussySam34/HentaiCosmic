param([int]$StartPort = 8790)
$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
function Test-PortAvailable([int]$candidatePort) {
    $probe = $null
    try {
        $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $candidatePort)
        $probe.ExclusiveAddressUse = $true
        $probe.Start()
        return $true
    } catch {
        return $false
    } finally {
        if ($probe) { $probe.Stop() }
    }
}

function Test-ExistingAnimeCosmicServer([int]$candidatePort) {
    $candidateUrl = "http://127.0.0.1:$candidatePort/home/index.html"
    try {
        $response = Invoke-WebRequest -Uri $candidateUrl -TimeoutSec 3 -UseBasicParsing
        return $response.StatusCode -eq 200 -and
            $response.Headers["X-Anime-Cosmic-Local-Version"] -eq "hanimu-v2" -and
            $response.Content -match 'HentaiCosmic home'
    } catch {
        return $false
    }
}

$port = $null
$reuseExistingServer = $false
$endPort = $StartPort + 15
for ($candidatePort = $StartPort; $candidatePort -le $endPort; $candidatePort += 1) {
    if (Test-PortAvailable $candidatePort) {
        $port = $candidatePort
        break
    }

    if (Test-ExistingAnimeCosmicServer $candidatePort) {
        $port = $candidatePort
        $reuseExistingServer = $true
        break
    }
}

if ($null -eq $port) {
    throw "No free local port is available between $StartPort and $endPort. Close an app using those ports and try again."
}

$serverUrl = "http://127.0.0.1:$port/home/index.html"
if ($reuseExistingServer) {
    Write-Host "HentaiCosmic is already running on port $port. Opening it now."
    Start-Process $serverUrl
    return
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$nodePath = if ($nodeCommand) { $nodeCommand.Source } else { $null }

if (-not $nodePath) {
    $nodeCandidates = @(
        (Join-Path $env:ProgramFiles "nodejs\node.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe"),
        (Join-Path $env:USERPROFILE ".cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe")
    )
    $nodePath = $nodeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

if (-not $nodePath) {
    throw "Node.js was not found. Install the Node.js LTS version from https://nodejs.org, reopen this launcher, and try again."
}

$serverLogSuffix = Get-Date -Format "yyyyMMdd-HHmmss"
$serverOutputLog = Join-Path ([System.IO.Path]::GetTempPath()) ("anime-cosmic-server-" + $serverLogSuffix + ".out.log")
$serverErrorLog = Join-Path ([System.IO.Path]::GetTempPath()) ("anime-cosmic-server-" + $serverLogSuffix + ".err.log")
$serverScript = Join-Path $projectRoot "dev-server.js"
$previousPort = [Environment]::GetEnvironmentVariable("PORT", "Process")

# dev-server.js accepts PORT for manual use; pass the free port selected above to this launch.
$env:PORT = [string]$port
try {
    $serverProcess = Start-Process `
        -FilePath $nodePath `
        -ArgumentList @($serverScript) `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput $serverOutputLog `
        -RedirectStandardError $serverErrorLog `
        -PassThru
} finally {
    if ($null -eq $previousPort) {
        Remove-Item Env:PORT -ErrorAction SilentlyContinue
    } else {
        $env:PORT = $previousPort
    }
}

for ($attempt = 0; $attempt -lt 40; $attempt += 1) {
    Start-Sleep -Milliseconds 250
    $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) { break }
}
if (-not $listener) {
    $serverProcess.Refresh()
    $diagnostics = @()
    if (Test-Path -LiteralPath $serverErrorLog) {
        $diagnostics += Get-Content -LiteralPath $serverErrorLog -Raw -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $serverOutputLog) {
        $diagnostics += Get-Content -LiteralPath $serverOutputLog -Raw -ErrorAction SilentlyContinue
    }
    $diagnosticText = ($diagnostics -join "`n").Trim()
    if (-not $diagnosticText) {
        $diagnosticText = "No startup output was captured. Logs: $serverOutputLog and $serverErrorLog"
    }
    if ($serverProcess.HasExited) {
        throw "HentaiCosmic server exited with code $($serverProcess.ExitCode) before opening port $port.`n$diagnosticText"
    }
    Stop-Process -Id $serverProcess.Id -Force -ErrorAction SilentlyContinue
    throw "HentaiCosmic server is still running but port $port did not open.`n$diagnosticText"
}

Start-Process $serverUrl
