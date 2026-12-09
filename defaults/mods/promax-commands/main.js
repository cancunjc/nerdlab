// HerdrProMax: saved commands (idea from MahzzTerm). Commands you use often,
// with blanks like {{branch}} that are asked when you pick one, written into
// the focused terminal without pressing Enter, so you can check them first.
// Kept in the mods' shared storage ("promax.commands": [{ name, command }]).
//
// Opens from the palette (Saved commands). Type to filter, ↑/↓ and Enter to
// use one. "New" adds one; hovering a row shows edit and delete.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, focused, run, shared, setShared } from "herdr";

const KEY = "promax.commands";
const BLANK = /\{\{\s*([^{}]+?)\s*\}\}/g;
const blanks = (command) => [...new Set([...command.matchAll(BLANK)].map((m) => m[1]))];

export default class Commands extends View {
  init(_props, cx) {
    const saved = shared(KEY);
    this.list = (Array.isArray(saved) ? saved : []).filter((c) => typeof c?.command === "string")
      .map((c) => ({ name: String(c.name ?? ""), command: c.command }));
    this.at = 0; this.step = "pick"; // pick | fill | edit
    this.terminal = focused()?.terminal ?? null;
    this.handle = cx.focus_handle();
    this.filter = this.field("Filter saved commands", (cx) => this.use(this.shown()[this.at], cx));
    this.filter.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.handle.focus();
    cx.timer.after(100, () => this.filter.focus());
  }

  field(placeholder, submit, value = "") {
    const input = InputState.new({ placeholder, value });
    input.on("submit", (_e, cx) => submit(cx));
    return input;
  }

  shown() {
    const f = this.filter.value().trim().toLowerCase();
    return this.list.filter((c) => !f || `${c.name} ${c.command}`.toLowerCase().includes(f));
  }

  close() { closeOverlay(props().overlay); }

  save() { setShared(KEY, this.list); }

  // A command with blanks asks for them; then it goes to the terminal.
  use(c, cx) {
    if (!c) return;
    const names = blanks(c.command);
    if (!names.length) return this.write(c.command, cx);
    this.step = "fill"; this.picked = c;
    this.values = names.map((name, i) => {
      const input = this.field(name, (cx) => (i === names.length - 1 ? this.fillDone(cx) : this.values[i + 1].input.focus()));
      return { name, input };
    });
    cx.timer.after(50, () => this.values[0].input.focus());
    cx.notify();
  }
  fillDone(cx) {
    const value = Object.fromEntries(this.values.map((v) => [v.name, v.input.value()]));
    this.write(this.picked.command.replace(BLANK, (_m, name) => value[name.trim()] ?? ""), cx);
  }

  // Pasted, not typed and not run: the clipboard carries it and gets its old text back.
  write(text, cx) {
    if (!this.terminal) { this.error = "Focus a terminal first."; cx.notify(); return; }
    const before = cx.read_from_clipboard();
    cx.write_to_clipboard(text);
    run("pane.focus", { terminal: this.terminal });
    run("terminal.paste");
    cx.timer.after(250, (cx) => {
      if (before !== undefined && cx.read_from_clipboard() === text) cx.write_to_clipboard(before);
      this.close();
    });
  }

  edit(c, cx) {
    this.step = "edit"; this.editing = c ?? null;
    this.nameInput = this.field("Name (optional)", () => this.commandInput.focus(), c?.name ?? "");
    this.commandInput = this.field("Command, e.g. git log --oneline -{{count}}", (cx) => this.editDone(cx), c?.command ?? "");
    cx.timer.after(50, () => (c ? this.commandInput : this.nameInput).focus());
    cx.notify();
  }
  editDone(cx) {
    const command = this.commandInput.value().trim();
    if (!command) { this.error = "Write a command."; cx.notify(); return; }
    const entry = { name: this.nameInput.value().trim(), command };
    if (this.editing) this.list[this.list.indexOf(this.editing)] = entry;
    else this.list.push(entry);
    this.back(cx);
    this.save();
  }
  remove(c, cx) {
    this.list = this.list.filter((x) => x !== c);
    this.at = 0;
    this.save();
    cx.notify();
  }
  back(cx) {
    this.step = "pick"; this.error = null;
    cx.timer.after(50, () => this.filter.focus());
    cx.notify();
  }

