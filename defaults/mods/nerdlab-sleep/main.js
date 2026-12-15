// NerdLab: Sleep and wake Claude Code agents (ideas from Suspender and Kanso).
//
// Sleeping closes an idle (or confirmed) Claude Code agent's pane, keeping its
// session id, folder, title and how much memory it used. Waking opens a tab in
// the same space (or a new one in that folder) with `claude --resume <session>`.
// The watcher block (size 0, always shown) listens to the palette commands:
//   sleepAgent, sleepTab, sleepSpace, open.
// Overlay roles: panel (the list of sleeping agents) and confirm (busy agents).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, agents, focused, exec, home, readTextFile,
  notify, openOverlay, checking, window, knownAgents, shared, setShared, nextCommand } from "herdr";

const SELF = "nerdlab-sleep";
const RECORDS = "nerdlab.sleep.records";
const CLAUDE_LABEL = "nerdlab.claude";
const bus = globalThis[Symbol.for("nerdlab.sleep")] ??= { busy: false };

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

function isClaudeForeground(fg) {
  return Boolean(fg) && (/^claude(\.exe)?$/i.test(fg.name ?? "")
    || (fg.argv ?? []).some((a) => /[\\/]@anthropic-ai[\\/]claude-code[\\/]/i.test(a)));
}

function isClaudeAgent(a) {
  const kind = `${a?.app ?? ""} ${a?.program?.key ?? ""}`.toLowerCase();
  if (kind.includes("claude")) return true;
  const term = terminals().find((t) => t.address === a?.address);
  return isClaudeForeground(term?.foreground);
}

