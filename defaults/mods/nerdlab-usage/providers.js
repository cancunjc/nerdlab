// NerdLab: every agent's limit windows in one shape, the threshold
// notices and Codex's context per pane (ideas from senna-lang's
// herdr-agent-usage, MIT, written anew). Pure: no herdr imports.
//
// A provider: { id, name, icon, plan, source, at, stale, windows }.
// A window: { key, tag, span, used, resets } (used: %, resets: ms or null);
// `key` names it in the kept samples (limits.js), so the forecast can
// measure the recent pace.

const HOUR = 3600e3;
export const FIVE = 5 * HOUR, WEEK = 7 * 24 * HOUR;

// Bars by what is left: green from 50%, yellow from 20%, red below.
export const band = (left) => (left >= 50 ? "high" : left >= 20 ? "mid" : "low");
export const bandColor = (t, left) => ({ high: t.ansi2, mid: t.ansi3, low: t.ansi1 })[band(left)];

export const tagOf = (minutes) =>
  !minutes ? "?" : minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;

export function resetIn(ms, now = Date.now()) {
  if (!ms) return "";
  const m = Math.max(0, Math.round((ms - now) / 60e3));
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
}

// limits.js's Claude reading ({ week, five, source }) as a provider.
export function claude(reading) {
  if (!reading?.week && !reading?.five) return null;
  const windows = [];
  if (reading.five) windows.push({ key: "five", tag: "5h", span: FIVE, ...reading.five });
  if (reading.week) windows.push({ key: "week", tag: "7d", span: WEEK, ...reading.week });
  return {
    id: "claude", name: "Claude", icon: "icons/claude.svg", plan: null,
    source: reading.source === "labels" ? "terminal labels" : "statusline cache",
    at: null, stale: false, windows,
  };
}

// agy-quota.py's result as a provider: the share of Antigravity's plan quota still left
// (the tightest bucket across its models). The script gives no reset time, so the window
// shows its percentage and the usual threshold notices, without a forecast line.
export function agy(result, now = Date.now()) {
  if (!result || typeof result.quota !== "number" || !Number.isFinite(result.quota)) return null;
  const left = Math.max(0, Math.min(100, result.quota));
  return {
    id: "antigravity", name: "Antigravity", icon: "icons/antigravity.svg", plan: result.plan || null,
    source: "quota API", at: result.at || null,
    stale: Boolean(result.at && now - result.at > 20 * 60e3),
    windows: [{ key: "agy.quota", tag: "Plan", span: FIVE, used: 100 - left, resets: null }],
  };
}

// codex.ps1's result as a provider. A window whose reset has passed starts again from nothing.
export function codex(result, now = Date.now()) {
  const l = result?.limits;
  if (!l) return null;
  const windows = [];
  for (const raw of [l.primary, l.secondary]) {
    if (!raw || typeof raw.used !== "number") continue;
    const minutes = Number(raw.minutes) || null;
    let used = Math.max(0, Math.min(100, raw.used)), resets = raw.resets ? raw.resets * 1000 : null;
    if (resets && resets < now) { used = 0; resets = null; }
    const tag = tagOf(minutes);
    windows.push({ key: `codex.${tag}`, tag, span: minutes ? minutes * 60e3 : FIVE, used, resets });
  }
  if (!windows.length) return null;
  return {
    id: "codex", name: "Codex", icon: "icons/codex.svg", plan: l.plan || null,
    source: "rollouts", at: l.at || null,
    // A rollout is only as current as the turn that wrote it (usagebar's 30 minutes).
    stale: Boolean(l.at && now - l.at > 30 * 60e3), windows,
  };
}

// What the kept samples remember: every window's used %.
export const sampleValues = (providers) =>
  Object.fromEntries(providers.flatMap((p) => p.windows.map((w) => [w.key, w.used])));

// Notices when a window drops below 50 / 20 / 10 / 5 % left: once per
// threshold and reset, warning above 10 %, error from 10 % down. `state`
// ({ [provider.tag]: { bucket, resets } }) is kept between runs.
export const THRESHOLDS = [50, 20, 10, 5];
const sameReset = (a, b) => (a ?? null) === (b ?? null) || (a && b && Math.abs(a - b) < 10 * 60e3);

export function alerts(providers, state, now = Date.now()) {
  const next = { ...state }, toasts = [];
  for (const p of providers) {
    for (const w of p.windows) {
      const id = `${p.id}.${w.tag}`, left = 100 - w.used;
      const crossed = THRESHOLDS.filter((t) => left <= t);
      const bucket = crossed.length ? crossed[crossed.length - 1] : null;
      const before = next[id];
      if (bucket === null) { delete next[id]; continue; }
      if (before && sameReset(before.resets, w.resets) && before.bucket <= bucket) continue;
      next[id] = { bucket, resets: w.resets ?? null };
      toasts.push({
        title: `${p.name} limit · ${w.tag}`,
        body: `${Math.round(left)}% left${w.resets ? ` · resets in ${resetIn(w.resets, now)}` : ""}`,
        level: bucket <= 10 ? "error" : "warning",
        icon: p.icon,
      });
    }
  }
  return { toasts, state: next };
}

// Codex panes' context, from the session whose folder is the pane's. Two
// Codex panes in one folder can't be told apart: neither gets a number.
// `list`: [{ address, cwd }]. Returns { [address]: { pct, tokens } }.
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
export function codexContext(sessions, list) {
  const out = {}, count = new Map();
  for (const a of list) count.set(norm(a.cwd), (count.get(norm(a.cwd)) ?? 0) + 1);
  for (const a of list) {
    const cwd = norm(a.cwd);
    if (!cwd || count.get(cwd) > 1) continue;
    const s = (sessions ?? []).filter((x) => norm(x.cwd) === cwd).sort((x, y) => y.at - x.at)[0];
    if (!s?.tokens) continue;
    out[a.address] = { pct: s.window ? Math.min(100, Math.round((s.tokens / s.window) * 100)) : null, tokens: s.tokens };
  }
  return out;
}
