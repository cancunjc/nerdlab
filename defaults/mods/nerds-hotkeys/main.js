import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, keys, appHome, readTextFile, checking, theme } from "nerdlab";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

const MONO = "JetBrains Mono"; // one family: a CSS list is no font's name

const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l + 2).right(r + 2).top(t).bottom(b).bg(c),
  div().absolute().left(l).right(r).top(t + 2).bottom(b + 2).bg(c),
];
const box = (frame, fill, shadow) => [
  ...notch(shadow, [2, 0, 2, 0]),
  ...notch(frame, [0, 2, 0, 2]),
  ...notch(fill, [2, 4, 2, 4]),
];

const HOTKEY_CATEGORIES = [
  {
    category: "Workspace Floors",
    items: [
      { action: "mod.open:nerds-switcher", name: "Floor Switcher", desc: "Open floor switcher (hold Ctrl and press P repeatedly to cycle)" },
      { action: "space.next", name: "Next Floor", desc: "Switch to next workspace floor" },
      { action: "space.prev", name: "Previous Floor", desc: "Switch to previous workspace floor" },
      { action: "space.new", name: "New Floor", desc: "Create a new workspace floor" },
      { action: "space.select:1", name: "Jump to Floor 1-9", desc: "Jump directly to floor 1-9", customKeys: ["alt-1 - alt-9"] },
      { action: "space.rename", name: "Rename Floor", desc: "Rename current workspace floor" },
    ],
  },
  {
    category: "Split Panes",
    items: [
      { action: "pane.split:right", name: "Split Right", desc: "Split active pane vertically to the right" },
      { action: "pane.split:down", name: "Split Down", desc: "Split active pane horizontally downward" },
      { action: "pane.close", name: "Close Pane", desc: "Close active workspace pane" },
      { action: "pane.zoom", name: "Toggle Zoom", desc: "Toggle maximize / restore active pane" },
      { action: "layout.switch", name: "Switch Layout", desc: "Switch active display layout" },
      { action: "pane.go:left", name: "Focus Navigation", desc: "Navigate focus between adjacent panes", customKeys: ["alt-h / j / k / l", "alt-left / right"] },
    ],
  },
  {
    category: "Tabs & Terminals",
    items: [
      { action: "tab.new", name: "New Tab", desc: "Open a new terminal tab in active pane" },
      { action: "tab.close", name: "Close Tab", desc: "Close current terminal tab" },
      { action: "tab.next", name: "Next Tab", desc: "Switch to next terminal tab" },
      { action: "tab.prev", name: "Previous Tab", desc: "Switch to previous terminal tab" },
      { action: "tab.select:1", name: "Jump to Tab 1-9", desc: "Jump directly to tab 1-9", customKeys: ["ctrl-1 - ctrl-9"] },
      { action: "tab.rename", name: "Rename Tab", desc: "Rename current terminal tab" },
      { action: "terminal.copy", name: "Copy Selection", desc: "Copy selection from terminal" },
      { action: "terminal.paste", name: "Paste", desc: "Paste clipboard text into terminal" },
      { action: "terminal.search", name: "Search Terminal", desc: "Search scrollback buffer in terminal" },
    ],
  },
  {
    category: "NerdLab",
    items: [
      { action: "nerdlab.reopen", name: "Undo Close", desc: "Bring back the last closed terminal, tab or space (kept one minute)" },
      { action: "mod.open:nerdlab-compose", name: "Compose Prompt", desc: "Write a multi-line prompt with @ files; queues it if the agent is busy" },
      { action: "nerdlab-nav.back", name: "Go Back", desc: "Back through visited tabs, with their pane and side panel" },
      { action: "nerdlab-nav.forward", name: "Go Forward", desc: "Forward through visited tabs" },
      { action: "nerdlab-usage.open", name: "Usage Panel", desc: "Open the Agent Usage panel (Claude, Codex, Antigravity)" },
      { action: "mod.open:nerdlab-goto", name: "Go to File", desc: "Find a file and open it in the Files panel" },
      { action: "mod.open:nerdlab-explain", name: "Why Did It Fail?", desc: "Ask Claude Code to explain the focused terminal's last lines" },
      { action: "agent.select", name: "Jump to Agent 1-9", desc: "Focus the Nth agent in the sidebar's order" },
    ],
  },
  {
    category: "System & Palette",
    items: [
      { action: "app.palette", name: "Command Palette", desc: "Open global command palette" },
      { action: "mod.open:nerds-music", name: "MusicBox", desc: "Turn MusicBox on or off (brings it back if hidden)", customKeys: ["ctrl-shift-m"] },
      { action: "app.settings", name: "Settings", desc: "Open application settings" },
      { action: "app.help", name: "Help", desc: "Open help and documentation" },
      { action: "layout.toggle:sidebar", name: "Toggle Sidebar", desc: "Toggle left sidebar" },
      { action: "app.zoom_in", name: "Zoom In / Out / Reset", desc: "Adjust UI zoom scale", customKeys: ["ctrl-+", "ctrl--", "ctrl-0"] },
    ],
  },
];

