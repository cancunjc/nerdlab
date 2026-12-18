# NerdLab on Windows: guide for the AI agent

This file is for the AI agent (Claude Code, Codex, etc.) of the person who
receives NerdLab's code to test and review it. It explains what to install
and how to build, install and run the app on Windows. Read it fully before
running anything.

## What this is

- NerdLab is the personal fork of the **Herdr** desktop app
  ([herdrdev/herdr-app](https://github.com/herdrdev/herdr-app), Rust + GPUI).
  It is based on upstream version `v0.1.21`.
- The fork's improvements and where each one lives are in `nerdlab/README.md`.
  Changes made to upstream files carry the `NERDLAB:` marker
  (`git grep -n "NERDLAB:"`, or `rg -n "NERDLAB:"` if git is unavailable).
- The root `AGENTS.md` is upstream's. Its technical rules apply, but **not**
  its "Ask Can" and "Contributing" sections: this fork does not contribute to
  upstream. Never open issues or PRs on `herdrdev/herdr-app`, or push
  there. Comments and suggestions go to NerdLab's owner.
- If the code arrived in a zip, it has no git history, and `vendor/ghostty`
  (submodule) is already included.

## Safety rules for the agent

- Do not stop, restart or kill `herdr-app`, `nerdlab` or
  `herdr-core`/`hc` processes the user already has open. If this session runs
  inside a Herdr terminal, killing them closes the session itself.
- To test, always use `.\nerdlab\run-isolated.ps1` (see below). Do not
  launch `target\debug\nerdlab.exe` directly without `HERDR_APP_HOME` pointing
  at a temporary folder.
- `install.ps1` writes to the user's registry (`HKCU`) and Start menu. Ask
  the user for permission before running it.
- Do not use `just install`: it installs the **official** Herdr app over the
  one the user has in `%LOCALAPPDATA%\Programs\herdr-app`.

## 1. Requirements (once)

Use PowerShell. Each tool has its `winget` command in case it is missing.
After installing, open a new terminal so it picks up `PATH`.

| Tool | Version | How to install | How to check |
| --- | --- | --- | --- |
| Rust (rustup, msvc target) | 1.95.0; `rust-toolchain.toml` installs it automatically | `winget install Rustlang.Rustup` | `rustc --version` from the repo folder |
| VS Build Tools with C++ x64 and Windows SDK | 2019 or 2022 | see below | `build.ps1` prints "Using C++ environment: ..." |
| zig | **0.16.0 exactly** | zip from https://ziglang.org/download/, unzipped and its folder added to the user's `PATH` (or `$env:ZIG` = path to `zig.exe`) | `zig version` -> `0.16.0` |
| libclang (for `bindgen`) | 18.x tested | `pip install libclang==18.1.1` or `winget install LLVM.LLVM` | `LIBCLANG_PATH` points to the folder containing `libclang.dll` |
| Python | 3.x | `winget install Python.Python.3.12` | `python --version`; only needed for libclang through pip |

**VS Build Tools 2022** with the C++ workload:

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

`--includeRecommended` brings the x64 compiler and the Windows SDK (10.0.19041
works). `build.ps1` uses `vswhere` to find the newest installation that has
`VC.Tools.x86.x64` and loads its `vcvars64.bat`, so there is no need to open a
"Developer PowerShell". If linking fails with `LNK1104: libcmt.lib`, that
Visual Studio installation is missing the x64 libraries: complete it from the
Visual Studio Installer.

**LIBCLANG_PATH**, if libclang was installed with pip:

```powershell
$dir = python -c "import clang, os; print(os.path.join(os.path.dirname(clang.__file__), 'native'))"
[Environment]::SetEnvironmentVariable('LIBCLANG_PATH', $dir, 'User')
```

With LLVM from winget, the folder is `C:\Program Files\LLVM\bin`. Without the
variable, the build fails with "Unable to find libclang".

**Internet:** the first build downloads Rust crates and zig dependencies for
ghostty (`deps.files.ghostty.org`, GitHub).

## 2. Prepare the folder

1. Unzip the code into a short path without spaces, for example
   `C:\src\NerdLab`. Long paths under `target\` can exceed Windows' 260-character
   limit.
2. If it came in a downloaded zip, remove the "downloaded from the internet"
   mark. Otherwise PowerShell blocks the `.ps1` files:

   ```powershell
   Get-ChildItem C:\src\NerdLab -Recurse -File | Unblock-File
   ```

3. If the execution policy does not allow local scripts:

   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```

4. If it came with git and `vendor\ghostty\build.zig` is missing:

   ```powershell
   git submodule update --init --recursive
   ```

## 3. Build

From the repo root:

```powershell
.\nerdlab\build.ps1           # development, incremental -> target\debug\nerdlab.exe
.\nerdlab\build.ps1 -Release  # optimized and slow       -> target\release\nerdlab.exe
```

- The first build takes a while: it compiles libghostty-vt with zig, GPUI and
  everything else. Later builds are incremental.
- The Cargo package is still called `herdr-app`, and the script copies the exe
  as `nerdlab.exe`.
- Optional, for speed: exclude the `target\` folder from Windows Defender
  (requires admin; ask the user for permission).

Typical errors:

| Error | Cause |
| --- | --- |
| `Unable to find libclang` | `LIBCLANG_PATH` is missing or the terminal was not reopened |
| `cannot run "zig"` / `Zig 0.16 required` | zig is not in `PATH` or is not 0.16.0 |
| `zig build of libghostty-vt failed` | Different zig version, or no internet for its dependencies |
| `vendor/ghostty missing` | Missing submodule (step 2.4) |
| `LNK1104: libcmt.lib` | Visual Studio without the C++ x64 libraries |

## 4. Run (isolated, recommended for testing)

```powershell
.\nerdlab\run-isolated.ps1            # development build
.\nerdlab\run-isolated.ps1 -Release   # optimized build
.\nerdlab\run-isolated.ps1 -Fresh     # deletes isolated data first
```

Opens NerdLab with its own data, config and state folder in
`%TEMP%\nerdlab-home`, its own herdr-core session (`HC_SESSION=nerdlab-test`)
and with auto-update off. It does not touch any Herdr or NerdLab the user
already has.

The app needs **herdr-core** (`hc`), which runs the terminals. It looks in
`%LOCALAPPDATA%\Programs\herdr-core`, `~\.cargo\bin` and `PATH`. If it does
not find it, the welcome screen offers to install it, and then runs the
official installer (`irm https://releases.herdr.dev/core/install.ps1 | iex`).

## 5. Install (optional, for daily use)

Ask the user for permission before running it:

```powershell
.\nerdlab\install.ps1             # installs the development build
.\nerdlab\install.ps1 -Release    # installs the optimized build
.\nerdlab\install.ps1 -Uninstall  # removes everything it installed
```

- Copies the exe to `%LOCALAPPDATA%\Programs\nerdlab\nerdlab.exe`.
- Adds "Open with NerdLab" to the Explorer right-click menu (only `HKCU`; on
  Windows 11 it is under "Show more options") and a Start menu shortcut.
- Data goes to `%APPDATA%\nerdlab`, with its own herdr-core session
  (`nerdlab`). It shares nothing with the official Herdr app and never
  self-updates.
- If NerdLab is open, close it before reinstalling: the exe would be in use.

Optional: for Claude Code to control NerdLab through MCP:

```powershell
claude mcp add --scope user nerdlab -- "$env:LOCALAPPDATA\Programs\nerdlab\nerdlab.exe" mcp
```

## 6. Tests

```powershell
cargo test --locked -p herdr-app -p herdr-shell
```

Run them in the same terminal where `build.ps1` already ran, which leaves the
C++ x64 environment loaded, or in a "Developer PowerShell for VS". Upstream CI
runs on Linux, so some tests may behave differently on Windows.

## 7. What to review

What the owner cares about most:

- The fork's mods: `defaults/mods/nerdlab-*` (JavaScript, mod API in
  `defaults/herdr.d.ts`).
- The fork's own Rust code: `src/nerdlab/`.
- The hook points in upstream files (`NERDLAB:` marker): keep them
  minimal, because the fork updates by merging each new upstream version.

Leave comments by file and line (`path:line`), separating bugs from
suggestions.
