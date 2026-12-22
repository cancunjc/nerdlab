//! Recent spaces in the window (`AppWindow`): keeps `recent-spaces.json` up to
//! date (`recent`) and brings a closed space back (`nerdlab.restore_space`).
//! A child module of window.rs, declared there with `#[path]` (`NERDLAB:`).

use super::AppWindow;
use crate::layout::{Content, Node};
use crate::nerdlab::recent::{self, History, PaneFacts, SavedNode};
use gpui::{Context, Window};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// How often the open spaces are looked at.
const EVERY: Duration = Duration::from_secs(2);
const SLEEP_RECORDS: &str = "nerdlab.sleep.records";

/// The file as last read or written.
struct Store {
    path: PathBuf,
    history: History,
    at: Option<Instant>,
}

static STORE: Mutex<Option<Store>> = Mutex::new(None);

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn claude_home() -> PathBuf {
    crate::mods::home().join(".claude")
}

fn label<'a>(record: &'a Value, name: &str) -> Option<&'a str> {
    record.get("labels").and_then(|l| l.get(name)).and_then(Value::as_str).filter(|s| !s.is_empty())
}

fn foreground_argv(record: &Value) -> Vec<String> {
    record["foreground"]["argv"].as_array().into_iter().flatten().filter_map(|a| a.as_str().map(str::to_owned)).collect()
}

/// Claude Code: the native exe, or node running its package.
fn is_claude(record: &Value) -> bool {
    let name = record["foreground"]["name"].as_str().unwrap_or_default();
    name.eq_ignore_ascii_case("claude") || name.eq_ignore_ascii_case("claude.exe")
        || foreground_argv(record).iter().any(|a| a.replace('\\', "/").contains("/@anthropic-ai/claude-code/"))
}

/// The conversation of a terminal, and the folder it runs from: Claude's own
/// file for the running process, else NerdLab's label (which outlives a crash).
fn conversation(record: &Value, local: bool) -> Option<(String, Option<String>)> {
    if local && is_claude(record)
        && let Some(pid) = record["foreground"]["pid"].as_u64()
        && let Ok(text) = std::fs::read_to_string(claude_home().join("sessions").join(format!("{pid}.json")))
        && let Ok(value) = serde_json::from_str::<Value>(&text)
        && value["pid"].as_u64() == Some(pid)
        && let Some(found) = recent::session_of(&value, "sessionId")
    {
        return Some(found);
    }
    let value: Value = serde_json::from_str(label(record, "nerdlab.claude")?).ok()?;
    recent::session_of(&value, "session")
}

fn sleep_records() -> Vec<Value> {
    crate::mods::shared(SLEEP_RECORDS).and_then(|v| v.as_array().cloned()).unwrap_or_default()
}

impl AppWindow {
    fn pane_facts(&self, block: &Node) -> Option<Option<PaneFacts>> {
        let Some(address) = recent::terminal_of(block) else {
            // The placeholder of a sleeping agent stands for its conversation.
            let asleep = matches!(block.content(), Some(Content::Mod { name, .. }) if name == "nerdlab-sleep");
            let record = asleep.then(|| sleep_records().into_iter().find(|r| r["placeholder"].as_str() == Some(&block.id))).flatten();
            return Some(record.filter(|r| r["provider"].as_str() != Some("opencode")).map(|r| {
                let folder = r["folder"].as_str().map(str::to_owned);
                PaneFacts { cwd: folder.clone(), session: r["session"].as_str().map(str::to_owned), session_cwd: folder, command: None }
            }));
        };
        let record = self.live.get(address)?;
        let cwd = self.cwds.get(address).cloned()
            .or_else(|| record["foreground"]["cwd"].as_str().or_else(|| record["cwd"].as_str()).map(str::to_owned))
            .filter(|c| !c.is_empty());
        let (session, session_cwd) = match conversation(record, !address.contains('/')) {
            Some((session, folder)) => (Some(session), folder.or_else(|| cwd.clone())),
            None => (None, None),
        };
        let argv = foreground_argv(record);
        let command = (session.is_none() && !argv.is_empty() && crate::programs::of(None, &argv)["shell"] != json!(true))
            .then(|| argv.join(" ").chars().take(200).collect());
        Some(Some(PaneFacts { cwd, session, session_cwd, command }))
    }

