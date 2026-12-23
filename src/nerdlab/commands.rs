//! NerdLab's own app commands: found by `commands::find` (`NERDLAB:`), so
//! keys.json, `nerdlab do` and mod palettes accept them, and run by
//! `AppWindow::nerdlab_run` (src/nerdlab/app_window.rs) before Herdr's.

use crate::commands::{Arg, Command};
use serde_json::{Value, json};
use std::path::Path;

pub const COMMANDS: &[Command] = &[
    Command { name: "nerdlab.reopen", args: &[], about: "Reopen the terminals closed last, within a minute of closing them." },
    Command { name: "nerdlab.restore_space", args: &[Arg { name: "id", required: true }], about: "Bring back a closed space from Recent spaces (recent-spaces.json): its tabs, splits, folders and Claude Code conversations." },
];

pub fn find(name: &str) -> Option<&'static Command> {
    COMMANDS.iter().find(|c| c.name == name)
}

/// What the mods in `mods` offer in the command palette (mod.json `palette`), as
/// `nerdlab commands` lists it, so an AI finds the timeline or Agent Combat too.
/// Copies of a mod that offer the same thing count once.
pub fn mod_actions(mods: &Path) -> Vec<Value> {
    let mut dirs: Vec<_> = std::fs::read_dir(mods).into_iter().flatten().flatten().map(|e| e.path()).collect();
    dirs.sort();
    let mut list: Vec<Value> = vec![];
    for dir in dirs {
        let Some(name) = dir.file_name().and_then(|n| n.to_str()) else { continue };
        let manifest: Value = std::fs::read_to_string(dir.join("mod.json")).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        for entry in manifest.get("palette").and_then(Value::as_array).into_iter().flatten() {
            let (Some(command), Some(title)) = (entry.get("command").and_then(Value::as_str), entry.get("title").and_then(Value::as_str)) else { continue };
            let with = entry.get("args").cloned().unwrap_or_else(|| json!({}));
            if !list.iter().any(|a| a["name"] == command && a["with"] == with) {
                list.push(json!({ "name": command, "with": with, "about": title, "mod": name }));
            }
        }
    }
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every action a shipped mod offers runs: a known command, or `<mod>.<command>`.
    #[test]
    fn shipped_mods_offer_commands_that_exist() {
        let list = mod_actions(&Path::new(env!("CARGO_MANIFEST_DIR")).join("defaults/mods"));
        for wanted in ["nerdlab-timeline", "nerdlab-flow", "nerdlab-combat", "nerdlab-sessions"] {
            assert!(list.iter().any(|a| a["with"]["name"] == wanted), "{wanted} isn't offered");
        }
        for action in &list {
            let (name, owner) = (action["name"].as_str().unwrap(), action["mod"].as_str().unwrap());
            match crate::commands::find(name) {
                Some(c) => crate::commands::validate_args(c, &action["with"]).unwrap(),
                None => assert_eq!(name.split_once('.').map(|(m, _)| m), Some(owner), "{name}"),
            }
        }
    }

    #[test]
    fn copies_of_a_mod_count_once() {
        let dir = std::env::temp_dir().join(format!("nerdlab-actions-{}", std::process::id()));
        for name in ["probe", "probe-edited"] {
            std::fs::create_dir_all(dir.join(name)).unwrap();
            std::fs::write(dir.join(name).join("mod.json"), r#"{"palette":[{"title":"Probe","command":"mod.open","args":{"name":"probe"}}]}"#).unwrap();
        }
        std::fs::create_dir_all(dir.join("broken")).unwrap();
        std::fs::write(dir.join("broken/mod.json"), "{").unwrap();
        let list = mod_actions(&dir);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(list, [json!({ "name": "mod.open", "with": { "name": "probe" }, "about": "Probe", "mod": "probe" })]);
    }
}
