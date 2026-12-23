//! Recent spaces: every open space is written to `recent-spaces.json` while it
//! runs (its tabs, splits, folders and Claude Code sessions), so it can be
//! brought back after it's closed, after a crash, or when the core lost it.
//! Pure data; `app_window.rs` reads the window and `nerdlab-sessions` lists it.

use crate::layout::{Axis, Content, Node, Size};
use crate::model::{Model, Space};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The file, in the app's home folder.
pub const FILE: &str = "recent-spaces.json";
/// How many closed spaces are kept.
const KEEP: usize = 20;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct History {
    #[serde(default)]
    pub spaces: Vec<Saved>,
}

/// One space as it was last seen.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Saved {
    pub id: String,
    /// The name someone gave it; empty: unnamed.
    #[serde(default)]
    pub name: String,
    /// What the lists call it (its name, or where it was).
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub folder: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine: Option<String>,
    #[serde(default)]
    pub tabs: Vec<SavedTab>,
    /// The selected tab's position.
    #[serde(default)]
    pub active: usize,
    /// Still open. A closed one is offered in Recent spaces.
    #[serde(default)]
    pub open: bool,
    /// Seconds since the epoch.
    #[serde(default)]
    pub closed_at: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SavedTab {
    #[serde(default)]
    pub name: String,
    pub root: SavedNode,
}

/// A split (`axis` and `children`) or a terminal pane.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SavedNode {
    /// "row" or "column"; absent: a pane.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub axis: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<SavedNode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<Size>,
    #[serde(flatten)]
    pub pane: PaneFacts,
}

/// What is known about one terminal pane.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PaneFacts {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// Claude Code's session, and the folder it must be resumed from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_cwd: Option<String>,
    /// A program that was running: shown to the person, never run again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
}

impl SavedNode {
    pub fn axis(&self) -> Option<Axis> {
        match self.axis.as_deref() {
            Some("row") => Some(Axis::Row),
            Some("column") => Some(Axis::Column),
            _ => None,
        }
    }

    /// The terminal panes, in order.
    pub fn panes(&self) -> Vec<&SavedNode> {
        if self.axis.is_none() {
            return vec![self];
        }
        self.children.iter().flat_map(SavedNode::panes).collect()
    }
}

/// The terminals of a tab's tree: mods are left out (they're viewers, not work),
/// and a split with one child is that child. `facts` gives None for a terminal
/// not listed yet: then the whole tree is None, so nothing known is overwritten.
fn node(n: &Node, facts: &dyn Fn(&Node) -> Option<Option<PaneFacts>>) -> Option<Option<SavedNode>> {
    let size = n.size;
    if n.content().is_some() {
        let found = facts(n)?;
        return Some(found.map(|pane| SavedNode { size, pane, ..Default::default() }));
    }
    let axis = match n.axis() {
        Some(Axis::Row) => "row",
        Some(Axis::Column) => "column",
        None => return Some(None),
    };
    let mut children = Vec::new();
    for child in n.children() {
        if let Some(saved) = node(child, facts)? {
            children.push(saved);
        }
    }
    Some(match children.len() {
        0 => None,
        1 => children.pop().map(|only| SavedNode { size, ..only }),
        _ => Some(SavedNode { axis: Some(axis.into()), children, size, ..Default::default() }),
    })
}

/// A space as it is now, or None while some of its terminals aren't listed.
/// `facts`: what is known of a block; `Some(None)` leaves the block out.
pub fn capture(model: &Model, space: &Space, home: &str, facts: &dyn Fn(&Node) -> Option<Option<PaneFacts>>) -> Option<Saved> {
    let mut tabs = Vec::new();
    let mut active = 0;
    for tab in &space.tabs {
        if let Some(root) = node(&tab.root, facts)? {
            if space.active.as_deref() == Some(&tab.id) {
                active = tabs.len();
            }
            tabs.push(SavedTab { name: tab.name.clone(), root });
        }
    }
    if tabs.is_empty() {
        return None;
    }
    Some(Saved {
        id: space.id.clone(),
        name: space.name.clone(),
        label: model.space_name(space, home),
        folder: space.folder.clone(),
        machine: space.machine.clone(),
        tabs,
        active,
        open: true,
        closed_at: 0,
    })
}

impl History {
    /// `open`: the spaces that could be captured now; `exists`: every space in
    /// the window; `loaded`: whether a machine's spaces are known. An entry
    /// whose space is gone from a loaded machine counts as closed.
    /// Returns whether anything changed.
    pub fn update(&mut self, open: Vec<Saved>, exists: impl Fn(&str) -> bool, loaded: impl Fn(Option<&str>) -> bool, now: u64) -> bool {
        let before = self.spaces.clone();
        for saved in open {
            match self.spaces.iter_mut().find(|s| s.id == saved.id) {
                Some(entry) => *entry = saved,
                None => self.spaces.push(saved),
            }
        }
        for entry in &mut self.spaces {
            if exists(&entry.id) {
                entry.open = true;
                entry.closed_at = 0;
            } else if entry.open && loaded(entry.machine.as_deref()) {
                entry.open = false;
                entry.closed_at = now;
            }
        }
        // Open ones first, then closed, newest first; keep the newest closed.
        self.spaces.sort_by_key(|s| (!s.open, u64::MAX - s.closed_at));
        let mut closed = 0;
        self.spaces.retain(|s| {
            closed += usize::from(!s.open);
            s.open || closed <= KEEP
        });
        self.spaces != before
    }

    pub fn parse(text: &str) -> History {
        serde_json::from_str(text).unwrap_or_default()
    }
}

