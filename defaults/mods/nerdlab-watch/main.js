// NerdLab: watches the agents for three things (ideas from MahzzTerm and Warp).
//
// - What a turn changed: when an agent you weren't looking at finishes, a
//   notice says which files its turn changed in its repository (+added
//   −removed lines). Review focuses it and opens Changes.
// - Answer without going there: when an agent needs you, a small window
//   shows its question and its numbered choices (Claude Code's, Codex's);
//   a click presses that number in its terminal (`hc keys`). Open goes to
//   it; ✕ hides the window until another agent asks. Agent requests in the
//   palette opens it again.
// - Claude Code after a restart: Herdr gets every terminal back after a crash
//   or a reboot, but as a shell. While Claude Code runs, its session is kept
//   in the terminal's `nerdlab.claude` label (from ~/.claude/sessions/<pid>.json);
//   a terminal that came back without it (another process than the one that
//   ran Claude) is offered `claude --resume <session>` in a window. Local
//   terminals only. Resume Claude sessions in the palette opens it again.
//
// Props: none (block `nerdlab-watch`, size 0, always in the main and nerds
// layouts: a mod starts once it shows), { role: "requests" } or
// { role: "resume" } (the windows).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, agents, terminals, panes, run, hc, exec, home,
  readTextFile, notify, nextCommand, checking, layout, shared, setShared } from "herdr";
import * as L from "./logic.js";

const SELF = "nerdlab-watch";
const REQUESTS = "nerdlab.watch.requests"; // [{ address, label, since, question, options, tail }]
const HIDDEN = "nerdlab.watch.hidden";     // ["address@since"] the person closed the window on
const RESUME = "nerdlab.watch.resume";     // [{ address, where, session, cwd, command }]
const TICK_MS = 1500, SESSIONS_EVERY = 5000, SESSION_FILE_EVERY = 30000;

// One watcher for every copy (each layout has its own block); its state outlives a layout switch.
const bus = { owner: null, turns: new Map(), reading: new Set(), offered: new Set(), resuming: new Map(),
  files: new Map(), sessionsAt: 0, review: null, windows: {} };

const list = (key) => (Array.isArray(shared(key)) ? shared(key) : []);
const machineOf = (address) => (address?.includes("/") ? address.split("/")[0] : null);
const active = (status) => status === "working" || status === "blocked";
const labelOf = (a) => [a.pane_name || a.program?.name || a.app || "Agent", [a.space_name, a.tab_name].filter(Boolean).join(" / ")].filter(Boolean).join(" · ");
const hiddenKey = (r) => `${r.address}@${r.since}`;
const message = (e) => String(e?.message ?? e);

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

// Where an agent works now: its program's folder, else its pane's, else where it started.
function placeOf(a) {
  const t = terminals().find((x) => x.address === a.address);
  const cwd = t?.foreground?.cwd ?? panes().find((p) => p.pane === a.pane)?.cwd ?? t?.cwd ?? null;
  return { cwd, on: machineOf(a.address) };
}

// The repository's pending changes there, or null outside a repository.
async function snapshotOf({ cwd, on }) {
  if (!cwd) return null;
  const opts = { cwd, on, timeout: 20000 };
  try {
    const diff = await exec("git", ["-c", "core.quotepath=off", "diff", "HEAD", "--numstat", "--no-renames"], opts);
    if (diff.code !== 0) return null;
    const others = await exec("git", ["-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard", "--full-name", "--", ":/"], opts);
    return L.snapshot(diff.stdout, others.code === 0 ? others.stdout : "");
  } catch { return null; }
}

// Focus an agent and show its space's Changes panel (after the tab bar puts back that space's own panel).
function review(cx) {
  const address = bus.review;
  if (!address) return;
  run("agent.focus", { terminal: address });
  cx.timer.after(300, () => {
    if (!find(find(layout(), "panel-body"), "changes")) return;
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
  });
}

function openWindow(role, width, at) {
  bus.windows[role] = openOverlay({ mod: SELF, props: { role }, kind: "window", key: `${SELF}-${role}`, width, at });
}
function closeWindow(role) {
  if (bus.windows[role]) closeOverlay(bus.windows[role]);
  bus.windows[role] = null;
}

