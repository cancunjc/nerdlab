// NerdLab: "Why did it fail?" Ctrl+Shift+Y
// or the palette: the focused terminal's last 200 lines go to Claude Code
// (`claude -p`, in that terminal's folder so it can read the files named in
// the error) and its explanation shows here: the cause, then the fix.
// Nothing is typed or run in the terminal.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { props, closeOverlay, theme, focused, panes, hc, exec, home, appHome, writeTextFile, checking, window } from "nerdlab";

const LINES = "200";
const ask = () => `On stdin is the end of a terminal on ${{ windows: "Windows", macos: "macOS" }[window()?.platform] ?? "Linux"}: the commands someone ran and what they printed. `
  + "Explain why the last command failed (or what the last error means) and how to fix it; if nothing failed, say briefly what the output says. "
  + "Be brief and concrete: the cause first, then the fix, with the exact command when there is one. "
  + "You may read files in the current folder, but do not change or run anything.";
// The answer comes in the person's first preferred Windows language (Settings > Language), else the
// display language, in Markdown.
const LANGUAGE = "' Answer in ' + $(try { [Globalization.CultureInfo]::GetCultureInfo((Get-WinUserLanguageList)[0].LanguageTag).EnglishName } "
  + "catch { (Get-UICulture).EnglishName }) + ', in Markdown.'";
// Linux and macOS: the same through sh, in the language of the system's locale.
const SH = 'trap \'rm -f "$1"\' EXIT; claude -p --model sonnet "$2 Answer in the language of the locale ${LC_ALL:-${LANG:-en_US}}, in Markdown." < "$1"';
const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
const message = (e) => String(e?.message ?? e).trim().split(/\r?\n/).pop();

export default class Explain extends View {
  init(_props, cx) {
    const f = focused();
    const target = typeof props()?.terminal === "string" ? props().terminal : f?.terminal ?? null;
    this.terminal = target;
    const p = panes().find((x) => x.terminal === target);
    this.cwd = target && !target.includes("/") ? p?.cwd ?? f?.cwd ?? null : null;
    this.label = p ? p.name || p.program?.name || p.title || this.terminal : this.terminal;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.note = "Claude Code is reading the terminal…";
    // After the first frame, so the dialog shows at once.
    if (!checking()) cx.timer.after(30, (cx) => { this.ask(cx); cx.notify(); });
  }

  ask(cx) {
    if (!this.terminal) { this.error = "Focus a terminal first."; return; }
    this.answer = null; this.error = null; this.note = "Claude Code is reading the terminal…";
    cx.spawn(async (cx) => {
      try {
        const read = await hc(["read", this.terminal, "--lines", LINES]);
        if (read.code !== 0) throw new Error(read.stderr || read.stdout || "hc read failed");
        if (!read.stdout.trim()) throw new Error("The terminal shows nothing.");
        const windows = window()?.platform === "windows";
        const file = `${windows ? `${home()}/AppData/Local/Temp` : appHome()}/nerdlab-explain-${Date.now()}.txt`;
        await writeTextFile(file, read.stdout, null);
        const ps = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false); "
          + `$f = ${quote(file)}; try { Get-Content -Raw -Encoding UTF8 -LiteralPath $f | claude -p --model sonnet (${quote(ask())} + ${LANGUAGE}) } `
          + "finally { Remove-Item -LiteralPath $f -ErrorAction SilentlyContinue }";
        const [program, args] = windows ? ["powershell", ["-NoProfile", "-NonInteractive", "-Command", ps]] : ["sh", ["-c", SH, "sh", file, ask()]];
        const r = await exec(program, args, { cwd: this.cwd ?? undefined, timeout: 240000 });
        if (r.code !== 0 || !r.stdout.trim()) throw new Error(r.stderr || r.stdout || "claude -p gave no answer");
        this.answer = r.stdout.trim();
      } catch (e) {
        this.error = `It didn't work: ${message(e)}`;
      }
      this.note = null;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const button = (id, text, primary, action) => h_flex().id(id).h(28).px(12).items_center().rounded(7).text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground).hover((s) => s.opacity(0.88))
      .on_click((_e, cx) => action(cx)).child(text);
    return v_flex().id("nerdlab-explain").track_focus(this.handle).size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(`Why did it fail? · ${this.label ?? "—"}`)))
      .child(v_flex().flex_1().min_h(0).rounded(6).border(1).border_color(t.border).bg(t.background)
        .when(Boolean(this.answer), (el) => el.child(TextView.markdown("ne-answer", this.answer).selectable().scrollable().flex_1().min_h(0).px(14).py(10)))
        .when(!this.answer, (el) => el.child(div().p(14).text_size(12.5).text_color(this.error ? t.blocked : t.dim).child(this.error ?? this.note ?? ""))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(`The terminal's last ${LINES} lines, read by claude -p · esc close`))
        .when(Boolean(this.answer), (el) => el.child(button("ne-copy", "Copy", false, (cx) => cx.write_to_clipboard(this.answer))))
        .when(!this.note && Boolean(this.terminal), (el) => el.child(button("ne-again", "Ask again", false, (cx) => { this.ask(cx); cx.notify(); })))
        .child(button("ne-close", "Close", true, () => closeOverlay(props().overlay))));
  }
}
