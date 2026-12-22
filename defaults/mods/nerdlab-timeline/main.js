// NerdLab: Timeline of a Claude Code conversation. Every message the person sent
// and what came after it: how long it took, which files changed and which
// commands ran. A click brings that point into view in the terminal (ideas from
// herdr-over9k and herdr-prompt-jump; written anew).
//
// A window opened from the pane header's button or the palette, props
// { terminal } (none: the focused one). The conversation is read a chunk at a
// time and then only what's added, while the window is open.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, terminals, panes, agents, focused, terminalRows, window, checking } from "nerdlab";
import { sessionOf } from "./session.js";
import { transcriptPath, follower, catchUp } from "./follow.js";
import { keyOf, refusal, page, findRow } from "./jump.js";

const MONO = "JetBrains Mono";
const EVERY = 2000, PAGE = 80;
// What was read stays while the app runs: opening again reads only what's new.
const bus = globalThis[Symbol.for("nerdlab.timeline")] ??= new Map(); // path -> follower

export const duration = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
const clock = (at) => {
  const d = new Date(at), two = (n) => String(n).padStart(2, "0");
  const day = d.toDateString() === new Date().toDateString() ? "" : `${d.getMonth() + 1}/${d.getDate()} `;
  return `${day}${two(d.getHours())}:${two(d.getMinutes())}`;
};
const baseName = (path) => String(path).split(/[\\/]/).pop();
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// Faint text is left out on the input line: Claude's suggestion isn't a draft.
const rowText = (row) => {
  const said = row.cells.map((c) => c.text || " ").join("").replace(/\s+$/, "");
  return /^\s*[❯>]/.test(said) ? row.cells.map((c) => (c.dim ? " " : c.text || " ")).join("").replace(/\s+$/, "") : said;
};

export default class Timeline extends View {
  init(_props, cx) {
    this.address = String(props()?.terminal ?? focused()?.terminal ?? "");
    this.follower = null;
    this.why = "Looking for the conversation…";
    this.note = null;
    this.open = new Set();
    this.shown = PAGE;
    if (checking()) return;
    cx.spawn(async (cx) => { await this.refresh(cx); cx.notify(); });
    cx.timer.every(EVERY, (cx) => {
      if (window()?.visible === false) return;
      cx.spawn(async (cx) => { if (await this.refresh(cx)) cx.notify(); });
    });
  }

  // Returns whether what's shown changed.
  async refresh(cx) {
    if (this.refreshing) return false;
    this.refreshing = true;
    const was = this.why;
    let changed = false;
    try {
      const found = await sessionOf(terminals().find((t) => t.address === this.address));
      const path = found && (await transcriptPath(found.session));
      if (!path) {
        this.follower = null;
        this.why = found ? "Claude hasn't written this conversation yet." : "No Claude Code conversation in this terminal.";
      } else {
        this.why = null;
        if (this.follower?.path !== path) {
          if (!bus.has(path)) bus.set(path, follower(path));
          this.follower = bus.get(path);
          changed = true;
        }
        if (await catchUp(this.follower, () => cx.notify())) changed = true;
      }
    } catch (e) { this.why = String(e?.message ?? e); }
    this.refreshing = false;
    // A turn in progress: its duration ticks.
    const last = this.follower?.state.prompts.at(-1);
    return changed || was !== this.why || Boolean(last && !last.done && this.status() === "working");
  }

  status() { return agents().find((a) => a.address === this.address)?.status ?? null; }

  say(text, cx) { this.note = text; cx.notify(); }

  jump(prompt, cx) {
    if (this.jumping) return;
    this.jumping = true;
    this.say("Looking for it…", cx);
    cx.spawn(async (cx) => {
      try { this.note = await this.goTo(prompt, cx); }
      catch (e) { this.note = String(e?.message ?? e); }
      this.jumping = false;
      cx.notify();
    });
  }

  // Returns what to tell the person, or null when it's on screen.
  async goTo(prompt, cx) {
    if (prompt.compacted) return "That message is from before a compaction: Claude no longer draws it.";
    const address = this.address;
    const pane = () => panes().find((p) => p.terminal === address);
    if (!pane()) return "That terminal has no pane to show it in.";
    run("pane.focus", { pane: pane().pane });
    await cx.sleep(150);
    const rows = (from, n) => terminalRows(address, from, n)?.rows.map(rowText);
    const total = () => terminalRows(address, 0, 1)?.total ?? 0;
    const screen = () => rows(Math.max(0, total() - 128), 128);
    if (!screen()) return "The terminal isn't on screen.";
    const onScreen = this.follower.state.prompts.filter((p) => !p.compacted);
    const cols = terminalRows(address, 0, 1).rows[0]?.cells.length ?? 80;
    const messages = onScreen.map((p) => ({ key: keyOf(p.text, cols) }));
    const index = onScreen.indexOf(prompt);
    const scroll = pane().scroll;
    if (scroll) {
      // The terminal keeps the history: find the row and scroll to it.
      const all = [];
      for (let from = 0, end = total(); from < end; from += 128) all.push(...(rows(from, Math.min(128, end - from)) ?? []));
      const at = findRow(all, messages, index);
      if (at < 0) return "Couldn't find it in the terminal's history.";
      run("terminal.scroll", { terminal: address, to: "bottom" });
      const up = Math.max(0, all.length - scroll.len - at);
      if (up) run("terminal.scroll", { terminal: address, lines: -up });
      return null;
    }
    const why = refusal(screen(), this.status());
    if (why) return why;
    const io = {
      screen: async () => screen() ?? [],
      press: async (keys) => {
        // A dialog can open meanwhile: never type into one.
        if (this.status() === "blocked") throw new Error("Claude asked something: stopped.");
        run("terminal.send_key", { terminal: address, keys });
      },
      sleep: (ms) => cx.sleep(ms),
    };
    return (await page(io, messages, index)) ? null : "Couldn't find it on screen (long pasted text shows differently there).";
  }

