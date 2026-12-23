// Pixel HQ Toast Notification
// Restyled notifications with 3D notched pixel frame, monospace typography, square indicators, and pixel buttons.
// NERDLAB: every notice shows a nerd at its desk (desk.js): an agent's own (its `action.args.terminal`, as Herdr's
// "needs you" / "finished" notices carry), cheering or raising its hand; any other notice, NerdLab's mascot.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, run, theme } from "nerdlab";
import { agentAt, deskNerd } from "./desk.js";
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

// NERDLAB: the agent's mood by level (the mascot, on any other notice, has one pose).
const AGENT_MOOD = { error: "angry", warning: "angry", success: "happy", info: "happy" };

const LEVEL_CONFIG = {
  error: { badge: "ERR", get color() { return th().ansi1; }, get bg() { return th().ansi1 + "22"; }, get border() { return th().ansi1 + "66"; } },
  warning: { badge: "WARN", get color() { return th().ansi3; }, get bg() { return th().ansi3 + "22"; }, get border() { return th().ansi3 + "66"; } },
  success: { badge: "OK", get color() { return th().ansi2; }, get bg() { return th().ansi2 + "22"; }, get border() { return th().ansi2 + "66"; } },
  info: { badge: "INFO", get color() { return th().ansi4; }, get bg() { return th().ansi4 + "22"; }, get border() { return th().ansi4 + "66"; } },
};

export default class Toast extends View {
  render(cx) {
    const t = theme();
    const p = props() ?? {};
    const lvl = LEVEL_CONFIG[p.level] ?? LEVEL_CONFIG.info;
    const login = /^([a-z0-9][a-z0-9_.-]{0,31}) needs login; run hc machine login \1$/.exec(p.body ?? "");
    const command = login ? `hc machine login ${login[1]}` : null;
    const level = LEVEL_CONFIG[p.level] ? p.level : "info";
    const agent = agentAt(p.action?.args?.terminal ?? null);

    return h_flex()
      .id("nerds-toast")
      .size_full()
      .relative()
      .children(box(th().ansi0, th().chrome, th().canvas))
      .cursor_pointer()
      .hover((s) => s.opacity(0.96))
      .on_click(() => {
        if (p.action?.name) run(p.action.name, p.action.args ?? {});
        closeOverlay(p.overlay);
      })
      .child(
        h_flex()
          .relative()
          .size_full()
          .pl(8)
          .pr(12)
          .py(3)
          .gap(8)
          .items_center()
          .child(deskNerd(agent, AGENT_MOOD[level], 34, t))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .overflow_hidden()
              .gap(1)
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(
                    p.icon
                      ? image(p.icon).w(14).h(14).flex_none()
                      : h_flex()
                          .gap(5)
                          .items_center()
                          .flex_none()
                          .child(div().size(6).bg(lvl.color))
                          .child(
                            div()
                              .px(4)
                              .py(1)
                              .bg(lvl.bg)
                              .border_1()
                              .border_color(lvl.border)
                              .font_family(MONO)
                              .font_bold()
                              .text_size(8.5)
                              .text_color(lvl.color)
                              .child(lvl.badge),
                          ),
                  )
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .font_bold()
                      .font_family(MONO)
                      .text_size(11.5)
                      .text_color(lvl.color)
                      .child(login ? `${login[1]} NEEDS LOGIN` : p.title ?? ""),
                  ),
              )
              .when(!login && Boolean(p.body), (el) =>
                el.child(
                  div()
                    .truncate()
                    .font_family(MONO)
                    .text_size(10)
                    .text_color(th().ansi15)
                    .child(p.body ?? ""),
                ),
              )
              .when(Boolean(login), (el) =>
                el.child(
                  h_flex()
                    .gap(8)
                    .items_center()
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .tooltip(command)
                        .font_family(MONO)
                        .text_size(10)
                        .text_color(th().ansi15)
                        .child(command),
                    )
                    .child(
                      h_flex()
                        .id("toast-login-copy")
                        .relative()
                        .h(22)
                        .px(6)
                        .items_center()
                        .children(box(th().ansi0, th().raised, th().canvas))
                        .cursor_pointer()
                        .hover((s) => s.text_color("#ffffff"))
                        .on_click((_e, cx) => {
                          cx.stop_propagation();
                          cx.write_to_clipboard(command);
                          this.copied = true;
                          cx.notify();
                        })
                        .child(
                          div()
                            .font_family(MONO)
                            .font_bold()
                            .text_size(9)
                            .text_color(this.copied ? th().ansi2 : th().ansi4)
                            .child(this.copied ? "COPIED" : "COPY"),
                        ),
                    ),
                ),
              ),
          ),
      );
  }
}
