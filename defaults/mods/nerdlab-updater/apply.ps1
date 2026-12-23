# NerdLab updater: installs a staged, already verified update once NerdLab has
# closed, then opens NerdLab again. Started hidden by main.js ("Restart now")
# or by the app itself on start (src/nerdlab/selfupdate.rs) when an update was
# left staged ("Later").
#
#   -Kind setup  runs NerdLab-setup.exe silently: the app and its bundled
#                herdr-core (a new core goes in its own core\<version> folder,
#                so a core that is running is never touched).
#   -Kind exe    replaces nerdlab.exe only (a copy installed without the installer).
#
# ready.json is removed first, so a failing update is never retried in a loop;
# a failure is written to failed.json, which the updater shows once.
param([int]$WaitPid, [string]$Exe, [string]$Staged, [string]$Kind, [string]$Ready, [string]$Version)

$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $Ready
$log = Join-Path $dir 'apply.log'
function Log([string]$text) { Add-Content -LiteralPath $log -Value ("{0:s} {1}" -f (Get-Date), $text) -ErrorAction SilentlyContinue }

Remove-Item -LiteralPath $Ready -Force -ErrorAction SilentlyContinue
try {
    if ($WaitPid) { Wait-Process -Id $WaitPid -Timeout 120 -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 300
    Log "installing $Version ($Kind)"
    if ($Kind -eq 'setup') {
        $p = Start-Process -FilePath $Staged -ArgumentList '/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/NOCANCEL' -Wait -PassThru
        if ($p.ExitCode -ne 0) { throw "the installer ended with code $($p.ExitCode)" }
    } else {
        # Copy beside it, then swap in one rename: a cut-off copy never leaves a broken nerdlab.exe.
        $next = "$Exe.next"
        $done = $false
        for ($i = 0; $i -lt 120 -and -not $done; $i++) {
            try {
                Copy-Item -LiteralPath $Staged -Destination $next -Force
                Move-Item -LiteralPath $next -Destination $Exe -Force
                $done = $true
            } catch { Start-Sleep -Milliseconds 500 }
        }
        if (-not $done) { throw "could not replace $Exe (still in use?)" }
    }
    Remove-Item -LiteralPath $Staged -Force -ErrorAction SilentlyContinue
    Log 'installed'
    # Windows keeps the old icon (taskbar, Start menu) until it's told the file changed.
    try {
        Add-Type -Namespace NerdLab -Name Shell -MemberDefinition @'
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern void SHChangeNotify(int e, uint flags, string path, IntPtr other);
[DllImport("shell32.dll", EntryPoint = "SHChangeNotify")] public static extern void SHChangeNotifyAll(int e, uint flags, IntPtr a, IntPtr b);
'@
        foreach ($path in $Exe, (Join-Path ([Environment]::GetFolderPath('Programs')) 'NerdLab.lnk')) {
            [NerdLab.Shell]::SHChangeNotify(0x2000, 0x1005, $path, [IntPtr]::Zero)          # SHCNE_UPDATEITEM
        }
        [NerdLab.Shell]::SHChangeNotifyAll(0x08000000, 0x1000, [IntPtr]::Zero, [IntPtr]::Zero) # SHCNE_ASSOCCHANGED
        Start-Process -FilePath 'ie4uinit.exe' -ArgumentList '-show' -WindowStyle Hidden
    } catch { Log "icon refresh: $($_.Exception.Message)" }
} catch {
    Log "failed: $($_.Exception.Message)"
    @{ version = $Version; error = "$($_.Exception.Message)" } | ConvertTo-Json -Compress |
        Set-Content -LiteralPath (Join-Path $dir 'failed.json') -Encoding UTF8
}
Start-Process -FilePath $Exe
