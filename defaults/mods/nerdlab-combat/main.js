// NerdLab: Agent Combat (idea from herdr-arena; written anew). One task, up to
// five agents, each in its own git worktree and branch. Compare what they did,
// keep the best one (merged into your branch), or ask another agent to combine
// the best. Nothing of the others is deleted unless you say so.
//
// A dialog from a space's right-click menu or the palette, props { space }.
// Rounds are kept in the mods' shared storage ("nerdlab.combat").

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, agents, exec, home, appHome, readTextFile,
  knownAgents, shared, setShared, notify, window, checking } from "nerdlab";
import { MAX_FIGHTERS, repoAt, newRound, fighter, title, makeWorktree, changes, fileDiff, keep, remove, dropFolder, judgeTask, stateOf, samePath, git } from "./round.js";
import { bootstrapWorktree } from "./worktree-setup.js";

const KEY = "nerdlab.combat";
const KEEP_ROUNDS = 5;
const MODELS = { claude: [null, "opus", "sonnet", "haiku"] };
const MONO = "JetBrains Mono";

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const inside = (p, dir) => { const [a, b] = [slash(p).toLowerCase(), slash(dir).toLowerCase()]; return a === b || a.startsWith(b + "/"); };
const took = (ms) => { const m = Math.floor(ms / 60000); return m < 1 ? `${Math.max(0, Math.round(ms / 1000))}s` : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
const rounds = () => { const v = shared(KEY); return Array.isArray(v) ? v : []; };
const save = (round) => setShared(KEY, [round, ...rounds().filter((r) => r.id !== round.id)].slice(0, KEEP_ROUNDS));

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s?.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s?.folder || null;
}

// The terminals started in a fighter's folder. A closed one lives a minute more
// (undo close): it doesn't count, and it goes before another agent starts there.
const startedIn = (f) => terminals().filter((t) => t.state !== "exited" && samePath(t.cwd, f.path));
const label = (t, key) => Array.isArray(t.labels) ? t.labels.find((l) => String(l).startsWith(`${key}=`))?.slice(key.length + 1) : t.labels?.[key];
const parked = (t) => Boolean(label(t, "nerdlab.closed")) && !label(t, "herdr.space");
const terminalOf = (f) => startedIn(f).filter((t) => !parked(t)).at(-1) ?? null;

async function worktreeRoot() {
  const raw = await readTextFile(`${appHome()}/settings.json`);
  let path = String((raw === null ? {} : JSON.parse(raw))?.worktrees?.directory ?? "~/.herdr/worktrees").replace(/\\/g, "/");
  if (path === "~" || path.startsWith("~/")) path = slash(home()) + path.slice(1);
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) throw new Error("worktrees.directory must be an absolute path or start with ~/.");
  return slash(path);
}

