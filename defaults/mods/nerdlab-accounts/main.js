// NerdLab: several Claude Code accounts (idea from Orca, stablyai/orca, MIT; written
// anew). Each account is a folder with its own sign-in (sync.js). The chosen one goes to
// every new terminal of this computer (src/nerdlab/accounts.rs): Claude agents started
// from then on use it, and the ones running keep theirs. "System default" is ~/.claude.
//
// Kept in the mods' shared storage ("nerdlab.claude.accounts": { active, list: [{ id, name }] }).
// Copies: the size-0 block in the layout (no overlay) keeps the chosen account's settings
// in step with ~/.claude; the dialog (palette: Claude accounts, or the Usage panel).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, checking, knownAgents, notify, run, shared, setShared, terminals, window } from "nerdlab";
import { folderOf, sync, who } from "./sync.js";
import { inAccount } from "./argv.js";

const KEY = "nerdlab.claude.accounts";
const SYNC_MS = 5 * 60e3;

const load = () => {
  const v = shared(KEY);
  return { active: v?.active ?? null, list: Array.isArray(v?.list) ? v.list : [] };
};
const why = (e) => String(e?.message ?? e).split(/\r?\n/)[0].slice(0, 200);

// A folder name for it: "Work (GA)" -> "work-ga".
const idOf = (name) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

export default class Accounts extends View {
  init(_props, cx) {
    this.dialog = Boolean(props()?.overlay);
    if (checking()) { this.people = {}; if (this.dialog) this.setup(cx); return; }
    if (!this.dialog) {
      const follow = () => { const { active } = load(); if (active) sync(active).catch(() => {}); };
      follow();
      cx.timer.every(SYNC_MS, follow);
      return;
    }
    this.setup(cx);
    this.look(cx);
    // Signing in happens in a terminal: notice it.
    cx.timer.every(3000, (cx) => this.look(cx));
  }

  setup(cx) {
    this.people = {};
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.name = InputState.new({ placeholder: "Name, e.g. Work" });
    this.name.on("submit", (_e, cx) => this.add(cx));
  }

  async look(cx) {
    const ids = [null, ...load().list.map((a) => a.id)];
    const found = await Promise.all(ids.map((id) => who(id).catch(() => null)));
    this.people = Object.fromEntries(ids.map((id, i) => [id ?? "", found[i]]));
    cx.notify();
  }

  close() { if (props()?.overlay) closeOverlay(props().overlay); }

  async attempt(cx, work) {
    if (this.busy) return;
    this.busy = true; this.error = null; cx.notify();
    try { await work(); } catch (e) { this.error = why(e); }
    this.busy = false;
    cx.notify();
  }

  add(cx) {
    return this.attempt(cx, async () => {
      const name = this.name.value().trim(), id = idOf(name);
      if (!id) throw new Error("Give the account a name.");
      if (load().list.some((a) => a.id === id)) throw new Error("There's already an account with that name.");
      await sync(id);
      const now = load();
      setShared(KEY, { ...now, list: [...now.list, { id, name }] });
      this.name.set_value("");
      if (!(await who(id)).signedIn) await this.signIn({ id, name });
    });
  }

  async signIn(account) {
    const launcher = (await knownAgents().catch(() => [])).find((a) => a.key === "claude");
    if (launcher && !launcher.installed) throw new Error("Claude Code isn't installed.");
    const argv = inAccount(launcher?.run?.length ? launcher.run : ["claude"], folderOf(account.id), window()?.platform === "windows");
    run("tab.new", { name: `Sign in: ${account.name}`, argv });
    this.close();
  }

  choose(id, cx) {
    return this.attempt(cx, async () => {
      if (id) await sync(id);
      setShared(KEY, { ...load(), active: id });
      const name = id ? load().list.find((a) => a.id === id)?.name : "System default";
      notify({ title: `Claude account: ${name}`, body: "For Claude agents and terminals opened from now on.", timeout: 4000 });
    });
  }

  // Only leaves the list: its folder, with its sign-in, stays (and has links into ~/.claude).
  remove(account, cx) {
    if (this.removing !== account.id) { this.removing = account.id; cx.notify(); return; }
    const now = load();
    setShared(KEY, { active: now.active === account.id ? null : now.active, list: now.list.filter((a) => a.id !== account.id) });
    this.removing = null;
    cx.notify();
  }

  button(t, id, label, primary, action, tip) {
    return div().id(id).flex_none().h(26).px(10).flex().items_center().rounded(6).cursor_pointer().text_size(11.5)
      .when(primary, (el) => el.bg(t.accent).text_color(t.accent_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => action(cx)).child(label);
  }

  row(t, account, active) {
    const id = account?.id ?? null, key = id ?? "default", person = this.people[id ?? ""];
    const running = terminals().filter((x) => x.state === "live" && !x.address.includes("/") && (x.labels?.["nerdlab.account"] ?? null) === id
      && `${x.program?.key ?? ""}`.includes("claude")).length;
    const state = !person ? "…" : person.signedIn ? person.email ?? "Signed in" : "Not signed in";
    return h_flex().id(`acct-${key}`).flex_none().gap(8).items_center().p(10).rounded(8).bg(t.raised)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(13).font_medium().child(account?.name ?? "System default"))
        .child(div().truncate().text_size(11.5).text_color(person && !person.signedIn ? t.blocked : t.muted)
          .child([state, id ? null : "~/.claude", running ? `${running} running` : null].filter(Boolean).join(" · "))))
      .when(Boolean(id) && person && !person.signedIn, (el) => el.child(this.button(t, `acct-in-${key}`, "Sign in", false,
        (cx) => this.attempt(cx, () => this.signIn(account)), "Opens Claude Code in this account")))
      .when(Boolean(id), (el) => el.child(this.button(t, `acct-rm-${key}`, this.removing === id ? "Remove from the list?" : "Remove", false,
        (cx) => this.remove(account, cx), `Its folder stays: ${folderOf(id)}`)))
      .child(active === id ? div().flex_none().h(26).px(10).flex().items_center().text_size(11.5).text_color(t.accent).child("In use")
        : this.button(t, `acct-use-${key}`, "Use", true, (cx) => this.choose(id, cx), "For Claude agents opened from now on"));
  }

  render() {
    if (!this.dialog) return div().id("nerdlab-accounts-sync").size(0);
    const t = theme(), { active, list } = load();
    return v_flex().id("nerdlab-accounts").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(v_flex().flex_none().gap(2)
        .child(div().font_semibold().text_size(14).child("Claude accounts"))
        .child(div().text_size(11.5).text_color(t.dim).child("New Claude agents and terminals on this computer use the chosen account. The ones already open keep theirs.")))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("acct-list").size_full().overflow_y_scroll().gap(8)
          .child(this.row(t, null, active))
          .children(list.map((a) => this.row(t, a, active))))
        .child(Scrollbar.vertical("acct-list").absolute().inset_0()))
      .when(Boolean(this.error), (el) => el.child(div().flex_none().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).child(Input.new(this.name).h(30).px(9).items_center().rounded(6).border(1).border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
        .child(this.button(t, "acct-add", this.busy ? "Working…" : "Add account", true, (cx) => this.add(cx))))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(11).text_color(t.dim)
          .child("Each account signs in on its own. Settings, CLAUDE.md and MCP servers are copied from ~/.claude; skills, plugins and session history are shared."))
        .child(this.button(t, "acct-close", "Close", false, () => this.close())));
  }
}
