//! NerdLab's default keys, added to whatever keys.json says when that key
//! is free in its section (`NERDLAB:` in keys.rs). keys.json stays Herdr's file:
//! an untouched one still upgrades with Herdr, and binding one of these keys
//! there (even to `"terminal"`) takes it back.

const KEYS: &[(&str, &str, &str)] = &[
    ("global", "ctrl-shift-r", "nerdlab.reopen"),
    ("global", "ctrl-shift-g", "mod.open:nerdlab-compose"),
    // Jump to the Nth agent, in the sidebar's order (idea from herdr-powertools).
    ("global", "ctrl-alt-1", "agent.select:1"),
    ("global", "ctrl-alt-2", "agent.select:2"),
    ("global", "ctrl-alt-3", "agent.select:3"),
    ("global", "ctrl-alt-4", "agent.select:4"),
    ("global", "ctrl-alt-5", "agent.select:5"),
    ("global", "ctrl-alt-6", "agent.select:6"),
    ("global", "ctrl-alt-7", "agent.select:7"),
    ("global", "ctrl-alt-8", "agent.select:8"),
    ("global", "ctrl-alt-9", "agent.select:9"),
    // Back and Forward through the tabs you visited (nerdlab-nav).
    ("global", "alt-shift-left", "nerdlab-nav.back"),
    ("global", "alt-shift-right", "nerdlab-nav.forward"),
    // Open the Usage panel (nerdlab-usage; idea from herdr-agent-usage).
    ("global", "ctrl-shift-u", "nerdlab-usage.open"),
    // Go to file (nerdlab-goto; idea from herdr-mIDE). Not Ctrl+P: terminals use it.
    ("global", "ctrl-alt-p", "mod.open:nerdlab-goto"),
    // Why did it fail? (nerdlab-explain; idea from MahzzTerm): Claude explains the terminal's last lines.
    ("global", "ctrl-shift-y", "mod.open:nerdlab-explain"),
];

/// keys.json's text with NerdLab's keys added; unchanged if it isn't valid JSON
/// (parsing it then reports the problem as usual).
pub fn add(text: String) -> String {
    let Ok(serde_json::Value::Object(mut sections)) = serde_json::from_str(&text) else {
        return text;
    };
    let mut added = false;
    for (section, key, action) in KEYS {
        let section = sections.entry(*section).or_insert_with(|| serde_json::json!({}));
        if let Some(keys) = section.as_object_mut()
            && !keys.contains_key(*key)
        {
            keys.insert((*key).into(), (*action).into());
            added = true;
        }
    }
    if added { serde_json::Value::Object(sections).to_string() } else { text }
}

#[cfg(test)]
mod tests {
    #[test]
    fn adds_free_keys_and_keeps_the_persons() {
        let out: serde_json::Value = serde_json::from_str(&super::add(r#"{"global":{"ctrl-shift-r":"tab.new"}}"#.into())).unwrap();
        assert_eq!(out["global"]["ctrl-shift-r"], "tab.new");
        assert_eq!(out["global"]["ctrl-shift-g"], "mod.open:nerdlab-compose");
        assert_eq!(super::add("not json".into()), "not json");
    }
}
