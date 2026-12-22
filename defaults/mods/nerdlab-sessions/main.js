// NerdLab: recent spaces. The app writes every space to recent-spaces.json while
// it's open (tabs, splits, folders, Claude Code conversations); the closed ones
// are listed here and a click brings one back (nerdlab.restore_space).
// Spaces closed before that file existed are still read from view.json
// ("recent": [{ name, folder }]): those open empty.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, appHome, readTextFile, checking } from "nerdlab";

const ROW = 48;
const MAX_ROWS = 7;

const folderName = (path) => String(path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";
const same = (a, b) => String(a ?? "").replace(/[\\/]+$/, "").toLowerCase() === String(b ?? "").replace(/[\\/]+$/, "").toLowerCase();
const title = (r) => String(r?.label || r?.name || "").trim() || folderName(r?.folder) || "~";
const panesOf = (node) => (node?.axis ? (node.children ?? []).flatMap(panesOf) : node ? [node] : []);
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const ago = (seconds) => {
  const s = Math.max(0, Date.now() / 1000 - seconds);
  return s < 90 ? "just now" : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`;
};

// What a saved space holds: "2 tabs · 3 panes · 2 Claude · 5m ago".
function summary(r) {
  const panes = (r.tabs ?? []).flatMap((t) => panesOf(t.root));
  const claude = panes.filter((p) => p.session).length;
  return [count((r.tabs ?? []).length, "tab"), count(panes.length, "pane"), claude ? `${claude} Claude` : null,
    r.machine, ago(r.closed_at ?? 0)].filter(Boolean).join(" · ");
}
// The folders and the commands that won't be started again, for the tooltip.
function detail(r) {
  const panes = (r.tabs ?? []).flatMap((t) => panesOf(t.root));
  const folders = [...new Set(panes.map((p) => p.cwd).filter(Boolean))];
  const commands = panes.map((p) => p.command).filter(Boolean).map((c) => `not restarted: ${c}`);
  return [...(folders.length ? folders : [r.folder]), ...commands].filter(Boolean).join("\n");
}

const parse = (text) => { try { return text ? JSON.parse(text) : null; } catch { return null; } };

export function entries(history, view) {
  const saved = (history?.spaces ?? []).filter((s) => s && typeof s.id === "string");
  const closed = saved.filter((s) => !s.open).sort((a, b) => (b.closed_at ?? 0) - (a.closed_at ?? 0));
  const old = (view?.recent ?? []).filter((r) => r && typeof r.folder === "string"
    && !saved.some((s) => (s.name ?? "") === (r.name ?? "") && same(s.folder, r.folder)));
  return [...closed, ...old];
}

export default class RecentSpaces extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.list = null;
    if (checking()) { this.list = []; return; }
    cx.spawn(async (cx) => {
      const read = (name) => readTextFile(`${appHome()}/${name}`).then(parse).catch(() => null);
      this.list = entries(await read("recent-spaces.json"), await read("view.json"));
      cx.notify();
    });
  }

  close() { closeOverlay(props()?.overlay); }

  open(r) {
    this.close();
    if (r.id) return void run("nerdlab.restore_space", { id: r.id });
    const name = String(r?.name ?? "").trim();
    run("space.new", { ...(name ? { name } : {}), folder: r.folder });
  }

  row(r, i, t) {
    return h_flex().id(`recent-space-${i}`).h(ROW).flex_none().gap(8).items_center().px(8).rounded(6)
      .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(r.id ? detail(r) : r.folder)
      .on_click(() => this.open(r))
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(t.muted))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(12.5).text_color(t.foreground).child(title(r)))
        .child(div().truncate().text_size(11).text_color(t.dim).child(r.id ? summary(r) : r.folder)));
  }

  render() {
    const t = theme();
    const list = this.list;
    return v_flex().id("recent-spaces").w_full().min_h(0).p(5).bg(t.popover).text_size(13).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      .child(div().px(8).pt(2).pb(5).flex_none().text_size(11).font_semibold().text_color(t.muted).child("Recent spaces"))
      .when(list === null, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("Loading...")))
      .when(Array.isArray(list) && list.length === 0, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("No closed spaces yet. Spaces save themselves.")))
      .when(Array.isArray(list) && list.length > 0, (el) => el.child(
        v_flex().id("recent-spaces-list").min_h(0).h(ROW * Math.min(MAX_ROWS, list.length))
          .overflow_y_scrollbar().mode("hover")
          .children(list.slice(0, 20).map((r, i) => this.row(r, i, t)))));
  }
}
