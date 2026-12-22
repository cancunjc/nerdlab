// Agents in grouped or priority views; parents take their most urgent sub-agent's place.
// A viewed done agent stays in Done until left.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, settings, openOverlay, closeOverlay, props, window, layout, appHome, home, exec, readTextFile, writeTextFile, watchFolder, nextCommand, hc, knownAgents, checking, layoutOptions } from "nerdlab";
import { figureFor } from "./figures.js";
import { agentOf, speciesOf, duckWidth, duckMood, mood, IDLE_SNOOZE, IDLE_URGE, DUCK_CENTER } from "./duck.js";
import { castSpecies, loadCast, assignCast, castFurniture } from "./cutout.js"; // Nerds: cut-out cast
import { scene, sceneLayout, yHorizon, phaseOf } from "./scene.js";
import { Visitors, CAT_W, CAT_H } from "./visitors.js"; // NERDLAB: birds, a plane, a UFO, the lady with the water and the kitten
// NERDLAB: a break walks to the cooler and back (ms each way); neighbours cheer a finished desk this long; tired after this much work.
const BREAK_WALK = 2400, CHEER_MS = 7000, TIRED_MS = 2 * 3600000;
// NERDLAB: git is asked again after this long even if no file change was seen: a watched repo, any other folder.
const RESCAN_WATCHED = 5 * 60000, RESCAN = 60000, SCAN_PAUSE = 3000;
import AgentMenu from "./agent-menu.js"; // NERDLAB: right-click menu for one agent
import { nerdlabContext } from "./nerdlab.js"; // NERDLAB: context used
import { snapshot, clashes, hire, agentTaskArgv } from "./crew.js";
import { bootstrapWorktree } from "./worktree-setup.js";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

import { planWalk } from "./walk.js"; // NERDLAB: walks around the other desks to the cooler

// The figure editor, as a dialog; `space` opens it on that space's pick.
// NERDLAB: the right-click menu of one agent, at the pointer.
const openAgentMenu = (address) => openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 300, height: 396, props: { agentMenu: true, address } });
// NERDLAB: sleeping agents (nerdlab-sleep) leave their desk empty in the office; clicking it wakes them.
const fmtFreed = (bytes) => {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
};
const wakeSleeper = (id) => {
  setShared("nerdlab.sleep.wake", { ids: [id], at: Date.now() });
  run("nerdlab-sleep.wakeRequested");
};
const openSleepMenu = (sleepId) => openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 270, height: 170, props: { agentMenu: true, sleepId } });
// NERDLAB: the desk tooltip (variant A: taped paper card) with live Resources RAM/CPU. nerdlab-resources samples (a
// PowerShell each time) only while asked.
const askResources = () => setShared("nerdlab.resources.asked", Date.now());
const TIP_STATES = {
  working: { paper: "#fdf3dc", ink: "#2a1a14", get accent() { return th().ansi4; }, label: "WORKING" },
  blocked: { paper: "#f6b3c2", ink: "#2a0f16", accent: "#e5484d", label: "NEEDS YOU" },
  done: { paper: "#fdf3dc", ink: "#2a1a14", accent: "#46a758", label: "SHIPPED" },
  idle: { paper: "#cfc6b4", ink: "#5c4b3b", get accent() { return th().ansi15; }, label: "ON BREAK" },
  clash: { paper: "#fdf3dc", ink: "#2a1a14", accent: "#f9b84a", label: "CLASH" },
  sleeping: { paper: "#e6ddca", ink: "#5c4b3b", accent: "#cba6f7", label: "SLEEPING" },
};
const tipPctInk = (p) => (p >= 80 ? "#b3243b" : p >= 60 ? "#9a6400" : "#2a1a14");
const tipPctFill = (p) => (p >= 80 ? "#e5484d" : p >= 60 ? "#e8a23b" : "#46a758");

// NERDLAB: timed walk segments for a break: each leg takes its share of BREAK_WALK, out and back.
function timedWalk(legs, startAt) {
  if (!legs.length) return [];
  const total = legs.reduce((n, l) => n + l.len, 0);
  if (total <= 0) return [];
  const out = [];
  let acc = 0, prev = 0;
  for (let i = 0; i < legs.length; i++) {
    acc += (legs[i].len / total) * BREAK_WALK;
    const end = i === legs.length - 1 ? BREAK_WALK : Math.round(acc);
    out.push({ at: startAt + prev, left: legs[i].to.left, top: legs[i].to.top, ms: Math.max(40, end - prev) });
    prev = end;
  }
  return out;
}
function walkPlan(route, out) {
  if (!route || route.length < 2) return null;
  const legs = [];
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const len = Math.hypot(b.left - a.left, b.top - a.top);
    if (len > 0.01) legs.push({ from: a, to: b, len });
  }
  if (!legs.length) return null;
  const there = timedWalk(legs, out.at);
  const back = timedWalk(legs.slice().reverse().map((l) => ({ from: l.to, to: l.from, len: l.len })), out.until);
  return { steps: [...there, ...back], end: out.until + BREAK_WALK };
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l + 2).right(r + 2).top(t).bottom(b).bg(c),
  div().absolute().left(l).right(r).top(t + 2).bottom(b + 2).bg(c),
];
const box = (frame, fill, shadow) => [
  ...notch(shadow, [2, 0, 2, 0]),
  ...notch(frame, [0, 2, 0, 2]),
  ...notch(fill, [2, 4, 2, 4]),
];

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// NERDLAB: the office sits under the spaces (dock "sidebar") or in the Team panel (dock "team", node "team").
// Hidden copies stay alive, so only the docked one on screen works; a copy without a dock always works.
const awakeIn = (dock) => { const team = find(layout(), "team"); return (dock === "team") === Boolean(team && !team.hidden); };

// A cx whose timers and tasks (and theirs, all the way down) land in `tasks`, to cancel them at once.
// Timer ticks also skip while `awake()` is false, so two copies never overlap during a switch.
// NERDLAB: repeating ticks (git scans, session reads, animations) also skip while the window is
// minimized or hidden; one-shot timers still fire, so a walk or a hint always ends. Desk states
// are tracked on render, not on a tick, so nothing that happens meanwhile is missed.
function tracked(cx, tasks, awake) {
  const keep = (task) => {
    if (tasks.length > 200) tasks.splice(0, tasks.length, ...tasks.filter((x) => !x.is_done()));
    tasks.push(task);
    return task;
  };
  const wrap = (body) => (c) => body(tracked(c, tasks, awake));
  const tick = (body) => (c) => { if (awake()) return body(tracked(c, tasks, awake)); };
  const shownTick = (body) => (c) => { if (window()?.visible !== false && awake()) return body(tracked(c, tasks, awake)); };
  const timer = {
    every: (ms, body, opts) => keep(cx.timer.every(ms, shownTick(body), opts)),
    after: (ms, body, opts) => keep(cx.timer.after(ms, tick(body), opts)),
  };
  return new Proxy(cx, {
    get: (target, key) => key === "timer" ? timer
      : key === "spawn" ? (body, opts) => keep(target.spawn(wrap(body), opts))
      : typeof target[key] === "function" ? target[key].bind(target) : target[key],
  });
}

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  const telling = live && live !== prog && !/^[~/]|^[A-Za-z]:\\/.test(live) && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

// How much is going on at each desk, from any agent that reports it: Hermes through its plugin, Claude Code through a hook
// (see README). Interns: running sub-agents (agent.threads) plus the live child terminals the agent started with `hc run`
// (each in its own species and mood). Runners and the server rack: shell work (agent.jobs: commands in flight plus background
// processes). A job turns amber past a minute: agent.jobs_long says how many, or agent.jobs_started lists start times (ms)
// for reporters that only run when a job starts or ends.
function activityAll(all) {
  return new Map(all.map((k) => {
    const labels = k.labels ?? {};
    const n = (v) => { const x = Number.parseInt(v, 10); return Number.isFinite(x) && x > 0 ? x : 0; };
    const kids = all.filter((c) => c.parent === k.address && c.state === "live");
    // Interns are the little orange Claude crab, not a shrunken cast member.
    const interns = [
      ...Array.from({ length: Math.min(n(labels["agent.threads"]), 50) }, () => ({ status: "working", species: "crab" })),
      ...kids.map((c) => ({ status: String(c.status?.state ?? c.status ?? "idle"), species: "crab" })),
    ];
    const jobs = Math.min(n(labels["agent.jobs"]), 99);
    const now = Date.now();
    const aged = String(labels["agent.jobs_started"] ?? "").split(",").filter((t) => { const ms = Number(t); return ms > 0 && now - ms > 60000; }).length;
    return [k.address, { interns, jobs, long: Math.min(jobs, Math.max(n(labels["agent.jobs_long"]), aged)) }];
  }));
}

// Today, for the plant and the clock: tasks shipped (an agent going from working to idle or done), time agents spent working, and
// where. Kept by the office copy in localStorage and shared ("nerds.today") for the clock's popup; it starts over each day.
// NERDLAB: the layout names its office style in this block's props ("paper" in Paper Agents, "heroes" in Superheroes).
// Coming into a layout applies its style once (as the style picker does, without the colors: the layout's own theme
// sets those); the picker can still change it afterwards, until the next layout switch.
let styleAsked = null;
function followLayoutStyle() {
  const id = props()?.style;
  if (typeof id !== "string" || !/^[\w-]+$/.test(id)) return;
  const key = `${shared("layout") ?? ""}:${id}`;
  if (styleAsked === key || shared("nerds.styleFrom") === key) return;
  styleAsked = key;
  (async () => {
    for (const dir of ["mods/nerds-styles/styles", "nerds-styles"]) {
      const base = `${dir}/${id}`;
      let m = null;
      try { m = JSON.parse((await readTextFile(`${appHome()}/${base}/style.json`)) ?? "null"); } catch {}
      if (!m || typeof m.name !== "string") continue;
      const path = (p) => (typeof p !== "string" ? null : p.startsWith("@/") ? p.slice(2) : `${base}/${p}`);
      setShared("nerds.style", { id, name: m.name, theme: typeof m.theme === "string" ? m.theme : null, scene: ["hq", "kawaii"].includes(m.scene) ? m.scene : "paper", names: m.names && typeof m.names === "object" ? m.names : null,
        assets: { office: path(m.assets?.office), cast: path(m.assets?.cast), rig: path(m.assets?.rig) } });
      break;
    }
    setShared("nerds.styleFrom", key);
  })();
}
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const freshDay = () => ({ day: dayKey(), shipped: 0, workMs: 0, bySpace: {} });

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// NERDLAB: a space's color as nerds-spaces draws its frame: the stored name (shared "space.colors") as the same strong color,
// toned 30% toward the layout's pale lavender. Null for a space without one.
const SPACE_MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
// NERDLAB: the Kawaii pets office paints its spaces (and so its desks) in pastels, as they come, without the pull toward the text color.
const SPACE_MARK_KW = { ansi6: "#8EDCC4", ansi3: "#FFC8A2", ansi4: "#A8CCFF", ansi5: "#CDB8F5", ansi2: "#B5E8A8", ansi1: "#FFB3CF" };
const pastel = () => shared("nerds.style")?.scene === "kawaii";
function spaceColor(id, t) {
  const name = (shared("space.colors") ?? {})[id];
  const c = !name ? null : name.startsWith("#") ? name : ((pastel() ? SPACE_MARK_KW : SPACE_MARK)[name] ?? t[name]);
  if (!/^#[0-9a-f]{6}$/i.test(c ?? "")) return null;
  if (pastel()) return c;
  const [a, b] = [c, th().terminal_foreground].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * 0.3).toString(16).padStart(2, "0")).join("");
}
const INK = "#2a1a14"; // NERDLAB: the desk sheet's ink, as in the cut-out art
const modelOf = (ctx) => (ctx.model ? [ctx.model, ctx.effort].filter(Boolean).join(" · ") : ctx.effort ? `effort ${ctx.effort}` : "");
const vitalsTip = (ctx) => [ctx.pct != null ? `Context ${ctx.pct}% used` : null, ctx.quota != null ? `${ctx.quota}% of the quota window left` : null, modelOf(ctx)].filter(Boolean).join(" · ");

// Reads the Antigravity transcript for a workspace: the last conversation the CLI logged for it, then the last
// usage line with token counts. Pure file reads through the mod's own file API, so it behaves the same on every
// platform (the former lsof-based path needed sh and Unix).
const homeDir = () => process.env.HOME ?? process.env.USERPROFILE ?? "";
const agyHome = () => process.env.AGY_HOME ?? `${homeDir()}/.gemini/antigravity-cli`;
const AGY_NAME = /^(antigravity|agy)(-cli)?$/;
const hasIdentity = (value, pattern) => {
  if (!Array.isArray(value)) return pattern.test(String(value).trim().toLowerCase().replace(/[\s_]+/g, "-"));
  const command = String(value[0] ?? "").trim().toLowerCase().split(/[\\/]/).pop().replace(/\.(js|mjs|cjs|py|exe|cmd)$/, "");
  if (pattern.test(command)) return true;
  return value.some((arg, argIndex) => String(arg).trim().split(/\s+/).some((piece, pieceIndex) => {
    const token = piece.toLowerCase();
    // Extensionless "-cli" paths outside the command position may be data directories.
    const isCommand = argIndex === 0 && pieceIndex === 0;
    if (!isCommand && /[\\/]/.test(token) && /-cli$/.test(token)) return false;
    const name = token.split(/[\\/]/).pop().replace(/\.(js|mjs|cjs|py|exe|cmd)$/, "");
    return pattern.test(name);
  }));
};
const GEMINI_NAME = /^gemini(-cli)?$/;
const hasGeminiIdentity = (value) => hasIdentity(value, GEMINI_NAME) || (Array.isArray(value) && value.some((arg) => String(arg).split(/\s+/).some((token) =>
  /^@google\/gemini-cli$/i.test(token) || /(^|[\\/])@google[\\/]gemini-cli[\\/].*\.(js|mjs|cjs)$/i.test(token)
)));
const progOf = (a) => {
  const fg = a?.foreground;
  const fgArgv = Array.isArray(fg?.argv) ? fg.argv : [];
  const argv = Array.isArray(a?.argv) ? a.argv : [];
  const pool = [
    a?.program?.key,
    a?.program?.name,
    a?.agent,
    a?.report?.app,
    a?.status?.app,
    a?.app,
    fg?.name,
    a?.name,
    a?.title,
    fgArgv,
    argv,
    a?.labels?.["codex.model"] ? "codex" : null,
    a?.labels?.["claude.model"] ? "claude" : null,
    a?.labels?.["agy.model"] ? "antigravity" : null,
  ];
  for (const item of pool) {
    if (!item) continue;
    const s = (Array.isArray(item) ? item.join(" ") : String(item)).toLowerCase();
    // Hermes first: it can run on a Claude or Codex model, and its argv may name one.
    if (/hermes/.test(s)) return "hermes";
    if (/claude/.test(s)) return "claude";
    if (hasIdentity(item, AGY_NAME)) return "antigravity";
    if (/opencode/.test(s)) return "opencode";
    if (/codex/.test(s)) return "codex";
  }
  // Existing families keep precedence across every field, including model labels.
  if (pool.some((item) => item && hasGeminiIdentity(item))) return "gemini";
  return String(a?.program?.key ?? a?.program?.name ?? a?.agent ?? fg?.name ?? a?.name ?? a?.title ?? "");
};

const CODEX_VITALS_PY = `import glob, json, os, subprocess, sys, time
pid_str = sys.argv[1].strip() if len(sys.argv) > 1 else ""
cwd = sys.argv[2].strip() if len(sys.argv) > 2 else ""
home = os.environ.get("CODEX_HOME") or os.path.expanduser("~/.codex")
sessions_dir = os.path.join(home, "sessions")
fpath = None
if pid_str and pid_str.isdigit():
  try:
    r = subprocess.run(["lsof", "-p", str(pid_str), "-Fn"], capture_output=True, text=True, timeout=2)
    if r.returncode == 0:
      for line in r.stdout.splitlines():
        if line.startswith("n") and "/rollout-" in line and line.endswith(".jsonl"):
          cand = line[1:].strip()
          if os.path.isfile(cand):
            fpath = cand
            break
  except Exception: pass
if not fpath and os.path.isdir(sessions_dir):
  files = glob.glob(os.path.join(sessions_dir, "**", "rollout-*.jsonl"), recursive=True)
  if files:
    files.sort(key=lambda x: os.path.getmtime(x), reverse=True)
    if cwd:
      norm_cwd = cwd.replace('\\\\', '/').rstrip('/')
      for cand in files[:40]:
        try:
          with open(cand, "r", encoding="utf-8") as f:
            first = f.readline()
            if f'"cwd":"{cwd}"' in first or f'"cwd": "{cwd}"' in first or norm_cwd in first.replace('\\\\\\\\', '/'):
              fpath = cand
              break
        except Exception: pass
    if not fpath:
      fpath = files[0]
model = None
token_ev = None
if fpath and os.path.isfile(fpath):
  for _ in range(3):
    try:
      with open(fpath, "r", encoding="utf-8") as f:
        for line in f:
          if '"model":' in line:
            try:
              d = json.loads(line)
              p = d.get("payload") or {}
              m = p.get("model") or (p.get("thread_settings") or {}).get("model") or ((p.get("state") or {}).get("collaboration_mode") or {}).get("model")
              if m and isinstance(m, str): model = m
            except Exception: pass
          if '"type":"token_count"' in line:
            try: token_ev = json.loads(line)
            except Exception: pass
      if token_ev and model: break
    except Exception: pass
    time.sleep(0.05)
if not model:
  cfg = os.path.join(home, "config.toml")
  if os.path.isfile(cfg):
    try:
      for line in open(cfg, "r", encoding="utf-8"):
        s = line.strip()
        if s.startswith("model =") or s.startswith("model="):
          model = s.split("=", 1)[1].strip().strip('"').strip("'")
          break
    except Exception: pass
pct = None
quota = None
if token_ev:
  info = (token_ev.get("payload") or {}).get("info") or {}
  used = (info.get("last_token_usage") or {}).get("total_tokens") or (info.get("total_token_usage") or {}).get("total_tokens") or 0
  win = info.get("model_context_window") or 0
  if win > 0:
    pct = max(0, min(100, round(used * 100 / win)))
  rl = (token_ev.get("payload") or {}).get("rate_limits") or {}
  primary = rl.get("primary") or {}
  used_pct = primary.get("used_percent")
  if isinstance(used_pct, (int, float)) and 0 <= used_pct <= 100:
    quota = max(0, min(100, round(100 - used_pct)))
print(json.dumps({"pct": pct, "model": model or "codex", "quota": quota}))
`;

const AGY_VITALS_PY = `import json, os, sys
cwd = sys.argv[1] if len(sys.argv) > 1 else ""
home = os.environ.get("AGY_HOME") or os.path.expanduser("~/.gemini/antigravity-cli")
hist = os.path.join(home, "history.jsonl")
if os.path.exists(hist):
  cid = None
  needle = f'"workspace":"{cwd}"'
  needle_sp = f'"workspace": "{cwd}"'
  try:
    for line in open(hist, "r", encoding="utf-8"):
      if needle in line or needle_sp in line:
        try:
          d = json.loads(line)
          if d.get("conversationId"): cid = d["conversationId"]
        except Exception: pass
  except Exception: pass
  if cid:
    tp = os.path.join(home, "brain", cid, ".system_generated", "logs", "transcript.jsonl")
    if os.path.exists(tp):
      last = None
      try:
        for line in open(tp, "r", encoding="utf-8"):
          if '"input_tokens":' in line:
            try: last = json.loads(line)
            except Exception: pass
        if last:
          used = int(last.get("input_tokens") or 0) + int(last.get("cache_read_tokens") or 0)
          pct = max(0, min(100, round(used * 100 / 1000000)))
          print(json.dumps({"pct": pct, "model": last.get("model") or "agy"}))
      except Exception: pass
`;

