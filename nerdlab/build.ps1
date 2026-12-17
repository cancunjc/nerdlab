# Compila NerdLab (fork de herdr-app) y entrega el binario como nerdlab.exe.
#
# El target de Cargo se sigue llamando "herdr-app" para no tocar Cargo.toml ni
# las pruebas de upstream; aqui solo se copia la salida con otro nombre.
#
# Uso:  .\nerdlab\build.ps1           # desarrollo (incremental) -> target\debug\nerdlab.exe
#       .\nerdlab\build.ps1 -Release  # optimizado (lento)       -> target\release\nerdlab.exe
#       .\nerdlab\build.ps1 -Test     # cargo test (lo que corre nerdlab-ci.yml)
#       Argumentos extra se pasan a cargo build (o a cargo test).
# Requiere zig 0.16.0 en PATH (o en $env:ZIG) y el submodulo vendor/ghostty.
#
# Para probar el binario sin tocar tu Herdr real (ver AGENTS.md):
#   $env:HERDR_APP_HOME = "$env:TEMP\nerdlab-home"; .\target\debug\nerdlab.exe

param(
    [switch] $Release,
    [switch] $Test,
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
    if ($Test) {
        # Pruebas de upstream que fallan en el fork por razones conocidas (ver
        # «Pruebas de upstream que se saltan» en nerdlab/README.md). Cualquier
        # otra falla cuenta, pero algunas pruebas de upstream fallan al azar en
        # Windows: las que fallan se repiten una vez y solo cuenta si vuelven a
        # fallar. Si se pasan argumentos, se respetan tal cual.
        $known = @(
            'mods::render_tests::local_state_and_overlay_initial_descriptions',
            'mods::render_tests::settings_can_check_again_when_both_updates_are_available',
            'window::tests::layout_round_trips_match_set_free_layouts',
            'window::tests::hidden_tabs_follow_the_window',
            'kitchen_sink_mod_loads_renders_and_handles_events'
        )
        if ($CargoArgs) {
            cargo test --locked @CargoArgs
        } else {
            $skips = $known | ForEach-Object { '--skip', $_ }
            cargo test --locked -- @skips | Tee-Object -Variable out
            if ($LASTEXITCODE -ne 0) {
                $failed = @($out | Select-String '^test (\S+) \.\.\. FAILED' | ForEach-Object { $_.Matches[0].Groups[1].Value } | Sort-Object -Unique)
                if ($failed.Count) {
                    Write-Host "Repitiendo una vez las pruebas que fallaron: $($failed -join ', ')" -ForegroundColor Yellow
                    cargo test --locked -- @failed @skips
                }
            }
        }
        exit $LASTEXITCODE
    }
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
