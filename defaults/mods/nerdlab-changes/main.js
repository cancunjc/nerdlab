// NerdLab: Herdr's Changes panel plus a decision per file (idea from
// MahzzTerm): accept it (git add) or revert it to the last commit, so you
// can go through what an agent changed file by file. upstream.js is an exact
// copy of defaults/mods/changes/main.js; copy it again after each upstream
// merge (nerdlab/README.md). Everything NerdLab adds lives in this file.
//
// - Hover a file (or open it) for ✓ Accept and ↺ Revert. Accept all stages
//   everything. Accepted files (staged, nothing changed since) show ✓.
// - Revert asks first. A tracked file goes back to HEAD; a new file goes to
//   the Recycle Bin (deleted, on another machine or with WSL).
// - Commit works as in Herdr's panel. ✨ writes the message with Claude Code
//   (`claude -p`, from the diff and the last commits' style) for you to check.
// - Header (ideas from Warp): side by side diff, Push (sets the upstream the
//   first time) and PR (pushes if needed, then opens the new pull request page
//   of GitHub, GitLab, Bitbucket or Azure DevOps in the browser).

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, theme, settings, window, props, openOverlay, closeOverlay, shared, setShared, checking } from "herdr";
import Changes from "./upstream.js";

// Copies of upstream.js helpers, which it keeps to itself.
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const rowHeight = size => Math.ceil(size * 1.8), charWidth = size => size * 0.64;

const SELF = "nerdlab-changes";
const CHANGED = "nerdlab-changes.changed"; // bumped after a revert, so the panel looks again
// Paths go to git literally: no globs, no magic.
const literal = (path) => `:(literal)${path}`;
const message = (e) => String(e?.message ?? e).trim();
const local = (on) => !on && window()?.platform === "windows" && !settings()?.wsl;
const q = (s) => "'" + String(s).replace(/['‘’‚‛]/g, "$&$&") + "'";
// A changed file as the prompt composer's @ mention after the focused terminal's folder.
const mentionOf = (abs) => {
  const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const a = norm(abs), c = norm(focused()?.cwd);
  const rel = c && a.toLowerCase().startsWith(c.toLowerCase() + "/") ? a.slice(c.length + 1) : a;
  return "@" + (/\s/.test(rel) ? `"${rel}"` : rel) + " ";
};

// Pairs removed and added lines for the side by side diff: { kind: "@" | "", text } or { l, r }.
function splitRows(lines) {
  const out = []; let old = 0, next = 0, dels = [], adds = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++) out.push({ l: dels[i] ?? null, r: adds[i] ?? null });
    dels = []; adds = [];
  };
  for (const line of lines) {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    const text = line.slice(1).replace(/\t/g, "    ") || " ";
    if (match) { flush(); old = +match[1]; next = +match[2]; out.push({ kind: "@", text: line }); }
    else if (line[0] === "-") dels.push({ kind: "-", n: old++, text });
    else if (line[0] === "+") adds.push({ kind: "+", n: next++, text });
    else if (line[0] === " ") { flush(); out.push({ l: { kind: " ", n: old++, text }, r: { kind: " ", n: next++, text } }); }
    else { flush(); out.push({ kind: "", text: line }); }
  }
  flush();
  return out;
}

