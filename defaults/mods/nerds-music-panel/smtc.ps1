# Windows media session (SMTC) reader/controller for the MusicBox sidebar panel.
# Only Spotify sessions are exposed. Runs under Windows PowerShell (WinRT), no extra installs.
#
# smtc.ps1 check
# smtc.ps1 run <status.json> <command.txt> <deadline> <preview-dir>
#
# `run` polls until the deadline file (unix ms) is in the past. Commands are `<id>|<action>`
# with action toggle, play, pause, next or prev.
param(
    [Parameter(Position = 0)][string] $Action = 'check',
    [Parameter(Position = 1)][string] $OutFile,
    [Parameter(Position = 2)][string] $CommandFile,
    [Parameter(Position = 3)][string] $DeadlineFile,
    [Parameter(Position = 4)][string] $PreviewDir
)

$ErrorActionPreference = 'Stop'
$utf8 = [System.Text.UTF8Encoding]::new($false)

# Spotify's per-app volume in the Windows volume mixer (Core Audio session volume).
$coreAudioCode = @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace MBVolume {
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        [PreserveSig] int Activate(ref Guid iid, uint clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2 {
        [PreserveSig] int GetAudioSessionControl(ref Guid audioSessionGuid, uint streamFlags, out IntPtr sessionControl);
        [PreserveSig] int GetSimpleAudioVolume(ref Guid audioSessionGuid, uint streamFlags, out ISimpleAudioVolume audioVolume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
        [PreserveSig] int RegisterSessionNotification(IntPtr sessionNotification);
        [PreserveSig] int UnregisterSessionNotification(IntPtr sessionNotification);
        [PreserveSig] int RegisterDuckNotification([MarshalAs(UnmanagedType.LPWStr)] string sessionId, IntPtr duckNotification);
        [PreserveSig] int UnregisterDuckNotification(IntPtr duckNotification);
    }
    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator {
        [PreserveSig] int GetCount(out int sessionCount);
        [PreserveSig] int GetSession(int sessionIndex, out IAudioSessionControl session);
    }
    [ComImport, Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid eventContext);
        [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid eventContext);
        [PreserveSig] int GetGroupingParam(out Guid groupingParam);
        [PreserveSig] int SetGroupingParam(ref Guid groupingParam, ref Guid eventContext);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notification);
    }
    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2 {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid eventContext);
        [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        [PreserveSig] int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid eventContext);
        [PreserveSig] int GetGroupingParam(out Guid groupingParam);
        [PreserveSig] int SetGroupingParam(ref Guid groupingParam, ref Guid eventContext);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr notification);
        [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint pid);
        [PreserveSig] int IsSystemSoundsSession();
        [PreserveSig] int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
    }
    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume {
        [PreserveSig] int SetMasterVolume(float level, ref Guid eventContext);
        [PreserveSig] int GetMasterVolume(out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid eventContext);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    public static class SpotifyVolume {
        static readonly Guid IID_IAudioSessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        static bool IsSpotify(uint pid) {
            try {
                if (pid == 0) return false;
                using (var p = Process.GetProcessById((int)pid))
                    return string.Equals(p.ProcessName, "Spotify", StringComparison.OrdinalIgnoreCase);
            } catch { return false; }
        }
        static void Collect(Action<IAudioSessionControl2, ISimpleAudioVolume> action) {
            IMMDeviceEnumerator enumerator = null;
            IMMDevice device = null;
            IAudioSessionManager2 manager = null;
            IAudioSessionEnumerator sessions = null;
            try {
                var type = Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"));
                enumerator = (IMMDeviceEnumerator)Activator.CreateInstance(type);
                if (enumerator.GetDefaultAudioEndpoint(0, 0, out device) != 0) return;
                object obj;
                Guid iid = IID_IAudioSessionManager2;
                if (device.Activate(ref iid, 23, IntPtr.Zero, out obj) != 0) return;
                manager = (IAudioSessionManager2)obj;
                if (manager.GetSessionEnumerator(out sessions) != 0) return;
                int count = 0;
                if (sessions.GetCount(out count) != 0) return;
                for (int i = 0; i < count; i++) {
                    IAudioSessionControl ctl = null;
                    if (sessions.GetSession(i, out ctl) != 0 || ctl == null) continue;
                    try {
                        var ctl2 = ctl as IAudioSessionControl2;
                        if (ctl2 == null) continue;
                        uint pid;
                        if (ctl2.GetProcessId(out pid) != 0 || !IsSpotify(pid)) continue;
                        var vol = ctl as ISimpleAudioVolume;
                        if (vol != null) action(ctl2, vol);
                    } finally {
                        if (Marshal.IsComObject(ctl)) Marshal.ReleaseComObject(ctl);
                    }
                }
            } finally {
                if (sessions != null) Marshal.ReleaseComObject(sessions);
                if (manager != null) Marshal.ReleaseComObject(manager);
                if (device != null) Marshal.ReleaseComObject(device);
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
            }
        }
        public static int Get(out bool muted) {
            int pct = -1;
            bool m = false;
            Collect(delegate(IAudioSessionControl2 ctl, ISimpleAudioVolume vol) {
                float level;
                if (pct < 0 && vol.GetMasterVolume(out level) == 0) pct = (int)Math.Round(level * 100f);
                if (!m) { bool mm; if (vol.GetMute(out mm) == 0) m = mm; }
            });
            muted = m;
            return pct;
        }
        public static bool Set(int percent) {
            if (percent < 0) percent = 0;
            if (percent > 100) percent = 100;
            bool ok = false;
            float level = percent / 100f;
            Guid ctx = Guid.Empty;
            Collect(delegate(IAudioSessionControl2 ctl, ISimpleAudioVolume vol) {
                if (vol.SetMasterVolume(level, ref ctx) == 0) ok = true;
                if (percent > 0) vol.SetMute(false, ref ctx);
            });
            return ok;
        }
        public static int ToggleMute() {
            int seen = 0;
            bool first = false;
            Collect(delegate(IAudioSessionControl2 ctl, ISimpleAudioVolume vol) {
                if (seen == 0) { bool m; if (vol.GetMute(out m) == 0) first = m; }
                seen++;
            });
            if (seen == 0) return -1;
            bool next = !first;
            Guid ctx = Guid.Empty;
            Collect(delegate(IAudioSessionControl2 ctl, ISimpleAudioVolume vol) { vol.SetMute(next, ref ctx); });
            return next ? 1 : 0;
        }
    }
    public static class SpotifyWindow {
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
        [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr hWnd);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
        [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")] static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
        public static bool FocusSpotify() {
            try {
                foreach (var p in Process.GetProcessesByName("Spotify")) {
                    IntPtr h = p.MainWindowHandle;
                    if (h == IntPtr.Zero) continue;
                    if (IsIconic(h)) ShowWindow(h, 9);
                    ShowWindow(h, 5);
                    IntPtr fg = GetForegroundWindow();
                    uint pid;
                    uint fgThread = GetWindowThreadProcessId(fg, out pid);
                    uint curThread = GetCurrentThreadId();
                    bool attached = fgThread != 0 && fgThread != curThread && AttachThreadInput(curThread, fgThread, true);
                    try {
                        BringWindowToTop(h);
                        SetForegroundWindow(h);
                        SetFocus(h);
                    } finally {
                        if (attached) AttachThreadInput(curThread, fgThread, false);
                    }
                    return true;
                }
            } catch {}
            return false;
        }
    }
}
'@
try { Add-Type -TypeDefinition $coreAudioCode -Language CSharp -ErrorAction Stop } catch {}

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [type] $type) {
    $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    if ($task.IsFaulted) { throw $task.Exception.GetBaseException() }
    return $task.Result
}
function Load-WinRt() {
    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
    [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime] | Out-Null
    [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
}
function Get-Manager {
    Load-WinRt
    return Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
}
function Now-Ms {
    return [int64][Math]::Floor(([DateTime]::UtcNow - [DateTime]::new(1970, 1, 1, 0, 0, 0, [DateTimeKind]::Utc)).TotalMilliseconds)
}
function Json($value) {
    return ($value | ConvertTo-Json -Compress -Depth 6)
}
function Read-SpotifyVolume {
    try {
        $muted = $false
        $pct = [MBVolume.SpotifyVolume]::Get([ref]$muted)
        if ($pct -ge 0) { return @{ percent = [int]$pct; muted = [bool]$muted } }
    } catch {}
    return $null
}

if ($Action -eq 'check') {
    try {
        $null = Get-Manager
        [Console]::OutputEncoding = $utf8
        Write-Output '{"ok":true}'
    } catch {
        [Console]::OutputEncoding = $utf8
        Write-Output (Json @{ ok = $false; error = $_.Exception.Message })
    }
    exit 0
}
if ($Action -ne 'run' -or -not $OutFile -or -not $CommandFile -or -not $DeadlineFile -or -not $PreviewDir) { exit 0 }

New-Item -ItemType Directory -Force -Path $PreviewDir | Out-Null
try {
    $cutoff = [DateTime]::UtcNow.AddDays(-1)
    Get-ChildItem -LiteralPath $PreviewDir -Filter 'cover-*' -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTimeUtc -lt $cutoff } | Remove-Item -Force
} catch {}

