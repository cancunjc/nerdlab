# Crea la clave que firma las actualizaciones de NerdLab (ECDSA P-256).
#
# El updater (defaults/mods/nerdlab-updater) solo instala una release cuyo
# manifiesto nerdlab-update.txt venga firmado con esta clave: su parte publica
# va escrita en el mod (PUBLIC_KEY). Asi, aunque alguien suba una release a la
# cuenta de GitHub, no puede instalar nada en los equipos sin la clave privada.
#
# Uso:  .\nerdlab\update-key.ps1            # crea la clave (se niega si ya existe)
#       .\nerdlab\update-key.ps1 -Show      # muestra la parte publica de la existente
#
# La clave privada queda en %USERPROFILE%\.nerdlab\update-signing.key (fuera del
# repo). Guarda una copia segura y ponla, tal cual (una linea), como secret
# NERDLAB_UPDATE_KEY del repo en GitHub (Settings > Secrets and variables >
# Actions). Si se pierde, las versiones instaladas ya no aceptan actualizaciones
# firmadas con otra clave: habria que reinstalar con NerdLab-setup.exe.

param([switch] $Show)

$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE '.nerdlab'
$file = Join-Path $dir 'update-signing.key'

if ($Show) {
    if (-not (Test-Path -LiteralPath $file)) { throw "No existe $file" }
    $key = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
} else {
    if (Test-Path -LiteralPath $file) { throw "Ya existe $file; no se sobrescribe (usa -Show)." }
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
    # Solo el usuario puede leerla.
    & icacls $file /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
    Write-Host "Clave creada: $file"
}

Write-Host ''
Write-Host 'Parte publica (va en PUBLIC_KEY de defaults/mods/nerdlab-updater/main.js):'
Write-Host ("  {{ x: `"{0}`", y: `"{1}`" }}" -f $key.x, $key.y)
