// HerdrProMax: Herdr's Changes panel plus a decision per file (idea from
// MahzzTerm): accept it (git add) or revert it to the last commit, so you
// can go through what an agent changed file by file. upstream.js is an exact
// copy of defaults/mods/changes/main.js; copy it again after each upstream
// merge (promax/README.md). Everything ProMax adds lives in this file.
//
// - Hover a file (or open it) for ✓ Accept and ↺ Revert. Accept all stages
//   everything. Accepted files (staged, nothing changed since) show ✓.
// - Revert asks first. A tracked file goes back to HEAD; a new file goes to
//   the Recycle Bin (deleted, on another machine or with WSL).
// - Commit works as in Herdr's panel.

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

const SELF = "promax-changes";
const CHANGED = "promax-changes.changed"; // bumped after a revert, so the panel looks again
// Paths go to git literally: no globs, no magic.
const literal = (path) => `:(literal)${path}`;
const message = (e) => String(e?.message ?? e).trim();
const local = (on) => !on && window()?.platform === "windows" && !settings()?.wsl;
const q = (s) => "'" + String(s).replace(/['‘’‚‛]/g, "$&$&") + "'";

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
    this.ask = props()?.promax === "revert" ? props() : null; // this copy is the Revert dialog
    if (this.ask) { this.handle = cx.focus_handle(); this.handle.focus(); return; }
    this.accepted = new Set();
    this.seenChange = shared(CHANGED) ?? 0;
    super.init(p, cx);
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
  askRevert(file, cx) {
    cx.stop_propagation();
    if (!this.root || this.busy) return;
    openOverlay({ mod: SELF, kind: "dialog", width: 440, props: { promax: "revert", root: this.root, on: this.on ?? null, file, hasHead: Boolean(this.hasHead) } });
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
          .on_click((_e, cx) => this.acceptAll(cx)).child(svg("mods/workspace-chrome/check.svg").size(12)).child("Accept all"))))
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
            .child(icon(`pc-revert-${f.path}`, `mods/${SELF}/undo.svg`, "Revert…", t.ansi1, (cx) => this.askRevert(f, cx))))
          .when(!tools && f.add > 0, (e) => e.child(div().text_size(11).text_color(t.ansi2).child(`+${f.add}`))).when(!tools && f.del > 0, (e) => e.child(div().text_size(11).text_color(t.ansi1).child(`−${f.del}`)));
      })).when(!this.files.length, (e) => e.child(div().p(8).text_color(t.dim).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder")))))
        .child(Scrollbar.vertical("changes-list").absolute().inset_0()))
      .when(this.limited, el => el.child(div().px(12).py(4).text_size(11).text_color(t.dim).child("Showing the first 1,000 changed files")))
      .child(div().flex_1().min_h(0).relative().font_family(settings().font_family ?? "JetBrains Mono").text_size(size)
        .child(div().id("changes-diff-x").size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(Math.max(300, this.longest * charWidth(size) + this.gutter(size) + 20)).h_full().child(v_virtual_list("changes-diff", this.rows.length, rowHeight(size), (i) => String(i),
            (range) => this.rows.slice(range.start, range.end).map((row) => this.diffRow(row, t, size))).size_full())))
        .child(Scrollbar.vertical("changes-diff").viewport_from_layout().absolute().inset_0())
        .when(!this.open && this.files.length > 0, (e) => e.child(div().absolute().top(6).px(12).text_size(11).text_color(t.dim).child("Select a file to view its changes"))))
      .when(Boolean(this.note), (e) => e.child(div().px(10).pb(8).text_size(11).text_color(t.ansi1).child(this.note)))
      .child(h_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .child(div().id("commit-message").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1().border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
        .child(div().id("commit").h(32).px(14).flex().items_center().rounded(8).bg(enabled ? t.solid : t.raised).text_color(enabled ? t.solid_foreground : t.dim).text_size(12).when(enabled, (e) => e.cursor_pointer()).on_click((_e, cx) => this.commit(cx)).child(this.busy ? "Committing…" : "Commit")));
  }
}
