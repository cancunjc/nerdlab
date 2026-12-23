// NerdLab: Agent map (idea from herdr-agent-flow; written anew). A live tree of
// who works with whom in a space: each agent, the ones it started (`hc run`),
// its Claude Code sub-agents, their models, their task, the messages between
// them and what came back. It reads only while it's open, and only what's new.
//
// A window from the desk's and the pane's right-click menus, props { terminal }.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, agents, focused, readTextFile, window, checking } from "nerdlab";
import { readdir } from "fs/promises";
import { sessionOf, looksClaude } from "./session.js";
import { transcriptPath, follower, catchUp } from "./follow.js";
import { build } from "./graph.js";

const EVERY = 2000, CARD = 262;
const bus = globalThis[Symbol.for("nerdlab.flow")] ??= new Map(); // path -> follower

const short = (model) => String(model ?? "").replace(/^claude-/, "").replace(/-\d{8}$/, "");

export default class Flow extends View {
  init(_props, cx) {
    this.address = String(props()?.terminal ?? focused()?.terminal ?? "");
    this.sessions = new Map(); // address -> { state, metas, at }
    this.open = new Set();
    this.seen = "";
    if (checking()) return;
    // The space it was opened from, kept: the terminal it was opened on may close.
    const pane = panes().find((p) => p.terminal === this.address);
    this.space = spaces().find((s) => s.tabs?.some((t) => t.id === pane?.tab))?.id ?? spaces().find((s) => s.active)?.id;
    cx.spawn(async (cx) => { await this.refresh(cx); cx.notify(); });
    cx.timer.every(EVERY, (cx) => {
      if (window()?.visible === false) return;
      cx.spawn(async (cx) => { if (await this.refresh(cx)) cx.notify(); });
    });
  }

  async refresh(cx) {
    if (this.refreshing) return false;
    this.refreshing = true;
    let changed = false;
    try {
      const members = this.tree().flatMap(function all(n) { return n.kind === "terminal" ? [n, ...n.children.flatMap(all)] : []; });
      for (const node of members) {
        const term = terminals().find((t) => t.address === node.address);
        if (!looksClaude(term, agents().find((a) => a.address === node.address))) continue;
        const found = await sessionOf(term);
        const path = found && (await transcriptPath(found.session));
        if (!path) continue;
        if (!bus.has(path)) bus.set(path, follower(path));
        const f = bus.get(path);
        if (await catchUp(f)) changed = true;
        const metas = await this.metas(path);
        const key = JSON.stringify(metas.map((m) => [m.agentId, m.finished]));
        const was = this.sessions.get(node.address);
        if (was?.path !== path || was.key !== key) changed = true;
        this.sessions.set(node.address, { path, state: f.state, metas, key });
      }
      if (this.error) { this.error = null; changed = true; }
    } catch (e) { this.error = String(e?.message ?? e); changed = true; }
    this.refreshing = false;
    return changed;
  }

  // What Claude Code notes of each sub-agent: `<session>/subagents/agent-<id>.meta.json`.
  async metas(path) {
    const dir = `${path.replace(/\.jsonl$/, "")}/subagents`;
    const names = (await readdir(dir).catch(() => [])).map((e) => e.name ?? e).filter((n) => n.endsWith(".meta.json"));
    this.metaCache ??= new Map(); // path -> meta, once finished
    const out = [];
    for (const name of names) {
      const at = `${dir}/${name}`;
      let meta = this.metaCache.get(at);
      if (!meta) {
        try { meta = JSON.parse(await readTextFile(at)); } catch { continue; }
        meta.agentId = name.slice("agent-".length, -".meta.json".length);
        if (meta.finished) this.metaCache.set(at, meta);
      }
      out.push(meta);
    }
    return out;
  }

  tree() { return build({ space: this.space, agents: agents(), terminals: terminals(), sessions: this.sessions }); }

