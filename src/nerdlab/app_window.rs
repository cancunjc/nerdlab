//! NerdLab's additions to the window (`AppWindow`). A child module of
//! window.rs (declared there with `#[path]`, `NERDLAB:`), so it can use the
//! window's private state without widening upstream code.
//!
//! - Undo close (idea from Warp): closing panes, tabs or spaces parks their
//!   terminals for a minute instead of ending them. `nerdlab.reopen` brings back
//!   the last batch, each terminal in its old tab, or together in a new one.
//! - Each tick: keeps Windows awake while an agent works (`nerdlab::awake`) and
//!   ends parked terminals whose minute is over.

use super::{AppWindow, TerminalChange};
use gpui::{Context, Window};
use serde_json::{Value, json};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// How long a closed terminal can still be brought back.
const GRACE: Duration = Duration::from_secs(60);
/// The label that marks a parked terminal, with when it was closed (Unix seconds).
/// It survives an app restart, so the next start still ends it on time.
const LABEL: &str = "nerdlab.closed";
/// How many closes `nerdlab.reopen` remembers.
const KEEP: usize = 10;

/// One close (a pane, a tab, a space): its terminals, each with the model ids
/// of the space and tab it was in.
struct Closed {
    terminals: Vec<(String, Option<String>, Option<String>)>,
}

static CLOSED: Mutex<Vec<Closed>> = Mutex::new(Vec::new());

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn label<'a>(record: &'a Value, name: &str) -> Option<&'a str> {
    record.get("labels").and_then(|l| l.get(name)).and_then(Value::as_str).filter(|s| !s.is_empty())
}

/// When a parked terminal was closed (Unix seconds): it carries `LABEL` and
/// is in no space any more. None for any other terminal.
fn parked_since(record: &Value) -> Option<u64> {
    let stamp = label(record, LABEL)?;
    if label(record, "herdr.space").is_some() {
        return None;
    }
    // A stamp that isn't a number still marks it parked; it ends at once.
    Some(stamp.parse().unwrap_or(0))
}

/// A parked terminal whose minute is over at `now`.
fn expired(record: &Value, now: u64) -> bool {
    parked_since(record).is_some_and(|t| t <= now.saturating_sub(GRACE.as_secs()))
}

/// Adds a close to the stack, forgetting the oldest beyond `KEEP`.
fn remember(stack: &mut Vec<Closed>, closed: Closed) {
    stack.push(closed);
    let extra = stack.len().saturating_sub(KEEP);
    stack.drain(..extra);
}

impl AppWindow {
    /// Called from `close_terminals` with the terminals a close is about to
    /// end: parks the running ones and returns the rest to end now.
    pub(super) fn nerdlab_stash(&mut self, addresses: Vec<String>, cx: &mut Context<Self>) -> Vec<String> {
        let (park, end): (Vec<String>, Vec<String>) = addresses.into_iter()
            .partition(|a| self.live.contains_key(a) && !self.changing_terminals.contains(a));
        if park.is_empty() {
            return end;
        }
        let closed = Closed {
            terminals: park.iter().map(|a| {
                let machine = a.split_once('/').map(|(m, _)| m);
                let record = &self.live[a];
                let id = |name: &str| label(record, name).map(|id| crate::mirror::qualify(id, machine));
                (a.clone(), id("herdr.space"), id("herdr.tab"))
            }).collect(),
        };
        remember(&mut CLOSED.lock().unwrap(), closed);
        let stamp = now().to_string();
        for address in park {
            // Off the tab first, or the window would adopt it straight back.
            self.changing_terminals.insert(address.clone());
            let core = self.core.clone();
            let addr = address.clone();
            let labels = json!({ "herdr.space": "", "herdr.tab": "", LABEL: stamp });
            let job = cx.background_executor().spawn(async move {
                core.call("terminal.label", json!({ "terminal": addr, "labels": labels }))?;
                core.call("terminal.keep", json!({ "terminal": addr, "keep": false }))
            });
            cx.spawn(async move |this, cx| {
                let result = job.await;
                let _ = this.update(cx, |this, cx| {
                    this.changing_terminals.remove(&address);
                    if let Err(e) = result {
                        tracing::warn!("nerdlab: could not park {address} for undo close, ending it: {e:#}");
                        this.kill_tree(&address, cx);
                    }
                });
            }).detach();
        }
        end
    }

