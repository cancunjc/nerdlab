# Publica una versión de NerdLab en GitHub. Es la UNICA forma de publicar
# versiones (ver CLAUDE.md): corre las pruebas, actualiza VERSION, compila
# release + instalador, firma el manifiesto de actualizacion, commitea, crea el
# tag vX.Y.Z, empuja main y el tag, y sube la release.
#
# Uso (desde cualquier sitio, en una rama nerdlab limpia):
#   .\nerdlab\publish-version.ps1              # sube el patch: 1.0.0 -> 1.0.1
#   .\nerdlab\publish-version.ps1 -Version 1.1.0
#   .\nerdlab\publish-version.ps1 -SkipBuild   # solo si dist\ ya esta compilado
#   .\nerdlab\publish-version.ps1 -SkipTests   # sin cargo test (ya pasaron en este commit)
#
# Requiere la clave de firma de actualizaciones (NERDLAB_UPDATE_KEY o
# %USERPROFILE%\.nerdlab\update-signing.key, ver update-key.ps1): sin manifiesto
# firmado, el updater de NerdLab no instala la release.
#
# Requiere GITHUB_PAT en el entorno para empujar sin pedir credenciales y crear
# la release por API (si falta, el push usa Git Credential Manager y la release
# la crea el workflow al recibir el tag). Antes de llamarlo, los cambios de
# codigo deben estar commiteados y nerdlab\release-notes.md puede estar
# modificado con las notas de esta version (se incluye en el commit de release).

param(
    [string] $Version = "",
    [switch] $SkipBuild,
    [switch] $SkipTests
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$repoSlug = 'cancunjc/nerdlab'

function Invoke-Git {
    $gitArgs = @($args | ForEach-Object { "$_" })
    $out = & git -C $repo @gitArgs 2>&1
    if ($LASTEXITCODE -ne 0) {
        throw ("git " + ($gitArgs -join ' ') + " fallo:`n" + (($out | ForEach-Object { "$_" }) -join "`n"))
    }
    return (($out | ForEach-Object { "$_" }) -join "`n").Trim()
}

function Push-Origin {
    param([string[]] $Refspecs)
    $env:GIT_TERMINAL_PROMPT = '0'
    if ($env:GITHUB_PAT) {
        $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("x-access-token:$($env:GITHUB_PAT)"))
        $out = & git -C $repo -c "http.extraHeader=Authorization: Basic $b64" push origin @Refspecs 2>&1
    } else {
        $out = & git -C $repo push origin @Refspecs 2>&1
    }
    if ($LASTEXITCODE -ne 0) {
        throw ("git push fallo:`n" + (($out | ForEach-Object { "$_" }) -join "`n"))
    }
    return (($out | ForEach-Object { "$_" }) -join "`n").Trim()
}

$branch = Invoke-Git rev-parse --abbrev-ref HEAD
if ($branch -ne 'nerdlab') { throw "Publica desde la rama nerdlab (estas en '$branch')." }

# Solo se permite tener cambios sin commitear en las notas de la release.
$dirty = @(& git -C $repo status --porcelain | Where-Object { $_.Trim() })
$bad = @($dirty | Where-Object { $_ -notmatch 'nerdlab/release-notes\.md$' })
if ($bad.Count) {
    throw ("Hay cambios sin commitear; commitealos antes de publicar:`n" + ($bad -join "`n"))
}

$modPath = Join-Path $repo 'src\nerdlab\mod.rs'
$modText = [IO.File]::ReadAllText($modPath)
$vm = [regex]::Match($modText, 'pub const VERSION: &str = "([0-9]+\.[0-9]+\.[0-9]+)";')
if (-not $vm.Success) { throw 'No se encontro VERSION en src/nerdlab/mod.rs' }
$current = $vm.Groups[1].Value

