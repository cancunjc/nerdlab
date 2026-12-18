# Creates the key that signs NerdLab updates (ECDSA P-256).
#
# The updater (defaults/mods/nerdlab-updater) only installs a release whose
# manifest nerdlab-update.txt is signed with this key: its public part
# is written in the mod (PUBLIC_KEY). So even if someone uploads a release to
# the GitHub account, they cannot install anything on machines without the private key.
#
# Usage:  .\nerdlab\update-key.ps1            # creates the key (refuses if it exists)
#         .\nerdlab\update-key.ps1 -Show      # shows the existing key's public part
#
# The private key stays in %USERPROFILE%\.nerdlab\update-signing.key (outside the
# repo). Keep a safe copy and put it, as is (one line), as the NERDLAB_UPDATE_KEY
# secret of the repo on GitHub (Settings > Secrets and variables >
# Actions). If it is lost, installed versions no longer accept updates signed
# with another key: they would have to be reinstalled with NerdLab-setup.exe.

param([switch] $Show)

$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE '.nerdlab'
$file = Join-Path $dir 'update-signing.key'

if ($Show) {
    if (-not (Test-Path -LiteralPath $file)) { throw "$file does not exist" }
    $key = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
} else {
    if (Test-Path -LiteralPath $file) { throw "$file already exists; not overwriting (use -Show)." }
    $ec = [Security.Cryptography.ECDsa]::Create([Security.Cryptography.ECCurve+NamedCurves]::nistP256)
    $p = $ec.ExportParameters($true)
    $key = [ordered]@{
        curve = 'nistP256'
        d = [Convert]::ToBase64String($p.D)
        x = [Convert]::ToBase64String($p.Q.X)
        y = [Convert]::ToBase64String($p.Q.Y)
    }
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Set-Content -LiteralPath $file -Value ($key | ConvertTo-Json -Compress) -Encoding ASCII -NoNewline
    # Only the user can read it.
    & icacls $file /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
    Write-Host "Key created: $file"
}

Write-Host ''
Write-Host 'Public part (goes in PUBLIC_KEY of defaults/mods/nerdlab-updater/main.js):'
Write-Host ("  {{ x: `"{0}`", y: `"{1}`" }}" -f $key.x, $key.y)
