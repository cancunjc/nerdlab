// NerdLab: the SVN panel, beside Files, Changes and Git. The tab row (sheet-tabs and
// nerds-tabs, vcs.js) offers it where the focused folder is, or holds, a Subversion working
// copy, and publishes where they are as shared `nerdlab.vcs`. Four views:
//
// - Changes: `svn status`, with a box per file to commit. A click shows its diff; ↺ reverts it
//   (asked first). New (?) files are added and missing (!) ones deleted when committed.
//   Under the list, the commit message and Commit; Update brings the repository's changes.
// - Log: the last 50 revisions (more on demand). A click shows its paths; a path, its diff.
// - Browse: the repository, folder by folder from the working copy's URL; a file shows its
//   text as it is in the repository (`svn cat`).
// - A diff or a file is shown over the view, with ← to go back.
//
// R refreshes; the palette has Update, Refresh, Log, Browse and Changes. It reads every 15 s while it is shown and
// nothing while hidden.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, Scrollbar } from "gpui-base";
import { readTextFile, theme, settings, props, shared, layout, nextCommand, checking, appHome } from "nerdlab";
import { writeFile, unlink } from "fs/promises";
import { svn, LONG, parseStatus, parseLog, parseList, parseInfo, when, join } from "./svn.js";

const SHOWN_EVERY = 15000;
const PAGE = 50;
const MOST_LINES = 4000;

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const hit = find(c, id); if (hit) return hit; }
  return null;
}
function shown() {
  const root = layout();
  return Boolean(find(root, "panel-body")?.active === "svn" && !find(root, "panel")?.hidden);
}
const base = (p) => p.replace(/\/+$/, "").split("/").pop();
const message = (e) => String(e?.message ?? e);

