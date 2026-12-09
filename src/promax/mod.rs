//! HerdrProMax additions that need Rust. Each hook in upstream code is marked `PROMAX:`.

pub mod awake;
pub mod commands;
pub mod hotkey;
pub mod keys;
pub mod mcp;
pub mod notify;
pub mod open;

use std::path::PathBuf;

/// HerdrProMax's own arguments: `--open <folder>` (the Explorer's right-click
/// menu) and `mcp` (an MCP server for AI agents). The exit code, or `None` for
/// anything else. A plain launch, about to open the window, also starts the
/// global key (`hotkey`).
pub fn run(args: &[String]) -> Option<i32> {
    own_core();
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

/// HerdrProMax's own app home on Windows (`%APPDATA%\herdrpromax`), so it never
/// shares, and rewrites on start, the official app's layouts and mods. It also
/// has its own herdr-core session (`own_core`). `HERDR_APP_HOME` wins over it.
pub fn home() -> Option<PathBuf> {
    if !cfg!(windows) || cfg!(test) {
        return None;
    }
    std::env::var_os("APPDATA").filter(|dir| !dir.is_empty()).map(|dir| PathBuf::from(dir).join("herdrpromax"))
}

/// HerdrProMax runs its own herdr-core session, so it never shows (nor types into) the
/// terminals of the official app. Every `hc` it starts, the terminals' shells and the MCP
/// server inherit it. An `HC_SESSION` already set (tests, `run-isolated.ps1`) wins.
fn own_core() {
    if cfg!(test) || std::env::var_os("HC_SESSION").is_some() {
        return;
    }
    // SAFETY: called first thing in `main`, before the app starts any thread.
    unsafe { std::env::set_var("HC_SESSION", "herdrpromax") };
}
