//! NerdLab additions that need Rust. Each hook in upstream code is marked `NERDLAB:`.

pub mod awake;
pub mod commands;
pub mod desk_art;
pub mod hotkey;
pub mod keys;
pub mod mcp;
pub mod migrate;
pub mod notify;
pub mod open;
pub mod privacy;

use std::path::PathBuf;

/// NerdLab's own version (independent of the Herdr version in Cargo.toml).
/// Keep it in sync with the release tag (v0.1.x) and the updater mod.
pub const VERSION: &str = "0.1.4";

/// NerdLab's own arguments: `--open <folder>` (the Explorer's right-click
/// menu) and `mcp` (an MCP server for AI agents). The exit code, or `None` for
/// anything else. A plain launch, about to open the window, also starts the
/// global key (`hotkey`).
pub fn run(args: &[String]) -> Option<i32> {
    own_core();
    carry_old_home();
    use_bundled_core();
    match args.get(1).map(String::as_str) {
        Some("--open") => open::run(args),
        Some("mcp") => Some(mcp::serve()),
        None => {
            write_version();
            hotkey::start();
            None
        }
        _ => None,
    }
}

/// NerdLab's own app home on Windows (`%APPDATA%\nerdlab`), so it never
/// shares, and rewrites on start, the official app's layouts and mods. It also
/// has its own herdr-core session (`own_core`). `HERDR_APP_HOME` wins over it.
pub fn home() -> Option<PathBuf> {
    if !cfg!(windows) || cfg!(test) {
        return None;
    }
    std::env::var_os("APPDATA").filter(|dir| !dir.is_empty()).map(|dir| PathBuf::from(dir).join("nerdlab"))
}

/// The first start after the rename from HerdrProMax brings `%APPDATA%\herdrpromax`
/// over (`migrate`). Not with `HERDR_APP_HOME` (tests, `run-isolated.ps1`).
fn carry_old_home() {
    if std::env::var_os("HERDR_APP_HOME").is_some() {
        return;
    }
    let (Some(new), Some(appdata)) = (home(), std::env::var_os("APPDATA")) else { return };
    if let Err(e) = migrate::migrate(&PathBuf::from(appdata).join("herdrpromax"), &new) {
        eprintln!("nerdlab: could not bring over %APPDATA%\\herdrpromax: {e}");
    }
}

/// The Windows installer bundles herdr-core under `<install>\\core` (herdr-core.exe,
/// hc.exe, conpty). Put that folder first on PATH so `core_bin::find` picks it
/// ahead of any other core; a `core` in settings.json still wins.
fn use_bundled_core() {
    if !cfg!(windows) || cfg!(test) {
        return;
    }
    let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|p| p.join("core"))) else { return };
    if !dir.join("herdr-core.exe").is_file() {
        return;
    }
    let old = std::env::var_os("PATH").unwrap_or_default();
    let mut joined = dir.into_os_string();
    if !old.is_empty() {
        joined.push(";");
        joined.push(old);
    }
    // SAFETY: called first thing in `main`, before the app starts any thread.
    unsafe { std::env::set_var("PATH", joined) };
}

/// Writes `%APPDATA%\\nerdlab\\nerdlab-version.json` for the updater mod
/// (current NerdLab version, Herdr base version and this process's PID).
fn write_version() {
    if cfg!(test) {
        return;
    }
    let Some(home) = home() else { return };
    let text = serde_json::json!({
        "version": VERSION,
        "upstream": env!("CARGO_PKG_VERSION"),
        "pid": std::process::id(),
        "exe": std::env::current_exe().ok().map(|p| p.to_string_lossy().into_owned()),
    });
    let _ = std::fs::create_dir_all(&home);
    let _ = std::fs::write(home.join("nerdlab-version.json"), text.to_string());
}

/// NerdLab runs its own herdr-core session, so it never shows (nor types into) the
/// terminals of the official app. Every `hc` it starts, the terminals' shells and the MCP
/// server inherit it. An `HC_SESSION` already set (tests, `run-isolated.ps1`) wins.
fn own_core() {
    if cfg!(test) || std::env::var_os("HC_SESSION").is_some() {
        return;
    }
    // SAFETY: called first thing in `main`, before the app starts any thread.
    unsafe { std::env::set_var("HC_SESSION", "nerdlab") };
}