function Write-State($data) {
    $tmp = "$OutFile.tmp"
    [System.IO.File]::WriteAllText($tmp, (Json $data), $utf8)
    try {
        if (Test-Path -LiteralPath $OutFile) { Remove-Item -LiteralPath $OutFile -Force }
        Move-Item -LiteralPath $tmp -Destination $OutFile -Force
    } catch {
        try { [System.IO.File]::WriteAllText($OutFile, (Json $data), $utf8) } catch {}
    }
}

function Read-Deadline {
    try { return [int64]([System.IO.File]::ReadAllText($DeadlineFile).Trim()) } catch { return 0 }
}

function Select-Session($manager) {
    # Any app that publishes a Windows media session. Prefer what is playing, else the current session.
    $current = $null
    try { $current = $manager.GetCurrentSession() } catch {}
    $sessions = @($manager.GetSessions())
    $playing = @($sessions | Where-Object {
        try { $_.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing' } catch { $false }
    })
    if ($current) {
        try {
            if ($current.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing') { return $current }
        } catch {}
        if ($playing.Count -gt 0) { return $playing[0] }
        return $current
    }
    if ($playing.Count -gt 0) { return $playing[0] }
    if ($sessions.Count -gt 0) { return $sessions[0] }
    return $null
}

function Get-AppName($appId) {
    $a = ([string]$appId).ToLowerInvariant()
    if ($a -match 'spotify') { return 'Spotify' }
    if ($a -match 'msedge') { return 'Edge' }
    if ($a -match 'chrome') { return 'Chrome' }
    if ($a -match 'firefox') { return 'Firefox' }
    if ($a -match 'brave') { return 'Brave' }
    if ($a -match 'opera') { return 'Opera' }
    if ($a -match 'vlc') { return 'VLC' }
    if ($a -match 'zunemusic|mediaplayer|groove') { return 'Media Player' }
    if ($a -match 'foobar') { return 'foobar2000' }
    if ($a -match 'musicbee') { return 'MusicBee' }
    if ($a -match 'aimp') { return 'AIMP' }
    if ($a -match 'itunes') { return 'iTunes' }
    if ($a -match 'youtube') { return 'YouTube' }
    if ($a -match 'mpv|mpc') { return 'MPC' }
    $name = ([string]$appId) -replace '!.*$', '' -replace '_[^_]*$', ''
    if ($name -match '\.([^.]*)$') { $name = $Matches[1] }
    if (-not $name) { return 'Media' }
    if ($name.Length -gt 18) { $name = $name.Substring(0, 18) }
    return $name
}

$asStreamMethod = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsStream' -and $_.GetParameters().Count -eq 1
} | Select-Object -First 1
$previewRel = 'mods/nerds-music-panel/.preview'

function Save-Cover($properties, $key) {
    if (-not $properties.Thumbnail) { return $null }
    $sha = [System.Security.Cryptography.SHA1]::Create()
    $hashBytes = $sha.ComputeHash($utf8.GetBytes($key))
    $hash = (-join ($hashBytes | ForEach-Object { $_.ToString('x2') })).Substring(0, 16)
    $existing = Get-ChildItem -LiteralPath $PreviewDir -Filter "cover-$hash.*" -File -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($existing) { return "$previewRel/$($existing.Name)" }
    $raw = Await ($properties.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $net = $asStreamMethod.Invoke($null, @($raw))
    $memory = [System.IO.MemoryStream]::new()
    try {
        $net.CopyTo($memory)
        $bytes = $memory.ToArray()
    } finally {
        $memory.Dispose()
        $net.Dispose()
    }
    if ($bytes.Length -lt 4) { return $null }
    $ext = 'png'
    if ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8 -and $bytes[2] -eq 0xFF) { $ext = 'jpg' }
    elseif ($bytes[0] -eq 0x47 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46) { $ext = 'gif' }
    elseif ($bytes[0] -eq 0x42 -and $bytes[1] -eq 0x4D) { $ext = 'bmp' }
    elseif ($bytes.Length -ge 12 -and $bytes[0] -eq 0x52 -and $bytes[1] -eq 0x49 -and $bytes[2] -eq 0x46 -and $bytes[3] -eq 0x46 -and $bytes[8] -eq 0x57 -and $bytes[9] -eq 0x45 -and $bytes[10] -eq 0x42 -and $bytes[11] -eq 0x50) { $ext = 'webp' }
    $name = "cover-$hash.$ext"
    [System.IO.File]::WriteAllBytes((Join-Path $PreviewDir $name), $bytes)
    try {
        Get-ChildItem -LiteralPath $PreviewDir -Filter 'cover-*' -File | Sort-Object LastWriteTime -Descending | Select-Object -Skip 8 | Remove-Item -Force
    } catch {}
    return "$previewRel/$name"
}

if (-not (Test-Path -LiteralPath (Split-Path -Parent $OutFile))) {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $OutFile) | Out-Null
}

