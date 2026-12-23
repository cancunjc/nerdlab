// NerdLab: scheduled automations (idea from Orca's automations, stablyai/orca, MIT;
// written anew). A prompt sent to Claude Code or Codex on a schedule, in a folder
// or a space of this computer. Kept in the mods' shared storage ("nerdlab.automations").
//
// Copies:
// - the size-0 block in the layout (no props): the runner. Every few seconds it
//   starts what's due, follows running ones and answers "Run now" from the dialog.
//   It only runs while NerdLab is open; a run missed while it was closed starts late
//   if it's within the automation's grace, and is recorded as skipped otherwise.
// - the dialog (palette: Automations): list, editor and each automation's history.
//
// New automations are created off. schedule.js turns presets and cron into times.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, Scrollbar } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, spaces, panes, terminals, agents, knownAgents, exec, hc, run, notify,
  checking, window, shared, setShared, nextCommand, pickFolder, home } from "nerdlab";
import { cronOf, describe, nextAfter, DAYS } from "./schedule.js";

const SELF = "nerdlab-automations";
const LIST = "nerdlab.automations";
const REQUEST = "nerdlab.automations.run";
const TICK_MS = 10000;
const KEEP_RUNS = 20;
const GRACES = [[0, "Skip"], [15, "15 min"], [60, "1 h"], [240, "4 h"], [720, "12 h"], [1440, "1 day"]];
const KINDS = [["hourly", "Hourly"], ["daily", "Daily"], ["weekdays", "Weekdays"], ["weekly", "Weekly"], ["cron", "Cron"]];
const AGENTS = [["claude", "Claude Code"], ["codex", "Codex"]];
const bus = globalThis[Symbol.for("nerdlab.automations")] ??= { starting: new Set(), beat: 0, owner: null };

const load = () => { const v = shared(LIST); return Array.isArray(v) ? v : []; };
const save = (list) => setShared(LIST, list);
// Change one automation (by id) from its latest saved state.
function update(id, change) {
  const list = load();
  const at = list.findIndex((a) => a.id === id);
  if (at < 0) return null;
  const next = { ...list[at], ...change(list[at]) };
  save([...list.slice(0, at), next, ...list.slice(at + 1)]);
  return next;
}
const addRun = (id, entry) => update(id, (a) => ({ runs: [{ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...entry }, ...(a.runs ?? [])].slice(0, KEEP_RUNS) }));
const setRun = (id, runId, change) => update(id, (a) => ({ runs: (a.runs ?? []).map((r) => (r.id === runId ? { ...r, ...change } : r)) }));
const pause = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));

const samePath = (a, b) => {
  const n = (p) => String(p ?? "").replace(/[\\/]+$/, "").replace(/\\/g, "/");
  return window()?.platform === "windows" ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
};
const fmtLate = (ms) => {
  const m = Math.round(ms / 60e3);
  return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d`;
};
const when = (ms) => {
  if (!ms) return "";
  const d = new Date(ms), now = new Date();
  const time = d.toTimeString().slice(0, 5);
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return day === 0 ? `today ${time}` : day === 86400e3 ? `tomorrow ${time}` : day === -86400e3 ? `yesterday ${time}`
    : `${DAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} ${time}`;
};
const firstLine = (text) => String(text ?? "").trim().split(/\r?\n/)[0]?.slice(0, 160) ?? "";

// ---- Runner -------------------------------------------------------------

// Where it runs: { space (existing, or null for a new one), folder } or an error.
function place(a) {
  const local = spaces().filter((s) => !s.machine);
  if (a.target?.kind === "space") {
    const space = local.find((s) => s.id === a.target.space) ?? local.find((s) => s.name === a.target.name);
    return space ? { space, folder: space.folder || home() } : { error: `Space "${a.target.name ?? "?"}" isn't open on this computer` };
  }
  const folder = a.target?.folder;
  if (!folder) return { error: "No folder chosen" };
  return { space: local.find((s) => samePath(s.folder, folder)) ?? null, folder };
}

