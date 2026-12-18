# Writes and signs a release's update manifest:
#   dist\nerdlab-update.txt      version and SHA-256 of nerdlab.exe and NerdLab-setup.exe
#   dist\nerdlab-update.txt.sig  ECDSA P-256 (SHA-256) signature of the manifest, base64
# NerdLab's updater only installs what this signed manifest names.
#
# Usage:  .\nerdlab\sign-update.ps1 -Version 1.0.1 [-Dist dist]
# The key comes from $env:NERDLAB_UPDATE_KEY (the workflow secret) or, if
# missing, from %USERPROFILE%\.nerdlab\update-signing.key (see update-key.ps1).
# Run after the binaries in dist\ are final (already Authenticode-signed if
# applicable): any later change invalidates the manifest.

param(
    [Parameter(Mandatory = $true)] [string] $Version,
    [string] $Dist = ""
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $Dist) { $Dist = Join-Path $root 'dist' }
$Version = $Version.Trim().TrimStart('v', 'V')
if ($Version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw "Invalid version: '$Version'" }

$raw = $env:NERDLAB_UPDATE_KEY
if (-not $raw) {
    $file = Join-Path $env:USERPROFILE '.nerdlab\update-signing.key'
    if (-not (Test-Path -LiteralPath $file)) {
        throw 'Missing signing key: set NERDLAB_UPDATE_KEY or create one with nerdlab\update-key.ps1.'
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
    if (-not (Test-Path -LiteralPath $path)) { throw "Missing $path" }
    $lines += '{0} {1}' -f $name, (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
}
# LF and ASCII: the signed bytes are exactly those of the published file.
$text = ($lines -join "`n") + "`n"
$bytes = [Text.Encoding]::ASCII.GetBytes($text)
$manifest = Join-Path $Dist 'nerdlab-update.txt'
[IO.File]::WriteAllBytes($manifest, $bytes)

$ec = [Security.Cryptography.ECDsa]::Create($params)
$sig = $ec.SignData($bytes, [Security.Cryptography.HashAlgorithmName]::SHA256)
[IO.File]::WriteAllText("$manifest.sig", [Convert]::ToBase64String($sig), [Text.Encoding]::ASCII)

# Check with the public part alone, as the updater will.
$public = New-Object Security.Cryptography.ECParameters
$public.Curve = $curve
$public.Q = $point
if (-not [Security.Cryptography.ECDsa]::Create($public).VerifyData($bytes, $sig, [Security.Cryptography.HashAlgorithmName]::SHA256)) {
    throw 'The signature just made does not verify.'
}
Write-Host "Signed manifest: $manifest (v$Version)"
