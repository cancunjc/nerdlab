// NerdLab: Sleep and wake Claude Code agents (ideas from Suspender and Kanso).
//
// Sleeping closes an idle (or confirmed) Claude Code agent's pane, keeping its
// session id, folder, title and how much memory it used. Waking opens a tab in
// the same space (or a new one in that folder) with `claude --resume <session>`.
// The watcher block (size 0, always shown) listens to the palette commands:
//   sleepAgent, sleepTab, sleepSpace, open, sleepRequested (nerdlab-resources).
// Overlay roles: panel (the list of sleeping agents) and confirm (busy agents).
//
// Auto-sleep (idea from Orca's agent hibernation, stablyai/orca, MIT; written
// anew), off by default, set in the Sleeping agents panel: a Claude Code agent
// that finished its turn, isn't pinned, has no live sub-agents, and whose tab
// nobody has looked at for N minutes (default 30) is put to sleep in place: a
// placeholder pane (role "placeholder") takes its spot, and when its tab is
// shown again the watcher resumes it there with claude --resume. Only sessions
// whose transcript exists are slept, so the resume has something to load.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, agents, focused, exec, home, appHome, readTextFile,
  notify, openOverlay, checking, window, knownAgents, shared, setShared, nextCommand } from "nerdlab";
import { inAccount } from "./argv.js";

const SELF = "nerdlab-sleep";
const RECORDS = "nerdlab.sleep.records";
const CLAUDE_LABEL = "nerdlab.claude";
const REQUEST = "nerdlab.sleep.request";
const WAKE = "nerdlab.sleep.wake";
const AUTO = "nerdlab.sleep.auto";
// Minutes the −/+ buttons step through (1 minute to 24 hours).
const STEPS = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1080, 1440];
const AUTO_CHECK_EVERY = 30; // seconds between auto-sleep checks
const bus = globalThis[Symbol.for("nerdlab.sleep")] ??= { busy: false };
bus.active ??= new Map(); // address -> last time it was working, waiting, shown or focused
bus.waking ??= new Set(); // record ids being woken in place
bus.failed ??= new Set(); // addresses whose placeholder couldn't be made: not tried again

function loadAuto() {
  const live = shared(AUTO);
  if (live && typeof live === "object") return live;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(AUTO) ?? "null"); } catch {}
  const value = { enabled: Boolean(saved?.enabled), minutes: STEPS.includes(saved?.minutes) ? saved.minutes : 30 };
  setShared(AUTO, value);
  return value;
}
function saveAuto(value) {
  setShared(AUTO, value);
  try { localStorage.setItem(AUTO, JSON.stringify(value)); } catch {}
}
const pause = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
const fmtMinutes = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);

// Tabs on screen now: the shown tab of the shown space.
function shownTabs() {
  return new Set(spaces().filter((s) => s.active).map((s) => s.tabs?.find((t) => t.active)?.id).filter(Boolean));
}

const labelValue = (term, key) => {
  const labels = term?.labels;
  if (!labels) return undefined;
  if (Array.isArray(labels)) return labels.find((s) => String(s).startsWith(`${key}=`))?.slice(key.length + 1);
  return labels[key];
};

function savedSession(term) {
  try {
    const value = JSON.parse(labelValue(term, CLAUDE_LABEL) ?? "null");
    return value && /^[0-9a-f-]{36}$/i.test(value.session ?? "") ? value : null;
  } catch { return null; }
}

// Closed but kept a minute for Undo close (src/nerdlab/app_window.rs): not running any more.
const isParked = (term) => Boolean(labelValue(term, "nerdlab.closed")) && !labelValue(term, "herdr.space");

function isClaudeForeground(fg) {
  return Boolean(fg) && (/^claude(\.exe)?$/i.test(fg.name ?? "")
    || (fg.argv ?? []).some((a) => /[\\/]@anthropic-ai[\\/]claude-code[\\/]/i.test(a)));
}

function isOpenCodeForeground(fg) {
  return Boolean(fg) && (/^opencode(\.exe|\.cmd|\.ps1)?$/i.test(fg.name ?? "")
    || (fg.argv ?? []).some((a) => /[\\/]@opencode[\\/]cli[\\/]/i.test(a)));
}

function agentProvider(a) {
  const kind = `${a?.app ?? ""} ${a?.program?.key ?? ""} ${a?.program?.name ?? ""}`.toLowerCase();
  if (kind.includes("claude")) return "claude";
  if (kind.includes("opencode")) return "opencode";
  const term = terminals().find((t) => t.address === a?.address);
  if (isClaudeForeground(term?.foreground)) return "claude";
  if (isOpenCodeForeground(term?.foreground)) return "opencode";
  return null;
}