// Runs the optional precheck in the target folder: exit code 0 goes on.
async function precheck(a, folder) {
  const command = String(a.precheck ?? "").trim();
  if (!command) return null;
  const timeout = Math.max(1, Number(a.precheckTimeout) || 60) * 1000;
  try {
    const r = window()?.platform === "windows"
      ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `$ErrorActionPreference='Stop'; try { ${command} } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }; if ($LASTEXITCODE) { exit $LASTEXITCODE }; exit 0`],
        { cwd: folder, timeout })
      : await exec("sh", ["-c", command], { cwd: folder, timeout });
    if (r.code === 0) return null;
    const said = firstLine(r.stderr) || firstLine(r.stdout);
    return `precheck ended with ${r.code}${said ? `: ${said}` : ""}`;
  } catch (e) {
    return `precheck couldn't finish: ${firstLine(e?.message ?? e)}`;
  }
}

async function agentArgv(a) {
  const known = await knownAgents().catch(() => []);
  const entry = known.find((k) => k.key === a.agent);
  if (entry && !entry.installed) throw new Error(`${entry.name} isn't installed`);
  const base = entry?.run?.length ? entry.run : [a.agent];
  const model = String(a.model ?? "").trim();
  return model ? [...base, a.agent === "codex" ? "-m" : "--model", model] : base;
}

const agentOf = (address) => agents().find((x) => x.address === address) ?? null;
const termOf = (address) => terminals().find((x) => x.address === address) ?? null;
const liveTerm = (address) => {
  const term = termOf(address);
  return term?.state === "live" && !(term.labels?.["nerdlab.closed"] && !term.labels?.["herdr.space"]) ? term : null;
};

// Keep one finished tab per automation, not one per run. Called once the new tab is
// open: closing a space's only tab would close the space.
function retire(address) {
  const agent = liveTerm(address) ? agentOf(address) : null;
  if (agent) {
    if ((agent.status !== "done" && agent.status !== "idle") || agent.focused) return;
    const mine = panes().find((p) => p.pane === agent.pane);
    if (!mine) return;
    if (panes().some((p) => p.tab === mine.tab && p.pane !== mine.pane)) run("pane.close", { pane: mine.pane });
    else run("tab.close", { id: mine.tab, confirmed: true });
    return;
  }
  // Asleep (nerdlab-sleep): without its record, that mod closes the placeholder left in the tab.
  const records = shared("nerdlab.sleep.records");
  if (Array.isArray(records) && records.some((r) => r.address === address && r.placeholder)) {
    setShared("nerdlab.sleep.records", records.filter((r) => r.address !== address));
  }
}

// Starts one run. `manual`: Run now (no precheck). Returns the run's result.
async function start(cx, id, manual, due = null) {
  if (bus.starting.has(id)) return;
  bus.starting.add(id);
  const base = { at: Date.now(), due, kind: manual ? "manual" : "scheduled" };
  try {
    let a = load().find((x) => x.id === id);
    if (!a) return;
    const spot = place(a);
    if (spot.error) return addRun(id, { ...base, result: "failed", note: spot.error });
    if (!manual) {
      const blocked = await precheck(a, spot.folder);
      if (blocked) return addRun(id, { ...base, result: "skipped", note: blocked });
    }
    a = load().find((x) => x.id === id) ?? a;

    // Continue the last run's session when asked and it's free.
    const last = a.lastTerminal ? liveTerm(a.lastTerminal) : null;
    const lastAgent = last ? agentOf(a.lastTerminal) : null;
    if (a.reuse && last && lastAgent) {
      if (lastAgent.status === "working" || lastAgent.status === "blocked") {
        return addRun(id, { ...base, result: "skipped", note: lastAgent.status === "blocked" ? "its last run is waiting for you" : "its last run is still working", terminal: a.lastTerminal });
      }
      // Checked just above; hc itself refuses a blocked agent and waits for an unfinished draft.
      const r = await hc(["send", a.lastTerminal, a.prompt]);
      if (r.code !== 0) {
        let why = firstLine(r.stderr) || firstLine(r.stdout);
        try { why = JSON.parse(why)?.error?.message ?? why; } catch {}
        return addRun(id, { ...base, result: "failed", note: why || "couldn't write to its session", terminal: a.lastTerminal });
      }
      return addRun(id, { ...base, result: "running", terminal: a.lastTerminal, turn: last.turn ?? 0, note: "same session" });
    }

    const argv = await agentArgv(a);
    const known = new Set(spaces().flatMap((s) => (s.tabs ?? []).map((t) => t.id)));
    const name = a.name || "Automation";
    if (spot.space) run("tab.new", { space: spot.space.id, name, folder: spot.folder, argv, task: a.prompt, focus: false });
    else run("space.new", { name, folder: spot.folder, tab: name, argv, task: a.prompt, focus: false });
    let address = null;
    for (let i = 0; i < 40 && !address; i++) {
      await pause(cx, 250);
      const tab = spaces().flatMap((s) => s.tabs ?? []).find((t) => !known.has(t.id) && t.name === name);
      address = tab ? panes().find((p) => p.tab === tab.id && p.terminal)?.terminal ?? null : null;
    }
    if (!address) return addRun(id, { ...base, result: "failed", note: "its terminal didn't open" });
    update(id, () => ({ lastTerminal: address }));
    if (a.closePrevious !== false && a.lastTerminal) retire(a.lastTerminal);
    if (!manual) notify({ title: `${name} started`, body: describe(a.schedule), timeout: 4000, action: { name: "agent.focus", args: { terminal: address } } });
    return addRun(id, { ...base, result: "running", terminal: address, turn: 0 });
  } catch (e) {
    return addRun(id, { ...base, result: "failed", note: firstLine(e?.message ?? e) });
  } finally {
    bus.starting.delete(id);
    cx.notify?.();
  }
}