/// The closed spaces, the last one first, as an AI reads them (`nerdlab_recent_spaces`).
pub fn closed(history: &History) -> Value {
    let mut spaces: Vec<&Saved> = history.spaces.iter().filter(|s| !s.open).collect();
    spaces.sort_by_key(|s| std::cmp::Reverse(s.closed_at));
    spaces.into_iter().map(|s| {
        let panes = s.tabs.iter().flat_map(|t| t.root.panes());
        serde_json::json!({
            "id": s.id, "name": s.label, "folder": s.folder, "machine": s.machine, "closed_at": s.closed_at,
            "tabs": s.tabs.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(),
            "conversations": panes.filter(|p| p.pane.session.is_some()).count(),
        })
    }).collect()
}

/// The session a `nerdlab.claude` label (or Claude's own session file) names.
pub fn session_of(value: &Value, key: &str) -> Option<(String, Option<String>)> {
    let id = value.get(key)?.as_str()?;
    let uuid = id.len() == 36 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    uuid.then(|| (id.to_owned(), value.get("cwd").and_then(Value::as_str).map(str::to_owned)))
}

/// Whether Claude Code still has this conversation, in `claude` (`~/.claude`).
pub fn conversation_exists(claude: &std::path::Path, session: &str) -> bool {
    let Ok(projects) = std::fs::read_dir(claude.join("projects")) else { return false };
    projects.flatten().any(|p| p.path().join(format!("{session}.jsonl")).is_file())
}

/// Whether a block is a terminal (and which), for `capture`'s callers.
pub fn terminal_of(n: &Node) -> Option<&str> {
    match n.content() {
        Some(Content::Terminal { terminal }) => Some(terminal),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Tab;
    use serde_json::json;

    fn facts(n: &Node) -> Option<Option<PaneFacts>> {
        let t = terminal_of(n)?;
        Some(Some(PaneFacts { cwd: Some(format!("/{t}")), ..Default::default() }))
    }

    fn model() -> Model {
        let mut m = Model::default();
        m.add_space("s1", "", "/a", Tab::new("t1", "", "p1", "x1"));
        m.add_space("s2", "", "/b", Tab::new("t2", "work", "p2", "x2"));
        m.split("p2", Axis::Row, "p3", "x3");
        m.split("p3", Axis::Column, "p4", "x4");
        m
    }

    fn open(m: &Model) -> Vec<Saved> {
        m.spaces.iter().filter_map(|s| capture(m, s, "/home", &facts)).collect()
    }

    fn update(h: &mut History, m: &Model, now: u64) -> bool {
        h.update(open(m), |id| m.space(id).is_some(), |_| true, now)
    }

    #[test]
    fn keeps_the_splits() {
        let m = model();
        let saved = capture(&m, m.space("s2").unwrap(), "/home", &facts).unwrap();
        let root = &saved.tabs[0].root;
        assert_eq!(root.axis(), Some(Axis::Row));
        assert_eq!(root.children.len(), 2);
        assert_eq!(root.children[1].axis(), Some(Axis::Column));
        let folders: Vec<_> = root.panes().iter().map(|p| p.pane.cwd.clone().unwrap()).collect();
        assert_eq!(folders, ["/x2", "/x3", "/x4"]);
    }

    #[test]
    fn three_unnamed_spaces_closed_are_all_kept() {
        let mut m = model();
        m.add_space("s3", "", "/c", Tab::new("t9", "", "p9", "x9"));
        let mut h = History::default();
        assert!(update(&mut h, &m, 10));
        for (now, id) in [(11, "s1"), (12, "s2"), (13, "s3")] {
            m.remove_space(id);
            update(&mut h, &m, now);
        }
        let ids: Vec<_> = h.spaces.iter().map(|s| (s.id.as_str(), s.open)).collect();
        assert_eq!(ids, [("s3", false), ("s2", false), ("s1", false)]);
        assert!(!update(&mut h, &m, 99), "nothing left to change");
    }

    #[test]
    fn a_space_not_yet_listed_keeps_what_was_known() {
        let m = model();
        let mut h = History::default();
        update(&mut h, &m, 1);
        let known = h.clone();
        // After a restart: the spaces are there, their terminals not listed yet.
        h.update(vec![], |id| m.space(id).is_some(), |_| true, 2);
        assert_eq!(h, known);
    }

    #[test]
    fn an_unloaded_machine_closes_nothing() {
        let m = model();
        let mut h = History::default();
        update(&mut h, &m, 1);
        h.update(vec![], |_| false, |_| false, 2);
        assert!(h.spaces.iter().all(|s| s.open));
        // Loaded and not there: lost (a crash, a core that forgot it).
        h.update(vec![], |_| false, |_| true, 3);
        assert!(h.spaces.iter().all(|s| !s.open && s.closed_at == 3));
    }

    #[test]
    fn keeps_the_newest_closed() {
        let mut h = History { spaces: (0..KEEP + 5).map(|i| Saved { id: format!("s{i}"), closed_at: i as u64, ..Default::default() }).collect() };
        h.update(vec![], |_| false, |_| true, 100);
        assert_eq!(h.spaces.len(), KEEP);
        assert_eq!(h.spaces[0].id, format!("s{}", KEEP + 4));
    }

    #[test]
    fn survives_a_round_trip_and_bad_files() {
        let m = model();
        let mut h = History::default();
        update(&mut h, &m, 1);
        assert_eq!(History::parse(&serde_json::to_string(&h).unwrap()), h);
        assert_eq!(History::parse("not json"), History::default());
    }

    #[test]
    fn sessions_need_a_uuid() {
        let id = "0b6f8d2e-1111-4222-8333-abcdefabcdef";
        assert_eq!(session_of(&json!({ "session": id, "cwd": "/w" }), "session"), Some((id.into(), Some("/w".into()))));
        assert_eq!(session_of(&json!({ "session": "x; rm -rf" }), "session"), None);
    }
}
