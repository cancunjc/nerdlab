// HerdrProMax: Claude Code usage (idea from MahzzTerm). For the folders where
// Claude Code agents run now (and the focused one), the latest sessions with
// their tokens and what they would cost at API prices. Read from Claude
// Code's own logs (~/.claude/projects/<folder>/<session>.jsonl); nothing is
// sent anywhere. On a subscription this is an estimate, not a bill.
//
// Opens from the palette (Claude Code usage). R refreshes.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { props, closeOverlay, theme, agents, panes, focused, home, appHome, exec } from "herdr";

// $ per million tokens: input, output, cache read. Cache writes cost 1.25×
// input (5 minutes) or 2× (1 hour). Anthropic's API prices (2026-11); the
// longest matching model id wins.
const PRICES = {
  "claude-fable-5-2": [8, 40, 0.20], "claude-mythos-5-2": [8, 40, 0.20],
  "claude-fable-5-1": [10, 50, 0.25], "claude-mythos-5-1": [10, 50, 0.25],
  "claude-fable-5": [10, 50, 1], "claude-mythos-5": [10, 50, 1],
  "claude-opus-5-5": [4, 20, 0.20], "claude-opus-5": [5, 25, 0.50],
  "claude-opus-4-8": [5, 25, 0.50], "claude-opus-4-7": [5, 25, 0.50], "claude-opus-4-6": [5, 25, 0.50],
  "claude-sonnet-5-5": [2, 10, 0.10], "claude-sonnet-5": [2, 10, 0.20], "claude-sonnet-4-6": [3, 15, 0.30],
  "claude-haiku-5-5": [0.10, 0.50, 0.01], "claude-haiku-4-5": [1, 5, 0.10],
};
const MODELS = Object.keys(PRICES).sort((a, b) => b.length - a.length);
const priceOf = (model) => PRICES[MODELS.find((m) => (model ?? "").startsWith(m))];

// Claude Code names a project's folder after its path, every other character a dash.
const projectDir = (cwd) => `${home()}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}`;

// One session's tokens and cost, from usage.ps1's per-model counts
// [input, output, cache write 5m, cache write 1h, cache read, replies].
function tally(s) {
  const sum = { input: 0, output: 0, write: 0, read: 0, cost: 0, turns: 0, unpriced: false, models: new Map() };
  for (const [model, [input, output, five, hour, read, turns]] of Object.entries(s.models ?? {})) {
    const p = priceOf(model);
    const cost = p ? (input * p[0] + output * p[1] + read * p[2] + five * p[0] * 1.25 + hour * p[0] * 2) / 1e6 : 0;
    sum.input += input; sum.output += output; sum.write += five + hour; sum.read += read; sum.turns += turns;
    if (!p) sum.unpriced = true;
    sum.cost += cost;
    sum.models.set(model, cost);
  }
  return { ...sum, at: s.at, title: s.title || (s.prompt ?? "").slice(0, 90) };
}

const compact = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);
const money = (n) => n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`;
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 120 ? "now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

export default class Usage extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    // After the first frame: the dialog shows at once, "reading…" until the logs are read.
    cx.timer.after(30, (cx) => this.load(cx));
  }

  // Local folders with a Claude Code agent now, then the focused one.
  folders() {
    const all = panes(), out = [];
    const add = (cwd) => { if (cwd && !out.some((f) => f.toLowerCase() === cwd.toLowerCase())) out.push(cwd); };
    for (const a of agents()) {
      if (!/claude/i.test(a.app ?? a.program?.key ?? "") || a.address.includes("/")) continue;
      add(all.find((p) => p.pane === a.pane)?.cwd);
    }
    add(focused()?.cwd);
    return out;
  }

  load(cx) {
    if (this.loading) return;
    this.loading = true; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folders = this.folders();
        // The logs are often many MB, past what a mod may read: a script reads them line by line.
        const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File",
          `${appHome()}/mods/promax-usage/usage.ps1`, "-Dirs", folders.map(projectDir).join("|")], { timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || "Couldn't read Claude Code's logs").trim().split(/\r?\n/)[0]);
        const read = JSON.parse(r.stdout);
        const groups = folders.map((folder, i) => ({ folder, sessions: (read[i]?.sessions ?? []).map(tally) }));
        this.groups = groups;
      } catch (e) { this.error = String(e?.message ?? e); }
      this.loading = false;
      cx.notify();
    });
  }

  render() {
    const t = theme(), groups = this.groups ?? [];
    const total = groups.reduce((n, g) => n + g.sessions.reduce((m, s) => m + s.cost, 0), 0);
    const session = (s, i, g) => v_flex().id(`pu-${g}-${i}`).flex_none().px(10).py(7).gap(3).rounded(7).bg(t.raised)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().child(s.title || "Untitled session"))
        .when(Date.now() - s.at < 120000, (el) => el.child(div().flex_none().text_size(10.5).px(5).rounded(4).bg(t.working).text_color(t.background).child("active")))
        .child(div().flex_none().font_semibold().text_color(s.unpriced ? t.dim : t.foreground).child(s.unpriced && !s.cost ? "—" : money(s.cost))))
      .child(h_flex().gap(10).text_size(11.5).text_color(t.dim)
        .child(div().child(ago(s.at)))
        .child(div().child(`${s.turns} replies`))
        .child(div().child(`in ${compact(s.input)} · out ${compact(s.output)} · cache write ${compact(s.write)} · read ${compact(s.read)}`)))
      .when(s.models.size > 0, (el) => el.child(div().text_size(11).text_color(t.dim).truncate()
        .child([...s.models].map(([m, c]) => `${m}${priceOf(m) ? ` ${money(c)}` : " (no price)"}`).join(" · "))));
    return v_flex().id("promax-usage").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "r") this.load(cx);
        else return;
        cx.stop_propagation();
      })
      .size_full().p(14).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().font_semibold().child("Claude Code usage"))
        .when(groups.length > 0, (el) => el.child(div().text_size(12).text_color(t.muted).child(`${money(total)} at API prices`))))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("pu-list").size_full().overflow_y_scroll().gap(12)
          .children(groups.map((g, gi) => v_flex().flex_none().gap(6)
            .child(div().text_size(11.5).text_color(t.muted).truncate().child(g.folder))
            .children(g.sessions.map((s, i) => session(s, i, gi)))
            .when(!g.sessions.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("No Claude Code sessions in this folder.")))))
          .when(!this.loading && !groups.length && !this.error, (el) => el.child(div().text_color(t.dim).child("No Claude Code agents running, and no folder focused."))))
        .child(Scrollbar.vertical("pu-list").absolute().inset_0()))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().text_size(11).text_color(t.dim).gap(6)
        .child(div().flex_1().child("What the tokens would cost on Anthropic's API; on a subscription you don't pay this."))
        .child(this.loading ? "reading…" : "r refresh · esc close"));
  }
}