const agyTranscriptVitals = async (cwd, machine) => {
  if (!cwd) return null;
  if (machine) {
    try {
      const r = await exec("python3", ["-c", AGY_VITALS_PY, cwd], { on: machine, timeout: 6000 }).catch(() => null);
      if (r?.code === 0 && r.stdout) {
        const ev = JSON.parse(r.stdout.trim().split("\n").pop());
        if (ev && typeof ev.pct === "number") return ev;
      }
    } catch {}
    return null;
  }
  let hist;
  try { hist = await readTextFile(`${agyHome()}/history.jsonl`); } catch { return null; }
  const needle = `"workspace":${JSON.stringify(cwd)}`;
  let conversationId = null;
  for (const line of String(hist).split("\n")) {
    if (!line.includes(needle)) continue;
    const m = line.match(/"conversationId":"([^"]+)"/);
    if (m) conversationId = m[1];
  }
  if (!conversationId) return null;
  let transcript;
  try { transcript = await readTextFile(`${agyHome()}/brain/${conversationId}/.system_generated/logs/transcript.jsonl`); } catch { return null; }
  const lines = String(transcript).split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"input_tokens":')) continue;
    try {
      const ev = JSON.parse(lines[i]);
      const used = (Number(ev?.input_tokens) || 0) + (Number(ev?.cache_read_tokens) || 0);
      if (!(used > 0)) return null;
      return { pct: Math.max(0, Math.min(100, Math.round((used * 100) / 1000000))), model: ev?.model ?? "agy" };
    } catch { return null; }
  }
  return null;
};

export default class Agents extends View {
  init(_props, cx) {
    if (props()?.needsYou || props()?.workload || props()?.today) return;
    if (props()?.sortMenu) return;
    if (props()?.agentMenu) { this.agentMenu = new AgentMenu(cx); return; }
    followLayoutStyle();
    // NERDLAB: a docked copy starts when it comes on screen and stops when it leaves (see awakeIn).
    const dock = props()?.dock;
    if (!dock) return this.start(cx);
    this.awake = false;
    this.tasks = [];
    const check = (cx) => {
      followLayoutStyle();
      const on = awakeIn(dock);
      if (on === this.awake) return;
      this.awake = on;
      if (on) this.start(tracked(cx, this.tasks, () => awakeIn(dock)));
      else for (const task of this.tasks.splice(0)) task.cancel();
      cx.notify();
    };
    check(cx);
    cx.timer.every(300, check);
  }