  card(t, p, last, working) {
    const open = this.open.has(p.id);
    const running = p === last && !p.done && working;
    const took = running ? Date.now() - p.at : p.end - p.at;
    const chip = (text, color) => div().flex_none().px(5).rounded(4).bg(color + "22").text_size(10).text_color(color).child(text);
    const files = open ? p.files : p.files.slice(0, 3);
    const commands = open ? p.commands : p.commands.slice(0, 2);
    const hidden = p.files.length - files.length + (p.commands.length - commands.length);
    return v_flex().id(`tl-${p.id}`).flex_none().p(9).gap(4).rounded(7).bg(t.background).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.jump(p, cx))
      .child(h_flex().gap(6).items_center().text_size(10.5).text_color(t.dim)
        .child(div().flex_none().child(clock(p.at)))
        .child(div().flex_none().text_color(running ? t.working : t.dim).child(running ? `working ${duration(took)}` : duration(took)))
        .when(Boolean(p.from), (el) => el.child(chip(`from ${p.from}`, t.ansi4)))
        .when(p.interrupted, (el) => el.child(chip("interrupted", t.blocked)))
        .when(p.compacted, (el) => el.child(chip("before compaction", t.dim)))
        .when(p.agents > 0, (el) => el.child(chip(count(p.agents, "sub-agent"), t.ansi5))))
      .child(div().max_h(open ? 220 : 36).overflow_hidden().whitespace_normal().text_size(12.5).text_color(t.foreground).child(open ? p.text.slice(0, 900) : p.text.slice(0, 200)))
      .when(p.files.length > 0, (el) => el
        .child(div().text_size(11).text_color(t.done).child(`${count(p.files.length, "file")} changed`))
        .children(files.map((f) => div().truncate().pl(8).font_family(MONO).text_size(10.5).text_color(t.muted).child(open ? f : baseName(f)))))
      .when(p.commands.length > 0, (el) => el
        .child(div().text_size(11).text_color(t.ansi3).child(`${count(p.commands.length, "command")} run`))
        .children(commands.map((c) => div().truncate().pl(8).font_family(MONO).text_size(10.5).text_color(t.muted).child(`$ ${c.split("\n")[0].slice(0, 200)}`))))
      .when(open || hidden > 0, (el) => el.child(h_flex().child(div().id(`tl-more-${p.id}`).text_size(11).text_color(t.accent).cursor_pointer()
        .on_click((_e, cx) => { cx.stop_propagation(); if (open) this.open.delete(p.id); else this.open.add(p.id); cx.notify(); })
        .child(open ? "Show less" : `Show ${hidden} more`))));
  }

  render(cx) {
    const t = theme();
    const prompts = this.follower?.state.prompts ?? [];
    const last = prompts.at(-1), working = this.status() === "working";
    const list = prompts.slice(-this.shown).reverse();
    return v_flex().id("nerdlab-timeline").size_full().p(10).gap(8).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child(prompts.length ? `Timeline · ${count(prompts.length, "message")}` : "Timeline"))
        .child(div().id("tl-close").size(22).flex().items_center().justify_center().rounded(5).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.raised)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => closeOverlay(props().overlay)).child("✕")))
      .when(Boolean(this.note), (el) => el.child(div().whitespace_normal().text_size(11.5).text_color(t.ansi3).child(this.note)))
      .when(Boolean(this.why), (el) => el.child(div().whitespace_normal().text_color(t.dim).child(this.why)))
      .when(!this.why && !prompts.length, (el) => el.child(div().text_color(t.dim).child("No messages yet.")))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("tl-list").size_full().gap(6).overflow_y_scroll()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .children(list.map((p) => this.card(t, p, last, working)))
          .when(prompts.length > list.length, (el) => el.child(div().id("tl-older").flex_none().p(8).text_size(11.5).text_color(t.accent).cursor_pointer()
            .on_click((_e, cx) => { this.shown += PAGE; cx.notify(); }).child(`Show older (${prompts.length - list.length})`))))
        .child(Scrollbar.vertical("tl-list").absolute().inset_0()));
  }
}