  card(t, n) {
    const open = this.open.has(n.id);
    const color = { working: t.working, blocked: t.blocked, done: t.done, running: t.working, failed: t.blocked }[n.status] ?? t.dim;
    const word = { blocked: "needs you", running: "working" }[n.status] ?? n.status;
    const line = (label, text, tint) => div().max_h(open ? 160 : 36).overflow_hidden().whitespace_normal().text_size(11).text_color(tint ?? t.muted).child(`${label} ${text}`);
    return v_flex().id(`flow-${n.id}`).flex_none().w(CARD).p(8).gap(3).rounded(8).bg(t.background)
      .border_1().border_color(n.status === "working" || n.status === "running" ? color : t.border).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (open) this.open.delete(n.id); else this.open.add(n.id); cx.notify(); })
      .child(h_flex().gap(6).items_center()
        .child(div().flex_none().size(7).rounded(4).bg(color))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(n.name))
        .child(div().flex_none().text_size(10).text_color(color).child(word)))
      .child(div().truncate().text_size(10.5).text_color(t.dim)
        .child([n.kind === "sub" ? `sub-agent · ${n.type}` : n.type, short(n.model) || "model unknown", n.kind === "terminal" ? n.address : null].filter(Boolean).join(" · ")))
      .when(Boolean(n.task), (el) => el.child(line(n.kind === "sub" ? "Task:" : "Last message:", n.task)))
      .when(Boolean(n.received || n.sent), (el) => el.child(div().text_size(10.5).text_color(t.ansi4)
        .child([n.received ? `↓ ${n.received} received` : null, n.sent ? `↑ ${n.sent} sent back` : null].filter(Boolean).join(" · "))))
      .when(Boolean(open && n.lastReceived), (el) => el.child(line("↓", n.lastReceived)))
      .when(Boolean(n.lastSent), (el) => el.child(line(n.kind === "sub" ? "↓" : "↑", n.lastSent)))
      .when(Boolean(n.result), (el) => el.child(line("Came back:", n.result, t.done)))
      .when(n.guess, (el) => el.child(div().text_size(10).text_color(t.ansi3).child(n.kind === "sub" ? "guess: the conversation doesn't say who started it" : "guess: only their messages link them")))
      .when(n.earlier > 0, (el) => el.child(div().text_size(10).text_color(t.dim).child(`${n.earlier} earlier finished sub-agents not shown`)))
      .when(open && n.kind === "terminal", (el) => el.child(h_flex().justify_end().child(div().id(`flow-go-${n.id}`).text_size(11).text_color(t.accent)
        .on_click((_e, cx) => { cx.stop_propagation(); run("agent.focus", { terminal: n.address }); }).child("Go to this agent"))));
  }

  // A node with its children to the right, joined by lines.
  branch(t, n) {
    return h_flex().flex_none().items_start()
      .child(this.card(t, n))
      .when(n.children.length > 0, (el) => el
        .child(div().flex_none().w(14).h(1).mt(20).bg(t.border))
        .child(v_flex().flex_none().children(n.children.map((child, i) => h_flex().flex_none().items_start().relative().pb(8)
          .child(div().absolute().left(0).top(0).w(1).bg(t.border).when(i < n.children.length - 1, (l) => l.bottom(0)).when(i === n.children.length - 1, (l) => l.h(21)))
          .child(div().flex_none().w(14).h(1).mt(20).bg(child.guess ? t.ansi3 : t.border))
          .child(this.branch(t, child))))));
  }

  render(cx) {
    const t = theme();
    const roots = checking() ? [] : this.tree();
    const space = spaces().find((s) => s.id === this.space);
    return v_flex().id("nerdlab-flow").size_full().p(10).gap(8).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().truncate().font_semibold().child(`Agent map · ${space?.name ?? "space"}`))
        .child(div().id("flow-close").size(22).flex().items_center().justify_center().rounded(5).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.raised)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => closeOverlay(props().overlay)).child("✕")))
      .when(Boolean(this.error), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(!roots.length, (el) => el.child(div().text_color(t.dim).child("No agents in this space.")))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("flow-scroll").size_full().gap(14).overflow_scroll()
          .children(roots.map((n) => this.branch(t, n))))
        .child(Scrollbar.vertical("flow-scroll").absolute().inset_0()));
  }
}
