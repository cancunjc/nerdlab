import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { agents, appHome, checking, exec, focused, hc, home, knownAgents, notify, panes, readTextFile, run, spaces, terminals, window, writeTextFile, theme } from "nerdlab";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

const TITLE = "Resume Session";
// NerdLab: same pixel palette as the office header ("ENGINEERING FLOOR" / "ALL SPACES") and "SPACES".
const PIXEL = { get bg() { return th().chrome; }, panel: "#14141e", get border() { return th().ansi0; }, get line() { return th().raised; }, get shadow() { return th().canvas; },
  get accent() { return th().ansi4; }, get text() { return th().terminal_foreground; }, get muted() { return th().ansi15; }, dim: "#6c7086" };
const MONO = "JetBrains Mono";
const frame = (bc, bg) => [
  div().absolute().left(2).right(2).top(0).bottom(0).bg(bg),
  div().absolute().left(0).top(2).bottom(2).w(2).bg(bc), div().absolute().right(0).top(2).bottom(2).w(2).bg(bc),
  div().absolute().left(2).right(2).top(0).h(2).bg(bc), div().absolute().left(2).right(2).bottom(0).h(2).bg(bc),
];
const PROVIDERS = { all: "All", claude: "Claude", codex: "Codex", gemini: "Gemini", opencode: "OpenCode" };
const ROW = 26;
const MAX_ROWS = 6;
const GEMINI_HOOK = "nerds-session-start";
const scannerPath = () => appHome() + "/mods/nerds-agents/session-history.py";

// NERDLAB: Windows has `python`, mac/linux usually `python3`; try both so All sessions works on every platform.
async function runPython(args, options = {}) {
  const bins = window()?.platform === "windows" && !options.on ? ["python", "python3", "py"] : ["python3", "python"];
  let last = null;
  for (const bin of bins) {
    try {
      const result = await exec(bin, args, options);
      last = result;
      if (result.code === 0) return result;
    } catch { /* try the next name */ }
  }
  return last ?? { code: 127, stdout: "", stderr: "Python was not found" };
}

const normPath = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const sameFolder = (a, b) => normPath(a).toLowerCase() === normPath(b).toLowerCase();

function providerOf(agent) {
  const kinds = [agent.app, agent.program?.key];
  if (kinds.includes("claude-code") || kinds.includes("claude")) return "claude";
  if (kinds.includes("codex")) return "codex";
  if (kinds.includes("gemini-cli") || kinds.includes("gemini")) return "gemini";
  if (kinds.some((k) => String(k ?? "").includes("opencode"))) return "opencode";
  return null;
}

function sessionContext() {
  if (checking()) return null;
  const space = spaces().find((item) => item.active && !item.machine);
  if (!space) return null;

  const focus = focused();
  const tabIds = new Set(space.tabs.map((tab) => tab.id));
  const homeFolder = home();
  const outsideHome = (folder) => Boolean(folder) && !sameFolder(folder, homeFolder);
  const paneFolders = panes().filter((pane) => tabIds.has(pane.tab))
    .map((pane) => pane.cwd).filter(outsideHome);
  const currentFolder = outsideHome(focus?.cwd) ? focus.cwd : null;
  const locations = currentFolder ? [currentFolder] : paneFolders.length ? paneFolders : [space.folder];
  const folders = [...new Map(locations.filter(Boolean).map((folder) => {
    const clean = normPath(folder).split("/.claude/worktrees/")[0];
    return [clean.toLowerCase(), clean];
  })).values()];
  if (!folders.length) return null;

  const candidates = new Map();
  for (const agent of [...agents(), ...terminals().filter((terminal) => terminal.state === "live")]) {
    if (!agent.address || agent.address.includes("/")) continue;
    const provider = providerOf(agent);
    if (provider && !candidates.has(agent.address)) {
      candidates.set(agent.address, { address: agent.address, provider });
    }
  }
  return {
    space: space.id,
    scope: JSON.stringify([space.id, ...folders]),
    folders,
    focused: focus?.shown ?? focus?.terminal ?? null,
    candidates: [...candidates.values()],
  };
}

async function liveDetails(candidate) {
  try {
    const result = await hc(["get", candidate.address, "--json"]);
    if (result.code !== 0) return null;
    const terminal = JSON.parse(result.stdout);
    if (terminal.state !== "live") return null;
    return {
      ...candidate,
      pid: terminal.foreground?.pid ?? terminal.pid,
      argv: terminal.foreground?.argv ?? terminal.argv,
      folder: terminal.foreground?.cwd ?? terminal.cwd,
      // OpenCode (and any core that reports them) lists its live session ids here.
      records: terminal.records && typeof terminal.records === "object" ? terminal.records : null,
    };
  } catch {
    return null;
  }
}

