// HerdrProMax: a tab's color (idea from MahzzTerm), chosen from the tab's
// right-click menu (props { tab }). Kept by tab id in shared
// "promax.tab.colors"; the tab bar (sheet-tabs/promax.js) draws it.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, theme, shared, setShared, spaces } from "herdr";

const TAB_COLORS = "promax.tab.colors";
// The same theme colors as the spaces' colors.
const PALETTE = [["ansi6", "Cyan"], ["ansi3", "Yellow"], ["ansi4", "Blue"], ["ansi5", "Magenta"], ["ansi2", "Green"], ["ansi1", "Red"]];

export default class TabColor extends View {
  init(_props, cx) {
    this.at = Math.max(0, PALETTE.findIndex(([token]) => token === shared(TAB_COLORS)?.[props()?.tab]));
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  choose(token) {
    const id = props()?.tab;
    const live = new Set(spaces().flatMap((s) => s.tabs.map((tab) => tab.id)));
    // Closed tabs' colors go.
    const colors = Object.fromEntries(Object.entries(shared(TAB_COLORS) ?? {}).filter(([tab]) => live.has(tab) && tab !== id));
    if (token) colors[id] = token;
    setShared(TAB_COLORS, colors);
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme(), current = shared(TAB_COLORS)?.[props()?.tab];
    const count = PALETTE.length + 1;
    return v_flex().id("promax-tab-color").track_focus(this.handle).w_full().p(8).gap(6).bg(t.popover).text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "left" || e.key === "right") this.at = (this.at + (e.key === "right" ? 1 : count - 1)) % count;
        else if (e.key === "enter") this.choose(PALETTE[this.at]?.[0] ?? null);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(div().px(2).text_color(t.muted).child("Tab color"))
      .child(h_flex().gap(3).items_center()
        .children(PALETTE.map(([token, name], i) => h_flex().id(`tc-${token}`).size(28).flex_none().items_center().justify_center().rounded(5)
          .tooltip(name).cursor_pointer().hover((s) => s.bg(t.hover)).when(i === this.at, (el) => el.bg(t.selected))
          .on_click(() => this.choose(token))
          .child(h_flex().size(16).items_center().justify_center().rounded(4).bg(t[token])
            .when(token === current, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(11).text_color(t.chrome))))))
        .child(h_flex().id("tc-none").size(28).flex_none().items_center().justify_center().rounded(5)
          .tooltip("No color").cursor_pointer().hover((s) => s.bg(t.hover)).when(this.at === PALETTE.length, (el) => el.bg(t.selected))
          .on_click(() => this.choose(null))
          .child(svg("mods/workspace-chrome/x.svg").size(13).text_color(t.dim))));
  }
}
