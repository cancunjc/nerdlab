# Abre el build de HerdrProMax aislado de tu Herdr real: su propia carpeta de
# datos, su propia config/estado y su propia sesion de herdr-core. Es la misma
# receta que usa upstream en scripts/bench.py.
#
# Uso:  .\promax\run-isolated.ps1            # build de desarrollo
#       .\promax\run-isolated.ps1 -Release   # build optimizado
#       .\promax\run-isolated.ps1 -Fresh     # borra antes la carpeta aislada
# Los datos aislados quedan en %TEMP%\herdrpromax-home.

param([switch] $Release, [switch] $Fresh)

$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root $(if ($Release) { 'target\release\herdrpromax.exe' } else { 'target\debug\herdrpromax.exe' })
if (-not (Test-Path $exe)) { Write-Error "No existe $exe; corre antes .\promax\build.ps1"; exit 1 }

$sandbox = Join-Path $env:TEMP 'herdrpromax-home'
if ($Fresh -and (Test-Path $sandbox)) { Remove-Item $sandbox -Recurse -Force }
New-Item -ItemType Directory -Force $sandbox | Out-Null

# Si se lanza desde una terminal de Herdr, estas variables apuntan al core real.
foreach ($key in 'HC_SOCKET', 'HC_TERMINAL_ID', 'HC_TERMINAL_SOCKET', 'HC_SCOPE') {
    Remove-Item "env:$key" -ErrorAction SilentlyContinue
}
$env:HERDR_APP_HOME = Join-Path $sandbox 'home'
$env:XDG_CONFIG_HOME = Join-Path $sandbox 'config'
$env:XDG_STATE_HOME = Join-Path $sandbox 'state'
$env:HC_SESSION = 'herdrpromax-test'
$env:HERDR_APP_NO_UPDATE = '1'

$process = Start-Process $exe -WorkingDirectory $root -PassThru
Write-Host "HerdrProMax aislado: PID $($process.Id), datos en $sandbox"