function formatChord(chord) {
  if (!chord) return "";
  const parts = chord.split("-");
  return parts
    .map((p, i) => {
      const raw = p.trim();
      if (!raw && i === parts.length - 1) return "-";
      if (!raw) return null;
      p = raw.toLowerCase();
      if (p === "ctrl") return "Ctrl";
      if (p === "alt") return "Alt";
      if (p === "shift") return "Shift";
      if (p === "pagedown") return "PgDn";
      if (p === "pageup") return "PgUp";
      if (p === "escape") return "Esc";
      if (p === "enter") return "Enter";
      return p.toUpperCase();
    })
    .filter(Boolean)
    .join(" + ");
}

// Bindings for an action: exact keys, or every numbered variant (`agent.select:1..9`).
function bindingsFor(action, bindingsMap) {
  const exact = bindingsMap.get(action);
  if (exact) return exact;
  const numbered = [];
  for (const [key, chords] of bindingsMap) {
    if (!key.startsWith(action + ":")) continue;
    const suffix = key.slice(action.length + 1);
    if (/^\d+$/.test(suffix)) numbered.push([Number(suffix), chords]);
  }
  if (!numbered.length) return [];
  numbered.sort((a, b) => a[0] - b[0]);
  return [...new Set(numbered.flatMap(([, chords]) => chords))];
}

function formatCustomKey(text) {
  // A hand-written list such as "alt-h / j / k / l" or a range "alt-1 - alt-9".
  if (/\s-\s/.test(text)) {
    const [from, to] = text.split(/\s-\s/);
    return `${formatChord(from)} \u2026 ${formatChord(to)}`;
  }
  if (/\s\/\s/.test(text)) return text.split(/\s\/\s/).map(formatChord).join(" / ");
  return formatChord(text);
}

function chordLabels(item, bindingsMap) {
  if (item.customKeys) return item.customKeys.map(formatCustomKey);
  const chords = bindingsFor(item.action, bindingsMap);
  if (chords.length > 2) return [`${formatChord(chords[0])} \u2026 ${formatChord(chords[chords.length - 1])}`];
  return chords.map(formatChord);
}

function coveredBy(itemList, action) {
  for (const item of itemList) {
    if (item.action === action) return true;
    // "agent.select" or a static "space.select:1" stands for the whole numbered family.
    const base = /:\d+$/.test(item.action) ? item.action.replace(/:\d+$/, "") : item.action;
    if (action.startsWith(base + ":") && /^\d+$/.test(action.slice(base.length + 1))) return true;
    // A hand-written item ("pane.go:left" with alt-h/j/k/l...) also covers its sibling actions.
    if (item.customKeys && item.action.includes(":")) {
      const family = item.action.split(":")[0];
      if (action.startsWith(family + ":")) return true;
    }
  }
  return false;
}