    /// Writes what the open spaces are now, and marks the ones that are gone.
    /// At most every `EVERY` unless `force`.
    pub(super) fn nerdlab_remember(&mut self, force: bool) {
        let path = crate::mods::app_dir().join(recent::FILE);
        let mut store = STORE.lock().unwrap();
        if store.as_ref().is_none_or(|s| s.path != path) {
            let history = std::fs::read_to_string(&path).map(|t| History::parse(&t)).unwrap_or_default();
            *store = Some(Store { path, history, at: None });
        }
        let store = store.as_mut().unwrap();
        if !force && store.at.is_some_and(|at| at.elapsed() < EVERY) {
            return;
        }
        store.at = Some(Instant::now());
        let home = super::home();
        let open = self.model.spaces.iter()
            .filter_map(|s| recent::capture(&self.model, s, &home, &|n| self.pane_facts(n)))
            .collect();
        let loaded = |m: Option<&str>| self.documents.get(m.unwrap_or("")).is_some_and(|s| s.document.is_some());
        if store.history.update(open, |id| self.model.space(id).is_some(), loaded, now()) {
            let text = serde_json::to_string_pretty(&store.history).unwrap_or_default() + "\n";
            if let Err(e) = crate::persist::write_atomic(&store.path, &text) {
                tracing::warn!("cannot write {}: {e}", store.path.display());
            }
        }
    }

    /// Brings a closed space back: its tabs and splits, each terminal in its
    /// folder, Claude Code resumed where it was. Other programs are named in a
    /// notice and not started.
    pub(super) fn nerdlab_restore(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) -> Result<Value, String> {
        self.nerdlab_remember(true);
        let saved = STORE.lock().unwrap().as_ref()
            .and_then(|s| s.history.spaces.iter().find(|s| s.id == id && !s.open).cloned())
            .ok_or_else(|| format!("no closed space {id:?} in Recent spaces"))?;
        let machine = saved.machine.clone();
        self.require_document(machine.as_deref())?;
        let mut restore = Restore { machine: machine.clone(), folder: saved.folder.clone(), notes: Vec::new(), woken: Vec::new() };
        let mut space = String::new();
        let mut tabs = Vec::new();
        for tab in &saved.tabs {
            let first = tab.root.panes()[0];
            let (folder, argv) = self.launch(&mut restore, &first.pane, cx);
            let made = if space.is_empty() {
                let made = self.new_space(&saved.name, folder, Some(&tab.name), argv, None, machine.clone(), true, window)?;
                space = made["space"].as_str().unwrap_or_default().to_owned();
                made
            } else {
                self.new_tab(Some(space.clone()), &tab.name, folder, argv, None, false, window)?
            };
            let tab_id = made["tab"].as_str().unwrap_or_default().to_owned();
            let pane = self.model.tab(&tab_id).and_then(|t| t.root.panes().first().map(|n| n.id.clone())).ok_or("the new tab has no pane")?;
            self.build(&mut restore, &tab.root, pane, window, cx);
            if let Some(t) = self.model.tab_mut(&tab_id) {
                sizes(&tab.root, &mut t.root);
                if let Some(first) = t.root.panes().first().map(|n| n.id.clone()) {
                    t.focused = Some(first);
                }
            }
            tabs.push(tab_id);
        }
        if let Some(active) = tabs.get(saved.active) {
            self.model.select_tab(active);
        }
        // Woken here: they're no longer asleep.
        if !restore.woken.is_empty() {
            let records: Vec<Value> = sleep_records().into_iter()
                .filter(|r| !r["session"].as_str().is_some_and(|s| restore.woken.iter().any(|w| w == s)))
                .collect();
            crate::mods::set_shared(SLEEP_RECORDS.into(), json!(records));
        }
        // It's open again, under new ids.
        if let Some(store) = STORE.lock().unwrap().as_mut() {
            store.history.spaces.retain(|s| s.id != saved.id);
        }
        self.sync(window, cx);
        self.nerdlab_remember(true);
        self.flush_documents(false, window, cx);
        if !restore.notes.is_empty() {
            let spec = json!({ "kind": "toast", "notification": { "title": format!("{} is back", saved.label),
                "body": restore.notes.join("\n"), "level": "warning", "timeout": 20000 } });
            self.open_overlay(crate::mods::new_overlay_id(), spec, window, cx);
        }
        Ok(json!({ "space": space, "notes": restore.notes }))
    }

