; NerdLab installer (Inno Setup 6): copies nerdlab.exe and its bundled
; herdr-core into <app>\core\<version>, creates shortcuts and the
; "Open with NerdLab" context menu entry (HKCU). Does not touch the official
; Herdr app or %APPDATA%\nerdlab data (kept on uninstall).
;
; Built by nerdlab\installer\build-installer.ps1, which prepares
; dist\installer\payload and passes /DAppVersion=X.Y.Z and /DCoreVersion=X.Y.Z.
;
; NerdLab's updater runs it with /SILENT to update. herdr-core keeps
; running between versions (it keeps terminals alive), so each core goes in
; its own folder: a new core never overwrites one in use, and only
; nerdlab.exe is closed (CloseApplicationsFilter).

#ifndef AppVersion
  #define AppVersion "0.1.1"
#endif
#ifndef CoreVersion
  #error Missing /DCoreVersion (passed by build-installer.ps1)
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
SetupIconFile=..\..\assets\icons\nerdlab.ico
UninstallDisplayIcon={app}\nerdlab.exe
UninstallDisplayName=NerdLab
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
; The app's logo and mascot (generate-images.py): the tall picture needs the
; welcome page, which Inno Setup skips by default.
WizardImageFile=images\side-100.bmp,images\side-150.bmp,images\side-200.bmp
WizardSmallImageFile=images\logo-100.bmp,images\logo-150.bmp,images\logo-200.bmp
DisableWelcomePage=no
CloseApplications=yes
; Tells Windows to read the icons again: it keeps the old ones after an update.
ChangesAssociations=yes
CloseApplicationsFilter=nerdlab.exe
ShowLanguageDialog=auto
RestartApplications=no
LicenseFile=..\..\dist\installer\payload\LICENSE
; Privacy: shown before installing (SignPath requirement).
InfoBeforeFile=PRIVACY.txt
; User data: %APPDATA%\nerdlab is kept on uninstall.

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
english.OpenWith=Open with NerdLab
english.Shortcuts=Shortcuts:
english.DesktopIcon=Create a desktop shortcut
english.AutoStart=Start NerdLab when I sign in to Windows (Ctrl+Alt+Space then works right away)

[Tasks]
Name: "desktopicon"; Description: "{cm:DesktopIcon}"; GroupDescription: "{cm:Shortcuts}"; Flags: unchecked
Name: "autostart"; Description: "{cm:AutoStart}"; GroupDescription: "{cm:Shortcuts}"; Flags: unchecked

[Files]
Source: "..\..\dist\installer\payload\nerdlab.exe"; DestDir: "{app}"; Flags: ignoreversion
; A core already installed for this same version may be running: leave it as is.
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
; Uninstall shortcut left by the first installers (Spanish only).
Type: files; Name: "{autoprograms}\Desinstalar NerdLab.lnk"

[UninstallDelete]
; All herdr-core versions left behind (one per update).
Type: filesandordirs; Name: "{app}\core"

[Run]
Filename: "{sys}\ie4uinit.exe"; Parameters: "-show"; Flags: runhidden nowait
Filename: "{app}\nerdlab.exe"; Description: "{cm:LaunchProgram,NerdLab}"; Flags: nowait postinstall skipifsilent
