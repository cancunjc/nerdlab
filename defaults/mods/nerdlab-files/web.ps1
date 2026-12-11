# NerdLab files panel: an HTML page as a browser shows it, at the panel's size.
# Microsoft Edge (headless, its own profile) opens it in a window as wide and
# tall as the preview, so the page's own responsive rules apply, and the whole
# page is taken as PNG strips (gpui shows images, not web pages) through the
# DevTools protocol. Prints {"pages": [png names in Out], "ratios": [height / width],
# "total": strip count} as JSON.
#
# web.ps1 -Html <file> -Out <folder> -Stamp <name> -Width <px> -Height <px>
param([string] $Html, [string] $Out, [string] $Stamp, [int] $Width = 800, [int] $Height = 900, [int] $Scale = 2, [int] $Max = 40)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
New-Item -ItemType Directory -Force -Path $Out | Out-Null

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $edge) { throw 'Previewing HTML needs Microsoft Edge' }

# Its own profile: with the person's, a running Edge would take the page and return at once.
$edgeProfile = Join-Path $env:TEMP 'nerdlab-edge-web'
New-Item -ItemType Directory -Force -Path $edgeProfile | Out-Null
$portFile = Join-Path $edgeProfile 'DevToolsActivePort'
Remove-Item -LiteralPath $portFile -Force -ErrorAction SilentlyContinue
$line = '--headless=new --disable-gpu --no-first-run --no-default-browser-check --disable-extensions --disable-component-update --disable-background-networking --disable-sync --hide-scrollbars --remote-debugging-port=0 --remote-allow-origins=* --user-data-dir="{0}" --window-size={1},{2} about:blank' -f $edgeProfile, $Width, $Height
$edgeProcess = Start-Process -FilePath $edge -ArgumentList $line -PassThru -WindowStyle Hidden

$none = [Threading.CancellationToken]::None
$socket = $null
function Send([string] $method, $params) {
    $script:sent++
    $json = ConvertTo-Json -Compress -Depth 10 -InputObject @{ id = $script:sent; method = $method; params = $params }
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $socket.SendAsync([ArraySegment[byte]]::new($bytes), [Net.WebSockets.WebSocketMessageType]::Text, $true, $none).Wait()
    $script:sent
}
function Receive {
    $buffer = New-Object byte[] 262144
    $message = New-Object IO.MemoryStream
    do {
        $task = $socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $none)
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

try {
    $deadline = (Get-Date).AddSeconds(20)
    $port = $null
    while (-not $port) {
        if ((Get-Date) -gt $deadline -or $edgeProcess.HasExited) { throw 'Edge did not start' }
        $lines = @(Get-Content -LiteralPath $portFile -ErrorAction SilentlyContinue)
        if ($lines.Count -ge 2) { $port = $lines[0] } else { Start-Sleep -Milliseconds 40 }
    }
    $targets = Invoke-RestMethod -Uri "http://127.0.0.1:$port/json/list" -UseBasicParsing
    $page = $targets | Where-Object { $_.type -eq 'page' } | Select-Object -First 1
    if (-not $page) { throw 'Edge has no page open' }
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    $socket.ConnectAsync([Uri] $page.webSocketDebuggerUrl, $none).Wait()

    $null = Call 'Emulation.setDeviceMetricsOverride' @{ width = $Width; height = $Height; deviceScaleFactor = $Scale; mobile = $false }
    $null = Call 'Page.enable'
    $null = Call 'Page.navigate' @{ url = ([Uri] $Html).AbsoluteUri }
    for (;;) { if ((Receive).method -eq 'Page.loadEventFired') { break } }
    # Web fonts in, and one more frame, so what's taken is what a browser would show.
    $null = Call 'Runtime.evaluate' @{ expression = 'document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))'; awaitPromise = $true }
    $tall = (Call 'Runtime.evaluate' @{ expression = 'Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))'; returnByValue = $true }).result.value
    $tall = [Math]::Max(1, [int] $tall)

    # Strips no taller than the window, so no image gets too big for the screen.
    $strip = [Math]::Max(400, $Height)
    $total = [int] [Math]::Ceiling($tall / $strip)
    $names = @()
    $ratios = @()
    for ($i = 0; $i -lt [Math]::Min($total, $Max); $i++) {
        $top = $i * $strip
        $high = [Math]::Min($strip, $tall - $top)
        $shot = Call 'Page.captureScreenshot' @{ format = 'png'; captureBeyondViewport = $true; clip = @{ x = 0; y = $top; width = $Width; height = $high; scale = 1 } }
        $name = "$Stamp-$i.png"
        [IO.File]::WriteAllBytes((Join-Path $Out $name), [Convert]::FromBase64String($shot.data))
        $names += $name
        $ratios += [Math]::Round($high / $Width, 5)
    }
    ConvertTo-Json -Compress -InputObject @{ pages = @($names); ratios = @($ratios); total = $total }
} finally {
    if ($socket) { $socket.Dispose() }
    try { if (-not $edgeProcess.HasExited) { $edgeProcess.Kill() } } catch {}
}
