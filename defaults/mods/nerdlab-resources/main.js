// NerdLab: Resources (idea from Orca's Resource Manager, stablyai/orca, MIT; written anew).
//
// How much RAM and CPU each space and each of its terminals uses, summing the
// terminal's whole process tree (shell, agent, its MCP servers, dev servers...).
// procs.ps1 takes one snapshot of every process (one CIM query); CPU is the
// change in process time between two snapshots. It only samples while this
// dialog is open and the window is visible. Claude Code agents get a Sleep
// button (nerdlab-sleep closes the pane and keeps the session for Wake).
// Windows only: other systems get a short note.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, spaces, panes, terminals, agents, exec, appHome, run, window, checking,
  setShared, shared } from "nerdlab";

const REFRESH_MS = 5000;
const WATCH_MS = 10000;
const SHARED_KEY = "nerdlab.resources";
const SLEEP_REQUEST = "nerdlab.sleep.request";
const APP_PROCESS = /^(nerdlab|herdr-app|herdr-core|conpty|openconsole)\.exe$/i;

const fmtMem = (bytes) => {
  if (!bytes) return "0 MB";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
};
const fmtCpu = (pct) => (pct == null ? "" : pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`);

// procs.ps1's output: the system line and a map of pid -> process.
export function parseSnapshot(text) {
  const procs = new Map();
  let system = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const f = line.split("\t");
    if (f[0] === "S" && f.length >= 5) {
      system = { cpus: Number(f[1]) || 1, totalKb: Number(f[2]) || 0, freeKb: Number(f[3]) || 0, at: Number(f[4]) || 0 };
    } else if (f[0] === "P" && f.length >= 7) {
      const pid = Number(f[1]);
      if (!Number.isFinite(pid)) continue;
      procs.set(pid, { pid, parent: Number(f[2]), ws: Number(f[3]) || 0, cpu: Number(f[4]) || 0, created: Number(f[5]) || 0,
        name: f.slice(6).join("\t") });
    }
  }
  return { system, procs };
}

// The processes under `root` (itself included). A child must start after its parent:
// Windows reuses pids, so an old process whose parent pid was recycled is not ours.
export function treeOf(root, procs, children) {
  const seen = new Set();
  const stack = [root];
  while (stack.length) {
    const pid = stack.pop();
    if (seen.has(pid) || !procs.has(pid)) continue;
    seen.add(pid);
    const parent = procs.get(pid);
    for (const kid of children.get(pid) ?? []) {
      const p = procs.get(kid);
      if (p && (!p.created || !parent.created || p.created >= parent.created)) stack.push(kid);
    }
  }
  return seen;
}

export function childrenOf(procs) {
  const children = new Map();
  for (const p of procs.values()) {
    if (p.parent === p.pid) continue;
    if (!children.has(p.parent)) children.set(p.parent, []);
    children.get(p.parent).push(p.pid);
  }
  return children;
}

// CPU % of the whole machine for a set of pids, from two snapshots.
export function cpuOf(pids, now, before) {
  if (!before?.system || !now.system) return null;
  const elapsed = (now.system.at - before.system.at) * now.system.cpus;
  if (elapsed <= 0) return null;
  let used = 0;
  for (const pid of pids) {
    const a = now.procs.get(pid), b = before.procs.get(pid);
    if (!a) continue;
    // A process that is new since the last snapshot counts all its time so far.
    used += b && b.created === a.created ? Math.max(0, a.cpu - b.cpu) : 0;
  }
  return Math.min(100, (used / elapsed) * 100);
}

const labelOf = (term, key) => {
  const labels = term?.labels;
  if (!labels) return undefined;
  if (Array.isArray(labels)) return labels.find((s) => String(s).startsWith(`${key}=`))?.slice(key.length + 1);
  return labels[key];
};

const isClaude = (a, term) => `${a?.app ?? ""} ${a?.program?.key ?? ""} ${a?.program?.name ?? ""}`.toLowerCase().includes("claude")
  || /^claude(\.exe)?$/i.test(term?.foreground?.name ?? "");
const isOpenCode = (a, term) => `${a?.app ?? ""} ${a?.program?.key ?? ""} ${a?.program?.name ?? ""}`.toLowerCase().includes("opencode")
  || /^opencode(\.exe|\.cmd|\.ps1)?$/i.test(term?.foreground?.name ?? "");

// Spaces with their local terminals, each with its process tree's memory and CPU.
function measure(now, before) {
  const children = childrenOf(now.procs);
  const allPanes = panes();
  const allSpaces = spaces();
  const allAgents = agents();
  const tabSpace = new Map();
  for (const s of allSpaces) for (const tab of s.tabs ?? []) tabSpace.set(tab.id, s);
  const bySpace = new Map();
  const counted = new Set();
  const roots = [];
  for (const term of terminals()) {
    if (term.state !== "live" || String(term.address).includes("/") || !term.pid) continue;
    const pids = treeOf(Number(term.pid), now.procs, children);
    if (!pids.size) continue;
    roots.push(Number(term.pid));
    for (const pid of pids) counted.add(pid);
    let ws = 0;
    for (const pid of pids) ws += now.procs.get(pid)?.ws ?? 0;
    const pane = allPanes.find((p) => p.terminal === term.address);
    const space = (pane && tabSpace.get(pane.tab)) ?? allSpaces.find((s) => s.id === labelOf(term, "herdr.space"));
    const tab = space?.tabs?.find((x) => x.id === (pane?.tab ?? labelOf(term, "herdr.tab")));
    const agent = allAgents.find((a) => a.address === term.address);
    const key = space?.id ?? "";
    if (!bySpace.has(key)) bySpace.set(key, { id: key, name: space?.name ?? "Without a space", active: Boolean(space?.active), ws: 0, cpu: 0, hasCpu: false, items: [] });
    const group = bySpace.get(key);
    const cpu = cpuOf(pids, now, before);
    const name = pane?.name || agent?.pane_name || (tab?.named ? tab.name : null) || term.name || term.title || term.program?.name || term.address;
    group.items.push({
      address: term.address,
      pane: pane?.pane ?? null,
      name,
      detail: [tab ? `tab ${tab.name}` : (pane ? null : "no pane"), term.program?.name ?? term.foreground?.name].filter(Boolean).join(" · "),
      status: agent?.status ?? null,
      claude: Boolean(agent) && (isClaude(agent, term) || isOpenCode(agent, term)),
      ws, cpu, count: pids.size,
    });
    group.ws += ws;
    if (cpu != null) { group.cpu += cpu; group.hasCpu = true; }
  }
  // This app and its herdr-core: the app/core processes above our terminals (other
  // NerdLab or Herdr windows on this computer have their own, and aren't counted).
  const appPids = new Set();
  for (const root of roots) {
    let p = now.procs.get(now.procs.get(root)?.parent);
    while (p && !appPids.has(p.pid) && !counted.has(p.pid) && APP_PROCESS.test(p.name)) {
      appPids.add(p.pid);
      p = now.procs.get(p.parent);
    }
  }
  let appWs = 0;
  for (const pid of appPids) appWs += now.procs.get(pid)?.ws ?? 0;
  const appCount = appPids.size;
  const groups = [...bySpace.values()].sort((a, b) => b.ws - a.ws);
  for (const g of groups) g.items.sort((a, b) => b.ws - a.ws);
  return { groups, app: { ws: appWs, count: appCount, cpu: cpuOf(appPids, now, before) } };
}

// NERDLAB: per-agent RAM/CPU for the office tooltip, shared as "nerdlab.resources".
function publish(now, before) {
  try {
    const data = measure(now, before);
    const items = {};
    for (const g of data.groups) for (const it of g.items) items[it.address] = { ws: it.ws, cpu: it.cpu, count: it.count };
    setShared(SHARED_KEY, { at: Date.now(), items });
  } catch { /* keep the previous numbers */ }
}

const button = (t, id, label, primary, action, tip) =>
  div().id(id).flex_none().h(22).px(8).flex().items_center().rounded(5).cursor_pointer().text_size(11)
    .when(primary, (el) => el.bg(t.accent).text_color(t.accent_foreground))
    .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover)))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click(action).child(label);

const statusColor = (t, s) => (s === "working" ? t.working : s === "blocked" ? t.blocked : s === "done" ? t.done : t.dim);

export default class Resources extends View {
  init(_props, cx) {
    this.now = null;
    this.before = null;
    this.error = null;
    this.busy = false;
    const p = props() ?? {};
    // NERDLAB: role "watch" is a size-0 block always on screen that publishes per-agent RAM/CPU (nerdlab.resources).
    this.watch = p.role === "watch";
    // NERDLAB: opened from an agent's right-click menu, the panel shows only that agent.
    this.focusAddress = typeof p.agent === "string" && p.agent ? p.agent : null;
    this.windows = window()?.platform === "windows";
    if (this.watch) {
      if (checking() || !this.windows) return;
      // A sample is a PowerShell: taken only while the office asks (a desk's tooltip is up). Two close together
      // at first (CPU is what changed between them), then every WATCH_MS.
      cx.timer.every(1000, (cx) => {
        const now = Date.now(), gap = now - (this.sampledAt ?? 0);
        if (window()?.visible === false || now - (Number(shared("nerdlab.resources.asked")) || 0) > 3000) return;
        if (gap < (this.before ? WATCH_MS : 2000)) return;
        if (gap > 3 * WATCH_MS) this.now = this.before = null;
        this.sampledAt = now;
        this.sample(cx, true);
      });
      return;
    }
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking() || !this.windows) return;
    this.sample(cx);
    cx.timer.every(REFRESH_MS, (cx) => {
      if (window()?.visible === false) return;
      this.sample(cx);
    });
  }

  async sample(cx, quiet = false) {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
        "-File", `${appHome()}/mods/nerdlab-resources/procs.ps1`], { timeout: 20000 });
      const snap = parseSnapshot(r.stdout);
      if (!snap.system || !snap.procs.size) throw new Error((r.stderr || "No process list").trim().split(/\r?\n/)[0]);
      this.before = this.now;
      this.now = snap;
      this.error = null;
      publish(this.now, this.before);
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      this.busy = false;
      if (!quiet) cx.notify();
    }
  }

  close() { if (props()?.overlay) closeOverlay(props().overlay); }

  sleep(item) {
    setShared(SLEEP_REQUEST, { addresses: [item.address], at: Date.now() });
    run("nerdlab-sleep.sleepRequested");
  }

  go(item) {
    this.close();
    if (item.pane) run("pane.focus", { pane: item.pane });
    else run("agent.focus", { terminal: item.address });
  }

  render(cx) {
    const t = theme();
    if (this.watch) return div().id("nerdlab-resources-watch").size(0);
    const shell = (body) => v_flex().id("nerdlab-resources").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
        else if (e.key === "r" && !e.modifiers?.control) { this.sample(cx); cx.stop_propagation(); }
      })
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground).child(body);
    if (!this.windows) {
      return shell(v_flex().gap(8)
        .child(div().font_semibold().text_size(14).child("Resources"))
        .child(div().text_size(12).text_color(t.dim).child("Resources reads Windows' process list; it isn't available on this system yet."))
        .child(h_flex().justify_end().child(button(t, "res-close", "Close", false, () => this.close()))));
    }
    const sys = this.now?.system;
    const used = sys ? (sys.totalKb - sys.freeKb) * 1024 : 0;
    const total = sys ? sys.totalKb * 1024 : 0;
    const data = this.now ? measure(this.now, this.before) : null;
    const focus = this.focusAddress;
    const focusItem = focus && data ? data.groups.flatMap((g) => g.items).find((it) => it.address === focus) ?? null : null;
    const shownGroups = data ? (focus ? data.groups.map((g) => {
      const items = g.items.filter((it) => it.address === focus);
      const cpu = items.reduce((n, it) => n + (it.cpu ?? 0), 0);
      return { ...g, items, ws: items.reduce((n, it) => n + it.ws, 0), cpu, hasCpu: items.some((it) => it.cpu != null) };
    }).filter((g) => g.items.length) : data.groups) : [];
    const usedPct = total ? Math.round((used / total) * 100) : 0;
    const terminalsWs = data ? shownGroups.reduce((n, g) => n + g.ws, 0) : 0;

    const bar = (part, whole, color) => div().relative().w(70).flex_none().h(5).rounded(3).bg(t.hover).overflow_hidden()
      .child(div().absolute().top(0).left(0).h_full().rounded(3).bg(color).w(`${whole ? Math.min(100, (part / whole) * 100) : 0}%`));
    const itemRow = (g, item) => h_flex().id(`res-item-${item.address}`).flex_none().gap(8).items_center().pl(18).pr(6).py(4).rounded(6)
      .hover((s) => s.bg(t.hover))
      .child(div().size(7).flex_none().rounded(4).bg(statusColor(t, item.status)).when(!item.status, (el) => el.opacity(0)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(12).text_color(t.foreground).child(item.name))
        .child(div().truncate().text_size(10.5).text_color(t.dim)
          .child([item.detail, `${item.count} process${item.count === 1 ? "" : "es"}`].filter(Boolean).join(" · "))))
      .child(div().w(46).flex_none().text_right().text_size(11).text_color(t.muted).child(fmtCpu(item.cpu)))
      .child(div().w(62).flex_none().text_right().text_size(12).font_medium().child(fmtMem(item.ws)))
      .child(bar(item.ws, total, t.accent))
      .child(button(t, `res-go-${item.address}`, "Go", false, () => this.go(item), "Show this terminal"))
      .when(item.claude, (el) => el.child(button(t, `res-sleep-${item.address}`, "Sleep", false, () => this.sleep(item),
        "Close it and keep its session (nerdlab-sleep): its desk stays empty and Wake resumes it")));
    const groupBlock = (g) => v_flex().flex_none().gap(2)
      .child(h_flex().gap(8).items_center().px(6).py(5).rounded(6).bg(t.raised)
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(12.5)
          .text_color(g.active ? t.accent : t.foreground).child(g.name))
        .child(div().w(46).flex_none().text_right().text_size(11).text_color(t.muted).child(g.hasCpu ? fmtCpu(g.cpu) : ""))
        .child(div().w(62).flex_none().text_right().text_size(12).font_semibold().child(fmtMem(g.ws)))
        .child(bar(g.ws, total, t.accent))
        // Same width as the item rows' buttons, so the columns line up.
        .child(div().w(96).flex_none()))
      .children(g.items.map((item) => itemRow(g, item)));

    const focusName = focusItem?.name ?? focus;
    const header = v_flex().flex_none().gap(6)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(14).child(focus ? `Resources · ${focusName}` : "Resources"))
        .when(Boolean(focus), (el) => el.child(button(t, "res-show-all", "Show all", false, (_e, cx) => { this.focusAddress = null; cx.notify(); },
          "Show every space and terminal")))
        .when(this.busy, (el) => el.child(div().text_size(11).text_color(t.dim).child("updating…"))))
      .child(div().text_size(11.5).text_color(t.dim)
        .child(focus
          ? "RAM (working set) and CPU of this agent, with every process it started. Sleep closes it to free memory and Wake resumes its session."
          : "RAM (working set) and CPU of each space and terminal, with every process it started. Sleep closes a Claude Code or OpenCode agent to free memory; Wake resumes it."))
      .when(Boolean(sys), (el) => el.child(h_flex().gap(10).items_center().text_size(11.5)
        .child(div().text_color(t.muted).child(`This computer: ${fmtMem(used)} of ${fmtMem(total)} used (${usedPct}%)`))
        .child(div().relative().flex_1().h(6).rounded(3).bg(t.hover).overflow_hidden()
          .child(div().absolute().top(0).left(0).h_full().rounded(3).bg(usedPct >= 90 ? t.ansi1 : usedPct >= 75 ? t.ansi3 : t.ansi2).w(`${usedPct}%`)))
        .child(div().text_color(t.muted).child(`terminals ${fmtMem(terminalsWs)}`))));

    const list = div().relative().flex_1().min_h(0)
      .child(v_flex().id("res-list").size_full().overflow_y_scroll().gap(8)
        .when(Boolean(this.error), (el) => el.child(div().p(8).rounded(6).bg(t.raised).text_size(12).text_color(t.ansi1).child(`Couldn't read processes: ${this.error}`)))
        .when(!data && !this.error, (el) => el.child(div().py(18).text_center().text_size(12).text_color(t.dim).child("Reading processes…")))
        .when(Boolean(data) && shownGroups.length === 0, (el) => el.child(div().py(18).text_center().text_size(12).text_color(t.dim)
          .child(focus ? "No local processes for this agent." : "No local terminals.")))
        .children(shownGroups.map(groupBlock)))
      .child(Scrollbar.vertical("res-list").absolute().inset_0());

    const footer = h_flex().flex_none().gap(8).items_center().text_size(11).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(data?.app.count
        ? `This app + herdr-core: ${fmtMem(data.app.ws)}${data.app.cpu != null ? ` · ${fmtCpu(data.app.cpu)} CPU` : ""} · refreshes every ${REFRESH_MS / 1000} s (R)`
        : `Refreshes every ${REFRESH_MS / 1000} s while open (R)`))
      .child(button(t, "res-sleeping", "Sleeping agents…", false, () => { this.close(); run("nerdlab-sleep.open"); }))
      .child(button(t, "res-close", "Close", false, () => this.close()));

    return shell(v_flex().size_full().gap(10).child(header).child(list).child(footer));
  }
}
