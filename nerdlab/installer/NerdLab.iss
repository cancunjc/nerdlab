; Instalador de NerdLab (Inno Setup 6): copia nerdlab.exe y su herdr-core
; empaquetado en <app>\core, crea accesos directos y el menu contextual
; "Abrir con NerdLab" (HKCU). No toca la app oficial de Herdr ni los datos
; %APPDATA%\nerdlab (que se conservan al desinstalar).
;
; Lo construye nerdlab\installer\build-installer.ps1, que prepara
; dist\installer\payload y pasa /DAppVersion=X.Y.Z.

#ifndef AppVersion
  #define AppVersion "0.1.1"
#endif

[Setup]
AppId={{B0C0B7F0-4F4D-4E8E-9A4A-6D6F1D2E3A7B}
AppName=NerdLab
AppVersion={#AppVersion}
AppVerName=NerdLab {#AppVersion}
AppPublisher=NerdLab
AppPublisherURL=https://github.com/cancunjc/nerdlab
AppSupportURL=https://github.com/cancunjc/nerdlab/issues
AppUpdatesURL=https://gitlab.com/cancunjc/nerdlab/-/releases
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
RestartApplications=no
LicenseFile=..\..\dist\installer\payload\LICENSE
; Privacidad: se muestra antes de instalar (requisito de SignPath).
InfoBeforeFile=PRIVACY.txt
; Datos del usuario: %APPDATA%\nerdlab se conserva al desinstalar.

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"; GroupDescription: "Accesos directos:"; Flags: unchecked

[Files]
Source: "..\..\dist\installer\payload\nerdlab.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\dist\installer\payload\core\*"; DestDir: "{app}\core"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\dist\installer\payload\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "..\..\dist\installer\payload\THIRD-PARTY-NOTICES"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\NerdLab"; Filename: "{app}\nerdlab.exe"; WorkingDir: "{%USERPROFILE}"; IconFilename: "{app}\nerdlab.exe"
Name: "{autoprograms}\Desinstalar NerdLab"; Filename: "{uninstallexe}"
Name: "{autodesktop}\NerdLab"; Filename: "{app}\nerdlab.exe"; WorkingDir: "{%USERPROFILE}"; IconFilename: "{app}\nerdlab.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Classes\Directory\shell\NerdLab"; ValueType: string; ValueData: "Abrir con NerdLab"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\shell\NerdLab"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\nerdlab.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Directory\shell\NerdLab\command"; ValueType: string; ValueData: """{app}\nerdlab.exe"" --open ""%V"""
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\NerdLab"; ValueType: string; ValueData: "Abrir con NerdLab"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\NerdLab"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\nerdlab.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\NerdLab\command"; ValueType: string; ValueData: """{app}\nerdlab.exe"" --open ""%V"""
Root: HKCU; Subkey: "Software\Classes\Drive\shell\NerdLab"; ValueType: string; ValueData: "Abrir con NerdLab"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\Drive\shell\NerdLab"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\nerdlab.exe"",0"
Root: HKCU; Subkey: "Software\Classes\Drive\shell\NerdLab\command"; ValueType: string; ValueData: """{app}\nerdlab.exe"" --open ""%V"""

[Run]
Filename: "{app}\nerdlab.exe"; Description: "Abrir NerdLab"; Flags: nowait postinstall skipifsilent