if (-not $Version) {
    $parts = $current.Split('.')
    $parts[2] = [string]([int]$parts[2] + 1)
    $Version = $parts -join '.'
} else {
    $Version = $Version.Trim().TrimStart('v', 'V')
}
if ($Version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw "Version invalida: '$Version' (usa X.Y.Z)" }
if ([version]$Version -le [version]$current) { throw "La version nueva ($Version) debe ser mayor que VERSION ($current)." }

& git -C $repo rev-parse -q --verify "refs/tags/v$Version" *> $null
if ($LASTEXITCODE -eq 0) { throw "El tag v$Version ya existe." }

$notesPath = Join-Path $repo 'nerdlab\release-notes.md'
$notes = [string][IO.File]::ReadAllText($notesPath)
if (-not $notes.Trim()) { throw 'nerdlab\release-notes.md esta vacio.' }

if (-not $env:NERDLAB_UPDATE_KEY -and -not (Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.nerdlab\update-signing.key'))) {
    throw 'Falta la clave de firma de actualizaciones (NERDLAB_UPDATE_KEY o %USERPROFILE%\.nerdlab\update-signing.key; ver update-key.ps1).'
}

# Antes de tocar nada: las copias en sync y las pruebas (lo mismo que nerdlab-ci.yml).
& python -I (Join-Path $PSScriptRoot 'check-copies.py')
if ($LASTEXITCODE -ne 0) { throw 'Hay copias desincronizadas (ver arriba).' }
if (-not $SkipTests) {
    Write-Host 'Corriendo cargo test...'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & (Join-Path $PSScriptRoot 'build.ps1') -Test } finally { $ErrorActionPreference = $prevEap }
    if ($LASTEXITCODE -ne 0) { throw "cargo test fallo ($LASTEXITCODE); no se publica." }
}

$newText = [regex]::Replace($modText, '(pub const VERSION: &str = ")[0-9]+\.[0-9]+\.[0-9]+(";)', { param($m) $m.Groups[1].Value + $Version + $m.Groups[2].Value })
[IO.File]::WriteAllText($modPath, $newText, [Text.UTF8Encoding]::new($false))

if (-not $SkipBuild) {
    Write-Host "Compilando NerdLab $Version y armando el instalador..."
    & (Join-Path $PSScriptRoot 'installer\build-installer.ps1') -Version $Version -Build
    if ($LASTEXITCODE -ne 0) { throw "build-installer fallo ($LASTEXITCODE)" }
}

& (Join-Path $PSScriptRoot 'sign-update.ps1') -Version $Version -Dist (Join-Path $repo 'dist')

$assets = @('nerdlab.exe', 'nerdlab.exe.sha256', 'NerdLab-setup.exe', 'NerdLab-setup.exe.sha256', 'nerdlab-update.txt', 'nerdlab-update.txt.sig')
foreach ($f in $assets) {
    if (-not (Test-Path -LiteralPath (Join-Path $repo "dist\$f"))) { throw "Falta dist\$f; corre sin -SkipBuild." }
}

Invoke-Git add src/nerdlab/mod.rs nerdlab/release-notes.md | Out-Null
Invoke-Git commit -m "chore(nerdlab): release v$Version" | Out-Null
$commit = Invoke-Git rev-parse --short HEAD
Invoke-Git tag "v$Version" | Out-Null

Write-Host "Empujando main y v$Version..."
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
        Write-Warning "No se pudo crear la release por API; la creara el workflow: $($_.Exception.Message)"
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
        Write-Host "Release subida con los $($assets.Count) assets."
    }
} else {
    Write-Host 'Sin GITHUB_PAT: la release y los assets los crea el workflow .github/workflows/nerdlab-release.yml al recibir el tag.'
}

Write-Host "Publicada NerdLab v$Version ($commit)."
Write-Host "Release: $releaseUrl"
Write-Host "Workflow: https://github.com/$repoSlug/actions/workflows/nerdlab-release.yml"
Write-Host 'Recuerda: si esta version cambia lo que la app conecta a la red, actualiza privacy.html en gh-pages (ver CLAUDE.md).'
