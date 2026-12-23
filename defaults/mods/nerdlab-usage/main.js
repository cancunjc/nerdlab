// NerdLab: Claude Code usage. For the folders where
// Claude Code agents run now (and the focused one), the latest sessions with
// their tokens and what they would cost at API prices. Read from Claude
// Code's own logs (~/.claude/projects/<folder>/<session>.jsonl); nothing is
// sent anywhere. On a subscription this is an estimate, not a bill.
//
// Ideas from herdr-powertools' agent-usage (written anew):
// - Limits: the week's and the five hours' limit, with an even-pace mark and
//   whether it lasts until the reset (limits.js says where they come from).
// - Burning now: what every project used in the last hour, sessions outside
//   Herdr included.
// - A widget above the spaces (props { role: "side" }, block
//   `nerdlab-usage-side`; Settings > Look > Usage widget) keeps the limits in
//   view; a click opens the dialog.
//
// Opens from the palette (Claude Code usage). R refreshes.
//
// Ideas from senna-lang's herdr-agent-usage (MIT, written anew):
// - The Usage panel (props { role: "panel" }, child `usage` of the
//   `panel-body` stack; panel.js): Claude's and Codex's (codex.ps1 reads its
//   rollouts) and Antigravity's (agy-quota.py reads its quota API, the same
//   script the Nerds office uses) windows, with bars, resets and warnings.
//   The Usage button beside Files and Changes, Ctrl+Shift+U, the palette and
//   the notices open it (`nerdlab-usage.open`).
// - Notices when a window drops below 50 / 20 / 10 / 5 % left.
// - Codex's context per pane, for the Agents list (shared `nerdlab.context`;
//   Claude's comes from its statusline's terminal labels).
// - One reading at a time for every copy (`poll`): every 15 s while the
//   panel shows, every 60 s otherwise, and 3 s after its files change. A
//   block with props { role: "alerts" } (`nerdlab-usage-alerts`, size 0, always
//   in the layout) keeps it going and posts the notices while nothing shows.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, agents, panes, focused, home, appHome, exec, run, checking, window, layout,
  notify, shared, setShared, watchFolder, nextCommand, settings, readTextFile, writeTextFile } from "nerdlab";
import * as L from "./limits.js";
import * as P from "./providers.js";
import { panel } from "./panel.js";

// $ per million tokens: input, output, cache read. Cache writes cost 1.25×
// input (5 minutes) or 2× (1 hour). Anthropic's API prices (2026-11); the
// longest matching model id wins.
const PRICES = {
  "claude-fable-5-2": [8, 40, 0.20], "claude-mythos-5-2": [8, 40, 0.20],
  "claude-fable-5-1": [10, 50, 0.25], "claude-mythos-5-1": [10, 50, 0.25],
  "claude-fable-5": [10, 50, 1], "claude-mythos-5": [10, 50, 1],
  "claude-opus-5-5": [4, 20, 0.20], "claude-opus-5": [5, 25, 0.50],
  "claude-opus-4-8": [5, 25, 0.50], "claude-opus-4-7": [5, 25, 0.50], "claude-opus-4-6": [5, 25, 0.50],
  "claude-sonnet-5-5": [2, 10, 0.10], "claude-sonnet-5": [2, 10, 0.20], "claude-sonnet-4-6": [3, 15, 0.30],
  "claude-haiku-5-5": [0.10, 0.50, 0.01], "claude-haiku-4-5": [1, 5, 0.10],
};
const MODELS = Object.keys(PRICES).sort((a, b) => b.length - a.length);
const priceOf = (model) => PRICES[MODELS.find((m) => (model ?? "").startsWith(m))];

// Claude Code names a project's folder after its path, every other character a dash.
const projectDir = (cwd) => `${home()}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}`;
const script = () => `${appHome()}/mods/nerdlab-usage/usage.ps1`;
const powershell = (args) => exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script(), ...args], { timeout: 120000 });

// One session's tokens and cost, from usage.ps1's per-model counts
// [input, output, cache write 5m, cache write 1h, cache read, replies].
function tally(s) {
  const sum = { input: 0, output: 0, write: 0, read: 0, cost: 0, turns: 0, unpriced: false, models: new Map() };
  for (const [model, [input, output, five, hour, read, turns]] of Object.entries(s.models ?? {})) {
    const p = priceOf(model);
    const cost = p ? (input * p[0] + output * p[1] + read * p[2] + five * p[0] * 1.25 + hour * p[0] * 2) / 1e6 : 0;
    sum.input += input; sum.output += output; sum.write += five + hour; sum.read += read; sum.turns += turns;
    if (!p) sum.unpriced = true;
    sum.cost += cost;
    sum.models.set(model, cost);
  }
  return { ...sum, at: s.at, title: s.title || (s.prompt ?? "").slice(0, 90) };
}

