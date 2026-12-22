// NerdLab: brings one of the person's messages into view in Claude Code's
// terminal (idea and paging method from herdr-prompt-jump, MIT, Copyright (c)
// 2026 Dominic; written anew). Pure: the caller gives how to read the screen and
// press a key, so node can test it.
//
// Claude Code in full screen keeps no history in the terminal: it is paged with
// Claude's own keys. Otherwise the message is found in the terminal's history.

const norm = (s) => String(s).replace(/\s+/g, " ").trim();
const MARKER = /^[❯>]\s?/;

// The first words of a message, as Claude draws them on one row. A short message
// is its whole row (ending in END), so "ok" doesn't match "ok, and then…".
const END = "\u0000";
export function keyOf(text, cols = 80) {
  const first = norm(String(text).split("\n").find((l) => l.trim()) ?? "");
  const most = Math.max(8, Math.min(40, cols - 8));
  return first.length > most ? first.slice(0, most) : first + END;
}

// A row showing that message: the prompt marker, then its first words (the same
// words inside an answer don't count).
export function isRequestRow(row, key) {
  const line = String(row).trim();
  if (!key || key === END || !MARKER.test(line)) return false;
  const said = norm(line.replace(MARKER, ""));
  return key.endsWith(END) ? said === key.slice(0, -1) : said.startsWith(key);
}

// The input box is between the last two separator rows. { found, draft }: no box
// means a dialog (a question, a permission) is up; a draft means typed text waits.
export function inputBox(rows) {
  const rules = rows.map((r, i) => (/^\s*[╭╰]?[─━]{20,}/.test(r) ? i : -1)).filter((i) => i >= 0);
  if (rules.length < 2) return { found: false, draft: false };
  const inside = rows.slice(rules[rules.length - 2] + 1, rules[rules.length - 1]).map((r) => r.replace(/^\s*│|│\s*$/g, "").trim());
  if (!inside.length || !MARKER.test(inside[0])) return { found: false, draft: false };
  const typed = [inside[0].replace(MARKER, ""), ...inside.slice(1)].join(" ").trim();
  return { found: true, draft: typed !== "" && !/^Try "/.test(typed) };
}

// Why keys can't be pressed now, or null.
export function refusal(rows, status) {
  if (status === "blocked") return "Claude is waiting for an answer: reply first, then jump.";
  const box = inputBox(rows);
  if (!box.found) return "Can't see Claude's input box. Close the dialog if one is open; if the pane is very short, make it taller or zoom it.";
  if (box.draft) return "There is a draft in Claude's input: send or clear it first.";
  return null;
}

// The rows of the conversation: everything above the input box.
const above = (rows) => {
  const rules = rows.map((r, i) => (/^\s*[╭╰]?[─━]{20,}/.test(r) ? i : -1)).filter((i) => i >= 0);
  return rows.slice(0, rules.length >= 2 ? rules[rules.length - 2] : rows.length);
};

// How many rows the view moved between two screens: the smallest shift that lines
// the old rows up with the new ones (all of them when nothing overlaps).
export function shift(prev, next, down) {
  const n = Math.min(prev.length, next.length);
  for (let s = 1; s < n; s++) {
    let same = true;
    for (let i = 0; i < n - s && same; i++) same = down ? next[i] === prev[i + s] : next[i + s] === prev[i];
    if (same) return s;
  }
  return n;
}

// Presses `key` and returns the redrawn conversation, or null if nothing moved.
async function press(io, key, before, patience) {
  const was = before.join("\n");
  await io.press(key);
  for (let waited = 0; waited <= patience; waited += 30) {
    await io.sleep(30);
    const now = above(await io.screen());
    if (now.join("\n") !== was) return now;
  }
  return null;
}

// Full screen: from the nearer end of the conversation, page until the message
// shows. `messages`: those still on screen ({ key }), oldest first.
export async function page(io, messages, index, maxPages = 300) {
  const key = messages[index].key;
  const earlier = messages.slice(0, index).filter((m) => m.key === key).length;
  const later = messages.slice(index + 1).filter((m) => m.key === key).length;
  let rows = above(await io.screen());
  if (!earlier && !later && rows.some((r) => isRequestRow(r, key))) return true;
  const down = index < messages.length / 2;
  rows = (await press(io, down ? "ctrl-home" : "ctrl-end", rows, 250)) ?? rows;
  let skip = down ? earlier : later, fresh = rows;
  for (let n = 0; n <= maxPages; n++) {
    const hits = fresh.filter((r) => isRequestRow(r, key)).length;
    if (hits > skip) return true;
    skip -= hits;
    const next = await press(io, down ? "pagedown" : "pageup", rows, 400);
    if (!next) return false;
    const moved = shift(rows, next, down);
    fresh = down ? next.slice(next.length - moved) : next.slice(0, moved);
    rows = next;
  }
  return false;
}

// History in the terminal: the row of the message among `rows` (all of them), or -1.
export function findRow(rows, messages, index) {
  const key = messages[index].key;
  let later = messages.slice(index + 1).filter((m) => m.key === key).length;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!isRequestRow(rows[i], key)) continue;
    if (later-- === 0) return i;
  }
  return -1;
}