const providerName = (p) => (p === "opencode" ? "OpenCode" : "Claude Code");
const resumeCommand = (r) => (r.provider === "opencode" ? "opencode --session" : "claude --resume");

// OpenCode's newest session in `folder`, asked straight to its CLI. Fallback for
// terminals where the core doesn't report session `records` yet (fresh OpenCode 2.x).
async function openCodeSessionIn(folder, hintTitle) {
  if (!folder) return null;
  try {
    const args = ["session", "list", "--format", "json", "-n", "40"];
    const r = window()?.platform === "windows"
      ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "& opencode " + args.join(" ")], { cwd: folder, timeout: 8000 })
      : await exec("opencode", args, { cwd: folder, timeout: 8000 });
    if (!r || r.code !== 0) return null;
    const list = JSON.parse(String(r.stdout ?? "").trim() || "[]");
    if (!Array.isArray(list)) return null;
    const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    const want = norm(folder);
    const same = list.filter((x) => x && typeof x.id === "string" && norm(x.directory) === want)
      .sort((x, y) => (Number(y.updated) || 0) - (Number(x.updated) || 0));
    if (!same.length) return null;
    const title = String(hintTitle ?? "").toLowerCase();
    const pick = (title && same.find((x) => x.title && title.includes(String(x.title).toLowerCase()))) || same[0];
    return { id: pick.id, title: pick.title ?? null, directory: pick.directory ?? folder };
  } catch { return null; }
}

// The saved session of a Claude Code or OpenCode agent.
// Claude: nerdlab-watch's label or ~/.claude/sessions/<pid>.json.
// OpenCode: the live session id(s) the core reports in the terminal's `records`,
// else the newest session of that folder from OpenCode's own session list.
async function sessionOf(a, provider) {
  const term = terminals().find((t) => t.address === a.address);
  if (!term || term.state !== "live") return null;
  if (provider === "opencode") {
    const folder = term.foreground?.cwd ?? term.cwd ?? null;
    const records = term.records && typeof term.records === "object" ? term.records : null;
    const entries = records ? Object.entries(records).filter(([id, v]) => typeof id === "string" && id
      && (!v || typeof v !== "object" || !v.app || String(v.app).toLowerCase().includes("opencode"))) : [];
    if (entries.length) {
      const [id, v] = entries[entries.length - 1];
      return { session: id, cwd: v?.cwd ?? folder, term, title: v?.title ?? null };
    }
    const found = await openCodeSessionIn(folder, a.title || a.pane_name || "");
    if (!found) return null;
    return { session: found.id, cwd: found.directory ?? folder, term, title: found.title };
  }
  const saved = savedSession(term);
  if (saved) return { session: saved.session, cwd: saved.cwd ?? null, term };
  const fg = term.foreground;
  if (!isClaudeForeground(fg) || !fg?.pid) return null;
  try {
    const raw = await readTextFile(`${home()}/.claude/sessions/${fg.pid}.json`);
    const j = raw ? JSON.parse(raw) : null;
    if (j && Number(j.pid) === Number(fg.pid) && /^[0-9a-f-]{36}$/i.test(j.sessionId ?? "")) {
      return { session: j.sessionId, cwd: j.cwd ?? fg.cwd ?? term.cwd ?? null, term };
    }
  } catch {}
  return null;
}

async function memoryOf(pid) {
  if (!pid) return null;
  try {
    if (window()?.platform === "windows") {
      const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `[Console]::Write((Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue).WorkingSet64)`], { timeout: 5000 });
      const n = Number((r.stdout ?? "").trim());
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    const r = await exec("ps", ["-o", "rss=", "-p", String(Number(pid))], { timeout: 5000 });
    const kb = Number((r.stdout ?? "").trim());
    return Number.isFinite(kb) && kb > 0 ? kb * 1024 : null;
  } catch { return null; }
}

const fmtMb = (bytes) => {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
};
const ago = (ms) => {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60e3));
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};

function loadRecords() {
  const live = shared(RECORDS);
  if (Array.isArray(live)) return live;
  try {
    const saved = JSON.parse(localStorage.getItem(RECORDS) ?? "[]");
    if (Array.isArray(saved)) { setShared(RECORDS, saved); return saved; }
  } catch {}
  return [];
}
function saveRecords(list) {
  setShared(RECORDS, list);
  try { localStorage.setItem(RECORDS, JSON.stringify(list)); } catch {}
}

