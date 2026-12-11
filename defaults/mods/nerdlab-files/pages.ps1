# NerdLab files panel: renders a PDF, or an HTML page printed by Microsoft
# Edge, to PNG pages for the preview (gpui shows images, not PDFs or web pages).
# Prints {"pages": [png names in Out], "ratios": [height / width], "total": page count,
# "pdf": the PDF it read, "modified": the source's write time} as JSON.
#
# pages.ps1 -Pdf <file>  -Out <folder> -Stamp <name>
# pages.ps1 -Html <file> -Out <folder> -Stamp <name>
# pages.ps1 -Office <file> -Out <folder> -Stamp <name>   (Word or PowerPoint, through a PDF: office.ps1)
# -From and -Max pick the pages (the panel draws the first ones, then the rest in batches,
# from the returned "pdf"). -Since: when the source's write time is still that, prints {"same": true}.
param([string] $Pdf, [string] $Html, [string] $Office, [string] $Out, [string] $Stamp, [int] $From = 0, [int] $Max = 40, [int] $Width = 1400, [string] $Since)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
New-Item -ItemType Directory -Force -Path $Out | Out-Null

$source = @($Pdf, $Office) | Where-Object { $_ } | Select-Object -First 1
$modified = if ($source) { [string] (Get-Item -LiteralPath $source).LastWriteTimeUtc.Ticks } else { '' }
if ($Since -and $Since -eq $modified) { '{"same":true}'; exit }

if ($Html) {
    $edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
        Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $edge) { throw 'Previewing HTML needs Microsoft Edge' }
    $Pdf = Join-Path $Out "$Stamp.pdf"
    # Its own profile: with the person's, a running Edge would take the job and return at once.
    $edgeProfile = Join-Path $env:TEMP 'nerdlab-edge'
    $line = '--headless --disable-gpu --no-first-run --no-default-browser-check --no-pdf-header-footer --disable-extensions --disable-component-update --disable-background-networking --disable-sync --user-data-dir="{0}" --print-to-pdf="{1}" "{2}"' -f $edgeProfile, $Pdf, ([Uri] $Html).AbsoluteUri
    $edgeProcess = Start-Process -FilePath $edge -ArgumentList $line -PassThru -WindowStyle Hidden
    if (-not $edgeProcess.WaitForExit(60000)) {
        try { $edgeProcess.Kill() } catch {}
        throw 'Edge took too long to print the page'
    }
    if (-not (Test-Path -LiteralPath $Pdf)) { throw 'Edge did not print the page' }
}

if ($Office) {
    . (Join-Path $PSScriptRoot 'office.ps1')
    $Pdf = Join-Path $Out "$Stamp.pdf"
    Convert-Document $Office $Pdf 'pdf'
}

# Windows' own PDF renderer (Windows.Data.Pdf), awaited from Windows PowerShell.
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

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path -LiteralPath $Pdf).ProviderPath)) ([Windows.Storage.StorageFile])
$document = Await ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($file)) ([Windows.Data.Pdf.PdfDocument])
$folder = Await ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync((Resolve-Path -LiteralPath $Out).ProviderPath)) ([Windows.Storage.StorageFolder])
$names = @()
$ratios = @()
for ($i = $From; $i -lt [Math]::Min([int] $document.PageCount, $From + $Max); $i++) {
    $page = $document.GetPage($i)
    $png = Await ($folder.CreateFileAsync("$Stamp-$i.png", [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
    $stream = Await ($png.OpenAsync([Windows.Storage.FileAccessMode]::ReadWrite)) ([Windows.Storage.Streams.IRandomAccessStream])
    $options = New-Object Windows.Data.Pdf.PdfPageRenderOptions
    $options.DestinationWidth = $Width
    Finish ($page.RenderToStreamAsync($stream, $options))
    $stream.Dispose()
    $names += $png.Name
    $ratios += [Math]::Round($page.Size.Height / $page.Size.Width, 5)
    $page.Dispose()
}
ConvertTo-Json -Compress -InputObject @{ pages = @($names); ratios = @($ratios); total = [int] $document.PageCount; pdf = $Pdf; modified = $modified }
