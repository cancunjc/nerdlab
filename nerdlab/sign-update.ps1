# Escribe y firma el manifiesto de actualizacion de una release:
#   dist\nerdlab-update.txt      version y SHA-256 de nerdlab.exe y NerdLab-setup.exe
#   dist\nerdlab-update.txt.sig  firma ECDSA P-256 (SHA-256) del manifiesto, en base64
# El updater de NerdLab solo instala lo que este manifiesto firmado nombra.
#
# Uso:  .\nerdlab\sign-update.ps1 -Version 1.0.1 [-Dist dist]
# La clave sale de $env:NERDLAB_UPDATE_KEY (el secret del workflow) o, si no
# esta, de %USERPROFILE%\.nerdlab\update-signing.key (ver update-key.ps1).
# Correr despues de que los binarios de dist\ sean los finales (ya firmados con
# Authenticode si aplica): cualquier cambio posterior invalida el manifiesto.

param(
    [Parameter(Mandatory = $true)] [string] $Version,
    [string] $Dist = ""
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Dist) { $Dist = Join-Path $root 'dist' }
$Version = $Version.Trim().TrimStart('v', 'V')
if ($Version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw "Version invalida: '$Version'" }

$raw = $env:NERDLAB_UPDATE_KEY
if (-not $raw) {
    $file = Join-Path $env:USERPROFILE '.nerdlab\update-signing.key'
    if (-not (Test-Path -LiteralPath $file)) {
        throw 'Falta la clave de firma: define NERDLAB_UPDATE_KEY o crea una con nerdlab\update-key.ps1.'
    }
    $raw = Get-Content -LiteralPath $file -Raw
}
$key = $raw.Trim() | ConvertFrom-Json

$curve = [Security.Cryptography.ECCurve+NamedCurves]::nistP256
$point = New-Object Security.Cryptography.ECPoint
$point.X = [Convert]::FromBase64String($key.x)
$point.Y = [Convert]::FromBase64String($key.y)
$params = New-Object Security.Cryptography.ECParameters
$params.Curve = $curve
$params.Q = $point
$params.D = [Convert]::FromBase64String($key.d)

$lines = @('nerdlab-update 1', "version $Version")
foreach ($name in 'nerdlab.exe', 'NerdLab-setup.exe') {
    $path = Join-Path $Dist $name
    if (-not (Test-Path -LiteralPath $path)) { throw "Falta $path" }
    $lines += '{0} {1}' -f $name, (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
}
# LF y ASCII: los bytes firmados son exactamente los del archivo publicado.
$text = ($lines -join "`n") + "`n"
$bytes = [Text.Encoding]::ASCII.GetBytes($text)
$manifest = Join-Path $Dist 'nerdlab-update.txt'
[IO.File]::WriteAllBytes($manifest, $bytes)

$ec = [Security.Cryptography.ECDsa]::Create($params)
$sig = $ec.SignData($bytes, [Security.Cryptography.HashAlgorithmName]::SHA256)
[IO.File]::WriteAllText("$manifest.sig", [Convert]::ToBase64String($sig), [Text.Encoding]::ASCII)

# Comprobacion con la parte publica sola, como hara el updater.
$public = New-Object Security.Cryptography.ECParameters
$public.Curve = $curve
$public.Q = $point
if (-not [Security.Cryptography.ECDsa]::Create($public).VerifyData($bytes, $sig, [Security.Cryptography.HashAlgorithmName]::SHA256)) {
    throw 'La firma recien hecha no verifica.'
}
Write-Host "Manifiesto firmado: $manifest (v$Version)"
