//! NerdLab's own updates, the part that runs before the window opens.
//!
//! The updater mod (`defaults/mods/nerdlab-updater`) downloads a release,
//! checks its signed manifest and SHA-256, and stages it in
//! `<home>/update/ready.json`. When the person picks "Later" (or the window
//! closes first), the update is left staged: the next plain launch hands it to
//! the mod's `apply.ps1` and exits, and `apply.ps1` installs it and opens the
//! new version. Never with `HERDR_APP_HOME` (tests, `run-isolated.ps1`).

use std::path::{Path, PathBuf};

/// A staged update, as the updater mod writes it.
#[derive(serde::Deserialize)]
struct Ready {
    version: String,
    path: PathBuf,
    sha: String,
    #[serde(default)]
    kind: Option<String>,
}

/// `a` is a newer `X.Y.Z` than `b`.
fn newer(a: &str, b: &str) -> bool {
    let parse = |v: &str| -> Option<(u64, u64, u64)> {
        let mut it = v.trim().trim_start_matches(['v', 'V']).split('.').map(|n| n.parse::<u64>().ok());
        let parts = (it.next()??, it.next()??, it.next()??);
        it.next().is_none().then_some(parts)
    };
    matches!((parse(a), parse(b)), (Some(a), Some(b)) if a > b)
}

fn sha256(path: &Path) -> Option<String> {
    use sha2::{Digest, Sha256};
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    std::io::copy(&mut file, &mut hasher).ok()?;
    Some(hasher.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// On a plain launch: installs a staged update instead of opening this
/// version. True when it handed the update over (the caller then exits).
pub fn apply_staged(home: &Path) -> bool {
    if !cfg!(windows) || cfg!(test) || std::env::var_os("HERDR_APP_HOME").is_some() {
        return false;
    }
    let dir = home.join("update");
    let ready_file = dir.join("ready.json");
    let Some(ready) = std::fs::read_to_string(&ready_file).ok().and_then(|t| serde_json::from_str::<Ready>(t.trim_start_matches('\u{feff}')).ok()) else {
        return false;
    };
    // Already this version (or older): the staged files are left over.
    if !newer(&ready.version, super::VERSION) {
        let _ = std::fs::remove_file(&ready_file);
        if ready.path.starts_with(&dir) {
            let _ = std::fs::remove_file(&ready.path);
        }
        return false;
    }
    let script = home.join("mods").join("nerdlab-updater").join("apply.ps1");
    let (Ok(exe), true) = (std::env::current_exe(), script.is_file()) else { return false };
    if !ready.path.starts_with(&dir) || sha256(&ready.path).as_deref() != Some(ready.sha.to_lowercase().as_str()) {
        tracing::warn!("nerdlab: the staged update doesn't match its checksum; dropping it");
        let _ = std::fs::remove_file(&ready_file);
        return false;
    }
    let kind = if ready.kind.as_deref() == Some("setup") { "setup" } else { "exe" };
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"])
        .arg(&script)
        .arg("-WaitPid")
        .arg(std::process::id().to_string())
        .arg("-Exe")
        .arg(&exe)
        .arg("-Staged")
        .arg(&ready.path)
        .arg("-Kind")
        .arg(kind)
        .arg("-Ready")
        .arg(&ready_file)
        .arg("-Version")
        .arg(&ready.version);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    match cmd.spawn() {
        Ok(_) => true,
        Err(e) => {
            tracing::warn!("nerdlab: could not start the update: {e}");
            false
        }
    }
}

/// The installer puts each herdr-core in its own `core\<version>` folder (a
/// running core is never overwritten); the first installers used `core`
/// itself. The folder with the newest core, if any.
pub fn bundled_core(core: &Path) -> Option<PathBuf> {
    let names = std::fs::read_dir(core).ok()?.flatten()
        .filter(|e| e.path().join("herdr-core.exe").is_file())
        .filter_map(|e| e.file_name().into_string().ok());
    newest(names).map(|v| core.join(v))
        .or_else(|| core.join("herdr-core.exe").is_file().then(|| core.to_path_buf()))
}

/// The newest `X.Y.Z` among folder names; others are ignored.
fn newest(names: impl Iterator<Item = String>) -> Option<String> {
    names.filter(|n| newer(n, "0.0.0") || n == "0.0.0")
        .fold(None, |best: Option<String>, n| match best {
            Some(b) if !newer(&n, &b) => Some(b),
            _ => Some(n),
        })
}

/// True when this copy was installed by NerdLab-setup.exe (its uninstaller is beside it).
pub fn from_installer() -> bool {
    std::env::current_exe().ok().and_then(|e| e.parent().map(|d| d.join("unins000.exe").is_file())).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(newer("1.0.1", "1.0.0"));
        assert!(newer("v1.10.0", "1.9.9"));
        assert!(!newer("1.0.0", "1.0.0"));
        assert!(!newer("0.9.9", "1.0.0"));
        assert!(!newer("1.0", "0.0.1"));
        assert!(!newer("1.0.0.1", "0.0.1"));
        assert!(!newer("x", "0.0.1"));
    }

    #[test]
    fn picks_the_newest_core_folder() {
        let names = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>().into_iter();
        assert_eq!(newest(names(&["0.1.9", "0.1.23", "conpty", "0.1.11"])).as_deref(), Some("0.1.23"));
        assert_eq!(newest(names(&["conpty", "LICENSE"])), None);
        assert_eq!(newest(names(&[])), None);
    }

    #[test]
    fn finds_the_bundled_core() {
        let root = std::env::temp_dir().join(format!("nerdlab-core-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let core = root.join("core");
        std::fs::create_dir_all(core.join("conpty")).unwrap();
        assert_eq!(bundled_core(&core), None);
        // The first installers' layout.
        std::fs::write(core.join("herdr-core.exe"), b"").unwrap();
        assert_eq!(bundled_core(&core), Some(core.clone()));
        for v in ["0.1.9", "0.1.23"] {
            std::fs::create_dir_all(core.join(v)).unwrap();
            std::fs::write(core.join(v).join("herdr-core.exe"), b"").unwrap();
        }
        // A folder without a core in it doesn't count.
        std::fs::create_dir_all(core.join("0.2.0")).unwrap();
        assert_eq!(bundled_core(&core), Some(core.join("0.1.23")));
        let _ = std::fs::remove_dir_all(&root);
    }
}
