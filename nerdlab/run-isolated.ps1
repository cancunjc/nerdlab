# Opens the NerdLab build isolated from your real Herdr: its own data
# folder, its own config/state and its own herdr-core session. It is the same
# recipe upstream uses in scripts/bench.py.
#
# Usage:  .\nerdlab\run-isolated.ps1            # development build
#         .\nerdlab\run-isolated.ps1 -Release   # optimized build
#         .\nerdlab\run-isolated.ps1 -Fresh     # deletes the isolated folder first
# Isolated data stays in %TEMP%\nerdlab-home.

param([switch] $Release, [switch] $Fresh)

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root $(if ($Release) { 'target\release\nerdlab.exe' } else { 'target\debug\nerdlab.exe' })
if (-not (Test-Path $exe)) { Write-Error "$exe does not exist; run .\nerdlab\build.ps1 first"; exit 1 }

$sandbox = Join-Path $env:TEMP 'nerdlab-home'
if ($Fresh -and (Test-Path $sandbox)) { Remove-Item $sandbox -Recurse -Force }
New-Item -ItemType Directory -Force $sandbox | Out-Null

# If launched from a Herdr terminal, these variables point to the real core.
foreach ($key in 'HC_SOCKET', 'HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE') {
    Remove-Item "env:$key" -ErrorAction SilentlyContinue
}
$env:HERDR_APP_HOME = Join-Path $sandbox 'home'
$env:XDG_CONFIG_HOME = Join-Path $sandbox 'config'
$env:XDG_STATE_HOME = Join-Path $sandbox 'state'
$env:HC_SESSION = 'nerdlab-test'
# herdr-core does not create its state folder: without it, it cannot save new terminals.
New-Item -ItemType Directory -Force (Join-Path $env:XDG_STATE_HOME "herdr-core\$env:HC_SESSION") | Out-Null
$env:HERDR_APP_NO_UPDATE = '1'

$process = Start-Process $exe -WorkingDirectory $root -PassThru
Write-Host "Isolated NerdLab: PID $($process.Id), data in $sandbox"