function liveAgents(scope) {
  const context = focused();
  const space = spaces().find((s) => s.id === context?.space) ?? spaces().find((s) => s.active);
  if (!space) return { space: null, list: [] };
  const all = agents().filter((a) => !a.address.includes("/"));
  let list;
  if (scope === "agent") {
    const one = all.find((a) => a.focused) ?? all.find((a) => a.pane === context?.pane);
    list = one ? [one] : [];
  } else if (scope === "tab") {
    const tab = context?.tab ?? space.tabs?.find((t) => t.active)?.id;
    list = all.filter((a) => a.tab === tab);
  } else {
    list = all.filter((a) => a.space === space.id);
  }
  return { space, list };
}

// Resolve live agents, sessions and folders for the addresses being put to sleep.
async function prepare(addresses) {
  const items = [], skipped = [];
  for (const address of addresses) {
    const a = agents().find((x) => x.address === address);
    if (!a) { skipped.push({ address, why: "already closed" }); continue; }
    const provider = agentProvider(a);
    if (!provider) { skipped.push({ address, why: "not Claude Code or OpenCode" }); continue; }
    const session = await sessionOf(a, provider);
    if (!session) { skipped.push({ address, why: provider === "opencode" ? "no OpenCode session" : "no Claude session" }); continue; }
    const pane = panes().find((p) => p.pane === a.pane);
    const space = spaces().find((s) => s.id === a.space);
    const tab = space?.tabs?.find((t) => t.id === a.tab);
    const folder = pane?.cwd ?? session.cwd ?? space?.folder ?? null;
    const fallback = provider === "opencode" ? "OpenCode" : "Claude";
    const title = a.pane_name || (tab?.named ? tab.name : null) || a.title || session.title || pane?.name || fallback;
    items.push({ agent: a, provider, session: session.session, folder, title, spaceId: a.space, spaceName: a.space_name, status: a.status, term: session.term,
      account: provider === "claude" ? (session.term.labels?.["nerdlab.account"] || null) : null });
  }
  return { items, skipped };
}

// Put one agent to sleep in place: a placeholder pane takes its spot in the tab.
// `auto`: the agent was idle (resumes when its tab is shown); otherwise it
// stays asleep until Wake is clicked.
async function sleepInPlace(item, { auto = false, minutes = 0 }, cx) {
  const a = item.agent;
  const space = spaces().find((s) => s.id === a.space);
  const tab = space?.tabs?.find((t) => t.id === a.tab);
  const memory = await memoryOf(item.term?.foreground?.pid ?? item.term?.pid);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const before = new Set(panes().filter((p) => p.mod === SELF).map((p) => p.pane));
  run("pane.split", { direction: "right", pane: a.pane, mod: SELF,
    // `folder`: the space keeps its name, folder and branch with no terminal left in it.
    props: { role: "placeholder", id, folder: item.folder ?? undefined } });
  // Mods see the new pane once the app publishes it: wait for it (up to 2 s).
  let placeholder = null;
  for (let i = 0; i < 20 && !placeholder; i++) {
    await pause(cx, 100);
    placeholder = panes().find((p) => p.mod === SELF && p.tab === a.tab && !before.has(p.pane))?.pane ?? null;
  }
  if (!placeholder) {
    bus.failed.add(a.address);
    notify({ title: "Couldn't sleep an agent", body: `${item.title}: no room for its placeholder.`, level: "warning", timeout: 5000 });
    return null;
  }
  const alone = (tab?.panes ?? 2) <= 1;
  const renamed = Boolean(tab && !tab.named && alone);
  const record = {
    id, address: a.address, pane: a.pane ?? null, title: item.title, provider: item.provider ?? "claude",
    spaceId: item.spaceId, spaceName: item.spaceName, folder: item.folder, session: item.session, account: item.account,
    sleptAt: Date.now(), memory, auto, idleMinutes: auto ? minutes : undefined, tabId: a.tab, placeholder, renamedTab: renamed,
  };
  saveRecords([record, ...loadRecords()].slice(0, 100));
  // End it now (frees its memory at once, and Undo close can't bring back a stale copy).
  run("terminal.kill", { terminal: a.address });
  run("pane.close", { pane: a.pane });
  if (renamed) run("tab.rename", { id: a.tab, name: `💤 ${item.title}` });
  return record;
}

