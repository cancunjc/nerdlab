//! Cumulative release notes and this launch's update range. Reading notes never
//! changes the last successful version; only expanded spotlights are recorded.
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Note {
    pub version: String,
    pub date: String,
    pub items: Vec<Item>,
    pub spotlight: bool,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub struct Item {
    pub headline: String,
    pub detail: String,
    pub fixed: bool,
}

pub fn parse(text: &str) -> Vec<Note> {
    parse_for_os(text, std::env::consts::OS)
}

fn parse_for_os(text: &str, os: &str) -> Vec<Note> {
    let mut notes: Vec<Note> = Vec::new();
    let mut fixed = false;
    let applies = |platforms: &str| {
        platforms.trim().is_empty() || platforms.split_whitespace().any(|platform| platform == os)
    };
    let mut lines = text.lines().map(str::trim).peekable();
    while let Some(line) = lines.next() {
        if let Some(heading) = line.strip_prefix("## [") {
            if let Some((version, date)) = heading.split_once("] - ") {
                notes.push(Note { version: version.into(), date: date.into(), ..Note::default() });
                fixed = false;
            }
        } else if let Some(note) = notes.last_mut() {
            if let Some(platforms) = line.strip_prefix("<!-- spotlight ").and_then(|s| s.strip_suffix("-->")) {
                note.spotlight |= applies(platforms);
            } else if line.starts_with("### ") {
                fixed = line == "### Fixed";
            } else if let Some(text) = line.strip_prefix("- ") {
                let item_visible = lines.peek()
                    .and_then(|line| line.strip_prefix("<!-- only "))
                    .and_then(|line| line.strip_suffix("-->"))
                    .is_none_or(applies);
                if !item_visible { continue; }
                let (headline, detail) = text.strip_prefix("**").and_then(|s| s.split_once("**"))
                    .map_or(("", text), |(headline, detail)| (headline, detail.trim()));
                note.items.push(Item { headline: headline.into(), detail: detail.into(), fixed, ..Item::default() });
            }
        }
    }
    notes
}

#[derive(Default, Deserialize, Serialize)]
struct Record {
    last_run: Option<String>,
    #[serde(default)]
    presented: Vec<String>,
}

struct Launch {
    record: Record,
    previous: Option<String>,
    running: String,
    changed: bool,
}

impl Launch {
    fn new(mut record: Record, running: &str, first_install: bool) -> Self {
        let previous = record.last_run.clone();
        let changed = !first_install && previous.as_deref().is_none_or(|v| crate::update::newer(running, v));
        record.last_run = Some(running.into());
        Self { record, previous, running: running.into(), changed }
    }

    fn range(&self, notes: &[Note]) -> Vec<Note> {
        if self.previous.as_deref().is_some_and(|v| crate::update::newer(v, &self.running)) {
            return Vec::new();
        }
        // Since the last version that ran; with nothing new, this version's own notes.
        let (lower, upper) = (self.previous.as_deref().filter(|v| crate::update::newer(&self.running, v)), self.running.as_str());
        notes.iter().filter(|n| {
            !crate::update::newer(&n.version, upper)
                && lower.map_or(n.version == upper, |lower| crate::update::newer(&n.version, lower))
        }).cloned().collect()
    }
}

static LAUNCH: Mutex<Option<Launch>> = Mutex::new(None);

fn path(name: &str) -> std::path::PathBuf {
    crate::mods::app_dir().join(name)
}

fn save(record: &Record) {
    let result = serde_json::to_vec_pretty(record).map_err(std::io::Error::other).and_then(|bytes| {
        std::fs::create_dir_all(crate::mods::app_dir())?;
        let file = path("update-notes.json");
        let temp = file.with_extension("json.new");
        std::fs::write(&temp, bytes)?;
        std::fs::rename(temp, file)
    });
    if let Err(e) = result { tracing::warn!("update notes state: {e}"); }
}

/// Called once the live window has connected and synchronized successfully.
pub fn started(first_install: bool) {
    // Test windows aren't launches: a spotlight release would open What's new over every one.
    if cfg!(test) { return; }
    let mut launch = LAUNCH.lock().unwrap();
    if launch.is_some() { return; }
    let record = std::fs::read(path("update-notes.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let state = Launch::new(record, env!("CARGO_PKG_VERSION"), first_install);
    save(&state.record);
    *launch = Some(state);
}

fn all() -> Vec<Note> {
    let mut notes = parse(include_str!("../CHANGELOG.md"));
    notes.sort_by(|a, b| if crate::update::newer(&a.version, &b.version) { std::cmp::Ordering::Less } else if crate::update::newer(&b.version, &a.version) { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal });
    notes
}

pub fn notes() -> Vec<Note> {
    let notes = all();
    LAUNCH.lock().unwrap().as_ref().map(|l| l.range(&notes)).unwrap_or_default()
}

pub fn spotlights() -> Vec<Note> {
    let notes = notes();
    let launch = LAUNCH.lock().unwrap();
    let Some(l) = launch.as_ref().filter(|l| l.changed) else { return Vec::new() };
    notes.into_iter().filter(|n| n.spotlight && !l.record.presented.contains(&n.version)).collect()
}

pub fn changed() -> bool {
    LAUNCH.lock().unwrap().as_ref().is_some_and(|l| l.changed)
}

pub fn presented(versions: &[String]) {
    let known = all();
    if let Some(l) = LAUNCH.lock().unwrap().as_mut() {
        for version in versions {
            if known.iter().any(|n| n.version == *version && n.spotlight) && !l.record.presented.contains(version) {
                l.record.presented.push(version.clone());
            }
        }
        save(&l.record);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Vec<Note> {
        parse("## [1.8.0] - 2026-10-23\n<!-- spotlight -->\n- New thing\n## [1.7.0] - 2026-10-22\n- Another thing\n## [1.5.0] - 2026-10-20\n- Old thing\n")
    }
    fn from(version: Option<&str>, running: &str, fresh: bool) -> Launch {
        Launch::new(Record { last_run: version.map(str::to_owned), ..Record::default() }, running, fresh)
    }
    #[test]
    fn platform_spotlight_is_recognized() {
        let text = format!("## [1.8.0] - 2026-10-23\n<!-- spotlight {} -->\n- New thing\n", std::env::consts::OS);
        assert!(parse(&text)[0].spotlight);
    }
    #[test]
    fn spotlight_platform_filter_keeps_normal_notes() {
        for platforms in ["", "macos", "linux", "windows", "macos linux", "macos linux windows", "plan9"] {
            let text = format!("## [1.8.0] - 2026-10-23\n<!-- spotlight {platforms} -->\n### New\n- **New thing.** Still visible.\n## [1.7.0] - 2026-10-22\n- Older thing.\n");
            for os in ["macos", "linux", "windows"] {
                let notes = parse_for_os(&text, os);
                assert_eq!(notes[0].spotlight, platforms.is_empty() || platforms.split_whitespace().any(|p| p == os), "{platforms:?} on {os}");
                assert_eq!(notes[0].items[0].headline, "New thing.");
                assert_eq!(notes[0].items[0].detail, "Still visible.");
                assert!(!notes[1].spotlight);
                let launch = from(Some("1.7.0"), "1.8.0", false);
                assert_eq!(launch.range(&notes).len(), 1);
            }
        }
    }
    #[test]
    fn spotlight_requires_its_own_comment() {
        for marker in ["<!-- spotlightmacos -->", "<!-- spotlighted -->", "<!-- spotlight macos", "- <!-- spotlight macos -->"] {
            let text = format!("## [1.8.0] - 2026-10-23\n{marker}\n");
            assert!(!parse_for_os(&text, "macos")[0].spotlight);
        }
    }
    #[test]
    fn item_platform_filter_follows_the_item() {
        let text = "## [1.8.0] - 2026-10-23\n<!-- spotlight -->\n### New\n- Main layout\n- WSL support\n<!-- only windows -->\n![wsl](https://example.com/wsl.webp)\n### Fixed\n- Linux and macOS fix\n<!-- only linux macos -->\n- General fix\n## [1.7.0] - 2026-10-22\n- Previous release\n";
        for (os, extra) in [("windows", "WSL support"), ("linux", "Linux and macOS fix"), ("macos", "Linux and macOS fix")] {
            let notes = parse_for_os(text, os);
            let items = &notes[0].items;
            assert!(notes[0].spotlight);
            assert_eq!(items.iter().map(|item| item.detail.as_str()).collect::<Vec<_>>(), ["Main layout", extra, "General fix"]);
            assert_eq!(items[1].fixed, os != "windows");
            assert!(items[2].fixed);
            assert_eq!(notes[1].items[0].detail, "Previous release");
        }
    }
    #[test]
    fn item_platform_filter_requires_its_own_comment_after_the_item() {
        for marker in ["<!-- onlywindows -->", "<!-- only windows", "<!-- only windows --> extra", "\n<!-- only windows -->", "<!-- only -->"] {
            let text = format!("## [1.8.0] - 2026-10-23\n- Still visible\n{marker}\n");
            assert_eq!(parse_for_os(&text, "linux")[0].items[0].detail, "Still visible");
        }
    }
    #[test]
    fn first_install_only_welcomes() {
        let l = from(None, "1.8.0", true);
        assert!(!l.changed);
        assert_eq!(l.record.last_run.as_deref(), Some("1.8.0"));
    }
    #[test]
    fn skipped_versions_and_pending_range() {
        let l = from(Some("1.5.0"), "1.8.0", false);
        assert_eq!(l.range(&fixture()).iter().map(|n| n.version.as_str()).collect::<Vec<_>>(), ["1.8.0", "1.7.0"]);
    }
    #[test]
    fn downgrade_records_without_replaying_future_notes() {
        let l = from(Some("1.8.0"), "1.5.0", false);
        assert!(!l.changed);
        assert!(l.range(&fixture()).is_empty());
        assert_eq!(l.record.last_run.as_deref(), Some("1.5.0"));
    }
    #[test]
    fn missing_baseline_is_current_release_only() {
        let l = from(None, "1.8.0", false);
        assert!(l.changed);
        assert_eq!(l.range(&fixture()).len(), 1);
        // Nothing new since the last run: Settings still shows this version's notes.
        let same = from(Some("1.8.0"), "1.8.0", false);
        assert!(!same.changed);
        assert_eq!(same.range(&fixture()).iter().map(|n| n.version.as_str()).collect::<Vec<_>>(), ["1.8.0"]);
    }
    #[test]
    fn spotlight_presented_before_restart_does_not_replay() {
        let mut before = from(Some("1.5.0"), "1.5.0", false);
        before.record.presented.push("1.8.0".into());
        let after = Launch::new(before.record, "1.8.0", false);
        assert!(after.changed);
        assert!(!after.range(&fixture()).iter().any(|n| n.spotlight && !after.record.presented.contains(&n.version)));
    }
    #[test]
    fn sections() {
        let notes = parse("## [1.8.0] - 2026-10-23\n### New\n- **A headline.** Its detail.\n- **Another headline.** More detail.\n### Fixed\n- A short fix.\n## [1.7.0] - 2026-10-22\n- Plain item.\n");
        let items = &notes[0].items;
        assert_eq!(items[0].headline, "A headline.");
        assert_eq!(items[0].detail, "Its detail.");
        assert!(items[2].fixed);
        assert_eq!(items[2].detail, "A short fix.");
        assert!(!notes[1].items[0].fixed);
        assert_eq!(notes[1].items[0].detail, "Plain item.");
    }
    #[test]
    fn curated_markdown() {
        let notes = fixture();
        assert!(notes[0].spotlight);
        assert_eq!(notes[1].items[0].detail, "Another thing");
        assert!(notes[1].items[0].headline.is_empty());
        assert!(!notes[1].items[0].fixed);
        assert_eq!(parse(include_str!("../CHANGELOG.md"))[0].version, env!("CARGO_PKG_VERSION"));
    }
}
