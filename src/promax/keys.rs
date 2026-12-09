//! HerdrProMax's default keys, added to whatever keys.json says when that key
//! is free in its section (`PROMAX:` in keys.rs). keys.json stays Herdr's file:
//! an untouched one still upgrades with Herdr, and binding one of these keys
//! there (even to `"terminal"`) takes it back.

const KEYS: &[(&str, &str, &str)] = &[
    ("global", "ctrl-shift-r", "promax.reopen"),
    ("global", "ctrl-shift-g", "mod.open:promax-compose"),
];

/// keys.json's text with HerdrProMax's keys added; unchanged if it isn't valid JSON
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
        assert_eq!(out["global"]["ctrl-shift-g"], "mod.open:promax-compose");
        assert_eq!(super::add("not json".into()), "not json");
    }
}