$manager = $null
$lastCommand = $null
$lastPoll = 0
$pollEvery = 1000
$coverKey = $null
$coverRel = $null
try {
    if (Test-Path -LiteralPath $CommandFile) { $lastCommand = ([System.IO.File]::ReadAllText($CommandFile)).Trim() }
} catch {}

try { $manager = Get-Manager } catch {}

while ((Now-Ms) -lt (Read-Deadline)) {
    $now = Now-Ms

    if (Test-Path -LiteralPath $CommandFile) {
        try {
            $cmdText = ([System.IO.File]::ReadAllText($CommandFile)).Trim()
            if ($cmdText -and $cmdText -ne $lastCommand) {
                $lastCommand = $cmdText
                $parts = $cmdText -split '\|', 2
                if ($parts.Length -eq 2) {
                    $what = $parts[1].Trim().ToLowerInvariant()
                    if ($what -eq 'open') {
                        $focused = $false
                        try { $focused = [MBVolume.SpotifyWindow]::FocusSpotify() } catch {}
                        if (-not $focused) {
                            try { Start-Process 'spotify:' } catch {}
                            Start-Sleep -Milliseconds 450
                            try { $null = [MBVolume.SpotifyWindow]::FocusSpotify() } catch {}
                        }
                        $lastPoll = 0
                    } else {
                        try {
                            if ($what -like 'vol:*') {
                                $pct = [int]$what.Substring(4)
                                $null = [MBVolume.SpotifyVolume]::Set($pct)
                                $lastPoll = 0
                            } elseif ($what -eq 'mute') {
                                $null = [MBVolume.SpotifyVolume]::ToggleMute()
                                $lastPoll = 0
                            } else {
                                if (-not $manager) { $manager = Get-Manager }
                                $target = Select-Session $manager
                                if ($target) {
                                    if ($what -like 'seek:*') {
                                        $seekMs = [int64]$what.Substring(5)
                                        if ($seekMs -lt 0) { $seekMs = 0 }
                                        $null = Await ($target.TryChangePlaybackPositionAsync([int64]($seekMs * 10000))) ([bool])
                                    } elseif ($what -eq 'shuffle') {
                                        $pbNow = $target.GetPlaybackInfo()
                                        $curShuffle = $false
                                        try { if ($pbNow.IsShuffleActive -ne $null) { $curShuffle = [bool]$pbNow.IsShuffleActive } } catch {}
                                        $null = Await ($target.TryChangeShuffleActiveAsync(-not $curShuffle)) ([bool])
                                    } elseif ($what -eq 'repeat') {
                                        $pbNow = $target.GetPlaybackInfo()
                                        $curRepeat = 'None'
                                        try { if ($pbNow.AutoRepeatMode -ne $null) { $curRepeat = $pbNow.AutoRepeatMode.ToString() } } catch {}
                                        $nextRepeat = switch ($curRepeat) { 'None' { 'List' } 'List' { 'Track' } default { 'None' } }
                                        $enumRepeat = [Windows.Media.MediaPlaybackAutoRepeatMode]$nextRepeat
                                        $null = Await ($target.TryChangeAutoRepeatModeAsync($enumRepeat)) ([bool])
                                    } else {
                                        switch ($what) {
                                            'toggle' { $null = Await ($target.TryTogglePlayPauseAsync()) ([bool]) }
                                            'play' { $null = Await ($target.TryPlayAsync()) ([bool]) }
                                            'pause' { $null = Await ($target.TryPauseAsync()) ([bool]) }
                                            'next' { $null = Await ($target.TrySkipNextAsync()) ([bool]) }
                                            'prev' { $null = Await ($target.TrySkipPreviousAsync()) ([bool]) }
                                        }
                                    }
                                    $lastPoll = 0
                                }
                            }
                        } catch {}
                    }
                }
            }
        } catch {}
    }

    if ($now - $lastPoll -ge $pollEvery) {
        $lastPoll = Now-Ms
        $payload = [ordered]@{
            ok = $true
            spotify = $false
            isSpotify = $false
            app = ''
            appName = ''
            title = ''
            artist = ''
            album = ''
            status = ''
            playing = $false
            position = 0
            duration = 0
            volume = $null
            muted = $false
            shuffle = $null
            repeat = $null
            cover = $null
            controls = @{ playPause = $false; next = $false; prev = $false; shuffle = $false; repeat = $false }
            updated = $lastPoll
        }
        try {
            if (-not $manager) { $manager = Get-Manager }
            $target = Select-Session $manager
            if ($target) {
                $props = Await ($target.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
                $playback = $target.GetPlaybackInfo()
                $timeline = $target.GetTimelineProperties()
                $status = $playback.PlaybackStatus.ToString()
                $title = [string]$props.Title
                $artist = [string]$props.Artist
                $album = [string]$props.AlbumTitle
                $key = "$title|$artist|$album"
                if ($key -ne $coverKey -or -not $coverRel) {
                    $coverKey = $key
                    $coverRel = $null
                    try { $coverRel = Save-Cover $props $key } catch { $coverRel = $null }
                }
                $position = 0
                $duration = 0
                try {
                    $position = [int64][Math]::Max(0, $timeline.Position.TotalMilliseconds)
                    $duration = [int64][Math]::Max(0, $timeline.EndTime.TotalMilliseconds)
                } catch {}
                $appId = [string]$target.SourceAppUserModelId
                $isSpotify = $appId -match '(?i)spotify'
                $payload.spotify = $true
                $payload.isSpotify = [bool]$isSpotify
                $payload.app = $appId
                $payload.appName = Get-AppName $appId
                $payload.title = $title
                $payload.artist = $artist
                $payload.album = $album
                $payload.status = $status
                $payload.playing = ($status -eq 'Playing')
                $payload.position = $position
                $payload.duration = $duration
                if ($isSpotify) {
                    $vol = Read-SpotifyVolume
                    if ($vol) {
                        $payload.volume = $vol.percent
                        $payload.muted = $vol.muted
                    }
                }
                try { if ($playback.IsShuffleActive -ne $null) { $payload.shuffle = [bool]$playback.IsShuffleActive } } catch {}
                try { if ($playback.AutoRepeatMode -ne $null) { $payload.repeat = $playback.AutoRepeatMode.ToString() } } catch {}
                $payload.cover = $coverRel
                $controls = $playback.Controls
                $payload.controls = @{
                    playPause = [bool]$controls.IsPlayPauseToggleEnabled
                    next = [bool]$controls.IsNextEnabled
                    prev = [bool]$controls.IsPreviousEnabled
                    shuffle = [bool]$controls.IsShuffleEnabled
                    repeat = [bool]$controls.IsRepeatEnabled
                }
                if ($status -eq 'Playing') { $pollEvery = 500 } else { $pollEvery = 1500 }
            } else {
                $coverKey = $null
                $coverRel = $null
                $pollEvery = 2000
            }
        } catch {
            $payload.ok = $false
            $payload.error = $_.Exception.Message
            $pollEvery = 2000
        }
        Write-State $payload
    }

    Start-Sleep -Milliseconds 80
}