async function sleepItems(items, cx) {
  if (bus.busy || !items.length) return;
  bus.busy = true;
  try {
    let freed = 0, slept = 0;
    for (const item of items) {
      const record = await sleepInPlace(item, { auto: false }, cx);
      if (!record) continue;
      slept++;
      if (record.memory) freed += record.memory;
    }
    if (!slept) return;
    notify({
      title: `Slept ${slept} agent${slept === 1 ? "" : "s"}`,
      body: `${freed ? `About ${fmtMb(freed)} freed. ` : ""}Wake it from its pane or "Sleeping agents…".`,
      timeout: 5000,
      level: "success",
    });
    cx?.notify?.();
  } finally {
    bus.busy = false;
  }
}

// Which of these Claude sessions have a transcript under <config>/projects (what --resume loads).
async function withTranscript(sessions, configDir) {
  const ids = sessions.filter((s) => /^[0-9a-f-]{36}$/i.test(s));
  if (!ids.length) return new Set();
  const dir = configDir || `${home()}/.claude`;
  try {
    if (window()?.platform === "windows") {
      const list = ids.map((s) => `'${s}'`).join(",");
      const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        `foreach ($s in @(${list})) { if (Test-Path -Path (Join-Path '${dir.replace(/'/g, "''")}' "projects\\*\\$s.jsonl")) { $s } }`], { timeout: 15000 });
      return new Set((r.stdout ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
    }
    const r = await exec("sh", ["-c", `for s in "$@"; do ls "$0"/projects/*/"$s".jsonl >/dev/null 2>&1 && echo "$s"; done`, dir, ...ids], { timeout: 15000 });
    return new Set((r.stdout ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean));
  } catch { return new Set(); }
}

// Remember who's active: working or waiting agents and agents on screen reset their idle clock.
function trackActivity() {
  const now = Date.now();
  const shown = shownTabs();
  for (const a of agents()) {
    if (a.address.includes("/")) continue;
    if (a.status === "working" || a.status === "blocked" || a.focused || shown.has(a.tab) || !bus.active.has(a.address)) {
      bus.active.set(a.address, now);
    }
  }
}

// Agents that may sleep now (see the header for the rules).
function autoCandidates(minutes) {
  const now = Date.now();
  const shown = shownTabs();
  const live = terminals();
  // Automations that continue their last session need that terminal (nerdlab-automations).
  const automations = shared("nerdlab.automations");
  const reused = new Set((Array.isArray(automations) ? automations : []).filter((x) => x?.enabled && x.reuse).map((x) => x.lastTerminal));
  return agents().filter((a) => {
    if (reused.has(a.address)) return false;
    if (a.address.includes("/") || a.pinned || a.focused || shown.has(a.tab) || bus.failed.has(a.address)) return false;
    if (a.status !== "done" && a.status !== "idle") return false;
    if (!agentProvider(a)) return false;
    if (live.some((t) => t.parent === a.address && t.state === "live")) return false;
    const since = Math.max(bus.active.get(a.address) ?? now, a.since ?? 0);
    return now - since >= minutes * 60e3;
  });
}

async function autoSleep(cx) {
  const auto = loadAuto();
  if (!auto.enabled || bus.busy) return;
  const candidates = autoCandidates(auto.minutes);
  if (!candidates.length) return;
  const { items } = await prepare(candidates.map((a) => a.address));
  const resumable = await withTranscript(items.filter((x) => x.provider === "claude").map((x) => x.session));
  // Check again: one may have started working or been shown while we looked.
  const still = new Set(autoCandidates(auto.minutes).map((a) => a.address));
  const ready = items.filter((x) => (x.provider === "opencode" || resumable.has(x.session)) && still.has(x.agent.address));
  for (const item of ready) await hibernate(item, auto.minutes, cx);
}

async function hibernate(item, minutes, cx) {
  if (bus.busy) return;
  bus.busy = true;
  try {
    const record = await sleepInPlace(item, { auto: true, minutes }, cx);
    if (!record) return;
    notify({
      title: `Slept ${item.title}`,
      body: `Idle for ${fmtMinutes(minutes)}${record.memory ? `, about ${fmtMb(record.memory)} freed` : ""}. It resumes when you open its tab.`,
      timeout: 5000,
    });
    cx?.notify?.();
  } finally {
    bus.busy = false;
  }
}

