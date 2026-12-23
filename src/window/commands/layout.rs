//! The `layout` commands of `AppWindow::dispatch` (src/window.rs), moved here as they were.

use super::super::*;

impl AppWindow {
    pub(in crate::window) fn layout_command(&mut self, name: &str, a: &Value, _person: bool, window: &mut Window, cx: &mut Context<Self>) {
        match name {
            "layout.switch" => {
                self.switch_layout(Self::arg(a, "name"), window, cx);
                return;
            }
            "layout.clone" => {
                self.save();
                let name = Self::owned(a, "name").unwrap_or_else(|| self.layout_name.clone());
                let home = mods::app_dir();
                let to = match clone_destination(&home, &name, Self::owned(a, "as"), &self.person.layouts) {
                    Ok(to) => to,
                    Err(e) => return self.fail(format!("cannot clone layout: {e}")),
                };
                let had_choices = self.person.layouts[&name].as_object().is_some_and(|saved| !saved.is_empty());
                let warning = match clone_layout(&home, &name, &to) {
                    Ok(warning) => warning,
                    Err(e) => return self.fail(format!("cannot clone layout: {e}")),
                };
                self.watched.settings = None;
                self.reload_config(window, cx);
                if warning.is_some() && let Some(layouts) = self.person.layouts.as_object_mut() {
                    layouts.remove(&to);
                }
                self.switch_layout(Some(&to), window, cx);
                if let Some(warning) = warning && warning.has_choices.unwrap_or(had_choices) {
                    tracing::warn!("cannot copy layout options from {name} to {to}: {}", warning.error);
                    self.layout_notice("Layout options weren’t copied", "The duplicate starts with default options because settings.json could not be used.", window, cx);
                }
                return;
            }
            "mod.clone" => {
                let name = Self::arg(a, "name").unwrap_or_default();
                let to = Self::owned(a, "as").unwrap_or_else(|| format!("{name}-copy"));
                if let Err(e) = mods::clone_mod(name, &to) {
                    return self.fail(format!("cannot clone mod: {e}"));
                }
                self.sync_folders(window, cx);
            }
            "layout.set" if shipped_layouts().contains(&self.layout_name.as_str()) => {
                let n = match serde_json::from_value::<Node>(a.get("layout").cloned().unwrap_or_default()) {
                    Ok(n) => n,
                    Err(e) => return self.fail(format!("layout: {e}")),
                };
                if layout_sync::without_clicks(&self.chrome, &n) != self.chrome {
                    return self.fail("Only supported click/look fields can change on NerdLab's own layouts: clone one for other changes");
                }
                let mut state = layout_sync::State::between(&self.file_chrome, &n);
                if n.look.theme == self.chrome.look.theme {
                    state.theme = self.picked_theme.clone();
                }
                self.reset_divider_interaction();
                *self.chrome_mut() = self.file_chrome.clone();
                state.apply(self.chrome_mut());
                self.picked_theme = state.theme;
                self.apply_look(window, cx);
            }
            // A deliberate edit: the file becomes this tree, clicks start over.
            "layout.set" => match serde_json::from_value::<Node>(a.get("layout").cloned().unwrap_or_default()) {
                Ok(mut n) => {
                    fill_ids(&mut n, &mut self.model);
                    let text = layout_sync::text_of(&n);
                    if !write_atomic(&layout_path(&self.layout_name), &text) {
                        return self.fail(format!("cannot write layouts/{}.json", self.layout_name));
                    }
                    if text != self.written_layout {
                        self.failed_link_enrollments.clear();
                    }
                    self.written_layout = text;
                    self.layout_file_ok = true;
                    self.reset_divider_interaction();
                    self.report_skipped_layout_options(&n);
                    self.file_chrome = n.clone();
                    *self.chrome_mut() = n;
                    self.picked_theme = None;
                    self.write_state(&layout_sync::State::default());
                    self.apply_look(window, cx);
                }
                Err(e) => return self.fail(format!("layout: {e}")),
            },
            "layout.toggle" | "layout.show" | "layout.hide" => {
                let id = Self::arg(a, "id").unwrap_or_default();
                if let Some(mod_name) = self.option_projection.as_ref().and_then(|p| p.missing_mod(id)) {
                    return self.fail(format!("{id:?} needs the mod {mod_name}"));
                }
                if self.option_binds(id, "hidden") {
                    return self.fail(format!("{id:?} visibility is set by a layout option in Settings → Look"));
                }
                let Some(n) = self.chrome_mut().find_mut(id) else { return self.fail(format!("no node {id:?} in the shown layout")) };
                let was = n.hidden;
                n.hidden = match name {
                    "layout.toggle" => !n.hidden,
                    "layout.show" => false,
                    _ => true,
                };
                // NERDLAB: the side panel slides.
                if let Some(opening) = (was != n.hidden).then_some(!n.hidden)
                    && id == slide::PANEL
                {
                    self.slide_panel(opening, cx);
                }
            }
            "layout.resize" => {
                let id = Self::arg(a, "id").unwrap_or_default();
                if self.option_binds(id, "size") {
                    return self.fail(format!("{id:?} size is set by a layout option in Settings → Look"));
                }
                let Some(n) = self.find_node_mut(id) else { return self.fail(format!("no node {id:?}")) };
                if let Some(px) = a.get("px").and_then(Value::as_f64) {
                    n.size = Some(Span::Px { px: px as f32 });
                } else if let Some(w) = a.get("weight").and_then(Value::as_f64) {
                    n.size = Some(Span::Weight { weight: w as f32 });
                }
            }
            "layout.reset" => {
                let name = Self::owned(a, "name").unwrap_or_else(|| self.layout_name.clone());
                let Some((_, text)) = LAYOUTS.iter().find(|(n, _)| *n == name) else {
                    return self.fail(format!("{name:?} isn't a layout NerdLab ships"));
                };
                // Theirs is kept under a name nothing else has (never over an older one).
                if layout_path(&name).exists() {
                    if let Err(e) = std::fs::rename(layout_path(&name), aside(&layout_path(&name), "old")) {
                        return self.fail(format!("cannot set layouts/{name}.json aside: {e}"));
                    }
                }
                if !write_atomic(&layout_path(&name), text) {
                    return self.fail(format!("cannot write layouts/{name}.json"));
                }
                let _ = std::fs::remove_file(state_path(&name));
                if name == self.layout_name {
                    self.load_layout(&name);
                    self.apply_look(window, cx);
                }
            }
            "layout.select" => {
                let (s, ch) = (Self::arg(a, "stack").unwrap_or_default(), Self::arg(a, "child").unwrap_or_default());
                if !self.chrome_mut().select(s, ch) {
                    return self.fail(format!("no stack {s:?} with a child {ch:?}"));
                }
            }
            "mod.open" => {
                let name = Self::arg(a, "name").unwrap_or_default();
                let Some(f) = self.view_mod(name) else { return self.fail(format!("no mod folder {name:?}")) };
                let mut spec = mod_overlay(&f.dir);
                spec["mod"] = json!(name);
                // One popup per mod: running mod.open again toggles it, like app.settings.
                let id = format!("mod-{name}");
                if self.overlays.iter().any(|o| o.id == id) {
                    self.close_overlay(&id, window, cx);
                } else {
                    self.open_overlay(id, spec, window, cx);
                }
            }
            "overlay.close" => {
                let id = Self::owned(a, "id").or_else(|| self.overlays.iter().rev().find(|o| o.kind.modal_keys()).map(|o| o.id.clone()));
                if let Some(id) = id {
                    // NERDLAB: naming it is a decision; the top one (Esc) may have work under way.
                    if Self::arg(a, "id").is_some() { self.close_overlay(&id, window, cx) } else { self.dismiss_overlay(&id, window, cx) }
                }
                return;
            }
            // NERDLAB: closing it would stop its mod's work half-way.
            "overlay.busy" => {
                if let Some(o) = self.overlays.iter_mut().find(|o| Some(o.id.as_str()) == Self::arg(a, "id")) {
                    o.busy = a.get("busy").and_then(Value::as_bool).unwrap_or(true);
                }
                return;
            }
            other => {
                tracing::warn!("command {other:?} is listed but not handled");
                return;
            }
        }
        self.sync(window, cx);
    }
}
