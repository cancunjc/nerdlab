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

use std::path::PathBuf;

/// NerdLab's own arguments: `--open <folder>` (the Explorer's right-click
/// menu) and `mcp` (an MCP server for AI agents). The exit code, or `None` for
/// anything else. A plain launch, about to open the window, also starts the
/// global key (`hotkey`).
pub fn run(args: &[String]) -> Option<i32> {
    own_core();
    carry_old_home();
    match args.get(1).map(String::as_str) {
        Some("--open") => open::run(args),
        Some("mcp") => Some(mcp::serve()),
        None => {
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
