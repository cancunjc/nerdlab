# Instala NerdLab en %LOCALAPPDATA%\Programs\nerdlab y agrega
# "Abrir con NerdLab" al clic derecho del Explorador (en carpetas, en el
# fondo de una carpeta y en unidades), y un acceso al menu Inicio del usuario.
# Solo escribe en HKCU y en el menu Inicio del usuario; no toca la app
# oficial (%LOCALAPPDATA%\Programs\herdr-app) ni sus datos (~/.config/herdr-app).
#
# Uso:  .\nerdlab\install.ps1             # instala el build de desarrollo
#       .\nerdlab\install.ps1 -Release    # instala el build optimizado
#       .\nerdlab\install.ps1 -Uninstall  # quita los menus y la carpeta instalada
#
# Compila antes con .\nerdlab\build.ps1. NerdLab guarda sus datos en
# %APPDATA%\nerdlab y su propia sesion de herdr-core (HC_SESSION=nerdlab): no comparte terminales con la oficial.
# No se copia herdr-app.svg junto al exe: sin el, la app nunca se auto-actualiza
# (una actualizacion instalaria la app oficial encima de NerdLab).

param([switch] $Release, [switch] $Uninstall)

$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $env:LOCALAPPDATA 'Programs\nerdlab'
$exe = Join-Path $dir 'nerdlab.exe'
$keys = 'Directory\shell', 'Directory\Background\shell', 'Drive\shell' |
    ForEach-Object { "HKCU:\Software\Classes\$_\NerdLab" }
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'NerdLab.lnk'

if ($Uninstall) {
    $keys | ForEach-Object { Remove-Item -LiteralPath $_ -Recurse -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $shortcut -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $dir) { Write-Warning "No se pudo borrar $dir (esta abierta NerdLab?)" }
    Write-Host 'Menu del Explorador quitado.'
    exit 0
}

$built = Join-Path $root $(if ($Release) { 'target\release\nerdlab.exe' } else { 'target\debug\nerdlab.exe' })
if (-not (Test-Path -LiteralPath $built)) {
    Write-Error "No existe $built. Compila primero con .\nerdlab\build.ps1$(if ($Release) { ' -Release' })."
    exit 1
}
New-Item -ItemType Directory -Force -Path $dir | Out-Null
try {
    Copy-Item -LiteralPath $built -Destination $exe -Force -ErrorAction Stop
}
catch {
    Write-Error "No se pudo copiar a $exe. Cierra NerdLab y vuelve a intentar. ($($_.Exception.Message))"
    exit 1
}

# Antes se llamaba HerdrProMax: quita su menu del Explorador y su acceso, para
# que no queden dos. Su carpeta (Programs\herdrpromax) y sus datos
# (%APPDATA%\herdrpromax, que NerdLab copia en su primer arranque) se quedan.
'Directory\shell', 'Directory\Background\shell', 'Drive\shell' |
    ForEach-Object { Remove-Item -LiteralPath "HKCU:\Software\Classes\$_\HerdrProMax" -Recurse -Force -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Programs')) 'HerdrProMax.lnk') -Force -ErrorAction SilentlyContinue

foreach ($key in $keys) {
    New-Item -Path "$key\command" -Force | Out-Null
    Set-Item -LiteralPath $key -Value 'Abrir con NerdLab'
    New-ItemProperty -LiteralPath $key -Name Icon -Value "`"$exe`",0" -PropertyType String -Force | Out-Null
    Set-Item -LiteralPath "$key\command" -Value "`"$exe`" --open `"%V`""
}
# Acceso en el menu Inicio (solo del usuario), junto al de Herdr.
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
$link.TargetPath = $exe
$link.WorkingDirectory = $env:USERPROFILE
$link.IconLocation = "$exe,0"
$link.Description = 'NerdLab'
$link.Save()

Write-Host "Instalado: $exe"
Write-Host "Menu Inicio: $shortcut"
Write-Host 'Clic derecho en una carpeta > Abrir con NerdLab (en Windows 11, dentro de "Mostrar mas opciones").'