  key(e, cx) {
    if (e.key === "escape") { if (this.step === "pick") this.close(); else this.back(cx); }
    else if (this.step === "pick" && (e.key === "down" || e.key === "up")) {
      const n = this.shown().length;
      if (n) this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  render() {
    const t = theme();
    const input = (state) => Input.new(state).h(32).px(10).items_center().rounded(6).border(1).border_color(t.input).bg(t.background).text_color(t.foreground);
    const button = (id, text, primary, action) => h_flex().id(id).h(28).px(12).items_center().rounded(7).text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).hover((s) => s.opacity(0.88))
      .on_click((_e, cx) => action(cx)).child(text);
    const root = v_flex().id("promax-commands").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground);
    const foot = (text) => h_flex().justify_end().text_size(11).text_color(t.dim).child(text);
    const error = this.error ? div().text_size(12).text_color(t.blocked).child(this.error) : div();

    if (this.step === "fill") {
      return root.child(div().font_semibold().child(this.picked.name || "Fill in the command"))
        .child(div().text_size(12).text_color(t.dim).font_family("JetBrains Mono").child(this.picked.command))
        .children(this.values.map((v) => v_flex().gap(4).child(div().text_size(11.5).text_color(t.muted).child(v.name)).child(input(v.input))))
        .child(error).child(div().flex_1())
        .child(h_flex().gap(8).justify_end().child(button("pc-back", "Back", false, (cx) => this.back(cx))).child(button("pc-go", "Write it", true, (cx) => this.fillDone(cx))))
        .child(foot("↵ next · esc back"));
    }
    if (this.step === "edit") {
      return root.child(div().font_semibold().child(this.editing ? "Edit command" : "New command"))
        .child(input(this.nameInput)).child(input(this.commandInput))
        .child(div().text_size(11.5).text_color(t.dim).child("Write {{name}} where something changes each time: it's asked when you use the command."))
        .child(error).child(div().flex_1())
        .child(h_flex().gap(8).justify_end().child(button("pc-cancel", "Cancel", false, (cx) => this.back(cx))).child(button("pc-save", "Save", true, (cx) => this.editDone(cx))))
        .child(foot("↵ save · esc cancel"));
    }
    const rows = this.shown();
    const row = (c, i) => {
      const on = i === this.at, tools = this.hovered === c || on;
      const icon = (id, file, tip, action) => h_flex().id(id).tooltip(tip).size(22).flex_none().items_center().justify_center().rounded(5)
        .text_color(t.dim).hover((s) => s.bg(t.raised).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(svg(file).size(13));
      return h_flex().id(`pc-${i}`).flex_none().h(44).px(10).gap(8).items_center().rounded(7).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .on_hover((h, cx) => { this.hovered = h ? c : this.hovered === c ? null : this.hovered; cx.notify(); })
        .on_click((_e, cx) => this.use(c, cx))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().child(c.name || c.command))
          .when(Boolean(c.name), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).font_family("JetBrains Mono").child(c.command))))
        .when(tools, (el) => el
          .child(icon(`pc-edit-${i}`, "mods/workspace-chrome/square-pen.svg", "Edit", (cx) => this.edit(c, cx)))
          .child(icon(`pc-del-${i}`, "mods/workspace-chrome/x.svg", "Delete", (cx) => this.remove(c, cx))));
    };
    return root
      .child(h_flex().gap(8).items_center().child(div().flex_1().font_semibold().child("Saved commands"))
        .child(button("pc-new", "New", false, (cx) => this.edit(null, cx))))
      .child(input(this.filter))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("pc-list").size_full().overflow_y_scroll().children(rows.map(row))
          .when(!rows.length, (el) => el.child(div().p(10).text_color(t.dim).child(this.list.length
            ? "No saved command matches."
            : "No saved commands yet. New adds one, like git log --oneline -{{count}}."))))
        .child(Scrollbar.vertical("pc-list").absolute().inset_0()))
      .child(error)
      .child(foot("↑↓ choose · ↵ write it in the terminal · esc close"));
  }
}
