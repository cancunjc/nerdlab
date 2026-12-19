//! What the app knows about the core it talks to (`CoreInfo`), version
//! comparison and restarting. NerdLab updates itself
//! through the `nerdlab-updater` mod and `nerdlab::selfupdate`; the app never
//! downloads anything here.

use std::process::Stdio;
use std::sync::Mutex;

/// The core the app runs, from its `server.status`.
#[derive(Clone, Default, serde::Serialize)]
pub struct CoreInfo {
    pub version: Option<String>,
    /// A package manager that owns it (homebrew, nix, mise).
    pub managed: Option<String>,
    pub ready: Option<String>,
    pub updating: bool,
    pub error: Option<String>,
}

static CORE: Mutex<CoreInfo> = Mutex::new(CoreInfo { version: None, managed: None, ready: None, updating: false, error: None });

pub fn core() -> CoreInfo {
    CORE.lock().unwrap().clone()
}

/// What the connected core says about itself (on connect and every reconnect).
pub fn set_core(version: Option<String>, managed: Option<String>) {
    let mut c = CORE.lock().unwrap();
    c.version = version;
    c.managed = managed;
}

/// For the settings screen and mods (`updates()`): the version, the core and
/// the notes. NerdLab's own update state lives in the `nerdlab-updater` mod.
pub fn status() -> serde_json::Value {
    serde_json::json!({
        "app": { "version": env!("CARGO_PKG_VERSION") },
        "notes": crate::update_notes::notes(),
        "core": core(),
    })
}

pub(crate) fn sha256(bytes: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// `a` is a later version than `b` (semver; `0.2.0-rc.1` comes before `0.2.0`).
pub(crate) fn newer(a: &str, b: &str) -> bool {
    fn parts(v: &str) -> (Vec<u64>, Option<&str>) {
        let (core, pre) = v.trim_start_matches('v').split_once('-').map_or((v.trim_start_matches('v'), None), |(c, p)| (c, Some(p)));
        (core.split('.').map(|n| n.parse().unwrap_or(0)).collect(), pre)
    }
    let ((ca, pa), (cb, pb)) = (parts(a), parts(b));
    match ca.cmp(&cb) {
        std::cmp::Ordering::Equal => match (pa, pb) {
            (None, Some(_)) => true,
            (Some(x), Some(y)) => x > y,
            _ => false,
        },
        o => o == std::cmp::Ordering::Greater,
    }
}

/// Opens the app again once this process has exited (`app.restart`).
#[cfg(windows)]
pub fn relaunch() -> bool {
    let Some(exe) = std::env::current_exe().ok() else { return false };
    let exe = exe.to_string_lossy().replace('\'', "''");
    let script = format!("Wait-Process -Id {} -ErrorAction SilentlyContinue; Start-Process '{exe}'", std::process::id());
    let spawned = crate::spawn::command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    match spawned {
        Ok(_) => true,
        Err(e) => {
            tracing::warn!("restart: cannot reopen the app: {e}");
            false
        }
    }
}

/// Opens the app again once this process has exited (`app.restart`). On macOS
/// from inside an `.app` bundle it reopens the bundle.
#[cfg(unix)]
pub fn relaunch() -> bool {
    use std::os::unix::process::CommandExt;
    let Some(exe) = std::env::current_exe().ok().and_then(|p| p.canonicalize().ok()) else { return false };
    let bundle = cfg!(target_os = "macos")
        .then(|| exe.parent().and_then(|dir| dir.parent()).and_then(|dir| dir.parent()).filter(|b| b.extension().is_some_and(|e| e == "app")).map(|b| b.to_path_buf()))
        .flatten();
    let open = if bundle.is_some() { r#"open "$@""# } else { r#"exec "$1""# };
    let script = format!("while kill -0 \"$0\" 2>/dev/null; do sleep 0.1; done; {open}");
    let spawned = std::process::Command::new("sh")
        .arg("-c")
        .arg(script)
        .arg(std::process::id().to_string())
        .arg(bundle.unwrap_or(exe))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn();
    match spawned {
        Ok(_) => true,
        Err(e) => {
            tracing::warn!("restart: cannot reopen the app: {e}");
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_like_semver() {
        assert!(newer("0.2.0", "0.1.9"));
        assert!(newer("0.10.0", "0.9.0"));
        assert!(newer("1.0.0", "1.0.0-rc.1"));
        assert!(!newer("1.0.0-rc.1", "1.0.0"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("0.0.9", "0.1.0"));
    }

    #[test]
    fn sha256_is_hex() {
        assert_eq!(sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}