// Running runs: done when the agent finished its turn, ended when its terminal did.
function follow() {
  for (const a of load()) {
    for (const r of a.runs ?? []) {
      if (r.result !== "running" || !r.terminal) continue;
      const term = liveTerm(r.terminal);
      if (!term) { setRun(a.id, r.id, { result: "ended", finished: Date.now() }); continue; }
      const agent = agentOf(r.terminal);
      const finished = agent && (agent.status === "done" || agent.status === "idle") && Number(term.turn ?? 0) > Number(r.turn ?? 0);
      const waiting = agent?.status === "blocked";
      if (finished) setRun(a.id, r.id, { result: "done", finished: Date.now(), waiting: false });
      else if (Boolean(r.waiting) !== waiting) setRun(a.id, r.id, { waiting });
    }
  }
}

// Starts what's due. nextAt is saved before starting, so nothing starts twice.
function tick(cx) {
  bus.beat = Date.now();
  follow();
  const now = Date.now();
  for (const a of load()) {
    if (!a.enabled) continue;
    const cron = cronOf(a.schedule);
    if (!cron) continue;
    if (!a.nextAt) { update(a.id, () => ({ nextAt: nextAfter(cron, now) })); continue; }
    if (now < a.nextAt) continue;
    const due = a.nextAt, late = now - due;
    update(a.id, () => ({ nextAt: nextAfter(cron, now) }));
    // A minute of slack: the check runs every few seconds, not on the minute.
    if (late > Math.max(60e3, (Number(a.grace) || 0) * 60e3)) {
      addRun(a.id, { at: now, due, kind: "scheduled", result: "skipped", note: `NerdLab wasn't open at ${when(due)} (${fmtLate(late)} late)` });
      continue;
    }
    start(cx, a.id, false, due);
  }
}

// ---- Dialog -------------------------------------------------------------

const blank = () => ({ id: `a${Date.now().toString(36)}`, name: "", prompt: "", agent: "claude", model: "",
  target: { kind: "folder", folder: "" }, schedule: { kind: "daily", time: "09:00", minute: 0, day: 1, cron: "0 9 * * 1-5" },
  enabled: false, precheck: "", precheckTimeout: 60, reuse: false, closePrevious: true, grace: 60, runs: [] });

const RESULT = {
  running: ["Running", "working"], done: ["Finished", "done"], ended: ["Ended", "muted"],
  failed: ["Failed", "blocked"], skipped: ["Skipped", "dim"],
};

