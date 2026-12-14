// NerdLab: nerdlab-watch's pure parts (no Herdr calls), so they can be
// tried with plain node.

// ---- an agent's question (blocked) ----

const OPTION = /^(?:[❯›>▶]\s*)?(\d{1,2})[.)]\s+(.+)$/;
const RULE = /^[─━═\-_]{6,}$/;
// A multiple-choice question's box before the choice ("[ ] Pera", "[✔] Uva").
const BOX = /^\[([ ✔✓xX×])\]\s+(.+)$/;
// Box borders a TUI draws around its dialog.
const unbox = (line) => line.replace(/^\s*[│┃|]\s?/, "").replace(/\s?[│┃|]\s*$/, "").replace(/\s+$/, "");

// A choice: `checked` is true/false in a multiple-choice question (else null);
// `free` marks Claude Code's "Type something" and "Chat about this", which
// then wait for typing in the terminal.
function option(key, text, detail) {
  const box = BOX.exec(text);
  const label = box ? box[2].trim() : text;
  return { key, label, detail, checked: box ? box[1] !== " " : null, free: /^(type something|chat about this)/i.test(label) };
}

// The question on an agent's screen and its numbered choices, as Claude Code
// and Codex draw them ("❯ 1. Yes", "2. Yes, and don't ask again…"). A line
// under a choice that isn't one is its description. null: no choices found.
// `next`: "Next" or "Submit", the unnumbered line under the choices of
// Claude Code's multiple-choice question, or null without one.
export function parsePrompt(screen) {
  const lines = String(screen ?? "").split(/\r?\n/).map(unbox);
  let last = -1;
  for (let i = lines.length - 1; i >= 0 && last < 0; i--) if (OPTION.test(lines[i].trim())) last = i;
  if (last < 0) return null;
  // Walk up from the last choice to choice 1: numbers go down one by one.
  const options = [];
  let want = Number(OPTION.exec(lines[last].trim())[1]), first = -1, extra = [];
  for (let i = last; i >= 0 && last - i <= 40; i--) {
    const m = OPTION.exec(lines[i].trim());
    if (m && Number(m[1]) === want) {
      options.unshift(option(m[1], m[2].trim(), extra.reverse().join(" ").trim() || null));
      extra = [];
      if (want === 1) { first = i; break; }
      want--;
    } else if (lines[i].trim()) extra.push(lines[i].trim());
  }
  if (first < 0 || options.length < 2) return null;
  // The question: what's above choice 1, up to a rule or 14 lines.
  const question = [];
  for (let i = first - 1; i >= 0 && question.length < 14; i--) {
    const text = lines[i].trim();
    if (RULE.test(text) || /^[╭╰┌└]/.test(text)) break;
    if (/^[\u2500-\u257F]+$/.test(text)) continue; // a dashed frame around a preview
    question.unshift(text);
  }
  while (question.length && !question[0]) question.shift();
  while (question.length && !question[question.length - 1]) question.pop();
  const below = lines.slice(last + 1, last + 8).map((l) => /^(?:[❯›>▶]\s*)?(next|submit)$/i.exec(l.trim())).find(Boolean);
  const next = below ? below[1][0].toUpperCase() + below[1].slice(1).toLowerCase() : null;
  return { question: question.join("\n").replace(/\n{3,}/g, "\n\n"), options, next };
}

// The keys that press that Next or Submit line: ↓ stops on it (it doesn't wrap
// around), from any choice; Enter there moves on.
export const nextKeys = (prompt) => [...prompt.options.map(() => "down"), "down", "enter"];

// The screen's last lines with text, for an agent whose question we can't read.
export function tail(screen, count = 10) {
  const lines = String(screen ?? "").split(/\r?\n/).map(unbox).filter((l) => l.trim() && !RULE.test(l.trim()));
  return lines.slice(-count).join("\n");
}

// ---- what a turn changed (git) ----

// `git diff HEAD --numstat` plus the untracked files: path -> "added/deleted" ("new" for untracked).
export function snapshot(numstat, untracked) {
  const files = new Map();
  for (const line of String(numstat ?? "").split(/\r?\n/)) {
    const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line);
    if (m) files.set(m[3], `${m[1]}/${m[2]}`);
  }
  for (const line of String(untracked ?? "").split(/\r?\n/)) if (line.trim()) files.set(line.trim(), "new");
  return files;
}

// Files whose pending change differs from the start of the turn, and roughly
// how many lines it added and removed (binary and new files count as files only).
export function changes(before, after) {
  const files = [];
  let added = 0, deleted = 0;
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(path), now = after.get(path);
    if (was === now) continue;
    files.push(path);
    const [a0, d0] = (was && was !== "new" ? was : "0/0").split("/").map((n) => Number(n) || 0);
    const [a1, d1] = (now && now !== "new" ? now : "0/0").split("/").map((n) => Number(n) || 0);
    // A file committed during the turn leaves the diff: not lines this turn added.
    if (now === undefined) continue;
    added += Math.max(0, a1 - a0);
    deleted += Math.max(0, d1 - d0);
  }
  return { files, added, deleted };
}

// "3 files (+40 −12): a.rs, b.ts and 1 more"
export function summary({ files, added, deleted }) {
  const names = files.map((f) => f.replace(/\/$/, "").split("/").pop());
  const shown = names.slice(0, 2).join(", ") + (names.length > 2 ? ` and ${names.length - 2} more` : "");
  const lines = added || deleted ? ` (+${added} −${deleted})` : "";
  return `${files.length} file${files.length === 1 ? "" : "s"} changed${lines}: ${shown}`;
}

// ---- Claude Code sessions (resume after a restart) ----

export const LABEL = "nerdlab.claude";

// The label Herdr keeps on a terminal running Claude Code: its session, the
// Claude process and the terminal's own process (a different one after the
// core brought the terminal back), and where it ran.
export function readLabel(value) {
  try {
    const v = JSON.parse(value);
    return v && /^[0-9a-f-]{36}$/i.test(v.session ?? "") ? v : null;
  } catch { return null; }
}

export const writeLabel = ({ session, claude, root, cwd }) => JSON.stringify({ session, claude, root, cwd });

// Is this foreground process Claude Code (the native exe, or node running its package)?
export const isClaude = (fg) => Boolean(fg) && (/^claude(\.exe)?$/i.test(fg.name ?? "")
  || (fg.argv ?? []).some((a) => /[\\/]@anthropic-ai[\\/]claude-code[\\/]/i.test(a)));

// What a terminal's state means for its label:
// "track" (Claude runs: keep the label current), "ended" (Claude exited, its
// terminal is the same: drop the label), "lost" (the terminal came back
// after a crash or restart without Claude: offer to resume), or "none".
export function sessionState(t, saved, claudeAlive) {
  if (t.state !== "live") return "none";
  if (isClaude(t.foreground)) return "track";
  if (!saved) return "none";
  if (t.pid == null) return "none"; // being recovered right now
  if (Number(t.pid) !== Number(saved.root)) return "lost";
  return claudeAlive ? "none" : "ended";
}

// What to type in the recovered shell. PowerShell, sh and bash all take `cd '…'`.
export function resumeCommand(saved, cwdNow) {
  const resume = `claude --resume ${saved.session}`;
  if (!saved.cwd || (cwdNow && cwdNow.replace(/[\\/]+$/, "").toLowerCase() === saved.cwd.replace(/[\\/]+$/, "").toLowerCase())) return resume;
  return `cd '${saved.cwd.replace(/'/g, "''")}'; ${resume}`;
}
