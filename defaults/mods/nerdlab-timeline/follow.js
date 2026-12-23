// NerdLab: finds a conversation's file and reads what's new in it. The same
// file in nerdlab-timeline and nerdlab-flow (nerdlab/check-copies.py).

import { appHome, home, readFileLines } from "nerdlab";
import { exists, readdir } from "fs/promises";
import { newState, feed, WANTED } from "./transcript.js";

const found = new Map(); // session -> path

// Claude keeps one folder per project; accounts (nerdlab-accounts) link theirs to ~/.claude.
export async function transcriptPath(session) {
  if (found.has(session)) return found.get(session);
  const roots = [`${home()}/.claude/projects`];
  const accounts = await readdir(`${appHome()}/claude-accounts`).catch(() => []);
  for (const a of accounts) roots.push(`${appHome()}/claude-accounts/${a.name ?? a}/projects`);
  for (const root of roots) {
    for (const entry of await readdir(root).catch(() => [])) {
      const path = `${root}/${entry.name ?? entry}/${session}.jsonl`;
      if (await exists(path).catch(() => false)) {
        found.set(session, path);
        return path;
      }
    }
  }
  return null;
}

// A file being followed: what was parsed so far and where to read from.
export const follower = (path) => ({ path, offset: 0, state: newState(), missing: false, busy: 0 });

// Reads what was added since last time, a chunk at a time (`step` runs between
// chunks, so a long conversation fills in without freezing the window).
// Returns whether anything changed. `busy`: when the reading under way last moved. A window closed
// half-way never finishes its own, so after a few seconds the next one takes over.
export async function catchUp(f, step = () => {}) {
  if (Date.now() - f.busy < 5000) return false;
  const mine = () => (f.busy = Date.now());
  mine();
  let changed = false;
  try {
    for (;;) {
      const chunk = await readFileLines(f.path, f.offset, { containing: WANTED });
      f.missing = !chunk;
      if (!chunk) break;
      if (chunk.next < f.offset) { f.offset = 0; f.state = newState(); changed = true; continue; }
      mine();
      const moved = chunk.next > f.offset;
      f.offset = chunk.next;
      if (feed(f.state, chunk.text)) changed = true;
      if (!moved || f.offset >= chunk.size) break;
      step();
    }
  } finally { f.busy = 0; }
  return changed;
}