export default class Automations extends View {
  init(_props, cx) {
    this.role = props()?.overlay ? "dialog" : "runner";
    if (this.role === "runner") {
      if (checking()) return;
      bus.owner = this;
      bus.starting = new Set();
      cx.timer.every(TICK_MS, (cx) => { if (bus.owner === this) tick(cx); });
      cx.spawn(async (cx) => {
        for (;;) {
          const command = await nextCommand();
          if (command === "open") openOverlay({ mod: SELF, kind: "dialog", width: 720, height: 640 });
          else if (command === "runRequested") {
            const request = shared(REQUEST);
            setShared(REQUEST, null);
            if (request?.id && Date.now() - Number(request.at ?? 0) < 30000) start(cx, request.id, true);
          }
        }
      });
      return;
    }
    this.space = typeof props()?.space === "string" ? props().space : null; // opened from a space's menu
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.step = "list";
    this.open = null; // whose history is shown
    this.error = null;
    this.confirmDelete = null;
    // Next runs and running states move on their own.
    if (!checking()) cx.timer.every(5000, (cx) => { if (this.step === "list") cx.notify(); });
  }

  close() { if (props()?.overlay) closeOverlay(props().overlay); }

  toggle(a, cx) {
    const enabled = !a.enabled;
    const cron = cronOf(a.schedule);
    if (enabled && !cron) { this.error = `"${a.name}" has no valid schedule: edit it first.`; cx.notify(); return; }
    update(a.id, () => ({ enabled, nextAt: enabled ? nextAfter(cron, Date.now()) : null }));
    this.error = null;
    cx.notify();
  }

  runNow(a, cx) {
    setShared(REQUEST, { id: a.id, at: Date.now() });
    run(`${SELF}.runRequested`);
    this.open = a.id;
    cx.notify();
  }

  edit(a, cx) {
    this.draft = JSON.parse(JSON.stringify(a ?? blank()));
    this.isNew = !a;
    if (!a && this.space) {
      const s = spaces().find((x) => x.id === this.space);
      if (s) this.draft.target = { kind: "space", space: s.id, name: s.name };
    }
    const d = this.draft;
    const field = (placeholder, value) => InputState.new({ placeholder, value: String(value ?? "") });
    this.inputs = {
      name: field("Name, e.g. Morning triage", d.name),
      folder: field("Folder on this computer", d.target.kind === "folder" ? d.target.folder : ""),
      model: field(d.agent === "codex" ? "Model (optional)" : "Model (optional), e.g. haiku", d.model),
      minute: field("0", d.schedule.minute ?? 0),
      time: field("09:00", d.schedule.time ?? "09:00"),
      cron: field("min hour day month weekday, e.g. 0 9 * * 1-5", d.schedule.cron ?? ""),
      precheck: field("Optional command, e.g. git diff --quiet origin/main", d.precheck),
    };
    this.prompt = TextareaState.new({ placeholder: "What the agent should do. It starts with this message.", ...(d.prompt ? { value: d.prompt } : {}) });
    for (const input of Object.values(this.inputs)) input.on("change", (_e, cx) => cx.notify());
    this.step = "edit";
    this.error = null;
    this.confirmDelete = null;
    cx.timer.after(50, () => this.inputs.name.focus());
    cx.notify();
  }

  // The draft with what's typed now.
  collect() {
    const i = this.inputs, d = this.draft;
    return { ...d, name: i.name.value().trim(), prompt: this.prompt.value().trim(), model: i.model.value().trim(),
      precheck: i.precheck.value().trim(),
      target: d.target.kind === "folder" ? { kind: "folder", folder: i.folder.value().trim().replace(/^"|"$/g, "") } : d.target,
      schedule: { ...d.schedule, minute: Number(i.minute.value()), time: i.time.value().trim(), cron: i.cron.value().trim() } };
  }

  saveDraft(cx) {
    const a = this.collect();
    const cron = cronOf(a.schedule);
    this.error = !a.name ? "Give it a name." : !a.prompt ? "Write what the agent should do."
      : a.target.kind === "folder" && !a.target.folder ? "Choose a folder." : a.target.kind === "space" && !a.target.space ? "Choose a space."
      : !cron ? (a.schedule.kind === "cron" ? "That cron expression isn't valid (5 fields: minute hour day month weekday)." : "Write the time as HH:MM (24 h).") : null;
    if (this.error) { cx.notify(); return; }
    const list = load();
    const next = { ...a, nextAt: a.enabled ? nextAfter(cron, Date.now()) : null };
    if (this.isNew) save([...list, { ...next, enabled: false, nextAt: null }]);
    else {
      const current = list.find((x) => x.id === a.id);
      // Runs and the session come from what's saved now, not from when editing began.
      save(list.map((x) => (x.id === a.id ? { ...next, enabled: current.enabled, nextAt: current.enabled ? nextAfter(cron, Date.now()) : null, runs: current.runs ?? [], lastTerminal: current.lastTerminal ?? null } : x)));
    }
    this.step = "list";
    this.handle.focus();
    cx.notify();
  }

