// NerdLab: Merge worktree. The
// other half of Herdr's New worktree: when an agent is done in a worktree,
// this commits what it left, merges its branch into the branch the main
// checkout is on, closes the worktree's spaces, removes the checkout and
// deletes the merged branch. On a conflict nothing is merged (the merge is
// aborted) and the worktree stays as it was, with its changes committed.
//
// Opens as a dialog: from the space menu of a worktree space (props
// { space }), or from the palette (the shown space).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, panes, terminals, exec, notify, window } from "nerdlab";
import { teardownWorktree } from "./worktree-setup.js";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s, all = panes()) {
  if (!s) return null;
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return all.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || null;
}
const slash = (p) => (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const inside = (p, dir) => { const [a, b] = [slash(p).toLowerCase(), slash(dir).toLowerCase()]; return a === b || a.startsWith(b + "/"); };

async function git(cwd, args, on, timeout) {
  const r = await exec("git", args, { cwd, on, ...(timeout === undefined ? {} : { timeout }) });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr || r.stdout || "").trim() };
}
async function must(cwd, args, on, timeout) {
  const r = await git(cwd, args, on, timeout);
  if (!r.ok) throw new Error(r.err || `git ${args[0]} failed.`);
  return r.out;
}

export default class Merge extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.space = spaces().find((s) => s.id === p.space) ?? spaces().find((s) => s.active);
    this.on = this.space?.machine ?? null;
    this.info = undefined; // undefined: looking; null: not a worktree (see this.error)
    this.error = "";
    this.busy = false;
    this.input = InputState.new({ placeholder: "Commit message for what's not committed yet" });
    this.input.on("submit", (_e, cx) => this.go(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try { this.info = await this.read(); }
      catch (e) { this.info = null; this.error = String(e?.message ?? e); }
      cx.notify();
      this.handle.focus();
      if (this.info?.dirty) cx.timer.after(100, () => this.input.focus());
    });
  }

  // The worktree, its branch, the main checkout and the branch it's on.
  async read() {
    const folder = place(this.space);
    if (!folder) throw new Error("This space has no folder.");
    const on = this.on;
    const top = await git(folder, ["rev-parse", "--show-toplevel"], on);
    if (!top.ok) throw new Error("This space is not in a git repository.");
    const common = await must(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on);
    const main = common.endsWith("/.git") ? common.slice(0, -5) : common;
    if (slash(main) === slash(top.out)) throw new Error("This is the repository's main checkout, not a worktree.");
    const branch = await must(top.out, ["branch", "--show-current"], on);
    if (!branch) throw new Error("The worktree isn't on a branch (detached HEAD).");
    const target = await must(main, ["branch", "--show-current"], on);
    if (!target) throw new Error("The main checkout isn't on a branch (detached HEAD).");
    if (target === branch) throw new Error(`The main checkout is on ${branch} too.`);
    const dirty = (await must(top.out, ["--no-optional-locks", "status", "--porcelain"], on)).split("\n").filter(Boolean).length;
    const ahead = Number(await must(main, ["rev-list", "--count", `${target}..${branch}`], on)) || 0;
    return { top: top.out, main, branch, target, dirty, ahead, name: slash(main).split("/").pop() };
  }

  close() { closeOverlay(props().overlay); }

  go(cx) {
    if (this.busy || !this.info) return;
    this.busy = true; this.error = "";
    run("overlay.busy", { id: props().overlay });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.merge(cx);
        this.close();
      } catch (e) { this.error = String(e?.message ?? e); }
      this.busy = false;
      run("overlay.busy", { id: props().overlay, busy: false });
      cx.notify();
    });
  }

  async merge(cx) {
    const { top, main, branch, target } = this.info, on = this.on;
    // 1. What the agent left uncommitted becomes a commit on its branch.
    if ((await must(top, ["--no-optional-locks", "status", "--porcelain"], on)) !== "") {
      await must(top, ["add", "-A"], on);
      await must(top, ["commit", "-m", this.input.value().trim() || `Work from ${branch}`], on, 120_000);
    }
    // 2. The branch goes into the main checkout's branch; a conflict changes nothing.
    const merged = await git(main, ["merge", "--no-edit", branch], on, 600_000);
    if (!merged.ok) {
      if ((await git(main, ["rev-parse", "-q", "--verify", "MERGE_HEAD"], on)).ok) {
        await git(main, ["merge", "--abort"], on);
        throw new Error(`${branch} conflicts with ${target}: nothing was merged. The worktree's changes are committed on ${branch}; resolve it there (git merge ${target}) and try again.`);
      }
      throw new Error(merged.err || "git merge failed.");
    }
    // 2b. NerdLab: the repository's before_remove steps run while the worktree still exists.
    this.progress = "Running before_remove…";
    cx.notify?.();
    try {
      await teardownWorktree(exec, {
        main, worktree: top, on: on ?? null, platform: window()?.platform, phase: "before_remove",
        onStep: (s) => { this.progress = s.label; cx.notify?.(); },
      });
    } catch (error) {
      throw new Error(`Merged ${branch} into ${target}, but before_remove failed and the worktree was kept: ${String(error?.message ?? error)}`);
    }
    // 3. The worktree's spaces close (Windows won't delete a folder a shell is in).
    const closing = spaces().filter((s) => (s.machine ?? null) === on && inside(place(s) ?? "", top));
    const tabs = new Set(closing.flatMap((s) => s.tabs.map((tab) => tab.id)));
    const addresses = new Set(panes().filter((p) => p.terminal && tabs.has(p.tab)).map((p) => p.terminal));
    for (const s of closing) run("space.close", { id: s.id, confirmed: true });
    const deadline = Date.now() + 10_000;
    while (terminals().some((t) => t.state === "live" && addresses.has(t.address)) && Date.now() < deadline) await cx.sleep(50);
    const home = spaces().find((s) => (s.machine ?? null) === on && slash(place(s)) === slash(main));
    if (home) run("space.select", { id: home.id });
    // 4. The checkout and the merged branch go.
    let left = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const removed = await git(main, ["worktree", "remove", top], on, 600_000);
      if (removed.ok) { left = ""; break; }
      left = removed.err;
      await cx.sleep(600);
    }
    if (!left) await git(main, ["branch", "-d", branch], on);
    if (!left) {
      // NerdLab: after_remove runs in the main checkout once the worktree is gone.
      try {
        await teardownWorktree(exec, {
          main, worktree: top, on: on ?? null, platform: window()?.platform, phase: "after_remove",
          onStep: (s) => { this.progress = s.label; cx.notify?.(); },
        });
      } catch (error) {
        notify({ title: `Merged ${branch} into ${target}`, body: `after_remove failed: ${String(error?.message ?? error)}`, level: "warning" });
        this.progress = undefined;
        return;
      }
    }
    this.progress = undefined;
    notify({ title: `Merged ${branch} into ${target}`, body: left ? `The worktree folder stayed: ${left}` : "The worktree and its branch were removed.", level: left ? "warning" : "success" });
  }

  render() {
    const t = theme(), i = this.info;
    const detail = i === undefined ? "…" : i === null ? "" :
      `Merges ${i.branch} into ${i.target} in ${i.name}, then closes the worktree's spaces and removes its folder and branch.`;
    const counts = i ? [i.ahead ? `${i.ahead} commit${i.ahead === 1 ? "" : "s"} to merge` : "", i.dirty ? `${i.dirty} uncommitted file${i.dirty === 1 ? "" : "s"} (committed first)` : ""].filter(Boolean).join(" · ") : "";
    return v_flex().id("nerdlab-merge").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.close();
        else if (e.key === "enter" && !this.typing) this.go(cx);
        else return;
        cx.stop_propagation();
      })
      .size_full().p(16).gap(10).bg(t.popover).text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child(i ? `Merge worktree ${i.branch}?` : "Merge worktree"))
      .when(Boolean(detail), (el) => el.child(div().text_color(t.muted).child(detail)))
      .when(Boolean(counts), (el) => el.child(div().text_size(12).text_color(t.dim).child(counts)))
      .when(Boolean(i && !i.ahead && !i.dirty), (el) => el.child(div().text_size(12).text_color(t.dim).child("Nothing new on this branch: only the cleanup happens.")))
      .when(Boolean(i?.dirty), (el) => el.child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1)
        .border_color(this.typing ? t.accent : t.input).bg(t.background).text_color(t.foreground)))
      .when(Boolean(this.busy && this.progress), (el) => el.child(div().text_size(12).text_color(t.muted).child(this.progress)))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).gap(6)
        .when(this.busy, (el) => el.child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
        .child(this.busy ? "merging…" : i ? "↵ merge · esc cancel" : "esc close"));
  }
}
