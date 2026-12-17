; Instalador de NerdLab (Inno Setup 6): copia nerdlab.exe y su herdr-core
; empaquetado en <app>\core\<version>, crea accesos directos y el menu
; contextual "Abrir con NerdLab" (HKCU). No toca la app oficial de Herdr ni los
; datos %APPDATA%\nerdlab (que se conservan al desinstalar). En ingles o
; espanol segun el idioma de Windows.
;
; Lo construye nerdlab\installer\build-installer.ps1, que prepara
; dist\installer\payload y pasa /DAppVersion=X.Y.Z y /DCoreVersion=X.Y.Z.
;
; El updater de NerdLab lo corre con /SILENT para actualizar. herdr-core sigue
; corriendo entre versiones (mantiene vivas las terminales), asi que cada core
; va en su propia carpeta: un core nuevo nunca sobrescribe uno en uso, y solo
; se cierra nerdlab.exe (CloseApplicationsFilter).

#ifndef AppVersion
  #define AppVersion "0.1.1"
#endif
#ifndef CoreVersion
  #error Falta /DCoreVersion (lo pasa build-installer.ps1)
#endif

[Setup]
AppId={{B0C0B7F0-4F4D-4E8E-9A4A-6D6F1D2E3A7B}
AppName=NerdLab
AppVersion={#AppVersion}
AppVerName=NerdLab {#AppVersion}
AppPublisher=NerdLab
AppPublisherURL=https://github.com/cancunjc/nerdlab
AppSupportURL=https://github.com/cancunjc/nerdlab/issues
AppUpdatesURL=https://github.com/cancunjc/nerdlab/releases
DefaultDirName={localappdata}\Programs\nerdlab
DefaultGroupName=NerdLab
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\..\dist
OutputBaseFilename=NerdLab-setup
SetupIconFile=..\..\assets\icons\herdr-app.ico
UninstallDisplayIcon={app}\nerdlab.exe
UninstallDisplayName=NerdLab
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=nerdlab.exe
ShowLanguageDialog=auto
RestartApplications=no
LicenseFile=..\..\dist\installer\payload\LICENSE
; Privacidad: se muestra antes de instalar (requisito de SignPath).
InfoBeforeFile=PRIVACY.txt
; Datos del usuario: %APPDATA%\nerdlab se conserva al desinstalar.

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[CustomMessages]
english.OpenWith=Open with NerdLab
spanish.OpenWith=Abrir con NerdLab
english.Shortcuts=Shortcuts:
spanish.Shortcuts=Accesos directos:
english.DesktopIcon=Create a desktop shortcut
spanish.DesktopIcon=Crear un acceso directo en el escritorio
english.AutoStart=Start NerdLab when I sign in to Windows (Ctrl+Alt+Space then works right away)
spanish.AutoStart=Abrir NerdLab al iniciar sesion en Windows (asi Ctrl+Alt+Espacio funciona desde el principio)

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopIcon}"; GroupDescription: "{cm:Shortcuts}"; Flags: unchecked
Name: "autostart"; Description: "{cm:AutoStart}"; GroupDescription: "{cm:Shortcuts}"; Flags: unchecked

[Files]
Source: "..\..\dist\installer\payload\nerdlab.exe"; DestDir: "{app}"; Flags: ignoreversion
; Un core ya instalado de esta misma version puede estar corriendo: se deja como esta.
Source: "..\..\dist\installer\payload\core\*"; DestDir: "{app}\core\{#CoreVersion}"; Flags: onlyifdoesntexist recursesubdirs createallsubdirs
Source: "..\..\dist\installer\payload\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\..\dist\installer\payload\THIRD-PARTY-NOTICES"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\NerdLab"; Filename: "{app}\nerdlab.exe"; WorkingDir: "{%USERPROFILE}"; IconFilename: "{app}\nerdlab.exe"
Name: "{autoprograms}\{cm:UninstallProgram,NerdLab}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\NerdLab"; Filename: "{app}\nerdlab.exe"; WorkingDir: "{%USERPROFILE}"; IconFilename: "{app}\nerdlab.exe"; Tasks: desktopicon
Name: "{userstartup}\NerdLab"; Filename: "{app}\nerdlab.exe"; WorkingDir: "{%USERPROFILE}"; IconFilename: "{app}\nerdlab.exe"; Tasks: autostart

[Registry]
Root: HKCU; Subkey: "Software\Classes\Directory\shell\NerdLab"; ValueType: string; ValueData: "{cm:OpenWith}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\shell\NerdLab"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\nerdlab.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Directory\shell\NerdLab\command"; ValueType: string; ValueData: """{app}\nerdlab.exe"" --open ""%V"""
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\NerdLab"; ValueType: string; ValueData: "{cm:OpenWith}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\NerdLab"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\nerdlab.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\NerdLab\command"; ValueType: string; ValueData: """{app}\nerdlab.exe"" --open ""%V"""
Root: HKCU; Subkey: "Software\Classes\Drive\shell\NerdLab"; ValueType: string; ValueData: "{cm:OpenWith}"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Drive\shell\NerdLab"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\nerdlab.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Drive\shell\NerdLab\command"; ValueType: string; ValueData: """{app}\nerdlab.exe"" --open ""%V"""

[InstallDelete]
; El acceso de desinstalar de los primeros instaladores (solo en espanol).
Type: files; Name: "{autoprograms}\Desinstalar NerdLab.lnk"

[UninstallDelete]
; Todas las versiones de herdr-core que fueron quedando (una por actualizacion).
Type: filesandordirs; Name: "{app}\core"

[Run]
Filename: "{app}\nerdlab.exe"; Description: "{cm:LaunchProgram,NerdLab}"; Flags: nowait postinstall skipifsilent