    /// Every tick: awake while an agent works; end parked terminals past their minute.
    pub(super) fn nerdlab_tick(&mut self, cx: &mut Context<Self>) {
        crate::nerdlab::awake::set(self.live.values().any(|r| r.get("status").and_then(Value::as_str) == Some("working")));
        self.nerdlab_remember(false);
        let now = now();
        let over: Vec<String> = self.live.iter()
            .filter(|(a, r)| {
                expired(r, now)
                    && self.model.pane_of(a).is_none()
                    && !self.changing_terminals.contains(*a)
                    && !self.closing_terminals.contains_key(*a)
            })
            .map(|(a, _)| a.clone())
            .collect();
        for address in over {
            self.kill_tree(&address, cx);
        }
    }

    /// The Windows notification for an agent that finished or needs you while
    /// the window isn't in front (`nerdlab::notify`): its space, the terminal's
    /// whole title, and its nerd at its desk as the Nerds office draws it (the
    /// character the office gave that pane, the desk in the space's color).
    pub(super) fn nerdlab_alert(&self, addr: &str, alert: crate::model::Alert, who: &str, window: &Window, cx: &mut Context<Self>) {
        use crate::nerdlab::desk_art::{self, Pose};
        if self.window_active {
            return;
        }
        // A sub-agent lives where its top agent does.
        let home = self.root_agent(addr);
        let pane = self.model.pane_of(&home);
        let at = pane.as_deref().and_then(|p| Some((self.model.space_of(p)?, self.model.tab_of(p)?)));
        let space = at.map(|(p, _)| self.model.space_name(p, &super::home()));
        let tab = at.map(|(_, c)| c.name.clone()).filter(|n| !n.trim().is_empty());
        let terminal = pane.as_ref().and_then(|p| self.terms.get(p)).map(|t| t.view.read(cx).title.clone())
            .or_else(|| self.live.get(&home).and_then(|r| r.get("title")).and_then(Value::as_str).map(str::to_owned))
            .map(|t| t.trim().to_owned())
            .filter(|t| !t.is_empty());
        let pose = if alert == crate::model::Alert::Blocked { Pose::Blocked } else { Pose::Done };
        // The office's character for this pane; in the Nerds layouts (Paper Agents, Superheroes, Kawaii pets), the one it would give it.
        let shared = |key: &str| crate::mods::shared(key).unwrap_or(Value::Null);
        let cast = pane.as_deref().and_then(|p| shared("nerds.cast")[p]["id"].as_str().map(str::to_owned))
            .or_else(|| matches!(shared("layout").as_str(), Some("nerds" | "superheroes" | "kawaii")).then(|| desk_art::hash_pick(pane.as_deref().unwrap_or(&home)).to_owned()));
        let art = cast.and_then(|id| {
            let color = at.and_then(|(p, _)| shared("space.colors")[p.id.as_str()].as_str().map(str::to_owned));
            let program = self.model.agents.get(addr).and_then(|a| a.app.clone()).unwrap_or_else(|| who.to_owned());
            let card = space.as_deref().unwrap_or(who);
            let desk = if shared("layout").as_str() == Some("kawaii") { desk_art::pastel_desk_color(color.as_deref()) } else { desk_art::desk_color(color.as_deref()) };
            desk_art::svg(&id, pose, &desk, desk_art::logo_color(&program), card, crate::nerdlab::notify::ART_PX)
        });
        let notice = crate::nerdlab::notify::Notice { pose, who: who.to_owned(), space, tab, terminal, art };
        crate::nerdlab::notify::alert(notice, window, cx.svg_renderer());
    }

    /// NerdLab's own commands (`nerdlab::commands`), before Herdr's.
    pub(super) fn nerdlab_run(&mut self, name: &str, args: &Value, window: &mut Window, cx: &mut Context<Self>) -> Option<Value> {
        match name {
            "nerdlab.restore_space" => {
                let Some(id) = args.get("id").and_then(Value::as_str) else { return Some(json!({ "error": "nerdlab.restore_space needs id" })) };
                Some(self.nerdlab_restore(id, window, cx).unwrap_or_else(|e| json!({ "error": e })))
            }
            "nerdlab.reopen" => Some(self.nerdlab_reopen(window, cx).map_or_else(|e| json!({ "error": e }), |n| json!({ "reopened": n }))),
            _ => None,
        }
    }

