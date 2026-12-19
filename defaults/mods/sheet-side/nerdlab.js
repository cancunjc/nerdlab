// NerdLab (idea from senna-lang's herdr-agent-usage): how much of its
// context each agent has used, beside its row in Agents (`⛁ 42%`). From the
// terminal's `agent.context` / `claude.context` label (0-100, set by a
// statusline such as Pixel HQ's), else what nerdlab-usage measured from
// Codex's sessions (shared `nerdlab.context`). agents.js calls this from a
// line marked `NERDLAB:`.

import { div } from "gpui-kit";
import { terminals, shared } from "nerdlab";

const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

function fromLabels(address) {
  const labels = terminals().find((k) => k.address === address)?.labels;
  const get = (k) => (Array.isArray(labels) ? labels.find((s) => String(s).startsWith(`${k}=`))?.slice(k.length + 1) : labels?.[k]);
  const raw = get("agent.context") || get("claude.context");
  const pct = raw ? Number(raw) : NaN;
  return Number.isFinite(pct) ? { pct: Math.max(0, Math.min(100, Math.round(pct))), tokens: null } : null;
}

export function nerdlabContext(t, address) {
  const c = fromLabels(address) ?? shared("nerdlab.context")?.[address];
  if (!c || (c.pct == null && !c.tokens)) return div().absolute().size(0);
  const text = c.pct == null ? `⛁ ${compact(c.tokens)}` : c.tokens ? `⛁ ${c.pct}% (${compact(c.tokens)})` : `⛁ ${c.pct}%`;
  const color = c.pct >= 80 ? t.ansi1 : c.pct >= 60 ? t.ansi3 : t.dim;
  return div().id(`nerdlab-context-${address}`).flex_none().text_size(10.5).text_color(color).tooltip("Context used").child(text);
}