export default class SvnPanel extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.view = "changes";
    this.files = []; this.checked = new Set(); this.picked = false;
    this.log = []; this.open = null; // open: a revision whose paths show
    this.browse = null; // { url, entries }
    this.detail = null; // { title, lines, kind: "diff" | "text" }
    this.asking = null; // a path waiting for "Revert?"
    this.note = null; this.error = null; this.busy = null;
    this.input = TextareaState.new({ placeholder: "Commit message" });
    this.input.set_auto_grow(2, 8);
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("submit", (e, cx) => { if (e?.secondary) this.commit(cx); });
    if (checking()) return;
    cx.timer.every(SHOWN_EVERY, (cx) => { if (shown() && !this.busy) this.refresh(cx, true); });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "update") this.update(cx);
        else if (c === "refresh") this.refresh(cx);
        else if (c === "log") { this.view = "log"; this.refresh(cx); }
        else if (c === "browse" || c === "changes") { this.view = c; this.detail = null; this.refresh(cx); }
      }
    });
  }

  // The working copies the tab row found, and the one shown.
  where() {
    const vcs = shared("nerdlab.vcs") ?? {};
    const on = vcs.key ? vcs.key.slice(0, vcs.key.indexOf("|")) || null : null;
    const roots = vcs.svnRoot ? [vcs.svnRoot] : vcs.svnRoots ?? [];
    const root = roots.includes(this.chosen) ? this.chosen : roots[0] ?? null;
    return { root, roots, on };
  }

  run(label, task, cx) {
    if (this.busy) return;
    this.busy = label; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await task(); } catch (e) { this.error = message(e); }
      this.busy = null;
      cx.notify();
    });
  }

  refresh(cx, quiet = false) {
    const { root, on } = this.where();
    if (!root) return;
    const key = `${on ?? ""}|${root}`;
    if (key !== this.key) {
      this.key = key; this.files = []; this.checked = new Set(); this.picked = false;
      this.log = []; this.open = null; this.browse = null; this.detail = null; this.info = null; this.note = null;
    }
    const opts = { cwd: root, on };
    const task = async () => {
      if (!this.info) this.info = parseInfo(await svn(["info", "--xml"], opts));
      if (this.view === "changes") {
        const files = parseStatus(await svn(["status", "--xml"], opts));
        // New files start unchecked, the rest checked, until the person picks.
        if (!this.picked) this.checked = new Set(files.filter((f) => f.code !== "?").map((f) => f.path));
        else this.checked = new Set([...this.checked].filter((p) => files.some((f) => f.path === p)));
        this.files = files;
      } else if (this.view === "log" && (!this.log.length || !quiet)) {
        this.log = parseLog(await svn(["log", "--xml", "-v", "-l", String(PAGE), "-r", "HEAD:1"], { ...opts, timeout: LONG }));
      } else if (this.view === "browse" && !this.browse) {
        await this.list(this.info.url, opts);
      }
    };
    if (quiet) {
      if (this.busy) return;
      cx.spawn(async (cx) => { try { await task(); this.error = null; } catch (e) { this.error = message(e); } cx.notify(); });
    } else this.run("Reading…", task, cx);
  }

  async list(url, opts) {
    this.browse = { url, entries: parseList(await svn(["list", "--xml", url], { ...opts, timeout: LONG })) };
  }

  more(cx) {
    const { root, on } = this.where(), last = this.log.at(-1)?.revision;
    if (!root || !last || last <= 1) return;
    this.run("Reading…", async () => {
      const older = parseLog(await svn(["log", "--xml", "-v", "-l", String(PAGE), "-r", `${last - 1}:1`], { cwd: root, on, timeout: LONG }));
      this.log = [...this.log, ...older];
    }, cx);
  }

  showDiff(title, args, cx) {
    const { root, on } = this.where();
    this.run("Reading…", async () => {
      const text = await svn(["diff", ...args], { cwd: root, on, timeout: LONG });
      const lines = text.split(/\r?\n/);
      this.detail = { title, kind: "diff", lines: lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `… ${lines.length - MOST_LINES} more lines`] : lines };
      if (!text.trim()) this.detail.lines = ["No differences in text (a binary file or properties only)."];
    }, cx);
  }

  showFile(f, cx) {
    if (f.code === "?") return this.showText(`${f.path} (new, not in SVN yet)`, null, null, cx, f.path);
    this.showDiff(f.path, ["--", f.path], cx);
  }

  // A file as it is in the repository (url), or an unversioned one on disk (path).
  showText(title, _args, url, cx, path = null) {
    const { root, on } = this.where();
    this.run("Reading…", async () => {
      let text;
      if (url) text = await svn(["cat", url], { cwd: root, on, timeout: LONG });
      else text = (await readTextFile(`${root}/${path}`, { on }).catch(() => null)) ?? "Can't read it (not text, or over 1 MiB).";
      const lines = text.includes("\0") ? ["A binary file."] : text.split(/\r?\n/);
      this.detail = { title, kind: "text", lines: lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `… ${lines.length - MOST_LINES} more lines`] : lines };
    }, cx);
  }

  revert(path, cx) {
    const { root, on } = this.where();
    this.asking = null;
    this.run("Reverting…", async () => {
      await svn(["revert", "--depth", "infinity", "--", path], { cwd: root, on });
      this.note = `Reverted ${path}`;
      this.files = parseStatus(await svn(["status", "--xml"], { cwd: root, on }));
    }, cx);
  }

  update(cx) {
    const { root, on } = this.where();
    if (!root) return;
    this.run("Updating…", async () => {
      const out = await svn(["update"], { cwd: root, on, timeout: LONG });
      const conflicts = out.split(/\r?\n/).filter((l) => /^(C|\s?C|\s{2}C)\s/.test(l)).length;
      const rev = out.match(/(?:At|Updated to) revision (\d+)/i)?.[1];
      this.note = `${rev ? `Revision ${rev}` : "Updated"}${conflicts ? ` · ${conflicts} in conflict` : ""}`;
      this.info = null; this.log = []; this.browse = null;
      this.info = parseInfo(await svn(["info", "--xml"], { cwd: root, on }));
      this.files = parseStatus(await svn(["status", "--xml"], { cwd: root, on }));
    }, cx);
  }

  commit(cx) {
    const { root, on } = this.where(), text = this.input.value().trim();
    const files = this.files.filter((f) => this.checked.has(f.path));
    if (!root || !text || !files.length || this.busy) return;
    this.run("Committing…", async () => {
      const opts = { cwd: root, on };
      const add = files.filter((f) => f.code === "?").map((f) => f.path);
      const gone = files.filter((f) => f.code === "!").map((f) => f.path);
      if (add.length) await svn(["add", "--parents", "--", ...add], opts);
      if (gone.length) await svn(["delete", "--", ...gone], opts);
      let out;
      if (on) out = await svn(["commit", "-m", text, "--", ...files.map((f) => f.path)], { ...opts, timeout: LONG });
      else {
        // The message goes by file in UTF-8: a command line would pass through the code page.
        // In the app's home, the one folder a mod may write to.
        const tmp = `${appHome()}/nerdlab-svn-${Date.now()}.txt`;
        await writeFile(tmp, text);
        try { out = await svn(["commit", "-F", tmp, "--encoding", "utf-8", "--", ...files.map((f) => f.path)], { ...opts, timeout: LONG }); }
        finally { await unlink(tmp).catch(() => {}); }
      }
      const rev = out.match(/Committed revision (\d+)/i)?.[1];
      this.note = rev ? `Committed revision ${rev}` : "Committed";
      this.input.set_value("");
      this.picked = false; this.log = []; this.info = null;
      this.info = parseInfo(await svn(["info", "--xml"], opts));
      this.files = parseStatus(await svn(["status", "--xml"], opts));
      this.checked = new Set(this.files.filter((f) => f.code !== "?").map((f) => f.path));
    }, cx);
  }

  // ---- Drawing ----

  render(cx) {
    const t = theme(), bare = props()?.bare === true, mono = settings().font_family ?? "JetBrains Mono";
    const { root, roots } = this.where();
    const key = root ? `${this.where().on ?? ""}|${root}` : null;
    // Out of the draw first (cx.sleep(0), see nerdlab-git-diff): refresh() redraws.
    if (key && key !== this.key && key !== this.starting && !this.busy && !checking()) {
      this.starting = key;
      cx.spawn(async (cx) => { await cx.sleep(0); this.starting = null; this.refresh(cx); });
    }
    const tabButton = (id, label) => h_flex().id(`svn-view-${id}`).h(24).px(8).items_center().rounded(6).cursor_pointer()
      .text_size(12).when(this.view === id, (el) => el.bg(t.selected).text_color(t.foreground)).when(this.view !== id, (el) => el.text_color(t.muted))
      .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.view = id; this.detail = null; this.refresh(cx); }).child(label);
    const head = h_flex().h(bare ? 32 : 42).flex_none().px(12).gap(6).items_center().border_b(1).border_color(t.border)
      .child((bare ? div().font_medium().text_size(12.5) : div().font_semibold()).child("SVN"))
      .when(Boolean(this.info?.revision), (el) => el.child(div().text_size(11).text_color(t.dim).child(`r${this.info.revision}`)))
      .child(div().flex_1())
      .child(tabButton("changes", "Changes")).child(tabButton("log", "Log")).child(tabButton("browse", "Browse"))
      .child(this.button("svn-update", "Update", "svn update (bring the repository's changes)", t, (cx) => this.update(cx)));
    const pick = roots.length > 1 ? h_flex().flex_none().px(12).py(4).gap(4).flex_wrap().border_b(1).border_color(t.border)
      .children(roots.map((r, i) => h_flex().id(`svn-root-${i}`).h(22).px(7).items_center().rounded(5).cursor_pointer().text_size(11.5)
        .when(r === root, (el) => el.bg(t.selected).text_color(t.foreground)).when(r !== root, (el) => el.text_color(t.muted))
        .hover((s) => s.bg(t.hover)).tooltip(r).on_click((_e, cx) => { this.chosen = r; this.refresh(cx); }).child(base(r)))) : null;
    let body;
    if (!root) body = v_flex().p(14).gap(6).text_size(12).text_color(t.muted).child("No Subversion working copy in this folder.");
    else if (this.detail) body = this.renderDetail(t, mono);
    else if (this.view === "log") body = this.renderLog(t, mono);
    else if (this.view === "browse") body = this.renderBrowse(t, mono);
    else body = this.renderChanges(t, mono);
    const status = this.error ?? this.busy ?? this.note;
    return v_flex().id("svn-root").size_full().min_h(0).overflow_hidden().track_focus(this.handle)
      .text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => {
        if (e.key !== "r" || e.modifiers?.control || e.modifiers?.alt || e.modifiers?.platform) return;
        this.refresh(cx);
        cx.stop_propagation();
      })
      .child(head)
      .when(Boolean(pick), (el) => el.child(pick))
      .child(div().flex_1().min_h(0).relative().child(body))
      .when(Boolean(status), (el) => el.child(div().flex_none().px(12).py(4).border_t(1).border_color(t.border).text_size(11)
        .text_color(this.error ? t.ansi1 : this.busy ? t.muted : t.dim).child(status)));
  }

  button(id, label, tip, t, action, primary = false, enabled = true) {
    return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12)
      .when(primary && enabled, (el) => el.bg(t.accent).text_color(t.background))
      .when(!primary, (el) => el.text_color(enabled ? t.muted : t.dim))
      .when(primary && !enabled, (el) => el.bg(t.raised).text_color(t.dim))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => (primary ? s.opacity(0.88) : s.bg(t.hover).text_color(t.foreground))).on_click((_e, cx) => action(cx)))
      .tooltip(tip).child(label);
  }

  codeColor(t, code) {
    return { M: t.ansi4 ?? t.accent, A: t.ansi2, D: t.ansi1, "?": t.dim, "!": t.ansi3, C: t.ansi1, R: t.ansi5 ?? t.accent, "~": t.ansi3 }[code] ?? t.muted;
  }

  renderChanges(t, mono) {
    const files = this.files;
    const all = files.length > 0 && files.every((f) => this.checked.has(f.path));
    const box = (on) => div().size(13).flex_none().rounded(3).border_1().border_color(on ? t.accent : t.border).when(on, (el) => el.bg(t.accent))
      .flex().items_center().justify_center().child(on ? div().text_size(9).text_color(t.background).child("✓") : div());
    const toggle = (path) => (_e, cx) => {
      cx.stop_propagation();
      this.picked = true;
      this.checked.has(path) ? this.checked.delete(path) : this.checked.add(path);
      cx.notify();
    };
    const row = (f, i) => {
      const asking = this.asking === f.path, revertable = f.code !== "?";
      return h_flex().id(`svn-f-${i}`).flex_none().h(26).px(12).gap(8).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.showFile(f, cx))
        .child(div().id(`svn-c-${i}`).on_click(toggle(f.path)).child(box(this.checked.has(f.path))))
        .child(div().w(12).flex_none().font_family(mono).text_size(11.5).font_bold().text_color(this.codeColor(t, f.code)).child(f.code))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(f.path))
        .when(asking, (el) => el
          .child(this.button(`svn-yes-${i}`, "Revert", "Its changes are lost", t, (cx) => this.revert(f.path, cx), true))
          .child(this.button(`svn-no-${i}`, "Cancel", "Keep it", t, (cx) => { this.asking = null; cx.notify(); })))
        .when(!asking && revertable, (el) => el.child(div().id(`svn-rv-${i}`).flex_none().px(4).rounded(4).text_color(t.dim)
          .hover((s) => s.bg(t.raised).text_color(t.ansi1)).tooltip("Revert…")
          .on_click((_e, cx) => { cx.stop_propagation(); this.asking = f.path; cx.notify(); }).child("↺")));
    };
    const canCommit = this.checked.size > 0 && this.input.value().trim().length > 0 && !this.busy;
    return v_flex().size_full().min_h(0)
      .child(h_flex().flex_none().h(28).px(12).gap(8).items_center().text_size(11.5).text_color(t.muted)
        .when(files.length > 0, (el) => el.child(div().id("svn-all").on_click((_e, cx) => {
          this.picked = true;
          this.checked = all ? new Set() : new Set(files.map((f) => f.path));
          cx.notify();
        }).child(box(all))))
        .child(div().flex_1().child(files.length ? `${files.length} changed · ${this.checked.size} to commit` : this.busy ? "" : "Nothing changed")))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("svn-files").size_full().overflow_y_scroll().children(files.map(row)))
        .child(Scrollbar.vertical("svn-files").absolute().inset_0()))
      .child(v_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .child(div().px(8).py(4).rounded(6).border_1().border_color(t.border).bg(t.background)
          .child(Textarea.new(this.input).w_full().text_size(12).text_color(t.foreground)))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().text_size(11).text_color(t.dim).child("Ctrl+Enter commits · new files (?) are added"))
          .child(this.button("svn-commit", "Commit", "svn commit the checked files", t, (cx) => this.commit(cx), true, canCommit))));
  }

  renderLog(t, mono) {
    const entry = (e, i) => {
      const open = this.open === e.revision;
      return v_flex().id(`svn-l-${i}`).flex_none().px(12).py(6).gap(2).border_b(1).border_color(t.border).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.open = open ? null : e.revision; cx.notify(); })
        .child(h_flex().gap(8).items_center().text_size(11.5)
          .child(div().flex_none().font_family(mono).text_color(t.accent).child(`r${e.revision}`))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(e.author))
          .child(div().flex_none().text_color(t.dim).child(when(e.date))))
        .child(div().text_size(12.5).when(!open, (el) => el.truncate()).child(e.msg || "(no message)"))
        .when(open, (el) => el.children(e.paths.map((p, j) => h_flex().id(`svn-lp-${i}-${j}`).gap(8).pl(4).h(22).items_center().rounded(4)
          .hover((s) => s.bg(t.raised))
          .on_click((_ev, cx) => {
            cx.stop_propagation();
            if (p.kind === "dir" || !this.info?.root) return;
            this.showDiff(`r${e.revision} ${p.path}`, ["-c", String(e.revision), join(this.info.root, p.path.slice(1))], cx);
          })
          .child(div().w(12).flex_none().font_family(mono).text_size(11).font_bold().text_color(this.codeColor(t, p.action)).child(p.action))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(p.kind === "dir" ? t.muted : t.foreground).child(p.path)))));
    };
    const last = this.log.at(-1)?.revision;
    return div().size_full().relative()
      .child(v_flex().id("svn-log").size_full().overflow_y_scroll()
        .children(this.log.map(entry))
        .when(Boolean(last && last > 1), (el) => el.child(h_flex().p(10).justify_center()
          .child(this.button("svn-more", "More", "Older revisions", t, (cx) => this.more(cx))))))
      .child(Scrollbar.vertical("svn-log").absolute().inset_0());
  }

  renderBrowse(t, mono) {
    const b = this.browse, top = this.info?.root;
    if (!b) return div();
    const { root, on } = this.where();
    const go = (url) => (_e, cx) => this.run("Reading…", () => this.list(url, { cwd: root, on }), cx);
    const rel = top && b.url.startsWith(top) ? b.url.slice(top.length) : b.url;
    const crumbs = [["/", top ?? b.url], ...decodeURIComponent(rel).split("/").filter(Boolean).map((part, i, all) => [part, join(top, all.slice(0, i + 1).join("/"))])];
    return v_flex().size_full().min_h(0)
      .child(h_flex().flex_none().px(12).py(5).gap(2).flex_wrap().items_center().border_b(1).border_color(t.border).text_size(11.5)
        .children(crumbs.map(([name, url], i) => h_flex().id(`svn-crumb-${i}`).px(4).rounded(4).cursor_pointer().text_color(i === crumbs.length - 1 ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover)).on_click(go(url)).child(i ? `${name} /` : name))))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("svn-browse").size_full().overflow_y_scroll()
          .children(b.entries.map((e, i) => h_flex().id(`svn-b-${i}`).flex_none().h(26).px(12).gap(8).items_center().cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_click(e.kind === "dir" ? go(join(b.url, e.name)) : (_ev, cx) => {
              if (e.size > 1024 * 1024) { this.error = `${e.name} is ${Math.round(e.size / 1024)} KB: too big to show.`; cx.notify(); return; }
              this.showText(e.name, null, join(b.url, e.name), cx);
            })
            .child(svg(e.kind === "dir" ? "mods/files/folder.svg" : "mods/files/file.svg").size(14).flex_none().text_color(e.kind === "dir" ? t.accent : t.muted))
            .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(e.name))
            .child(div().flex_none().font_family(mono).text_size(10.5).text_color(t.dim).child(e.revision ? `r${e.revision}` : ""))))
          .when(!b.entries.length, (el) => el.child(div().p(14).text_size(12).text_color(t.dim).child("Empty folder."))))
        .child(Scrollbar.vertical("svn-browse").absolute().inset_0()));
  }

  renderDetail(t, mono) {
    const d = this.detail;
    const color = (line) => d.kind !== "diff" ? t.foreground
      : line.startsWith("+++") || line.startsWith("---") || line.startsWith("Index:") || line.startsWith("====") ? t.dim
      : line.startsWith("@@") ? t.accent : line.startsWith("+") ? t.ansi2 : line.startsWith("-") ? t.ansi1 : t.foreground;
    return v_flex().size_full().min_h(0)
      .child(h_flex().flex_none().h(28).px(8).gap(6).items_center().border_b(1).border_color(t.border)
        .child(h_flex().id("svn-back").px(6).h(22).items_center().rounded(5).cursor_pointer().text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Back").on_click((_e, cx) => { this.detail = null; cx.notify(); }).child("←"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).child(d.title)))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("svn-detail").size_full().overflow_scroll().px(10).py(6).font_family(mono).text_size(11.5)
          .children(d.lines.map((line, i) => div().id(`svn-d-${i}`).flex_none().whitespace_nowrap().text_color(color(line)).child(line || " "))))
        .child(Scrollbar.vertical("svn-detail").absolute().inset_0()));
  }
}