// The web page of a remote (git@host:o/r.git, https://host/o/r.git, ssh://git@host/o/r).
function webUrl(remote) {
  let url = remote.trim().replace(/\.git$/, "");
  const scp = /^[\w.-]+@([^:/]+):(.+)$/.exec(url);
  if (scp) url = `https://${scp[1]}/${scp[2]}`;
  url = url.replace(/^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\//, "https://$1/").replace(/^http:\/\//, "https://").replace(/^https:\/\/[^@/]+@/, "https://");
  // Azure DevOps over ssh: ssh.dev.azure.com/v3/org/project/repo → dev.azure.com/org/project/_git/repo
  const azure = /^https:\/\/ssh\.dev\.azure\.com\/v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(url);
  return azure ? `https://dev.azure.com/${azure[1]}/${azure[2]}/_git/${azure[3]}` : url;
}
function newPrUrl(web, branch) {
  const b = encodeURIComponent(branch);
  if (/gitlab/i.test(web)) return `${web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${b}`;
  if (/bitbucket\.org/i.test(web)) return `${web}/pull-requests/new?source=${b}`;
  if (/dev\.azure\.com|visualstudio\.com/i.test(web)) return `${web}/pullrequestcreate?sourceRef=${b}`;
  return `${web}/compare/${branch.split("/").map(encodeURIComponent).join("/")}?expand=1`;
}

// What Claude Code is asked for a commit message; the diff and recent commits come on stdin.
const ASK = "Write the git commit message for the changes on stdin: one line, at most 72 characters, "
  + "in the same style as the recent commits shown (if they use conventional commits, do too), no period at the end, "
  + "no quotes, no co-author or AI mention. Reply with the message only.";
const AI_PS = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
  + "$h = git rev-parse --verify -q HEAD; & { 'Recent commits:'; git log --oneline -8; ''; 'Changes:'; "
  + "if ($h) { git diff HEAD --stat; git diff HEAD | Select-Object -First 600 } else { git diff --cached | Select-Object -First 600 }; "
  + "'New files:'; git ls-files --others --exclude-standard | Select-Object -First 50 } | claude -p --model haiku " + `'${ASK}'`;
const AI_SH = "h=$(git rev-parse --verify -q HEAD); { echo 'Recent commits:'; git log --oneline -8; echo; echo 'Changes:'; "
  + "if [ -n \"$h\" ]; then git diff HEAD --stat; git diff HEAD | head -600; else git diff --cached | head -600; fi; "
  + "echo 'New files:'; git ls-files --others --exclude-standard | head -50; } | claude -p --model haiku " + `'${ASK}'`;

async function git(root, on, args) {
  const r = await exec("git", args, { cwd: root, on });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `git ${args[0]} failed`).trim());
  return r.stdout;
}

