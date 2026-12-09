# Compila NerdLab (fork de herdr-app) y entrega el binario como nerdlab.exe.
#
# El target de Cargo se sigue llamando "herdr-app" para no tocar Cargo.toml ni
# las pruebas de upstream; aqui solo se copia la salida con otro nombre.
#
# Uso:  .\nerdlab\build.ps1           # desarrollo (incremental) -> target\debug\nerdlab.exe
#       .\nerdlab\build.ps1 -Release  # optimizado (lento)       -> target\release\nerdlab.exe
#       Argumentos extra se pasan a cargo build.
# Requiere zig 0.16.0 en PATH (o en $env:ZIG) y el submodulo vendor/ghostty.
#
# Para probar el binario sin tocar tu Herdr real (ver AGENTS.md):
#   $env:HERDR_APP_HOME = "$env:TEMP\nerdlab-home"; .\target\debug\nerdlab.exe

param(
    [switch] $Release,
    [Parameter(ValueFromRemainingArguments = $true)] [string[]] $CargoArgs
)

# Sin $ErrorActionPreference = 'Stop': en Windows PowerShell 5.1 convierte el
# progreso que cargo escribe en stderr en un error fatal. Se usa $LASTEXITCODE.
$root = Split-Path -Parent $PSScriptRoot

# Fuera de un "Developer PowerShell", Rust toma el link.exe del Visual Studio mas
# nuevo aunque le falten las librerias x64 (LNK1104: libcmt.lib). Se carga el
# entorno x64 de una instalacion que si tenga el componente de C++ x64 completo.
if (-not $env:VCINSTALLDIR) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    $vcvars = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -find 'VC\Auxiliary\Build\vcvars64.bat' | Select-Object -First 1
    if ($vcvars) {
        Write-Host "Usando entorno de C++: $vcvars"
        cmd /d /s /c "`"$vcvars`" >nul && set" | ForEach-Object {
            if ($_ -match '^([^=]+)=(.*)$') { Set-Item -Path "env:$($Matches[1])" -Value $Matches[2] }
        }
    }
}

Push-Location $root
try {
    if ($Release) {
        cargo build --release --locked @CargoArgs
    }
    else {
        cargo build --locked @CargoArgs
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    $out = Join-Path $root $(if ($Release) { 'target\release' } else { 'target\debug' })
    $dest = Join-Path $out 'nerdlab.exe'
    Copy-Item (Join-Path $out 'herdr-app.exe') $dest -Force -ErrorAction Stop
    Write-Host "Listo: $dest"
}
finally {
    Pop-Location
}