function liveKeys(row) {
  return [...(row.terminal ? [row.id] : []), ...row.children.flatMap(liveKeys)];
}

function matchingTree(rows, query) {
  return rows.flatMap((row) => {
    if (`${row.title} ${row.folder}`.toLowerCase().includes(query)) return [row];
    const children = matchingTree(row.children, query);
    return children.length ? [{ ...row, children }] : [];
  });
}

function isLive(address) {
  return terminals().some((terminal) => terminal.address === address && terminal.state === "live");
}

async function findLiveGemini(row, request) {
  const candidates = request.candidates.filter(({ provider }) => provider === "gemini");
  if (!candidates.length) return {};
  const details = await Promise.all(candidates.map(liveDetails));
  const live = details.filter(Boolean);
  // Keep an unreadable terminal in the check if it is still running.
  for (const [index, candidate] of candidates.entries()) {
    if (!details[index] && isLive(candidate.address)) live.push(candidate);
  }
  const args = { cliId: row.cliId, folder: row.folder, focused: request.focused, live };
  const result = await runPython(["-B", scannerPath(), "--gemini-live", JSON.stringify(args)], { timeout: 2500 });
  if (result.code !== 0) throw new Error("Could not check open Gemini sessions");
  return JSON.parse(result.stdout);
}