  remove(id, cx) {
    if (this.confirmDelete !== id) { this.confirmDelete = id; cx.notify(); return; }
    save(load().filter((x) => x.id !== id));
    this.confirmDelete = null;
    this.step = "list";
    this.handle.focus();
    cx.notify();
  }

  back(cx) { this.step = "list"; this.error = null; this.confirmDelete = null; this.handle.focus(); cx.notify(); }

  // ---- Drawing

  button(t, id, label, kind, action, tip) {
    return div().id(id).flex_none().h(26).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .when(kind === "primary", (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(kind === "danger", (el) => el.border_1().border_color(t.blocked).text_color(t.blocked).hover((s) => s.bg(t.hover)))
      .when(kind === "plain", (el) => el.border_1().border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => action(cx)).child(label);
  }
  chip(t, id, label, on, action) {
    return div().id(id).flex_none().h(24).px(9).flex().items_center().rounded(12).cursor_pointer().text_size(11.5)
      .when(on, (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(!on, (el) => el.bg(t.raised).text_color(t.muted).hover((s) => s.bg(t.hover)))
      .on_click((_e, cx) => { action(cx); cx.notify(); }).child(label);
  }

  row(t, a) {
    const cron = cronOf(a.schedule);
    const last = (a.runs ?? [])[0];
    const [lastText, lastColor] = last ? RESULT[last.result] ?? ["?", "dim"] : ["Never ran", "dim"];
    const where = a.target?.kind === "space" ? `space ${a.target.name ?? "?"}` : a.target?.folder || "no folder";
    const open = this.open === a.id;
    return v_flex().flex_none().rounded(8).bg(t.raised).p(10).gap(6)
      .child(h_flex().gap(8).items_center()
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().text_size(13).font_medium().child(a.name || "Unnamed"))
          .child(div().truncate().text_size(11.5).text_color(t.muted).child([describe(a.schedule), (AGENTS.find(([k]) => k === a.agent)?.[1] ?? a.agent) + (a.model ? ` (${a.model})` : ""), where].join(" · ")))
          .child(h_flex().gap(6).text_size(11)
            .child(div().text_color(t[lastColor] ?? t.dim).child(last ? `${lastText}${last.waiting ? ", waiting for you" : ""} ${when(last.finished ?? last.at)}` : lastText))
            .child(div().text_color(t.dim).child(a.enabled && cron ? `· next ${when(a.nextAt ?? nextAfter(cron, Date.now()))}` : "· paused"))))
        .child(this.button(t, `auto-run-${a.id}`, "Run now", "plain", (cx) => this.runNow(a, cx), "Start it now, without its precheck"))
        .child(this.button(t, `auto-history-${a.id}`, open ? "Hide" : "History", "plain", (cx) => { this.open = open ? null : a.id; cx.notify(); }))
        .child(this.button(t, `auto-edit-${a.id}`, "Edit", "plain", (cx) => this.edit(a, cx)))
        .child(this.button(t, `auto-toggle-${a.id}`, a.enabled ? "On" : "Off", a.enabled ? "primary" : "plain", (cx) => this.toggle(a, cx), a.enabled ? "Pause it" : "Turn it on")))
      .when(open, (el) => el.child(this.history(t, a)));
  }

  history(t, a) {
    const runs = a.runs ?? [];
    return v_flex().gap(3).pt(4).border_t(1).border_color(t.border)
      .when(!runs.length, (el) => el.child(div().py(4).text_size(11.5).text_color(t.dim).child("No runs yet.")))
      .children(runs.map((r) => {
        const [text, color] = RESULT[r.result] ?? ["?", "dim"];
        const live = r.terminal && Boolean(liveTerm(r.terminal));
        return h_flex().id(`auto-run-row-${r.id}`).gap(8).items_center().text_size(11.5).py(2)
          .child(div().w(62).flex_none().text_color(t[color] ?? t.dim).font_medium().child(text))
          .child(div().w(96).flex_none().text_color(t.muted).child(when(r.at)))
          .child(div().w(62).flex_none().text_color(t.dim).child(r.kind === "manual" ? "by hand" : "scheduled"))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child([r.waiting ? "waiting for you" : null, r.note, r.finished ? `took ${fmtLate(Math.max(0, r.finished - r.at)) === "0 min" ? "under a minute" : fmtLate(r.finished - r.at)}` : null].filter(Boolean).join(" · ")))
          .when(live, (el) => el.child(this.button(t, `auto-go-${r.id}`, "Open", "plain", () => { this.close(); run("agent.focus", { terminal: r.terminal }); })));
      }));
  }

  renderList(t) {
    const all = load();
    const space = this.space ? spaces().find((s) => s.id === this.space) : null;
    const list = this.space ? all.filter((a) => a.target?.kind === "space" && a.target.space === this.space) : all;
    const runnerGone = !checking() && Date.now() - (bus.beat ?? 0) > 60e3;
    return v_flex().size_full().gap(10)
      .child(h_flex().flex_none().items_center().gap(8)
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().font_semibold().text_size(14).child("Automations"))
          .child(div().text_size(11.5).text_color(t.dim).child(space
            ? `Scheduled prompts for ${space.name}. New automations start in this space.`
            : "Prompts for Claude Code or Codex on a schedule, while NerdLab is open.")))
        .child(this.button(t, "auto-new", "New automation", "primary", (cx) => this.edit(null, cx))))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .when(runnerGone, (el) => el.child(div().p(8).rounded(6).bg(t.raised).text_size(11.5).text_color(t.ansi3)
        .child("This layout doesn't have the automations runner (a nerdlab-automations block), so nothing starts on schedule. The main and Nerds layouts have it.")))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("auto-list").size_full().overflow_y_scroll().gap(8)
          .when(!list.length, (el) => el.child(v_flex().py(30).gap(6).items_center().text_color(t.dim)
            .child(div().text_size(13).child(space ? `No automations for ${space.name} yet.` : "No automations yet."))
            .child(div().text_size(11.5).child("For example: every weekday at 9, ask Claude to summarize yesterday's commits."))))
          .children(list.map((a) => this.row(t, a))))
        .child(Scrollbar.vertical("auto-list").absolute().inset_0()))
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(11).text_color(t.dim).child("A finished run's tab closes when the next one starts. Claude asks for permissions as always: the Agent requests window shows them."))
        .child(this.button(t, "auto-close", "Close", "plain", () => this.close())));
  }

  renderEdit(t) {
    const d = this.draft, i = this.inputs, now = this.collect();
    const cron = cronOf(now.schedule);
    const next = cron ? nextAfter(cron, Date.now()) : null;
    const box = (input) => Input.new(input).h(30).px(9).items_center().rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground);
    const label = (text) => div().text_size(11.5).text_color(t.muted).font_medium().child(text);
    const section = (title, ...children) => v_flex().flex_none().gap(5).child(label(title)).children(children);
    const set = (patch) => (cx) => { this.draft = { ...this.draft, ...patch }; cx.notify(); };
    const schedule = (patch) => () => { this.draft = { ...this.draft, schedule: { ...this.collect().schedule, ...patch } }; };
    const local = spaces().filter((s) => !s.machine);
    const form = v_flex().id("auto-form").size_full().overflow_y_scroll().gap(12).pr(10)
      .child(section("Name", box(i.name)))
      .child(section("Prompt", Textarea.new(this.prompt).h(96).px(9).py(7).rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(section("Agent", h_flex().gap(6).items_center()
        .children(AGENTS.map(([key, name]) => this.chip(t, `auto-agent-${key}`, name, d.agent === key, set({ agent: key }))))
        .child(div().w(220).child(box(i.model)))))
      .child(section("Where", h_flex().gap(6).items_center()
        .child(this.chip(t, "auto-target-folder", "A folder", d.target.kind === "folder", set({ target: { kind: "folder", folder: i.folder.value() } })))
        .child(this.chip(t, "auto-target-space", "A space", d.target.kind === "space", () => {
          const s = local.find((x) => x.active) ?? local[0];
          this.draft = { ...this.draft, target: { kind: "space", space: s?.id ?? null, name: s?.name ?? null } };
        })),
      d.target.kind === "folder"
        ? h_flex().gap(6).items_center().child(div().flex_1().min_w(0).child(box(i.folder)))
          .child(this.button(t, "auto-browse", "Browse…", "plain", async (cx) => {
            const folder = await pickFolder({ prompt: "Choose" }).catch(() => null);
            if (folder) { i.folder.set_value(folder); cx.notify(); }
          }))
        : h_flex().gap(6).flex_wrap().children(local.slice(0, 24).map((s) => this.chip(t, `auto-space-${s.id}`, s.name, d.target.space === s.id,
          () => { this.draft = { ...this.draft, target: { kind: "space", space: s.id, name: s.name } }; })))))
      .child(section("When", h_flex().gap(6).items_center()
        .children(KINDS.map(([kind, name]) => this.chip(t, `auto-kind-${kind}`, name, d.schedule.kind === kind, schedule({ kind })))),
      h_flex().gap(6).items_center().flex_wrap()
        .when(d.schedule.kind === "hourly", (el) => el.child(div().text_size(12).text_color(t.muted).child("at minute")).child(div().w(60).child(box(i.minute))))
        .when(["daily", "weekdays", "weekly"].includes(d.schedule.kind), (el) => el.child(div().text_size(12).text_color(t.muted).child("at")).child(div().w(80).child(box(i.time))))
        .when(d.schedule.kind === "weekly", (el) => el.children(DAYS.map((name, day) => this.chip(t, `auto-day-${day}`, name, d.schedule.day === day, schedule({ day })))))
        .when(d.schedule.kind === "cron", (el) => el.child(div().w(300).child(box(i.cron))))
        .child(div().text_size(11.5).text_color(next ? t.dim : t.blocked).child(next ? `${describe(now.schedule)}, next ${when(next)}` : "Not a valid time yet"))))
      .child(section("Precheck", box(i.precheck),
        div().text_size(11).text_color(t.dim).child(`Runs in that folder${window()?.platform === "windows" ? " (PowerShell)" : ""} before each scheduled run: if it fails (exit code other than 0) or takes over ${d.precheckTimeout ?? 60} s, that run is skipped.`)))
      .child(section("If NerdLab was closed at that time", h_flex().gap(6).flex_wrap()
        .children(GRACES.map(([m, name]) => this.chip(t, `auto-grace-${m}`, m ? `Run up to ${name} late` : name, Number(d.grace) === m, set({ grace: m }))))))
      .child(section("Session", h_flex().gap(6).flex_wrap()
        .child(this.chip(t, "auto-fresh", "New terminal each run", !d.reuse, set({ reuse: false })))
        .child(this.chip(t, "auto-reuse", "Continue the last run's session", Boolean(d.reuse), set({ reuse: true })))
        .when(!d.reuse, (el) => el.child(this.chip(t, "auto-close-previous", "Close the last run's tab when it finished", d.closePrevious !== false, set({ closePrevious: d.closePrevious === false }))))));
    return v_flex().size_full().gap(10)
      .child(div().flex_none().font_semibold().text_size(14).child(this.isNew ? "New automation" : `Edit ${this.draft.name || "automation"}`))
      .child(div().relative().flex_1().min_h(0).child(form).child(Scrollbar.vertical("auto-form").absolute().inset_0()))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(this.isNew ? "It's created paused: turn it on in the list." : ""))
        .when(!this.isNew, (el) => el.child(this.button(t, "auto-delete", this.confirmDelete === d.id ? "Delete for good?" : "Delete", "danger", (cx) => this.remove(d.id, cx))))
        .child(this.button(t, "auto-cancel", "Cancel", "plain", (cx) => this.back(cx)))
        .child(this.button(t, "auto-save", "Save", "primary", (cx) => this.saveDraft(cx))));
  }

  render(_cx) {
    if (this.role === "runner") return div().id("nerdlab-automations-runner").size(0);
    const t = theme();
    return v_flex().id("nerdlab-automations").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        if (this.step === "edit") this.back(cx); else this.close();
        cx.stop_propagation();
      })
      .size_full().p(14).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(this.step === "edit" ? this.renderEdit(t) : this.renderList(t));
  }
}
