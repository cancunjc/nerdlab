# HerdrProMax files panel: turns an Office document into a PDF (to show its
# pages) or an old spreadsheet into .xlsx (to read it as a table). Dot-sourced
# by pages.ps1 and sheets.ps1. Uses Microsoft Office when it's installed, read
# only and with macros off, else LibreOffice in its own profile.

function Convert-Document([string] $File, [string] $Target, [ValidateSet('pdf', 'xlsx')] [string] $Format) {
    $ext = [IO.Path]::GetExtension($File).ToLowerInvariant()
    $File = (Resolve-Path -LiteralPath $File).ProviderPath
    $word = @('.doc', '.docx', '.rtf', '.odt')
    $slides = @('.ppt', '.pptx', '.odp')
    $sheets = @('.xls', '.xlsx', '.xlsm', '.ods')
    $app = if ($word -contains $ext) { 'Word.Application' } elseif ($slides -contains $ext) { 'PowerPoint.Application' } elseif ($sheets -contains $ext) { 'Excel.Application' }
    if ($app -and [Type]::GetTypeFromProgID($app)) {
        try { Convert-WithOffice $app $File $Target $Format; return } catch { $officeError = $_ }
    }
    $soffice = @("$env:ProgramFiles\LibreOffice\program\soffice.exe", "${env:ProgramFiles(x86)}\LibreOffice\program\soffice.exe") |
        Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $soffice) {
        if ($officeError) { throw $officeError }
        throw 'Previewing this file needs Microsoft Office or LibreOffice'
    }
    Convert-WithLibreOffice $soffice $File $Target $Format
}

function Convert-WithOffice([string] $App, [string] $File, [string] $Target, [string] $Format) {
    $forceDisable = 3 # msoAutomationSecurityForceDisable: no macros
    switch ($App) {
        'Word.Application' {
            $word = New-Object -ComObject Word.Application
            try {
                $word.Visible = $false; $word.DisplayAlerts = 0; $word.AutomationSecurity = $forceDisable
                # FileName, ConfirmConversions, ReadOnly, AddToRecentFiles
                $doc = $word.Documents.Open($File, $false, $true, $false)
                try { $doc.ExportAsFixedFormat($Target, 17) } finally { $doc.Close(0) }
            } finally { $word.Quit(); [void] [Runtime.InteropServices.Marshal]::ReleaseComObject($word) }
        }
        'PowerPoint.Application' {
            # PowerPoint runs once per user: leave it open if the person was using it.
            $running = [bool] (Get-Process POWERPNT -ErrorAction SilentlyContinue)
            $ppt = New-Object -ComObject PowerPoint.Application
            try {
                $ppt.AutomationSecurity = $forceDisable
                # FileName, ReadOnly, Untitled, WithWindow
                $pres = $ppt.Presentations.Open($File, -1, 0, 0)
                try { $pres.SaveAs($Target, 32) } finally { $pres.Close() }
            } finally { if (-not $running) { $ppt.Quit() }; [void] [Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) }
        }
        'Excel.Application' {
            $excel = New-Object -ComObject Excel.Application
            try {
                $excel.Visible = $false; $excel.DisplayAlerts = $false; $excel.AutomationSecurity = $forceDisable
                # FileName, UpdateLinks, ReadOnly
                $book = $excel.Workbooks.Open($File, 0, $true)
                try {
                    if ($Format -eq 'pdf') { $book.ExportAsFixedFormat(0, $Target) } else { $book.SaveAs($Target, 51) }
                } finally { $book.Close($false) }
            } finally { $excel.Quit(); [void] [Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
        }
    }
    if (-not (Test-Path -LiteralPath $Target)) { throw 'Office did not convert the file' }
}

function Convert-WithLibreOffice([string] $Soffice, [string] $File, [string] $Target, [string] $Format) {
    $dir = Join-Path $env:TEMP ('herdrpromax-lo-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    try {
        # Its own profile, so a LibreOffice the person has open doesn't take the job.
        $profileUrl = ([Uri] (Join-Path $env:TEMP 'herdrpromax-libreoffice')).AbsoluteUri
        $line = '-env:UserInstallation={0} --headless --norestore --convert-to {1} --outdir "{2}" "{3}"' -f $profileUrl, $Format, $dir, $File
        $process = Start-Process -FilePath $Soffice -ArgumentList $line -PassThru -WindowStyle Hidden
        if (-not $process.WaitForExit(120000)) {
            try { $process.Kill() } catch {}
            throw 'LibreOffice took too long to convert the file'
        }
        $made = Get-ChildItem -LiteralPath $dir -Filter "*.$Format" | Select-Object -First 1
        if (-not $made) { throw 'LibreOffice did not convert the file' }
        Move-Item -LiteralPath $made.FullName -Destination $Target -Force
    } finally { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
}