export default class Watch extends View {
  init(_props, cx) {
    this.role = props()?.role ?? null;
    if (this.role) return;
    if (checking()) return;
    bus.owner = this;
    cx.timer.every(TICK_MS, (cx) => this.tick(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "review") review(cx);
        else if (c === "requests") { setShared(HIDDEN, []); if (list(REQUESTS).length) openWindow("requests", 420, { x: 300, y: 70 }); else notify({ title: "No agent is waiting for you", timeout: 3000 }); }
        else if (c === "resume") { if (list(RESUME).length) openWindow("resume", 460); else notify({ title: "No Claude Code session to resume", timeout: 3000 }); }
      }
    });
  }

  tick(cx) {
    if (bus.owner !== this) return;
    const all = agents();
    this.turns(all, cx);
    this.requests(all, cx);
    if (Date.now() - bus.sessionsAt >= SESSIONS_EVERY) {
      bus.sessionsAt = Date.now();
      cx.spawn(async () => { try { await this.sessions(); } catch {} });
    }
  }

  // ---- what a turn changed ----

  turns(all, cx) {
    for (const a of all) {
      const turn = bus.turns.get(a.address);
      if (active(a.status) && !turn) {
        const place = placeOf(a);
        bus.turns.set(a.address, { place, before: snapshotOf(place) });
      } else if (!active(a.status) && turn) {
        bus.turns.delete(a.address);
        cx.spawn(async () => {
          const before = await turn.before;
          if (!before) return;
          const after = await snapshotOf(turn.place);
          if (!after) return;
          const c = L.changes(before, after);
          // Like Herdr's own notice: only for an agent you weren't looking at.
          const now = agents().find((x) => x.address === a.address);
          if (!c.files.length || now?.focused) return;
          bus.review = a.address;
          notify({ title: `${labelOf(now ?? a)} finished`, body: L.summary(c), level: "success", timeout: 12000,
            action: { name: `${SELF}.review` } });
        });
      }
    }
    const live = new Set(all.map((a) => a.address));
    for (const address of bus.turns.keys()) if (!live.has(address)) bus.turns.delete(address);
  }

  // ---- agents that need you ----

  requests(all, cx) {
    const blocked = all.filter((a) => a.status === "blocked");
    const known = list(REQUESTS);
    let next = known.filter((r) => blocked.some((a) => a.address === r.address && a.since === r.since));
    for (const a of blocked) {
      if (next.some((r) => r.address === a.address) || bus.reading.has(a.address)) continue;
      bus.reading.add(a.address);
      cx.spawn(async () => {
        let screen = "";
        try { const r = await hc(["read", a.address]); if (r.code === 0) screen = r.stdout; } catch {}
        bus.reading.delete(a.address);
        const still = agents().find((x) => x.address === a.address);
        if (still?.status !== "blocked") return;
        const prompt = L.parsePrompt(screen);
        const item = { address: a.address, label: labelOf(still), since: still.since,
          question: prompt?.question ?? null, options: prompt?.options ?? [], tail: prompt ? null : L.tail(screen) };
        setShared(REQUESTS, [...list(REQUESTS).filter((r) => r.address !== a.address), item]);
      });
    }
    if (next.length !== known.length) setShared(REQUESTS, next);
    const asking = new Set(next.map(hiddenKey));
    const hidden = list(HIDDEN).filter((k) => asking.has(k));
    if (hidden.length !== list(HIDDEN).length) setShared(HIDDEN, hidden);
    // Shown while an agent you aren't looking at waits, unless you closed it on that question.
    const focusedOn = new Set(all.filter((a) => a.focused).map((a) => a.address));
    const want = next.some((r) => !focusedOn.has(r.address) && !hidden.includes(hiddenKey(r)));
    if (want && !bus.windows.requests) openWindow("requests", 420, { x: 300, y: 70 });
    else if (!want && bus.windows.requests) closeWindow("requests");
  }

  // ---- Claude Code sessions ----

  async sessionFile(pid) {
    const cached = bus.files.get(pid);
    if (cached && Date.now() - cached.at < SESSION_FILE_EVERY) return cached.value;
    let value = null;
    try {
      const text = await readTextFile(`${home()}/.claude/sessions/${pid}.json`);
      const j = text ? JSON.parse(text) : null;
      if (j && Number(j.pid) === Number(pid) && typeof j.sessionId === "string") value = { session: j.sessionId, cwd: j.cwd ?? null };
    } catch {}
    bus.files.set(pid, { at: Date.now(), value });
    return value;
  }

  // Claude Code doesn't always delete its session file (a crash leaves it): ask Windows about the process.
  async processAlive(pid) {
    const key = `alive:${pid}`, cached = bus.files.get(key);
    if (cached && Date.now() - cached.at < SESSION_FILE_EVERY) return cached.value;
    let value = true; // unsure: keep the label
    try {
      const r = await exec("tasklist", ["/FI", `PID eq ${Number(pid)}`, "/NH", "/FO", "CSV"], { timeout: 10000 });
      if (r.code === 0) value = r.stdout.includes(`"${Number(pid)}"`);
    } catch {}
    bus.files.set(key, { at: Date.now(), value });
    return value;
  }

  async sessions() {
    const found = [];
    for (const t of terminals()) {
      if (!t.address || t.address.includes("/")) continue;
      const raw = t.labels?.[L.LABEL];
      const saved = raw ? L.readLabel(raw) : null;
      // Same terminal process, Claude not in front: it ended, or it's running a tool.
      const alive = saved && !L.isClaude(t.foreground) && Number(t.pid) === Number(saved.root)
        ? await this.processAlive(saved.claude) : false;
      const state = L.sessionState(t, saved, alive);
      if (state === "track") {
        const s = await this.sessionFile(t.foreground.pid);
        if (!s) continue;
        const label = L.writeLabel({ session: s.session, claude: t.foreground.pid, root: t.pid, cwd: s.cwd ?? t.foreground.cwd ?? null });
        if (label !== raw) await hc(["label", t.address, `${L.LABEL}=${label}`]).catch(() => {});
      } else if (state === "ended" || (raw && !saved)) {
        await hc(["label", t.address, `${L.LABEL}=`]).catch(() => {});
      } else if (state === "lost") {
        const started = bus.resuming.get(t.address);
        if (started && Date.now() - started < 60000) continue;
        found.push({ address: t.address, where: t.labels?.where || t.name || t.address, session: saved.session, cwd: saved.cwd,
          command: L.resumeCommand(saved, t.foreground?.cwd ?? t.cwd) });
      }
    }
    const before = list(RESUME);
    if (JSON.stringify(before) !== JSON.stringify(found)) setShared(RESUME, found);
    const fresh = found.filter((f) => !bus.offered.has(`${f.address}@${f.session}`));
    fresh.forEach((f) => bus.offered.add(`${f.address}@${f.session}`));
    if (fresh.length && !bus.windows.resume) openWindow("resume", 460);
    if (!found.length && bus.windows.resume) closeWindow("resume");
  }

  // ---- the windows ----

  async press(r, key, cx) {
    this.busy = `${r.address}:${key}`; this.error = null; cx.notify();
    try {
      const res = await hc(["keys", r.address, key]);
      if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || "hc keys failed");
    } catch (e) { this.error = message(e); }
    this.busy = null; cx.notify();
  }

  async resume(items, cx) {
    this.error = null;
    for (const f of items) {
      bus.resuming.set(f.address, Date.now());
      try {
        const r = await hc(["send", f.address, f.command]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "hc send failed");
      } catch (e) { bus.resuming.delete(f.address); this.error = `${f.where}: ${message(e)}`; }
    }
    setShared(RESUME, list(RESUME).filter((x) => !items.some((f) => f.address === x.address)));
    if (!this.error) closeOverlay(props().overlay);
    cx.notify();
  }

  async forget(items, cx) {
    for (const f of items) await hc(["label", f.address, `${L.LABEL}=`]).catch(() => {});
    setShared(RESUME, list(RESUME).filter((x) => !items.some((f) => f.address === x.address)));
    if (!list(RESUME).length) closeOverlay(props().overlay);
    cx.notify();
  }

  button(t, id, text, primary, action) {
    return h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).hover((s) => s.opacity(0.88))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
  }

  icon(t, id, text, tip, action) {
    return h_flex().id(id).tooltip(tip).size(22).flex_none().items_center().justify_center().rounded(5)
      .text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
  }

  renderRequests(t) {
    const focusedOn = new Set(agents().filter((a) => a.focused).map((a) => a.address));
    const shown = list(REQUESTS).filter((r) => !focusedOn.has(r.address));
    const card = (r) => v_flex().id(`nw-r-${r.address}`).flex_none().p(10).gap(7).rounded(7).bg(t.background)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.blocked).child(`${r.label} needs you`))
        .child(this.icon(t, `nw-open-${r.address}`, "↗", "Go to this agent", () => run("agent.focus", { terminal: r.address }))))
      .when(Boolean(r.question || r.tail), (el) => el.child(div().max_h(150).overflow_hidden().whitespace_normal()
        .font_family("JetBrains Mono").text_size(11.5).text_color(t.foreground).child(r.question ?? r.tail)))
      .children(r.options.map((o) => h_flex().id(`nw-o-${r.address}-${o.key}`).gap(8).px(8).py(5).items_start().rounded(6)
        .bg(t.raised).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.press(r, o.key, cx); })
        .child(div().flex_none().w(14).text_size(12).font_semibold().text_color(t.dim).child(o.key))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(12).text_color(t.foreground).child(this.busy === `${r.address}:${o.key}` ? `${o.label} …` : o.label))
          .when(Boolean(o.detail), (el) => el.child(div().text_size(11).text_color(t.dim).child(o.detail))))));
    return v_flex().id("nerdlab-watch-requests").size_full().p(10).gap(8).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().child(`Agents waiting for you (${shown.length})`))
        .child(this.icon(t, "nw-hide", "✕", "Hide until another agent asks", () => {
          setShared(HIDDEN, list(REQUESTS).map(hiddenKey));
          closeWindow("requests");
          closeOverlay(props().overlay);
        })))
      .when(!shown.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("Nobody is waiting.")))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(div().relative().max_h(480)
        .child(v_flex().id("nw-list").gap(8).max_h(480).overflow_y_scroll().children(shown.map(card)))
        .child(Scrollbar.vertical("nw-list").absolute().inset_0()));
  }

  renderResume(t) {
    const items = list(RESUME);
    const row = (f) => h_flex().id(`nw-s-${f.address}`).flex_none().px(10).py(8).gap(8).items_center().rounded(7).bg(t.background)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(12.5).text_color(t.foreground).child(f.where))
        .child(div().truncate().text_size(11).text_color(t.dim).font_family("JetBrains Mono").child(f.cwd ?? f.session)))
      .child(this.button(t, `nw-resume-${f.address}`, "Resume", true, (cx) => this.resume([f], cx)))
      .child(this.icon(t, `nw-forget-${f.address}`, "✕", "Don't resume this one", (cx) => this.forget([f], cx)));
    return v_flex().id("nerdlab-watch-resume").size_full().p(12).gap(9).bg(t.popover).text_color(t.foreground).text_size(12.5)
      .child(div().font_semibold().child("Claude Code was cut off"))
      .child(div().text_size(12).text_color(t.dim).child(
        `${items.length === 1 ? "This terminal" : `These ${items.length} terminals`} came back without Claude Code (a crash or a restart). Resume types claude --resume with its session in it.`))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(div().relative().max_h(320)
        .child(v_flex().id("nw-sessions").gap(6).max_h(320).overflow_y_scroll().children(items.map(row)))
        .child(Scrollbar.vertical("nw-sessions").absolute().inset_0()))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1())
        .child(this.button(t, "nw-forget-all", "Forget all", false, (cx) => this.forget(items, cx)))
        .when(items.length > 1, (el) => el.child(this.button(t, "nw-resume-all", "Resume all", true, (cx) => this.resume(items, cx))))
        .child(this.button(t, "nw-later", "Later", false, () => { closeWindow("resume"); closeOverlay(props().overlay); })));
  }

  render() {
    if (!this.role) return div().size(0);
    const t = theme();
    return this.role === "requests" ? this.renderRequests(t) : this.renderResume(t);
  }
}
