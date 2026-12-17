# NerdLab: Codex's limits and each session's context, from its own
# rollouts (<codex home>/sessions/YYYY/MM/DD/rollout-*.jsonl), as
# herdr-agent-usage's usagebar reads them (MIT, rewritten here). Nothing is
# sent anywhere. Every `token_count` event carries the account's rate_limits
# (primary ~5 h, secondary ~7 d) and the turn's last_token_usage.
#
# Prints one JSON object:
#   { present, limits: { primary, secondary, plan, at } | null,
#     sessions: [{ cwd, at, tokens, window }] }
# primary/secondary: { used (%), minutes, resets (unix s) }; at: ms.
#
# With -Serve <folder> it stays running instead (main.js starts it once), so
# each reading doesn't pay for a new PowerShell, and a rollout that hasn't
# changed since the last reading isn't read again. It answers each request in
# <folder>\codex-ask.json ({ id, until }) with <folder>\codex-out.json
# ({ id, result }), and ends once `until` (ms) has passed without a new request.
param([string]$Root, [int]$Max = 25, [int]$Hours = 24, [string]$Serve = "")

$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$TailBytes = 512KB

function Ms([string]$stamp) {
  try { return [DateTimeOffset]::Parse($stamp, [Globalization.CultureInfo]::InvariantCulture).ToUnixTimeMilliseconds() } catch { return 0 }
}

# The last lines of a file (a partial first line dropped), oldest first.
function Tail([string]$path) {
  $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite,Delete')
  try {
    $start = [Math]::Max(0, $fs.Length - $TailBytes)
    [void]$fs.Seek($start, 'Begin')
    $buf = New-Object byte[] ($fs.Length - $start)
    $read = $fs.Read($buf, 0, $buf.Length)
    $lines = [Text.Encoding]::UTF8.GetString($buf, 0, $read) -split "`n"
    if ($start -gt 0 -and $lines.Count -gt 0) { $lines = $lines[1..($lines.Count - 1)] }
    return $lines
  } finally { $fs.Dispose() }
}

function FirstLine([string]$path) {
  $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite,Delete')
  try { return (New-Object IO.StreamReader($fs, [Text.Encoding]::UTF8)).ReadLine() } finally { $fs.Dispose() }
}

function Window($raw, [long]$atMs) {
  if ($null -eq $raw -or $null -eq $raw.used_percent) { return $null }
  $resets = $null
  if ($null -ne $raw.resets_at) { $resets = [long]$raw.resets_at }
  elseif ($null -ne $raw.resets_in_seconds -and $atMs -gt 0) { $resets = [long]($atMs / 1000) + [long]$raw.resets_in_seconds }
  return [ordered]@{ used = [double]$raw.used_percent; minutes = $raw.window_minutes; resets = $resets }
}

# One rollout's newest token usage and rate limits (either may be null), and its folder.
function Facts($f) {
  $usage = $null; $limits = $null
  $lines = Tail $f.FullName
  for ($i = $lines.Count - 1; $i -ge 0 -and -not ($usage -and $limits); $i--) {
    $line = $lines[$i]
    if ($line.IndexOf('"token_count"') -lt 0) { continue }
    try { $e = $line | ConvertFrom-Json } catch { continue }
    if ($e.type -ne 'event_msg' -or $e.payload.type -ne 'token_count') { continue }
    $p = $e.payload
    if (-not $usage -and $p.info -and $p.info.last_token_usage) {
      $u = $p.info.last_token_usage
      $tokens = if ($null -ne $u.total_tokens) { [long]$u.total_tokens } else { [long]$u.input_tokens }
      if ($tokens -gt 0) { $usage = @{ tokens = $tokens; window = $p.info.model_context_window } }
    }
    if (-not $limits) {
      $rate = if ($p.rate_limits) { $p.rate_limits } elseif ($p.info) { $p.info.rate_limits } else { $null }
      if ($rate) {
        $at = Ms $e.timestamp
        $primary = Window $rate.primary $at
        $secondary = Window $rate.secondary $at
        if ($primary -or $secondary) {
          if ($at -le 0) { $at = [DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeMilliseconds() }
          $limits = [ordered]@{ primary = $primary; secondary = $secondary; plan = $rate.plan_type; at = $at }
        }
      }
    }
  }
  $cwd = $null
  if ($usage) { try { $cwd = ((FirstLine $f.FullName) | ConvertFrom-Json).payload.cwd } catch { } }
  return @{ usage = $usage; limits = $limits; cwd = $cwd }
}

# Facts of rollouts already read, by path, while their size and time stay the same (-Serve).
$cache = @{}

function Read-Codex {
  $out = [ordered]@{ present = $false; limits = $null; sessions = @() }
  if (-not $Root -or -not (Test-Path -LiteralPath $Root -PathType Container)) { return $out }
  $out.present = $true
  $since = (Get-Date).ToUniversalTime().AddHours(-$Hours)
  $files = Get-ChildItem -LiteralPath $Root -Recurse -File -Filter 'rollout-*.jsonl' |
    Sort-Object LastWriteTimeUtc -Descending | Select-Object -First $Max
  $sessions = New-Object System.Collections.ArrayList
  $seen = @{}
  foreach ($f in $files) {
    $recent = $f.LastWriteTimeUtc -ge $since
    if ($out.limits -and -not $recent) { break }
    $stamp = "$($f.Length)/$($f.LastWriteTimeUtc.Ticks)"
    $hit = $cache[$f.FullName]
    if ($hit -and $hit.stamp -eq $stamp) { $facts = $hit.facts }
    else { $facts = Facts $f; $cache[$f.FullName] = @{ stamp = $stamp; facts = $facts } }
    $seen[$f.FullName] = $true
    if (-not $out.limits -and $facts.limits) { $out.limits = $facts.limits }
    if ($recent -and $facts.usage -and $facts.cwd) {
      [void]$sessions.Add([ordered]@{ cwd = $facts.cwd; at = [DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeMilliseconds(); tokens = $facts.usage.tokens; window = $facts.usage.window })
    }
  }
  foreach ($k in @($cache.Keys)) { if (-not $seen[$k]) { $cache.Remove($k) } }
  $out.sessions = @($sessions)
  return $out
}

if (-not $Serve) {
  Read-Codex | ConvertTo-Json -Compress -Depth 6
  exit 0
}

$ask = Join-Path $Serve 'codex-ask.json'
$answer = Join-Path $Serve 'codex-out.json'
$done = $null
while ($true) {
  $req = $null
  try { $req = [IO.File]::ReadAllText($ask) | ConvertFrom-Json } catch { }
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if (-not $req -or [long]$req.until -lt $now) { break }
  if ($req.id -ne $done) {
    $result = Read-Codex
    $text = [ordered]@{ id = $req.id; result = $result } | ConvertTo-Json -Compress -Depth 8
    # Whole or not at all: the reader never sees half a file.
    $tmp = "$answer.tmp"
    [IO.File]::WriteAllText($tmp, $text, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $tmp -Destination $answer -Force
    $done = $req.id
  }
  Start-Sleep -Milliseconds 250
}
