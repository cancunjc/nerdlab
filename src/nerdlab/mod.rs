//! NerdLab additions that need Rust. Each hook in upstream code is marked `NERDLAB:`.

pub mod accounts;
pub mod awake;
pub mod commands;
pub mod desk_art;
pub mod hotkey;
pub mod keys;
pub mod mcp;
pub mod migrate;
pub mod motion;
pub mod notify;
pub mod open;
pub mod power;
pub mod recent;
pub mod selfupdate;
pub mod start;
#[cfg(windows)]
pub mod taskbar;
pub mod window_icon;

use std::path::PathBuf;

/// NerdLab's version: the one in Cargo.toml, which `publish-version.ps1` bumps
/// with the release tag.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// NerdLab's own arguments: `--open <folder>` (the Explorer's right-click
/// menu) and `mcp` (an MCP server for AI agents). The exit code, or `None` for
/// anything else. A plain launch, about to open the window, first installs an
/// update left staged (`selfupdate`, then it exits), and starts the global key
/// (`hotkey`).
pub fn run(args: &[String]) -> Option<i32> {
    own_core();
    carry_old_home();
    use_bundled_core();
    match args.get(1).map(String::as_str) {
        Some("--open") => open::run(args),
        Some("mcp") => Some(mcp::serve()),
        None => {
            // Already open (or opening) on this home: that window comes to the front, and
            // this process (about to exit) must not stage, install or claim anything.
            if !start::claim() {
                return Some(0);
            }
            if home().is_some_and(|h| selfupdate::apply_staged(&h)) {
                return Some(0);
            }
            write_version();
            hotkey::start();
            None
        }
        _ => None,
    }
}

/// NerdLab's own app home on Windows (`%APPDATA%\nerdlab`), so it never
/// shares, and rewrites on start, the official app's layouts and mods. It also
/// has its own herdr-core session (`own_core`). `NERDLAB_HOME` wins over it.
pub fn home() -> Option<PathBuf> {
    if !cfg!(windows) || cfg!(test) {
        return None;
    }
    std::env::var_os("APPDATA").filter(|dir| !dir.is_empty()).map(|dir| PathBuf::from(dir).join("nerdlab"))
}

/// The first start after the rename from HerdrProMax brings `%APPDATA%\herdrpromax`
/// over (`migrate`). Not with `NERDLAB_HOME` (tests, `run-isolated.ps1`).
fn carry_old_home() {
    if std::env::var_os("NERDLAB_HOME").is_some() {
        return;
    }
    let (Some(new), Some(appdata)) = (home(), std::env::var_os("APPDATA")) else { return };
    if let Err(e) = migrate::migrate(&PathBuf::from(appdata).join("herdrpromax"), &new) {
        eprintln!("nerdlab: could not bring over %APPDATA%\\herdrpromax: {e}");
    }
}

/// The Windows installer bundles herdr-core under `<install>\\core\\<version>`
/// (`<install>\\core` itself in the first installers). Put the newest first on
/// PATH so `core_bin::find` picks it ahead of any other core; a `core` in
/// settings.json still wins.
fn use_bundled_core() {
    if !cfg!(windows) || cfg!(test) {
        return;
    }
    let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().and_then(|p| selfupdate::bundled_core(&p.join("core")))) else { return };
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
/// (current NerdLab version, this process's PID and exe, and
/// whether NerdLab-setup.exe installed it: then updates go through the installer).
fn write_version() {
    // An isolated copy (`NERDLAB_HOME`) must not overwrite the real app's file.
    if cfg!(test) || std::env::var_os("NERDLAB_HOME").is_some() {
        return;
    }
    let Some(home) = home() else { return };
    let text = serde_json::json!({
        "version": VERSION,
        "pid": std::process::id(),
        "exe": std::env::current_exe().ok().map(|p| p.to_string_lossy().into_owned()),
        "installer": selfupdate::from_installer(),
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
