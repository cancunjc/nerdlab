# Installs NerdLab in %LOCALAPPDATA%\Programs\nerdlab and adds
# "Open with NerdLab" to the Explorer right-click menu (on folders, on a
# folder background and on drives), and a Start menu shortcut for the user.
# Only writes to HKCU and the user's Start menu; does not touch the official
# app (%LOCALAPPDATA%\Programs\herdr-app) or its data (~/.config/herdr-app).
#
# Usage:  .\nerdlab\install.ps1             # installs the development build
#         .\nerdlab\install.ps1 -Release    # installs the optimized build
#         .\nerdlab\install.ps1 -Uninstall  # removes the menus and installed folder
#
# Build first with .\nerdlab\build.ps1. NerdLab stores its data in
# %APPDATA%\nerdlab and its own herdr-core session (HC_SESSION=nerdlab): it does not share terminals with the official app.
# herdr-app.svg is not copied next to the exe: without it, the app never self-updates
# (an update would install the official app over NerdLab).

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
    if (Test-Path -LiteralPath $dir) { Write-Warning "Could not delete $dir (is NerdLab open?)" }
    Write-Host 'Explorer menu removed.'
    exit 0
}

$built = Join-Path $root $(if ($Release) { 'target\release\nerdlab.exe' } else { 'target\debug\nerdlab.exe' })
if (-not (Test-Path -LiteralPath $built)) {
    Write-Error "$built does not exist. Build first with .\nerdlab\build.ps1$(if ($Release) { ' -Release' })."
    exit 1
}
New-Item -ItemType Directory -Force -Path $dir | Out-Null
try {
    Copy-Item -LiteralPath $built -Destination $exe -Force -ErrorAction Stop
}
catch {
    Write-Error "Could not copy to $exe. Close NerdLab and try again. ($($_.Exception.Message))"
    exit 1
}

# It used to be called HerdrProMax: remove its Explorer menu and shortcut so
# there are not two. Its folder (Programs\herdrpromax) and data
# (%APPDATA%\herdrpromax, which NerdLab copies on first start) stay.
'Directory\shell', 'Directory\Background\shell', 'Drive\shell' |
    ForEach-Object { Remove-Item -LiteralPath "HKCU:\Software\Classes\$_\HerdrProMax" -Recurse -Force -ErrorAction SilentlyContinue }
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Programs')) 'HerdrProMax.lnk') -Force -ErrorAction SilentlyContinue

foreach ($key in $keys) {
    New-Item -Path "$key\command" -Force | Out-Null
    Set-Item -LiteralPath $key -Value 'Open with NerdLab'
    New-ItemProperty -LiteralPath $key -Name Icon -Value "`"$exe`",0" -PropertyType String -Force | Out-Null
    Set-Item -LiteralPath "$key\command" -Value "`"$exe`" --open `"%V`""
}
# Start menu shortcut (user only), beside Herdr's.
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
$link.TargetPath = $exe
$link.WorkingDirectory = $env:USERPROFILE
$link.IconLocation = "$exe,0"
$link.Description = 'NerdLab'
$link.Save()

Write-Host "Installed: $exe"
Write-Host "Start menu: $shortcut"
Write-Host 'Right-click a folder > Open with NerdLab (on Windows 11, under "Show more options").'