const recordArgv = async (record) => {
  const launchers = await knownAgents().catch(() => []);
  if (record.provider === "opencode") {
    const launcher = launchers.find((a) => String(a.key ?? "").toLowerCase() === "opencode" || String(a.name ?? "").toLowerCase().includes("opencode"))?.run;
    return [...(launcher?.length ? launcher : ["opencode"]), "--session", record.session];
  }
  const launcher = launchers.find((a) => a.key === "claude")?.run;
  const argv = [...(launcher?.length ? launcher : ["claude"]), "--resume", record.session];
  // Back in the Claude account it was using, if another one is chosen now (nerdlab-accounts).
  const chosen = shared("nerdlab.claude.accounts")?.active ?? null;
  if (record.account === undefined || record.account === chosen) return argv;
  const windows = window()?.platform === "windows", slash = windows ? "\\" : "/";
  return inAccount(argv, record.account ? [appHome(), "claude-accounts", record.account].join(slash) : null, windows);
};

// Resume an auto-slept agent where its placeholder is (the placeholder goes).
async function wakeInPlace(record, cx) {
  if (bus.waking.has(record.id)) return;
  bus.waking.add(record.id);
  try {
    const argv = await recordArgv(record);
    if (!panes().some((p) => p.pane === record.placeholder)) return;
    run("pane.focus", { pane: record.placeholder });
    run("terminal.open", { argv, folder: record.folder ?? undefined, place: "right", name: record.title });
    run("pane.close", { pane: record.placeholder });
    if (record.renamedTab) run("tab.rename", { id: record.tabId, name: "" });
    saveRecords(loadRecords().filter((r) => r.id !== record.id));
    cx?.notify?.();
  } finally {
    bus.waking.delete(record.id);
  }
}

// Placeholders no record points to any more (dismissed, resumed elsewhere, or made by a
// sleep that failed half-way) close themselves once seen twice in a row. Closing a tab's
// last pane would close the tab (or ask to close the space), so a placeholder alone in its
// tab closes that tab only when its space has others, and otherwise stays.
function sweepPlaceholders() {
  if (bus.busy || bus.waking.size) return;
  const wanted = new Set(loadRecords().map((r) => r.placeholder).filter(Boolean));
  const all = panes();
  const stray = all.filter((p) => p.mod === SELF && !wanted.has(p.pane));
  const previous = bus.stray ?? new Set();
  bus.stray = new Set(stray.map((p) => p.pane));
  for (const p of stray) {
    if (!previous.has(p.pane)) continue;
    if (all.some((q) => q.tab === p.tab && q.pane !== p.pane)) { run("pane.close", { pane: p.pane }); continue; }
    const space = spaces().find((s) => s.tabs?.some((t) => t.id === p.tab));
    if ((space?.tabs?.length ?? 0) > 1) run("tab.close", { id: p.tab, confirmed: true });
  }
}

// Auto-slept agents whose tab is on screen again wake where they were.
function wakeShown(cx) {
  const records = loadRecords().filter((r) => r.placeholder && r.auto);
  if (!records.length) return;
  const shown = shownTabs();
  const all = panes();
  for (const record of records) {
    const pane = all.find((p) => p.pane === record.placeholder);
    if (pane && shown.has(pane.tab)) wakeInPlace(record, cx);
  }
}

async function startSleep(scope, cx) {
  const { list } = liveAgents(scope);
  if (!list.length) {
    notify({ title: "Nothing to sleep", body: scope === "agent" ? "No agent in focus." : "No agents here.", timeout: 3500 });
    return;
  }
  const sleepable = list.filter((a) => agentProvider(a));
  if (!sleepable.length) {
    notify({ title: "Nothing to sleep", body: "Only Claude Code and OpenCode agents can be resumed after sleep.", timeout: 3500 });
    return;
  }
  await sleepAddresses(list.map((a) => a.address), scope, cx);
}

// Sleep these agents (by address): asks first when any is working or waiting.
async function sleepAddresses(addresses, scope, cx) {
  const { items, skipped } = await prepare(addresses);
  if (!items.length) {
    notify({ title: "Nothing to sleep", body: "No live Claude or OpenCode session to remember here.", timeout: 3500 });
    return;
  }
  if (skipped.length) {
    notify({ title: `Skipped ${skipped.length} agent${skipped.length === 1 ? "" : "s"}`, body: skipped.map((s) => s.why).join(", "), timeout: 4000 });
  }
  const busy = items.some((x) => x.status === "working" || x.status === "blocked");
  if (busy) {
    openOverlay({
      mod: SELF, kind: "dialog", width: 460, height: 300,
      props: { role: "confirm", scope, addresses: items.map((x) => x.agent.address) },
    });
    return;
  }
  await sleepItems(items, cx);
}

