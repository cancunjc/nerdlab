// NERDLAB: right-click menu for one agent desk (in the office or in the Agents list).
// Name, character, sleep, resources, focus, pin and copy terminal id, all for
// that agent only. The character is stored per pane in nerds-cast.json (cutout.js);
// the name in nerds-names.json, the same file nerds-pane uses.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, terminals, theme, shared, setShared, props, closeOverlay, openOverlay, run, appHome, readTextFile, writeTextFile } from "nerdlab";
import { CAST_IDS, castIdOf, pickCast } from "./cutout.js";
import { duckMood, speciesOf } from "./duck.js";

const SLEEP_REQUEST = "nerdlab.sleep.request";
const SLEEP_WAKE = "nerdlab.sleep.wake";
const NAMES_FILE = () => `${appHome()}/nerds-names.json`;
// NERDLAB: a style may name its characters (style.json "names"): the picker's tooltip says who they are, else the id.
const petLabel = (id) => {
  const pet = shared("nerds.style")?.names?.[id];
  return typeof pet?.name === "string" ? (pet.trait ? `${pet.name}: ${pet.trait}` : pet.name) : id.charAt(0).toUpperCase() + id.slice(1);
};

const statusWord = (s) => (s === "blocked" ? "needs you" : s === "working" ? "working" : s === "done" ? "done" : s === "idle" ? "idle" : String(s ?? ""));
const sleptWord = (ms) => {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
};
const freedWord = (bytes) => {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
};

export default class AgentMenu extends View {
  init(_props, cx) {
    this.address = String(props()?.address ?? "");
    this.sleepId = props()?.sleepId ? String(props().sleepId) : null;
    this.view = "main";
    this.editing = false;
    this.nameInput = InputState.new({ placeholder: "Agent name" });
    this.nameInput.on("submit", (_e, cx) => { cx.stop_propagation?.(); this.commitName(cx); });
  }

  close() { closeOverlay(props().overlay); }
  agent() { return agents().find((a) => a.address === this.address) ?? null; }
  sleepRecord() {
    const records = shared("nerdlab.sleep.records");
    return Array.isArray(records) ? records.find((r) => r.id === this.sleepId) ?? null : null;
  }
  wake() {
    const id = this.sleepId;
    this.close();
    setShared(SLEEP_WAKE, { ids: [id], at: Date.now() });
    run("nerdlab-sleep.wakeRequested");
  }
  paneKey(a) { return String(a?.pane ?? a?.address ?? this.address); }

  currentName(a) {
    const names = shared("nerds.names") ?? {};
    return names[this.paneKey(a)]?.name ?? a?.pane_name ?? a?.title ?? a?.program?.name ?? a?.address ?? "";
  }

  beginName(a, cx) {
    this.nameInput.set_value(this.currentName(a));
    this.editing = true;
    cx.notify();
    cx.timer.after(40, () => this.nameInput.focus());
  }

  commitName(cx) {
    const a = this.agent();
    if (!a) { this.editing = false; cx.notify(); return; }
    const pane = this.paneKey(a);
    const v = this.nameInput.value().trim().slice(0, 40);
    const names = { ...(shared("nerds.names") ?? {}) };
    const mine = { ...(names[pane] ?? {}) };
    if (v) mine.name = v; else delete mine.name;
    if (Object.keys(mine).length) names[pane] = mine; else delete names[pane];
    setShared("nerds.names", names);
    const text = JSON.stringify(names, null, 2);
    cx.spawn(async () => {
      const raw = await readTextFile(NAMES_FILE()).catch(() => null);
      await writeTextFile(NAMES_FILE(), text, raw).catch(() => {});
    });
    this.editing = false;
    cx.notify();
  }

  sleep(a) {
    this.close();
    setShared(SLEEP_REQUEST, { addresses: [a.address], at: Date.now() });
    run("nerdlab-sleep.sleepRequested");
  }

  resources(a) {
    this.close();
    openOverlay({ mod: "nerdlab-resources", kind: "dialog", width: 700, height: 560, props: { agent: a.address } });
  }

  // NERDLAB: the dialogs that work on this agent's conversation.
  fork(a) {
    this.close();
    openOverlay({ mod: "nerdlab-fork", kind: "dialog", width: 480, height: 330, props: { terminal: a.address } });
  }

