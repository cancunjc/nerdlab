<div align="center">
  <img src="defaults/icons/nerdlab-mascot.png" width="160" alt="The NerdLab mascot">
  <h1>NerdLab</h1>
  <p><strong>Terminals and AI agents on Windows, with style.</strong></p>
  <p>Personal fork of <a href="https://github.com/herdrdev/herdr-app">Herdr</a> (Rust + GPUI) with improvements focused on Windows and on daily work with Claude Code, Codex, OpenCode, Gemini and friends.</p>
  <p>
    <a href="https://cancunjc.github.io/nerdlab/download.html"><strong>Download</strong></a> ·
    <a href="nerdlab/SETUP-WINDOWS.md">Step-by-step guide</a> ·
    <a href="nerdlab/README.md">Full list of improvements</a> ·
    <a href="https://cancunjc.github.io/nerdlab/privacy.html">Privacy</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-0078D4?logo=windows&logoColor=white" alt="Windows 10/11 x64">
    <img src="https://img.shields.io/badge/base-Herdr%20v0.1.21-8b5cf6" alt="Based on Herdr v0.1.21">
    <img src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" alt="Apache 2.0">
  </p>
</div>

<p align="center">
  <img src="nerdlab/screenshots/nerds.png" alt="NerdLab with the Nerds layout: spaces, the office with one desk per agent, an agent at work and the Files panel" width="100%">
</p>

NerdLab is based on **Herdr `v0.1.21`**. It keeps using the same `herdr-core`, speaks its
protocol and is compatible with Herdr's data, layouts, mods and shortcuts. It uses its own
data folder (`%APPDATA%\nerdlab`) and its own `herdr-core` session
(`HC_SESSION=nerdlab`), so you can go back to the official app whenever you want without losing anything.

## What it includes

- **Files panel and editor**: editing and saving (`Ctrl+S`), context menu, Recycle Bin,
  cut/copy/paste, Markdown preview (with Mermaid diagrams), images, PDF,
  Word/PowerPoint, Excel/ODS, CSV and HTML; file-type icons, change marks
  since the last commit, search inside file contents and find/replace
  in the editor.
- **Changes per file**: accept (`git add`) or revert each file, side-by-side diff,
  Push, PR and commit message with Claude Code.
- **Git and SVN**: commit graph, branches, tags, remotes, stashes, stage/commit, branch
  review, diffs and Subversion working copies.
- **Agents**: prompt composer and queue (`Ctrl+Shift+G`), "Why did it fail?"
  (`Ctrl+Shift+Y`), Windows notifications with the agent's little character, a window to answer
  questions without switching terminals, a file summary when an agent finishes, sleep/wake
  agents and resume Claude Code sessions after a restart.
- **Automations**: scheduled prompts for Claude Code or Codex (hourly, daily,
  weekdays, weekly or cron), with history and an optional pre-check. They are created
  off and run while NerdLab is open.
- **Resources**: RAM and CPU usage per space and agent, adding up their process
  tree, with an option to sleep agents from the panel.
- **Usage and limits**: panel and widget with Claude, Codex and Antigravity limits, usage
  per project, forecast and threshold alerts. **Multiple Claude Code accounts** with their
  own `CLAUDE_CONFIG_DIR` and login.
- **Spaces and sessions**: **Recent sessions** opens a popup with recently closed
  spaces (name and folder) to reopen them with one click; space icons and colors,
  worktrees with setup/teardown scripts, saved commands with placeholders,
  Back/Forward between tabs/panels, tab colors and undo close
  (`Ctrl+Shift+R`).
- **Nerds layout (the default)**: a paper-cutout office with one desk per agent
  (working, needs you, on break), visitors, weather, seasons and **MusicBox**
  (Spotify and Windows media sessions), the logo's orange for focus and
  activity, and its own status bar. The classic Herdr layout is still one
  click away.
- **The NerdLab mascot**: greets you with a short splash when the app opens and
  brings NerdLab's own notices.
- **Shortcuts and productivity**: go to file (`Ctrl+Alt+P`), global hotkey
  `Ctrl+Alt+Space`, agent keys `Ctrl+Alt+1…9` and MCP server (`nerdlab mcp`).
- **Privacy**: no accounts, telemetry, analytics or ads. NerdLab only connects
  on its own to check for its own updates on GitHub (can be turned off) and
  for Antigravity quota if you use it; everything else happens only when you ask.

The full list of improvements, design decisions and development notes is in
[`nerdlab/README.md`](nerdlab/README.md).

## Screenshots

| The team view: the office, full size | Changes per file, next to the agent |
| --- | --- |
| ![The office in the team view, with three agents at their desks](nerdlab/screenshots/team.png) | ![Changes panel with a diff and the commit box](nerdlab/screenshots/changes.png) |

| Recent sessions | The splash and NerdLab's notices |
| --- | --- |
| ![Recent sessions popup with name and folder](nerdlab/screenshots/recent-sessions.png) | <img src="nerdlab/screenshots/splash.png" alt="The start splash with the mascot" width="49%"> <img src="nerdlab/screenshots/notices.png" alt="Notices with the mascot" width="49%"> |

## Requirements

- Windows 10/11 x64.
- `herdr-core`: **the installer already bundles it** (`herdr-core.exe`, `hc.exe` and `conpty` in
  `<install>\core\<version>`); it does not need to be installed separately.
- NerdLab does not replace or modify the official Herdr app: it uses its own data folder
  (`%APPDATA%\nerdlab`) and its own `herdr-core` session (`HC_SESSION=nerdlab`).