const compact = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
const money = (n) => n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`;
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 120 ? "now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const tail = (path) => (path ?? "").split(/[\\/]/).filter(Boolean).slice(-2).join("/") || path;

// The widget and the dialog run in one VM: the widget's readings reach the dialog here.
const bus = globalThis[Symbol.for("nerdlab.usage")] ??= { reading: null, samples: [] };
const SAMPLES = "samples", EVERY = 60000;

const colorOf = (t, level) => ({ ok: t.ansi2, warn: t.ansi3, out: t.ansi1 })[level] ?? t.accent;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

const ALERTS = "alerts", CONTEXT = "nerdlab.context", SHOWN_EVERY = 15000, HIDDEN_EVERY = 60000, ABSENT_EVERY = 600000;
const codexRoot = () => `${home()}/.codex/sessions`;

function panelShown() {
  const root = layout(), body = find(root, "panel-body");
  return Boolean(body?.active === "usage" && !find(root, "panel")?.hidden);
}
export function openPanel() {
  run("layout.select", { stack: "panel-body", child: "usage" });
  run("layout.show", { id: "panel" });
}

// Codex: every 15 s while the panel shows, every 60 s otherwise, every 10 min while it isn't installed.
function codexDue(now) {
  if (bus.codexAt == null) return true;
  const every = bus.codex?.present === false ? ABSENT_EVERY : panelShown() ? SHOWN_EVERY : HIDDEN_EVERY;
  return now - bus.codexAt >= every - 1000;
}

async function readCodexOnce() {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", `${appHome()}/mods/nerdlab-usage/codex.ps1`, "-Root", codexRoot()], { timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || "Couldn't read Codex's sessions").trim().split(/\r?\n/)[0]);
  return JSON.parse(r.stdout);
}

// NERDLAB: codex.ps1 stays running (-Serve) while readings keep coming, so a reading
// costs no new PowerShell and unchanged rollouts aren't read again. It answers a
// request file with an answer file; it ends on its own once requests stop for
// SERVE_IDLE (the app closed, or Codex isn't installed and readings are rare).
const SERVE_IDLE = 3 * 60 * 1000;
const serveDir = () => `${appHome()}/data/nerdlab-usage`;

// `cx`: an async cx, for its sleep (mods have no setTimeout).
async function readCodex(cx) {
  if (window()?.platform !== "windows") return { present: false };
  const ask = `${serveDir()}/codex-ask.json`, out = `${serveDir()}/codex-out.json`;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await writeTextFile(ask, JSON.stringify({ id, until: Date.now() + SERVE_IDLE }), await readTextFile(ask).catch(() => null));
  if (!bus.codexServer) {
    bus.codexServer = exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
      "-File", `${appHome()}/mods/nerdlab-usage/codex.ps1`, "-Root", codexRoot(), "-Serve", serveDir()], { timeout: 24 * 3600 * 1000 })
      .catch(() => null).finally(() => { bus.codexServer = null; });
  }
  // A first reading of many rollouts can take a while; a later one is quick.
  for (const until = Date.now() + 45000; Date.now() < until; await cx.sleep(200)) {
    try {
      const answer = JSON.parse((await readTextFile(out)) ?? "null");
      if (answer?.id === id) return answer.result;
    } catch { /* being replaced: read again */ }
  }
  bus.codexServer = null; // it isn't answering (its end isn't heard if the copy that started it closed): the next reading starts another
  return readCodexOnce();
}

// Antigravity: the same quota reader the Nerds office uses (agy-quota.py), with this
// platform's Python. Exit 3/4 means no agy session or no answer: quietly no provider.
// Privacy: it asks Google with the agy CLI's sign-in, so the panel's switch turns it
// off for this mod and the Nerds office (shared "nerdlab.privacy".antigravity = false).
const PRIVACY = "nerdlab.privacy";
const agyOn = () => (shared(PRIVACY) ?? {}).antigravity !== false;
function agyDue(now) {
  if (bus.agyAt == null) return true;
  // A network call to Google's quota endpoint: at most once a minute; Refresh (R) forces it.
  return now - bus.agyAt >= HIDDEN_EVERY - 1000;
}

async function readAgy() {
  if (!agyOn()) return null;
  const bins = window()?.platform === "windows" ? ["python", "python3", "py"] : ["python3", "python"];
  const script = `${appHome()}/mods/nerdlab-usage/agy-quota.py`;
  for (const bin of bins) {
    let r;
    try { r = await exec(bin, [script], { timeout: 15000 }); } catch { continue; }
    if (r.code === 0) {
      try {
        const parsed = JSON.parse((r.stdout || "").trim().split(/\r?\n/).pop() || "{}");
        if (parsed && typeof parsed.quota === "number" && Number.isFinite(parsed.quota)) {
          return { quota: Math.max(0, Math.min(100, Math.round(parsed.quota))), at: Date.now() };
        }
      } catch {}
      return null;
    }
    if (r.code === 3 || r.code === 4) return null;
  }
  return null;
}

// Codex panes on this computer, with their folders.
function codexPanes() {
  const all = panes();
  return agents().filter((a) => (a.program?.key ?? a.app) === "codex" && !a.address.includes("/"))
    .map((a) => ({ address: a.address, cwd: all.find((p) => p.pane === a.pane)?.cwd }));
}

// One reading for every copy at a time: Claude's (a small file) always, Codex's and
// Antigravity's when due or asked. Each copy waits in its own task: a reading whose
// copy closed (the panel, half-way) never ends, and is then done.
const reading = () => Boolean(bus.task && !bus.task.is_done());
async function poll(cx, force = false) {
  if (!reading()) {
    bus.task = cx.spawn((cx) => read(cx, force));
  }
  while (reading()) await cx.sleep(100);
}
async function read(cx, force) {
  try {
    if (!bus.loaded) {
      bus.loaded = true;
      bus.samples = L.load(localStorage.getItem(SAMPLES));
      try { bus.alerts = JSON.parse(localStorage.getItem(ALERTS) ?? "{}") ?? {}; } catch { bus.alerts = {}; }
    }
    bus.reading = await L.read();
    const now = Date.now();
    if (force || codexDue(now)) {
      bus.codexAt = Date.now();
      try { bus.codex = await readCodex(cx); bus.error = null; } catch (e) { bus.error = String(e?.message ?? e); }
    }
    if (force || agyDue(now)) {
      bus.agyAt = Date.now();
      try { bus.agy = await readAgy(); } catch { bus.agy = null; }
    }
    bus.providers = [P.claude(bus.reading), P.codex(bus.codex, now), P.agy(bus.agy, now)].filter(Boolean);
    bus.samples = L.remember(bus.samples, P.sampleValues(bus.providers), now);
    localStorage.setItem(SAMPLES, JSON.stringify(bus.samples));
    const { toasts, state } = P.alerts(bus.providers, bus.alerts ?? {}, now);
    if (JSON.stringify(state) !== JSON.stringify(bus.alerts)) localStorage.setItem(ALERTS, JSON.stringify(state));
    bus.alerts = state;
    for (const n of toasts) notify({ ...n, action: { name: "nerdlab-usage.open" } });
    const context = bus.codex?.present ? P.codexContext(bus.codex.sessions, codexPanes()) : {};
    if (JSON.stringify(context) !== JSON.stringify(shared(CONTEXT) ?? {})) setShared(CONTEXT, context);
    bus.updatedAt = now;
  } catch { /* the next tick tries again */ } finally {
    bus.version = (bus.version ?? 0) + 1;
  }
}

export default class Usage extends View {
  init(_props, cx) {
    this.role = props()?.role;
    this.side = this.role === "side";
    if (this.role === "alerts") return this.startAlerts(cx);
    if (this.role === "panel") {
      this.handle = cx.focus_handle();
      if (checking()) return;
      if (!bus.updatedAt || Date.now() - bus.updatedAt > 5000) this.readLimits(cx, true);
      this.watchVersion(cx, 1000);
      return;
    }
    if (this.side) {
      if (checking()) return;
      this.readLimits(cx);
      cx.timer.every(EVERY, (cx) => { if (window()?.visible !== false) this.readLimits(cx); });
      this.watchVersion(cx, 5000);
      return;
    }
    this.handle = cx.focus_handle();
    this.handle.focus();
    // After the first frame: the dialog shows at once, "reading…" until the logs are read.
    cx.timer.after(30, (cx) => this.load(cx));
  }

  readLimits(cx, force = false) {
    if (checking()) return;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await poll(cx, force); } catch { /* the next tick tries again */ }
      cx.notify();
    });
  }

  // Redraw when another copy's reading lands (and the panel's "updated" line ages).
  watchVersion(cx, every) {
    cx.timer.every(every, (cx) => {
      const minute = Math.floor(Date.now() / 60e3);
      if (bus.version === this.seen && minute === this.minute) return;
      this.seen = bus.version; this.minute = minute;
      cx.notify();
    });
  }

  // The always-there copy: the readings' clock, the folder watches, the open command.
  startAlerts(cx) {
    if (checking()) return;
    this.readLimits(cx, true);
    let tick = 0;
    cx.timer.every(SHOWN_EVERY, (cx) => {
      if (panelShown() || ++tick % (HIDDEN_EVERY / SHOWN_EVERY) === 0) this.readLimits(cx);
    });
    // A changed file is read 3 s later at most once (no one-shot timers: a tick pumps it).
    // Codex's sessions only while the panel shows; hidden, the 60 s clock reads them.
    this.dirty = { claude: false, codex: false };
    cx.timer.every(3000, (cx) => {
      const codex = this.dirty.codex && panelShown();
      if (!this.dirty.claude && !codex) return;
      this.dirty = { claude: false, codex: false };
      this.readLimits(cx, codex);
    });
    const watch = (path, kind, when = () => true) => cx.spawn(async () => {
      for (;;) {
        if (!when()) return;
        try { await watchFolder(path); } catch { return; } // can't watch: the clock reads it
        this.dirty[kind] = true;
      }
    });
    watch(`${home()}/.claude/statusline`, "claude");
    cx.spawn(async (cx) => {
      await poll(cx, bus.codex === undefined || bus.agyAt == null).catch(() => {});
      if (bus.codex?.present) watch(codexRoot(), "codex");
    });
    cx.spawn(async () => {
      for (;;) if ((await nextCommand()) === "open") openPanel();
    });
  }

  // Local folders with a Claude Code agent now, then the focused one.
  folders() {
    const all = panes(), out = [];
    const add = (cwd) => { if (cwd && !out.some((f) => f.toLowerCase() === cwd.toLowerCase())) out.push(cwd); };
    for (const a of agents()) {
      if (!/claude/i.test(a.app ?? a.program?.key ?? "") || a.address.includes("/")) continue;
      add(all.find((p) => p.pane === a.pane)?.cwd);
    }
    add(focused()?.cwd);
    return out;
  }

  load(cx) {
    if (this.loading) return;
    // The scripts that read the logs are PowerShell.
    if (window()?.platform !== "windows") { this.error = "Token usage is only read on Windows for now."; cx.notify(); return; }
    this.loading = true; this.error = null;
    this.readLimits(cx);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folders = this.folders();
        // The logs are often many MB, past what a mod may read: a script reads them line by line.
        const [r, recent] = await Promise.all([
          powershell(["-Dirs", folders.map(projectDir).join("|")]),
          powershell(["-Since", "60", "-Root", `${home()}/.claude/projects`]).catch(() => null),
        ]);
        if (r.code !== 0) throw new Error((r.stderr || "Couldn't read Claude Code's logs").trim().split(/\r?\n/)[0]);
        const read = JSON.parse(r.stdout);
        this.groups = folders.map((folder, i) => ({ folder, sessions: (read[i]?.sessions ?? []).map(tally) }));
        this.burning = recent?.code === 0
          ? JSON.parse(recent.stdout).map((p) => { const s = tally(p); return { cwd: p.cwd, cost: s.cost, tokens: s.input + s.output + s.write + s.read, unpriced: s.unpriced }; })
            .sort((a, b) => b.tokens - a.tokens)
          : null;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.loading = false;
      cx.notify();
    });
  }

  // One limit: its name, a bar with the even-pace mark, the percentage, and (wide) what it'll do.
  limitRow(t, name, w, span, key, wide) {
    const f = L.forecast(w, span, bus.samples, key);
    const color = colorOf(t, f?.level);
    const bar = div().relative().flex_1().h(wide ? 6 : 4).rounded(3).bg(t.hover).overflow_hidden()
      .child(div().absolute().top(0).left(0).h_full().rounded(3).bg(color).w(`${Math.min(100, w.used)}%`))
      .when(f?.even != null, (el) => el.child(div().absolute().top(0).h_full().w(1).bg(t.foreground).opacity(0.55).left(`${f.even}%`)));
    const row = h_flex().gap(8).items_center()
      .child(div().w(wide ? 52 : 34).flex_none().text_size(wide ? 12 : 11).text_color(t.muted).child(name))
      .child(bar)
      .child(div().w(wide ? 40 : 32).flex_none().text_right().text_size(wide ? 12.5 : 11).font_medium().text_color(f?.level === "ok" ? t.foreground : color).child(`${Math.round(w.used)}%`));
    if (!wide) return { row, f };
    return {
      row: v_flex().gap(4).flex_none().child(row)
        .child(div().pl(60).text_size(11.5).text_color(f?.level === "ok" ? t.muted : color).child(f?.line ?? ""))
        .when(Boolean(f?.detail), (el) => el.child(div().pl(60).text_size(11).text_color(t.dim).child(f.detail))),
      f,
    };
  }

  renderSide() {
    const t = theme(), r = bus.reading;
    const sidebar = find(layout(), "sidebar");
    const narrow = (sidebar?.size?.px ?? 268) < 160;
    const open = () => run("mod.open", { name: "nerdlab-usage" });
    const shell = (el) => el.id("pu-side").size_full().px(narrow ? 0 : 16).py(6).cursor_pointer().on_click(open)
      .hover((s) => s.bg(t.hover));
    if (!r?.week && !r?.five) {
      return shell(v_flex().justify_center().items_center())
        .tooltip("Claude Code's limits show here once its statusline writes them. Click for details.")
        .child(div().text_size(11).text_color(t.dim).child(narrow ? "—" : "Claude limits: no reading yet"));
    }
    const rows = [];
    if (r.week) rows.push(this.limitRow(t, "Week", r.week, L.WEEK, "week", false));
    if (r.five) rows.push(this.limitRow(t, "5 h", r.five, L.FIVE, "five", false));
    // The most urgent note: a warning first, else the week's.
    const urgent = rows.map((x) => x.f).filter(Boolean).sort((a, b) => ({ out: 0, warn: 1, ok: 2 }[a.level] - { out: 0, warn: 1, ok: 2 }[b.level]))[0];
    if (narrow) {
      const top = r.week ?? r.five;
      return shell(v_flex().justify_center().items_center())
        .tooltip(`Claude: ${urgent?.line ?? ""}`)
        .child(div().text_size(11).font_medium().text_color(colorOf(t, urgent?.level)).child(`${Math.round(top.used)}%`));
    }
    return shell(v_flex().justify_center().gap(4))
      .tooltip(urgent?.detail ? `${urgent.line} · ${urgent.detail}` : urgent?.line ?? "")
      .children(rows.map((x) => x.row))
      .child(div().truncate().text_size(10.5).text_color(urgent?.level === "ok" ? t.dim : colorOf(t, urgent?.level))
        .child(urgent?.level === "ok" && rows.length > 1 ? `Both last · ${urgent.line}` : urgent?.line ?? ""));
  }

  limits(t) {
    const r = bus.reading;
    const box = v_flex().flex_none().gap(10).p(12).rounded(8).bg(t.raised);
    if (!r?.week && !r?.five) {
      return box.child(div().font_semibold().child("Limits"))
        .child(div().text_size(12).text_color(t.muted).child("Claude Code gives its limits only to a statusline command (rate_limits). Have yours also write them to ~/.claude/statusline/.usage-cache.json as { sevenDay, sevenDayResets, fiveHour, fiveHourResets }, as herdr-powertools' does; a statusline that labels terminals with claude.quota gives the five hours only. See nerdlab/README.md."));
    }
    return box.child(h_flex().child(div().flex_1().font_semibold().child("Limits"))
        .child(div().text_size(11).text_color(t.dim).child(r.source === "labels" ? "from the terminals' labels" : "from the statusline")))
      .when(Boolean(r.week), (el) => el.child(this.limitRow(t, "Week", r.week, L.WEEK, "week", true).row))
      .when(Boolean(r.five), (el) => el.child(this.limitRow(t, "5 hours", r.five, L.FIVE, "five", true).row));
  }

  burningNow(t) {
    const list = this.burning;
    if (!list) return div();
    const most = Math.max(1, ...list.map((p) => p.tokens));
    return v_flex().flex_none().gap(6)
      .child(h_flex().child(div().flex_1().font_semibold().child("Burning now"))
        .child(div().text_size(11).text_color(t.dim).child("the last hour, every project")))
      .when(!list.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("Nothing used in the last hour.")))
      .children(list.slice(0, 8).map((p, i) => h_flex().id(`pu-burn-${i}`).gap(10).items_center().text_size(12).tooltip(p.cwd)
        .child(div().w(150).flex_none().truncate().child(tail(p.cwd)))
        .child(div().flex_1().h(5).rounded(3).bg(t.hover).child(div().h_full().rounded(3).bg(t.accent).w(`${(p.tokens / most) * 100}%`)))
        .child(div().w(60).flex_none().text_right().text_color(t.muted).child(compact(p.tokens)))
        .child(div().w(56).flex_none().text_right().font_medium().child(p.unpriced && !p.cost ? "—" : money(p.cost)))));
  }

  renderPanel() {
    const t = theme();
    return div().id("pu-panel-root").size_full().track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => {
        if (e.key !== "r" || e.modifiers?.control || e.modifiers?.alt || e.modifiers?.platform) return;
        this.readLimits(cx, true);
        cx.stop_propagation();
      })
      .child(panel({
        t, bare: props()?.bare === true, mono: settings().font_family ?? "JetBrains Mono",
        providers: bus.providers ?? [], samples: bus.samples ?? [], updatedAt: bus.updatedAt,
        every: panelShown() ? SHOWN_EVERY : HIDDEN_EVERY, busy: reading(), error: bus.error,
        codexPresent: bus.codex?.present === true, onRefresh: (cx) => this.readLimits(cx, true),
        agyOn: agyOn(), onToggleAgy: (cx) => {
          setShared(PRIVACY, { ...(shared(PRIVACY) ?? {}), antigravity: !agyOn() });
          this.readLimits(cx, true);
        },
      }));
  }

  render() {
    if (this.role === "alerts") return div().size(0);
    if (this.role === "panel") return this.renderPanel();
    if (this.side) return this.renderSide();
    const t = theme(), groups = this.groups ?? [];
    const total = groups.reduce((n, g) => n + g.sessions.reduce((m, s) => m + s.cost, 0), 0);
    const session = (s, i, g) => v_flex().id(`pu-${g}-${i}`).flex_none().px(10).py(7).gap(3).rounded(7).bg(t.raised)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().child(s.title || "Untitled session"))
        .when(Date.now() - s.at < 120000, (el) => el.child(div().flex_none().text_size(10.5).px(5).rounded(4).bg(t.working).text_color(t.background).child("active")))
        .child(div().flex_none().font_semibold().text_color(s.unpriced ? t.dim : t.foreground).child(s.unpriced && !s.cost ? "—" : money(s.cost))))
      .child(h_flex().gap(10).text_size(11.5).text_color(t.dim)
        .child(div().child(ago(s.at)))
        .child(div().child(`${s.turns} replies`))
        .child(div().child(`in ${compact(s.input)} · out ${compact(s.output)} · cache write ${compact(s.write)} · read ${compact(s.read)}`)))
      .when(s.models.size > 0, (el) => el.child(div().text_size(11).text_color(t.dim).truncate()
        .child([...s.models].map(([m, c]) => `${m}${priceOf(m) ? ` ${money(c)}` : " (no price)"}`).join(" · "))));
    return v_flex().id("nerdlab-usage").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "r") this.load(cx);
        else return;
        cx.stop_propagation();
      })
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().font_semibold().child("Claude Code usage"))
        .when(groups.length > 0, (el) => el.child(div().text_size(12).text_color(t.muted).child(`${money(total)} at API prices`))))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("pu-list").size_full().overflow_y_scroll().gap(12)
          .child(this.limits(t))
          .child(this.burningNow(t))
          .when(groups.length > 0, (el) => el.child(div().pt(4).font_semibold().child("Latest sessions")))
          .children(groups.map((g, gi) => v_flex().flex_none().gap(6)
            .child(div().text_size(11.5).text_color(t.muted).truncate().child(g.folder))
            .children(g.sessions.map((s, i) => session(s, i, gi)))
            .when(!g.sessions.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("No Claude Code sessions in this folder.")))))
          .when(!this.loading && !groups.length && !this.error, (el) => el.child(div().text_color(t.dim).child("No Claude Code agents running, and no folder focused."))))
        .child(Scrollbar.vertical("pu-list").absolute().inset_0()))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().text_size(11).text_color(t.dim).gap(6)
        .child(div().flex_1().child("What the tokens would cost on Anthropic's API; on a subscription you don't pay this."))
        .child(this.loading ? "reading…" : "r refresh · esc close"));
  }
}