// The Claude session of an agent, from nerdlab-watch's label or ~/.claude/sessions/<pid>.json.
async function sessionOf(a) {
  const term = terminals().find((t) => t.address === a.address);
  if (!term || term.state !== "live") return null;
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

// Resolve live agents, Claude sessions and folders for the addresses being put to sleep.
async function prepare(addresses) {
  const items = [], skipped = [];
  for (const address of addresses) {
    const a = agents().find((x) => x.address === address);
    if (!a) { skipped.push({ address, why: "already closed" }); continue; }
    if (!isClaudeAgent(a)) { skipped.push({ address, why: "not Claude Code" }); continue; }
    const session = await sessionOf(a);
    if (!session) { skipped.push({ address, why: "no Claude session" }); continue; }
    const pane = panes().find((p) => p.pane === a.pane);
    const space = spaces().find((s) => s.id === a.space);
    const tab = space?.tabs?.find((t) => t.id === a.tab);
    const folder = pane?.cwd ?? session.cwd ?? space?.folder ?? null;
    const title = a.pane_name || (tab?.named ? tab.name : null) || a.title || pane?.name || "Claude";
    items.push({ agent: a, session: session.session, folder, title, spaceId: a.space, spaceName: a.space_name, status: a.status, term: session.term });
  }
  return { items, skipped };
}

async function sleepItems(items, cx) {
  if (bus.busy || !items.length) return;
  bus.busy = true;
  try {
    const records = loadRecords();
    const added = [];
    let freed = 0;
    for (const item of items) {
      const memory = await memoryOf(item.term?.foreground?.pid ?? item.term?.pid);
      if (memory) freed += memory;
      added.push({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        address: item.agent.address,
        title: item.title,
        spaceId: item.spaceId,
        spaceName: item.spaceName,
        folder: item.folder,
        session: item.session,
        sleptAt: Date.now(),
        memory,
      });
    }
    saveRecords([...added, ...records].slice(0, 100));
    for (const item of added) run("pane.close", { pane: items.find((x) => x.agent.address === item.address)?.agent.pane });
    notify({
      title: `Slept ${added.length} agent${added.length === 1 ? "" : "s"}`,
      body: `${freed ? `About ${fmtMb(freed)} freed. ` : ""}Wake it from "Sleeping agents…".`,
      timeout: 5000,
      level: "success",
    });
    cx?.notify?.();
  } finally {
    bus.busy = false;
  }
}

async function startSleep(scope, cx) {
  const { list } = liveAgents(scope);
  if (!list.length) {
    notify({ title: "Nothing to sleep", body: scope === "agent" ? "No agent in focus." : "No agents here.", timeout: 3500 });
    return;
  }
  const Claude = list.filter(isClaudeAgent);
  if (!Claude.length) {
    notify({ title: "Nothing to sleep", body: "Only Claude Code agents can be resumed after sleep.", timeout: 3500 });
    return;
  }
  const { items, skipped } = await prepare(list.map((a) => a.address));
  if (!items.length) {
    notify({ title: "Nothing to sleep", body: "No live Claude session to remember here.", timeout: 3500 });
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
  openOverlay({ mod: SELF, kind: "dialog", width: 560, height: 480, props: { role: "panel" } });
}

async function wake(record, cx) {
  if (!record?.session) return;
  const launchers = await knownAgents().catch(() => []);
  const launcher = launchers.find((a) => a.key === "claude")?.run;
  const argv = [...(launcher?.length ? launcher : ["claude"]), "--resume", record.session];
  const space = spaces().find((s) => s.id === record.spaceId && !s.machine);
  if (space) {
    run("tab.new", { space: space.id, name: record.title, folder: record.folder, argv, focus: true });
  } else {
    run("space.new", { name: record.spaceName || undefined, folder: record.folder, tab: record.title, argv, focus: true });
  }
  saveRecords(loadRecords().filter((r) => r.id !== record.id));
  cx?.notify?.();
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
    if (!this.role) {
      if (checking()) return;
      loadRecords();
      cx.spawn(async (cx) => {
        for (;;) {
          const command = await nextCommand();
          if (command === "sleepAgent") await startSleep("agent", cx);
          else if (command === "sleepTab") await startSleep("tab", cx);
          else if (command === "sleepSpace") await startSleep("space", cx);
          else if (command === "open") openPanel();
        }
      });
      cx.timer.every(5000, (cx) => {
        const records = loadRecords();
        if (!records.length) return;
        const liveSessions = new Set(terminals().map(savedSession).filter(Boolean).map((s) => s.session));
        const kept = records.filter((r) => !liveSessions.has(r.session));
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

  close() { closeOverlay(props()?.overlay); }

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
          .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(r.title || "Claude"))
          .when(Boolean(r.memory), (el) => el.child(div().flex_none().text_size(11).text_color(t.ansi2).child(`~${fmtMb(r.memory)}`))))
        .child(div().text_size(11).text_color(t.dim).truncate()
          .child([r.spaceName, r.folder, `slept ${ago(r.sleptAt)}`].filter(Boolean).join(" · ")))
        .child(div().text_size(10).text_color(t.dim).truncate().child(`session ${r.session}`)))
      .child(button(t, `sleep-wake-${r.id}`, "Wake", true, (_e, cx) => { wake(r, cx); }))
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
        .child(div().flex_1().child(this.header(t, "Sleeping agents",
          "Closed to free memory. Wake starts Claude Code again with claude --resume in the same space and folder.")))
        .when(total > 0, (el) => el.child(div().px(7).py(2).rounded(5).bg(t.raised).text_size(11).text_color(t.ansi2).child(`~${fmtMb(total)} freed`))))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("sleep-list").size_full().overflow_y_scroll().gap(7)
          .when(records.length === 0, (el) => el.child(div().py(18).items_center().text_center().text_size(12).text_color(t.dim)
            .child("No sleeping agents. Use the palette: Sleep: agent, Sleep: tab or Sleep: space.")))
          .children(records.map(row)))
        .child(Scrollbar.vertical("sleep-list").absolute().inset_0()))
      .child(h_flex().flex_none().justify_between().text_size(11).text_color(t.dim)
        .child(div().child("Wake reopens the agent in its space, or in a new space at that folder."))
        .child(button(t, "sleep-close", "Close", false, () => this.close())));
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
          const addresses = (this.selected ?? []).map((a) => a.address);
          this.pending = false;
          cx.spawn(async (cx) => {
            const { items } = await prepare(addresses);
            if (items.length) await sleepItems(items, cx);
            closeOverlay(props()?.overlay);
          });
        })));
  }

  render(cx) {
    const t = theme();
    if (this.role === "panel") return this.renderPanel(t, cx);
    if (this.role === "confirm") return this.renderConfirm(t, cx);
    return div().id("nerdlab-sleep-block").size(0);
  }
}
