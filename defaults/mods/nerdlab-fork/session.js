// NerdLab: the Claude Code conversation of a terminal. The same file in
// nerdlab-fork, nerdlab-timeline and nerdlab-flow (nerdlab/check-copies.py).

import { home, readTextFile } from "nerdlab";

const UUID = /^[0-9a-f-]{36}$/i;
const parse = (text) => { try { return JSON.parse(text ?? "null"); } catch { return null; } };

export const isClaudeForeground = (fg) => Boolean(fg) && (/^claude(\.exe)?$/i.test(fg.name ?? "")
  || (fg.argv ?? []).some((a) => /[\\/]@anthropic-ai[\\/]claude-code[\\/]/i.test(a)));

export function labelOf(term, key) {
  const labels = term?.labels;
  if (!labels) return undefined;
  if (Array.isArray(labels)) return labels.find((s) => String(s).startsWith(`${key}=`))?.slice(key.length + 1);
  return labels[key];
}

// Whether a terminal holds a Claude Code conversation, without reading any file (menus, buttons).
export function looksClaude(term, agent) {
  const kind = `${agent?.app ?? ""} ${agent?.program?.key ?? ""} ${term?.program?.key ?? ""}`.toLowerCase();
  return kind.includes("claude") || isClaudeForeground(term?.foreground) || Boolean(labelOf(term, "nerdlab.claude"));
}

// { session, cwd } or null: Claude's own file for the running process (current
// after /clear or /resume), else NerdLab's label. Local terminals only.
export async function sessionOf(term) {
  if (!term || String(term.address).includes("/")) return null;
  const fg = term.foreground;
  if (isClaudeForeground(fg) && fg.pid) {
    const file = parse(await readTextFile(`${home()}/.claude/sessions/${Number(fg.pid)}.json`).catch(() => null));
    if (file && Number(file.pid) === Number(fg.pid) && UUID.test(file.sessionId ?? "")) return { session: file.sessionId, cwd: file.cwd ?? fg.cwd ?? term.cwd ?? null };
  }
  const saved = parse(labelOf(term, "nerdlab.claude"));
  return saved && UUID.test(saved.session ?? "") ? { session: saved.session, cwd: saved.cwd ?? fg?.cwd ?? term.cwd ?? null } : null;
}
