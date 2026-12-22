// NerdLab: Fork conversation (idea from herdr-revive; written anew). Opens a
// copy of a Claude Code conversation in another tab (`claude --resume <session>
// --fork-session`), so another path can be tried and the original stays as it is.
// The copy can get its own git worktree: two agents editing one folder overwrite
// each other. Dialog from the desk's and the pane's right-click menus,
// props { terminal }.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, spaces, panes, terminals, exec, appHome, knownAgents, shared, window, checking } from "nerdlab";
import { sessionOf, labelOf } from "./session.js";
import { inAccount } from "./argv.js";

// The command of the copy: the person's Claude launcher, in the conversation's account.
export function forkArgv(run, session, account, chosen, home, windows) {
  const argv = [...(run?.length ? run : ["claude"]), "--resume", session, "--fork-session"];
  if (account === chosen) return argv;
  const slash = windows ? "\\" : "/";
  return inAccount(argv, account ? [home, "claude-accounts", account].join(slash) : null, windows);
}

export default class Fork extends View {
  init(_props, cx) {
    this.address = String(props()?.terminal ?? "");
    this.error = "";
    this.found = undefined; // undefined: looking; null: none
    this.git = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.branch = InputState.new({ value: "", placeholder: "branch name" });
    this.branch.on("submit", (_e, cx) => this.go(true, cx));
    this.branch.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.branch.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) { this.found = null; return; }
    cx.spawn(async (cx) => {
      try {
        const term = terminals().find((t) => t.address === this.address);
        const found = await sessionOf(term);
        if (found?.cwd) {
          const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: found.cwd });
          this.git = top.code === 0;
          this.branch.set_value(`fork-${found.session.slice(0, 8)}`);
        }
        this.account = labelOf(term, "nerdlab.account") || null;
        this.found = found;
      } catch (e) { this.found = null; this.error = String(e?.message ?? e); }
      cx.notify();
    });
  }

  close() { closeOverlay(props().overlay); }

  go(worktree, cx) {
    const found = this.found;
    if (!found || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const launcher = (await knownAgents().catch(() => [])).find((a) => a.key === "claude")?.run;
        const argv = forkArgv(launcher, found.session, this.account, shared("nerdlab.claude.accounts")?.active ?? null,
          appHome(), window()?.platform === "windows");
        if (worktree) {
          const branch = this.branch.value().trim();
          if (!branch) throw new Error("Type a branch name.");
          this.close();
          // The worktree dialog creates it (copy list and setup steps included) and opens it with the copy.
          openOverlay({ mod: "nerdlab-worktree", kind: "dialog", width: 440, height: 260,
            props: { folder: found.cwd, action: "new", branch, argv } });
          return;
        }
        const pane = panes().find((p) => p.terminal === this.address);
        const space = spaces().find((s) => s.tabs?.some((t) => t.id === pane?.tab)) ?? spaces().find((s) => s.active);
        run("tab.new", { space: space?.id, name: "fork", folder: found.cwd, argv });
        this.close();
      } catch (e) { this.error = String(e?.message ?? e); this.busy = false; cx.notify(); }
    });
  }

  button(t, id, text, primary, action) {
    return h_flex().id(id).h(28).px(11).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
      .bg(primary ? t.accent : t.raised).text_color(primary ? t.accent_foreground : t.foreground).hover((s) => s.opacity(0.88))
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
  }

  render() {
    const t = theme(), found = this.found;
    const body = v_flex().id("nerdlab-fork").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.close();
        else if (e.key === "enter" && !this.typing) this.go(false, cx);
        else return;
        cx.stop_propagation();
      })
      .size_full().p(16).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(div().font_semibold().child("Fork conversation"));
    if (found === undefined) return body.child(div().text_color(t.muted).child("Looking for the conversation…"));
    if (!found) return body.child(div().text_color(t.muted).child(this.error || "This terminal has no Claude Code conversation to fork. Only local Claude Code agents can be forked."));
    return body
      .child(div().text_color(t.muted).whitespace_normal().child("A copy opens with everything said so far. The original keeps running as it is."))
      .when(this.git, (el) => el
        .child(div().text_size(12).text_color(t.dim).whitespace_normal().child("Own worktree (recommended): the copy edits its own checkout, starting from the last commit. Uncommitted changes don't go with it."))
        .child(h_flex().gap(8).items_center()
          .child(Input.new(this.branch).flex_1().h(28).px(9).items_center().rounded(6).border(1).border_color(this.typing ? t.accent : t.input).bg(t.background).text_color(t.foreground))
          .child(this.button(t, "fork-worktree", "Fork in a worktree", true, (cx) => this.go(true, cx)))))
      .child(div().text_size(12).text_color(t.blocked).whitespace_normal().child("Same folder: both copies can edit the same files and overwrite each other."))
      .child(h_flex().gap(8).child(this.button(t, "fork-here", "Fork in the same folder", !this.git, (cx) => this.go(false, cx))))
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(h_flex().justify_end().text_size(11).text_color(t.dim).child("esc cancel"));
  }
}
