# Publishes a NerdLab version on GitHub. This is the ONLY way to publish
# versions (see CLAUDE.md): runs the tests, updates the version (Cargo.toml, Cargo.lock, CHANGELOG.md), builds
# release + installer, signs the update manifest, commits, creates the
# tag vX.Y.Z, pushes main and the tag, and uploads the release.
#
# Usage (from anywhere, on a clean nerdlab branch):
#   .\nerdlab\publish-version.ps1              # bumps the patch: 1.0.0 -> 1.0.1
#   .\nerdlab\publish-version.ps1 -Version 1.1.0
#   .\nerdlab\publish-version.ps1 -SkipBuild   # only if dist\ is already built
#   .\nerdlab\publish-version.ps1 -SkipTests   # skip cargo test (already passed on this commit)
#
# Requires the update signing key (NERDLAB_UPDATE_KEY or
# %USERPROFILE%\.nerdlab\update-signing.key, see update-key.ps1): without a
# signed manifest, NerdLab's updater does not install the release.
#
# Requires GITHUB_PAT in the environment to push without prompting for credentials
# and create the release through the API (if missing, the push uses Git Credential
# Manager and the workflow creates the release when it receives the tag). Before
# calling it, code changes must be committed and nerdlab\release-notes.md may be
# modified with this version's notes (included in the release commit).

param(
    [string] $Version = "",
    [switch] $SkipBuild,
    [switch] $SkipTests
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$repoSlug = 'cancunjc/nerdlab'

# git writes progress and warnings (such as "LF will be replaced by CRLF") to stderr. With
# $ErrorActionPreference = 'Stop', Windows PowerShell turns each such line into a terminating error
# (and stops git halfway, leaving index.lock behind), so only the exit code decides here.
function Invoke-Git {
    $gitArgs = @($args | ForEach-Object { "$_" })
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $out = & git -C $repo @gitArgs 2>&1 } finally { $ErrorActionPreference = $prevEap }
    if ($LASTEXITCODE -ne 0) {
        throw ("git " + ($gitArgs -join ' ') + " failed:`n" + (($out | ForEach-Object { "$_" }) -join "`n"))
    }
    return (($out | ForEach-Object { "$_" }) -join "`n").Trim()
}

function Push-Origin {
    param([string[]] $Refspecs)
    $env:GIT_TERMINAL_PROMPT = '0'
    # git push reports to stderr even when it succeeds: see Invoke-Git.
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if ($env:GITHUB_PAT) {
            $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("x-access-token:$($env:GITHUB_PAT)"))
            $out = & git -C $repo -c "http.extraHeader=Authorization: Basic $b64" push origin @Refspecs 2>&1
        } else {
            $out = & git -C $repo push origin @Refspecs 2>&1
        }
    } finally { $ErrorActionPreference = $prevEap }
    if ($LASTEXITCODE -ne 0) {
        throw ("git push failed:`n" + (($out | ForEach-Object { "$_" }) -join "`n"))
    }
    return (($out | ForEach-Object { "$_" }) -join "`n").Trim()
}

$branch = Invoke-Git rev-parse --abbrev-ref HEAD
if ($branch -ne 'nerdlab') { throw "Publish from the nerdlab branch (you are on '$branch')." }

# Only uncommitted changes to the release notes are allowed.
$dirty = @(& git -C $repo status --porcelain | Where-Object { $_.Trim() })
$bad = @($dirty | Where-Object { $_ -notmatch 'nerdlab/release-notes\.md$' })
if ($bad.Count) {
    throw ("There are uncommitted changes; commit them before publishing:`n" + ($bad -join "`n"))
}

# The version lives in Cargo.toml ([package]; nerdlab::VERSION reads it).
$cargoPath = Join-Path $repo 'Cargo.toml'
$cargoText = [IO.File]::ReadAllText($cargoPath)
$vm = [regex]::Match($cargoText, '(?m)^version = "([0-9]+\.[0-9]+\.[0-9]+)"')
if (-not $vm.Success) { throw 'version not found in Cargo.toml' }
$current = $vm.Groups[1].Value

if (-not $Version) {
    $parts = $current.Split('.')
    $parts[2] = [string]([int]$parts[2] + 1)
    $Version = $parts -join '.'
} else {
    $Version = $Version.Trim().TrimStart('v', 'V')
}
if ($Version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw "Invalid version: '$Version' (use X.Y.Z)" }
if ([version]$Version -le [version]$current) { throw "The new version ($Version) must be greater than the current version ($current)." }

& git -C $repo rev-parse -q --verify "refs/tags/v$Version" *> $null
if ($LASTEXITCODE -eq 0) { throw "Tag v$Version already exists." }

$notesPath = Join-Path $repo 'nerdlab\release-notes.md'
$notes = [string][IO.File]::ReadAllText($notesPath)
if (-not $notes.Trim()) { throw 'nerdlab\release-notes.md is empty.' }

