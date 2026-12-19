// NerdLab: recent sessions (closed spaces), read from the app's view.json
// ("recent": [{ name, folder }], most recent first). A click opens a fresh
// space with that name and folder; terminals are not restored.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme, appHome, readTextFile, checking } from "nerdlab";

const ROW = 44;
const MAX_ROWS = 6;

const folderName = (path) => String(path ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";
const title = (r) => String(r?.name ?? "").trim() || folderName(r?.folder) || "~";

export default class RecentSessions extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.recent = null;
    if (checking()) { this.recent = []; return; }
    cx.spawn(async (cx) => {
      let list = [];
      try {
        const text = await readTextFile(`${appHome()}/view.json`);
        const parsed = text ? JSON.parse(text) : null;
        if (Array.isArray(parsed?.recent)) {
          list = parsed.recent.filter((r) => r && typeof r.folder === "string");
        }
      } catch {}
      this.recent = list;
      cx.notify();
    });
  }

  close() { closeOverlay(props()?.overlay); }

  open(r) {
    const name = String(r?.name ?? "").trim();
    this.close();
    run("space.new", { ...(name ? { name } : {}), folder: r.folder });
  }

  row(r, i, t) {
    return h_flex().id(`recent-session-${i}`).h(ROW).flex_none().gap(8).items_center().px(8).rounded(6)
      .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(r.folder)
      .on_click(() => this.open(r))
      .child(svg("mods/workspace-chrome/folder.svg").size(14).flex_none().text_color(t.muted))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(12.5).text_color(t.foreground).child(title(r)))
        .child(div().truncate().text_size(11).text_color(t.dim).child(r.folder)));
  }

  render() {
    const t = theme();
    const list = this.recent;
    return v_flex().id("recent-sessions").w_full().min_h(0).p(5).bg(t.popover).text_size(13).text_color(t.foreground)
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      .child(div().px(8).pt(2).pb(5).flex_none().text_size(11).font_semibold().text_color(t.muted).child("Recent sessions"))
      .when(list === null, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("Loading...")))
      .when(Array.isArray(list) && list.length === 0, (el) => el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("No recent sessions.")))
      .when(Array.isArray(list) && list.length > 0, (el) => el.child(
        v_flex().id("recent-sessions-list").min_h(0).h(ROW * Math.min(MAX_ROWS, list.length))
          .overflow_y_scrollbar().mode("hover")
          .children(list.slice(0, 20).map((r, i) => this.row(r, i, t)))));
  }
}