  map(a) {
    this.close();
    openOverlay({ mod: "nerdlab-flow", kind: "window", key: "nerdlab-flow", width: 880, height: 580, props: { terminal: a.address } });
  }

  focus(a) {
    this.close();
    if (a.pane) run("pane.focus", { pane: a.pane });
    else run("agent.focus", { terminal: a.address });
  }

  row(t, id, label, hint, action, disabled = false, tip = null) {
    return h_flex().id(id).h(30).px(7).gap(8).flex_none().items_center().rounded(5).cursor_pointer()
      .when(!disabled, (el) => el.hover((s) => s.bg(t.hover)))
      .when(disabled, (el) => el.opacity(0.45))
      .when(Boolean(tip ?? hint), (el) => el.tooltip(tip ?? hint))
      .on_click((_e, cx) => { cx.stop_propagation(); if (!disabled) action(cx); })
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(disabled ? t.dim : t.foreground).child(label))
      .when(Boolean(hint) && !disabled && hint.length < 18, (el) => el.child(div().text_size(10.5).text_color(t.dim).child(hint)));
  }

  charView(t, a, cx) {
    const current = castIdOf(a);
    const prog = speciesOf(String(a?.program?.key ?? a?.program?.name ?? a?.app ?? "").toLowerCase());
    const cell = (id) => div().id(`agm-cast-${id}`).relative().w(44).h(40).flex_none().flex().items_center().justify_center().rounded(5)
      .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(petLabel(id))
      .when(current === id, (el) => el.bg(t.selected).border_1().border_color(t.accent))
      .on_click((_e, cx) => { cx.stop_propagation(); pickCast(a, id); cx.notify(); })
      .child(div().w(38).h(24).flex().items_center().justify_center().overflow_hidden()
        .child(duckMood("content", 24, { species: `cast:${id}:${prog}` })));
    return v_flex().size_full().gap(6)
      .child(h_flex().items_center().gap(8).h(26).flex_none()
        .child(div().id("agm-back").px(6).h(24).flex().items_center().rounded(5).cursor_pointer().text_size(11.5).text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); this.view = "main"; cx.notify(); }).child("Back"))
        .child(div().flex_1().font_semibold().text_size(12.5).child("Character")))
      .child(h_flex().w_full().flex_wrap().gap(4).flex_none().children(CAST_IDS.map(cell)))
      .child(h_flex().id("agm-auto").h(28).px(7).flex_none().items_center().rounded(5).cursor_pointer().text_size(12)
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); pickCast(a, null); cx.notify(); })
        .child("Automatic (random)"));
  }

  render(cx) {
    const t = theme();
    const shell = (body) => v_flex().id("agm-root").size_full().bg(t.popover).border_1().border_color(t.border).rounded(8).p(8).gap(3)
      .text_size(12.5).text_color(t.foreground).child(body);
    // NERDLAB: right-click on the empty desk of a sleeping agent.
    if (this.sleepId) {
      const r = this.sleepRecord();
      if (!r) {
        return shell(v_flex().gap(8).child(div().text_color(t.muted).child("This agent is already awake."))
          .child(h_flex().justify_end().child(div().id("agm-close").px(8).h(24).flex().items_center().rounded(5).cursor_pointer()
            .border_1().border_color(t.border).on_click(() => this.close()).child("Close"))));
      }
      const provider = r.provider === "opencode" ? "OpenCode" : "Claude Code";
      const name = (shared("nerds.names") ?? {})[r.pane]?.name ?? r.title ?? provider;
      const freed = freedWord(r.memory);
      const header = v_flex().flex_none().px(4).pt(1).pb(4).gap(1)
        .child(div().truncate().font_semibold().text_size(13).child(name))
        .child(div().truncate().text_size(10.5).text_color(t.dim)
          .child([r.spaceName, provider, `sleeping ${sleptWord(Date.now() - (r.sleptAt ?? Date.now()))}`, freed ? `~${freed} freed` : null].filter(Boolean).join(" · ")));
      return shell(v_flex().size_full()
        .child(header)
        .child(div().h(1).flex_none().bg(t.border).my(2))
        .child(this.row(t, "agm-wake", "Wake up!", null, () => this.wake(),
          false, `Resume its ${provider} session in its sleeping pane (or reopen it in its space)`))
        .child(this.row(t, "agm-sleeping", "Sleeping agents…", null, () => { this.close(); run("nerdlab-sleep.open"); })));
    }
    const a = this.agent();
    if (!a) {
      return shell(v_flex().gap(8).child(div().text_color(t.muted).child("This agent is no longer open."))
        .child(h_flex().justify_end().child(div().id("agm-close").px(8).h(24).flex().items_center().rounded(5).cursor_pointer()
          .border_1().border_color(t.border).on_click(() => this.close()).child("Close"))));
    }
    const name = this.currentName(a);
    const header = v_flex().flex_none().px(4).pt(1).pb(4).gap(1)
      .child(div().truncate().font_semibold().text_size(13).child(name))
      .child(div().truncate().text_size(10.5).text_color(t.dim).child([a.space_name, statusWord(a.status), a.program?.name].filter(Boolean).join(" · ")));
    const divider = () => div().h(1).flex_none().bg(t.border).my(2);
    if (this.view === "chars") return shell(v_flex().size_full().child(header).child(divider()).child(this.charView(t, a, cx)));
    const term = terminals().find((k) => k.address === a.address);
    const kind = `${a?.app ?? ""} ${a?.program?.key ?? ""} ${a?.program?.name ?? ""}`.toLowerCase();
    const fgName = term?.foreground?.name ?? "";
    const sleepable = kind.includes("claude") || kind.includes("opencode")
      || /^claude(\.exe)?$/i.test(fgName) || /^opencode(\.exe|\.cmd|\.ps1)?$/i.test(fgName);
    const claude = !a.address.includes("/") && (kind.includes("claude") || /^claude(\.exe)?$/i.test(fgName));
    const nameRow = this.editing
      ? h_flex().flex_none().h(30).gap(4).items_center()
          .child(div().flex_1().min_w(0).h(26).px(6).flex().items_center().rounded(5).border_1().border_color(t.accent)
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.nameInput).h_full().w_full().text_size(12).text_color(t.foreground)))
          .child(div().id("agm-name-save").h(26).px(8).flex().items_center().rounded(5).cursor_pointer().text_size(11).bg(t.accent).text_color(t.accent_foreground)
            .on_click((_e, cx) => { cx.stop_propagation(); this.commitName(cx); }).child("Save"))
          .child(div().id("agm-name-cancel").h(26).px(8).flex().items_center().rounded(5).cursor_pointer().text_size(11).border_1().border_color(t.border)
            .on_click((_e, cx) => { cx.stop_propagation(); this.editing = false; cx.notify(); }).child("Cancel"))
      : this.row(t, "agm-name", "Change name…", null, (_cx) => this.beginName(a, _cx));
    return shell(v_flex().size_full()
      .child(header)
      .child(divider())
      .child(nameRow)
      .child(this.row(t, "agm-chars", "Change character…", null, (cx) => { this.view = "chars"; cx.notify(); }))
      .child(divider())
      .child(this.row(t, "agm-sleep", "Sleep agent", sleepable ? null : "Only Claude Code and OpenCode agents can be resumed after sleep", (cx) => this.sleep(a), !sleepable,
        "Close the terminal to free memory and save its session: its desk stays empty in the office and you can wake it later"))
      .child(this.row(t, "agm-fork", "Fork conversation…", claude ? null : "Only Claude Code conversations can be forked", () => this.fork(a), !claude,
        "Open a copy of this conversation in another tab to try another path; the original stays"))
      .child(this.row(t, "agm-map", "Who works with whom…", null, () => this.map(a), false,
        "A live map of this space's agents, their sub-agents and messages"))
      .child(this.row(t, "agm-resources", "Resources…", null, () => this.resources(a)))
      .child(divider())
      .child(this.row(t, "agm-focus", "Focus agent", null, () => this.focus(a)))
      .child(this.row(t, "agm-pin", a.pinned ? "Unpin from top" : "Pin to top", null, () => {
        this.close();
        run("terminal.pin", { terminal: a.address, pinned: !a.pinned });
      }))
      .child(this.row(t, "agm-copy", "Copy terminal ID", a.address, (cx) => {
        cx.write_to_clipboard(a.address);
        this.close();
      })));
  }
}
