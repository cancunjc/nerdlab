# Publica una release de NerdLab en GitLab (la que lee el auto-update):
# sube cada archivo como upload del proyecto y crea la release con un asset link
# por archivo (nombre exacto: nerdlab.exe, nerdlab.exe.sha256, NerdLab-setup.exe...).
# El proyecto GitLab debe ser publico (el updater descarga sin token).
#
# Uso desde GitHub Actions (GITLAB_TOKEN en el entorno):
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
if (-not $token) { throw 'Falta GITLAB_TOKEN' }
$base = $HostUrl.TrimEnd('/')
$enc = [uri]::EscapeDataString($Project)
$api = "$base/api/v4/projects/$enc"
if ($BodyFile) { $Body = Get-Content -LiteralPath $BodyFile -Raw -Encoding UTF8 }

function Call-GitLab($method, $url, $bodyJson = $null, $multipart = $null) {
    $headers = @{ 'PRIVATE-TOKEN' = $token }
    if ($multipart) {
        $out = & curl.exe -sS -X $method -H "PRIVATE-TOKEN: $token" -F "file=@`"$multipart`"" $url
        if ($LASTEXITCODE -ne 0) { throw "GitLab upload fallo: $out" }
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
    Write-Host "Subido $name -> $url"
}

# Si la release ya existia (relanzar un workflow), se reemplaza.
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
Write-Host "Release GitLab: $($res._links.self)"