// Back to the last commit; a new file leaves the repository and the disk.
async function revert({ root, on, file, hasHead }) {
  if (file.fresh || file.status === "A") {
    if (!file.fresh) await git(root, on, ["rm", "--cached", "--quiet", "--", literal(file.path)]);
    if (local(on)) {
      const p = `${root}/${file.path}`.replace(/\//g, "\\");
      const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; `
        + `[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile(${q(p)}, 'OnlyErrorDialogs', 'SendToRecycleBin')`]);
      if (r.code !== 0) throw new Error((r.stderr || "Couldn't move it to the Recycle Bin").trim().split(/\r?\n/)[0]);
    } else await git(root, on, ["clean", "-f", "-q", "--", literal(file.path)]);
    return;
  }
  if (!hasHead) throw new Error("This repository has no commits to go back to");
  await git(root, on, ["restore", "--source=HEAD", "--staged", "--worktree", "--", literal(file.path)]);
}

export default class ProChanges extends Changes {
  init(p, cx) {
    this.ask = props()?.nerdlab === "revert" ? props() : null; // this copy is the Revert dialog
    if (this.ask) { this.handle = cx.focus_handle(); this.handle.focus(); return; }
    this.accepted = new Set();
    this.seenChange = shared(CHANGED) ?? 0;
    this.split = localStorage.getItem("split") === "1"; this.pairs = [];
    super.init(p, cx);
  }

  setLines(lines) {
    super.setLines(lines);
    this.pairs = splitRows(lines);
  }

  // ---- Side by side, AI message, push, PR ----

  toggleSplit(cx) { this.split = !this.split; localStorage.setItem("split", this.split ? "1" : "0"); cx.notify(); }

  // Runs a git job for the header buttons; `done` is shown when it works.
  job(label, work, cx) {
    if (!this.root || this.busy) return;
    const root = this.root, on = this.on, context = this.context;
    this.busy = true; this.note = null; this.info = `${label}…`;
    cx.spawn(async (cx) => {
      try { const done = await work(root, on); if (this.current(context)) this.info = done; }
      catch (e) { if (this.current(context)) { this.info = null; this.note = `${label} failed: ${message(e)}`; } }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  // Pushes, setting the upstream the first time; says where it went.
  async pushTo(root, on) {
    const upstream = await exec("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { cwd: root, on });
    if (upstream.code === 0) { await git(root, on, ["push"]); return `Pushed to ${upstream.stdout.trim()}`; }
    await git(root, on, ["push", "-u", "origin", "HEAD"]);
    return "Pushed to origin (upstream set)";
  }
  push(cx) { this.job("Push", (root, on) => this.pushTo(root, on), cx); }

  pr(cx) {
    this.job("Pull request", async (root, on) => {
      const branch = (await git(root, on, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
      const main = await exec("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { cwd: root, on });
      if (branch === "HEAD") throw new Error("Not on a branch");
      if (main.code === 0 && main.stdout.trim() === `origin/${branch}`) throw new Error(`You're on ${branch}: make a branch first`);
      await this.pushTo(root, on);
      const url = newPrUrl(webUrl(await git(root, on, ["remote", "get-url", "origin"])), branch);
      const r = await exec("rundll32", ["url.dll,FileProtocolHandler", url]);
      if (r.code !== 0) throw new Error(`Couldn't open ${url}`);
      return `Opened the pull request page for ${branch}`;
    }, cx);
  }

  // Claude Code writes the message from the changes; it lands in the box to check.
  aiMessage(cx) {
    if (!this.root || this.busy || this.writing) return;
    const root = this.root, on = this.on, context = this.context;
    this.writing = true; this.note = null; this.info = "Claude is writing the message…";
    cx.spawn(async (cx) => {
      try {
        const r = local(on)
          ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", AI_PS], { cwd: root, timeout: 180000 })
          : await exec("sh", ["-c", AI_SH], { cwd: root, on, timeout: 180000 });
        const text = r.stdout.split(/\r?\n/).map((l) => l.trim().replace(/^["'`]+|["'`]+$/g, "")).filter(Boolean).pop();
        if (r.code !== 0 || !text) throw new Error((r.stderr || r.stdout || "claude -p gave no message").trim().split(/\r?\n/).pop());
        if (this.current(context)) { this.input.set_value(text); this.message = text; this.info = null; }
      } catch (e) { if (this.current(context)) { this.info = null; this.note = `Commit message failed: ${message(e)}`; } }
      finally { this.writing = false; cx.notify(); }
    });
    cx.notify();
  }

  splitRow(row, t, size) {
    const height = Math.ceil(size * 1.8);
    if (!row.l && !row.r) return div().w_full().px(12).h(height).flex_none().truncate().bg(row.kind === "@" ? t.raised : t.background).text_color(t.dim).child(row.text);
    const half = (side) => h_flex().w_1_2().min_w(0).h_full().gap(8).overflow_hidden()
      .when(side?.kind === "+", (e) => e.bg(t.ansi2 + "18")).when(side?.kind === "-", (e) => e.bg(t.ansi1 + "18")).when(!side, (e) => e.bg(t.raised + "60"))
      .child(div().w(this.gutter(size)).flex_none().text_right().text_color(t.dim).child(side ? String(side.n) : ""))
      .child(div().flex_1().min_w(0).truncate().child(side?.text ?? ""));
    return h_flex().w_full().h(height).flex_none().child(half(row.l)).child(div().w(1).h_full().flex_none().bg(t.border)).child(half(row.r));
  }

  // Staged files with nothing changed since: the ones already accepted.
  syncAccepted(cx) {
    if (!this.root || this.files === this.acceptedFor || this.loading) return;
    const files = this.acceptedFor = this.files, root = this.root, on = this.on;
    cx.spawn(async (cx) => {
      try {
        const names = (out) => new Set(out.split("\0").filter(Boolean));
        const [staged, unstaged] = await Promise.all([
          git(root, on, [...READ, "diff", "--cached", "--name-only", "-z", "--no-renames"]).then(names),
          git(root, on, [...READ, "diff", "--name-only", "-z", "--no-renames"]).then(names),
        ]);
        if (this.acceptedFor !== files) return;
        this.accepted = new Set(files.filter(f => !f.fresh && staged.has(f.path) && !unstaged.has(f.path)).map(f => f.path));
        cx.notify();
      } catch {}
    });
  }

  act(label, args, cx) {
    if (!this.root || this.busy || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context;
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try { await git(root, on, args); }
      catch (e) { if (this.current(context)) this.note = `${label} failed: ${message(e)}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }
  accept(path, cx) { this.act("Accept", ["add", "--", literal(path)], cx); }
  acceptAll(cx) { this.act("Accept all", ["add", "-A"], cx); }
  // Opens the prompt composer with the file mentioned, for the focused terminal's agent.
  askAgent(path, cx) {
    cx.stopPropagation();
    if (!this.root || !path) return;
    const abs = `${String(this.root).replace(/[\\/]+$/, "")}/${path}`;
    openOverlay({ mod: "nerdlab-compose", kind: "dialog", width: 640, props: { text: mentionOf(abs) } });
  }
  askRevert(file, cx) {
    cx.stop_propagation();
    if (!this.root || this.busy) return;
    openOverlay({ mod: SELF, kind: "dialog", width: 440, props: { nerdlab: "revert", root: this.root, on: this.on ?? null, file, hasHead: Boolean(this.hasHead) } });
  }

  // ---- The Revert dialog ----

  confirm(cx) {
    if (this.busy) return;
    this.busy = true; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await revert(this.ask);
        setShared(CHANGED, Date.now());
        closeOverlay(this.ask.overlay);
      } catch (e) { this.error = message(e); this.busy = false; cx.notify(); }
    });
  }

  renderAsk() {
    const t = theme(), { file } = this.ask, fresh = file.fresh || file.status === "A";
    const name = file.path.split("/").pop();
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.ansi1 : t.input).bg(primary ? t.ansi1 : t.raised)
      .text_color(primary ? "#ffffff" : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click((_e, cx) => action(cx)).child(text);
    return v_flex().id("pc-ask").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(this.ask.overlay);
        else if (e.key === "enter") this.confirm(cx);
        else return;
        cx.stop_propagation();
      })
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(div().text_size(15).font_semibold().truncate().child(`Revert ${name}?`))
      .child(div().pt(6).text_size(11.5).text_color(t.dim).truncate().child(file.path))
      .child(div().pt(12).text_size(12.5).text_color(t.muted).child(fresh
        ? local(this.ask.on) ? "It's a new file: it goes to the Recycle Bin." : "It's a new file: it will be deleted."
        : "Its changes are lost: it goes back to how it was in the last commit. This can't be undone."))
      .when(Boolean(this.error), el => el.child(div().pt(8).text_size(11.5).text_color(t.ansi1).child(this.error)))
      .child(h_flex().pt(20).gap(8).justify_end()
        .child(button("pc-cancel", "Cancel", false, () => closeOverlay(this.ask.overlay)))
        .child(button("pc-ok", this.busy ? "Reverting…" : "Revert", true, (cx) => this.confirm(cx))));
  }

  // ---- The panel: upstream's render, with the per-file buttons ----

  render(cx) {
    if (this.ask) return this.renderAsk();
    if (key() !== this.context?.key) this.refresh(cx);
    else if ((shared(CHANGED) ?? 0) !== this.seenChange && !checking()) { this.seenChange = shared(CHANGED); this.refresh(cx, true); }
    else this.refreshIfDue(cx);
    this.syncAccepted(cx);
    const t = theme(), size = settings().font_size, add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const enabled = Boolean(this.message.trim() && this.root && !this.busy && !this.loading);
    const bare = props()?.bare === true;
    const pending = this.files.some(f => !this.accepted.has(f.path));
    const icon = (id, file, tip, color, action) => h_flex().id(id).tooltip(tip).size(20).flex_none().items_center().justify_center().rounded(5)
      .text_color(t.dim).hover(s => s.bg(t.raised).text_color(color)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(svg(file).size(13));
    return v_flex().id("changes").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Changes"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${this.files.length} files`))
        .child(div().flex_1()).child(div().text_size(11).text_color(t.ansi2).child(`+${add}`)).child(div().text_size(11).text_color(t.ansi1).child(`−${del}`))
        .when(pending && Boolean(this.root), el => el.child(h_flex().id("pc-accept-all").tooltip("Accept every file (git add -A)").h(22).px(7).gap(4)
          .flex_none().items_center().rounded(6).text_size(11.5).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.ansi2))
          .on_click((_e, cx) => this.acceptAll(cx)).child(svg("mods/workspace-chrome/check.svg").size(12)).child("Accept all")))
        .child(icon("pc-split", `mods/${SELF}/columns.svg`, this.split ? "Unified diff" : "Side by side diff", t.foreground, (cx) => this.toggleSplit(cx)))
        .when(Boolean(this.root), el => el
          .child(icon("pc-push", `mods/${SELF}/push.svg`, "Push", t.foreground, (cx) => this.push(cx)))
          .child(icon("pc-pr", `mods/${SELF}/pr.svg`, "Create a pull request (pushes first)", t.foreground, (cx) => this.pr(cx)))))
      // overflow_y_scrollbar() wraps the list, so its flex sizing never reached the panel's layout.
      .child(div().flex_1().min_h(44).max_h(this.files.length * 28 + 12).relative().border_b(1).border_color(t.border)
        .child(v_flex().id("changes-list").absolute().inset_0().overflow_y_scroll().p(6).children(this.files.map((f) => {
        const parts = f.path.split("/"), name = parts.pop(), accepted = this.accepted.has(f.path);
        const tools = (this.hovered === f.path || this.open === f.path) && !this.busy;
        return h_flex().id(`change-${f.path}`).h(28).flex_none().px(8).gap(8).items_center().rounded(7).cursor_pointer().when(this.open === f.path, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.pick(f.path, cx))
          .on_hover((hovered, cx) => { if (hovered) this.hovered = f.path; else if (this.hovered === f.path) this.hovered = null; cx.notify(); })
          .child(div().w(14).text_size(11).text_color(accepted ? t.ansi2 : f.status === "A" ? t.ansi2 : f.status === "D" ? t.ansi1 : f.status === "U" ? t.ansi1 : t.blocked)
            .child(accepted ? svg("mods/workspace-chrome/check.svg").size(12).text_color(t.ansi2) : f.status))
          .child(h_flex().flex_1().min_w(0).child(div().text_color(t.dim).truncate().child(parts.length ? parts.join("/") + "/" : "")).child(div().max_w(260).min_w(0).truncate().when(accepted, e => e.text_color(t.muted)).child(name)))
          .when(tools, (e) => e
            .when(!accepted, e => e.child(icon(`pc-accept-${f.path}`, "mods/workspace-chrome/check.svg", "Accept (git add)", t.ansi2, (cx) => this.accept(f.path, cx))))
            .child(icon(`pc-ask-${f.path}`, `mods/${SELF}/ask.svg`, "Ask the agent about this file…", t.foreground, (cx) => this.askAgent(f.path, cx)))
            .child(icon(`pc-revert-${f.path}`, `mods/${SELF}/undo.svg`, "Revert…", t.ansi1, (cx) => this.askRevert(f, cx))))
          .when(!tools && f.add > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`+${f.add}`))).when(!tools && f.del > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`−${f.del}`)));
      })).when(!this.files.length, (e) => e.child(div().p(8).text_color(t.dim).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder")))))
        .child(Scrollbar.vertical("changes-list").absolute().inset_0()))
      .when(this.limited, el => el.child(div().px(12).py(4).text_size(11).text_color(t.dim).child("Showing the first 1,000 changed files")))
      .child(div().flex_1().min_h(0).relative().font_family(settings().font_family ?? "JetBrains Mono").text_size(size)
        .when(this.split, el => el.child(v_virtual_list("changes-diff", this.pairs.length, rowHeight(size), (i) => String(i),
          (range) => this.pairs.slice(range.start, range.end).map((row) => this.splitRow(row, t, size))).size_full()))
        .when(!this.split, el => el.child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(Math.max(300, this.longest * charWidth(size) + this.gutter(size) + 20)).h_full().child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
            (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, size))).size_full()))))
        .child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0())
        .when(!this.open && this.files.length > 0, (e) => e.child(div().absolute().top(6).px(12).text_size(11).text_color(t.dim).child("Select a file to view its changes"))))
      .when(Boolean(this.note), (e) => e.child(div().px(10).pb(8).text_size(11).text_color(t.ansi1).child(this.note)))
      .when(Boolean(this.info) && !this.note, (e) => e.child(div().px(10).pb(8).text_size(11).text_color(t.dim).child(this.info)))
      .child(h_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .child(div().id("commit-message").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .when(Boolean(this.root) && this.files.length > 0, (e) => e.child(h_flex().id("pc-ai").tooltip("Write the message with Claude Code").size(32).flex_none().items_center().justify_center()
          .rounded(8).border_1().border_color(t.border).text_color(this.writing ? t.accent : t.muted).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.accent))
          .on_click((_e, cx) => this.aiMessage(cx)).child(svg(`mods/${SELF}/sparkles.svg`).size(14))))
        .child(div().id("commit").h(32).px(14).flex().items_center().rounded(8).bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim).text_size(12).when(enabled, (e) => e.cursor_pointer()).on_click((_e, cx) => this.commit(cx)).child(this.busy ? "Committing…" : "Commit")));
  }
}
