//! The app was called HerdrProMax: its home was `%APPDATA%\herdrpromax` and its
//! own pieces were named `promax`. On the first start as NerdLab, that home is
//! copied (never moved: the old one stays for going back) to the new one, with
//! the old names renamed:
//! - the shipped `mods/promax-*` are left out (the app installs `nerdlab-*`);
//! - `data/promax-*` (those mods' storage) becomes `data/nerdlab-*`;
//! - text that names them (shared storage, view, settings, keys, clicks,
//!   personal layouts) says `nerdlab`. Shipped layouts and `installed.json`
//!   stay byte for byte, so the start upgrades them as untouched originals.
//!
//! `rename_module` is separate: the mods' host module was called `"herdr"` and is
//! `"nerdlab"` now, so the user's own mods get their imports rewritten once.

use std::io;
use std::path::Path;

const SHIPPED_LAYOUTS: &[&str] = &["main.json", "terminals.json", "win98.json", "nerds.json"];

/// Copies `old` to `new` when only `old` exists. True when it did.
pub fn migrate(old: &Path, new: &Path) -> io::Result<bool> {
    if new.exists() || !old.is_dir() {
        return Ok(false);
    }
    let staging = new.with_extension("migrating");
    let _ = std::fs::remove_dir_all(&staging);
    copy(old, &staging, Path::new(""))?;
    std::fs::rename(&staging, new)?;
    Ok(true)
}

fn copy(from: &Path, to: &Path, rel: &Path) -> io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let here = rel.join(&name);
        if name == "herdr-app.sock" || (rel == Path::new("mods") && name.starts_with("promax-")) {
            continue;
        }
        let renamed = name.strip_prefix("promax-").map(|rest| format!("nerdlab-{rest}")).unwrap_or(name.clone());
        let target = to.join(&renamed);
        if entry.file_type()?.is_dir() {
            copy(&entry.path(), &target, &here)?;
        } else if rewrites(rel, &name) {
            let bytes = std::fs::read(entry.path())?;
            match String::from_utf8(bytes) {
                Ok(text) => std::fs::write(&target, text.replace("promax", "nerdlab"))?,
                Err(e) => std::fs::write(&target, e.into_bytes())?,
            }
        } else {
            std::fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// Marks a home whose own mods already import `"nerdlab"`.
const MODULE_DONE: &str = ".module-nerdlab";

/// Rewrites `from "herdr"` to `from "nerdlab"` in the mods of `home` that the app
/// does not ship (the user's own, and the `-edited` copies of shipped ones), once
/// per home. Shipped mods are replaced by the start, so they need nothing.
pub fn rename_module(home: &Path, shipped: &[(&str, &[u8])]) -> io::Result<()> {
    let marker = home.join(MODULE_DONE);
    let mods = home.join("mods");
    if marker.exists() || !mods.is_dir() {
        return Ok(());
    }
    let shipped: std::collections::BTreeSet<&str> = shipped.iter().filter_map(|(path, _)| path.split('/').next()).collect();
    for entry in std::fs::read_dir(&mods)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() && !shipped.contains(entry.file_name().to_string_lossy().as_ref()) {
            rewrite_imports(&entry.path())?;
        }
    }
    std::fs::write(marker, "")
}

fn rewrite_imports(dir: &Path) -> io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            rewrite_imports(&path)?;
        } else if path.extension().is_some_and(|ext| ext == "js" || ext == "mjs") {
            if let Ok(text) = std::fs::read_to_string(&path) {
                let new = text.replace("from \"herdr\"", "from \"nerdlab\"").replace("from 'herdr'", "from 'nerdlab'");
                if new != text {
                    std::fs::write(&path, new)?;
                }
            }
        }
    }
    Ok(())
}

/// Files whose text may name the old pieces and that nothing fingerprints.
fn rewrites(rel: &Path, name: &str) -> bool {
    if !name.ends_with(".json") || name == "installed.json" {
        return false;
    }
    let top = rel.components().next().map(|c| c.as_os_str().to_string_lossy().into_owned());
    match top.as_deref() {
        None => true,
        Some("data") => true,
        Some("layouts") if rel == Path::new("layouts") => !SHIPPED_LAYOUTS.contains(&name),
        Some("layouts") => true, // layouts/.state: clicks keyed by node ids
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_old_home_is_copied_with_the_new_names() {
        let root = std::env::temp_dir().join(format!("nerdlab-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let (old, new) = (root.join("herdrpromax"), root.join("nerdlab"));
        let write = |p: &str, s: &str| {
            let p = old.join(p);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, s).unwrap();
        };
        write("shared.json", r#"{"promax.commands":[]}"#);
        write("installed.json", r#"{"mod:promax-files":{}}"#);
        write("layouts/main.json", r#"{"mod":"promax-files"}"#);
        write("layouts/mine.json", r#"{"mod":"promax-files"}"#);
        write("layouts/.state/main.json", r#"{"promax-nav":1}"#);
        write("mods/promax-files/main.js", "x");
        write("mods/mine/main.js", "promax stays in code");
        write("data/promax-files/store.json", r#"{"promax":1}"#);
        write("herdr-app.sock", "");

        assert!(migrate(&old, &new).unwrap());
        let read = |p: &str| std::fs::read_to_string(new.join(p)).unwrap();
        assert_eq!(read("shared.json"), r#"{"nerdlab.commands":[]}"#);
        assert_eq!(read("installed.json"), r#"{"mod:promax-files":{}}"#);
        assert_eq!(read("layouts/main.json"), r#"{"mod":"promax-files"}"#);
        assert_eq!(read("layouts/mine.json"), r#"{"mod":"nerdlab-files"}"#);
        assert_eq!(read("layouts/.state/main.json"), r#"{"nerdlab-nav":1}"#);
        assert_eq!(read("mods/mine/main.js"), "promax stays in code");
        assert_eq!(read("data/nerdlab-files/store.json"), r#"{"nerdlab":1}"#);
        assert!(!new.join("mods/promax-files").exists() && !new.join("herdr-app.sock").exists());
        assert!(old.join("mods/promax-files/main.js").exists(), "the old home stays");
        assert!(!migrate(&old, &new).unwrap(), "only once");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn own_mods_import_the_nerdlab_module() {
        let home = std::env::temp_dir().join(format!("nerdlab-module-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        let write = |p: &str, s: &str| {
            let p = home.join(p);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, s).unwrap();
        };
        write("mods/mine/main.js", "import { run } from \"herdr\";\nimport { x } from 'herdr';\n");
        write("mods/mine/lib/util.js", "import { run } from \"herdr\";\n");
        write("mods/nerds-tabs/main.js", "import { run } from \"herdr\";\n");
        let shipped: &[(&str, &[u8])] = &[("nerds-tabs/main.js", b"")];

        rename_module(&home, shipped).unwrap();
        let read = |p: &str| std::fs::read_to_string(home.join(p)).unwrap();
        assert_eq!(read("mods/mine/main.js"), "import { run } from \"nerdlab\";\nimport { x } from 'nerdlab';\n");
        assert_eq!(read("mods/mine/lib/util.js"), "import { run } from \"nerdlab\";\n");
        assert_eq!(read("mods/nerds-tabs/main.js"), "import { run } from \"herdr\";\n", "shipped mods are replaced by the start");

        write("mods/mine/main.js", "import { run } from \"herdr\";\n");
        rename_module(&home, shipped).unwrap();
        assert_eq!(read("mods/mine/main.js"), "import { run } from \"herdr\";\n", "only once per home");
        std::fs::remove_dir_all(home).unwrap();
    }
}
