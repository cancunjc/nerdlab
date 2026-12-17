// NerdLab: when an automation runs. Presets (hourly, daily, weekdays, weekly) become a
// cron expression; nextAfter finds the next minute it matches, in local time.
// No imports: main.js uses it, and it can be tested on its own with node.

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// One field: "*", "*/15", "1-5", "8,12,18", "9-17/2", names (mon, jan). Returns a Set or null.
function field(text, min, max, names) {
  const values = new Set();
  const number = (s) => {
    const word = names?.indexOf(s.toLowerCase());
    if (word !== undefined && word >= 0) return word + (names === MONTH_NAMES ? 1 : 0);
    return /^\d+$/.test(s) ? Number(s) : NaN;
  };
  for (const part of text.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) return null;
    let from, to;
    if (range === "*") { from = min; to = max; }
    else if (range.includes("-")) { [from, to] = range.split("-").map(number); }
    else { from = number(range); to = stepText === undefined ? from : max; }
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < min || to > max || from > to) return null;
    for (let v = from; v <= to; v += step) values.add(v);
  }
  return values.size ? values : null;
}

// "m h dom mon dow" -> matcher, or null when it isn't valid.
export function parseCron(expr) {
  const parts = String(expr ?? "").trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minutes = field(parts[0], 0, 59);
  const hours = field(parts[1], 0, 23);
  const dom = field(parts[2], 1, 31);
  const months = field(parts[3], 1, 12, MONTH_NAMES);
  const dowRaw = field(parts[4], 0, 7, DAY_NAMES);
  if (!minutes || !hours || !dom || !months || !dowRaw) return null;
  const dow = new Set([...dowRaw].map((d) => d % 7));
  // Standard cron: when both day fields are restricted, either may match.
  const domAny = parts[2] === "*", dowAny = parts[4] === "*";
  const dayMatches = (d) => {
    const a = dom.has(d.getDate()), b = dow.has(d.getDay());
    return domAny && dowAny ? true : domAny ? b : dowAny ? a : a || b;
  };
  return { minutes: [...minutes].sort((a, b) => a - b), hours: [...hours].sort((a, b) => a - b), months, dayMatches };
}

// The first matching minute strictly after `after` (ms), or null within about two years.
export function nextAfter(expr, after) {
  const cron = typeof expr === "string" ? parseCron(expr) : expr;
  if (!cron) return null;
  const start = new Date(after);
  start.setSeconds(0, 0);
  start.setMinutes(start.getMinutes() + 1);
  for (let day = 0; day < 750; day++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day);
    if (!cron.months.has(d.getMonth() + 1) || !cron.dayMatches(d)) continue;
    for (const h of cron.hours) {
      for (const m of cron.minutes) {
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
        // A time skipped by a clock change comes back shifted: leave it out.
        if (at.getHours() !== h || at.getMinutes() !== m) continue;
        if (at.getTime() >= start.getTime()) return at.getTime();
      }
    }
  }
  return null;
}

const clock = (time) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? "").trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return { h: Number(m[1]), m: Number(m[2]) };
};

// A schedule { kind, minute, time, day, cron } -> cron expression, or null when incomplete.
export function cronOf(s) {
  if (s?.kind === "cron") return parseCron(s.cron) ? s.cron.trim().split(/\s+/).join(" ") : null;
  if (s?.kind === "hourly") {
    const m = Number(s.minute ?? 0);
    return Number.isInteger(m) && m >= 0 && m <= 59 ? `${m} * * * *` : null;
  }
  const c = clock(s?.time);
  if (!c) return null;
  if (s.kind === "daily") return `${c.m} ${c.h} * * *`;
  if (s.kind === "weekdays") return `${c.m} ${c.h} * * 1-5`;
  if (s.kind === "weekly") return Number.isInteger(s.day) && s.day >= 0 && s.day <= 6 ? `${c.m} ${c.h} * * ${s.day}` : null;
  return null;
}

export function describe(s) {
  const time = clock(s?.time) ? String(s.time).trim().padStart(5, "0") : "?";
  if (s?.kind === "hourly") return `Every hour at :${String(s.minute ?? 0).padStart(2, "0")}`;
  if (s?.kind === "daily") return `Every day at ${time}`;
  if (s?.kind === "weekdays") return `Weekdays at ${time}`;
  if (s?.kind === "weekly") return `${DAYS[s.day] ?? "?"} at ${time}`;
  if (s?.kind === "cron") return `cron ${s.cron}`;
  return "No schedule";
}
