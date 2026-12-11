# NerdLab files panel: an HTML page as a browser shows it, at the panel's size.
# Microsoft Edge (headless, its own profile) shows it in a window as wide and
# tall as the preview, so the page's own responsive rules apply, and the page
# is taken as PNG strips (gpui shows images, not web pages) through the
# DevTools protocol.
#
# A PowerShell process costs about a second to start and stop, and Edge more, so
# both stay up: `web.ps1 -Start -Out <preview folder>` starts this script as a
# hidden server (once per preview folder) and prints {"port", "token"}. The panel
# then asks it with curl, which starts at once:
#   GET http://127.0.0.1:<port>/?token=&html=&width=&height=&from=&max=&stamp=
# -> {"pages": [png names in Out], "ratios": [height / width], "total": strip count},
# or {"error": "..."}. The same file at another size is only laid out again, not
# loaded again. The server answers only with its token, reads and writes only in
# its preview folder, and quits (closing Edge) when the app that started it is
# gone or after IDLE minutes without a request.
param([switch] $Start, [switch] $Serve, [string] $Out, [int] $App = 0)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$IDLE = 10
New-Item -ItemType Directory -Force -Path $Out | Out-Null
$Out = [IO.Path]::GetFullPath($Out).TrimEnd('\')
# One server per preview folder (per app home), with its own Edge profile: with the
# person's, a running Edge would take the page.
$sha = [Security.Cryptography.SHA1]::Create()
$key = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Out.ToLowerInvariant()))[0..5] | ForEach-Object { $_.ToString('x2') })
$state = Join-Path $env:TEMP "nerdlab-web\$key"
New-Item -ItemType Directory -Force -Path $state | Out-Null
$stateFile = Join-Path $state 'server.json'

if ($Start) {
    $running = Get-Content -LiteralPath $stateFile -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
    if ($running -and (Get-Process -Id $running.pid -ErrorAction SilentlyContinue)) {
        ConvertTo-Json -Compress -InputObject @{ port = $running.port; token = $running.token }
        exit
    }
    Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue
    # The app is the one that ran this script.
    $app = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
    Start-Process -FilePath powershell -WindowStyle Hidden -ArgumentList @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
        '-WindowStyle', 'Hidden', '-File', "`"$PSCommandPath`"", '-Serve', '-Out', "`"$Out`"", '-App', $app) | Out-Null
    $deadline = (Get-Date).AddSeconds(30)
    for (;;) {
        $running = Get-Content -LiteralPath $stateFile -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
        if ($running) { break }
        if ((Get-Date) -gt $deadline) { throw 'The HTML preview did not start' }
        Start-Sleep -Milliseconds 50
    }
    ConvertTo-Json -Compress -InputObject @{ port = $running.port; token = $running.token }
    exit
}
if (-not $Serve) { throw 'web.ps1 -Start -Out <folder>' }

# ---- The server ----

# Drawn as sharp as the screen shows it (Windows' display scale, 100% = 96 dpi).
$dpi = (Get-ItemProperty -Path 'HKCU:\Control Panel\Desktop\WindowMetrics' -Name AppliedDPI -ErrorAction SilentlyContinue).AppliedDPI
$scale = [Math]::Max(1, [Math]::Min(3, $(if ($dpi) { $dpi / 96 } else { 1 })))
$edgeProfile = Join-Path $state 'edge'
$portFile = Join-Path $edgeProfile 'DevToolsActivePort'
$none = [Threading.CancellationToken]::None
$edgeProcess = $null
$socket = $null
$loaded = $null
$sent = 0

