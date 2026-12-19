// NerdLab: Go to file (idea from herdr-mIDE, #40). Ctrl+Alt+P, Ctrl+P in the
// Files panel's tree, or the palette: type part of a name, ↑/↓ to choose, Enter
// opens it in the Files panel (nerdlab-files picks it up from shared state, like a
// Ctrl+click on a path in a terminal). The files are those of the Files panel's
// folder: git's (tracked and untracked, without the ignored ones), or the first
// levels of the folder when it isn't a repository.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, spaces, panes, focused, exec, run, setShared, layout, checking, window, settings } from "nerdlab";

const SHOWN = 60;

// Where the Files panel looks (as nerdlab-files' location()).
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

const has = (node, id) => node?.id === id || (node?.children ?? []).some((c) => has(c, id));

// How well `path` matches the typed letters, in order: higher is better, -1 is no match.
// Letters that follow each other, start a word, or fall in the file's name count more.
function score(path, query) {
  const lower = path.toLowerCase(), name = lower.lastIndexOf("/") + 1;
  let at = 0, last = -2, total = 0;
  for (const ch of query) {
    const i = lower.indexOf(ch, at);
    if (i < 0) return -1;
    total += i === last + 1 ? 5 : 1;
    if (i >= name) total += 2;
    if (i === 0 || "/_-. ".includes(lower[i - 1])) total += 3;
    last = i; at = i + 1;
  }
  if (lower.slice(name).includes(query)) total += 20;
  return total - path.length / 100;
}

export default class GoTo extends View {
  init(_props, cx) {
    const { cwd, on } = location();
    this.cwd = cwd; this.on = on;
    this.files = null; this.at = 0; this.error = null;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Go to file: type part of its name" });
    this.input.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.open(this.matches()[this.at], cx));
    this.input.focus();
    cx.timer.after(60, () => this.input.focus());
    if (cwd && !checking()) cx.spawn(async (cx) => { await this.load(); cx.notify(); });
  }

  async load() {
    const at = { cwd: this.cwd, on: this.on, timeout: 20000 };
    try {
      let r = await exec("git", ["--no-optional-locks", "ls-files", "-z", "-co", "--exclude-standard"], at);
      let list;
      if (r.code === 0) {
        // Deleted files are still in git's index: not something to open.
        const gone = await exec("git", ["--no-optional-locks", "ls-files", "-z", "-d"], at);
        const deleted = new Set(gone.code === 0 ? gone.stdout.split("\0") : []);
        list = r.stdout.split("\0").filter((p) => !deleted.has(p));
      } else {
        const windows = !this.on && window()?.platform === "windows" && !settings()?.wsl;
        r = windows
          ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
            "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Get-ChildItem -Recurse -File -Name -Depth 5 -ErrorAction SilentlyContinue | Select-Object -First 20000"], at)
          : await exec("sh", ["-c", "find . -maxdepth 6 -type f -not -path '*/.git/*' -not -path '*/node_modules/*' | sed 's|^\\./||' | head -20000"], at);
        list = r.stdout.split(/\r?\n/);
      }
      this.files = list.map((s) => s.trim().replace(/\\/g, "/")).filter(Boolean).slice(0, 50000);
    } catch (e) {
      this.files = [];
      this.error = `Could not list files: ${e.message ?? e}`;
    }
  }

  matches() {
    if (!this.files) return [];
    const query = this.input.value().trim().toLowerCase().replace(/\\/g, "/").replace(/\s+/g, "");
    if (!query) return this.files.slice(0, SHOWN);
    const scored = [];
    for (const path of this.files) {
      const s = score(path, query);
      if (s >= 0) scored.push([s, path]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, SHOWN).map((s) => s[1]);
  }

  // Shows the file in the Files panel, as a terminal link does (nerdlab-files/link.js).
  open(path, _cx) {
    if (!path || !this.cwd) return;
    const sep = /^([A-Za-z]:|\\\\)/.test(this.cwd) ? "\\" : "/";
    const abs = this.cwd.replace(/[\\/]+$/, "") + sep + (sep === "\\" ? path.replace(/\//g, "\\") : path);
    setShared("nerdlab-files.open", { path: abs, line: null, column: null, at: Date.now() });
    if (has(layout(), "panel-body") && has(layout(), "files")) {
      run("layout.select", { stack: "panel-body", child: "files" });
      run("layout.show", { id: "panel" });
    }
    closeOverlay(props().overlay);
  }

  key(e, cx) {
    const count = Math.min(SHOWN, this.matches().length);
    if (e.key === "escape") return closeOverlay(props().overlay);
    if (e.key === "down" && count) this.at = (this.at + 1) % count;
    else if (e.key === "up" && count) this.at = (this.at + count - 1) % count;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    const t = theme(), shown = this.matches();
    const name = (p) => p.split("/").pop(), folder = (p) => p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
    return v_flex().id("nerdlab-goto").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(10).gap(8).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent).bg(t.background).text_size(13))
      .child(v_flex().id("pg-list").flex_1().min_h(0).overflow_y_scrollbar().gap(1)
        .when(!shown.length, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim)
          .child(this.error ?? (!this.cwd ? "No folder" : this.files ? "No file matches" : "Listing files…"))))
        .children(shown.map((path, i) => h_flex().id(`pg-${i}`).h(28).flex_none().px(8).gap(8).items_center().rounded(6).cursor_pointer()
          .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.open(path, cx))
          .child(div().flex_none().max_w("60%").truncate().child(name(path)))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(folder(path))))))
      .child(div().text_size(11).text_color(t.dim).child("↑↓ choose · ↵ open in Files · esc close"));
  }
}
