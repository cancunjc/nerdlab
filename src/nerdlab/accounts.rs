//! Several Claude Code accounts (the `nerdlab-accounts` mod keeps the list). Each
//! one is a folder in `<app home>/claude-accounts`, used as `CLAUDE_CONFIG_DIR`.
//! New terminals on this computer get the chosen one's folder, so every way of
//! starting Claude follows it, `claude` typed by hand included; the ones already
//! running keep theirs. No account chosen: Claude's usual `~/.claude`.

use std::path::Path;

use serde_json::{Value, json};

/// The mods' shared value: `{ active: id | null, list: [{ id, name }] }`.
const KEY: &str = "nerdlab.claude.accounts";
const VAR: &str = "CLAUDE_CONFIG_DIR";
/// The terminal's label with its account's id, for mods.
const LABEL: &str = "nerdlab.account";

/// A new terminal's environment and labels, with the account chosen now. Called
/// by `hc::Client::run` (`NERDLAB:`) on the UI thread, where shared values live.
pub fn apply(argv: &[String], env: Value, labels: Value, on: Option<&str>) -> (Value, Value) {
    if cfg!(test) || on.is_some() || crate::wsl::active().is_some() {
        return (env, labels);
    }
    let accounts = crate::mods::shared(KEY).unwrap_or_default();
    with_account(&accounts, &crate::mods::app_dir().join("claude-accounts"), argv, env, labels)
}

fn with_account(accounts: &Value, root: &Path, argv: &[String], mut env: Value, mut labels: Value) -> (Value, Value) {
    // A command that sets the variable itself (signing in, or waking an agent in its own account) decides.
    let own = argv.iter().find(|arg| arg.contains(VAR));
    let id = match own {
        Some(line) => accounts["list"].as_array().into_iter().flatten().filter_map(|a| a["id"].as_str())
            .find(|id| {
                let dir = root.join(id).display().to_string();
                line.contains(&format!("{dir}'")) || line.ends_with(&dir)
            }),
        None => accounts["active"].as_str(),
    };
    let Some(id) = id.filter(|id| valid(id) && root.join(id).is_dir()) else { return (env, labels) };
    if own.is_none() {
        env[VAR] = json!(root.join(id).display().to_string());
    }
    if labels.is_object() {
        labels[LABEL] = json!(id);
    }
    (env, labels)
}

/// A plain folder name, never a path.
fn valid(id: &str) -> bool {
    !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_terminals_get_the_chosen_account() {
        let root = std::env::temp_dir().join(format!("nerdlab-accounts-{}", std::process::id()));
        std::fs::create_dir_all(root.join("work")).unwrap();
        std::fs::create_dir_all(root.join("home")).unwrap();
        let list = json!([{ "id": "work", "name": "Work" }, { "id": "home", "name": "Home" }]);
        let of = |active: Value, argv: &[&str]| {
            let argv: Vec<String> = argv.iter().map(|a| a.to_string()).collect();
            with_account(&json!({ "active": active, "list": list }), &root, &argv, json!({ "TERM": "x" }), json!({ "herdr.tab": "t" }))
        };
        let dir = |id: &str| root.join(id).display().to_string();

        let (env, labels) = of(json!("work"), &["claude"]);
        assert_eq!(env, json!({ "TERM": "x", "CLAUDE_CONFIG_DIR": dir("work") }));
        assert_eq!(labels, json!({ "herdr.tab": "t", "nerdlab.account": "work" }));

        // The system default, a folder that's gone and anything that isn't a plain name change nothing.
        for active in [json!(null), json!("gone"), json!(".."), json!("../work"), json!("")] {
            assert_eq!(of(active, &["claude"]), (json!({ "TERM": "x" }), json!({ "herdr.tab": "t" })));
        }

        // A command with its own account keeps it, and the label says which.
        let line = format!("$env:CLAUDE_CONFIG_DIR = '{}'; & 'claude'", dir("home"));
        let (env, labels) = of(json!("work"), &["powershell.exe", "-Command", &line]);
        assert_eq!(env, json!({ "TERM": "x" }));
        assert_eq!(labels["nerdlab.account"], "home");
        let (env, labels) = of(json!("work"), &["powershell.exe", "-Command", "$env:CLAUDE_CONFIG_DIR = $null; & 'claude'"]);
        assert_eq!((env, labels), (json!({ "TERM": "x" }), json!({ "herdr.tab": "t" })));
        std::fs::remove_dir_all(root).unwrap();
    }
}