  start(cx) {
    // Names and roles set from a pane header (nerds-pane writes this file), shared for the desk labels.
    const namesFile = `${appHome()}/nerds-names.json`;
    const loadNames = (cx) => cx.spawn(async (cx) => {
      const raw = await readTextFile(namesFile).catch(() => null);
      if (raw === this.namesRaw) return;
      this.namesRaw = raw;
      try { const v = JSON.parse(raw ?? "{}"); if (v && typeof v === "object") { setShared("nerds.names", v); cx.notify(); } } catch {}
    });
    loadNames(cx);
    cx.timer.every(3000, loadNames);
    // NERDLAB: MusicBox status for the office radio hover card.
    this.radioStatus = null;
    this.radioText = null;
    this.radioReading = false;
    this.radioHover = false;
    this.radioHideAt = 0;
    this.radioSeq = 0;
    cx.timer.every(300, (cx) => {
      if (this.radioHideAt && Date.now() > this.radioHideAt) { this.radioHideAt = 0; this.radioHover = false; cx.notify(); }
      if (!shared("nerds.spectrum")) {
        if (this.radioStatus || this.radioText) { this.radioStatus = null; this.radioText = null; cx.notify(); }
        return;
      }
      if (this.radioReading) return;
      this.radioReading = true;
      cx.spawn(async (cx) => {
        try {
          const text = await readTextFile(`${home()}/.cache/nerds/musicbox/status.json`).catch(() => null);
          if (text && text !== this.radioText) {
            this.radioText = text;
            try {
              const s = JSON.parse(text.trim().split("\n").pop());
              if (s && typeof s === "object") { this.radioStatus = s; cx.notify(); }
            } catch {}
          }
        } finally {
          this.radioReading = false;
        }
      });
    });
    this.folded = new Set();
    // NERDLAB: All sessions also works on Windows and Linux (platform-aware Python + paths).
    if (!checking()) cx.spawn(async (cx) => {
      // Older updaters may fall back to a file list that predates this optional panel.
      const linked = await import("./linked-sessions.js").catch(() => null);
      if (!linked) return;
      this.linkedSessions = new linked.SessionHistory();
      cx.timer.every(5000, (cx) => {
        if (props()?.dock === "team" || !narrow()) this.linkedSessions.refresh(cx, true);
      });
      cx.notify();
      await linked.setupGeminiSessionHook?.();
    });
    // Where the person dragged each pet: fractions of the panel, kept across restarts.
    try { this.petpos = JSON.parse(localStorage.getItem("petpos") ?? "{}"); } catch { this.petpos = {}; }
    this.drag = null;
    this.tipAddr = null; // desk under the pointer (its paper tooltip)
    // Find staff: typing dims everyone who does not match; Enter jumps to the first match.
    this.query = "";
    this.typing = false;
    this.firstHit = null;
    this.searchInput = InputState.new({ placeholder: "Find staff" });
    this.searchInput.on("change", (_e, cx) => { this.query = this.searchInput.value(); cx.notify(); });
    this.searchInput.on("submit", () => { if (this.firstHit) run("pane.focus", { pane: this.firstHit }); });
    this.searchInput.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.searchInput.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    // Hiring: a new staff member gets their own git worktree and branch, named after the ticket.
    this.hiring = { open: false, program: "claude", busy: false, error: "" };
    this.ticketInput = InputState.new({ placeholder: "Ticket, e.g. UC-1234" });
    this.repoInput = InputState.new({ placeholder: "Repo folder" });
    this.ticketInput.on("submit", (_e, cx) => this.doHire(cx));
    this.repoInput.on("submit", (_e, cx) => this.doHire(cx));
    // Who is about to step on whom: ask git what each desk has changed, again only when its files change (NERDLAB).
    this.clash = new Map();
    this.clashSig = "";
    this.scanning = false;
    this.repos = new Map(); // folder -> what git said there
    this.touched = new Set(); // folders with a file change since
    this.repoWatches = new Map(); // watched folder -> the desks' folders it speaks for
    this.scan(cx);
    cx.timer.every(6000, (cx) => this.scan(cx));
    // Codex & Antigravity do not report context via OSC, but write session/transcript files: read them for each desk.
    this.ctxRead = new Map();
    this.ctxStatus = new Map(); // NERDLAB: the agent's state at its last read
    this.scanCodex(cx);
    cx.timer.every(8000, (cx) => this.scanCodex(cx));
    // Nerds: load who is who, then give every new agent its character (random among the free ones).
    this.castReady = false;
    cx.spawn(async (cx) => { await loadCast(); this.castReady = true; assignCast(); cx.notify(); });
    cx.timer.every(1000, (cx) => { if (this.castReady && assignCast()) cx.notify(); });
    // `nerds-agents.hire` (a key binding, or nerdlab do) opens the hire form.
    cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); if (c === "hire") this.openHire(cx); if (c === "needsYou") this.openNeedsYou(); } });
    // OpenCode 1.x does not report a status by itself, so without help it never gets a desk. Once, if OpenCode is installed, drop its
    // status plugin (this mod's opencode-status.js) into OpenCode's plugins folder. Only ever replaces Pixel HQ's own older copy;
    // deleting the file removes it for good.
    this.notice = null;
    this.pendingSetupClaude = false;
    this.pendingSetupAntigravity = false;
    this.pendingSetupOpenCode = false;
    this.pendingSetupCodex = false;
    this.lastSetupClaudeAttempt = 0;
    this.lastSetupAntigravityAttempt = 0;
    this.lastSetupOpenCodeAttempt = 0;
    this.lastSetupCodexAttempt = 0;
    this.setupOpenCode(cx);
    // The OpenCode HP plugin (directory package) is auto-discovered by every TUI from the global plugins folder:
    // it labels the terminal with the context fill for the desk's HP bar. Same discipline as the status plugin.
    this.setupOpenCodeHp(cx);
    // Ensure Claude Code and Antigravity statusLine are configured to report context, model, and quota.
    this.setupClaude(cx);
    // Nerds: Claude Code hooks (sub-agents -> interns, Bash -> runners), switched by the layout option claude_subagents.
    this.hooksWant = null;
    cx.timer.every(2000, (cx) => this.syncClaudeHooks(cx));
    this.setupAntigravity(cx);
    this.setupCodex(cx);
    // Hermes Agent does not report a status either: give every Hermes home (~/.hermes and each profile) this mod's status plugin.
    this.setupHermes(cx);
    this.announceHermes(cx);
    cx.timer.every(5000, (cx) => this.announceHermes(cx));
    // Now and then (every 14 to 32 s) one idle pet steps out beside its desk for about 3.6 s, then comes back.
    this.out = null;
    this.breakerList = [];
    this.nextAt = Date.now() + 6000;
    this.hint = null;
    this.nudged = new Map();
    cx.timer.every(1000, (cx) => {
      const now = Date.now();
      if (this.tipAddr) askResources(); // NERDLAB: its tooltip shows RAM and CPU
      if (this.hint && now > this.hint.until) { this.hint = null; cx.notify(); }
      if (this.nudged.size) {
        for (const [addr, until] of this.nudged) if (now > until) this.nudged.delete(addr);
        cx.notify();
      }
      this.flushPending(cx);
      // NERDLAB: reduced motion: nobody takes a break on their own.
      if (settings().motion !== "full") {
        if (this.out) { this.out = null; cx.notify(); }
        return;
      }
      if (this.out) {
        // NERDLAB: a break is a walk to the cooler (BREAK_WALK), a sip until `until`, and the walk back.
        const phase = now < this.out.at + BREAK_WALK ? 0 : now < this.out.until ? 1 : now < this.out.until + BREAK_WALK ? 2 : 3;
        if (phase === 3) { this.out = null; this.nextAt = now + 14000 + Math.random() * 18000; cx.notify(); }
        else if (phase !== this.out.phase) { this.out.phase = phase; cx.notify(); }
        return;
      }
      if (now < this.nextAt) return;
      this.nextAt = now + 3000;
      const c = this.breakerList.filter((x) => this.drag?.addr !== x);
      if (c.length) {
        const out = { addr: c[Math.floor(Math.random() * c.length)], at: now, until: now + 9000, phase: 0 };
        this.out = out;
        // NERDLAB: plan the walk around the other nerds and wake the render at every corner, then clear at the end.
        const walk = this.walkEnv && this.walkDesks ? walkPlan(planWalk(this.walkEnv, this.walkDesks, out.addr), out) : null;
        if (walk) {
          out.walkSteps = walk.steps;
          const token = out;
          for (let i = 1; i < walk.steps.length; i++) {
            cx.timer.after(Math.max(0, Math.round(walk.steps[i].at - Date.now())), (cx) => {
              if (this.out !== token) return;
              cx.notify();
            });
          }
          cx.timer.after(Math.max(0, Math.round(walk.end - Date.now())), (cx) => {
            if (this.out !== token) return;
            this.out = null;
            this.nextAt = Date.now() + 14000 + Math.random() * 18000;
            cx.notify();
          });
        }
        cx.notify();
      }
    });
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    // The board's ticker: the last few things that happened (a desk shipped, a desk needs you), newest first.
    try { this.events = JSON.parse(localStorage.getItem("events") ?? "[]"); } catch { this.events = []; }
    if (!Array.isArray(this.events)) this.events = [];
    try { this.today = JSON.parse(localStorage.getItem("today") ?? "null"); } catch { this.today = null; }
    if (!this.today || this.today.day !== dayKey()) this.today = freshDay();
    if (JSON.stringify(shared("nerds.today")) !== JSON.stringify(this.today)) setShared("nerds.today", this.today);
    // The clock on the wall and the sky in the windows: one redraw a minute.
    cx.timer.every(60000, (cx) => cx.notify());
    // NERDLAB: visitors of the office (visitors.js): a redraw only when one comes, moves on or leaves.
    this.visitors = new Visitors();
    cx.timer.every(250, (cx) => {
      const now = Date.now();
      if (this.cheerEnd && now > this.cheerEnd) { this.cheerEnd = 0; cx.notify(); }
      // NERDLAB: reduced motion: no visitors.
      if (settings().motion !== "full") {
        if (this.visitors.list.length) { this.visitors.list = []; cx.notify(); }
        return;
      }
      if (this.visitors.tick(now, () => (this.size ? sceneLayout(this.size.width, this.size.height) : null), () => this.sleepyDesk ?? null)) cx.notify();
    });
    try { this.seen = JSON.parse(localStorage.getItem("seen") ?? "{}"); } catch { this.seen = {}; }
    try { this.settled = new Set(JSON.parse(localStorage.getItem("settled") ?? "[]")); } catch { this.settled = new Set(); }
    this.watching = null;
    this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now, cx) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      const prev = this.changed[a.address];
      if (prev?.s === s) continue;
      if (prev?.s === "working") this.tally(a, s, prev.at, now);
      if (prev && (s === "blocked" || (prev.s === "working" && s === "idle"))) this.logEvent(a, s === "blocked" ? "needs" : "shipped", now);
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    if (this.hasPending()) this.flushPending(cx);
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    try { localStorage.setItem("changed", JSON.stringify(this.changed)); } catch { /* storage blocked: the shared stamps still carry for this session */ }
    // The floor copy and the needs-you popup are separate copies with separate storage: share the stamps so the popup sorts truthfully.
    setShared("nerds.changed", this.changed);
  }

  logEvent(a, kind, at) {
    const who = String(a.space_name || a.program?.name || a.address).toUpperCase(), prog = String(a.program?.name || "").toUpperCase();
    this.events = [{ who, prog, kind, at, addr: a.address }, ...this.events].slice(0, 6);
    try { localStorage.setItem("events", JSON.stringify(this.events)); } catch { /* storage blocked: kept in memory */ }
  }

  // An agent stopped working: add its time to today (counted from midnight at most, six hours at most) and, if it finished
  // rather than waiting on you, one task shipped.
  tally(a, s, from, now) {
    if (!this.today || this.today.day !== dayKey()) this.today = freshDay();
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const ms = Math.max(0, Math.min(6 * 3600000, now - Math.max(from, midnight.getTime())));
    this.today.workMs += ms;
    const where = a.space_name || "?";
    this.today.bySpace[where] = (this.today.bySpace[where] ?? 0) + ms;
    if (s === "idle") this.today.shipped += 1;
    try { localStorage.setItem("today", JSON.stringify(this.today)); } catch { /* storage blocked: kept in memory */ }
    setShared("nerds.today", this.today);
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  watch(list, now) {
    const cur = list.find((a) => a.focused)?.address ?? null;
    if (cur === this.watching) return;
    if (this.watching) {
      this.seen[this.watching] = now;
      for (const k of Object.keys(this.seen)) if (!this.changed[k]) delete this.seen[k];
      localStorage.setItem("seen", JSON.stringify(this.seen));
    }
    this.watching = cur;
  }

  waitOf(address, status, now) {
    const at = this.changed[address]?.at ?? now;
    if (status !== "idle") return now - at;
    if (address === this.watching) return 0;
    return now - Math.max(at, this.seen[address] ?? 0);
  }

  // Looking at a done agent makes it idle; it stays with Done until you leave
  // it rather than drop away under you. Any other change moves it at once.
  hold(list) {
    const cur = list.find((a) => a.focused);
    const same = cur && cur.address === this.held?.address;
    // Arriving, or any change but done turning idle, sets what it was.
    if (!same || cur.status !== "idle") this.held = cur ? { address: cur.address, rank: RANK[cur.status] ?? 0 } : null;
  }

  rank(a) {
    const sawDone = a.address === this.held?.address && this.held.rank === RANK.done && a.status === "idle";
    return sawDone ? RANK.done : RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return div()
      .relative()
      .w(200)
      .children(box(th().ansi0, th().chrome, th().canvas))
      .child(
        v_flex()
          .relative()
          .p(6)
          .font_family("JetBrains Mono")
          .text_size(11)
          .child(
            h_flex()
              .px(6)
              .pt(2)
              .pb(4)
              .border_b(1)
              .border_color(th().raised)
              .justify_between()
              .items_center()
              .child(div().font_bold().text_size(10).text_color(t.dim).child("SORT AGENTS"))
              .child(
                h_flex()
                  .relative()
                  .h(20)
                  .px(6)
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .children(box(th().ansi0, th().raised, th().canvas))
                  .hover((s) => s.text_color("#ffffff"))
                  .on_click(() => closeOverlay(props().overlay))
                  .child(div().font_family("JetBrains Mono").text_size(8.5).font_bold().text_color(th().ansi15).child("ESC"))
              )
          )
          .child(
            v_flex()
              .py(2)
              .gap(2)
              .children(
                SORTS.map((s) =>
                  h_flex()
                    .id(`sort-${s.id}`)
                    .h(28)
                    .px(8)
                    .gap(8)
                    .items_center()
                    .cursor_pointer()
                    .text_color(t.foreground)
                    .hover((el) => el.bg(th().raised))
                    .on_click(() => {
                      setShared("agents.sort", s.id);
                      closeOverlay(props().overlay);
                    })
                    .child(svg(`mods/nerds-agents/${s.icon}.svg`).size(13).flex_none().text_color(t.muted))
                    .child(div().flex_1().child(s.label.toUpperCase()))
                    .when(s.id === on, (el) => el.child(div().size(6).bg(t.accent)))
                )
              )
          )
      );
  }

  needsYou(t) {
    const now = Date.now();
    const raw = shared("nerds.changed");
    const changed = raw && typeof raw === "object" ? raw : {};
    const stamp = (a) => changed[a.address]?.at ?? null;
    const waiting = agents()
      .filter((a) => a.status === "blocked")
      .sort((a, b) => {
        const [sa, sb] = [stamp(a), stamp(b)];
        if (sa !== null && sb !== null) return sa - sb;
        if (sa !== null) return -1;
        if (sb !== null) return 1;
        return a.seq - b.seq;
      });
    const mono = "JetBrains Mono";
    const paneList = panes();
    const leads = leadPanes(paneList);
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const tabCounts = new Map();
    for (const a of waiting) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const nameOf = (a) => {
      const tab = tabs.get(a.tab);
      const many = (tabCounts.get(a.tab) ?? 0) > 1;
      const label = tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (clean(a.title) || a.program?.name || a.tab_name || a.address);
      return /^\d+$/.test(label) ? (a.program?.name || label) : label;
    };
    const h = Math.min(440, Math.max(150, 52 + waiting.length * 56));
    return div()
      .relative()
      .w(340)
      .h(h)
      .children(box(th().ansi0, th().chrome, th().canvas))
      .child(
        v_flex()
          .relative()
          .size_full()
          .p(8)
          .gap(6)
          .font_family(mono)
          .child(
            h_flex()
              .h(28)
              .px(6)
              .pb(4)
              .border_b(1)
              .border_color(th().raised)
              .items_center()
              .justify_between()
              .child(
                h_flex().gap(6).items_center()
                  .child(div().font_family(mono).font_bold().text_size(11).text_color(th().ansi3).child("NEEDS YOU"))
                  .when(waiting.length > 0, (el) => el.child(div().text_size(9.5).text_color(t.dim).child(`(${waiting.length})`)))
              )
              .child(
                h_flex()
                  .relative()
                  .h(20)
                  .px(6)
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .children(box(th().ansi0, th().raised, th().canvas))
                  .hover((s) => s.text_color("#ffffff"))
                  .on_click(() => closeOverlay(props()?.overlay))
                  .child(div().text_size(9).font_bold().text_color(th().ansi15).child("ESC"))
              )
          )
          .child(
            v_flex()
              .flex_1()
              .min_h(0)
              .overflow_y_scrollbar()
              .gap(4)
              .when(waiting.length === 0, (el) => el.child(div().px(10).py(18).text_size(11.5).text_color(t.dim).child("All hands on deck. Nobody needs you right now.")))
              .children(waiting.map((a) => {
                const at = stamp(a);
                const name = nameOf(a);
                const sub = [a.space_name, a.program?.name, at ? `waiting ${duration(now - at)}` : null].filter(Boolean).join(" · ");
                return h_flex()
                  .id(`ny-${a.address}`)
                  .relative()
                  .h(50)
                  .px(6)
                  .gap(8)
                  .items_center()
                  .cursor_pointer()
                  .children(box(th().raised, th().background, th().canvas))
                  .hover((s) => s.bg(th().raised))
                  .on_click(() => {
                    run("pane.focus", { pane: a.pane });
                    closeOverlay(props()?.overlay);
                  })
                  .child(div().flex_none().child(figureFor(a.space_name, "blocked", 34, at ? Math.max(0, now - at) : 0, castSpecies(a, speciesOf(progOf(a))))))
                  .child(v_flex().flex_1().min_w(0).gap(1)
                    .child(div().truncate().font_family(mono).font_bold().text_size(11.5).text_color(t.foreground).child(name))
                    .child(div().truncate().font_family(mono).text_size(9.5).text_color(t.muted).child(sub)))
                  .child(div().flex_none().font_family(mono).font_bold().text_size(12).text_color(th().ansi4).child("→"));
              }))
          )
      );
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  isBusy(pattern) {
    try {
      const list = agents();
      if (!Array.isArray(list)) return false;
      return list.some((a) => {
        const name = String(a.program?.key ?? a.report?.app ?? a.status?.app ?? a.app ?? a.name ?? "").toLowerCase();
        return pattern.test(name) && (a.status === "working" || a.status === "typing");
      });
    } catch {
      return false;
    }
  }

  hasPending() {
    return Boolean(this.pendingSetupClaude || this.pendingSetupAntigravity || this.pendingSetupOpenCode || this.pendingSetupCodex);
  }

  flushPending(cx) {
    if (!this.hasPending()) return;
    const now = Date.now();
    if (this.pendingSetupClaude && now - this.lastSetupClaudeAttempt > 4000 && !this.isBusy(/claude/)) {
      this.setupClaude(cx);
    }
    if (this.pendingSetupAntigravity && now - this.lastSetupAntigravityAttempt > 4000 && !this.isBusy(/antigravity|agy/)) {
      this.setupAntigravity(cx);
    }
    if (this.pendingSetupOpenCode && now - this.lastSetupOpenCodeAttempt > 4000 && !this.isBusy(/opencode/)) {
      this.setupOpenCode(cx);
      this.setupOpenCodeHp(cx);
    }
    if (this.pendingSetupCodex && now - this.lastSetupCodexAttempt > 4000 && !this.isBusy(/codex/)) {
      this.setupCodex(cx);
    }
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // NERDLAB: right-click opens the agent menu.
  figure(space, status, height, waited, id, k) {
    return div().id(id).on_mouse_down("right", (_e, cx) => {
      if (!agents().some((a) => a.address === k.address)) return;
      cx.stop_propagation();
      openAgentMenu(k.address);
    })
      .child(figureFor(space, status, height, waited, castSpecies(k, speciesOf(progOf(k))), 1, `row:${k.address}`));
  }

  subRow(t, s, shown, compact, space) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = this.figure(space, st, 27, this.waitOf(k.address, st, Date.now()), `fig-${k.address}`, k);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(44)
      .pr(8)
      .h(34)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => (this.listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : this.peek(k.address)))
      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", el => el.border_b(1.5))))
      .child(div().mr(6).child(pic))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }, compact));
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/nerds-agents/pixel-spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().border(1).border_color(t.blocked + "88").bg(t.blocked + "26").text_size(9).font_bold().font_family("JetBrains Mono").text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).border(1).border_color(t.blocked + "88").bg(t.blocked + "26").text_size(9.5).font_bold().font_family("JetBrains Mono").text_color(t.blocked).flex().items_center().child("NEEDS YOU");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(6).mx(3).flex_none().border(1).border_color(t.idle ?? t.dim);
    return div().size(6).mx(3).flex_none().bg(a.status === "done" ? color : "#00000000");
  }

  async scan(cx) {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const remote = new Set(spaces().filter((x) => x.machine).map((x) => x.id));
      const paneBy = new Map(panes().map((p) => [p.pane, p]));
      const ags = agents().filter((a) => !remote.has(a.space));
      const items = ags.map((a) => ({ address: a.address, cwd: paneBy.get(a.pane)?.cwd })).filter((i) => i.cwd);
      // NERDLAB: each look at git is several processes; only new, changed or long-unseen folders get one.
      const now = Date.now();
      const stale = [...new Set(items.map((i) => i.cwd))].filter((cwd) => {
        const seen = this.repos.get(cwd);
        return !seen || this.touched.has(cwd) || now - seen.at >= (this.repoWatches.has(seen.top) ? RESCAN_WATCHED : RESCAN);
      });
      if (stale.length) {
        for (const cwd of stale) this.touched.delete(cwd);
        const found = await snapshot(exec, stale.map((cwd) => ({ address: cwd, cwd })));
        for (const [cwd, repo] of found) {
          this.repos.set(cwd, { ...repo, at: now });
          if (!repo.top) continue;
          this.watchRepo(repo.top, cwd, cx);
          // A linked worktree's commits land in the main repo's .git.
          if (!repo.common.startsWith(`${repo.top}/`) && /[\\/]/.test(repo.common)) this.watchRepo(repo.common, cwd, cx);
        }
      }
      const snap = new Map(items.map((i) => [i.address, this.repos.get(i.cwd)]));
      const status = new Map(ags.map((a) => [a.address, a.status]));
      const next = clashes(snap, (addr) => status.get(addr) === "working");
      const sig = JSON.stringify([...next].map(([k, v]) => [k, v.kind, v.others, v.files]));
      if (sig !== this.clashSig) { this.clashSig = sig; this.clash = next; cx.notify(); }
    } catch { /* git missing or a folder vanished: keep the last answer */ }
    this.scanning = false;
  }

  // NERDLAB: marks `cwd` to be asked again when a file changes under `dir`.
  watchRepo(dir, cwd, cx) {
    const known = this.repoWatches.get(dir);
    if (known) { known.add(cwd); return; }
    const folders = new Set([cwd]);
    this.repoWatches.set(dir, folders);
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          if (!(await watchFolder(dir)).length) break;
          for (const f of folders) this.touched.add(f);
          await cx.sleep(SCAN_PAUSE); // what changes meanwhile comes in one batch
        }
      } catch { /* too many folders watched, or it's gone: the timed rescan covers it */ }
      this.repoWatches.delete(dir);
    });
  }

  async scanCodex(cx) {
    if (this.scanningCodex) return;
    this.scanningCodex = true;
    try {
      const paneBy = new Map(panes().map((p) => [p.pane, p]));
      const allTerms = terminals();
      const termMap = new Map(allTerms.map((t) => [t.address, t]));
      const codexTargets = new Set();
      for (const x of [...agents(), ...allTerms]) {
        const s = progOf(x).toLowerCase();
        if (/codex/.test(s)) codexTargets.add(x.address);
      }
      const next = new Map();
      const cleanAddr = (addr) => (typeof addr === "string" && addr.includes("/") ? addr.split("/").pop() : addr);
      // NERDLAB: a session file only grows while its agent works: else keep what was read.
      const unchanged = (addr, state) => {
        if (state === "working" || !this.ctxStatus.has(addr) || this.ctxStatus.get(addr) !== state) { this.ctxStatus.set(addr, state); return false; }
        for (const key of [addr, cleanAddr(addr)]) if (this.ctxRead.has(key)) next.set(key, this.ctxRead.get(key));
        return true;
      };
      for (const addr of codexTargets) {
        try {
          const a = agents().find((x) => x.address === addr);
          const t = termMap.get(addr);
          if (unchanged(addr, String(a?.status ?? t?.status?.state ?? t?.status ?? ""))) continue;
          const spaceId = a?.space ?? t?.labels?.["herdr.space"];
          const sp = spaces().find((s) => s.id === spaceId || (spaceId && s.id.endsWith("/" + spaceId)));
          const machine = (typeof addr === "string" && addr.includes("/")) ? addr.split("/")[0] : (sp?.machine || undefined);
          const targetAddr = cleanAddr(addr);
          let info = JSON.parse((await hc(["get", addr, "--json"]).catch(() => ({ stdout: "{}" }))).stdout || "{}");
          if ((!info?.foreground && !info?.cwd) && targetAddr !== addr) {
            info = JSON.parse((await hc(["get", targetAddr, "--json"]).catch(() => ({ stdout: "{}" }))).stdout || "{}");
          }
          const pid = info?.foreground?.pid;
          const cwd = info?.foreground?.cwd || info?.cwd || (a?.pane ? paneBy.get(a.pane)?.cwd : null);
          const candidates = window()?.platform === "windows" && !machine ? ["python", "python3", "py"] : ["python3", "python"];
          for (const bin of candidates) {
            const r = await exec(bin, ["-c", CODEX_VITALS_PY, String(pid ?? ""), cwd ?? ""], { timeout: 8000, on: machine }).catch(() => null);
            if (!r) continue;
            const ev = r.code === 0 && r.stdout ? JSON.parse(r.stdout.trim().split("\n").pop()) : null;
            if (ev && (ev.pct != null || ev.model || ev.quota != null)) {
              next.set(addr, { pct: ev.pct ?? null, model: ev.model ?? "codex", quota: ev.quota ?? null });
              if (targetAddr !== addr) {
                next.set(targetAddr, { pct: ev.pct ?? null, model: ev.model ?? "codex", quota: ev.quota ?? null });
              }
              for (const tgt of [addr, targetAddr]) {
                if (!tgt) continue;
                hc(["label", tgt,
                  `agent.context=${ev.pct ?? ""}`,
                  `codex.context=${ev.pct ?? ""}`,
                  `agent.model=${ev.model ?? ""}`,
                  `codex.model=${ev.model ?? ""}`,
                  `agent.quota=${ev.quota ?? ""}`,
                  `codex.quota=${ev.quota ?? ""}`,
                ]).catch(() => null);
              }
            }
            break;
          }
        } catch {
          continue;
        }
      }
      for (const a of agents().filter((x) => progOf(x) === "antigravity")) {
        try {
          if (unchanged(a.address, a.status)) continue;
          const sp = spaces().find((s) => s.id === a.space || (a.space && s.id.endsWith("/" + a.space)));
          const machine = (typeof a.address === "string" && a.address.includes("/")) ? a.address.split("/")[0] : sp?.machine;
          const cwd = paneBy.get(a.pane)?.cwd;
          const quota = await this.agyQuota(machine);
          const vitals = await agyTranscriptVitals(cwd, machine);
          if (!vitals && quota == null) continue;
          next.set(a.address, { pct: vitals?.pct ?? null, model: vitals?.model ?? "agy", quota });
          const targetAddr = cleanAddr(a.address);
          if (targetAddr !== a.address) {
            next.set(targetAddr, { pct: vitals?.pct ?? null, model: vitals?.model ?? "agy", quota });
          }
          for (const tgt of [a.address, targetAddr]) {
            if (!tgt) continue;
            hc(["label", tgt,
              `agent.context=${vitals?.pct ?? ""}`,
              `agy.context=${vitals?.pct ?? ""}`,
              `agent.model=${vitals?.model ?? ""}`,
              `agy.model=${vitals?.model ?? ""}`,
              `agent.quota=${quota ?? ""}`,
              `agy.quota=${quota ?? ""}`,
            ]).catch(() => null);
          }
        } catch {
          continue;
        }
      }
      const sig = JSON.stringify([...next]);
      if (sig !== JSON.stringify([...this.ctxRead])) { this.ctxRead = next; cx.notify(); }
    } catch { /* no codex/agy, no lsof, odd output: no pile */ }
    this.scanningCodex = false;
  }

  async agyQuota(machine) {
    if ((shared("nerdlab.privacy") ?? {}).antigravity === false) return null; // NERDLAB: privacy switch (Usage panel)
    const key = machine ?? "local";
    const memo = this.agyQuotaMemo?.get(key);
    if (memo && Date.now() - memo.at < 60000) return memo.value;
    if (this.agyQuotaBusy?.has(key)) return memo?.value ?? null;
    this.agyQuotaBusy ??= new Set();
    this.agyQuotaBusy.add(key);
    this.agyQuotaMemo ??= new Map();
    let value = memo?.value ?? null;
    try {
      const script = `${appHome()}/mods/nerds-agents/agy-quota.py`;
      const candidates = window()?.platform === "windows" && !machine ? ["python", "python3", "py"] : ["python3", "python"];
      for (const bin of candidates) {
        const r = await exec(bin, [script], { timeout: 12000, on: machine }).catch(() => null);
        if (!r) continue;
        const parsed = r.code === 0 && r.stdout ? JSON.parse(r.stdout.trim().split("\n").pop()) : null;
        if (parsed && typeof parsed.quota === "number" && Number.isFinite(parsed.quota)) {
          value = Math.max(0, Math.min(100, Math.round(parsed.quota)));
        }
        break;
      }
    } catch { /* keep the previous answer */ }
    this.agyQuotaMemo.set(key, { at: Date.now(), value });
    this.agyQuotaBusy.delete(key);
    return value;
  }

  // Clickable spots over the wall, at the places sceneLayout() gives the drawing.
  sceneSpots(sz, everyone, o) {
    const Lo = sceneLayout(sz.width, sz.height);
    const spot = (id, x, y, w, h, tip, act) => div().id(id).absolute().left(x).top(y).w(w).h(h).cursor_pointer().tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); });
    const word = { working: "at work", blocked: "needs you", done: "shipped", idle: "quiet" };
    const out = [];
    Lo.buildings.forEach((b, k) => {
      const sp = o.spaces[k];
      if (sp) out.push(spot(`bld-${sp.id}`, b.x, b.y - 4, b.w, b.h + 4, `${sp.name} · ${word[sp.status] ?? "quiet"}${sp.active ? " · you are here" : " · click to go there"}`,
        () => run("space.select", { id: sp.id })));
    });
    const openToday = () => openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 300, height: 214, props: { today: true } });
    out.push(spot("wall-clock", Lo.cx - Lo.rr, Lo.cy - Lo.rr, Lo.rr * 2, Lo.rr * 2, "Today: tasks shipped, time at work, busiest floor", openToday));
    if (!Lo.sign && o.needYou > 0) out.push(spot("wall-badge", Lo.cx + Lo.rr - 6, Lo.cy + Lo.rr - 8, 12, 10,
      `${o.needYou} ${o.needYou > 1 ? "agents need" : "agent needs"} you · click to see who`, () => this.openNeedsYou()));
    if (Lo.board) out.push(this.wallBoard(Lo.board, o, spot));
    if (Lo.sign && o.needYou) out.push(spot("wall-sign", Lo.sign.x, Lo.sign.y, Lo.sign.w, Lo.sign.h,
      o.needYou ? `${o.needYou} ${o.needYou > 1 ? "agents need" : "agent needs"} you · click to see who` : "Nobody needs you right now", () => this.openNeedsYou()));
    out.push(spot("wall-plant2", Lo.plant2.x, Lo.plant2.y, Lo.plant2.w, Lo.plant2.h,
      o.load ? `${o.load} running across the office (sub-agents and shell jobs) · click for the list` : "Nothing running in the background · click for the list", () => this.openWorkload()));
    const done = everyone.filter((a) => a.status === "done" && !this.settled.has(a.address));
    out.push(spot("wall-cooler", Lo.cooler.x, Lo.cooler.y, Lo.cooler.w, Lo.cooler.h,
      done.length ? `Break room: send ${done.length} finished staff on a break` : "Break room: nobody has finished a task", (cx) => {
        for (const a of done) this.settled.add(a.address);
        try { localStorage.setItem("settled", JSON.stringify([...this.settled])); } catch { /* storage disabled: settled until restart */ }
        cx.notify();
      }));
    out.push(spot("wall-plant", Lo.plant.x, Lo.plant.y, Lo.plant.w, Lo.plant.h,
      `${o.shipped} task${o.shipped === 1 ? "" : "s"} shipped today${o.droop ? " · drooping: someone has waited on you for over 5 minutes" : ""}`, openToday));
    return out;
  }

  // The whiteboard under the windows: a fuel gauge for the lowest usage window left, and marker writing cycling through what just
  // happened, today's score and any context running full. Red, and still, while someone needs you. Native frames only.
  wallBoard(B, o, spot) {
    const d = o.board ?? {}, now = Date.now();
    const ago = (t) => { const m = Math.max(0, Math.round((now - t) / 60000)); return m < 1 ? "NOW" : m < 60 ? `${m} MIN AGO` : `${Math.floor(m / 60)} H AGO`; };
    const hm = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} MIN` : `${Math.floor(m / 60)} H ${String(m % 60).padStart(2, "0")} MIN`; };
    const fuel = d.fuel?.[0] ?? null;
    const gw = fuel ? 24 : 0, tx = B.x + gw + 5, tw = B.w - gw - 8;
    const fit = Math.max(8, Math.floor((tw - 4) / 5.4));
    const needs = o.needYou > 0;
    const panels = needs
      ? [`${[...new Set(d.blocked ?? [])].filter(Boolean).join(", ") || `${o.needYou}`} NEED${o.needYou > 1 ? "" : "S"} YOU!`]
      : [
          ...(d.events ?? []).filter((e) => now - e.at < 6 * 3600000).slice(0, 3).map((e) => `${e.who} ${e.kind === "shipped" ? "SHIPPED" : "CALLED YOU"} · ${ago(e.at)}`),
          `${o.shipped ?? 0} TASK${o.shipped === 1 ? "" : "S"} SHIPPED TODAY`,
          ...((d.workMs ?? 0) >= 60000 ? [`${hm(d.workMs)} WORKING`] : []),
          ...(d.hot ?? []).slice(0, 2).map((h) => `${h.who} · CONTEXT AT ${h.p}%`),
          ...(o.load ? [`${o.load} HELPER${o.load > 1 ? "S" : ""} WORKING`] : []),
        ];
    // Short panels hold for 3 s; long ones scroll through once, then hold. 250 ms a frame.
    const frames = [];
    for (const raw of panels) {
      const t = raw.replace(/\s+/g, " ").trim();
      if (t.length <= fit) { for (let i = 0; i < 12; i++) frames.push(t); continue; }
      const head = t.slice(0, fit);
      for (let i = 0; i < 6; i++) frames.push(head);
      for (let i = 1; i <= t.length - fit; i++) frames.push(t.slice(i, i + fit));
      for (let i = 0; i < 6; i++) frames.push(t.slice(t.length - fit));
    }
    // NERDLAB: in the Superheroes HQ (style scene "hq") the board is an LED ticker: green (red) letters on a dark panel.
    // NERDLAB: in the Kawaii pets office (scene "kawaii") it is a cream pill with a pink rim and plum letters.
    const hq = shared("nerds.style")?.scene === "hq", kw = shared("nerds.style")?.scene === "kawaii";
    const ink = hq ? (needs ? "#FF5A6A" : "#7CFFA0") : kw ? (needs ? "#E0446E" : "#6A5A9A") : needs ? "#D62F45" : "#3156C9";
    const text = div().absolute().left(tx).top(B.y + 2).w(tw).h(B.h - 4).overflow_hidden().flex().items_center()
      .font_family(hq ? "Consolas" : "Comic Sans MS").font_bold().text_size(9).text_color(ink);
    const shown = frames.length > 1 ? text.frames(frames.slice(0, 600), 250) : text.child(frames[0] ?? "");
    const fc = fuel ? (fuel.q <= 10 ? th().ansi1 : fuel.q <= 25 ? "#f9b84a" : th().ansi2) : null;
    const gauge = fuel ? [
      // five segments, 20% each
      ...Array.from({ length: 5 }, (_, i) => {
        const lit = i < Math.ceil(fuel.q / 20);
        const seg = div().absolute().left(B.x + 3 + i * 4).top(B.y + 4).w(3).h(B.h - 8).rounded(0.5).bg(lit ? fc : hq ? "#1F3A33" : kw ? "#E6DAF2" : "#D9DBE3");
        return lit && fuel.q <= 10 ? seg.loop("opacity", { from: 0.3, to: 1, period: 700, easing: "ease-in-out" }) : seg;
      }),
      div().absolute().left(B.x + gw + 1).top(B.y + 3).w(1).h(B.h - 6).bg(hq ? "#2C4A44" : "#C4C8D4"),
    ] : [];
    const fuelTip = (d.fuel ?? []).map((f) => `${f.who} ${f.q}% left${f.reset ? ` (resets ${new Date(f.reset).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})` : ""}`).join(" · ");
    const tip = [...panels.map((p) => p.charAt(0) + p.slice(1).toLowerCase()), fuelTip ? `Usage window: ${fuelTip}` : null].filter(Boolean).join("\n");
    const lights = hq ? [div().absolute().left(B.x + B.w - 14).top(B.y + B.h + 0.5).w(5).h(2.5).rounded(1).bg("#46D17A"),
      div().absolute().left(B.x + B.w - 7).top(B.y + B.h + 0.5).w(5).h(2.5).rounded(1).bg("#FF5A6A").loop("opacity", { from: 0.2, to: 1, period: needs ? 500 : 1600, easing: "ease-in-out" })] : [];
    const board = div().absolute().left(0).top(0).w(B.x + B.w + 4).h(B.y + B.h + 4)
      // a paper whiteboard: its shadow, a grey frame, the white face, and a red marker on the tray (in the HQ: a steel
      // frame inked dark, a dark LED face and two status lights)
      .child(div().absolute().left(B.x - 1).top(B.y - 0.5).w(B.w + 4).h(B.h + 4).rounded(2).bg("#00000038"))
      .child(div().absolute().left(B.x - 2).top(B.y - 2).w(B.w + 4).h(B.h + 4).rounded(kw ? 6 : 2).bg(hq ? "#5D6690" : kw ? "#FFB8D0" : "#9AA0B4").when(hq, (el) => el.border(1.5).border_color("#14101A")))
      .child(div().absolute().left(B.x).top(B.y).w(B.w).h(B.h).rounded(kw ? 4 : 1).bg(hq ? "#0B1B1F" : kw ? "#FFF6E6" : "#F7F5EE"))
      .when(needs, (el) => el.child(div().absolute().left(B.x - 2).top(B.y - 2).w(B.w + 4).h(B.h + 4).rounded(kw ? 6 : 2).border(2).border_color("#E5484D")
        .loop("opacity", { from: 0.2, to: 1, period: 900, easing: "ease-in-out" })))
      .children(gauge)
      .child(shown)
      .children(hq ? lights : [div().absolute().left(B.x + B.w - 18).top(B.y + B.h - 1).w(12).h(3).rounded(1).bg(kw ? "#FF9DBE" : "#E5484D")]);
    const openToday = () => openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 300, height: 214, props: { today: true } });
    return spot("wall-board", B.x - 2, B.y - 6, B.w + 4, B.h + 8, tip, () => (needs ? this.openNeedsYou() : openToday()))
      .child(board.left(-(B.x - 2)).top(-(B.y - 6)));
  }

  openWorkload() {
    const act = activityAll(terminals());
    const n = agents().filter((a) => { const x = act.get(a.address); return x && (x.interns.length || x.jobs); }).length;
    openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 340, height: Math.min(440, Math.max(150, 52 + n * 56)), props: { workload: true } });
  }

  // The rack's list: every desk with sub-agents or shell jobs running, busiest first; a click shows that agent.
  workloadView(t) {
    const act = activityAll(terminals());
    const load = (x) => x.interns.length + x.jobs;
    const rows = agents().map((a) => ({ a, x: act.get(a.address) })).filter(({ x }) => x && load(x) > 0).sort((p, q) => load(q.x) - load(p.x));
    const total = rows.reduce((n, { x }) => n + load(x), 0);
    const mono = "JetBrains Mono";
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const h = Math.min(440, Math.max(150, 52 + rows.length * 56));
    return div()
      .relative()
      .w(340)
      .h(h)
      .children(box(th().ansi0, th().chrome, th().canvas))
      .child(
        v_flex()
          .relative()
          .size_full()
          .p(8)
          .gap(6)
          .font_family(mono)
          .child(
            h_flex()
              .h(28)
              .px(6)
              .pb(4)
              .border_b(1)
              .border_color(th().raised)
              .items_center()
              .justify_between()
              .child(
                h_flex().gap(6).items_center()
                  .child(div().font_family(mono).font_bold().text_size(11).text_color(th().ansi2).child("SERVER RACK"))
                  .when(rows.length > 0, (el) => el.child(div().text_size(9.5).text_color(t.dim).child(`(${total} running)`)))
              )
              .child(
                h_flex()
                  .relative()
                  .h(20)
                  .px(6)
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .children(box(th().ansi0, th().raised, th().canvas))
                  .hover((s) => s.text_color("#ffffff"))
                  .on_click(() => closeOverlay(props()?.overlay))
                  .child(div().text_size(9).font_bold().text_color(th().ansi15).child("ESC"))
              )
          )
          .child(
            v_flex()
              .flex_1()
              .min_h(0)
              .overflow_y_scrollbar()
              .gap(4)
              .when(rows.length === 0, (el) => el.child(div().px(10).py(18).text_size(11.5).text_color(t.dim).child("Quiet: no sub-agents or shell jobs running.")))
              .children(rows.map(({ a, x }) => {
                const parts = [x.interns.length ? plural(x.interns.length, "sub-agent") : null, x.jobs ? `${plural(x.jobs, "shell job")}${x.long ? ` (${x.long} over a minute)` : ""}` : null].filter(Boolean).join(" · ");
                return h_flex().id(`wl-${a.address}`).relative().h(52).px(6).gap(8).items_center().cursor_pointer()
                  .children(box(th().raised, th().background, th().canvas))
                  .hover((st) => st.bg(th().raised))
                  .on_click(() => { run("agent.focus", { terminal: a.address }); closeOverlay(props().overlay); })
                  .child(div().flex_none().child(figureFor(a.space_name, a.status, 34, 0, castSpecies(a, speciesOf(progOf(a))))))
                  .child(v_flex().flex_1().min_w(0).gap(1)
                    .child(div().truncate().font_family(mono).font_bold().text_size(11.5).text_color(t.foreground).child([a.space_name, a.program?.name].filter(Boolean).join(" · ")))
                    .child(div().truncate().font_family(mono).text_size(9.5).text_color(t.muted).child(parts)))
                  .child(div().flex_none().font_family(mono).font_bold().text_size(12).text_color(th().ansi4).child("→"));
              }))
          )
      );
  }

  // The clock's summary of the day.
  todayView(t) {
    const raw = shared("nerds.today");
    const d = raw && raw.day === dayKey() ? raw : freshDay();
    const top = Object.entries(d.bySpace ?? {}).sort((p, q) => q[1] - p[1])[0];
    const list = agents();
    const mono = "JetBrains Mono";
    const hm = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
    const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date().getDay()];
    const line = (label, value) => h_flex().justify_between().px(10).py(4)
      .child(div().text_size(11.5).text_color(t.muted).child(label))
      .child(div().text_size(12).font_family(mono).font_bold().text_color(t.foreground).child(value));
    return div()
      .relative()
      .w(300)
      .children(box(th().ansi0, th().chrome, th().canvas))
      .child(
        v_flex()
          .relative()
          .p(8)
          .gap(4)
          .font_family(mono)
          .child(
            h_flex()
              .h(28)
              .px(6)
              .pb(4)
              .border_b(1)
              .border_color(th().raised)
              .items_center()
              .justify_between()
              .child(
                h_flex().gap(6).items_center()
                  .child(div().font_family(mono).font_bold().text_size(11).text_color(th().ansi3).child("TODAY STATS"))
                  .child(div().text_size(9.5).text_color(t.dim).child(`${day} ${d.day}`))
              )
              .child(
                h_flex()
                  .relative()
                  .h(20)
                  .px(6)
                  .items_center()
                  .justify_center()
                  .cursor_pointer()
                  .children(box(th().ansi0, th().raised, th().canvas))
                  .hover((s) => s.text_color("#ffffff"))
                  .on_click(() => closeOverlay(props()?.overlay))
                  .child(div().text_size(9).font_bold().text_color(th().ansi15).child("ESC"))
              )
          )
          .child(
            v_flex().gap(2).pt(2)
              .child(line("Tasks shipped", String(d.shipped)))
              .child(line("Time agents worked", hm(d.workMs)))
              .child(line("Busiest floor", top ? `${top[0]} · ${hm(top[1])}` : "none yet"))
              .child(line("Working now", String(list.filter((a) => a.status === "working").length)))
              .child(line("Waiting on you", String(list.filter((a) => a.status === "blocked").length)))
          )
      );
  }

  openNeedsYou() {
    const n = agents().filter((a) => a.status === "blocked").length;
    openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 340, height: Math.min(440, Math.max(150, 52 + n * 56)), props: { needsYou: true } });
  }

  openHire(cx) {
    const h = this.hiring;
    h.open = !h.open;
    h.error = "";
    if (h.open) {
      const sp = spaces().find((x) => x.active);
      const cwd = panes().find((p) => p.focused)?.cwd;
      this.repoInput.set_value(sp?.folder || cwd || "");
      this.ticketInput.set_value("");
    }
    cx.notify();
  }

  async doHire(cx) {
    const h = this.hiring;
    if (h.busy) return;
    h.busy = true;
    h.error = "";
    cx.notify();
    try {
      const { path, branch, reused, top } = await hire(exec, { ticket: this.ticketInput.value(), repo: this.repoInput.value() });
      // NerdLab: hired worktrees get the repository's copied files and on_created steps too.
      // Retry setup when re-hiring the same path after a failed attempt; a reused worktree that set up fine is left alone.
      this.failedSetup ??= new Set();
      if (!reused || this.failedSetup.has(path)) {
        h.error = "Setting up worktree…";
        cx.notify();
        try {
          await bootstrapWorktree(exec, {
            main: top, worktree: path, on: null, platform: window()?.platform,
            onStep: (s) => { h.error = s.label; cx.notify(); },
          });
          this.failedSetup.delete(path);
          h.error = "";
        } catch (error) {
          this.failedSetup.add(path);
          throw error;
        }
      }
      const argv = { claude: ["claude"], codex: ["codex"], opencode: ["opencode"], agy: ["agy"], hermes: ["hermes"] }[h.program] ?? [h.program];
      run("tab.new", { name: branch, folder: path, argv, space: spaces().find((x) => x.active)?.id });
      h.open = false;
      this.ticketInput.set_value("");
    } catch (e) { h.error = String(e?.message ?? e); }
    h.busy = false;
    cx.notify();
  }

  nudge(a, cx, otherSpace = false) {
    const now = Date.now();
    this.hint = { addr: a.address, text: "nudged! ⚡", until: now + 3500 };
    this.nudged.set(a.address, now + 3000);
    if (otherSpace) run("agent.focus", { terminal: a.address });
    else run("pane.focus", { pane: a.pane });
    cx.notify();
  }

  async setupOpenCode(cx) {
    this.lastSetupOpenCodeAttempt = Date.now();
    if (this.isBusy(/opencode/)) {
      this.pendingSetupOpenCode = true;
      return;
    }
    const src = `${appHome()}/mods/nerds-agents/opencode-status.js`;
    const had = localStorage.getItem("nerds-oc-plugin") ? "1" : "0";
    // Exit codes: 0 added, 3 no OpenCode folder, 4 nothing to do, 5 updated to this mod's newer version of its own plugin.
    // Never touches a file that is not this plugin, and respects a plugin the person deleted.
    const sh = 'D="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"; [ -d "$D" ] || exit 3; T="$D/plugins/nerds-status.js"; '
      + 'if [ -e "$T" ]; then grep -q NerdsStatus "$T" || exit 4; '
      + '[ "$(grep -o "nerds-plugin v[0-9]*" "$T" | head -1)" = "$(grep -o "nerds-plugin v[0-9]*" "$1" | head -1)" ] && exit 4; '
      + 'cp "$1" "$T" || exit 1; exit 5; fi; [ "$2" = 1 ] && exit 4; mkdir -p "$D/plugins" || exit 1; cp "$1" "$T" || exit 1';
    const ps = "param($src, $had); $c = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE '.config' }; $d = Join-Path $c 'opencode'; "
      + "if (-not (Test-Path -LiteralPath $d)) { exit 3 }; $p = Join-Path $d 'plugins'; $t = Join-Path $p 'nerds-status.js'; "
      + "if (Test-Path -LiteralPath $t) { $cur = Get-Content -Raw -LiteralPath $t; if ($cur -notmatch 'NerdsStatus') { exit 4 }; "
      + "$a = [regex]::Match($cur, 'nerds-plugin v\\d+').Value; $b = [regex]::Match((Get-Content -Raw -LiteralPath $src), 'nerds-plugin v\\d+').Value; "
      + "if ($a -eq $b) { exit 4 }; Copy-Item -LiteralPath $src -Destination $t -Force -ErrorAction Stop; exit 5 }; "
      + "if ($had -eq '1') { exit 4 }; New-Item -ItemType Directory -Force -Path $p | Out-Null; Copy-Item -LiteralPath $src -Destination $t -ErrorAction Stop";
    const r = await (window()?.platform === "windows"
      ? exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `& { ${ps} } '${src.replace(/'/g, "''")}' '${had}'`])
      : exec("sh", ["-c", sh, "sh", src, had])).catch(() => null);
    if (!r || ![0, 4, 5].includes(r.code)) {
      if (r && r.code !== 3) this.pendingSetupOpenCode = true;
      return;
    }
    this.pendingSetupOpenCode = false;
    localStorage.setItem("nerds-oc-plugin", "1");
    if (r.code === 0) { this.notice = "OpenCode plugin added · restart OpenCode to see it here"; cx.notify(); }
    if (r.code === 5) { this.notice = "OpenCode plugin updated · restart OpenCode to apply"; cx.notify(); }
  }

  async setupOpenCodeHp(cx) {
    if (this.isBusy(/opencode/)) {
      this.pendingSetupOpenCode = true;
      return;
    }
    const src = `${appHome()}/mods/nerds-agents/opencode-hp`;
    const had = localStorage.getItem("nerds-oc-hp-plugin") ? "1" : "0";
    // Exit codes mirror setupOpenCode: 0 added, 3 no OpenCode folder, 4 nothing to do, 5 updated to a newer version of this plugin.
    const sh = 'SRC="$1"; D="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"; [ -d "$D" ] || exit 3; T="$D/plugins/nerds-hp"; '
      + 'if [ -d "$T" ]; then grep -q "nerds-opencode-hp" "$T/tui.tsx" 2>/dev/null || exit 4; '
      + '[ "$(grep -o "nerds-opencode-hp v[0-9]*" "$T/tui.tsx" | head -1)" = "$(grep -o "nerds-opencode-hp v[0-9]*" "$SRC/tui.tsx" | head -1)" ] && exit 4; '
      + 'rm -rf "$T" && cp -r "$SRC" "$T" || exit 1; exit 5; fi; [ "$2" = 1 ] && exit 4; mkdir -p "$D/plugins" || exit 1; cp -r "$SRC" "$T" || exit 1';
    const ps = "param($src, $had); $c = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $env:USERPROFILE '.config' }; $d = Join-Path $c 'opencode'; "
      + "if (-not (Test-Path -LiteralPath $d)) { exit 3 }; $p = Join-Path $d 'plugins'; $t = Join-Path $p 'nerds-hp'; "
      + "if (Test-Path -LiteralPath $t) { $cur = Get-Content -Raw -LiteralPath (Join-Path $t 'tui.tsx') -ErrorAction Stop; if ($cur -notmatch 'nerds-opencode-hp') { exit 4 }; "
      + "$a = [regex]::Match($cur, 'nerds-opencode-hp v\\d+').Value; $b = [regex]::Match((Get-Content -Raw -LiteralPath (Join-Path $src 'tui.tsx')), 'nerds-opencode-hp v\\d+').Value; "
      + "if ($a -eq $b) { exit 4 }; Remove-Item -LiteralPath $t -Recurse -Force; Copy-Item -Recurse -LiteralPath $src -Destination $t -ErrorAction Stop; exit 5 }; "
      + "if ($had -eq '1') { exit 4 }; New-Item -ItemType Directory -Force -Path $p | Out-Null; Copy-Item -Recurse -LiteralPath $src -Destination $t -ErrorAction Stop";
    const r = await (window()?.platform === "windows"
      ? exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `& { ${ps} } '${src.replace(/'/g, "''")}' '${had}'`])
      : exec("sh", ["-c", sh, "sh", src, had])).catch(() => null);
    if (!r || ![0, 4, 5].includes(r.code)) {
      if (r && r.code !== 3) this.pendingSetupOpenCode = true;
      return;
    }
    localStorage.setItem("nerds-oc-hp-plugin", "1");
    if (r.code === 0) { this.notice = "OpenCode HP plugin added"; cx.notify(); }
    if (r.code === 5) { this.notice = "OpenCode HP plugin updated"; cx.notify(); }
  }

  // Hermes loads user plugins from <home>/plugins and runs only the ones listed in that home's config.yaml, per home: ~/.hermes and
  // every ~/.hermes/profiles/<name>. For each, once: copy hermes-status/ to plugins/nerds-status and enable it with Hermes' own CLI.
  // Later launches only refresh Pixel HQ's own older copy (never re-enable it). A home where it was installed and then deleted
  // keeps a tombstone (.nerds-status-installed) and is left alone for good. Each home with the plugin also gets HC_TERMINAL_ID
  // in terminal.client_env_passthrough, once, so `hermes --tui` sessions (run by a shared host with no terminal) know their terminal.
  // The steps are in hermes-setup.sh. Unix only; Hermes reads all of it on its next start.
  async setupHermes(cx) {
    if (checking() || window()?.platform === "windows") return; // a check must not touch ~/.hermes
    const dir = `${appHome()}/mods/nerds-agents`;
    const r = await exec("sh", [`${dir}/hermes-setup.sh`, `${dir}/hermes-status`], { timeout: 300000 }).catch(() => null);
    if (!r || r.code !== 0) return; // no Hermes here: nothing to do
    const [added, updated, , tui] = r.stdout.trim().split(/\s+/).map((n) => parseInt(n, 10) || 0);
    if (added) { this.notice = `Hermes status plugin added${added > 1 ? ` to ${added} homes` : ""} · restart Hermes to get a desk`; cx.notify(); }
    else if (updated || tui) { this.notice = "Hermes status plugin updated · restart Hermes, and `hermes gateway restart` for the TUI"; cx.notify(); }
  }

  // `hermes --tui` runs its agent in a background host, so nothing reports until the first message. Give such a terminal its desk
  // at launch: hermes-announce.sh writes `idle` to the tty of a live local terminal whose foreground program is Hermes and that has
  // no status yet. Each terminal is tried at most every 30 s; never one on another machine.
  announceHermes(cx) {
    if (checking() || window()?.platform === "windows") return;
    const now = Date.now();
    this.hermesTried ??= new Map();
    const due = terminals().filter((t) => {
      if (t.state !== "live" || t.status || String(t.address).includes("/")) return false;
      // The process name, not argv: `vim ~/.hermes/config.yaml` must not get a desk.
      return t.foreground?.name === "hermes" && now - (this.hermesTried.get(t.address) ?? 0) > 30000;
    });
    if (!due.length) return;
    for (const t of due) this.hermesTried.set(t.address, now);
    const script = `${appHome()}/mods/nerds-agents/hermes-announce.sh`;
    cx.spawn(async () => { await exec("sh", [script, ...due.map((t) => String(t.address))], { timeout: 15000 }).catch(() => null); });
  }

  syncClaudeHooks(cx) {
    const want = layoutOptions()?.claude_subagents !== false;
    if (this.hooksWant === want) return;
    const first = this.hooksWant === null;
    this.hooksWant = want;
    if (first && !want) return; // never installed by this run: nothing to take out
    const script = `${appHome()}/mods/nerds-agents/claude-activity.py`;
    const pys = window()?.platform === "windows" ? ["python", "python3", "py"] : ["python3", "python"];
    cx.spawn(async () => {
      for (const py of pys) {
        const r = await exec(py, [script, want ? "install" : "uninstall"], { timeout: 15000 }).catch(() => null);
        if (r && r.code === 0) return;
      }
    });
  }

  async setupClaude(cx) {
    this.lastSetupClaudeAttempt = Date.now();
    if (this.isBusy(/claude/)) {
      this.pendingSetupClaude = true;
      return;
    }
    const src = `${appHome()}/mods/nerds-agents/claude-statusline.sh`;
    const sh = 'SRC="$1"; D="$HOME/.claude"; [ -d "$D" ] || exit 3; T="$D/nerds-statusline.sh"; '
      + 'cp "$SRC" "$T" && chmod +x "$T" || exit 1; '
      + 'python3 -c \'import json, os, sys, time\np = os.path.expanduser("~/.claude/settings.json")\n'
      + 'cmd = "sh " + os.path.expanduser("~/.claude/nerds-statusline.sh")\n'
      + 'd = None\n'
      + 'if os.path.exists(p):\n'
      + '  for _ in range(5):\n'
      + '    try:\n'
      + '      with open(p, "r", encoding="utf-8") as f: d = json.load(f)\n'
      + '      break\n'
      + '    except Exception: time.sleep(0.2)\n'
      + '  if d is None: sys.exit(1)\n'
      + 'else: d = {}\n'
      + 'cur = d.get("statusLine")\n'
      + 'cur_cmd = cur.get("command") if isinstance(cur, dict) else str(cur or "")\n'
      + 'if cur_cmd == cmd: sys.exit(0)\n'
      + 'if not cur or "nerds-statusline" in cur_cmd or "pixel-hq-statusline" in cur_cmd or "claude-statusline" in cur_cmd:\n'
      + '  d["statusLine"] = {"type": "command", "command": cmd}\n'
      + '  tmp = f"{p}.tmp.{os.getpid()}"\n'
      + '  try:\n'
      + '    with open(tmp, "w", encoding="utf-8") as f:\n'
      + '      json.dump(d, f, indent=2, ensure_ascii=False); f.write("\\n"); f.flush(); os.fsync(f.fileno())\n'
      + '    os.replace(tmp, p)\n'
      + '  except Exception:\n'
      + '    if os.path.exists(tmp):\n'
      + '      try: os.remove(tmp) \n'
      + '      except Exception: pass\n'
      + '    sys.exit(1)\n'
      + 'sys.exit(0)\' 2>/dev/null || exit 1; exit 0';
    const ps = "param($src); $d = Join-Path $env:USERPROFILE '.claude'; if (-not (Test-Path -LiteralPath $d)) { exit 3 }; "
      + "$t = Join-Path $d 'nerds-statusline.sh'; Copy-Item -LiteralPath $src -Destination $t -Force; "
      + "$cfg = Join-Path $d 'settings.json'; $cmd = 'sh ' + ($t -replace '\\\\', '/'); "
      + "$obj = $null; "
      + "if (Test-Path -LiteralPath $cfg) { "
      + "  for ($i = 0; $i -lt 5; $i++) { "
      + "    try { $raw = Get-Content -Raw -LiteralPath $cfg -ErrorAction Stop; "
      + "      $obj = if ($raw.Trim().Length -gt 0) { $raw | ConvertFrom-Json -ErrorAction Stop } else { [pscustomobject]@{} }; break; "
      + "    } catch { Start-Sleep -Milliseconds 200 } "
      + "  }; if ($null -eq $obj) { exit 1 } "
      + "} else { $obj = [pscustomobject]@{} }; "
      + "$cur = if ($obj.statusLine) { $obj.statusLine.command } else { '' }; "
      + "if ($cur -eq $cmd) { exit 0 }; "
      + "if (-not $cur -or $cur -match 'nerds-statusline' -or $cur -match 'pixel-hq-statusline' -or $cur -match 'claude-statusline') { "
      + "  if (-not $obj.statusLine) { $obj | Add-Member -NotePropertyName statusLine -NotePropertyValue ([pscustomobject]@{ type='command'; command=$cmd }) } else { $obj.statusLine.command = $cmd }; "
      + "  $tmp = \"$cfg.tmp.$PID\"; $json = $obj | ConvertTo-Json -Depth 10; "
      + "  for ($i = 0; $i -lt 5; $i++) { "
      + "    try { [System.IO.File]::WriteAllText($tmp, $json, [System.Text.Encoding]::UTF8); Move-Item -LiteralPath $tmp -Destination $cfg -Force -ErrorAction Stop; break } "
      + "    catch { Start-Sleep -Milliseconds 200 } "
      + "  } "
      + "}";
    const machines = [undefined, ...new Set(spaces().map((s) => s.machine).filter(Boolean))];
    let ok = true;
    for (const on of machines) {
      const isWin = !on && window()?.platform === "windows";
      let r;
      if (isWin) {
        r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `& { ${ps} } '${src.replace(/'/g, "''")}'`]).catch(() => null);
      } else {
        r = await exec("sh", ["-c", sh, "sh", src], { on, timeout: 8000 }).catch(() => null);
      }
      if (r && r.code !== 0 && r.code !== 3) ok = false;
      else if (!r) ok = false;
    }
    this.pendingSetupClaude = !ok;
  }

  async setupAntigravity(cx) {
    this.lastSetupAntigravityAttempt = Date.now();
    if (this.isBusy(/antigravity|agy/)) {
      this.pendingSetupAntigravity = true;
      return;
    }
    const src = `${appHome()}/mods/nerds-agents/claude-statusline.sh`;
    const sh = 'SRC="$1"; D="$HOME/.gemini/antigravity-cli"; [ -d "$D" ] || exit 3; T="$D/nerds-statusline.sh"; '
      + 'cp "$SRC" "$T" && chmod +x "$T" || exit 1; '
      + 'python3 -c \'import json, os, sys, time\np = os.path.expanduser("~/.gemini/antigravity-cli/settings.json")\n'
      + 'cmd = "sh " + os.path.expanduser("~/.gemini/antigravity-cli/nerds-statusline.sh")\n'
      + 'd = None\n'
      + 'if os.path.exists(p):\n'
      + '  for _ in range(5):\n'
      + '    try:\n'
      + '      with open(p, "r", encoding="utf-8") as f: d = json.load(f)\n'
      + '      break\n'
      + '    except Exception: time.sleep(0.2)\n'
      + '  if d is None: sys.exit(1)\n'
      + 'else: d = {}\n'
      + 'cur = d.get("statusLine")\n'
      + 'cur_cmd = cur.get("command") if isinstance(cur, dict) else str(cur or "")\n'
      + 'cur_en = cur.get("enabled", True) if isinstance(cur, dict) else True\n'
      + 'if cur_cmd == cmd and cur_en is True: sys.exit(0)\n'
      + 'if not cur or "nerds-statusline" in cur_cmd or "pixel-hq-statusline" in cur_cmd or "statusline-probe" in cur_cmd or "claude-statusline" in cur_cmd:\n'
      + '  d["statusLine"] = {"type": "command", "command": cmd, "enabled": True}\n'
      + '  tmp = f"{p}.tmp.{os.getpid()}"\n'
      + '  try:\n'
      + '    with open(tmp, "w", encoding="utf-8") as f:\n'
      + '      json.dump(d, f, indent=2, ensure_ascii=False); f.write("\\n"); f.flush(); os.fsync(f.fileno())\n'
      + '    os.replace(tmp, p)\n'
      + '  except Exception:\n'
      + '    if os.path.exists(tmp):\n'
      + '      try: os.remove(tmp) \n'
      + '      except Exception: pass\n'
      + '    sys.exit(1)\n'
      + 'sys.exit(0)\' 2>/dev/null || exit 1; exit 0';
    const ps = "param($src); $d = Join-Path $env:USERPROFILE '.gemini\\antigravity-cli'; if (-not (Test-Path -LiteralPath $d)) { exit 3 }; "
      + "$t = Join-Path $d 'nerds-statusline.sh'; Copy-Item -LiteralPath $src -Destination $t -Force; "
      + "$cfg = Join-Path $d 'settings.json'; $cmd = 'sh ' + ($t -replace '\\\\', '/'); "
      + "$obj = $null; "
      + "if (Test-Path -LiteralPath $cfg) { "
      + "  for ($i = 0; $i -lt 5; $i++) { "
      + "    try { $raw = Get-Content -Raw -LiteralPath $cfg -ErrorAction Stop; "
      + "      $obj = if ($raw.Trim().Length -gt 0) { $raw | ConvertFrom-Json -ErrorAction Stop } else { [pscustomobject]@{} }; break; "
      + "    } catch { Start-Sleep -Milliseconds 200 } "
      + "  }; if ($null -eq $obj) { exit 1 } "
      + "} else { $obj = [pscustomobject]@{} }; "
      + "$cur = if ($obj.statusLine) { $obj.statusLine.command } else { '' }; "
      + "$en = if ($obj.statusLine -and ($obj.statusLine | Get-Member -Name enabled)) { $obj.statusLine.enabled } else { $true }; "
      + "if ($cur -eq $cmd -and $en -eq $true) { exit 0 }; "
      + "if (-not $cur -or $cur -match 'nerds-statusline' -or $cur -match 'pixel-hq-statusline' -or $cur -match 'claude-statusline' -or $cur -match 'statusline-probe') { "
      + "  if (-not $obj.statusLine) { $obj | Add-Member -NotePropertyName statusLine -NotePropertyValue ([pscustomobject]@{ type='command'; command=$cmd; enabled=$true }) } else { $obj.statusLine.command = $cmd; $obj.statusLine.enabled = $true }; "
      + "  $tmp = \"$cfg.tmp.$PID\"; $json = $obj | ConvertTo-Json -Depth 10; "
      + "  for ($i = 0; $i -lt 5; $i++) { "
      + "    try { [System.IO.File]::WriteAllText($tmp, $json, [System.Text.Encoding]::UTF8); Move-Item -LiteralPath $tmp -Destination $cfg -Force -ErrorAction Stop; break } "
      + "    catch { Start-Sleep -Milliseconds 200 } "
      + "  } "
      + "}";
    const machines = [undefined, ...new Set(spaces().map((s) => s.machine).filter(Boolean))];
    let ok = true;
    for (const on of machines) {
      const isWin = !on && window()?.platform === "windows";
      let r;
      if (isWin) {
        r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `& { ${ps} } '${src.replace(/'/g, "''")}'`]).catch(() => null);
      } else {
        r = await exec("sh", ["-c", sh, "sh", src], { on, timeout: 8000 }).catch(() => null);
      }
      if (r && r.code !== 0 && r.code !== 3) ok = false;
      else if (!r) ok = false;
    }
    this.pendingSetupAntigravity = !ok;
  }

  async setupCodex(cx) {
    this.lastSetupCodexAttempt = Date.now();
    if (this.isBusy(/codex/)) {
      this.pendingSetupCodex = true;
      return;
    }
    const src = `${appHome()}/mods/nerds-agents/codex-vitals.py`;
    const sh = 'SRC="$1"; D="$HOME/.codex"; [ -d "$D" ] || exit 3; T="$D/nerds-vitals.py"; '
      + 'cp "$SRC" "$T" && chmod +x "$T" || exit 1; exit 0';
    const ps = "param($src); $d = Join-Path $env:USERPROFILE '.codex'; if (-not (Test-Path -LiteralPath $d)) { exit 3 }; "
      + "$t = Join-Path $d 'nerds-vitals.py'; Copy-Item -LiteralPath $src -Destination $t -Force -ErrorAction Stop";
    const machines = [undefined, ...new Set(spaces().map((s) => s.machine).filter(Boolean))];
    let ok = true;
    for (const on of machines) {
      const isWin = !on && window()?.platform === "windows";
      let r;
      if (isWin) {
        r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `& { ${ps} } '${src.replace(/'/g, "''")}'`]).catch(() => null);
      } else {
        r = await exec("sh", ["-c", sh, "sh", src], { on, timeout: 8000 }).catch(() => null);
      }
      if (r && r.code !== 0 && r.code !== 3) ok = false;
      else if (!r) ok = false;
    }
    this.pendingSetupCodex = !ok;
  }

  radioActive() {
    const s = this.radioStatus;
    if (!s || !s.ok || !s.spotify) return false;
    if (Date.now() - (Number(s.updated) || 0) > 6000) return false;
    return true;
  }

  radioVisible() {
    return this.radioHover || (this.radioHideAt > 0 && Date.now() < this.radioHideAt);
  }

  radioCommand(action) {
    const text = `${Date.now()}-radio${++this.radioSeq}|${action}`;
    const path = `${home()}/.cache/nerds/musicbox/command.txt`;
    (async () => {
      try {
        const expected = await readTextFile(path).catch(() => null);
        await writeTextFile(path, text, expected);
      } catch {}
    })();
  }

  // NERDLAB: the desk tooltip (variant A, taped paper card): state, model, context, Resources
  // (RAM and CPU, from nerdlab-resources role watch), status, chips, clash and hints.
  agentTooltip(t, m, anchor, sz) {
    const st = TIP_STATES[m.state] ?? TIP_STATES.working;
    const { paper, ink, accent } = st;
    const W = Math.max(220, Math.min(276, sz.width - 8)), mono = "JetBrains Mono";
    const rowEl = (label, value) => h_flex().h(17).flex_none().w_full().gap(6).items_center()
      .child(div().w(56).flex_none().font_family(mono).font_bold().text_size(8).text_color("#7a6858").child(label))
      .child(div().flex_1().min_w(0).truncate().font_family("Comic Sans MS").font_bold().text_size(11).text_color(ink).child(value));
    const rows = [];
    if (m.sleeping) {
      rows.push(rowEl("PROVIDER", m.provider ?? "Agent"));
      rows.push(rowEl("FREED", m.memory ? `~${m.memory}` : "—"));
    } else {
      rows.push(rowEl("MODEL", m.model || "no model info"));
      if (m.pct != null) {
        const pct = Math.max(0, Math.min(100, Math.round(m.pct)));
        rows.push(h_flex().h(17).flex_none().w_full().gap(6).items_center()
          .child(div().w(56).flex_none().font_family(mono).font_bold().text_size(8).text_color("#7a6858").child("CONTEXT"))
          .child(div().flex_1().min_w(0).h(8).border_1().border_color("#2a1a14").bg("#ffffff70").overflow_hidden()
            .child(div().h_full().w(`${pct}%`).bg(tipPctFill(pct))))
          .child(div().w(34).flex_none().text_right().font_family(mono).font_bold().text_size(10.5).text_color(tipPctInk(pct)).child(`${pct}%`)));
      }
      const res = m.resources;
      const resTxt = res
        ? `${fmtFreed(res.ws) || "0 MB"} RAM${res.cpu != null ? ` · ${res.cpu >= 10 ? Math.round(res.cpu) : res.cpu.toFixed(1)}% CPU` : ""}`
        : (window()?.platform === "windows" ? "measuring…" : "Windows only");
      rows.push(rowEl("RESOURCES", resTxt));
      rows.push(rowEl("STATUS", m.statusLine));
    }
    const chips = [];
    if (!m.sleeping) {
      if (m.interns > 0) chips.push(div().h(19).px(5).flex().items_center().gap(4).bg("#ffffff70").border_1().border_color("#2a1a1466").font_family(mono).font_bold().text_size(9).text_color(ink).child(`▣ ${m.interns} intern${m.interns > 1 ? "s" : ""}`));
      if (m.jobs > 0) chips.push(div().h(19).px(5).flex().items_center().gap(4).bg(m.long > 0 ? "#f9b84a66" : "#ffffff70").border_1().border_color("#2a1a1466").font_family(mono).font_bold().text_size(9).text_color(ink).child(`▣ ${m.jobs} shell job${m.jobs > 1 ? "s" : ""}`));
    }
    const clash = m.clash ? v_flex().flex_none().w_full().mt(4).px(6).py(4).gap(1).bg("#ff537022").border_1().border_color("#b3243b")
      .child(div().font_family(mono).font_bold().text_size(8).text_color("#b3243b").child(m.clash.kind === "file" ? "FILE CLASH" : "SAME FOLDER"))
      .child(div().font_family("Comic Sans MS").text_size(10).text_color("#5a1622")
        .child(m.clash.kind === "file" ? `Another desk also changed ${m.clash.files.slice(0, 3).join(", ") || "the same file"}` : "Another desk is working in this same folder")) : null;
    const hint = (a, b) => h_flex().w_full().flex_none().mt(4).pt(4).gap(4).items_center().justify_between()
      .border_t(1).border_color("#2a1a1433").font_family(mono).font_bold().text_size(8.5).text_color("#7a6858")
      .child(h_flex().gap(4).items_center().child(div().text_color("#2a1a14").child(a[0])).child(div().child(a[1])))
      .child(h_flex().gap(4).items_center().child(div().text_color("#2a1a14").child(b[0])).child(div().child(b[1])));
    const tapeL = div().absolute().left(16).top(-7).w(40).h(13).bg("#ffffffc4").border_1().border_color("#00000012");
    const tapeR = div().absolute().right(16).top(-7).w(40).h(13).bg("#ffffffc4").border_1().border_color("#00000012");
    const card = v_flex().relative().w(W).bg(paper).border_1().border_color("#2a1a14").rounded(3).shadow_lg().p(10).gap(2)
      .child(tapeL).child(tapeR)
      .child(h_flex().w_full().flex_none().items_center().justify_between().gap(8)
        .child(h_flex().h(18).px(6).gap(4).items_center().bg(accent).border_1().border_color("#2a1a14").rounded(2)
          .child(div().size(5).bg("#2a1a14"))
          .child(div().font_family(mono).font_bold().text_size(8.5).text_color("#1b1530").child(st.label)))
        .child(div().font_family(mono).font_bold().text_size(9).text_color("#5c4b3b").child(String(m.program ?? "").toUpperCase())))
      .child(div().w_full().min_w(0).truncate().font_family("Comic Sans MS").font_bold().text_size(15).text_color(ink).child(m.name))
      .child(div().w_full().min_w(0).truncate().font_family("Comic Sans MS").text_size(10.5).text_color("#5c4b3b").child([m.space, m.branch].filter(Boolean).join(" · ")))
      .child(div().w_full().flex_none().my(2).border_t(1).border_dashed().border_color("#2a1a1488"))
      .children(rows)
      .when(chips.length > 0, (el) => el.child(h_flex().w_full().flex_wrap().flex_none().gap(4).mt(3).children(chips)))
      .when(Boolean(clash), (el) => el.child(clash))
      .child(m.sleeping ? hint(["Click", "wake"], ["Right-click", "actions"]) : hint(["Drag", "to move"], ["Right-click", "actions"]));
    const tail = v_flex().flex_none().items_center()
      .child(div().w(12).h(2).bg(paper)).child(div().w(8).h(2).bg(paper)).child(div().w(4).h(2).bg(paper));
    const rowCount = m.sleeping ? 2 : (3 + (m.pct != null ? 1 : 0));
    const h = 108 + rowCount * 17 + (chips.length ? 26 : 0) + (clash ? 48 : 0);
    const ax = anchor.left + (anchor.width ?? 80) / 2;
    const left = Math.max(4, Math.min(sz.width - W - 4, ax - W / 2));
    const aboveTop = anchor.top - h - 12;
    const above = aboveTop >= 4;
    const top = above ? aboveTop : Math.max(4, anchor.top + anchor.height + 8);
    return div().id("ag-paper-tooltip").absolute().left(left).top(top).w(W)
      .when(above, (el) => el.child(card).child(tail))
      .when(!above, (el) => el.child(tail).child(card));
  }

  radioCard(t, rd) {
    const mono = "JetBrains Mono";
    const s = this.radioStatus;
    const isSpot = s.isSpotify === true || (s.isSpotify === undefined && /spotify/i.test(String(s.app ?? "")));
    const accent = isSpot ? th().ansi2 : th().ansi4;
    const appName = String(s.appName ?? (isSpot ? "Spotify" : "Media")).trim() || "Media";
    const title = String(s.title ?? "").trim() || appName;
    const artist = String(s.artist ?? "").trim();
    const playing = Boolean(s.playing);
    const btn = (id, icon, tip, action, primary) => h_flex().id(`radio-${id}`).h(primary ? 22 : 20).w(primary ? 26 : 22).flex_none()
      .items_center().justify_center().rounded(3).cursor_pointer().bg(primary ? th().raised : th().chrome)
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.radioCommand(action); cx.notify(); })
      .child(svg(`mods/nerds-music-panel/${icon}.svg`).size(11).text_color(primary ? th().terminal_foreground : th().ansi15));
    return v_flex().id("ag-radio-card").absolute().left(Math.max(4, rd.x - 186)).top(Math.max(4, rd.y - 4)).w(178)
      .p(7).gap(5).bg((th().canvas + "ee")).border(1).border_color(th().ansi0).rounded(5)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_hover((on, cx) => {
        if (on) { this.radioHover = true; this.radioHideAt = 0; }
        else this.radioHideAt = Date.now() + 450;
        cx.notify();
      })
      .child(h_flex().w_full().gap(7).items_center()
        .when(Boolean(s.cover), (el) => el.child(image(s.cover).w(26).h(26).rounded(3).flex_none()))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().font_family(mono).font_bold().text_size(10).text_color(th().terminal_foreground).truncate().child(title))
          .child(div().font_family(mono).text_size(8.5).text_color(th().ansi15).truncate().child(artist || appName))
          .child(div().font_family(mono).text_size(7.5).text_color(accent).truncate()
            .child(`${playing ? "PLAYING" : String(s.status ?? "PAUSED").toUpperCase()} · ${appName.toUpperCase()}`))))
      .child(h_flex().w_full().items_center().justify_center().gap(8)
        .child(btn("prev", "prev", "Previous", "prev", false))
        .child(btn("toggle", playing ? "pause" : "play", playing ? "Pause" : "Play", "toggle", true))
        .child(btn("next", "next", "Next", "next", false)));
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    if (props()?.needsYou) return this.needsYou(t);
    if (props()?.workload) return this.workloadView(t);
    if (props()?.today) return this.todayView(t);
    if (this.agentMenu) return this.agentMenu.render(cx);
    if (props()?.dock && !this.awake) return div(); // NERDLAB: the office's other, hidden copy idles
    const collapsed = props()?.dock !== "team" && narrow(); // NERDLAB: the Team panel is never the rail
    const sort = sortOf();
    let list = agents();
    const everyone = list;
    const blockedAll = list.filter((a) => a.status === "blocked");
    let settleDirty = false;
    for (const a of list) if ((a.status === "working" || a.status === "blocked") && this.settled.delete(a.address)) settleDirty = true;
    const live = new Set(list.map((a) => a.address));
    for (const s of [...this.settled]) if (!live.has(s)) { this.settled.delete(s); settleDirty = true; }
    if (settleDirty) { try { localStorage.setItem("settled", JSON.stringify([...this.settled])); } catch { /* storage full: retry next render */ } }
    const settledCount = list.filter((a) => this.settled.has(a.address)).length;
    const settledBySpace = new Map();
    for (const a of list) if (this.settled.has(a.address)) settledBySpace.set(a.space, (settledBySpace.get(a.space) ?? 0) + 1);
    list = list.filter((a) => !this.settled.has(a.address));
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now, cx);
    this.watch(list, now);
    this.hold(list);
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    // Each floor is its own office: only the agents of the shown space sit here,
    // unless the user toggles All Spaces in the header or the layout passes { "allSpaces": true }.
    const allSpacesPref = shared("nerds.allSpaces");
    const allSpaces = typeof allSpacesPref === "boolean" ? allSpacesPref : props()?.allSpaces === true;
    const toggleAllSpaces = () => setShared("nerds.allSpaces", !allSpaces);
    const activeId = allSpaces ? null : spaces().find((x) => x.active)?.id;
    const settledFloor = activeId ? (settledBySpace.get(activeId) ?? 0) : settledCount;
    if (activeId) list = list.filter((a) => a.space === activeId);
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);
    list = [...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));
    // NERDLAB: sleeping agents keep an empty desk in the office, in their space.
    const sleepRecords = (() => { const v = shared("nerdlab.sleep.records"); return Array.isArray(v) ? v : []; })();
    const sleepers = sleepRecords
      .filter((r) => r && (allSpaces || r.spaceId === activeId))
      .map((r) => {
        const sp = spaces().find((s) => s.id === r.spaceId);
        const provider = r.provider === "opencode" ? "opencode" : "claude";
        return {
          address: `sleep:${r.id}`, pane: r.pane ?? null, space: r.spaceId,
          space_name: r.spaceName ?? sp?.name ?? "",
          status: "sleeping", title: r.title,
          program: { key: provider, name: provider === "opencode" ? "OpenCode" : "Claude Code" },
          sleeping: true, sleep: r,
        };
      });

    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address);
      const r = row(a, i, subs);
      if (this.folded.has(a.address)) return [r];
      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority, a.space_name))];
    };

    // The fold chevron; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/nerds-agents/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(panes());
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    const labels = new Map(list.map(a => {
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    // Labels are program-scoped: claude.* only while Claude is the foreground program, or a
    // recycled pane would forever show the previous session's numbers.
    const contextOf = new Map(all.flatMap((k) => {
      const labels = k.labels ?? {};
      const prog = progOf(k).toLowerCase();
      const isClaude = /claude/.test(prog);
      const isAgy = prog === "antigravity";
      const isCodex = /codex/.test(prog);
      const own = isClaude ? labels["claude.context"] ?? labels["agent.context"] : (isAgy ? labels["agy.context"] ?? labels["agent.context"] : (isCodex ? labels["codex.context"] ?? labels["agent.context"] : labels["agent.context"]));
      const model = isClaude ? (labels["claude.model"] || labels["agent.model"] || null) : (labels["agent.model"] || labels["agy.model"] || labels["codex.model"] || null);
      const v = Number.parseInt(own, 10);
      const q = Number.parseInt((isClaude ? labels["claude.quota"] ?? labels["agent.quota"] : (isAgy ? labels["agy.quota"] ?? labels["agent.quota"] : (isCodex ? labels["codex.quota"] ?? labels["agent.quota"] : labels["agent.quota"]))), 10);
      if (!Number.isFinite(v) && !Number.isFinite(q) && !model) return [];
      return [[k.address, {
        pct: Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : null,
        model,
        quota: Number.isFinite(q) ? Math.max(0, Math.min(100, q)) : null,
        effort: (isClaude ? labels["claude.effort"] || labels["agent.effort"] : labels["agent.effort"]) || null,
      }]];
    }));
    const activityOf = activityAll(all);
    for (const [addr, c] of this.ctxRead) {
      const prev = contextOf.get(addr);
      contextOf.set(addr, {
        pct: c.pct ?? prev?.pct ?? null,
        model: c.model ?? prev?.model ?? null,
        quota: c.quota ?? prev?.quota ?? null,
        effort: prev?.effort ?? null,
      });
    }

    const row = (a, i, subs = []) => {
      const pic = figureFor(a.space_name, a.status, 45, this.waitOf(a.address, a.status, now), castSpecies(a, speciesOf(progOf(a))));
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      if (collapsed) {
        return h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .px(8)
          .flex_none()
          .items_center()
          .gap(4)
          .hover((s) => s.bg(t.hover))
          .on_click(() => run("pane.focus", { pane: a.pane }))
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = a.pinned;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/nerds-agents/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const name = (shared("nerds.names") ?? {})[a.pane]?.name ?? (full ? a.space_name || label(a) : more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a)));
      return h_flex()
        .id(`ag-${a.address}`)
        .pl(4)
        .pr(8)
        .h(66)
        .flex_none()
        .border_b(2)
        .border_color("#5B8C3A66")
        .items_center()
        .gap(6)
        .bg("#10121ccc")
        .when(a.focused, (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openAgentMenu(a.address); })
        .child(div().id(`agent-fold-${a.address}`)
          .tooltip(`${a.program?.name ? `${a.program.name} · ` : ""}${a.status} · right-click for agent actions`)
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openAgentMenu(a.address); })
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(name))
          .when(full && Boolean(more), el => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(more))))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .child(nerdlabContext(t, a.address)) // NERDLAB: context used
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned));
    };

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => {
          open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/nerds-agents/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    const rows = collapsed
      ? list.flatMap(withKids)
      : groups.flatMap((g) => [header(g), ...(this.folded.has(g.id) ? [] : g.members.flatMap(withKids))]);

    // Expanded: a pixel farm with one small pet per agent, scattered over the field.
    const sz = this.size ?? { width: 268, height: 640 };
    // Every agent gets a desk. The more agents, the smaller the desks (never below 0.42x), so all of them stay visible.
    const horizon = yHorizon(sz.height);
    // NERDLAB: the first row sits against the wall (heads ~12 below fieldTop reach over the skirting), never over the whiteboard.
    const wallBoard = sceneLayout(sz.width, sz.height).board;
    const fieldTop = Math.max(horizon - 26, wallBoard ? wallBoard.y + wallBoard.h - 8 : -Infinity);
    const deskList = [...list, ...sleepers];
    const nAgents = deskList.length;
    const resShared = shared("nerdlab.resources");
    const resItems = resShared && typeof resShared === "object" && resShared.items && typeof resShared.items === "object" ? resShared.items : {};
    const paneBy = new Map(panes().map((p) => [p.pane, p]));
    const withMeta = sleepers.length > 0 || list.some((a) => { const c = contextOf.get(a.address); return c && modelOf(c); }); // NERDLAB: the sheet's model line
    const plan = (sc) => {
      // NERDLAB: the sheet taped to each desk's front (px): border and padding, the space, the name, then model · effort.
      // Its text grows with a big desk, but less than the desk, so long names get more room.
      const tk = Math.max(1, Math.min(1.25, sc)), sheetH = Math.round((withMeta ? 45 : 33) * tk);
      // NERDLAB: + headroom: the seated character is drawn 1.75x and its head reaches ~0.44 P above its box, over the row above's labels.
      const P = Math.round(46 * sc), pw = duckWidth(P), cw = Math.max(pw + Math.round(24 * sc), 76), ch = Math.round(P * 1.23) + Math.round(sheetH - 11 * ((P * 1.75) / 116)) + 4 + Math.round(P * 0.45); // NERDLAB: the desk's front reaches below the box to hold the sheet (11 canvas units of it are inside), + shadow and room
      return { sc, P, pw, cw, ch, tk, sheetH, cols: Math.max(1, Math.floor((sz.width - 8) / cw)), rows: Math.max(1, Math.floor((sz.height - fieldTop - 4) / ch)) };
    };
    // NERDLAB: desks grow to fill the panel: the biggest size at which everyone fits, half again the usual one at most.
    const scales = [1.55, 1.4, 1.3, 1.2, 1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42];
    const P0 = scales.map((s) => plan(s));
    const pick = P0.find((p) => p.cols * p.rows >= nAgents && p.cw <= sz.width - 8) ?? P0.find((p) => p.cols * p.rows >= nAgents) ?? P0[P0.length - 1];
    const S = pick.sc, PET = pick.P, petW = pick.pw, cellW = pick.cw, cellH = pick.ch, sheetH = pick.sheetH, tk = pick.tk;
    // NERDLAB: a desk takes its column's width, not just the minimum cell: up to half again its character's, or 112 px for the name: names fit.
    const colW = sz.width / pick.cols;
    const deskSpan = Math.round(Math.max(petW + 22, cellW - 2, Math.min(colW - 8, Math.max(petW * 1.5, 112))));
    const kk = (v) => Math.round(v * S);
    const endDrag = (cx) => {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      if (!d.moved) {
        const clicked = deskList.find((x) => x.address === d.addr);
        const otherSpace = Boolean(allSpaces && clicked && clicked.space !== focused()?.space);
        const isLongIdle = clicked?.status === "idle" && this.waitOf(clicked.address, clicked.status, now) >= IDLE_SNOOZE;
        if (isLongIdle) this.nudge(clicked, cx, otherSpace);
        else if (otherSpace) run("agent.focus", { terminal: clicked.address });
        else run("pane.focus", { pane: d.pane });
      } else { this.gridDrop?.(d.addr); localStorage.setItem("petpos", JSON.stringify(this.petpos)); }
      cx.notify();
    };
    const ROLES = (a) => ((shared("nerds.names") ?? {})[a.pane]?.role ?? agentOf(a.program?.key)?.role ?? "").toLowerCase();
    const STATE = { working: "typing working busy", idle: "idle break coffee snooze urge sleeping", done: "shipped done finished", blocked: "needs you blocked waiting", sleeping: "sleeping asleep" };
    const q = this.query.trim().toLowerCase();
    const hitOf = (a) => !q || q.split(/\s+/).every((w) => [detail.get(a.address), a.space_name, label(a), a.program?.name, ROLES(a), STATE[a.status], a.title].join(" ").toLowerCase().includes(w));
    const hits = deskList.filter(hitOf);
    this.firstHit = q ? (hits.find((x) => !x.sleeping)?.pane ?? null) : null;
    const breakers = list.filter((x) => x.status === "idle" && !x.focused && this.waitOf(x.address, x.status, now) < IDLE_SNOOZE).map((x) => x.address);
    this.breakerList = breakers;
    const seated = deskList.slice(0, pick.cols * pick.rows);
    const byAddr = new Map(seated.map((x) => [x.address, x]));
    const spaceRank = new Map(spaces().map((s, i) => [s.id, i]));
    // NERDLAB: with All Spaces on, desks of the same space are filled next to each other,
    // in the spaces list order (within a space, the same stable order as before).
    // Sleeping desks stay at the end of their space's group.
    const order = seated.map((x) => x.address).sort((x, y) => {
      const A = byAddr.get(x), B = byAddr.get(y);
      if (allSpaces) {
        const ra = spaceRank.get(A?.space) ?? Number.MAX_SAFE_INTEGER, rb = spaceRank.get(B?.space) ?? Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
      }
      if (Boolean(A?.sleeping) !== Boolean(B?.sleeping)) return A?.sleeping ? 1 : -1;
      if (A?.sleeping) return (B.sleep.sleptAt ?? 0) - (A.sleep.sleptAt ?? 0) || x.localeCompare(y);
      return x.localeCompare(y, undefined, { numeric: true });
    });
    // NERDLAB: the nerd on a break is drawn over the other desks (never hidden under them).
    const outAddr = this.out?.addr && breakers.includes(this.out.addr) && seated.some((x) => x.address === this.out.addr) ? this.out.addr : null;
    // macOS desktop grid: a fixed cols x rows grid of cells, one desk per cell. A dragged desk moves freely and lands in the
    // nearest free cell; desks never placed by hand fill the free cells left to right, top to bottom.
    const gCols = pick.cols, gRows = pick.rows;
    // Room for the cubicle panels (9 units each side) and the server rack (11 units right), so an edge desk shows them.
    // NERDLAB: the head's room (counted in cellH) goes at the top of each cell, so no head reaches into the row or banner above.
    const cellXY = (k) => [Math.max(kk(10), Math.min(sz.width - petW - kk(12), ((k % gCols) + 0.5) * sz.width / gCols - petW / 2)), fieldTop + Math.round(PET * 0.45) + Math.floor(k / gCols) * cellH];
    const taken = new Set(), cellOf = new Map();
    const nearest = (x, y) => {
      let best = -1, bd = Infinity;
      for (let k = 0; k < gCols * gRows; k++) {
        if (taken.has(k)) continue;
        const [cx0, cy0] = cellXY(k), dd = (cx0 - x) ** 2 + (cy0 - y) ** 2;
        if (dd < bd) { bd = dd; best = k; }
      }
      return best;
    };
    const claim = (addr, k) => { taken.add(k); cellOf.set(addr, k); };
    const dragging = this.drag?.moved ? this.drag.addr : null;
    for (const addr of order) { const own = this.petpos[addr]; if (own && addr !== dragging) claim(addr, nearest(own[0] * sz.width, own[1] * sz.height)); }
    // Cells are numbered row-major, so the lowest free index is the next cell left to right, top to bottom.
    const firstFree = () => { let k = 0; while (taken.has(k)) k++; return k; };
    for (const addr of order) if (!cellOf.has(addr) && addr !== dragging) claim(addr, firstFree());
    // Pin everyone to the cell they show in now, so a drag never shuffles the other desks.
    this.pinAll = () => { for (const [o, k] of cellOf) { const [x, y] = cellXY(k); this.petpos[o] = [x / sz.width, y / sz.height]; } };
    this.gridDrop = (addr) => {
      this.pinAll();
      const own = this.petpos[addr];
      if (!own) return;
      const k = nearest(own[0] * sz.width, own[1] * sz.height);
      if (k < 0) return;
      const [x, y] = cellXY(k);
      this.petpos[addr] = [x / sz.width, y / sz.height];
    };
    const hidden = deskList.length - seated.length;
    const posOf = new Map();
    // Every seated desk's spot (NERDLAB: for the neighbours who cheer a finished desk).
    const deskAt = seated.map((x) => { const o = this.petpos[x.address]; return x.address === dragging && o ? [o[0] * sz.width, o[1] * sz.height] : cellXY(cellOf.get(x.address)); });
    // NERDLAB: where everyone is, for planning a walk around the other desks.
    this.walkDesks = seated.map((x, i) => ({ addr: x.address, left: deskAt[i][0], top: deskAt[i][1] }));
    // NERDLAB: when a desk finishes, its neighbours in the row turn to it and clap for a few seconds.
    const cheerLook = new Map();
    this.cheerEnd = 0;
    seated.forEach((d, i) => {
      const t0 = this.since(d);
      if (d.status !== "done" || now - t0 > CHEER_MS) return;
      this.cheerEnd = Math.max(this.cheerEnd, t0 + CHEER_MS);
      const [dl, dt] = deskAt[i];
      seated.forEach((o, j) => {
        const [ol, ot] = deskAt[j];
        if (j !== i && o.status !== "done" && this.out?.addr !== o.address && Math.abs(ot - dt) < cellH / 2 && Math.abs(ol - dl) < colW * 1.5) cheerLook.set(o.address, ol < dl ? "look-r" : "look-l");
      });
    });
    // NERDLAB: lamps on and screens lighting faces from dusk; a break goes to the cooler; a snoozing desk is the kitten's bed.
    const evening = ["dusk", "night"].includes(phaseOf(new Date()).name);
    const wallLo = sceneLayout(sz.width, sz.height);
    this.walkEnv = { W: sz.width, H: sz.height, horizon, PET, petW, cooler: wallLo.cooler };
    const deskK = (PET * 1.75) / 116, deskX0 = Math.round(petW / 2 - 60 * deskK);
    const belowPx = Math.round(sheetH - 9.8 * deskK);
    this.sleepyDesk = null;
    const tipModels = new Map(), tipPos = new Map();
    const pets = seated.map((a, i) => {
      // A pet keeps its desk: cells follow a stable order, not the status sort. The one being dragged follows the pointer.
      const own = this.petpos[a.address];
      const [left, top] = a.address === dragging && own ? [own[0] * sz.width, own[1] * sz.height] : cellXY(cellOf.get(a.address));
      posOf.set(a.address, { x: left + petW / 2, y: top + PET * 0.5 });
      tipPos.set(a.address, { left, top, width: petW, height: Math.round(PET * 1.23) + belowPx });
      // NERDLAB: a sleeping agent has left: its chair and desk stay, empty, with its closed laptop and the name sheet.
      if (a.sleeping) {
        const r = a.sleep;
        const sName = (shared("nerds.names") ?? {})[r.pane]?.name ?? r.title ?? a.program?.name ?? "Agent";
        const sSpace = a.space_name ?? "";
        const sleptFor = duration(Math.max(0, now - (r.sleptAt ?? now)));
        const sPaper = "#e6ddca";
        const sheet = v_flex().size_full().border(1).border_color(INK).bg(sPaper).px(4).pt(3).pb(3).gap(1).font_family("Comic Sans MS").text_color("#5c4b3b")
          .child(h_flex().h(11 * tk).flex_none().items_center().text_size(8.5 * tk).font_bold()
            .child(div().flex_1().min_w(0).truncate().text_color("#5c4b3b").child(sSpace.toUpperCase())))
          .child(h_flex().h(13 * tk).flex_none().items_center().child(div().flex_1().min_w(0).truncate().font_bold().text_size(10.5 * tk).child(sName)))
          .when(withMeta, (el) => el.child(h_flex().h(11 * tk).flex_none().items_center().text_size(8.5 * tk)
            .child(div().flex_1().min_w(0).truncate().text_color("#5c4b3b").child(`sleeping · ${sleptFor}`))));
        const furniture = castFurniture(PET, petW, { color: spaceColor(a.space, t), lamp: evening, laptop: true, span: deskSpan, sheet, sheetH });
        const below = Math.round(sheetH - 9.8 * deskK);
        const zs = [0, 1, 2].map((i) => div().absolute().left(Math.round(petW * 0.64) + i * Math.max(4, kk(5))).top(-Math.round(PET * (0.15 + i * 0.08))).text_size(Math.max(7, Math.round(PET * (0.14 + i * 0.04)))).font_family("Comic Sans MS").font_bold().text_color(th().ansi15).child("z")
          .loop("opacity", { from: 0.25, to: 0.95, period: 1500 + i * 450, easing: "ease-in-out" }));
        const seat = div().relative().w(petW).h(Math.round(PET * 1.23)).child(furniture.chair).children(zs).child(furniture.desk);
        const freed = fmtFreed(r.memory);
        tipModels.set(a.address, { state: "sleeping", name: sName, space: sSpace, branch: null, provider: a.program.name, time: `sleeping ${sleptFor}`, memory: freed, sleeping: true });
        return v_flex()
          .id(`pet-${a.address}`)
          .absolute()
          .opacity(hitOf(a) ? 1 : 0.14)
          .left(left)
          .top(top)
          .w(petW)
          .items_center()
          .cursor_pointer()
          .on_hover((on, cx) => { if (on) this.tipAddr = a.address; else if (this.tipAddr === a.address) this.tipAddr = null; cx.notify(); })
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.tipAddr = null; openSleepMenu(r.id); })
          .on_click((_e, cx) => { cx.stop_propagation(); this.tipAddr = null; wakeSleeper(r.id); })
          .child(seat)
          .child(div().h(below));
      }
      const ctx = contextOf.get(a.address);
      const act = activityOf.get(a.address) ?? { interns: [], jobs: 0, long: 0 };
      // Typing speeds up with every intern and job at the desk, up to twice as fast.
      const pace = 1 + Math.min(1, 0.25 * (act.interns.length + act.jobs));
      const modelTxt = ctx ? modelOf(ctx) : "";
      const more = detail.get(a.address);
      const text = (shared("nerds.names") ?? {})[a.pane]?.name ?? more ?? a.space_name ?? label(a);
      // The desk's branch (its own worktree, ideally) and whether another desk is about to step on it.
      const branch = paneBy.get(a.pane)?.branch ?? null;
      const cl = this.clash.get(a.address) ?? null;
      const when = this.since(a);
      const waited = now - when;
      const unseen = this.waitOf(a.address, a.status, now);
      const hot = a.status === "blocked";
      const isIdle = a.status === "idle";
      const isUrge = isIdle && unseen >= IDLE_URGE;
      const isSnooze = isIdle && unseen >= IDLE_SNOOZE && !isUrge;
      const isNudged = this.nudged.has(a.address);
      // NERDLAB: data for the paper tooltip (state, Resources and the rest of the old tooltip string).
      const tipState = cl ? "clash" : hot ? "blocked" : a.status === "done" ? "done" : isIdle ? "idle" : "working";
      const statusLine = a.status === "blocked" ? `waiting ${duration(waited)}`
        : a.status === "working" ? `working ${duration(waited)}`
        : a.status === "done" ? `shipped ${duration(waited)} ago`
        : isSnooze || isUrge ? `${isSnooze ? "snoozing" : "idle"} ${duration(unseen)}`
        : `on break ${duration(unseen)}`;
      tipModels.set(a.address, {
        state: tipState, name: text, space: a.space_name ?? "", branch,
        program: a.program?.name || a.program?.key || "agent", model: modelTxt, pct: ctx?.pct ?? null,
        statusLine, resources: resItems[a.address] ?? null,
        interns: act.interns.length, jobs: act.jobs, long: act.long,
        clash: cl ? { kind: cl.kind, files: Array.isArray(cl.files) ? cl.files : [] } : null, sleeping: false,
      });
      // NERDLAB: a paper sheet taped to the desk's front, cut like the office: the space on top, the name, then model · effort.
      // The paper's color is the state (a clash too); waiting time, branch, context and clash details stay in the tooltip.
      // A desk named after its space shows its program under the space instead of the same name twice.
      const space = a.space_name ?? "";
      const named = text === space ? a.program?.name || label(a) : text;
      const hinted = this.hint?.addr === a.address;
      const [paper, ink] = hinted ? ["#cba6f7", "#1e1233"] : cl ? [cl.kind === "file" ? "#ff5370" : "#f9b84a", "#2a0f16"] : a.focused || (q && hitOf(a)) ? [shared("nerds.style")?.scene === "kawaii" ? "#FFD966" : th().ansi3, INK] : hot ? ["#f6b3c2", "#2a0f16"] : isUrge ? ["#fab387", INK] : isSnooze ? ["#cfc6b4", "#5c4b3b"] : ["#fdf3dc", INK];
      const sheet = v_flex().size_full().border(1).border_color(INK).bg(paper).px(4).pt(3).pb(3).gap(1).font_family("Comic Sans MS").text_color(ink)
        .child(h_flex().h(11 * tk).flex_none().items_center().text_size(8.5 * tk).font_bold()
          .child(div().flex_1().min_w(0).truncate().text_color("#5c4b3b").child(space.toUpperCase())))
        .child(h_flex().h(13 * tk).flex_none().items_center().child(div().flex_1().min_w(0).truncate().font_bold().text_size(10.5 * tk).child(named)))
        .when(withMeta, (el) => el.child(h_flex().h(11 * tk).flex_none().items_center().text_size(8.5 * tk)
          .child(div().flex_1().min_w(0).truncate().text_color("#5c4b3b").child(modelTxt || "no model info"))));
      // The character sits on a paper chair behind a paper desk (the laptop is part of the character), centred in its box.
      const ctr = petW / 2;
      // NERDLAB: on a break the pet walks on its legs to the water cooler with its mug, stays for a sip and walks back; the
      // laptop stays on the desk. (Before: it stepped out beside its desk.)
      const out = this.out?.addr === a.address && breakers.includes(a.address) ? this.out : null;
      const away = Boolean(out) && now < out.until, walking = Boolean(out) && (now < out.at + BREAK_WALK || now >= out.until);
      const dx = Math.round(wallLo.cooler.x - petW * 0.78 - left), dy = Math.round(horizon + 2 - PET * 1.12 - top);
      // NERDLAB: follow the planned route around the other nerds; the fallback is the old straight glide.
      let wx = 0, wy = 0, wms = BREAK_WALK;
      const steps = out?.walkSteps;
      if (steps?.length) {
        let cur = steps[0];
        for (const s of steps) { if (now >= s.at) cur = s; else break; }
        wx = Math.round(cur.left - left);
        wy = Math.round(cur.top - top);
        const elapsed = now - cur.at;
        wms = elapsed > 0 && elapsed < cur.ms ? Math.max(60, Math.round(cur.ms - elapsed)) : cur.ms;
      } else if (away) { wx = dx; wy = dy; }
      const flags = ["desk", out ? "away" : null, walking ? "walk" : null, a.status === "working" && waited >= TIRED_MS ? "tired" : null,
        // A sleeping desk sleeps through a neighbour's applause.
        evening ? "night" : null, ...(isSnooze || isUrge ? [] : [cheerLook.get(a.address) ?? null, cheerLook.has(a.address) ? "clap" : null])].filter(Boolean);
      if (!this.sleepyDesk && (isSnooze || isUrge) && !out) this.sleepyDesk = { addr: a.address, x: left + petW / 2 };
      // NERDLAB: the desk in its space's color (as nerds-spaces frames that space), as wide as the cell, with the sheet on its front.
      const furniture = castFurniture(PET, petW, { color: spaceColor(a.space, t), lamp: evening, laptop: Boolean(out), span: deskSpan, sheet, sheetH });
      // The box ends at the desk's feet (the desk's bottom, canvas y 110, lands at ~1.23 of the figure's height): no empty floor below it.
      const below = Math.round(sheetH - 9.8 * deskK); // NERDLAB: how far the front (and its shadow) reaches below the box
      const seat = div().relative().w(petW).h(Math.round(PET * 1.23))
        // The paper chair behind the character (the desk goes in front, below), both on the character's own canvas.
        .child(furniture.chair)
        .when(Boolean(cl), (el) => el.child(div().absolute().left(petW - kk(8)).top(-kk(26)).w(kk(12)).h(kk(18))
          .children([[6, 0, 6, 4], [3, 4, 6, 4], [0, 8, 10, 4], [4, 12, 5, 4], [2, 16, 4, 2]].map(([x, y, w, h]) => div().absolute().left(kk(x)).top(kk(y)).w(kk(w)).h(kk(h)).bg(cl.kind === "file" ? "#ff5370" : "#f9b84a")))
          .loop("opacity", { from: 0.25, to: 1, period: 520, easing: "ease-in-out" })))
        .child(div().id(`walker-${a.address}`).absolute()
          .left(wx).top(wy)
          // Glide out and back, but not while it is being dragged, so it follows the pointer exactly.
          .when(this.drag?.addr !== a.address, (el) => el.transition("left", wms).transition("top", wms))
          .child(figureFor(a.space_name, out ? "idle" : isNudged ? "done" : a.status, PET, unseen, `${castSpecies(a, speciesOf(progOf(a)))}:${flags.join(":")}`, pace, `desk:${a.address}`)))
        // Shipped: pixel confetti rains over the desk until someone looks at it.
        .when(a.status === "done", (el) => el.children([[th().ansi3, 0.10, 900], [th().ansi1, 0.22, 1300], [th().ansi2, 0.34, 1000], [th().ansi4, 0.46, 1500], ["#cba6f7", 0.58, 1100], ["#fab387", 0.70, 1400], [th().ansi6, 0.82, 950]]
          .map(([c, fx0, p], j) => div().absolute().left(petW * fx0).top(-20).w(4).h(4).bg(c).loop("top", { from: -22 - (j % 3) * 6, to: PET * 0.55, period: p, easing: "linear" }))))
        // The paper desk, in front of the character.
        .child(furniture.desk)
        // A little server tower beside the desk: one blinking LED per shell job, amber once it has run over a minute.
        .when(act.jobs > 0, (el) => {
          const rackTop = PET * 0.3, rackH = PET * 0.66, fit = Math.max(1, Math.floor((rackH - kk(4)) / kk(5)));
          const leds = Array.from({ length: Math.min(act.jobs, fit) }, (_, i) => div().absolute().left(kk(2)).top(kk(3) + i * kk(5)).w(kk(5)).h(Math.max(2, kk(3))).rounded(1)
            .bg(i < act.long ? "#f9b84a" : th().ansi2).loop("opacity", { from: 0.3, to: 1, period: 360 + ((i * 137) % 420), easing: "linear" }));
          return el.child(div().absolute().left(petW + kk(5)).top(rackTop).w(kk(9)).h(rackH).rounded(2).bg("#2B2F48").border_1().border_color("#4A4F6E")
            .child(div().absolute().left(kk(2)).top(rackH - kk(4)).w(kk(5)).h(kk(1)).bg("#4A4F6E"))
            .children(leds));
        })
        // Runners: a little helper bot per running shell job (three at most, then "+N"), pacing the floor between the desk and
        // the rack with a parcel, hopping as it goes; amber once its job has run over a minute. All motion is native loops.
        .when(act.jobs > 0, (el) => {
          // Sized like an intern (13 units tall), walking in front of the desk with its feet on the desk's feet.
          const u = Math.max(1.4, (PET * 0.4) / 13), ru = (v) => Math.round(v * u);
          const rh = ru(13), floor = Math.round(PET * 1.23) + below - rh, shown = Math.min(act.jobs, 3), extra = act.jobs - shown; // NERDLAB: the desk's feet are now under the sheet
          const x0 = ctr - ru(4), x1 = petW + kk(4);
          // The runner is the Claude crab in a Superman cape (amber cape once its job has run over a minute).
          // Drawn in crab units (240 tall); the box shows only the crab's body plus a margin, so its desk props stay hidden.
          const s = rh / 240, U = (v) => Math.round(v * s), M = 14, cw = U(250 + 2 * M), hopRoom = U(24);
          const bot = (i) => {
            const cape = i < act.long ? "#f9b84a" : "#E5484D";
            // Paced by an offset from x0, not absolute positions: Herdr doesn't scale loop values by the zoom.
            return div().absolute().left(x0).top(floor - hopRoom + (i % 2) * ru(2)).w(x1 - x0 + cw).h(rh + hopRoom)
              .child(div().absolute().top(0).left(0).w(cw).h(rh + hopRoom).loop("left", { from: i % 2 ? x1 - x0 : 0, to: i % 2 ? 0 : x1 - x0, period: 1700 + i * 600, easing: "ease-in-out" })
              .child(div().absolute().left(0).top(0).w(cw).h(rh + hopRoom).overflow_hidden().loop("top", { from: 0, to: -ru(2), period: 320 + i * 40, easing: "ease-out" })
                // The cape behind the body, its hem flapping.
                .child(div().absolute().left(U(M + 12)).top(hopRoom + U(30)).w(U(226)).h(U(170)).bg(cape))
                .child(div().absolute().left(0).top(hopRoom + U(150)).w(cw).bg(cape).loop("height", { from: U(60), to: U(84), period: 260 + i * 40, easing: "ease-in-out" }))
                .child(div().absolute().left(U(M - 118)).top(hopRoom).child(duckMood("stab", rh, { species: "crab" })))
                // The emblem on its chest: a yellow shield with a red bar.
                .child(div().absolute().left(U(M + 100)).top(hopRoom + U(112)).w(U(50)).h(U(40)).rounded(1).bg("#F2C94C")
                  .child(div().absolute().left(U(12)).top(U(14)).w(U(26)).h(U(12)).bg("#E5484D")))));
          };
          return el.children(Array.from({ length: shown }, (_, i) => bot(i)))
            .when(extra > 0, (e2) => e2.child(div().absolute().left(x1 + ru(4)).top(floor + ru(3)).px(2).rounded(3)
              .bg("#0f111acc").text_size(Math.max(8, kk(9))).text_color(th().terminal_foreground).child(`+${extra}`)));
        })
        // Interns on top of the desk, one tiny pet per running sub-agent (three at most, then "+N").
        .when(act.interns.length > 0, (el) => {
          const ih = Math.max(12, Math.round(PET * 0.38)), iw = duckWidth(ih), step = Math.round(iw * 0.62);
          // Feet on the desktop: the desk's top edge (y 83 of its canvas) lands at about 0.82 of the figure's height.
          const top = Math.round(PET * 0.82) - ih, shown = act.interns.slice(0, 3), extra = act.interns.length - shown.length;
          // A yellow glow behind each crab: three translucent discs on its body, gently pulsing.
          const glow = (d, c) => div().absolute().left(Math.round(iw * DUCK_CENTER - d / 2)).top(Math.round(ih * 0.5 - d / 2)).size(d).rounded_full().bg(c);
          return el
            .children(shown.map((it, j) => div().absolute().left(kk(2) + j * step).top(top)
              .child(div().absolute().left(0).top(0).loop("opacity", { from: 0.7, to: 1, period: 1400, easing: "ease-in-out" })
                .child(glow(Math.round(ih * 2.2), "#FFD84D40")).child(glow(Math.round(ih * 1.6), "#FFD84D70")).child(glow(Math.round(ih * 1.15), "#FFD84DB0")))
              .child(duckMood(mood(it.status, 0), ih, { species: it.species }))))
            .when(extra > 0, (e2) => e2.child(div().absolute().left(kk(2) + shown.length * step + Math.round(iw * 0.45)).top(top + Math.round(ih * 0.3)).px(3).rounded(3)
              .bg("#0f111acc").text_size(Math.max(8, kk(9))).text_color(th().terminal_foreground).child(`+${extra}`)));
        })
        .when(a.status === "done", (el) => el.child(div().id(`settle-${a.address}`).absolute().left(-kk(3)).top(-kk(13)).w(kk(13)).h(kk(13))
          .bg(th().ansi2).flex().items_center().justify_center().cursor_pointer()
          .tooltip("Settle: this staff clocks out until their next task")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            this.settled.add(a.address);
            try { localStorage.setItem("settled", JSON.stringify([...this.settled])); } catch { /* storage full: stays settled until restart */ }
            cx.notify();
          })
          .child(div().text_size(kk(9)).font_bold().text_color("#17351f").child("✓"))));
      return v_flex()
        .id(`pet-${a.address}`)
        .absolute()
        .opacity(hitOf(a) ? 1 : 0.14)
        .left(left)
        .top(top)
        .w(petW)
        .items_center()
        .cursor_pointer()
        .on_hover((on, cx) => { if (on) { this.tipAddr = a.address; askResources(); } else if (this.tipAddr === a.address) this.tipAddr = null; cx.notify(); })
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          this.tipAddr = null;
          this.drag = { addr: a.address, pane: a.pane, dx: e.local_position?.x ?? 0, dy: e.local_position?.y ?? 0, sx: e.position.x, sy: e.position.y, moved: false };
        })
        .on_mouse_up("left", (_e, cx) => endDrag(cx))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.tipAddr = null; openAgentMenu(a.address); })
        .child(seat)
        .child(div().h(below)); // NERDLAB: the desk's front below the box, so the cell's hit area covers the sheet
    });
    // A dotted line of sparks between two desks that are about to clash.
    const links = [];
    for (const [addr, c] of this.clash) {
      for (const o of c.others) {
        const A = posOf.get(addr), B = posOf.get(o);
        if (addr >= o || !A || !B) continue;
        const n = Math.max(3, Math.min(40, Math.floor(Math.hypot(B.x - A.x, B.y - A.y) / 10)));
        for (let k = 1; k < n; k++) links.push(div().absolute().left(A.x + ((B.x - A.x) * k) / n - 2).top(A.y + ((B.y - A.y) * k) / n - 2).w(4).h(4).bg(c.kind === "file" ? "#ff5370" : "#f9b84a")
          .loop("opacity", { from: 0.1, to: 1, period: 700 + (k % 4) * 140, easing: "ease-in-out" }));
      }
    }
    // The wall shows the whole company: the time of day, a building per space, who needs you, the office's load, work shipped today.
    const todayNow = this.today?.day === dayKey() ? this.today : freshDay();
    const officeLoad = everyone.reduce((n, a) => { const x = activityOf.get(a.address); return n + (x ? x.interns.length + x.jobs : 0); }, 0);
    const sceneOpts = {
      music: Boolean(shared("nerds.spectrum")),
      visitors: this.visitors?.view() ?? [], // NERDLAB
      now: new Date(),
      spaces: spaces().map((sp) => ({ id: sp.id, name: sp.name, status: sp.status, active: sp.active })),
      needYou: blockedAll.length,
      load: officeLoad,
      shipped: todayNow.shipped,
      droop: blockedAll.some((a) => this.waitOf(a.address, a.status, now) >= 300000),
      board: {
        events: this.events ?? [],
        workMs: todayNow.workMs,
        blocked: blockedAll.map((a) => String(a.space_name || a.program?.name || "").toUpperCase()),
        // Fuel: the lowest usage window left across agents that report one (Claude Code's 5-hour window, Antigravity, Codex).
        fuel: all.flatMap((k) => {
          const q = contextOf.get(k.address)?.quota;
          if (q == null || k.state !== "live") return [];
          const fam = progOf(k).toLowerCase(), reset = Number(k.labels?.["claude.quota_reset"]);
          return [{ q, who: /claude/.test(fam) ? "CLAUDE" : /codex/.test(fam) ? "CODEX" : fam === "antigravity" ? "AGY" : fam.toUpperCase(), reset: reset > 0 ? reset * 1000 : null }];
        }).sort((x, y) => x.q - y.q),
        hot: everyone.flatMap((a) => { const p = contextOf.get(a.address)?.pct; return p != null && p >= 80 ? [{ who: String(a.space_name || a.program?.name || "").toUpperCase(), p, addr: a.address }] : []; })
          .sort((x, y) => y.p - x.p),
      },
    };
    const tipModel = this.tipAddr ? tipModels.get(this.tipAddr) : null;
    const tipAnchor = this.tipAddr ? tipPos.get(this.tipAddr) : null;
    const tipEl = tipModel && tipAnchor ? this.agentTooltip(t, tipModel, tipAnchor, sz) : null;
    const farm = div().id("farm-area").relative().flex_1().min_h(0).overflow_hidden()
      .on_mouse_move((e, cx) => {
        const d = this.drag;
        if (!d) return;
        if (!d.moved && Math.hypot(e.position.x - d.sx, e.position.y - d.sy) < 4) return;
        // Pin before the first move: once the dragged desk leaves its cell, unpinned desks would re-fill from cell 0.
        if (!d.moved) this.pinAll?.();
        d.moved = true;
        const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
        const x = Math.max(0, Math.min(sz.width - petW, (e.local_position.x - d.dx) / z));
        const y = Math.max(0, Math.min(sz.height - PET - 34, (e.local_position.y - d.dy) / z));
        this.petpos[d.addr] = [x / sz.width, y / sz.height];
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => endDrag(cx))
      .on_mouse_down("right", (_e, cx) => { this.petpos = {}; localStorage.removeItem("petpos"); cx.notify(); })
      // Sizes arrive in window pixels, but everything drawn here is in the mod's own units, which Herdr scales by the zoom: divide
      // it out, or at zoom 1.2 the wall is drawn 20% too wide and its right corner (rack and monitor desk) falls off the edge.
      .on_size_change((s, cx) => {
        const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1, w = s.width / z, h = s.height / z;
        if (!this.size || Math.abs(w - this.size.width) > 2 || Math.abs(h - this.size.height) > 2) { this.size = { width: w, height: h }; cx.notify(); }
      })
      .child(scene(sz.width, sz.height, sceneOpts))
      .children(this.sceneSpots(sz, everyone, sceneOpts))
      .child((() => {
        const isPlaying = Boolean(shared("nerds.spectrum"));
        const rd = sceneLayout(sz.width, sz.height).radio;
        return div()
          .id("ag-radio-target")
          .absolute()
          .left(rd.x)
          .top(rd.y)
          .w(rd.w)
          .h(rd.h)
          .cursor_pointer()
          .tooltip(isPlaying ? "📻 MusicBox on · Click to turn off" : "📻 MusicBox · Click to show what Windows is playing")
          .on_hover((hovered, cx) => {
            if (hovered) { this.radioHover = true; this.radioHideAt = 0; }
            else this.radioHideAt = Date.now() + 450;
            cx.notify();
          })
          .on_click((_e, cx) => {
            cx.stop_propagation();
            run("mod.open", { name: "nerds-music" });
          });
      })())
      .when(Boolean(this.radioVisible() && this.radioActive()), (el) => {
        const rd = sceneLayout(sz.width, sz.height).radio;
        return el.child(this.radioCard(t, rd));
      })
      .when(deskList.length === 0 && settledFloor === 0, (el) => el.child(div().absolute().left(12).top(sz.height * 0.5).w(sz.width - 24).px(8).py(6).bg(shared("nerds.style")?.scene === "kawaii" ? "#FFF6E6ee" : "#0f111acc").border_1().border_color(th().raised).text_size(12).text_color(shared("nerds.style")?.scene === "kawaii" ? "#4A3552" : "#ffffff").child("No staff on this floor yet. Hire one with the + above, or start an agent in this space.")))
      .when(deskList.length === 0 && settledFloor > 0, (el) => el.child(div().absolute().left(12).top(sz.height * 0.5).w(sz.width - 24).px(8).py(6).bg("#0f111acc").border_1().border_color(th().raised).text_size(12).text_color(th().ansi2).child("Everyone shipped has clocked out. Click the ✓ settled chip in the corner to bring them back.")))
      .children(links)
      .children((() => {
        const front = this.drag?.moved ? this.drag.addr : outAddr;
        if (!front) return pets;
        const top = pets.filter((_, i) => seated[i].address === front);
        return top.length ? [...pets.filter((_, i) => seated[i].address !== front), ...top] : pets;
      })())
      // NERDLAB: the kitten napping curled up on the right end of a snoozing desk (visitors.js "desk" routine).
      .children((this.visitors?.view() ?? []).filter((v) => v.kind === "cat" && v.pose === "desknap").flatMap((v) => {
        const p = posOf.get(v.desk);
        if (!p) return [];
        const s = (36 * deskK) / CAT_W, cw = CAT_W * s, ch = CAT_H * s;
        const x = p.x - petW / 2 + deskX0 + 80 * deskK, y = p.y - PET * 0.5 + PET * 0.817 - ch + 2 * s;
        return [div().absolute().left(x).top(y).w(cw).h(ch).child(image(`${shared("nerds.style")?.assets?.office ?? "mods/nerds-agents/office"}/cat-sleep-${v.dir < 0 ? "l" : "r"}.svg`).absolute().left(0).top(0).w(cw).h(ch))
          .children([0, 1, 2].map((i) => div().absolute().left(cw * 0.6 + i * 3).top(-2 - i * 5).text_size(5 + i).font_bold().text_color(th().terminal_foreground).child("z")
            .loop("opacity", { from: 0.1, to: 1, period: 1400 + i * 400, easing: "ease-in-out" })))];
      }))
      // NERDLAB: on the floor under the desks and drawn over them (at the wall the first row of desks hid it).
      .when(hidden > 0, (el) => el.child(div().absolute().right(8).bottom(6).px(8).py(3).bg((th().canvas + "dd")).border_1().border_color(th().ansi0).text_size(11).text_color(th().terminal_foreground).child(`+${hidden} more · narrow the panel to list all`)))
      .when(Boolean(this.notice), (el) => {
        const box = v_flex().id("oc-notice").absolute().left(8).right(8).top(horizon + 6).px(8).py(6).gap(6).bg((th().canvas + "ee")).border_1().border_color(th().ansi4).text_size(11).text_color(th().terminal_foreground)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
        return el.child(box.cursor_pointer().on_click((_e, cx) => { this.notice = null; cx.notify(); }).child(this.notice));
      })
      .when(settledCount > 0, (el) => el.child(div().id("settled-undo").absolute().right(8).top(this.notice ? horizon + 84 : horizon + 6).px(8).py(3).bg((th().canvas + "dd")).border_1().border_color(th().ansi0).text_size(11).text_color(th().ansi2).cursor_pointer()
        .tooltip("Bring settled staff back on every floor")
        .on_click((_e, cx) => { this.settled.clear(); try { localStorage.removeItem("settled"); } catch { /* storage disabled: next render retries */ } cx.notify(); })
        .child(`✓ ${settledCount} settled`)))
      .when(Boolean(tipEl), (el) => el.child(tipEl));

    // Pixel UI: notched 2px frames, a hard bottom shadow, a mono caps title and a hand-drawn magnifier.
    const frame = (bc, bg) => [
      div().absolute().left(2).right(2).top(0).bottom(0).bg(bg),
      div().absolute().left(0).top(2).bottom(2).w(2).bg(bc), div().absolute().right(0).top(2).bottom(2).w(2).bg(bc),
      div().absolute().left(2).right(2).top(0).h(2).bg(bc), div().absolute().left(2).right(2).bottom(0).h(2).bg(bc),
    ];
    const MAG = [[2, 0, 4, 1], [1, 1, 1, 1], [6, 1, 1, 1], [0, 2, 1, 4], [7, 2, 1, 4], [1, 6, 1, 1], [6, 6, 1, 1], [2, 7, 4, 1], [7, 7, 2, 1], [8, 8, 2, 1], [9, 9, 1, 1]];
    const magnifier = (c) => div().relative().w(15).h(15).flex_none().children(MAG.map(([x, y, w, h]) => div().absolute().left(x * 1.5).top(y * 1.5).w(w * 1.5).h(h * 1.5).bg(c)));
    const mono = "JetBrains Mono";
    const allSpacesToggle = (id, iconSize, tip) => {
      const cell = Math.floor((iconSize - 2) / 2);
      const step = cell + 2;
      const cells = [[0, 0], [step, 0], [0, step], [step, step]];
      return div()
        .id(id)
        .w(18)
        .h(18)
        .flex()
        .items_center()
        .justify_center()
        .flex_none()
        .cursor_pointer()
        .border_1()
        .border_color(allSpaces ? th().ansi4 : "#00000000")
        .bg(allSpaces ? (th().ansi4 + "22") : "#00000000")
        .hover((s) => s.bg(allSpaces ? (th().ansi4 + "33") : th().raised))
        .tooltip(tip)
        .on_click(toggleAllSpaces)
        .child(div().relative().w(iconSize).h(iconSize).flex_none().children(
          cells.map(([x, y], idx) =>
            div().absolute().left(x).top(y).w(cell).h(cell).bg(allSpaces ? th().ansi4 : idx === 0 ? th().ansi15 : th().ansi8)),
        ));
    };

    const linkedSessions = collapsed ? null : this.linkedSessions?.render(cx, t);
    return v_flex()
      .id("farm-root")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(Boolean(linkedSessions), (el) => el.child(linkedSessions))
      .when(!collapsed, (el) =>
        el.child(div().px(10).pt(10).pb(2).flex_none().child(
          div().relative().h(30).w_full().child(div().absolute().left(2).right(2).bottom(-2).h(2).bg(th().canvas))
            .children(frame(th().ansi0, th().chrome))
            .child(h_flex().size_full().px(8).gap(6).items_center().justify_between()
              .child(h_flex().min_w(0).gap(6).items_center()
                .child(div().min_w(0).truncate().font_family(mono).font_bold().text_size(10).text_color(th().ansi4).child(allSpaces ? `ALL SPACES · ${list.length}` : "ENGINEERING FLOOR")))
              .child(h_flex().gap(7).items_center().flex_none()
                .when(blockedAll.length > 0, (el) => el.child(div().id("ag-needs-you").relative().w(14).h(14).flex_none().cursor_pointer()
                  .tooltip(`${blockedAll.length} ${blockedAll.length === 1 ? "agent needs" : "agents need"} you · open the list`)
                  .on_click(() => this.openNeedsYou())
                  .children([[6, 0, 2, 1], [4, 1, 6, 1], [3, 2, 8, 1], [2, 3, 10, 7], [1, 10, 12, 2], [0, 12, 14, 1], [5, 13, 4, 1], [6, 14, 2, 1]].map(([x, y, w, h]) => div().absolute().left(x).top(y).w(w).h(h).bg(th().ansi3)))
                  .child(div().absolute().right(-5).top(-5).min_w(10).h(10).px(2).border_1().border_color(th().canvas).bg(th().ansi1).flex().items_center().justify_center().text_size(7.5).font_bold().text_color(th().canvas).child(String(blockedAll.length)))))
                .child(div().id("ag-hire").relative().w(14).h(14).flex_none().cursor_pointer()
                  .tooltip("Hire staff: a new agent in its own git worktree")
                  .on_click((_e, cx) => this.openHire(cx))
                  .children([[5, 1, 4, 12], [1, 5, 12, 4]].map(([x, y, w, h]) => div().absolute().left(x).top(y).w(w).h(h).bg(this.hiring.open ? th().ansi3 : th().ansi4))))
                .child(allSpacesToggle("ag-all-spaces", 12, allSpaces ? "All spaces: ON (showing every floor) · click for active space" : "All spaces: OFF (active floor only) · click to show all spaces"))
                .child(
                  div()
                    .id("ag-sort")
                    .text_size(11)
                    .text_color(t.dim)
                    .hover((s) => s.text_color(t.foreground))
                    .on_click(() => openOverlay({ mod: "nerds-agents", kind: "popup", frame: "none", width: 200, height: 140, props: { sortMenu: true } }))
                    .tooltip(`Sort agents: ${sort.label}`)
                    .child(svg(`mods/nerds-agents/${sort.icon}.svg`).size(14)),
                ))),
        )),
      )
      .when(!collapsed && this.hiring.open, (el) => {
        const h = this.hiring;
        const box = (state) => div().w_full().h(26).px(8).flex().items_center().bg(th().chrome).border_1().border_color(th().ansi0)
          .child(Input.new(state).h_full().w_full().text_size(11.5).font_family(mono).text_color(t.foreground));
        const btn = (id, text, fill, ink, act) => div().id(id).px(10).h(24).flex().items_center().cursor_pointer().bg(fill).text_size(10.5).font_family(mono).font_bold().text_color(ink).on_click(act).child(text);
        return el.child(div().relative().mx(10).mt(8).flex_none().children(frame(th().ansi4, th().canvas))
          .child(v_flex().px(12).py(10).gap(6)
            .child(div().font_family(mono).font_bold().text_size(10).text_color(th().ansi4).child("HIRE STAFF · NEW WORKTREE"))
            .child(box(this.ticketInput))
            .child(box(this.repoInput))
            .child(h_flex().gap(4).flex_wrap().children(["claude", "codex", "opencode", "agy", "hermes"].map((pg) => div().id(`hire-${pg}`).px(8).h(22).flex().items_center().cursor_pointer().border_1()
              .border_color(h.program === pg ? th().ansi4 : th().ansi0).bg(h.program === pg ? (th().ansi4 + "22") : th().chrome).text_size(10.5).font_family(mono).text_color(h.program === pg ? th().ansi4 : th().ansi15)
              .on_click((_e, cx) => { h.program = pg; cx.notify(); }).child(pg))))
            .when(Boolean(h.error), (e2) => e2.child(div().text_size(10.5).text_color("#ff5370").child(h.error)))
            .child(h_flex().gap(6).child(btn("hire-go", h.busy ? "Creating..." : "Hire", th().ansi4, th().canvas, (_e, cx) => this.doHire(cx)))
              .child(btn("hire-cancel", "Cancel", th().raised, th().terminal_foreground, (_e, cx) => this.openHire(cx))))));
      })
      .when(!collapsed, (el) => el.child(div().id("staff-search").relative().mx(10).mt(4).mb(8).h(32).flex_none()
        .child(div().absolute().left(2).right(2).bottom(-2).h(2).bg(th().canvas))
        .children(frame(this.typing ? th().ansi4 : th().ansi0, th().canvas))
        .child(h_flex().size_full().px(10).gap(8).items_center()
          .child(magnifier(this.typing ? th().ansi4 : "#7f849c"))
          .child(div().flex_1().min_w(0).h_full().flex().items_center().cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.searchInput).h_full().text_size(12).font_family(mono).text_color(t.foreground)))
          .when(Boolean(q), (e2) => e2
            .child(div().flex_none().text_size(10.5).font_family(mono).text_color(t.dim).child(`${hits.length}/${deskList.length}`))
            .child(div().id("staff-clear").flex_none().px(4).text_size(14).font_family(mono).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
              .on_click((_e, cx) => { this.searchInput.set_value(""); this.query = ""; cx.notify(); }).child("×"))))))
      .child(collapsed ? v_flex().id("ag-list").flex_1().min_h(0).px(0).overflow_y_scrollbar().mode("always").children(rows) : farm)
      .when(collapsed && settledCount > 0, (el) => el.child(h_flex().h(22).px(6).items_center().child(div().id("settled-undo-rail").px(6).h(17).flex().items_center().border_1().border_color((th().ansi2 + "55")).bg((th().ansi2 + "22")).text_size(10).text_color(th().ansi2).cursor_pointer()
        .tooltip("Bring settled staff back on every floor")
        .on_click((_e, cx) => { this.settled.clear(); try { localStorage.removeItem("settled"); } catch { /* storage disabled: next render retries */ } cx.notify(); })
        .child(`✓ ${settledCount} settled`))))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .px(4)
            .items_center()
            .justify_around()
            .child(allSpacesToggle("ag-all-spaces-rail", 10, allSpaces ? "All spaces: ON · click for active space" : "All spaces: OFF · click for all spaces"))
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}

// reloaded
// r
// r
// r
// r
// r
// r
// r
// r
// r
// r
// r
// r
