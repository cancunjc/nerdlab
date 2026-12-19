// NerdLab: whether the focused terminal's folder is under version control, so the tab
// row offers Git and SVN only where they have something to show. Git: the folder is in a
// repository, or has repositories inside (what the Git panel lists). SVN: the same with a
// working copy. nerdlab.js asks; the answer is published as shared `nerdlab.vcs`
// ({ key, git, svn, svnRoot, svnRoots }), which redraws the tab row and tells nerdlab-svn
// where the working copies are.
//
// The same file is in sheet-tabs and nerds-tabs (a mod imports from its own folder only):
// keep them the same.

import { spaces, panes, focused, exec, shared, setShared, checking, home } from "nerdlab";
import { sh } from "./sh.js";

export const VCS = "nerdlab.vcs";
// A folder is looked at again after this long, while the tab row is drawn.
const AGAIN = 30000;
const DEPTH = 6;
// nerdlab-git's BELOW (ops.js), looking for .svn too.
const BELOW = 'find "$1" -maxdepth "$2" \\( -name node_modules -o -name .venv -o -name venv -o -name target -o -name vendor -o -name uploads -o -name Library -o -name .cache -o -name .Trash \\) -prune -o \\( -name .git -o -name .svn \\) -print -prune 2>/dev/null | head -n 80';

// nerdlab-git's tooWide (ops.js): a home folder or the top of a disk is too much to search.
const plain = (p) => p.replace(/\\/g, "/").replace(/(.)\/+$/, "$1").toLowerCase();
const tooWide = (dir) => {
  const d = plain(dir);
  return d === "/" || d === "/root" || d === plain(home() ?? "") || /^\/(users|home)\/[^/]+$/.test(d)
    || /^[a-z]:(\/users\/[^/]+)?$/.test(d) || /^\/\/[^/]+(\/[^/]+)?$/.test(d);
};

// nerdlab-git's location() (main.js): the focused terminal's folder; while a mod pane has the
// focus, the terminal that had it before in that tab.
const held = new Map();
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  if (pane?.mod && held.has(pane.tab)) return held.get(pane.tab);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const at = { cwd: pane?.cwd || f?.cwd || terminalFolder(space, pane?.tab ?? f?.tab) || space?.folder, on };
  if (pane && !pane.mod) held.set(pane.tab, at);
  return at;
}
function terminalFolder(space, tab) {
  const all = panes().filter((p) => p.terminal && p.cwd), tabs = new Set((space?.tabs ?? []).map((t) => t.id));
  return (all.find((p) => p.tab === tab) ?? all.find((p) => tabs.has(p.tab)))?.cwd ?? null;
}

async function detect(cwd, on) {
  const run = async (cmd, args) => {
    try {
      const r = await exec(cmd, args, { cwd, on, timeout: 10000 });
      return r.code === 0 ? r.stdout.trim() : null;
    } catch { return null; }
  };
  const git = (await run("git", ["rev-parse", "--is-inside-work-tree"])) === "true";
  const svnRoot = (await run("svn", ["info", "--show-item", "wc-root", "--non-interactive"])) || null;
  const svnRoots = [];
  let gitInside = false;
  if ((!git || !svnRoot) && !tooWide(cwd)) {
    try {
      const r = await sh(["-c", BELOW, "nerdlab-vcs", cwd, String(DEPTH)], { on, timeout: 10000 });
      for (const line of r.stdout.split("\n").map((l) => l.trim().replace(/\\/g, "/"))) {
        if (line.endsWith("/.git")) gitInside = true;
        else if (line.endsWith("/.svn")) svnRoots.push(line.slice(0, -5));
      }
    } catch { /* no shell: only the folder itself counts */ }
  }
  return { git: git || gitInside, svn: Boolean(svnRoot) || svnRoots.length > 0, svnRoot: svnRoot?.replace(/\\/g, "/") ?? null, svnRoots: svnRoots.sort() };
}

const known = new Map(); // key -> { at, busy, result }

// What is known about the focused folder: { key, git, svn, ... }, `settled` once it was
// looked at. Starts a look when it is new or old; the answer arrives through shared state.
export function vcsHere() {
  const { cwd, on } = location();
  if (!cwd) return { key: null, git: false, svn: false, settled: true };
  const key = `${on ?? ""}|${cwd}`;
  const entry = known.get(key) ?? { at: 0, busy: false, result: null };
  known.set(key, entry);
  if (!entry.busy && !checking() && Date.now() - entry.at > AGAIN) {
    entry.busy = true;
    detect(cwd, on).then((result) => {
      entry.result = result;
      entry.at = Date.now();
      const was = shared(VCS);
      const next = { key, ...result };
      if (JSON.stringify(was) !== JSON.stringify(next)) setShared(VCS, next);
    }).finally(() => { entry.busy = false; });
  }
  const published = shared(VCS);
  if (published?.key === key) return { ...published, settled: true };
  if (entry.result) {
    // Back on a folder already looked at: nerdlab-svn follows the shared answer.
    if (!checking()) setShared(VCS, { key, ...entry.result });
    return { key, ...entry.result, settled: true };
  }
  return { key, git: false, svn: false, settled: false };
}
