// NerdLab: prompt composer and prompt queue (ideas from Warp).
//
// Ctrl+Shift+G (or the palette's Compose prompt) opens a box to write to the
// focused terminal's agent: several lines, `@` to pick a file of its folder
// (↑/↓, Tab or Enter), and pasting an image saves it and inserts its path.
// Ctrl+Enter sends it (`hc send`: pasted, then Enter).
//
// While the agent works (or needs you), or already has prompts waiting, the
// prompt is queued instead. The queue is a small floating window that sends
// each agent's prompts in order, one each time that agent is idle again, and
// closes when it is empty. A prompt can be removed before it goes. It comes
// back after a restart with what was left.
//
// Props: none or { text } (the composer; text starts in the box, such as the
// @file mention Files and Changes use for "Ask agent about this file…") or
// { queue: true } (the queue window).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, Scrollbar } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, focused, panes, agents, terminals, run, shared, setShared, hc, exec, checking } from "nerdlab";
import { agentAt, deskNerd } from "./desk.js";

const QUEUE = "nerdlab.queue"; // [{ id, terminal, text, label }], in order
const queue = () => (Array.isArray(shared(QUEUE)) ? shared(QUEUE) : []);
const agentOf = (terminal) => agents().find((a) => a.address === terminal) ?? null;
const machineOf = (terminal) => (terminal?.includes("/") ? terminal.split("/")[0] : null);
const busy = (a) => a && (a.status === "working" || a.status === "blocked");
const labelOf = (a, terminal) => (a ? [a.pane_name || a.program?.name || a.app || "Agent", a.tab_name || a.space_name].filter(Boolean).join(" · ") : terminal);
// A path as the agent reads it after @: quoted when it has spaces.
const mention = (path) => "@" + (/\s/.test(path) ? `"${path}"` : path) + " ";

function openQueue() {
  openOverlay({ mod: "nerdlab-compose", props: { queue: true }, kind: "window", key: "nerdlab-queue", keep: true, width: 380, at: { x: 290, y: 60 } });
}

function enqueue(terminal, text) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  setShared(QUEUE, [...queue(), { id, terminal, text, label: labelOf(agentOf(terminal), terminal) }]);
  openQueue();
}

export default class Compose extends View {
  init(_props, cx) {
    if (props()?.queue) return this.initQueue(cx);
    const f = focused();
    this.terminal = typeof props()?.terminal === "string" ? props().terminal : f?.terminal ?? null;
    const tp = this.terminal && this.terminal !== f?.terminal ? panes().find((p) => p.terminal === this.terminal) : null;
    this.cwd = tp?.cwd ?? f?.cwd ?? null;
    this.handle = cx.focus_handle();
    const given = typeof props()?.text === "string" ? props().text : "";
    this.box = TextareaState.new({ placeholder: "Write a prompt. @ picks a file; Ctrl+Enter sends it.", ...(given ? { value: given } : {}) });
    this.box.set_auto_grow(4, 14);
    if (given) this.box.set_selected_range({ start: given.length, end: given.length });
    this.box.on("change", (_e, cx) => this.complete(cx));
    this.box.on("paste_other", (_e, cx) => this.pasteImage(cx));
    this.files = null; this.pick = null; this.picked = 0;
    this.handle.focus();
    cx.timer.after(60, () => this.box.focus());
  }

  close() { closeOverlay(props().overlay); }

  // ---- @ files ----

