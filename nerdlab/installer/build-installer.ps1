# Arma el instalador Windows de NerdLab con Inno Setup:
#   dist\NerdLab-setup.exe
# empaquetando nerdlab.exe (release) + herdr-core oficial (herdr-core.exe, hc.exe,
# conpty, avisos) en <app>\core. Requiere:
#   - .\nerdlab\build.ps1 -Release ya compilado (o lo compila si falta con -Build)
#   - Inno Setup 6 (ISCC.exe en el PATH o en %LOCALAPPDATA%\Programs\Inno Setup 6)
#
# Uso:  .\nerdlab\installer\build-installer.ps1 -Version 0.1.1

param(
    [string] $Version = "0.1.1",
    [switch] $Build,
    [string] $CoreUrl = "",
    [string] $NerdLabExe = ""
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$dist = Join-Path $root 'dist'
$payload = Join-Path $dist 'installer\payload'
$built = Join-Path $root 'target\release\nerdlab.exe'
if ($NerdLabExe) { $built = (Resolve-Path -LiteralPath $NerdLabExe).Path }

if (-not $NerdLabExe -and ($Build -or -not (Test-Path -LiteralPath $built))) {
    Write-Host 'Compilando release...'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & (Join-Path $root 'nerdlab\build.ps1') -Release } finally { $ErrorActionPreference = $prevEap }
    if ($LASTEXITCODE -ne 0) { throw "build.ps1 -Release fallo ($LASTEXITCODE)" }
}
if (-not (Test-Path -LiteralPath $built)) { throw "No existe $built" }

# herdr-core oficial (Windows x64), verificado con el sha256 de su latest.json.
$latest = Invoke-RestMethod -Uri 'https://releases.herdr.dev/core/latest.json' -TimeoutSec 30
$target = $latest.targets.'windows-x86_64'
if (-not $target) { throw 'herdr-core latest.json no trae windows-x86_64' }
$url = if ($CoreUrl) { $CoreUrl } else { $target.url }
$cache = Join-Path $dist 'cache'
New-Item -ItemType Directory -Force -Path $cache, $payload | Out-Null
$zip = Join-Path $cache "herdr-core-$($latest.version)-windows-x86_64.zip"
$need = $true
if (Test-Path -LiteralPath $zip) {
    $have = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    $need = $have -ne $target.sha256.ToLowerInvariant()
}
if ($need) {
    & curl.exe -fsSL --max-time 300 -o $zip $url
    if ($LASTEXITCODE -ne 0) { throw "No se pudo descargar herdr-core: $url" }
    $have = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($have -ne $target.sha256.ToLowerInvariant()) { throw 'El zip de herdr-core no coincide con su sha256' }
}

if (Test-Path -LiteralPath (Join-Path $payload 'core')) { Remove-Item -LiteralPath (Join-Path $payload 'core') -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $payload 'core') | Out-Null
Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $payload 'core') -Force
if (-not (Test-Path -LiteralPath (Join-Path $payload 'core\herdr-core.exe'))) { throw 'El zip de herdr-core no contiene herdr-core.exe' }

Copy-Item -LiteralPath $built -Destination (Join-Path $payload 'nerdlab.exe') -Force
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $payload 'LICENSE') -Force
Copy-Item -LiteralPath (Join-Path $root 'THIRD-PARTY-NOTICES') -Destination (Join-Path $payload 'THIRD-PARTY-NOTICES') -Force
# herdr-core es Apache-2.0: su licencia viaja con los binarios.
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $payload 'core\LICENSE-herdr-core.txt') -Force
@{ version = $latest.version; url = $target.url; sha256 = $target.sha256 } | ConvertTo-Json |
    Set-Content -LiteralPath (Join-Path $payload 'core\core-info.json') -Encoding UTF8

$iscc = (Get-Command ISCC.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $iscc) {
    $candidates = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup*'), 'C:\Program Files (x86)\Inno Setup*', 'C:\Program Files\Inno Setup*' -Recurse -Filter ISCC.exe -ErrorAction SilentlyContinue
    $iscc = $candidates | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $iscc) { throw 'No se encontro ISCC.exe (Inno Setup 6). Instala Inno Setup 6 o agrega ISCC.exe al PATH.' }

$iss = Join-Path $PSScriptRoot 'NerdLab.iss'
& $iscc "/DAppVersion=$Version" $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC fallo ($LASTEXITCODE)" }

$setup = Join-Path $dist 'NerdLab-setup.exe'
if (-not (Test-Path -LiteralPath $setup)) { throw "No se genero $setup" }
$distExe = Join-Path $dist 'nerdlab.exe'
if ((Resolve-Path -LiteralPath $built).Path -ne $distExe) {
    Copy-Item -LiteralPath $built -Destination $distExe -Force
}
$hash = { param($p) (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() }
Set-Content -LiteralPath (Join-Path $dist 'nerdlab.exe.sha256') -Value ("{0}  nerdlab.exe" -f (& $hash (Join-Path $dist 'nerdlab.exe'))) -Encoding ASCII
Set-Content -LiteralPath (Join-Path $dist 'NerdLab-setup.exe.sha256') -Value ("{0}  NerdLab-setup.exe" -f (& $hash $setup)) -Encoding ASCII
Write-Host "Listo: $setup (nerdlab $Version, herdr-core $($latest.version))"
