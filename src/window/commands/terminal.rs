//! The `terminals` commands of `AppWindow::dispatch` (src/window.rs), moved here as they were.

use super::super::*;

impl AppWindow {
    pub(in crate::window) fn terminal_command(&mut self, name: &str, a: &Value, _person: bool, window: &mut Window, cx: &mut Context<Self>) {
        match name {
            "terminal.open" => {
                let argv = Self::argv(a);
                let r = match Self::arg(a, "place").unwrap_or("tab") {
                    "right" => self.split(None, Axis::Row, argv, Self::owned(a, "folder"), window),
                    "down" => self.split(None, Axis::Column, argv, Self::owned(a, "folder"), window),
                    _ => {
                        let name = Self::owned(a, "name")
                            .or_else(|| argv.as_ref().and_then(|v| v.first()).map(|p| p.rsplit('/').next().unwrap_or(p).to_owned()))
                            .unwrap_or_else(|| "shell".into());
                        self.new_tab(None, &name, Self::owned(a, "folder"), argv, None, true, window)
                    }
                };
                self.answer(r);
            }
            "terminal.keep" => {
                let r = self.keep_terminal(Self::arg(a, "terminal").unwrap_or_default(), Self::arg(a, "place").unwrap_or("tab"), window, cx);
                self.answer(r);
            }
            "terminal.park" => {
                let r = self.park_terminal(Self::arg(a, "terminal").unwrap_or_default(), window, cx);
                self.answer(r);
            }
            "terminal.right_click" => {
                let to = match Self::arg(a, "to") {
                    Some("program") => "program",
                    Some("menu") => "",
                    other => return self.fail(format!("terminal.right_click to is \"program\" or \"menu\", not {other:?}")),
                };
                let t = Self::owned(a, "terminal").or_else(|| self.focused_terminal(window, cx).map(|t| t.address.clone()));
                let Some(t) = t.filter(|t| self.live.contains_key(t)) else { return self.fail("no such running terminal") };
                // Off the UI thread: a terminal on a slow machine answers late.
                let core = self.core.clone();
                let params = json!({ "terminal": t, "labels": { "herdr.right-click": to } });
                cx.background_executor()
                    .spawn(async move {
                        if let Err(e) = core.call("terminal.label", params) {
                            tracing::warn!("right-click label: {e:#}");
                        }
                    })
                    .detach();
            }
            "terminal.pin" => {
                let Some(pinned) = a.get("pinned").and_then(Value::as_bool) else { return self.fail("terminal.pin pinned is true or false") };
                let t = Self::arg(a, "terminal").unwrap_or_default().to_owned();
                if !self.live.contains_key(&t) {
                    return self.fail(format!("no running terminal {t:?}"));
                }
                let core = self.core.clone();
                let params = json!({ "terminal": t, "labels": { "herdr.pinned": if pinned { "1" } else { "" } } });
                cx.background_executor()
                    .spawn(async move {
                        if let Err(e) = core.call("terminal.label", params) {
                            tracing::warn!("pin label: {e:#}");
                        }
                    })
                    .detach();
            }
            "terminal.kill" => {
                let t = Self::arg(a, "terminal").unwrap_or_default();
                if !self.live.contains_key(t) {
                    return self.fail(format!("no running terminal {t:?}"));
                }
                self.kill_tree(t, cx);
            }
            "terminal.peek" => {
                let t = Self::arg(a, "terminal").unwrap_or_default();
                if !self.live.contains_key(t) {
                    return self.fail(format!("no running terminal {t:?}"));
                }
                self.peek_terminal(t, window, cx);
            }
            "terminal.show" => {
                let pane = Self::owned(a, "pane").or_else(|| self.model.focused_pane());
                let target = Self::arg(a, "terminal").filter(|t| self.live.contains_key(*t)).map(str::to_owned);
                if let Some(p) = pane {
                    match target {
                        // One with a pane of its own is shown there.
                        Some(t) if let Some(own) = self.model.pane_of(&t) => {
                            self.swapped.remove(&p);
                            self.model.focus_pane(&own);
                        }
                        Some(t) => {
                            self.swapped.insert(p.clone(), t);
                            self.model.focus_pane(&p);
                        }
                        None => {
                            self.swapped.remove(&p);
                        }
                    }
                    self.focused_pane = None;
                }
            }
            "terminal.send_key" => {
                let Some(keys) = Self::arg(a, "keys") else { return self.fail("terminal.send_key keys must be a string") };
                let view = match Self::arg(a, "terminal") {
                    Some(address) => self.shown_terminal_view(address, window, cx),
                    None => self.focused_terminal(window, cx).map(|t| t.view.clone()).ok_or_else(|| "no focused terminal to send a key to".into()),
                };
                if let Err(error) = view.and_then(|view| view.update(cx, |view, cx| view.send_key(keys, cx))) {
                    self.fail(error);
                }
                return;
            }
            "terminal.search" => {
                let Some(t) = self.focused_terminal(window, cx) else { return self.fail("no focused terminal to search") };
                t.view.update(cx, |view, cx| view.open_search(window, cx));
                return;
            }
            "terminal.copy" | "terminal.paste" | "terminal.paste_image" => {
                if let Some(t) = self.focused_terminal(window, cx) {
                    t.view.update(cx, |v, cx| match name {
                        "terminal.paste" => v.paste(cx),
                        "terminal.paste_image" => v.paste_image(cx),
                        // A command, not a key: copy and leave the selection.
                        _ => { let _ = v.copy(cx); }
                    });
                }
                return;
            }
            "terminal.select_all" => {
                let view = match Self::owned(a, "terminal") {
                    Some(address) => self.shown_terminal_view(&address, window, cx),
                    None => self.focused_terminal(window, cx).map(|t| t.view.clone()).ok_or_else(|| "no focused terminal to select".into()),
                };
                match view {
                    Ok(view) => view.update(cx, |view, cx| view.select_all(cx)),
                    Err(error) => self.fail(error),
                }
                return;
            }
            "terminal.select" | "terminal.adjust_selection" | "terminal.clear_selection" => {
                let view = match Self::owned(a, "terminal") {
                    Some(address) => self.shown_terminal_view(&address, window, cx),
                    None => self.focused_terminal(window, cx).map(|t| t.view.clone()).ok_or_else(|| "no focused terminal to select".into()),
                };
                let result = view.and_then(|view| view.update(cx, |view, cx| view.selection_command(name, a, cx)));
                if let Err(error) = result {
                    return self.fail(error);
                }
            }
            "terminal.scroll" => {
                if let Err(error) = self.scroll_terminal(a, window, cx) {
                    self.fail(error);
                }
            }
            other => {
                tracing::warn!("command {other:?} is listed but not handled");
                return;
            }
        }
        self.sync(window, cx);
    }
}
