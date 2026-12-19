// NerdLab: the Usage panel beside Files, Changes and Git (idea from
// senna-lang's herdr-agent-usage, MIT, written anew). Per agent with limits
// (Claude, Codex, Antigravity): each window with a bar coloured by what is left, its
// reset, and a warning when the pace empties it before the reset
// (limits.js's forecast). main.js reads the data; this only draws it.

import { div, image } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { run, shared } from "nerdlab";
import * as L from "./limits.js";
import * as P from "./providers.js";

const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
const ago = (ms, now) => {
  const m = Math.max(0, Math.round((now - ms) / 60e3));
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 48 * 60 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};

function windowRow(t, w, samples, now, mono) {
  const left = Math.max(0, Math.min(100, 100 - w.used)), color = P.bandColor(t, left);
  const f = L.forecast(w, w.span, samples, w.key, now);
  const row = h_flex().h(22).gap(8).items_center()
    .child(div().w(28).flex_none().font_family(mono).text_size(11.5).text_color(t.muted).child(w.tag))
    .child(div().relative().flex_1().h(6).rounded(3).bg(color + "26").overflow_hidden()
      .child(div().absolute().top(0).left(0).h_full().rounded(3).bg(color).w(`${left}%`))
      // Where an even pace would be now: right of it, this window is ahead of plan.
      .when(f?.even != null, (el) => el.child(div().absolute().top(0).h_full().w(1).bg(t.foreground).opacity(0.5).left(`${100 - f.even}%`))))
    .child(div().w(62).flex_none().text_right().text_size(12).font_medium().text_color(left < 20 ? color : t.foreground).child(`${Math.round(left)}% left`))
    .child(div().w(52).flex_none().text_right().text_size(11).text_color(t.dim).child(P.resetIn(w.resets, now)));
  const warn = f && f.level !== "ok";
  return v_flex().flex_none()
    .child(row.tooltip(f ? [f.line, f.detail].filter(Boolean).join(" · ") : ""))
    .when(warn, (el) => el.child(div().pl(36).text_size(11).text_color(f.level === "out" ? t.ansi1 : t.ansi3).child(`⚠ ${f.line}`)));
}

// Claude's block: the account new agents use; a click opens Claude accounts (nerdlab-accounts).
function accountButton(t) {
  const a = shared("nerdlab.claude.accounts");
  const name = a?.list?.find((x) => x.id === a.active)?.name ?? (a?.list?.length ? "System default" : "Accounts");
  return div().id("pu-account").flex_none().max_w(140).truncate().px(6).py(1).rounded(4).border_1().border_color(t.border).cursor_pointer()
    .text_size(10.5).text_color(t.muted).hover((s) => s.bg(t.hover)).tooltip("Claude accounts: which one new agents use")
    .on_click(() => run("mod.open", { name: "nerdlab-accounts" })).child(name);
}

function providerBlock(t, p, samples, now, mono) {
  const meta = [p.plan, p.source, p.at ? `updated ${ago(p.at, now)}` : null].filter(Boolean).join(" · ");
  return v_flex().flex_none().gap(4).px(14).py(10).border_b(1).border_color(t.border)
    .child(h_flex().gap(8).items_center()
      .child(image(p.icon).size(16).flex_none())
      .child(div().flex_1().font_semibold().text_size(13).child(p.name))
      .when(p.id === "claude", (el) => el.child(accountButton(t))))
    .child(v_flex().gap(2).when(p.stale, (el) => el.opacity(0.45))
      .children(p.windows.map((w) => windowRow(t, w, samples, now, mono))))
    .child(div().truncate().text_size(11).text_color(p.stale ? t.ansi3 : t.dim).child(p.stale ? `stale · ${meta}` : meta));
}

// { t, bare, mono, providers, samples, updatedAt, every, busy, error, codexPresent, onRefresh,
//   agyOn, onToggleAgy }
export function panel(v) {
  const { t, bare, providers, now = Date.now() } = v;
  const empty = !providers.length;
  return v_flex().size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
    .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
    .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .when(bare, (el) => el.text_size(12.5))
      .child((bare ? div().font_medium() : div().font_semibold()).child("Agent Usage"))
      .when(!empty, (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
        .child(`${providers.length} ${providers.length === 1 ? "agent" : "agents"}`))))
    .child(div().flex_1().min_h(0).relative()
      .child(v_flex().id("pu-panel-list").size_full().overflow_y_scroll()
        .children(providers.map((p) => providerBlock(t, p, v.samples, now, v.mono)))
        .when(empty, (el) => el.child(v_flex().p(14).gap(6).text_size(12).text_color(t.muted)
          .child(div().font_medium().text_color(t.foreground).child(v.updatedAt ? "No limits yet" : "Loading…"))
          .child(div().child("Claude Code: its statusline writes ~/.claude/statusline/.usage-cache.json (or labels terminals with claude.quota)."))
          .child(div().child(v.codexPresent ? "Codex: no rate limits in its recent sessions yet." : "Codex: not found in ~/.codex/sessions."))
          .child(div().child(v.agyOn === false ? "Antigravity: reading its quota is off."
            : "Antigravity: sign in with the agy CLI to read its quota.")))))
      .child(Scrollbar.vertical("pu-panel-list").absolute().inset_0()))
    .when(Boolean(v.error), (el) => el.child(div().px(14).py(4).text_size(11).text_color(t.ansi1).truncate().child(v.error)))
    .child(h_flex().h(36).flex_none().px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
      .child(div().flex_1().truncate().child(v.updatedAt ? `Updated ${clock(v.updatedAt)} · every ${v.every / 1000}s` : ""))
      .when(Boolean(v.onToggleAgy), (el) => el.child(h_flex().id("pu-agy").h(24).px(8).items_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(v.agyOn ? "Reads Antigravity's quota from Google with the agy CLI's sign-in. Click to turn it off."
          : "Antigravity's quota isn't read. Click to read it again.")
        .on_click((_e, cx) => v.onToggleAgy(cx))
        .child(v.agyOn ? "Antigravity: On" : "Antigravity: Off")))
      .child(h_flex().id("pu-refresh").h(24).px(8).gap(6).items_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Refresh (R)").on_click((_e, cx) => v.onRefresh(cx))
        .child(v.busy ? "Reading…" : "Refresh")));
}