    /// Brings back the last close whose terminals are still parked.
    fn nerdlab_reopen(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Result<usize, String> {
        let parked = |this: &Self, a: &str| {
            this.live.get(a).is_some_and(|r| parked_since(r).is_some())
                && this.model.pane_of(a).is_none()
                && !this.changing_terminals.contains(a)
                && !this.closing_terminals.contains_key(a)
        };
        let closed = loop {
            let Some(mut closed) = CLOSED.lock().unwrap().pop() else {
                let spec = json!({ "kind": "toast", "notification": { "title": "Nothing to reopen", "body": "Closed terminals can be reopened for a minute.", "level": "info" } });
                self.open_overlay(crate::mods::new_overlay_id(), spec, window, cx);
                return Ok(0);
            };
            closed.terminals.retain(|(a, _, _)| parked(self, a));
            if !closed.terminals.is_empty() {
                break closed;
            }
        };
        // One new tab per old tab that is gone; terminals of a tab still open go back into it.
        let mut tabs: Vec<(Option<String>, String)> = Vec::new();
        let mut reopened = 0;
        for (address, space, tab) in closed.terminals {
            let machine = address.split_once('/').map(|(m, _)| m.to_owned());
            let space = space.filter(|s| self.model.space(s).is_some())
                .or_else(|| self.model.active_space().filter(|s| s.machine == machine).map(|s| s.id.clone()))
                .or_else(|| self.model.spaces.iter().find(|s| s.machine == machine).map(|s| s.id.clone()));
            let Some(space) = space else {
                tracing::warn!("nerdlab: no space on {machine:?} to reopen {address} in");
                continue;
            };
            self.require_document(machine.as_deref())?;
            let tab = match tab.clone().filter(|t| self.model.space_of(t).is_some_and(|s| s.id == space)) {
                Some(open) => open,
                None => match tabs.iter().find(|(old, _)| *old == tab) {
                    Some((_, new)) => new.clone(),
                    None => {
                        let new = self.model.fresh_id_on("tb", machine.as_deref());
                        tabs.push((tab, new.clone()));
                        new
                    }
                },
            };
            let pane = self.model.fresh_id_on("p", machine.as_deref());
            // A new tab stays unnamed, as Herdr's are: it shows its place, or the agent in it.
            self.start_terminal_change(address, TerminalChange::Keep { space, tab, pane, name: String::new(), target: None, axis: crate::layout::Axis::Row }, window, cx);
            reopened += 1;
        }
        Ok(reopened)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(labels: Value) -> Value {
        json!({ "labels": labels })
    }

    #[test]
    fn parked_only_without_a_space() {
        assert_eq!(parked_since(&record(json!({ LABEL: "100", "herdr.space": "" }))), Some(100));
        assert_eq!(parked_since(&record(json!({ LABEL: "100" }))), Some(100));
        // Brought back: the space label is set again.
        assert_eq!(parked_since(&record(json!({ LABEL: "100", "herdr.space": "s1" }))), None);
        assert_eq!(parked_since(&record(json!({ "herdr.space": "" }))), None);
        assert_eq!(parked_since(&record(json!({ LABEL: "" }))), None);
        assert_eq!(parked_since(&json!({})), None);
    }

    #[test]
    fn expires_after_the_grace_minute() {
        let parked = record(json!({ LABEL: "1000" }));
        assert!(!expired(&parked, 1000));
        assert!(!expired(&parked, 1000 + GRACE.as_secs() - 1));
        assert!(expired(&parked, 1000 + GRACE.as_secs()));
        // A broken stamp ends at once; a terminal in a space never does.
        assert!(expired(&record(json!({ LABEL: "soon" })), 1));
        assert!(!expired(&record(json!({ LABEL: "0", "herdr.space": "s1" })), u64::MAX));
        // A clock before the stamp (it went back) doesn't end it early.
        assert!(!expired(&parked, 10));
    }

    #[test]
    fn remembers_the_last_closes() {
        let mut stack = Vec::new();
        for i in 0..KEEP + 3 {
            remember(&mut stack, Closed { terminals: vec![(format!("t{i}"), None, None)] });
        }
        assert_eq!(stack.len(), KEEP);
        assert_eq!(stack.first().unwrap().terminals[0].0, "t3");
        assert_eq!(stack.last().unwrap().terminals[0].0, format!("t{}", KEEP + 2));
    }
}
