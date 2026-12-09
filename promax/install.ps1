# Instala HerdrProMax en %LOCALAPPDATA%\Programs\herdrpromax y agrega
# "Abrir con HerdrProMax" al clic derecho del Explorador (en carpetas, en el
# fondo de una carpeta y en unidades), y un acceso al menu Inicio del usuario.
# Solo escribe en HKCU y en el menu Inicio del usuario; no toca la app
# oficial (%LOCALAPPDATA%\Programs\herdr-app) ni sus datos (~/.config/herdr-app).
#
# Uso:  .\promax\install.ps1             # instala el build de desarrollo
#       .\promax\install.ps1 -Release    # instala el build optimizado
#       .\promax\install.ps1 -Uninstall  # quita los menus y la carpeta instalada
#
# Compila antes con .\promax\build.ps1. HerdrProMax guarda sus datos en
# %APPDATA%\herdrpromax y su propia sesion de herdr-core (HC_SESSION=herdrpromax): no comparte terminales con la oficial.
# No se copia herdr-app.svg junto al exe: sin el, la app nunca se auto-actualiza
# (una actualizacion instalaria la app oficial encima de HerdrProMax).

param([switch] $Release, [switch] $Uninstall)

$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $env:LOCALAPPDATA 'Programs\herdrpromax'
$exe = Join-Path $dir 'herdrpromax.exe'
$keys = 'Directory\shell', 'Directory\Background\shell', 'Drive\shell' |
    ForEach-Object { "HKCU:\Software\Classes\$_\HerdrProMax" }
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'HerdrProMax.lnk'

if ($Uninstall) {
    $keys | ForEach-Object { Remove-Item -LiteralPath $_ -Recurse -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $shortcut -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $dir) { Write-Warning "No se pudo borrar $dir (esta abierta HerdrProMax?)" }
    Write-Host 'Menu del Explorador quitado.'
    exit 0
}

$built = Join-Path $root $(if ($Release) { 'target\release\herdrpromax.exe' } else { 'target\debug\herdrpromax.exe' })
if (-not (Test-Path -LiteralPath $built)) {
    Write-Error "No existe $built. Compila primero con .\promax\build.ps1$(if ($Release) { ' -Release' })."
    exit 1
}
New-Item -ItemType Directory -Force -Path $dir | Out-Null
try {
    Copy-Item -LiteralPath $built -Destination $exe -Force -ErrorAction Stop
}
catch {
    Write-Error "No se pudo copiar a $exe. Cierra HerdrProMax y vuelve a intentar. ($($_.Exception.Message))"
    exit 1
}

foreach ($key in $keys) {
    New-Item -Path "$key\command" -Force | Out-Null
    Set-Item -LiteralPath $key -Value 'Abrir con HerdrProMax'
    New-ItemProperty -LiteralPath $key -Name Icon -Value "`"$exe`",0" -PropertyType String -Force | Out-Null
    Set-Item -LiteralPath "$key\command" -Value "`"$exe`" --open `"%V`""
}
# Acceso en el menu Inicio (solo del usuario), junto al de Herdr.
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
$link.TargetPath = $exe
$link.WorkingDirectory = $env:USERPROFILE
$link.IconLocation = "$exe,0"
$link.Description = 'HerdrProMax'
$link.Save()

Write-Host "Instalado: $exe"
Write-Host "Menu Inicio: $shortcut"
Write-Host 'Clic derecho en una carpeta > Abrir con HerdrProMax (en Windows 11, dentro de "Mostrar mas opciones").'