## Install from a release

1. Open the [download page](https://cancunjc.github.io/nerdlab/download.html) and
   run **`NerdLab-setup.exe`**. It installs everything needed in `%LOCALAPPDATA%\Programs\nerdlab`
   (including `herdr-core`), creates the Start menu shortcut, adds
   "Open with NerdLab" to the context menu and lets the app start with Windows so
   the global hotkey `Ctrl+Alt+Space` works.
2. Uninstall it from Installed apps; your `%APPDATA%\nerdlab` data is kept.
3. On first open, the welcome screen lets you choose appearance, size and
   panels; after that you open your spaces as in Herdr.

### Updates

NerdLab updates itself only from its **GitHub** releases (it does not use Herdr's updater
or telemetry):

- It checks when opening (a few seconds in) and every 10 minutes for the public releases of
  `github.com/cancunjc/nerdlab`.
- It only installs a release whose update manifest (`nerdlab-update.txt`) has
  a valid NerdLab signature; the manifest includes the version and SHA-256 of
  `nerdlab.exe` and `NerdLab-setup.exe`.
- If you installed with `NerdLab-setup.exe`, the update runs the installer
  silently and also updates `herdr-core` (each version goes in its own folder, so
  a core in use is never overwritten). Another copy only replaces `nerdlab.exe`.
- When it downloads an update, a small window counts down **10 seconds** only
  while no agent is working or waiting and does not take your keyboard; when done it installs and
  restarts NerdLab (terminals keep running in `herdr-core`). **Later** leaves it
  ready for the next start.
- The first time you open a new version it shows its release notes.
- In the command palette, **"Check for NerdLab updates…"** shows the version, the notes
  and lets you restart by hand; the **Auto-check** switch turns off automatic
  checks (then GitHub is only queried when opening the dialog or pressing **Check now**).
- The endpoint can be changed in `%APPDATA%\nerdlab\updater.json`, for example to use
  GitLab releases: `{ "api": "https://gitlab.example/api/v4/projects/<id>/releases" }`.

### Code signing

Current builds are **not code-signed** (NerdLab is not affiliated with or accepted
by SignPath). Windows may show the SmartScreen warning ("More info → Run
anyway"); before running, compare the file with its `.sha256` published in the
release. Notes on optional SignPath signing are in
[`nerdlab/SIGNPATH.md`](nerdlab/SIGNPATH.md).

## Build from source

Build requirements:

- Rust 1.95.0 (pinned in `rust-toolchain.toml`) with the MSVC target.
- Visual Studio Build Tools with x64 C++ tools and Windows SDK.
- Zig 0.16.0 on `PATH` (or the `ZIG` variable).
- `libclang` and the `LIBCLANG_PATH` variable pointing to the folder containing `libclang.dll`.
- Inno Setup 6 (`ISCC.exe`) only to build the `NerdLab-setup.exe` installer.
- The `vendor/ghostty` submodule:

```powershell
git clone --recursive https://github.com/cancunjc/nerdlab.git
# or, if you already cloned it:
git submodule update --init --recursive
```

Build:

```powershell
.\nerdlab\build.ps1            # development -> target\debug\nerdlab.exe
.\nerdlab\build.ps1 -Release   # optimized -> target\release\nerdlab.exe
.\nerdlab\installer\build-installer.ps1 -Version 1.0.1 -Build   # -> dist\NerdLab-setup.exe (with herdr-core)
```

Install the development build in `%LOCALAPPDATA%\Programs\nerdlab` (without touching the
official Herdr app):

```powershell
.\nerdlab\install.ps1           # or .\nerdlab\install.ps1 -Release
```

To test without touching your real installation (own data and session in `%TEMP%`):

```powershell
.\nerdlab\run-isolated.ps1           # development build
.\nerdlab\run-isolated.ps1 -Release  # optimized build
.\nerdlab\run-isolated.ps1 -Fresh    # starting from scratch
```

Step-by-step guide for Windows: [`nerdlab/SETUP-WINDOWS.md`](nerdlab/SETUP-WINDOWS.md).

## Repository structure

- `src/nerdlab/`: NerdLab's additions in Rust (accounts, updater, global hotkey,
  migration, MCP and the hooks marked with `NERDLAB:` in upstream code).
- `defaults/`: layouts, themes, icons, shortcuts and mods installed with the app; the
  fork's own mods carry the `nerdlab-` or `nerds-` prefix.
- `nerdlab/`: build scripts, installer, signing, documentation, screenshots and the
  [development README](nerdlab/README.md).

## Credits and license

NerdLab is distributed under the **Apache License 2.0** (see [`LICENSE`](LICENSE)) and is a fork of
[herdrdev/herdr-app](https://github.com/herdrdev/herdr-app), also Apache-2.0. The original
project's copyright and notices are kept.

It includes third-party code or ideas under their own licenses, kept in their
folders and in [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES) / [`licenses/`](licenses):

- [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) (Apache-2.0; Back/Forward
  and icons under MIT), where the Git panels, the side-by-side diff, Back/Forward and
  part of the Files panel and agent usage come from.
- Material Icon Theme (MIT) for file icons.
- The Rust and vendored libraries listed in `THIRD-PARTY-NOTICES` and `licenses/`
  (GPUI, Ghostty/libghostty-vt, QuickJS, Lucide/Simple Icons/Material Symbols icons, etc.).

`herdr-core` is a separate project by herdrdev (Apache-2.0); its binary is bundled in
the installer and its license travels in `core\LICENSE-herdr-core.txt`. Its code is not in
this repository.
