// NerdLab's start splash: the mascot waving, the name and the version, over the window for a moment when the app
// opens. A size-0 block in the layouts (nerds.json, and main.json through nerdlab/layout/generate.py) opens it once per
// run; the palette's "Show the NerdLab splash" opens it again (it then stays until a click or Esc).
// Skipped on the very first run, where the welcome greets instead.

import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, openOverlay, closeOverlay, shared, theme, checking } from "nerdlab";

const SELF = "nerdlab-splash";
const ORANGE = "#E86A24";
const SHOW_MS = 3000;
const FADE_MS = 320;
// 660×857 picture.
const MASCOT_H = 270, MASCOT_W = Math.round(MASCOT_H * 660 / 857);

const version = () => {
  const v = shared("nerdlab.updater")?.current;
  return v && v !== "0.0.0" ? `v${v}` : null;
};

export default class Splash extends View {
  init(_props, cx) {
    if (checking()) return;
    this.overlay = props()?.overlay ?? null;
    if (!this.overlay) {
      // The layout's copy: open the splash once per run. globalThis outlives layout switches and reloads,
      // which start this copy again.
      if (globalThis.nerdlabSplashShown || !shared("frame.welcomed")) return;
      globalThis.nerdlabSplashShown = true;
      openOverlay({ mod: SELF, kind: "dialog", frame: "none", width: 400, height: 470, props: { auto: true } });
      return;
    }
    this.shown = false;
    this.handle = cx.focus_handle();
    cx.timer.after(30, (cx) => { this.shown = true; this.handle.focus(); cx.notify(); });
    if (props()?.auto) cx.timer.after(SHOW_MS, (cx) => this.close(cx));
  }

  close(cx) {
    if (this.closing) return;
    this.closing = true;
    this.shown = false;
    cx.notify();
    cx.timer.after(FADE_MS, () => closeOverlay(this.overlay));
  }

  render(cx) {
    if (!this.overlay) return div();
    const t = theme();
    const v = version();
    return v_flex().id(SELF).track_focus(this.handle).size_full().items_center().justify_center().gap(6)
      .rounded(20).border_1().border_color(ORANGE + "55").bg(t.chrome ?? "#181825").shadow_lg()
      .cursor_pointer()
      .opacity(this.shown ? 1 : 0).transition("opacity", { duration: FADE_MS, easing: "ease-out" })
      .on_click((_e, cx) => this.close(cx))
      .on_key_down((e, cx) => { if (e.key === "escape" || e.key === "enter" || e.key === "space") { this.close(cx); cx.stop_propagation(); } })
      .child(div().relative().w(MASCOT_W).h(MASCOT_H + 8)
        .child(div().absolute().left(0).top(4).loop("top", { from: 6, to: 0, period: 1800, easing: "ease-in-out" })
          .child(image("icons/nerdlab-mascot.png").w(MASCOT_W).h(MASCOT_H))))
      .child(h_flex().items_center().text_size(38).font_bold()
        .child(div().text_color(t.foreground ?? "#cdd6f4").child("Nerd"))
        .child(div().text_color(ORANGE).child("Lab")))
      .child(div().text_size(13).text_color(t.muted ?? "#a6adc8").child("Your terminals and AI agents, in one place."))
      .when(Boolean(v), (el) => el.child(div().mt(4).text_size(11).text_color(t.dim ?? "#7f849c").child(v)));
  }
}