if (-not $env:NERDLAB_UPDATE_KEY -and -not (Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.nerdlab\update-signing.key'))) {
    throw 'Missing update signing key (NERDLAB_UPDATE_KEY or %USERPROFILE%\.nerdlab\update-signing.key; see update-key.ps1).'
}

# Before touching anything: copies in sync and tests (same as nerdlab-ci.yml).
& python -I (Join-Path $PSScriptRoot 'check-copies.py')
if ($LASTEXITCODE -ne 0) { throw 'Copies are out of sync (see above).' }
if (-not $SkipTests) {
    Write-Host 'Running cargo test...'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & (Join-Path $PSScriptRoot 'build.ps1') -Test } finally { $ErrorActionPreference = $prevEap }
    if ($LASTEXITCODE -ne 0) { throw "cargo test failed ($LASTEXITCODE); not publishing." }
}

# Cargo.toml and Cargo.lock (the build uses --locked), and the changelog the
# app shows in What's new.
$utf8 = [Text.UTF8Encoding]::new($false)
$newCargo = $cargoText.Remove($vm.Index, $vm.Length).Insert($vm.Index, "version = `"$Version`"")
[IO.File]::WriteAllText($cargoPath, $newCargo, $utf8)
$name = [regex]::Match($cargoText, '(?m)^name = "([^"]+)"').Groups[1].Value
$lockPath = Join-Path $repo 'Cargo.lock'
$lockText = [IO.File]::ReadAllText($lockPath)
$lockPattern = '(name = "' + [regex]::Escape($name) + '"\r?\nversion = ")' + [regex]::Escape($current) + '(")'
if ($lockText -notmatch $lockPattern) { throw "$name $current not found in Cargo.lock" }
[IO.File]::WriteAllText($lockPath, [regex]::Replace($lockText, $lockPattern, { param($m) $m.Groups[1].Value + $Version + $m.Groups[2].Value }), $utf8)
$changelogPath = Join-Path $repo 'CHANGELOG.md'
$changelog = [IO.File]::ReadAllText($changelogPath)
$firstEntry = $changelog.IndexOf("`n## [")
if ($firstEntry -lt 0) { throw 'CHANGELOG.md has no version entries.' }
$entry = "## [$Version] - $(Get-Date -Format 'yyyy-MM-dd')`n`n" + $notes.Trim().Replace("`r`n", "`n") + "`n`n"
[IO.File]::WriteAllText($changelogPath, $changelog.Insert($firstEntry + 1, $entry), $utf8)

if (-not $SkipBuild) {
    Write-Host "Building NerdLab $Version and the installer..."
    & (Join-Path $PSScriptRoot 'installer\build-installer.ps1') -Version $Version -Build
    if ($LASTEXITCODE -ne 0) { throw "build-installer failed ($LASTEXITCODE)" }
}

& (Join-Path $PSScriptRoot 'sign-update.ps1') -Version $Version -Dist (Join-Path $repo 'dist')

$assets = @('nerdlab.exe', 'nerdlab.exe.sha256', 'NerdLab-setup.exe', 'NerdLab-setup.exe.sha256', 'nerdlab-update.txt', 'nerdlab-update.txt.sig')
foreach ($f in $assets) {
    if (-not (Test-Path -LiteralPath (Join-Path $repo "dist\$f"))) { throw "Missing dist\$f; run without -SkipBuild." }
}

Invoke-Git add Cargo.toml Cargo.lock CHANGELOG.md nerdlab/release-notes.md | Out-Null
Invoke-Git commit -m "chore(nerdlab): release v$Version" | Out-Null
$commit = Invoke-Git rev-parse --short HEAD
Invoke-Git tag "v$Version" | Out-Null

Write-Host "Pushing main and v$Version..."
$null = Push-Origin @('nerdlab:main', "v$Version")

$releaseUrl = "https://github.com/$repoSlug/releases/tag/v$Version"
if ($env:GITHUB_PAT) {
    $headers = @{
        Authorization = "Bearer $($env:GITHUB_PAT)"
        Accept = 'application/vnd.github+json'
        'User-Agent' = 'nerdlab-release'
    }
    $payload = @{
        tag_name = "v$Version"
        name = "NerdLab v$Version"
        body = $notes
        draft = $false
        prerelease = $false
    } | ConvertTo-Json
    try {
        $rel = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$repoSlug/releases" -Headers $headers `
            -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($payload))
    } catch {
        Write-Warning "Could not create the release through the API; the workflow will: $($_.Exception.Message)"
        $rel = $null
    }
    if ($rel) {
        foreach ($f in $assets) {
            $path = Join-Path $repo "dist\$f"
            $wc = New-Object System.Net.WebClient
            $wc.Headers.Add('Authorization', "Bearer $($env:GITHUB_PAT)")
            $wc.Headers.Add('User-Agent', 'nerdlab-release')
            $wc.Headers.Add('Content-Type', 'application/octet-stream')
            $null = $wc.UploadFile("https://uploads.github.com/repos/$repoSlug/releases/$($rel.id)/assets?name=$f", 'POST', $path)
        }
        Write-Host "Release uploaded with $($assets.Count) assets."
    }
} else {
    Write-Host 'No GITHUB_PAT: the workflow .github/workflows/nerdlab-release.yml creates the release and assets when it receives the tag.'
}

Write-Host "Published NerdLab v$Version ($commit)."
Write-Host "Release: $releaseUrl"
Write-Host "Workflow: https://github.com/$repoSlug/actions/workflows/nerdlab-release.yml"
Write-Host 'Remember: if this version changes what the app connects to over the network, update privacy.html on gh-pages (see CLAUDE.md).'
