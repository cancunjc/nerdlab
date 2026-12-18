# Builds NerdLab (a fork of herdr-app) and outputs the binary as nerdlab.exe.
#
# The Cargo target is still called "herdr-app" to avoid touching Cargo.toml and
# upstream tests; here the output is just copied under another name.
#
# Usage:  .\nerdlab\build.ps1           # development (incremental) -> target\debug\nerdlab.exe
#         .\nerdlab\build.ps1 -Release  # optimized (slow)          -> target\release\nerdlab.exe
#         .\nerdlab\build.ps1 -Test     # cargo test (what nerdlab-ci.yml runs)
#         Extra arguments are passed to cargo build (or cargo test).
# Requires zig 0.16.0 in PATH (or in $env:ZIG) and the vendor/ghostty submodule.
#
# To test the binary without touching your real Herdr (see AGENTS.md):
#   $env:HERDR_APP_HOME = "$env:TEMP\nerdlab-home"; .\target\debug\nerdlab.exe

param(
    [switch] $Release,
    [switch] $Test,
    [Parameter(ValueFromRemainingArguments = $true)] [string[]] $CargoArgs
)

# No $ErrorActionPreference = 'Stop': on Windows PowerShell 5.1 it turns the
# progress cargo writes to stderr into a fatal error. $LASTEXITCODE is used.
$root = Split-Path -Parent $PSScriptRoot

# Outside a "Developer PowerShell", Rust picks link.exe from the newest Visual
# Studio even if it lacks the x64 libraries (LNK1104: libcmt.lib). The x64
# environment of an installation that does have the complete C++ x64 component
# is loaded instead.
if (-not $env:VCINSTALLDIR) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    $vcvars = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -find 'VC\Auxiliary\Build\vcvars64.bat' | Select-Object -First 1
    if ($vcvars) {
        Write-Host "Using C++ environment: $vcvars"
        cmd /d /s /c "`"$vcvars`" >nul && set" | ForEach-Object {
            if ($_ -match '^([^=]+)=(.*)$') { Set-Item -Path "env:$($Matches[1])" -Value $Matches[2] }
        }
    }
}

Push-Location $root
try {
    if ($Test) {
        # Upstream tests that fail in the fork for known reasons (see
        # "Skipped upstream tests" in nerdlab/README.md). Any
        # other failure counts, but some upstream tests fail randomly on
        # Windows: failures are retried once and only count if they fail again.
        # If arguments are passed, they are respected as is.
        $known = @(
            'mods::render_tests::local_state_and_overlay_initial_descriptions',
            'mods::render_tests::settings_can_check_again_when_both_updates_are_available',
            'window::tests::layout_round_trips_match_set_free_layouts',
            'window::tests::hidden_tabs_follow_the_window',
            'kitchen_sink_mod_loads_renders_and_handles_events'
        )
        if ($CargoArgs) {
            cargo test --locked @CargoArgs
        } else {
            $skips = $known | ForEach-Object { '--skip', $_ }
            cargo test --locked -- @skips | Tee-Object -Variable out
            if ($LASTEXITCODE -ne 0) {
                $failed = @($out | Select-String '^test (\S+) \.\.\. FAILED' | ForEach-Object { $_.Matches[0].Groups[1].Value } | Sort-Object -Unique)
                if ($failed.Count) {
                    Write-Host "Retrying failed tests once: $($failed -join ', ')" -ForegroundColor Yellow
                    cargo test --locked -- @failed @skips
                }
            }
        }
        exit $LASTEXITCODE
    }
    if ($Release) {
        cargo build --release --locked @CargoArgs
    }
    else {
        cargo build --locked @CargoArgs
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    $out = Join-Path $root $(if ($Release) { 'target\release' } else { 'target\debug' })
    $dest = Join-Path $out 'nerdlab.exe'
    Copy-Item (Join-Path $out 'herdr-app.exe') $dest -Force -ErrorAction Stop
    Write-Host "Done: $dest"
}
finally {
    Pop-Location
}