function openPanel() {
  openOverlay({ mod: SELF, kind: "dialog", width: 580, height: 560, props: { role: "panel" } });
}

async function wake(record, cx) {
  if (!record?.session) return;
  if (record.placeholder && panes().some((p) => p.pane === record.placeholder)) {
    await wakeInPlace(record, cx);
    return;
  }
  const argv = await recordArgv(record);
  const space = spaces().find((s) => s.id === record.spaceId && !s.machine);
  if (space) {
    run("tab.new", { space: space.id, name: record.title, folder: record.folder, argv, focus: true });
  } else {
    run("space.new", { name: record.spaceName || undefined, folder: record.folder, tab: record.title, argv, focus: true });
  }
  saveRecords(loadRecords().filter((r) => r.id !== record.id));
  cx?.notify?.();
}

// A button's wake: the always-there copy does it, so closing the button's pane or window can't stop
// it half-way. A layout without that copy does it right here.
function askWake(record, cx) {
  if (!bus.owner) return void wake(record, cx);
  const left = shared(WAKE); // clicked before this one and not picked up yet
  const before = left && Date.now() - Number(left.at ?? 0) < 30000 && Array.isArray(left.ids) ? left.ids : [];
  setShared(WAKE, { ids: [...before, record.id], at: Date.now() });
  run("nerdlab-sleep.wakeRequested");
}

// Wake records named by another mod (the empty desk in the office) in shared(WAKE).
async function wakeRequested(request, cx) {
  const ids = Array.isArray(request?.ids) ? request.ids.map(String) : [];
  for (const id of ids) {
    const record = loadRecords().find((r) => r.id === id);
    if (record) await wake(record, cx);
  }
}

const button = (t, id, label, primary, action) =>
  div().id(id).h(26).px(9).flex().items_center().rounded(6).cursor_pointer().text_size(11.5)
    .when(primary, (el) => el.bg(t.accent).text_color(t.accent_foreground))
    .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover)))
    .on_click(action).child(label);

export default class Sleep extends View {
  init(_props, cx) {
    const p0 = props() ?? {};
    // `mod.open` without role props opens the overlay as the sleeping-agents panel too.
    this.role = p0.role ?? (p0.overlay ? "panel" : null);
    if (this.role === "placeholder") return;
    if (!this.role) {
      if (checking()) return;
      loadRecords();
      cx.spawn(async (cx) => {
        for (;;) {
          const command = await nextCommand();
          // One that fails must not end the loop: the next command would go unheard.
          try {
            if (command === "sleepAgent") await startSleep("agent", cx);
            else if (command === "sleepTab") await startSleep("tab", cx);
            else if (command === "sleepSpace") await startSleep("space", cx);
            else if (command === "open") openPanel();
            else if (command === "sleepRequested") {
              // Another mod (nerdlab-resources) names the agents in shared(REQUEST).
              const request = shared(REQUEST);
              setShared(REQUEST, null);
              const addresses = Array.isArray(request?.addresses) ? request.addresses.map(String) : [];
              if (!addresses.length || Date.now() - Number(request.at ?? 0) >= 30000) continue;
              if (request.confirmed) await sleepItems((await prepare(addresses)).items, cx);
              else await sleepAddresses(addresses, "agent", cx);
            } else if (command === "wakeRequested") {
              const request = shared(WAKE);
              setShared(WAKE, null);
              if (request && Date.now() - Number(request.at ?? 0) < 30000) await wakeRequested(request, cx);
            }
          } catch (e) { notify({ title: "Sleep failed", body: String(e?.message ?? e), level: "error" }); }
        }
      });
      loadAuto();
      bus.owner = this;
      bus.busy = false; // the copy before this one may have closed half-way
      bus.waking.clear();
      let ticks = 0;
      cx.timer.every(1000, (cx) => {
        if (bus.owner !== this) return;
        trackActivity();
        wakeShown(cx);
        if (++ticks % AUTO_CHECK_EVERY === 0) autoSleep(cx);
      });
      cx.timer.every(5000, (cx) => {
        if (bus.owner === this) sweepPlaceholders();
        const records = loadRecords();
        if (!records.length) return;
        const liveSessions = new Set(terminals().filter((t) => t.state === "live" && !isParked(t))
          .map(savedSession).filter(Boolean).map((s) => s.session));
        // A just-slept agent's terminal can still look live for a moment.
        const kept = records.filter((r) => Date.now() - r.sleptAt < 15000 || !liveSessions.has(r.session));
        if (kept.length !== records.length) { saveRecords(kept); cx.notify(); }
      });
      return;
    }
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.confirmAgents = props()?.addresses ?? [];
    if (this.role === "confirm") {
      this.pending = true;
      this.selected = this.confirmAgents.map((address) => agents().find((a) => a.address === address)).filter(Boolean);
      cx.timer.every(1000, (cx) => { if (this.pending) cx.notify(); });
    }
    if (this.role === "panel" && !checking()) loadRecords();
  }