  // The text before the cursor ends in @query: show matching files.
  complete(cx) {
    const text = this.box.value(), cursor = this.box.selected_range().start;
    const m = /(^|\s)@([^\s@"]*)$/.exec(text.slice(0, cursor));
    this.pick = m ? { start: cursor - m[2].length - 1, end: cursor, query: m[2].toLowerCase() } : null;
    this.picked = 0;
    if (this.pick && !this.files && !this.loading) this.loadFiles(cx);
    cx.notify();
  }

  async loadFiles(cx) {
    if (!this.cwd || checking()) return;
    this.loading = true;
    const on = machineOf(this.terminal);
    try {
      let r = await exec("git", ["ls-files", "-co", "--exclude-standard"], { cwd: this.cwd, on, timeout: 15000 });
      if (r.code !== 0) {
        r = on
          ? await exec("sh", ["-c", "find . -maxdepth 4 -type f -not -path '*/.*' | sed 's|^\\./||' | head -5000"], { cwd: this.cwd, on, timeout: 15000 })
          : await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
            "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Get-ChildItem -Recurse -File -Name -Depth 4 -ErrorAction SilentlyContinue | Select-Object -First 5000"],
          { cwd: this.cwd, timeout: 15000 });
      }
      const files = r.stdout.split(/\r?\n/).map((s) => s.trim().replace(/\\/g, "/")).filter(Boolean).slice(0, 20000);
      const folders = new Set();
      for (const f of files) for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) folders.add(f.slice(0, i + 1));
      this.files = [...folders, ...files];
    } catch (e) {
      this.files = [];
      this.error = `Could not list files: ${e.message ?? e}`;
    }
    this.loading = false;
    cx.notify();
  }

  matches() {
    if (!this.pick || !this.files) return [];
    const q = this.pick.query;
    const scored = [];
    for (const path of this.files) {
      const lower = path.toLowerCase();
      const name = lower.replace(/\/$/, "").split("/").pop();
      const score = !q ? 3 : name.startsWith(q) ? 0 : name.includes(q) ? 1 : lower.includes(q) ? 2 : -1;
      if (score >= 0) scored.push([score, path.length, path]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return scored.slice(0, 8).map((s) => s[2]);
  }

  accept(path, cx) {
    if (!this.pick || !path) return;
    this.box.set_selected_range({ start: this.pick.start, end: this.pick.end });
    this.box.replace(mention(path));
    this.pick = null;
    this.box.focus();
    cx.notify();
  }

  // ---- images ----

  // A paste with no text: the clipboard's image (or copied files) as paths.
  async pasteImage(cx) {
    if (checking()) return;
    this.note = "Saving the image…"; cx.notify();
    try {
      const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $ErrorActionPreference = 'Stop'; "
        + "$files = Get-Clipboard -Format FileDropList -ErrorAction SilentlyContinue; if ($files) { $files | ForEach-Object { $_.FullName }; exit }; "
        + "$image = Get-Clipboard -Format Image; if (-not $image) { exit 1 }; "
        + "$dir = Join-Path $env:TEMP 'nerdlab-images'; New-Item -ItemType Directory -Force -Path $dir | Out-Null; "
        + "$file = Join-Path $dir ((Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.png'); $image.Save($file, [Drawing.Imaging.ImageFormat]::Png); $file"],
      { timeout: 20000 });
      if (r.code !== 0) throw new Error("The clipboard has no image.");
      let paths = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      // Another machine can't read this one's files: send them there first.
      if (machineOf(this.terminal)) {
        paths = await Promise.all(paths.map(async (p) => {
          const put = await hc(["put", this.terminal, p]);
          if (put.code !== 0) throw new Error((put.stderr || put.stdout).trim());
          try { const j = JSON.parse(put.stdout); return j.path ?? j.file ?? String(j); } catch { return put.stdout.trim(); }
        }));
      }
      this.box.replace(paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(" ") + " ");
      this.note = null;
    } catch (e) {
      this.note = null;
      this.error = String(e.message ?? e);
    }
    cx.notify();
  }

  // ---- sending ----

  async send(toQueue, cx) {
    const text = this.box.value().trim();
    if (!text || this.sending) return;
    const t = this.terminal;
    if (!t) { this.error = "Focus a terminal first."; cx.notify(); return; }
    const a = agentOf(t);
    if (a && (toQueue || busy(a) || queue().some((q) => q.terminal === t))) {
      enqueue(t, text);
      run("pane.focus", { terminal: t });
      return this.close();
    }
    this.sending = true; this.error = null; cx.notify();
    try {
      // An agent that just started working gets it queued instead of interrupted.
      const r = await hc(["send", ...(a ? ["--if", "idle"] : []), t, text]);
      if (r.code !== 0) {
        if (!a) throw new Error((r.stderr || r.stdout).trim() || "hc send failed");
        enqueue(t, text);
      }
      run("pane.focus", { terminal: t });
      this.close();
    } catch (e) {
      this.sending = false;
      this.error = String(e.message ?? e);
      cx.notify();
    }
  }

  key(e, cx) {
    const shown = this.matches();
    if (e.key === "escape") {
      if (this.pick) this.pick = null; else return this.close();
    } else if (this.pick && shown.length && (e.key === "down" || e.key === "up")) {
      this.picked = (this.picked + (e.key === "down" ? 1 : shown.length - 1)) % shown.length;
    } else if (this.pick && shown.length && (e.key === "tab" || (e.key === "enter" && !e.modifiers.control && !e.modifiers.platform))) {
      this.accept(shown[this.picked], cx);
    } else if (e.key === "enter" && (e.modifiers.control || e.modifiers.platform)) {
      this.send(false, cx);
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  // ---- the queue window ----

  initQueue(cx) {
    if (!queue().length) {
      try { const saved = JSON.parse(localStorage.getItem("queue") ?? "[]"); if (Array.isArray(saved) && saved.length) setShared(QUEUE, saved); } catch {}
    }
    this.inflight = new Set(); this.sent = new Map(); this.started = new Set();
    if (checking()) return;
    cx.timer.every(1500, (cx) => this.tick(cx));
  }

  remove(id) { setShared(QUEUE, queue().filter((q) => q.id !== id)); }

  // Each agent's first prompt goes once it is idle again; one prompt per turn.
  tick(cx) {
    const list = queue();
    localStorage.setItem("queue", JSON.stringify(list));
    if (!list.length) return this.close();
    const live = terminals();
    // Terminals that ended take their prompts with them (once the core has listed some).
    if (live.length) {
      const known = new Set(live.map((t) => t.address));
      const kept = list.filter((q) => known.has(q.terminal));
      if (kept.length !== list.length) setShared(QUEUE, kept);
    }
    for (const t of new Set(queue().map((q) => q.terminal))) {
      const a = agentOf(t);
      if (!a || this.inflight.has(t)) continue;
      if (busy(a)) { this.started.add(t); continue; }
      // Just sent: wait for that turn to start (or 15 s) before the next one.
      const sentAt = this.sent.get(t);
      if (sentAt && !this.started.has(t) && Date.now() - sentAt < 15000) continue;
      const item = queue().find((q) => q.terminal === t);
      this.inflight.add(t);
      cx.spawn(async (cx) => {
        try {
          const r = await hc(["send", "--if", "idle", t, item.text]);
          if (r.code === 0) {
            this.remove(item.id);
            this.sent.set(t, Date.now());
            this.started.delete(t);
          }
        } catch {}
        this.inflight.delete(t);
        cx.notify();
      });
    }
    cx.notify();
  }

  renderQueue(t) {
    const list = queue();
    const icon = (id, text, tip, action) => h_flex().id(id).tooltip(tip).size(22).flex_none().items_center().justify_center().rounded(5)
      .text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
    const row = (q, i) => {
      const a = agentOf(q.terminal), first = list.findIndex((x) => x.terminal === q.terminal) === i;
      const state = !first ? "waiting" : this.inflight?.has(q.terminal) ? "sending…" : busy(a) ? `after this turn (${a.status})` : "next";
      // Its nerd at its desk, as the office shows it now: typing, raising its hand, or resting.
      const mood = a?.status === "working" ? "stab" : a?.status === "blocked" ? "angry" : "rest";
      return h_flex().id(`pq-${q.id}`).flex_none().px(10).py(7).gap(8).items_start().rounded(7).bg(t.background)
        .child(deskNerd(agentAt(q.terminal), mood, 30, t))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${labelOf(a, q.label ?? q.terminal)} · ${state}`))
            .child(icon(`pq-del-${q.id}`, "✕", "Remove from the queue", () => this.remove(q.id))))
          .child(div().text_size(12).text_color(t.foreground).child(q.text.length > 220 ? q.text.slice(0, 220) + "…" : q.text)));
    };
    return v_flex().id("nerdlab-queue").size_full().p(10).gap(8).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child(`Prompt queue (${list.length})`))
        .child(icon("pq-clear", "✕", "Discard the queue", () => setShared(QUEUE, []))))
      .child(div().relative().max_h(360)
        .child(v_flex().id("pq-list").gap(6).max_h(360).overflow_y_scroll().children(list.map(row)))
        .child(Scrollbar.vertical("pq-list").absolute().inset_0()));
  }

  // ---- render ----

  render() {
    const t = theme();
    if (props()?.queue) return this.renderQueue(t);
    const a = agentOf(this.terminal);
    const waiting = queue().filter((q) => q.terminal === this.terminal).length;
    const willQueue = Boolean(a) && (busy(a) || waiting > 0);
    const button = (id, text, primary, action) => h_flex().id(id).h(28).px(12).items_center().rounded(7).text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).hover((s) => s.opacity(0.88))
      .on_click((_e, cx) => action(cx)).child(text);
    const shown = this.matches();
    const status = a ? `${a.status}${waiting ? ` · ${waiting} queued` : ""}` : this.terminal ? "terminal" : "no terminal focused";
    return v_flex().id("nerdlab-compose").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(`Prompt for ${labelOf(a, this.terminal ?? "—")}`))
        .child(div().text_size(11.5).text_color(busy(a) ? t[a.status] ?? t.dim : t.dim).child(status)))
      .child(Textarea.new(this.box).px(10).py(8).rounded(6).border(1).border_color(t.input).bg(t.background).text_color(t.foreground)
        .font_family("JetBrains Mono").text_size(12.5))
      .when(Boolean(this.pick), (el) => el.child(v_flex().id("pc-files").gap(1).p(4).rounded(7).border(1).border_color(t.border).bg(t.background)
        .when(!shown.length, (el) => el.child(div().px(8).py(4).text_size(12).text_color(t.dim)
          .child(this.loading || !this.files ? "Listing files…" : "No file matches.")))
        .children(shown.map((path, i) => h_flex().id(`pc-file-${i}`).h(24).px(8).items_center().rounded(5).cursor_pointer()
          .font_family("JetBrains Mono").text_size(12).when(i === this.picked, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.accept(path, cx)).child(div().truncate().child(path))))))
      .when(Boolean(this.error || this.note), (el) => el.child(div().text_size(12).text_color(this.error ? t.blocked : t.dim).child(this.error ?? this.note)))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("@ file · paste an image · Ctrl+↵ send · esc close"))
        .when(Boolean(a) && !willQueue, (el) => el.child(button("pc-queue", "Queue", false, (cx) => this.send(true, cx))))
        .child(button("pc-send", this.sending ? "Sending…" : willQueue ? "Queue" : "Send", true, (cx) => this.send(false, cx))));
  }
}