function allCategories(bindingsMap) {
  const staticItems = HOTKEY_CATEGORIES.flatMap((cat) => cat.items);
  const dynamic = [];

  // Everything else the person has in keys.json's global section, so no binding is invisible.
  const other = [];
  for (const [action, chords] of bindingsMap) {
    if (coveredBy(staticItems, action)) continue;
    if (coveredBy(dynamic, action)) continue;
    other.push({ action, name: action, desc: "Global key from keys.json", customChords: chords });
  }
  if (other.length) {
    dynamic.push({ category: "Other Global Keys", items: other.sort((a, b) => a.action.localeCompare(b.action)) });
  }
  return [...HOTKEY_CATEGORIES, ...dynamic];
}

export default class CompanyHotkeys extends View {
  init(_props, cx) {
    this.rawKeys = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.search = InputState.new({ placeholder: "Search shortcuts, actions or keys..." });
    this.search.on("change", (_e, cx) => cx.notify());
    if (!checking()) cx.timer.after(120, () => { try { this.search.focus(); } catch {} });

    cx.spawn(async (cx) => {
      try {
        const home = appHome();
        const raw = await readTextFile(`${home}/keys.json`).catch(() => null);
        if (raw) {
          this.rawKeys = JSON.parse(raw);
          cx.notify();
        }
      } catch {}
    });
  }

  closeModal() {
    const ov = props()?.overlay;
    if (ov) {
      closeOverlay(ov);
    } else {
      run("overlay.close");
    }
  }

  getBindingsMap() {
    const map = new Map();

    if (this.rawKeys?.global) {
      for (const [chord, act] of Object.entries(this.rawKeys.global)) {
        if (!map.has(act)) map.set(act, []);
        map.get(act).push(chord);
      }
    }

    const allKeys = keys() ?? [];
    for (const k of allKeys) {
      if (k.section === "global") {
        if (!map.has(k.action)) map.set(k.action, []);
        if (!map.get(k.action).includes(k.keys)) {
          map.get(k.action).push(k.keys);
        }
      }
    }

    return map;
  }

