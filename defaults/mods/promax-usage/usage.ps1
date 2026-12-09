# HerdrProMax usage mod: totals of Claude Code's latest sessions in some
# project folders, read line by line (the logs are often many MB, past what a
# mod may read). Prints JSON:
#   [{ dir, sessions: [{ at, title, prompt, models: { <model>: [input, output, write5m, write1h, read, replies] } }] }]
# A streamed reply repeats its usage per block: the last one per message id counts.
# -Dirs: the folders, separated by |.
param([string] $Dirs, [int] $Count = 4)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Web.Extensions
$json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$json.MaxJsonLength = [int]::MaxValue
function Num($o, $k) { if ($o -and $o.ContainsKey($k) -and $o[$k]) { [double] $o[$k] } else { 0 } }

$groups = [Collections.Generic.List[object]]::new()
foreach ($dir in $Dirs.Split('|')) {
    if (-not $dir) { continue }
    $sessions = [Collections.Generic.List[object]]::new()
    if (Test-Path -LiteralPath $dir) {
        $files = Get-ChildItem -LiteralPath $dir -Filter *.jsonl | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First $Count
        foreach ($file in $files) {
            $byId = @{}; $title = ''; $prompt = ''
            # Claude Code may be writing it: share it.
            $stream = [IO.FileStream]::new($file.FullName, 'Open', 'Read', 'ReadWrite')
            $reader = [IO.StreamReader]::new($stream, [Text.Encoding]::UTF8)
            try {
                while ($null -ne ($line = $reader.ReadLine())) {
                    if ($line.Contains('"type":"ai-title"')) {
                        try { $title = $json.DeserializeObject($line)['aiTitle'] } catch {}
                    } elseif (-not $prompt -and $line.StartsWith('{"') -and $line.Contains('"type":"user"')) {
                        try {
                            $content = $json.DeserializeObject($line)['message']['content']
                            $text = if ($content -is [string]) { $content } else { @($content | Where-Object { $_['type'] -eq 'text' } | ForEach-Object { $_['text'] })[0] }
                            if ($text -and -not $text.StartsWith('<')) { $prompt = ($text -replace '\s+', ' ').Trim() }
                        } catch {}
                    } elseif ($line.Contains('"usage"') -and $line.Contains('"type":"assistant"')) {
                        try {
                            $entry = $json.DeserializeObject($line); $m = $entry['message']
                            $id = if ($m['id']) { $m['id'] } else { $entry['uuid'] }
                            if ($m['usage'] -and $m['model'] -ne '<synthetic>') { $byId[[string] $id] = $m }
                        } catch {}
                    }
                }
            } finally { $reader.Dispose() }
            $models = @{}
            foreach ($m in $byId.Values) {
                $u = $m['usage']; $model = [string] $m['model']
                $write = Num $u 'cache_creation_input_tokens'; $hour = Num $u['cache_creation'] 'ephemeral_1h_input_tokens'
                if (-not $models.ContainsKey($model)) { $models[$model] = [double[]]::new(6) }
                $t = $models[$model]
                $t[0] += Num $u 'input_tokens'; $t[1] += Num $u 'output_tokens'
                $t[2] += $write - $hour; $t[3] += $hour; $t[4] += Num $u 'cache_read_input_tokens'; $t[5] += 1
            }
            $sessions.Add(@{ at = ([DateTimeOffset] $file.LastWriteTimeUtc).ToUnixTimeMilliseconds(); title = $title; prompt = $prompt; models = $models })
        }
    }
    $groups.Add(@{ dir = $dir; sessions = $sessions })
}
$json.Serialize($groups)
