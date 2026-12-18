# Builds the NerdLab Windows installer with Inno Setup:
#   dist\NerdLab-setup.exe
# bundling nerdlab.exe (release) + official herdr-core (herdr-core.exe, conpty,
# notices) in <app>\core\<core version>. Requires:
#   - .\nerdlab\build.ps1 -Release already built (or it builds it if missing with -Build)
#   - Inno Setup 6 (ISCC.exe in PATH or in %LOCALAPPDATA%\Programs\Inno Setup 6)
#
# The bundled core is always the one pinned in nerdlab\installer\core.json
# (version, url and sha256), not "the newest of the day": two builds of the same
# version ship the same core. To move to the newest published core:
#   .\nerdlab\installer\build-installer.ps1 -UpdateCore    (rewrites core.json and exits)
# and commit core.json.
#
# Usage:  .\nerdlab\installer\build-installer.ps1 -Version 0.1.1

param(
    [string] $Version = "0.1.1",
    [switch] $Build,
    [string] $NerdLabExe = "",
    [switch] $UpdateCore
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$pinFile = Join-Path $PSScriptRoot 'core.json'

if ($UpdateCore) {
    $latest = Invoke-RestMethod -Uri 'https://releases.herdr.dev/core/latest.json' -TimeoutSec 30
    $target = $latest.targets.'windows-x86_64'
    if (-not $target) { throw 'herdr-core latest.json has no windows-x86_64' }
    $pin = [ordered]@{ version = $latest.version; url = $target.url; sha256 = $target.sha256.ToLowerInvariant() }
    Set-Content -LiteralPath $pinFile -Value ($pin | ConvertTo-Json) -Encoding ASCII
    Write-Host "core.json pinned to herdr-core $($latest.version)"
    exit 0
}
$dist = Join-Path $root 'dist'
$payload = Join-Path $dist 'installer\payload'
$built = Join-Path $root 'target\release\nerdlab.exe'
if ($NerdLabExe) { $built = (Resolve-Path -LiteralPath $NerdLabExe).Path }

if (-not $NerdLabExe -and ($Build -or -not (Test-Path -LiteralPath $built))) {
    Write-Host 'Building release...'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & (Join-Path $root 'nerdlab\build.ps1') -Release } finally { $ErrorActionPreference = $prevEap }
    if ($LASTEXITCODE -ne 0) { throw "build.ps1 -Release failed ($LASTEXITCODE)" }
}
if (-not (Test-Path -LiteralPath $built)) { throw "$built does not exist" }

# Official herdr-core (Windows x64): the one pinned in core.json, verified with its sha256.
$pin = Get-Content -LiteralPath $pinFile -Raw | ConvertFrom-Json
if ($pin.version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw "core.json: invalid version '$($pin.version)'" }
# Never older than the minimum the app works with.
$min = (Get-Content -LiteralPath (Join-Path $root 'distribution\core-version') -Raw).Trim()
if ([version]$pin.version -lt [version]$min) { throw "core.json pins herdr-core $($pin.version), but the app needs $min or newer (run -UpdateCore)" }
$cache = Join-Path $dist 'cache'
New-Item -ItemType Directory -Force -Path $cache, $payload | Out-Null
$zip = Join-Path $cache "herdr-core-$($pin.version)-windows-x86_64.zip"
$need = $true
if (Test-Path -LiteralPath $zip) {
    $have = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $need = $have -ne $pin.sha256.ToLowerInvariant()
}
if ($need) {
    & curl.exe -fsSL --max-time 300 -o $zip $pin.url
    if ($LASTEXITCODE -ne 0) { throw "Could not download herdr-core: $($pin.url)" }
    $have = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($have -ne $pin.sha256.ToLowerInvariant()) { throw 'The herdr-core zip does not match the sha256 in core.json' }
}

if (Test-Path -LiteralPath (Join-Path $payload 'core')) { Remove-Item -LiteralPath (Join-Path $payload 'core') -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $payload 'core') | Out-Null
Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $payload 'core') -Force
if (-not (Test-Path -LiteralPath (Join-Path $payload 'core\herdr-core.exe'))) { throw 'The herdr-core zip does not contain herdr-core.exe' }

Copy-Item -LiteralPath $built -Destination (Join-Path $payload 'nerdlab.exe') -Force
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $payload 'LICENSE') -Force
Copy-Item -LiteralPath (Join-Path $root 'THIRD-PARTY-NOTICES') -Destination (Join-Path $payload 'THIRD-PARTY-NOTICES') -Force
# herdr-core is Apache-2.0: its license travels with the binaries.
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $payload 'core\LICENSE-herdr-core.txt') -Force
@{ version = $pin.version; url = $pin.url; sha256 = $pin.sha256 } | ConvertTo-Json |
    Set-Content -LiteralPath (Join-Path $payload 'core\core-info.json') -Encoding UTF8

$iscc = (Get-Command ISCC.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $iscc) {
    $candidates = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup*'), 'C:\Program Files (x86)\Inno Setup*', 'C:\Program Files\Inno Setup*' -Recurse -Filter ISCC.exe -ErrorAction SilentlyContinue
    $iscc = $candidates | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $iscc) { throw 'ISCC.exe (Inno Setup 6) not found. Install Inno Setup 6 or add ISCC.exe to PATH.' }

$iss = Join-Path $PSScriptRoot 'NerdLab.iss'
& $iscc "/DAppVersion=$Version" "/DCoreVersion=$($pin.version)" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC failed ($LASTEXITCODE)" }

$setup = Join-Path $dist 'NerdLab-setup.exe'
if (-not (Test-Path -LiteralPath $setup)) { throw "$setup was not created" }
$distExe = Join-Path $dist 'nerdlab.exe'
if ((Resolve-Path -LiteralPath $built).Path -ne $distExe) {
    Copy-Item -LiteralPath $built -Destination $distExe -Force
}
$hash = { param($p) (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() }
Set-Content -LiteralPath (Join-Path $dist 'nerdlab.exe.sha256') -Value ("{0}  nerdlab.exe" -f (& $hash (Join-Path $dist 'nerdlab.exe'))) -Encoding ASCII
Set-Content -LiteralPath (Join-Path $dist 'NerdLab-setup.exe.sha256') -Value ("{0}  NerdLab-setup.exe" -f (& $hash $setup)) -Encoding ASCII
Write-Host "Done: $setup (nerdlab $Version, herdr-core $($pin.version))"