  render(cx) {
    const bindingsMap = this.getBindingsMap();
    const query = this.search.value().trim().toLowerCase();
    const categories = allCategories(bindingsMap);
    const visibleCategories = categories.map((cat) => ({
      ...cat,
      items: cat.items.filter((item) => {
        if (!query) return true;
        const labels = item.customChords ? item.customChords.map(formatChord) : item.customKeys ? item.customKeys.map(formatCustomKey) : bindingsFor(item.action, bindingsMap).map(formatChord);
        return `${item.name} ${item.desc} ${item.action} ${labels.join(" ")}`.toLowerCase().includes(query);
      }),
    })).filter((cat) => cat.items.length > 0);
    const total = categories.reduce((n, cat) => n + cat.items.length, 0);
    const shown = visibleCategories.reduce((n, cat) => n + cat.items.length, 0);

    return v_flex()
      .id("nerds-hotkeys")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.closeModal();
          cx.stop_propagation();
        }
      })
      .size_full()
      .min_h(0)
      .relative()
      .children(box(th().ansi0, th().chrome, th().canvas))
      .child(
        v_flex()
          .relative()
          .size_full()
          .p(12)
          .gap(8)
          .font_family(MONO)
          .text_size(12)
          .child(
            h_flex()
              .h(30)
              .px(4)
              .pb(6)
              .items_center()
              .justify_between()
              .border_b(1)
              .border_color(th().raised)
              .child(
                h_flex()
                  .gap(8)
                  .items_center()
                  .child(svg("mods/nerds-brand/keyboard.svg").size(15).text_color(th().ansi4))
                  .child(
                    div()
                      .text_size(12)
                      .font_bold()
                      .text_color(th().terminal_foreground)
                      .child("HOTKEYS REFERENCE"),
                  )
                  .child(
                    div()
                      .px(5)
                      .py(1)
                      .bg((th().ansi4 + "18"))
                      .border_1()
                      .border_color((th().ansi4 + "44"))
                      .text_size(9)
                      .font_bold()
                      .text_color(th().ansi4)
                      .child(query ? `${shown} / ${total}` : `${total} KEYS`),
                  ),
              )
              .child(
                h_flex()
                  .id("btn-esc-hotkeys")
                  .relative()
                  .h(22)
                  .px(8)
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .children(box(th().ansi0, th().raised, th().canvas))
                  .hover((s) => s.text_color("#ffffff"))
                  .on_click((_e, _cx) => this.closeModal())
                  .child(
                    div()
                      .font_family(MONO)
                      .text_size(9.5)
                      .font_bold()
                      .text_color(th().ansi15)
                      .child("ESC"),
                  ),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .px(4)
              .child(
                div()
                  .flex_1()
                  .h(26)
                  .px(8)
                  .border_1()
                  .border_color(th().raised)
                  .bg(th().canvas)
                  .child(
                    div().size_full().on_key_down((e, cx) => {
                      if (e.key === "escape") {
                        this.closeModal();
                        cx.stop_propagation();
                      }
                    }).child(
                      Input.new(this.search)
                        .h_full()
                        .text_size(11)
                        .text_color(th().terminal_foreground),
                    ),
                  ),
              ),
          )
          .child(
            v_flex()
              .id("hotkeys-scroll-area")
              .flex_1()
              .min_h(0)
              .gap(8)
              .overflow_y_scrollbar()
              .when(visibleCategories.length === 0, (el) => el.child(
                div().p(16).items_center().justify_center().text_color("#6c7086")
                  .child(`No shortcuts match "${this.search.value().trim()}".`),
              ))
              .children(
                visibleCategories.map((cat, catIdx) =>
                  v_flex()
                    .id(`hotkey-cat-${catIdx}`)
                    .p(6)
                    .gap(5)
                    .bg("#14141e")
                    .border_1()
                    .border_color(th().surface)
                    .child(
                      h_flex()
                        .px(8)
                        .py(3)
                        .bg(th().background)
                        .border_1()
                        .border_color(th().raised)
                        .items_center()
                        .child(
                          div()
                            .font_bold()
                            .font_family(MONO)
                            .text_size(10)
                            .text_color(th().ansi4)
                            .child(`-- ${cat.category.toUpperCase()} --`),
                        ),
                    )
                    .child(
                      v_flex()
                        .gap(3)
                        .children(
                          cat.items.map((item, itemIdx) => {
                            const labels = chordLabels(item, bindingsMap);

                            return h_flex()
                              .id(`hotkey-row-${catIdx}-${itemIdx}`)
                              .px(8)
                              .py(4)
                              .bg(th().chrome)
                              .border_1()
                              .border_color(th().surface)
                              .items_center()
                              .justify_between()
                              .hover((s) => s.bg("#222334").border_color("#3b3e5b"))
                              .child(
                                v_flex()
                                  .flex_1()
                                  .min_w(0)
                                  .gap(1)
                                  .child(
                                    div()
                                      .font_family(MONO)
                                      .text_size(11)
                                      .font_bold()
                                      .text_color(th().terminal_foreground)
                                      .child(item.name),
                                  )
                                  .child(
                                    div()
                                      .font_family(MONO)
                                      .text_size(9)
                                      .text_color("#6c7086")
                                      .child(item.desc),
                                  ),
                              )
                              .child(
                                h_flex()
                                  .gap(4)
                                  .items_center()
                                  .flex_wrap()
                                  .children(
                                    labels.length > 0
                                      ? labels.map((label) =>
                                          div()
                                            .px(6)
                                            .py(1.5)
                                            .bg(th().canvas)
                                            .border_1()
                                            .border_color(th().ansi0)
                                            .text_size(9)
                                            .font_bold()
                                            .font_family(MONO)
                                            .text_color(th().ansi4)
                                            .child(label),
                                        )
                                      : [
                                          div()
                                            .font_family(MONO)
                                            .text_size(11)
                                            .text_color(th().ansi8)
                                            .child("-"),
                                        ],
                                  ),
                              );
                          }),
                        ),
                    ),
                ),
              )
          )
          .child(
            h_flex()
              .h(24)
              .px(6)
              .items_center()
              .justify_between()
              .border_t(1)
              .border_color(th().raised)
              .font_family(MONO)
              .text_size(9)
              .text_color("#6c7086")
              .child("HOLD CTRL + TAP P TO CYCLE FLOORS | TYPE TO FILTER")
              .child("ESC CLOSE"),
          ),
      );
  }
}
