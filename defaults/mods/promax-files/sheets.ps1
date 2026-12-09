# HerdrProMax files panel: reads a spreadsheet's sheets as rows of text, for
# the table preview. .xlsx/.xlsm are read straight from their XML (no Office
# needed); .xls/.ods are turned into .xlsx first (office.ps1).
# Prints {"sheets": [{"name", "rows": [[text]], "more": rows were cut}]} as JSON.
#
# sheets.ps1 -File <spreadsheet> -Out <folder> -Stamp <name>
param([string] $File, [string] $Out, [string] $Stamp, [int] $MaxRows = 3000, [int] $MaxCols = 100, [int] $MaxCells = 300000)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression, System.Web.Extensions

$path = (Resolve-Path -LiteralPath $File).ProviderPath
if ((Get-Item -LiteralPath $path).Length -gt 50MB) { throw 'over 50 MB' }
$ext = [IO.Path]::GetExtension($path).ToLowerInvariant()
if ($ext -ne '.xlsx' -and $ext -ne '.xlsm') {
    . (Join-Path $PSScriptRoot 'office.ps1')
    New-Item -ItemType Directory -Force -Path $Out | Out-Null
    $converted = Join-Path $Out "$Stamp.xlsx"
    Convert-Document $path $converted 'xlsx'
    $path = $converted
}

$relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
$invariant = [Globalization.CultureInfo]::InvariantCulture

# Shared read: Excel may have the file open.
$stream = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite')
$zip = New-Object IO.Compression.ZipArchive($stream, [IO.Compression.ZipArchiveMode]::Read)

function Read-Xml([string] $name) {
    $entry = $zip.GetEntry($name)
    if (-not $entry) { return $null }
    $reader = New-Object IO.StreamReader($entry.Open())
    try { [xml] $reader.ReadToEnd() } finally { $reader.Dispose() }
}

# A, B, ... Z, AA ... from a cell reference such as "AB12", zero-based.
function Get-Column([string] $ref) {
    $n = 0
    foreach ($ch in $ref.ToCharArray()) {
        if ($ch -ge 'A' -and $ch -le 'Z') { $n = $n * 26 + ([int] $ch - 64) } else { break }
    }
    return $n - 1
}

try {
    $strings = @()
    $shared = Read-Xml 'xl/sharedStrings.xml'
    if ($shared) {
        $strings = @(foreach ($si in $shared.GetElementsByTagName('si')) {
            # Rich text runs join; phonetic hints (rPh) are left out.
            (@(foreach ($t in $si.GetElementsByTagName('t')) { if ($t.ParentNode.LocalName -ne 'rPh') { $t.InnerText } }) -join '')
        })
    }

    $book = Read-Xml 'xl/workbook.xml'
    $rels = Read-Xml 'xl/_rels/workbook.xml.rels'
    $targets = @{}
    foreach ($rel in $rels.GetElementsByTagName('Relationship')) { $targets[$rel.GetAttribute('Id')] = $rel.GetAttribute('Target') }

    $sheets = New-Object Collections.Generic.List[object]
    $cells = 0
    foreach ($sheet in $book.GetElementsByTagName('sheet')) {
        $target = $targets[$sheet.GetAttribute('id', $relNs)]
        if (-not $target) { continue }
        $name = if ($target.StartsWith('/')) { $target.TrimStart('/') } else { 'xl/' + $target }
        $entry = $zip.GetEntry($name)
        if (-not $entry) { continue }

        $rows = New-Object Collections.Generic.List[object]
        $more = $false
        $reader = [Xml.XmlReader]::Create($entry.Open())
        try {
            $row = $null; $col = 0; $type = ''; $mode = ''; $value = ''; $inline = ''
            while ($reader.Read()) {
                if ($reader.NodeType -eq 'Element') {
                    switch ($reader.LocalName) {
                        'row' {
                            $at = [int] $reader.GetAttribute('r')
                            if ($at -le 0) { $at = $rows.Count + 1 }
                            if ($at -gt $MaxRows -or $cells -ge $MaxCells) { $more = $true; break }
                            while ($rows.Count -lt $at - 1) { $rows.Add([string[]] @()) }
                            $row = [string[]]::new(0)
                            $rows.Add($row)
                        }
                        'c' {
                            $ref = $reader.GetAttribute('r')
                            $col = if ($ref) { Get-Column $ref } else { $rows[$rows.Count - 1].Count }
                            $type = $reader.GetAttribute('t'); $value = ''; $inline = ''; $mode = ''
                            if ($reader.IsEmptyElement) { $col = -1 }
                        }
                        'v' { $mode = 'v' }
                        't' { $mode = 't' }
                        'rPh' { $mode = 'skip' }
                    }
                    if ($more) { break }
                } elseif ($reader.NodeType -eq 'Text' -or $reader.NodeType -eq 'CDATA' -or $reader.NodeType -eq 'SignificantWhitespace' -or $reader.NodeType -eq 'Whitespace') {
                    if ($mode -eq 'v') { $value += $reader.Value } elseif ($mode -eq 't') { $inline += $reader.Value }
                } elseif ($reader.NodeType -eq 'EndElement') {
                    switch ($reader.LocalName) {
                        'v' { $mode = '' }
                        't' { $mode = '' }
                        'rPh' { $mode = '' }
                        'c' {
                            if ($col -ge 0 -and $col -lt $MaxCols) {
                                $text = switch ($type) {
                                    's' { $i = 0; if ([int]::TryParse($value, [ref] $i) -and $i -lt $strings.Count) { $strings[$i] } else { '' } }
                                    'b' { if ($value -eq '1') { 'TRUE' } else { 'FALSE' } }
                                    'inlineStr' { $inline }
                                    { $_ -eq 'str' -or $_ -eq 'e' } { $value }
                                    default {
                                        # Numbers without binary noise (0.30000000000000004 becomes 0.3).
                                        $n = 0.0
                                        if ($value -and [double]::TryParse($value, [Globalization.NumberStyles]::Float, $invariant, [ref] $n)) { $n.ToString('G15', $invariant) } else { $value }
                                    }
                                }
                                $last = $rows.Count - 1
                                $cur = $rows[$last]
                                if ($cur.Count -le $col) {
                                    $grown = [string[]]::new($col + 1)
                                    [Array]::Copy($cur, $grown, $cur.Count)
                                    $cur = $grown
                                    $rows[$last] = $cur
                                }
                                $cur[$col] = $text
                                $cells++
                            }
                            $col = -1
                        }
                    }
                }
            }
        } finally { $reader.Dispose() }
        # Blank rows at the end (formatting only) aren't shown.
        while ($rows.Count -gt 0 -and @($rows[$rows.Count - 1] | Where-Object { $_ }).Count -eq 0) { $rows.RemoveAt($rows.Count - 1) }
        $sheets.Add(@{ name = $sheet.GetAttribute('name'); rows = $rows.ToArray(); more = $more })
    }
} finally {
    $zip.Dispose(); $stream.Dispose()
    if ($converted) { Remove-Item -LiteralPath $converted -Force -ErrorAction SilentlyContinue }
}

$json = New-Object Web.Script.Serialization.JavaScriptSerializer
$json.MaxJsonLength = [int]::MaxValue
$json.Serialize(@{ sheets = $sheets.ToArray() })