export async function setupGeminiSessionHook() {
  // The hook is a POSIX sh command; Windows the session list still works without it.
  if (window()?.platform === "windows") return;
  try {
    const result = await exec("printenv", ["GEMINI_CLI_HOME"], { timeout: 2000 });
    const customHome = result.code === 0 ? result.stdout.replace(/\r?\n$/, "") : "";
    const settingsHome = (customHome || home()).replace(/^~(?=\/|$)/, () => home());
    if (!settingsHome.startsWith("/")) return;
    const path = settingsHome + "/.gemini/settings.json";
    const raw = await readTextFile(path);
    const config = JSON.parse(raw);
    if (!config || typeof config !== "object" || Array.isArray(config) || config.hooksConfig?.enabled === false) return;
    const hooks = config.hooks ?? {};
    const start = hooks.SessionStart ?? [];
    if (typeof hooks !== "object" || Array.isArray(hooks) || !Array.isArray(start)) return;
    if (start.some((group) => Array.isArray(group?.hooks) && group.hooks.some((hook) => hook?.name === GEMINI_HOOK))) return;

    const script = "'" + scannerPath().replace(/'/g, "'\\''") + "'";
    const command = 'if [ -n "$HC_TERMINAL_ID" ] && [ -r ' + script + ' ]; then exec python3 -I -B ' + script + ' --gemini-start; fi';
    const hook = { name: GEMINI_HOOK, type: "command", command, timeout: 2000 };
    config.hooks = { ...hooks, SessionStart: [...start, { hooks: [hook] }] };
    await writeTextFile(path, JSON.stringify(config, null, 2) + "\n", raw);
  } catch {
    // Leave missing, concurrently changed or non-JSON user settings alone.
  }
}

export class SessionHistory {
  constructor() {
    this.provider = "all";
    this.expanded = false; // NerdLab: the panel starts as one collapsed header; click to open it
    this.result = null;
    this.folded = new Set();
    this.opening = new Map();
    this.pending = false;
    this.requestKey = null;
    this.lastScan = 0;
    this.search = InputState.new({ placeholder: "Find a session" });
    this.search.on("change", (_event, cx) => cx.notify());
  }

  refresh(cx, periodic = false, request = sessionContext()) {
    if (!request || this.pending || (periodic && window()?.visible === false)) return;
    const key = JSON.stringify(request);
    // NERDLAB: a look is a python, a `hc get` per agent and git: seldom while the list is folded.
    if (this.requestKey === key && (!periodic || Date.now() - this.lastScan < (this.expanded ? 12000 : 60000))) return;
    this.requestKey = key;
    this.lastScan = Date.now();
    this.pending = true;

    cx.spawn(async (cx) => {
      const currentKey = () => JSON.stringify(sessionContext());
      let changed = false;
      try {
        const live = (await Promise.all(request.candidates.map(liveDetails))).filter(Boolean);
        const args = { folders: request.folders, focused: request.focused, live };
        const result = await runPython(["-B", scannerPath(), JSON.stringify(args)], { timeout: 7500 });
        if (result.code !== 0) throw new Error("Could not load saved sessions");
        const rows = JSON.parse(result.stdout);
        if (currentKey() !== key) return;

        const snapshot = JSON.stringify(rows);
        changed = this.result?.scope !== request.scope || this.result?.snapshot !== snapshot;
        this.result = { scope: request.scope, snapshot, rows };
        const active = new Set(rows.flatMap(liveKeys));
        for (const id of active) if (this.opening.delete(id)) changed = true;
      } catch {
        // Keep the last successful snapshot. render() checks its project scope.
      } finally {
        this.pending = false;
        for (const [id, started] of this.opening) {
          if (Date.now() - started > 18000) {
            this.opening.delete(id);
            changed = true;
          }
        }
        if (changed || currentKey() !== key) cx.notify();
      }
    });
  }

  async open(row, cx) {
    const request = sessionContext();
    if (!request || this.opening.has(row.id)) return;
    if (row.provider !== "gemini" && row.terminal && isLive(row.terminal)) {
      run("agent.focus", { terminal: row.terminal });
      return;
    }
    if ((!row.available && !row.terminal) || !row.cliId) return;

    const started = Date.now();
    this.opening.set(row.id, started);
    cx.notify();
    let launched = false;
    try {
      let argv = [row.provider, "--resume", row.cliId];
      const launcher = (await knownAgents()).find((agent) => agent.key === row.provider)?.run;
      if (row.provider === "codex") {
        if (!launcher?.length) throw new Error("NerdLab's Codex launcher is unavailable");
        argv = [...launcher, "resume", row.cliId];
      } else if (row.provider === "claude") {
        // Herdr knows how to start each agent on this platform (e.g. .cmd wrappers on Windows).
        if (launcher?.length) argv = [...launcher, "--resume", row.cliId];
      } else if (row.provider === "opencode") {
        argv = [...(launcher?.length ? launcher : ["opencode"]), "--session", row.cliId];
      } else if (row.provider === "gemini") {
        if (launcher?.length) argv = [...launcher, "--resume", row.cliId];
        const live = await findLiveGemini(row, request);
        if (sessionContext()?.scope !== request.scope) return;
        if (live.terminal && isLive(live.terminal)) {
          run("agent.focus", { terminal: live.terminal });
          return;
        }
        if (live.uncertain) {
          notify({ title: TITLE, body: "A Gemini terminal in this project has no session ID. Restart it after enabling the Nerds SessionStart hook." });
          return;
        }
        if (row.geminiSandbox === "sandbox-exec") argv = ["env", "GEMINI_SANDBOX=sandbox-exec", ...argv];
      }
      if (!row.available || this.opening.get(row.id) !== started || sessionContext()?.scope !== request.scope) return;
      run("tab.new", { space: request.space, name: row.title, folder: row.folder, argv });
      launched = true;
    } catch {
      notify({ title: TITLE, body: "Could not open this session.", level: "error" });
    } finally {
      if (!launched && this.opening.get(row.id) === started) {
        this.opening.delete(row.id);
        cx.notify();
      }
    }
  }

  rows(row, depth, t, searching) {
    const folded = !searching && this.folded.has(row.id);
    const opening = this.opening.has(row.id);
    const available = Boolean(row.terminal || row.available);
    const line = h_flex().id("session-" + row.id).h(ROW).pl(5 + Math.min(depth, 4) * 12).pr(6)
      .gap(3).items_center().flex_none()
      .when(row.active, (el) => el.bg(PIXEL.line));
    if (row.children.length) {
      line.child(div().id("session-fold-" + row.id).w(16).h(20).flex().items_center().justify_center()
        .flex_none().text_color(PIXEL.muted)
        .when(!searching, (el) => el.cursor_pointer()
          .tooltip(folded ? "Show child sessions" : "Hide child sessions")
          .on_click((_event, cx) => {
            if (folded) this.folded.delete(row.id);
            else this.folded.add(row.id);
            cx.notify();
          }))
        .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(10).flex_none()));
    } else {
      line.child(div().w(16).h(20).flex().items_center().justify_center().flex_none()
        .when(depth > 0, (el) => el.child(div().w(8).h(9).mb(5).border_l(1).border_b(1).border_color(PIXEL.border))));
    }

    const label = opening ? "Opening " + row.title : row.title;
    const tip = [row.title, row.folder];
    if (!available) tip.push("Saved transcript or worktree unavailable");
    line.child(h_flex().id("session-open-" + row.id).flex_1().min_w(0).h_full().gap(5).items_center()
      .tooltip(tip.join(" · "))
      .when(available && !opening, (el) => el.hover((s) => s.bg(PIXEL.line)).cursor_pointer()
        .on_click((_event, cx) => this.open(row, cx)))
      .child(div().w(48).flex_none().text_size(9)
        .font_family(MONO).font_bold().text_color(PIXEL.accent).child(PROVIDERS[row.provider]))
      .child(div().flex_1().min_w(0).truncate().text_size(12)
        .text_color(available && !opening ? PIXEL.text : PIXEL.dim).child(label))
      .when(Boolean(row.terminal), (el) => el.child(div().w(5).h(5).bg(PIXEL.accent).flex_none())));

    return [line, ...(folded ? [] : row.children.flatMap((child) => this.rows(child, depth + 1, t, searching)))];
  }

  providerButton(id, label) {
    const selected = id === this.provider;
    return div().id("session-provider-" + id).h(21).px(6).flex().items_center().flex_none()
      .font_family(MONO).font_bold().text_size(9.5).cursor_pointer()
      .text_color(selected ? PIXEL.accent : PIXEL.dim)
      .when(selected, (el) => el.bg(PIXEL.line))
      .hover((s) => s.bg(th().surface).text_color(PIXEL.text))
      .on_click((_event, cx) => {
        this.provider = id;
        cx.notify();
      }).child(label);
  }

  render(cx, t) {
    const request = sessionContext();
    if (!request) return null;
    this.refresh(cx, false, request);
    if (this.result?.scope !== request.scope || !this.result.rows.length) return null;

    // Resume Session only lists sessions that are not already open in a terminal;
    // active ones go away (their inactive children, if any, stay).
    const inactiveOnly = (list) => list.flatMap((row) => {
      const children = inactiveOnly(row.children ?? []);
      if (row.active || (row.terminal && isLive(row.terminal))) return children;
      return [{ ...row, children }];
    });
    const data = inactiveOnly(this.result.rows);
    if (!data.length) return null;
    const query = this.search.value().toLowerCase().trim();
    const filtered = this.provider === "all" ? data : data.filter((row) => row.provider === this.provider);
    const visible = query ? matchingTree(filtered, query) : filtered;
    const rows = visible.flatMap((row) => this.rows(row, 0, t, Boolean(query)));
    const empty = query ? "No matching sessions" : "No " + PROVIDERS[this.provider] + " sessions in this project";

    const head = div().relative().h(30).w_full()
      .child(div().absolute().left(2).right(2).bottom(-2).h(2).bg(PIXEL.shadow))
      .children(frame(PIXEL.border, PIXEL.bg))
      .child(h_flex().id("saved-session-toggle").size_full().px(8).gap(6).items_center().cursor_pointer()
        .tooltip("Resume Session · click to expand or collapse")
        .on_click((_event, cx) => { this.expanded = !this.expanded; if (this.expanded) this.lastScan = 0; cx.notify(); })
        .child(svg(`mods/workspace-chrome/chevron-${this.expanded ? "down" : "right"}.svg`).size(11).flex_none().text_color(PIXEL.accent))
        .child(div().font_family(MONO).font_bold().text_size(10).text_color(PIXEL.accent).child(TITLE.toUpperCase()))
        .child(div().font_family(MONO).font_bold().text_size(10).text_color(PIXEL.dim).child(`· ${data.length}`)));

    const panel = v_flex().id("saved-session-panel").px(10).pt(10).pb(2).flex_none().child(head);
    if (!this.expanded) return panel;
    const body = v_flex().relative().px(6).py(5).gap(4)
      .child(h_flex().h(22).gap(3).flex_none().items_center().children(
        Object.entries(PROVIDERS).map(([id, label]) => this.providerButton(id, label))))
      .child(h_flex().h(25).px(4).items_center().flex_none()
        .child(div().w_full().h(23).px(6).border_1().border_color(PIXEL.line).bg(PIXEL.shadow)
          .child(Input.new(this.search).h_full().text_size(11).text_color(PIXEL.text))))
      .when(rows.length > 0, (el) => el.child(v_flex().id("saved-session-rows").h(ROW * Math.min(MAX_ROWS, rows.length))
        .min_h(0).overflow_y_scrollbar().children(rows)))
      .when(rows.length === 0, (el) => el.child(
        div().h(ROW).px(6).flex().items_center().text_size(11).text_color(PIXEL.muted).child(empty)));
    return panel.child(div().relative().w_full().mt(5)
      .child(div().absolute().left(2).right(2).bottom(-2).h(2).bg(PIXEL.shadow))
      .children(frame(PIXEL.border, PIXEL.panel))
      .child(body));
  }
}