    /// Splits `pane` as `node` was split; its first leaf is already there.
    fn build(&mut self, restore: &mut Restore, node: &SavedNode, pane: String, window: &mut Window, cx: &mut Context<Self>) {
        let Some(axis) = node.axis() else { return };
        let mut targets = vec![pane];
        for child in node.children.iter().skip(1) {
            let (folder, argv) = self.launch(restore, &child.panes()[0].pane, cx);
            let argv = Self::agent_argv(argv, None, restore.machine.as_deref());
            match self.split(targets.last().cloned(), axis, argv, folder, window) {
                Ok(made) => targets.push(made["pane"].as_str().unwrap_or_default().to_owned()),
                Err(e) => {
                    restore.notes.push(format!("A pane couldn't be opened: {e}"));
                    break;
                }
            }
        }
        for (child, target) in node.children.iter().zip(targets) {
            self.build(restore, child, target, window, cx);
        }
    }

    /// The folder and program of one saved pane.
    fn launch(&mut self, restore: &mut Restore, pane: &PaneFacts, cx: &mut Context<Self>) -> (Option<String>, Option<Vec<String>>) {
        let local = restore.machine.is_none();
        let mut argv = None;
        let mut wanted = pane.cwd.clone();
        if let Some(command) = &pane.command {
            restore.notes.push(format!("Not started again: {command}"));
        }
        if let Some(session) = &pane.session {
            let resume_in = pane.session_cwd.clone().or_else(|| pane.cwd.clone());
            // Terminals running it, and closed ones still labelled with it (a shell
            // the core brought back): those would offer to resume it a second time.
            let holders: Vec<(String, bool)> = self.live.iter()
                .filter_map(|(a, r)| {
                    let parked = label(r, "herdr.space").is_none() && label(r, "nerdlab.closed").is_some();
                    let labelled = || label(r, "nerdlab.claude").is_some_and(|l| l.contains(session.as_str()));
                    (conversation_running(r, session) || parked && labelled()).then(|| (a.clone(), parked))
                })
                .collect();
            if holders.iter().any(|(_, parked)| !parked) {
                restore.notes.push("A conversation is already open in another terminal: not opened twice.".into());
            } else if local && !recent::conversation_exists(&claude_home(), session) {
                restore.notes.push(format!("Claude no longer has the conversation {session}."));
            } else if local && resume_in.as_deref().is_some_and(|f| !std::path::Path::new(f).is_dir()) {
                restore.notes.push(format!("Its folder is gone, so Claude wasn't resumed there: claude --resume {session}"));
            } else {
                // One closed a moment ago (undo close) still runs it: end it first.
                for (address, _) in holders {
                    self.kill_tree(&address, cx);
                }
                let run = crate::programs::startable().into_iter()
                    .find(|p| p["key"] == json!("claude"))
                    .and_then(|p| serde_json::from_value::<Vec<String>>(p["run"].clone()).ok())
                    .unwrap_or_else(|| vec!["claude".into()]);
                argv = Some(run.into_iter().chain(["--resume".into(), session.clone()]).collect());
                restore.woken.push(session.clone());
                wanted = resume_in;
            }
        }
        let folder = match wanted {
            Some(f) if !local || std::path::Path::new(&f).is_dir() => Some(f),
            other => {
                if let Some(gone) = other {
                    restore.notes.push(format!("Folder no longer exists: {gone}"));
                }
                [restore.folder.clone(), super::home()].into_iter()
                    .find(|f| !local || std::path::Path::new(f).is_dir())
                    .filter(|f| !f.is_empty())
            }
        };
        (folder, argv)
    }
}

struct Restore {
    machine: Option<String>,
    folder: String,
    notes: Vec<String>,
    /// Conversations resumed.
    woken: Vec<String>,
}

/// Whether a terminal is running this conversation: it says so, and it's still
/// the process it said it about (not the bare shell a crash brought back).
fn conversation_running(record: &Value, session: &str) -> bool {
    let Some(value) = label(record, "nerdlab.claude").and_then(|l| serde_json::from_str::<Value>(l).ok()) else {
        return is_claude(record) && conversation(record, true).is_some_and(|(s, _)| s == session);
    };
    let same_process = is_claude(record) || value["root"].as_u64().is_some() && value["root"].as_u64() == record["pid"].as_u64();
    same_process && conversation(record, true).is_some_and(|(s, _)| s == session)
}

/// Copies the saved sizes onto the rebuilt tree, which has the same shape.
fn sizes(saved: &SavedNode, built: &mut Node) {
    if built.axis().is_some() && built.children().len() == 1 {
        if let Some(only) = built.children_mut().and_then(|c| c.first_mut()) {
            sizes(saved, only);
        }
        return;
    }
    if saved.axis() != built.axis() || saved.children.len() != built.children().len() {
        return;
    }
    for (s, b) in saved.children.iter().zip(built.children_mut().into_iter().flatten()) {
        b.size = s.size;
        sizes(s, b);
    }
}
