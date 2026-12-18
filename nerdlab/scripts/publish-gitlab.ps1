# Publishes a NerdLab release on GitLab (the one auto-update reads):
# uploads each file as a project upload and creates the release with one asset link
# per file (exact name: nerdlab.exe, nerdlab.exe.sha256, NerdLab-setup.exe...).
# The GitLab project must be public (the updater downloads without a token).
#
# Usage from GitHub Actions (GITLAB_TOKEN in the environment):
#   .\nerdlab\scripts\publish-gitlab.ps1 -Tag v0.1.1 -Version 0.1.1 -BodyFile nerdlab\release-notes.md `
#       -HostUrl https://gitlab.com -Project cancunjc/nerdlab `
#       -Files dist\nerdlab.exe,dist\nerdlab.exe.sha256,dist\NerdLab-setup.exe,dist\NerdLab-setup.exe.sha256

param(
    [Parameter(Mandatory = $true)] [string] $Tag,
    [Parameter(Mandatory = $true)] [string] $Version,
    [string] $Body = "",
    [string] $BodyFile = "",
    [string] $HostUrl = "https://gitlab.com",
    [string] $Project = "cancunjc/nerdlab",
    [Parameter(Mandatory = $true)] [string[]] $Files
)

$ErrorActionPreference = 'Stop'
$token = $env:GITLAB_TOKEN
if (-not $token) { throw 'Missing GITLAB_TOKEN' }
$base = $HostUrl.TrimEnd('/')
$enc = [uri]::EscapeDataString($Project)
$api = "$base/api/v4/projects/$enc"
if ($BodyFile) { $Body = Get-Content -LiteralPath $BodyFile -Raw -Encoding UTF8 }

function Call-GitLab($method, $url, $bodyJson = $null, $multipart = $null) {
    $headers = @{ 'PRIVATE-TOKEN' = $token }
    if ($multipart) {
        $out = & curl.exe -sS -X $method -H "PRIVATE-TOKEN: $token" -F "file=@`"$multipart`"" $url
        if ($LASTEXITCODE -ne 0) { throw "GitLab upload failed: $out" }
        $res = $out | ConvertFrom-Json
        if ($res.message) { throw "GitLab upload: $($res.message)" }
        if ($res.error) { throw "GitLab upload: $($res.error)" }
        return $res
    }
    $params = @{ Method = $method; Uri = $url; Headers = $headers }
    if ($null -ne $bodyJson) {
        $params.ContentType = 'application/json; charset=utf-8'
        $params.Body = [Text.Encoding]::UTF8.GetBytes(($bodyJson | ConvertTo-Json -Depth 8))
    }
    return Invoke-RestMethod @params
}

$links = @()
foreach ($file in $Files) {
    $path = (Resolve-Path -LiteralPath $file).Path
    $name = Split-Path -Leaf $path
    $up = Call-GitLab 'POST' "$api/uploads" $null $path
    $url = if ($up.full_path) { "$base$($up.full_path)" } else { "$base/$Project$($up.url)" }
    $links += @{ name = $name; url = $url; link_type = 'package' }
    Write-Host "Uploaded $name -> $url"
}

# If the release already existed (re-running a workflow), it is replaced.
try {
    Call-GitLab 'DELETE' "$api/releases/$([uri]::EscapeDataString($Tag))" | Out-Null
} catch {}

$release = @{
    name = "NerdLab v$Version"
    tag_name = $Tag
    ref = 'main'
    description = $Body
    assets = @{ links = $links }
}
$res = Call-GitLab 'POST' "$api/releases" $release
Write-Host "GitLab release: $($res._links.self)"