function Send([string] $method, $params) {
    $script:sent++
    $json = ConvertTo-Json -Compress -Depth 10 -InputObject @{ id = $script:sent; method = $method; params = $params }
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $script:socket.SendAsync([ArraySegment[byte]]::new($bytes), [Net.WebSockets.WebSocketMessageType]::Text, $true, $none).Wait()
    $script:sent
}
function Receive {
    $buffer = New-Object byte[] 262144
    $message = New-Object IO.MemoryStream
    do {
        $task = $script:socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $none)
        if (-not $task.Wait(30000)) { throw 'Edge took too long to show the page' }
        $message.Write($buffer, 0, $task.Result.Count)
    } while (-not $task.Result.EndOfMessage)
    [Text.Encoding]::UTF8.GetString($message.ToArray()) | ConvertFrom-Json
}
function Call([string] $method, $params = @{}) {
    $id = Send $method $params
    for (;;) {
        $reply = Receive
        if ($reply.id -eq $id) {
            if ($reply.error) { throw "Edge: $($reply.error.message)" }
            return $reply.result
        }
    }
}
function Reset {
    if ($script:socket) { $script:socket.Dispose() }
    $script:socket = $null
    $script:loaded = $null
}
# Edge running, and a DevTools connection to its page.
function Connect {
    if ($script:socket -and $script:socket.State -eq 'Open' -and $script:edgeProcess -and -not $script:edgeProcess.HasExited) { return }
    Reset
    if (-not $script:edgeProcess -or $script:edgeProcess.HasExited) {
        $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
            Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
        if (-not $edge) { throw 'Previewing HTML needs Microsoft Edge' }
        Remove-Item -LiteralPath $portFile -Force -ErrorAction SilentlyContinue
        $line = '--headless=new --disable-gpu --no-first-run --no-default-browser-check --disable-extensions --disable-component-update --disable-background-networking --disable-sync --hide-scrollbars --remote-debugging-port=0 --remote-allow-origins=* --user-data-dir="{0}" about:blank' -f $edgeProfile
        $script:edgeProcess = Start-Process -FilePath $edge -ArgumentList $line -PassThru -WindowStyle Hidden
    }
    $deadline = (Get-Date).AddSeconds(20)
    for (;;) {
        $lines = @(Get-Content -LiteralPath $portFile -ErrorAction SilentlyContinue)
        if ($lines.Count -ge 2) {
            try {
                $targets = Invoke-RestMethod -Uri "http://127.0.0.1:$($lines[0])/json/list" -UseBasicParsing -TimeoutSec 3
                $page = $targets | Where-Object { $_.type -eq 'page' } | Select-Object -First 1
                if ($page) { break }
            } catch {}
        }
        if ((Get-Date) -gt $deadline -or $script:edgeProcess.HasExited) { throw 'Edge did not start' }
        Start-Sleep -Milliseconds 40
    }
    $script:socket = [Net.WebSockets.ClientWebSocket]::new()
    $script:socket.ConnectAsync([Uri] $page.webSocketDebuggerUrl, $none).Wait()
    $null = Call 'Page.enable'
}
function Render($q) {
    Connect
    $width = [int] $q.width; $height = [int] $q.height; $from = [int] $q.from; $max = [int] $q.max
    $null = Call 'Emulation.setDeviceMetricsOverride' @{ width = $width; height = $height; deviceScaleFactor = $scale; mobile = $false }
    $url = ([Uri] $q.html).AbsoluteUri
    if ($script:loaded -ne $url) {
        $script:loaded = $null
        $null = Call 'Page.navigate' @{ url = $url }
        for (;;) { if ((Receive).method -eq 'Page.loadEventFired') { break } }
        $script:loaded = $url
    }
    # Web fonts in, and the size laid out, so what's taken is what a browser would show.
    $null = Call 'Runtime.evaluate' @{ expression = 'document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))'; awaitPromise = $true }
    $tall = (Call 'Runtime.evaluate' @{ expression = 'Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))'; returnByValue = $true }).result.value
    $tall = [Math]::Max(1, [int] $tall)
    # Strips no taller than the window, so no image gets too big for the screen.
    $strip = [Math]::Max(400, $height)
    $total = [int] [Math]::Ceiling($tall / $strip)
    $names = @()
    $ratios = @()
    for ($i = $from; $i -lt [Math]::Min($total, $from + $max); $i++) {
        $top = $i * $strip
        $high = [Math]::Min($strip, $tall - $top)
        $shot = Call 'Page.captureScreenshot' @{ format = 'png'; captureBeyondViewport = $true; clip = @{ x = 0; y = $top; width = $width; height = $high; scale = 1 } }
        $name = "$($q.stamp)-$i.png"
        [IO.File]::WriteAllBytes((Join-Path $Out $name), [Convert]::FromBase64String($shot.data))
        $names += $name
        $ratios += [Math]::Round($high / $width, 5)
    }
    ConvertTo-Json -Compress -InputObject @{ pages = @($names); ratios = @($ratios); total = $total }
}
function Answer([string] $request) {
    if ($request -notmatch '^GET /\?(\S*) HTTP') { throw 'Bad request' }
    $q = @{}
    foreach ($pair in $Matches[1].Split('&')) {
        $k, $v = $pair.Split('=', 2)
        if ($k) { $q[$k] = [Uri]::UnescapeDataString("$v") }
    }
    if ($q.token -ne $token) { throw 'Bad token' }
    if ($q.stamp -notmatch '^\d+$') { throw 'Bad stamp' }
    $html = [IO.Path]::GetFullPath($q.html)
    if (-not $html.StartsWith("$Out\", [StringComparison]::OrdinalIgnoreCase) -or $html -notmatch '\.html$') { throw 'Only pages in the preview folder' }
    $q.html = $html
    try { Render $q } catch { Reset; Render $q }
}

$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$token = [guid]::NewGuid().ToString('N')
Set-Content -LiteralPath $stateFile -Value (ConvertTo-Json -Compress -InputObject @{ port = $listener.LocalEndpoint.Port; token = $token; pid = $PID })
$used = Get-Date
try {
    # Edge starts while the first request is on its way (it waits in the listener's queue).
    try { Connect } catch { Reset }
    for (;;) {
        $accept = $listener.AcceptTcpClientAsync()
        while (-not $accept.Wait(5000)) {
            if (($App -and -not (Get-Process -Id $App -ErrorAction SilentlyContinue)) -or ((Get-Date) - $used).TotalMinutes -gt $IDLE) { return }
        }
        $client = $accept.Result
        $used = Get-Date
        try {
            $stream = $client.GetStream()
            $stream.ReadTimeout = 5000
            $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::ASCII)
            $request = $reader.ReadLine()
            while ($reader.ReadLine()) {}
            $body = try { Answer $request } catch { ConvertTo-Json -Compress -InputObject @{ error = $_.Exception.Message } }
            $bytes = [Text.Encoding]::UTF8.GetBytes($body)
            $head = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: application/json`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n`r`n")
            $stream.Write($head, 0, $head.Length)
            $stream.Write($bytes, 0, $bytes.Length)
            $stream.Flush()
        } catch {} finally { $client.Dispose() }
    }
} finally {
    $listener.Stop()
    Reset
    if ($edgeProcess -and -not $edgeProcess.HasExited) { try { $edgeProcess.Kill() } catch {} }
    $mine = Get-Content -LiteralPath $stateFile -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
    if ($mine -and $mine.pid -eq $PID) { Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue }
}
