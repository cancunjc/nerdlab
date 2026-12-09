# HerdrProMax files panel: the Mermaid diagrams of a Markdown preview as PNG
# (idea from Warp). mermaid.js draws each one in Microsoft Edge (headless),
# Edge prints it to a PDF the size of the diagram, and Windows' PDF renderer
# turns that into a PNG. mermaid.js is downloaded once from jsDelivr into
# %LOCALAPPDATA%\herdrpromax\mermaid; the diagrams never leave this computer.
#
# mermaid.ps1 -In <diagrams.json: ["graph TD; A-->B", ...]> -Out <folder> -Stamp <name> [-Dark] [-Background '#rrggbb']
# Prints a JSON array in the same order: {"png": "<base64>"} or {"error": "<why>"}.
param([string] $In, [string] $Out, [string] $Stamp, [switch] $Dark, [string] $Background = '#ffffff')

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
New-Item -ItemType Directory -Force -Path $Out | Out-Null

$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
    Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $edge) { throw 'Drawing Mermaid diagrams needs Microsoft Edge' }

$lib = Join-Path $env:LOCALAPPDATA 'herdrpromax\mermaid'
$js = Join-Path $lib 'mermaid.min.js'
if (-not (Test-Path -LiteralPath $js)) {
    New-Item -ItemType Directory -Force -Path $lib | Out-Null
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $download = "$js.download"
    Invoke-WebRequest -UseBasicParsing -Uri 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js' -OutFile $download
    Move-Item -LiteralPath $download -Destination $js -Force
}

# Windows' own PDF renderer (Windows.Data.Pdf), as in pages.ps1.
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$forResult = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
$forAction = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' } | Select-Object -First 1
function Await($operation, [type] $type) {
    $task = $forResult.MakeGenericMethod($type).Invoke($null, @($operation))
    $task.Wait() | Out-Null
    $task.Result
}
function Finish($action) { $forAction.Invoke($null, @($action)).Wait() | Out-Null }
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType = WindowsRuntime]

$theme = if ($Dark) { 'dark' } else { 'default' }
$folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync((Resolve-Path -LiteralPath $Out).ProviderPath)) ([Windows.Storage.StorageFolder])
$edgeProfile = Join-Path $env:TEMP 'herdrpromax-edge'
$diagrams = @(Get-Content -Raw -Encoding UTF8 -LiteralPath $In | ConvertFrom-Json)
$results = @()
for ($i = 0; $i -lt $diagrams.Count; $i++) {
    $name = "$Stamp-m$i"
    $html = Join-Path $Out "$name.html"
    $pdf = Join-Path $Out "$name.pdf"
    try {
        # The code as a JavaScript string; "</" can't end the script early.
        $code = (ConvertTo-Json -Compress -InputObject ([string] $diagrams[$i])) -replace '</', '<\/'
        $page = @"
<!doctype html><html><head><meta charset="utf-8">
<style>@page{size:400px 200px;margin:0}html,body{margin:0;background:$Background;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>
<script src="$(([Uri] $js).AbsoluteUri)"></script></head><body><div id="d" style="display:inline-block;padding:12px"></div><script>
mermaid.initialize({ startOnLoad: false, theme: '$theme', securityLevel: 'strict' });
mermaid.render('g', $code).then(function (r) {
  var d = document.getElementById('d'); d.innerHTML = r.svg;
  var s = d.querySelector('svg'), b = s.viewBox.baseVal, w = Math.ceil(b && b.width ? b.width : s.getBoundingClientRect().width), h = Math.ceil(b && b.height ? b.height : s.getBoundingClientRect().height);
  s.style.maxWidth = 'none'; s.setAttribute('width', w); s.setAttribute('height', h);
  var st = document.createElement('style'); st.textContent = '@page{size:' + (w + 24) + 'px ' + (h + 24) + 'px;margin:0}'; document.head.appendChild(st);
}).catch(function (e) {
  document.body.textContent = 'Mermaid: ' + (e && e.message ? e.message : e);
});
</script></body></html>
"@
        [IO.File]::WriteAllText($html, $page, [Text.UTF8Encoding]::new($true))
        # Its own profile: with the person's, a running Edge would take the job and return at once.
        # The virtual time lets mermaid finish drawing before Edge prints.
        $line = '--headless --disable-gpu --no-first-run --no-default-browser-check --no-pdf-header-footer --virtual-time-budget=10000 --user-data-dir="{0}" --print-to-pdf="{1}" "{2}"' -f $edgeProfile, $pdf, ([Uri] $html).AbsoluteUri
        $edgeProcess = Start-Process -FilePath $edge -ArgumentList $line -PassThru -WindowStyle Hidden
        if (-not $edgeProcess.WaitForExit(60000)) {
            try { $edgeProcess.Kill() } catch {}
            throw 'Edge took too long to draw the diagram'
        }
        if (-not (Test-Path -LiteralPath $pdf)) { throw 'Edge did not draw the diagram' }
        $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path -LiteralPath $pdf).ProviderPath)) ([Windows.Storage.StorageFile])
        $document = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
        $pdfPage = $document.GetPage(0)
        $png = Await ($folder.CreateFileAsync("$name.png", [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
        $stream = Await ($png.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
        $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
        $options.DestinationWidth = [uint32] [Math]::Min(3200, [Math]::Round($pdfPage.Size.Width * 2))
        Finish ($pdfPage.RenderToStreamAsync($stream, $options))
        $stream.Dispose()
        $pdfPage.Dispose()
        $pngPath = Join-Path $Out "$name.png"
        $results += @{ png = [Convert]::ToBase64String([IO.File]::ReadAllBytes($pngPath)) }
        Remove-Item -LiteralPath $pngPath -Force -ErrorAction SilentlyContinue
    } catch {
        $results += @{ error = "$($_.Exception.Message)" }
    } finally {
        Remove-Item -LiteralPath $html, $pdf -Force -ErrorAction SilentlyContinue
    }
}
ConvertTo-Json -Compress -Depth 3 -InputObject @($results)