  close() {
    if (bus.owner === this) bus.owner = null;
    if (props()?.overlay) closeOverlay(props().overlay);
  }

  header(t, title, subtitle) {
    return v_flex().flex_none().gap(3)
      .child(div().font_semibold().text_size(14).text_color(t.foreground).child(title))
      .when(Boolean(subtitle), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(subtitle)));
  }

  renderPanel(t, cx) {
    const records = loadRecords().slice().sort((a, b) => b.sleptAt - a.sleptAt);
    const total = records.reduce((n, r) => n + (r.memory ?? 0), 0);
    const row = (r) => h_flex().id(`sleep-row-${r.id}`).flex_none().gap(10).items_center().p(9).rounded(8).bg(t.raised)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(r.title || providerName(r.provider)))
          .child(div().flex_none().px(5).h(16).flex().items_center().rounded(4).bg(t.hover).text_size(9.5).text_color(t.muted).child(providerName(r.provider)))
          .when(Boolean(r.memory), (el) => el.child(div().flex_none().text_size(11).text_color(t.ansi2).child(`~${fmtMb(r.memory)}`))))
        .child(div().text_size(11).text_color(t.dim).truncate()
          .child([r.spaceName, r.folder, `slept ${ago(r.sleptAt)}`].filter(Boolean).join(" · ")))
        .child(div().text_size(10).text_color(t.dim).truncate().child([`session ${r.session}`,
          r.auto ? `auto-slept after ${fmtMinutes(r.idleMinutes ?? 30)} idle${panes().some((p) => p.pane === r.placeholder) ? ", resumes when its tab is opened" : ""}` : null]
          .filter(Boolean).join(" · "))))
      .child(button(t, `sleep-wake-${r.id}`, "Wake", true, (_e, cx) => askWake(r, cx)))
      .child(button(t, `sleep-dismiss-${r.id}`, "Dismiss", false, (_e, cx) => {
        saveRecords(loadRecords().filter((x) => x.id !== r.id));
        cx.notify();
      }));
    return v_flex().id("nerdlab-sleep-panel").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).child(this.header(t, "Sleeping agents",
          "Closed to free memory. Wake resumes Claude Code with claude --resume or OpenCode with opencode --session, in the same space and folder.")))
        .when(total > 0, (el) => el.child(div().px(7).py(2).rounded(5).bg(t.raised).text_size(11).text_color(t.ansi2).child(`~${fmtMb(total)} freed`))))
      .child(this.renderAuto(t))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("sleep-list").size_full().overflow_y_scroll().gap(7)
          .when(records.length === 0, (el) => el.child(div().py(18).items_center().text_center().text_size(12).text_color(t.dim)
            .child("No sleeping agents. Use the palette: Sleep: agent, Sleep: tab or Sleep: space.")))
          .children(records.map(row)))
        .child(Scrollbar.vertical("sleep-list").absolute().inset_0()))
      .child(h_flex().flex_none().justify_between().text_size(11).text_color(t.dim)
        .child(div().child("Wake resumes it in its sleeping pane, or reopens it in its space (or a new space at that folder)."))
        .child(button(t, "sleep-close", "Close", false, () => this.close())));
  }

  // Auto-sleep switch and idle time (stored with the records, shared by every copy).
  renderAuto(t) {
    const auto = loadAuto();
    const at = STEPS.indexOf(auto.minutes);
    const step = (by) => (_e, cx) => {
      const next = STEPS[Math.max(0, Math.min(STEPS.length - 1, at + by))];
      saveAuto({ ...auto, minutes: next });
      cx.notify();
    };
    const small = (id, label, enabled, action) => div().id(id).size(22).flex().items_center().justify_center().rounded(5)
      .border_1().border_color(t.border).text_size(13)
      .when(enabled, (el) => el.cursor_pointer().text_color(t.foreground).hover((s) => s.bg(t.hover)).on_click(action))
      .when(!enabled, (el) => el.text_color(t.dim))
      .child(label);
    return h_flex().id("sleep-auto").flex_none().gap(8).items_center().p(9).rounded(8).bg(t.raised)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(12.5).font_medium().child("Auto-sleep idle agents"))
        .child(div().text_size(11).text_color(t.dim).child(auto.enabled
          ? `Claude Code and OpenCode agents that finished and sit in tabs you haven't opened for ${fmtMinutes(auto.minutes)} sleep in place; opening the tab resumes them.`
          : "Off. When on, finished Claude Code and OpenCode agents in tabs you don't look at sleep after a while and resume when you open the tab.")))
      .child(small("sleep-auto-less", "−", auto.enabled && at > 0, step(-1)))
      .child(div().w(70).flex_none().text_center().text_size(12).text_color(auto.enabled ? t.foreground : t.dim).child(fmtMinutes(auto.minutes)))
      .child(small("sleep-auto-more", "+", auto.enabled && at < STEPS.length - 1, step(1)))
      .child(button(t, "sleep-auto-toggle", auto.enabled ? "On" : "Off", auto.enabled, (_e, cx) => {
        saveAuto({ ...auto, enabled: !auto.enabled });
        cx.notify();
      }));
  }

  // The pane an auto-slept agent left: it wakes on its own when its tab is shown.
  renderPlaceholder(t) {
    const id = props()?.id;
    const record = loadRecords().find((r) => r.id === id);
    return v_flex().id("nerdlab-sleep-placeholder").size_full().items_center().justify_center().gap(8).p(20)
      .bg(t.background).text_color(t.foreground)
      .child(div().text_size(30).child("💤"))
      .child(div().font_semibold().text_size(14).child(record ? `${record.title} is asleep` : "Nothing sleeping here"))
      .child(div().text_size(12).text_color(t.dim).text_center().max_w(420).child(record
        ? (record.auto
          ? `Idle for ${fmtMinutes(record.idleMinutes ?? 30)}${record.memory ? `, about ${fmtMb(record.memory)} freed` : ""}. It resumes here with ${resumeCommand(record)} when this tab is shown.`
          : `${providerName(record.provider)} session saved${record.memory ? `, about ${fmtMb(record.memory)} freed` : ""}. Wake resumes it here with ${resumeCommand(record)}.`)
        : "Its agent was resumed somewhere else. This pane closes by itself."))
      .when(Boolean(record), (el) => el.child(button(t, "sleep-placeholder-wake", "Wake now", true, (_e, cx) => askWake(record, cx))));
  }

  renderConfirm(t, cx) {
    const list = this.pending ? (this.selected ?? []).map((a) => agents().find((x) => x.address === a.address) ?? a) : [];
    const busy = list.filter((a) => a.status === "working" || a.status === "blocked").length;
    const line = (a) => h_flex().gap(8).items_center().text_size(12)
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`${a.pane_name || a.title || "Claude"} · ${a.space_name || ""}`))
      .child(div().flex_none().text_size(11).text_color(a.status === "blocked" ? t.blocked : a.status === "working" ? t.working : t.dim).child(a.status ?? "?"));
    return v_flex().id("nerdlab-sleep-confirm").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(this.header(t, `Sleep ${list.length} agent${list.length === 1 ? "" : "s"}?`,
        busy ? `${busy} ${busy === 1 ? "is" : "are"} working or waiting: its turn stops now. The session is saved and can be resumed with Wake.` : "Their panes close now; Wake resumes them."))
      .child(v_flex().flex_1().min_h(0).overflow_y_scroll().gap(6).children(list.map(line)))
      .child(h_flex().flex_none().justify_end().gap(8)
        .child(button(t, "sleep-cancel", "Cancel", false, () => this.close()))
        .child(button(t, "sleep-confirm-go", "Sleep", true, (_e, cx) => {
          // The always-there copy does it: closing this dialog would stop it half-way.
          setShared(REQUEST, { addresses: (this.selected ?? []).map((a) => a.address), at: Date.now(), confirmed: true });
          run("nerdlab-sleep.sleepRequested");
          this.close();
        })));
  }

  render(cx) {
    const t = theme();
    if (this.role === "panel") return this.renderPanel(t, cx);
    if (this.role === "confirm") return this.renderConfirm(t, cx);
    if (this.role === "placeholder") return this.renderPlaceholder(t);
    return div().id("nerdlab-sleep-block").size(0);
  }
}
