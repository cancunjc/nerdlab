// HerdrProMax: Claude Code's limits and whether they last (idea from
// herdr-powertools' agent-usage, written anew). Claude Code gives its limits
// only to a statusline command (`rate_limits`: a percentage and a reset time
// for the five-hour and the seven-day window, for subscribers, after a
// session's first reply). Two places are read:
//
// 1. ~/.claude/statusline/.usage-cache.json, as herdr-powertools' statusline
//    writes it: { sevenDay, sevenDayResets, fiveHour, fiveHourResets }
//    (percentages; resets in milliseconds or as a date). Both windows.
// 2. Else the terminals' labels `claude.quota` / `agent.quota` (the five-hour
//    window, as % left), which Pixel HQ's statusline sets. Five hours only.
//
// Readings are kept in localStorage so the recent pace can be measured.

import { home, readTextFile, terminals } from "herdr";

export const WEEK = 7 * 24 * 3600e3, FIVE = 5 * 3600e3;
const KEEP = 8 * 24 * 3600e3, MOST = 600;
const cachePath = () => `${home()}/.claude/statusline/.usage-cache.json`;

const pct = (v) => (typeof v === "number" && isFinite(v) ? Math.max(0, Math.min(100, v)) : null);
const when = (v) => {
  if (typeof v === "number" && isFinite(v)) return v < 1e12 ? v * 1000 : v;
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return isFinite(t) ? t : null;
};

function fromLabels() {
  let best = null;
  for (const t of terminals()) {
    const l = t.labels;
    const get = (k) => Array.isArray(l) ? l.find((s) => String(s).startsWith(`${k}=`))?.slice(k.length + 1) : l?.[k];
    const left = Number(get("claude.quota") ?? get("agent.quota"));
    if (get("claude.quota") === "" || !isFinite(left)) continue;
    const used = 100 - Math.max(0, Math.min(100, left));
    if (best === null || used > best) best = used;
  }
  return best === null ? null : { used: best, resets: null };
}

// { week: { used, resets } | null, five: { used, resets } | null, source }.
export async function read() {
  let week = null, five = null, source = null;
  try {
    const text = await readTextFile(cachePath());
    if (text) {
      const c = JSON.parse(text);
      if (pct(c.sevenDay) !== null) week = { used: pct(c.sevenDay), resets: when(c.sevenDayResets) };
      if (pct(c.fiveHour) !== null) five = { used: pct(c.fiveHour), resets: when(c.fiveHourResets) };
      if (week || five) source = "statusline";
    }
  } catch { /* no file yet */ }
  if (!five) {
    five = fromLabels();
    if (five && !source) source = "labels";
  }
  // A window whose reset has passed starts again from nothing.
  const now = Date.now();
  for (const w of [week, five]) if (w?.resets && w.resets < now) { w.used = 0; w.resets = null; }
  return { week, five, source };
}

// The kept readings: [{ at, week, five, "codex.5h", ... }], oldest first.
export function load(text) {
  try { const s = JSON.parse(text ?? "[]"); return Array.isArray(s) ? s : []; } catch { return []; }
}
// `values`: { [window key]: used % } (providers.js's sampleValues).
export function remember(samples, values, now = Date.now()) {
  const last = samples[samples.length - 1];
  const keys = new Set([...Object.keys(values), ...Object.keys(last ?? {}).filter((k) => k !== "at")]);
  if (last && [...keys].every((k) => (last[k] ?? null) === (values[k] ?? null)) && now - last.at < 10 * 60e3) return samples;
  return [...samples.filter((s) => now - s.at < KEEP), { at: now, ...values }].slice(-MOST);
}

const clock = (ms) => {
  const d = new Date(ms), two = (n) => String(n).padStart(2, "0");
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const today = new Date().toDateString() === d.toDateString();
  return `${today ? "" : days[d.getDay()] + " "}${two(d.getHours())}:${two(d.getMinutes())}`;
};
export const until = (ms) => {
  const m = Math.max(0, Math.round((ms - Date.now()) / 60e3));
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim() : `${Math.round(m / 1440)} d`;
};

// Whether a window lasts. { level: "ok" | "warn" | "out", even, projected, runsOut, line, detail }.
// `span`: the window's length (WEEK or FIVE); `key`: its name in the samples ("week", "five", "codex.5h"…).
export function forecast(w, span, samples, key, now = Date.now()) {
  if (!w) return null;
  if (!w.resets) return { level: w.used >= 90 ? "warn" : "ok", even: null, projected: null, runsOut: null, line: `${Math.round(w.used)}% used`, detail: "" };
  const start = w.resets - span, elapsed = Math.max(1, now - start), left = Math.max(0, w.resets - now);
  const even = Math.min(100, (elapsed / span) * 100);
  // The average pace since the window began, and the last hour's, when it rose enough to say.
  const avg = w.used / elapsed;
  let recent = null;
  const hour = samples.filter((s) => s[key] != null && now - s.at <= 60 * 60e3 && s.at >= start);
  if (hour.length) {
    const a = hour[0], gain = w.used - a[key], took = now - a.at;
    if (gain >= 2 && took >= 20 * 60e3) recent = gain / took;
  }
  const projected = w.used + avg * left;
  const runsOutAt = (rate) => (rate > 0 ? now + (100 - w.used) / rate : Infinity);
  const out = w.used >= 100;
  const dry = !out && projected > 100 ? runsOutAt(avg) : null;
  const surge = !out && recent && runsOutAt(recent) < w.resets && runsOutAt(recent) - now < 8 * 3600e3 ? runsOutAt(recent) : null;
  const level = out ? "out" : dry || surge ? "warn" : "ok";
  const line = out ? `Used up · back at ${clock(w.resets)}`
    : surge && (!dry || surge < dry) ? `Runs out ${clock(surge)} at the last hour's pace`
    : dry ? `Runs out ${clock(dry)} at ${span === WEEK ? "this week's" : "this window's"} pace`
    : `≈${Math.round(projected)}% by the reset (${clock(w.resets)})`;
  const days = left / (24 * 3600e3);
  const detail = surge ? (dry ? `Runs out ${clock(dry)} at the average pace` : `≈${Math.round(projected)}% by the reset at the average pace`)
    : span === WEEK && days >= 1 && !out ? `${((100 - w.used) / days).toFixed(0)}% a day left to spend · even pace ${Math.round(even)}%`
    : `Resets in ${until(w.resets)} · even pace ${Math.round(even)}%`;
  return { level, even, projected, runsOut: dry ?? surge, line, detail };
}