export default class Combat extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.space = spaces().find((s) => s.id === props()?.space) ?? spaces().find((s) => s.active);
    this.task = TextareaState.new({ placeholder: "What should every agent do? Be specific: they can't ask each other." });
    this.task.set_auto_grow(4, 9);
    this.repo = undefined; // undefined: looking; null: not git
    this.launchers = [];
    this.picks = [];
    this.stats = new Map(); // fighter number -> changes
    this.view = "round";
    this.roundId = null;
    this.error = "";
    if (checking()) { this.repo = null; return; }
    cx.spawn(async (cx) => {
      try {
        const known = await knownAgents().catch(() => []);
        this.launchers = known.filter((a) => a.installed);
        const claude = this.launchers.find((a) => a.key === "claude") ?? this.launchers[0];
        if (claude) this.picks = [1, 2, 3].map(() => ({ agent: claude.key, model: null }));
        const folder = place(this.space);
        this.repo = this.space?.machine ? null : folder ? await repoAt(exec, folder) : null;
        const here = rounds().find((r) => this.repo && samePath(r.repo, this.repo.top));
        this.roundId = here?.id ?? rounds()[0]?.id ?? null;
        if (!this.roundId) this.view = "setup";
      } catch (e) { this.repo = null; this.error = String(e?.message ?? e); }
      cx.notify();
      await this.refresh(cx, true);
    });
    cx.timer.every(3000, (cx) => {
      if (window()?.visible === false || this.view !== "round") return;
      cx.spawn((cx) => this.refresh(cx, false));
    });
  }

  close() { closeOverlay(props().overlay); }
  round() { return rounds().find((r) => r.id === this.roundId) ?? null; }
  agentName(key) { return this.launchers.find((a) => a.key === key)?.name ?? key; }

  state(f) {
    const term = terminalOf(f);
    const status = term ? agents().find((a) => a.address === term.address)?.status : null;
    return { term, state: stateOf(f, term, status) };
  }

  // Notes when fighters end, and reads their changes: when something moved, else every 10 s while they work.
  async refresh(cx, force) {
    const round = this.round();
    if (!round || this.refreshing || this.busy) return;
    this.refreshing = true;
    try {
      const states = round.fighters.map((f) => this.state(f).state);
      const key = states.join();
      let moved = false;
      round.fighters.forEach((f, i) => {
        const over = ["finished", "stopped", "closed"].includes(states[i]);
        if (over && f.startedAt && !f.endedAt) { f.endedAt = Date.now(); moved = true; }
        if (!over && f.endedAt) { f.endedAt = null; moved = true; }
      });
      if (moved) save(round);
      const stale = states.some((s) => s === "working") && Date.now() - (this.readAt ?? 0) > 10_000;
      if (force || key !== this.key || stale) {
        this.key = key;
        this.readAt = Date.now();
        for (const f of round.fighters) this.stats.set(`${round.id}/${f.n}`, f.error ? null : await changes(exec, round, f).catch(() => null));
      }
    } finally { this.refreshing = false; }
    cx.notify();
  }

  // Runs one long action at a time, showing what it's doing.
  work(label, cx, action) {
    if (this.busy) return;
    this.busy = label; this.error = "";
    run("overlay.busy", { id: props().overlay });
    cx.notify();
    cx.spawn(async (cx) => {
      try { await action(cx); }
      catch (e) { this.error = String(e?.message ?? e); }
      this.busy = null;
      run("overlay.busy", { id: props().overlay, busy: false });
      cx.notify();
      await this.refresh(cx, true);
    });
  }

  // ---- launching ----

  start(cx) {
    const task = this.task.value().trim();
    if (!task) { this.error = "Write the task first."; return void cx.notify(); }
    if (!this.picks.length || !this.repo) return;
    this.work("Creating the copies…", cx, async (cx) => {
      const repo = await repoAt(exec, this.repo.top);
      const fighters = this.picks.map((p) => ({ ...p, name: this.agentName(p.agent) }));
      const round = newRound({ task, repo, fighters, root: await worktreeRoot() });
      save(round);
      this.roundId = round.id;
      this.view = "round";
      cx.notify();
      for (const f of round.fighters) {
        this.busy = `Creating copy ${f.n} of ${round.fighters.length}…`;
        cx.notify();
        await this.prepare(round, f);
      }
      for (const f of round.fighters) if (!f.error) await this.launch(round, f, cx, { task: round.task });
    });
  }

  async prepare(round, f) {
    try {
      await makeWorktree(exec, round, f);
      await bootstrapWorktree(exec, { main: round.repo, worktree: f.path, platform: window()?.platform });
    } catch (e) { f.error = String(e?.message ?? e); }
    save(round);
  }

  // Starts a fighter's agent in its own folder: a tab in the round's space.
  async launch(round, f, cx, { task, resume = false }) {
    const known = this.launchers.find((a) => a.key === f.agent);
    if (!known) { f.error = `${f.name} isn't installed.`; return void save(round); }
    const argv = [...known.run, ...(f.model ? ["--model", f.model] : []), ...(resume && f.agent === "claude" ? ["--continue"] : [])];
    const first = resume && f.agent === "claude" ? undefined : task;
    const space = spaces().find((s) => s.id === round.spaceId);
    f.startedAt = Date.now(); f.endedAt = null;
    if (space) run("tab.new", { space: space.id, name: title(f), folder: f.path, argv, ...(first ? { task: first } : {}), focus: false });
    else {
      // The new one, not an older combat's space with the same name.
      const before = new Set(spaces().map((s) => s.id));
      const made = () => spaces().find((s) => !before.has(s.id) && s.name === round.space);
      run("space.new", { name: round.space, folder: f.path, tab: title(f), argv, ...(first ? { task: first } : {}), focus: false });
      for (let i = 0; i < 50 && !made(); i++) await cx.sleep(100);
      round.spaceId = made()?.id ?? null;
    }
    save(round);
  }

  restart(f, cx) {
    const round = this.round();
    this.work(`Starting ${title(f)} again…`, cx, async (cx) => {
      for (const t of startedIn(f)) run("terminal.kill", { terminal: t.address });
      for (let i = 0; i < 100 && startedIn(f).length; i++) await cx.sleep(50);
      await this.launch(round, f, cx, { task: f.judge ? judgeTask(round, round.fighters.filter((x) => !x.judge && !x.error)) : round.task, resume: Boolean(f.startedAt) });
    });
  }

  judge(cx) {
    const round = this.round();
    this.work("Calling a judge…", cx, async (cx) => {
      const claude = this.launchers.find((a) => a.key === "claude") ?? this.launchers[0];
      if (!claude) throw new Error("No agent is installed.");
      const others = round.fighters.filter((f) => !f.judge && !f.error);
      const n = Math.max(...round.fighters.map((f) => f.n)) + 1;
      const root = slash(round.fighters[0].path).split("/").slice(0, -2).join("/");
      const name = slash(round.fighters[0].path).split("/").at(-2);
      const f = fighter(root, name, round.id, n, { agent: claude.key, name: claude.name, judge: true });
      round.fighters.push(f);
      await this.prepare(round, f);
      if (!f.error) await this.launch(round, f, cx, { task: judgeTask(round, others) });
    });
  }

  // ---- after the fight ----

  keepWinner(f, cx) {
    const round = this.round();
    this.work(`Merging ${title(f)}…`, cx, async () => {
      const target = await keep(exec, round, f);
      round.winner = f.n;
      save(round);
      this.view = "round";
      notify({ title: `Kept ${title(f)}`, body: `Merged into ${target}. The other copies are still there.`, level: "success" });
    });
  }

  cleanUp(keepBranch, cx) {
    const round = this.round();
    this.work("Removing the copies…", cx, async (cx) => {
      const left = [];
      for (const f of round.fighters) {
        this.busy = `Removing copy ${f.n}…`;
        cx.notify();
        // Windows won't delete a folder a program is in: end its terminals first.
        const open = terminals().filter((t) => t.state !== "exited" && inside(t.foreground?.cwd ?? t.cwd, f.path));
        for (const t of open) run("terminal.kill", { terminal: t.address });
        for (let i = 0; i < 100 && open.some((o) => terminals().some((t) => t.address === o.address && t.state !== "exited")); i++) await cx.sleep(50);
        let why = "";
        for (let attempt = 0; attempt < 5; attempt++) {
          try { await remove(exec, round, f, { keepBranch }); why = ""; break; }
          catch (e) { why = String(e?.message ?? e); await cx.sleep(600); }
        }
        if (why) left.push({ f, why });
        else for (let i = 0; i < 10 && !(await dropFolder(exec, f.path)); i++) await cx.sleep(600);
      }
      if (left.length) {
        round.fighters = left.map((x) => x.f);
        save(round);
        throw new Error(`Couldn't remove ${left.map((x) => `${title(x.f)}: ${x.why}`).join("; ")}`);
      }
      setShared(KEY, rounds().filter((r) => r.id !== round.id));
      this.roundId = rounds()[0]?.id ?? null;
      this.view = this.roundId ? "round" : "setup";
    });
  }

  showDiff(f, file, cx) {
    const round = this.round();
    this.diff = { f, file, text: null };
    this.view = "diff";
    cx.notify();
    cx.spawn(async (cx) => {
      this.diff.text = await fileDiff(exec, round, f, file).catch((e) => String(e?.message ?? e));
      cx.notify();
    });
  }

  // ---- drawing ----

  button(t, id, text, kind, action) {
    const [bg, fg] = kind === "primary" ? [t.accent, t.accent_foreground] : kind === "danger" ? [t.blocked, t.background] : [t.raised, t.foreground];
    return h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(6).text_size(12).bg(bg).text_color(fg)
      .cursor_pointer().hover((s) => s.opacity(0.85)).when(Boolean(this.busy), (el) => el.opacity(0.5))
      .on_click((_e, cx) => { cx.stop_propagation(); if (!this.busy) action(cx); }).child(text);
  }

  note(text, color) { return div().whitespace_normal().text_size(11.5).text_color(color).child(text); }

  renderSetup(t) {
    const repo = this.repo;
    const row = (p, i) => h_flex().id(`combat-pick-${i}`).gap(8).items_center()
      .child(div().flex_none().w(22).text_color(t.dim).child(`${i + 1}.`))
      .child(this.button(t, `combat-agent-${i}`, this.agentName(p.agent), "plain", (cx) => {
        const keys = this.launchers.map((a) => a.key);
        p.agent = keys[(keys.indexOf(p.agent) + 1) % keys.length];
        p.model = null;
        cx.notify();
      }))
      .when(Boolean(MODELS[p.agent]), (el) => el.child(this.button(t, `combat-model-${i}`, `model: ${p.model ?? "default"}`, "plain", (cx) => {
        const list = MODELS[p.agent];
        p.model = list[(list.indexOf(p.model) + 1) % list.length];
        cx.notify();
      })))
      .child(this.button(t, `combat-drop-${i}`, "✕", "plain", (cx) => { this.picks.splice(i, 1); cx.notify(); }));
    return v_flex().id("combat-setup").flex_1().min_h(0).gap(9).overflow_y_scroll()
      .child(div().border_1().border_color(t.input).rounded(6).bg(t.background)
        .child(Textarea.new(this.task).w_full().px(9).py(7).text_size(12.5).text_color(t.foreground)))
      .child(div().font_semibold().text_size(12).child("Participants"))
      .children(this.picks.map(row))
      .child(h_flex().gap(8)
        .when(this.picks.length < MAX_FIGHTERS && this.launchers.length > 0, (el) => el.child(this.button(t, "combat-add", "+ Add participant", "plain", (cx) => {
          const last = this.picks.at(-1);
          this.picks.push(last ? { ...last } : { agent: this.launchers[0].key, model: null });
          cx.notify();
        }))))
      .child(this.note("Click an agent or a model to change it.", t.dim))
      .child(this.note(`${this.picks.length} agent${this.picks.length === 1 ? "" : "s"} at once use about ${this.picks.length}× your usage limit for this task.`, t.ansi3))
      .when(Boolean(repo), (el) => el.child(this.note(`Each one gets its own copy of ${slash(repo.top).split("/").pop()} at the last commit${repo.branch ? ` of ${repo.branch}` : ""}.`, t.muted)))
      .when(Boolean(repo?.dirty), (el) => el.child(this.note(`${repo.dirty} uncommitted file${repo.dirty === 1 ? "" : "s"} won't be in the copies. Commit first if they matter.`, t.blocked)))
      .child(this.note("Claude may ask to trust each new folder and ask for permissions: answer in its tab.", t.dim))
      .child(h_flex().gap(8).pt(4)
        .when(Boolean(repo) && this.picks.length > 0, (el) => el.child(this.button(t, "combat-start", `Start ${this.picks.length} agent${this.picks.length === 1 ? "" : "s"}`, "primary", (cx) => this.start(cx)))));
  }

  renderFighter(t, round, f) {
    const { term, state } = this.state(f);
    const c = this.stats.get(`${round.id}/${f.n}`);
    const color = { working: t.working, blocked: t.blocked, finished: t.done, failed: t.blocked, stopped: t.ansi3, closed: t.ansi3 }[state] ?? t.dim;
    const words = { blocked: "needs you", stopped: "stopped (agent exited)", closed: "closed", failed: "couldn't start" };
    const elapsed = f.startedAt ? took((f.endedAt ?? Date.now()) - f.startedAt) : "";
    const open = this.opened === f.n;
    const judged = round.fighters.filter((x) => !x.judge).length;
    return v_flex().id(`combat-f-${f.n}`).flex_none().p(9).gap(5).rounded(8).bg(t.background)
      .border_1().border_color(round.winner === f.n ? t.done : t.border)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().size(8).rounded(4).bg(color))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(title(f)))
        .when(round.winner === f.n, (el) => el.child(div().text_size(11).text_color(t.done).child("kept ✓")))
        .child(div().flex_none().text_size(11).text_color(color).child([words[state] ?? state, elapsed].filter(Boolean).join(" · "))))
      .child(div().text_size(11.5).text_color(t.muted).child(!c ? (f.error ?? "No folder.") :
        c.files.length || c.commits ? `${c.files.length} file${c.files.length === 1 ? "" : "s"} · +${c.added} −${c.deleted} · ${c.commits} commit${c.commits === 1 ? "" : "s"}${c.dirty ? ` · ${c.dirty} uncommitted` : ""}` : "No changes yet."))
      .when(open && Boolean(c?.files.length), (el) => el.child(v_flex().gap(1).children(c.files.slice(0, 60).map((file, i) =>
        h_flex().id(`combat-file-${f.n}-${i}`).gap(8).px(6).py(2).rounded(4).cursor_pointer().hover((s) => s.bg(t.hover)).font_family(MONO).text_size(11)
          .on_click((_e, cx) => { cx.stop_propagation(); this.showDiff(f, file, cx); })
          .child(div().flex_1().min_w(0).truncate().child(file.path))
          .child(div().flex_none().text_color(t.done).child(file.untracked ? "new" : `+${file.added}`))
          .when(!file.untracked, (el) => el.child(div().flex_none().text_color(t.blocked).child(`−${file.deleted}`)))))))
      .child(h_flex().gap(6).flex_wrap()
        .when(Boolean(term), (el) => el.child(this.button(t, `combat-open-${f.n}`, "Open", "plain", () => { run("agent.focus", { terminal: term.address }); this.close(); })))
        .when(Boolean(c?.files.length), (el) => el.child(this.button(t, `combat-changes-${f.n}`, open ? "Hide changes" : "Show changes", "plain", (cx) => { this.opened = open ? null : f.n; cx.notify(); })))
        .when(["stopped", "closed"].includes(state), (el) => el.child(this.button(t, `combat-again-${f.n}`, "Start again", "plain", (cx) => this.restart(f, cx))))
        .when(round.winner === null && Boolean(c?.files.length || c?.commits) && judged > 0, (el) => el.child(this.button(t, `combat-keep-${f.n}`, "Keep this one…", "primary", (cx) => { this.winner = f; this.view = "keep"; cx.notify(); }))));
  }

  renderRound(t, round) {
    const ready = round.fighters.filter((f) => { const c = this.stats.get(`${round.id}/${f.n}`); return !f.judge && c && (c.files.length || c.commits); }).length;
    return v_flex().flex_1().min_h(0).gap(8)
      .child(div().flex_none().max_h(52).overflow_hidden().whitespace_normal().text_size(12).text_color(t.muted).child(round.task))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("combat-list").size_full().gap(8).overflow_y_scroll().children(round.fighters.map((f) => this.renderFighter(t, round, f))))
        .child(Scrollbar.vertical("combat-list").absolute().inset_0()))
      .child(h_flex().flex_none().gap(8).items_center()
        .when(ready >= 2 && !round.fighters.some((f) => f.judge), (el) => el.child(this.button(t, "combat-judge", "Ask another agent to combine the best", "plain", (cx) => this.judge(cx))))
        .child(div().flex_1())
        .child(this.button(t, "combat-clean", "Clean up…", "plain", (cx) => { this.sure = false; this.view = "clean"; cx.notify(); }))
        .child(this.button(t, "combat-new", "New combat", "plain", (cx) => { this.view = "setup"; this.error = ""; cx.notify(); })));
  }

  renderKeep(t, round) {
    const f = this.winner;
    return v_flex().flex_1().gap(10)
      .child(div().font_semibold().child(`Keep ${title(f)}?`))
      .child(this.note(`Its uncommitted work is committed on ${f.branch}, and that branch is merged into the branch checked out in ${round.repo}. A conflict merges nothing.`, t.muted))
      .child(this.note("The other copies stay as they are. Clean up removes them when you want.", t.dim))
      .child(h_flex().gap(8)
        .child(this.button(t, "combat-merge", "Merge it", "primary", (cx) => this.keepWinner(f, cx)))
        .child(this.button(t, "combat-back", "Back", "plain", (cx) => { this.view = "round"; cx.notify(); })));
  }

  renderClean(t, round) {
    const row = (f) => {
      const c = this.stats.get(`${round.id}/${f.n}`);
      const unmerged = c && f.n !== round.winner && (c.commits || c.dirty);
      return this.note(`${title(f)}: ${!c ? "no folder" : `${c.commits} commit${c.commits === 1 ? "" : "s"}, ${c.dirty} uncommitted`}${unmerged ? " · not merged anywhere" : f.n === round.winner ? " · kept" : ""}`, unmerged ? t.ansi3 : t.muted);
    };
    return v_flex().id("combat-clean-view").flex_1().min_h(0).gap(8).overflow_y_scroll()
      .child(div().font_semibold().child("Clean up this combat"))
      .children(round.fighters.map(row))
      .child(this.note("Their terminals are closed. “Keep branches” commits what's uncommitted and removes only the folders: nothing is lost.", t.dim))
      .child(h_flex().gap(8).flex_wrap()
        .child(this.button(t, "combat-keep-branches", "Remove folders, keep branches", "primary", (cx) => this.cleanUp(true, cx)))
        .child(this.button(t, "combat-delete", this.sure ? `Yes, delete ${round.fighters.length} folders and branches` : "Delete folders and branches…", this.sure ? "danger" : "plain",
          (cx) => { if (this.sure) this.cleanUp(false, cx); else { this.sure = true; cx.notify(); } }))
        .child(this.button(t, "combat-back", "Back", "plain", (cx) => { this.view = "round"; cx.notify(); })))
      .when(this.sure, (el) => el.child(this.note("Deleting loses every change that wasn't merged. This can't be undone.", t.blocked)));
  }

  renderDiff(t) {
    const d = this.diff;
    const lines = (d.text ?? "Reading…").split("\n").slice(0, 500);
    const tint = (l) => l.startsWith("+") && !l.startsWith("+++") ? t.done : l.startsWith("-") && !l.startsWith("---") ? t.blocked : l.startsWith("@@") ? t.accent : t.muted;
    return v_flex().flex_1().min_h(0).gap(6)
      .child(h_flex().gap(8).items_center()
        .child(this.button(t, "combat-diff-back", "Back", "plain", (cx) => { this.view = "round"; cx.notify(); }))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(11.5).child(`${title(d.f)} — ${d.file.path}`)))
      .child(div().relative().flex_1().min_h(0).bg(t.background).rounded(6)
        .child(v_flex().id("combat-diff").size_full().p(8).overflow_scroll().font_family(MONO).text_size(11)
          .children(lines.map((l) => div().flex_none().whitespace_nowrap().text_color(tint(l)).child(l || " "))))
        .child(Scrollbar.vertical("combat-diff").absolute().inset_0()));
  }

  render(cx) {
    const t = theme();
    const round = this.round();
    const view = this.view !== "setup" && !round ? "setup" : this.view;
    const body = this.repo === undefined ? this.note("Looking at the repository…", t.dim)
      : view === "setup" && !this.repo ? this.note(this.space?.machine ? "Agent Combat works on spaces on this computer only." : "Agent Combat needs a Git repository with at least one commit: open it from such a space.", t.muted)
      : view === "setup" ? this.renderSetup(t)
      : view === "keep" ? this.renderKeep(t, round)
      : view === "clean" ? this.renderClean(t, round)
      : view === "diff" ? this.renderDiff(t)
      : this.renderRound(t, round);
    return v_flex().id("nerdlab-combat").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .size_full().p(14).gap(10).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().font_semibold().text_size(14).child("Agent Combat"))
        .when(view === "setup" && Boolean(round), (el) => el.child(this.button(t, "combat-rounds", "Last combat", "plain", (cx) => { this.view = "round"; cx.notify(); })))
        .child(div().id("combat-close").size(22).flex().items_center().justify_center().rounded(5).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.raised)).on_click(() => run("overlay.close")).child("✕")))
      .when(Boolean(this.busy), (el) => el.child(this.note(this.busy, t.muted)))
      .when(Boolean(this.error), (el) => el.child(this.note(this.error, t.blocked)))
      .child(body);
  }
}
