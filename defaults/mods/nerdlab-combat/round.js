// NerdLab: Agent Combat's rounds and the git work behind them. No UI; `exec` is
// passed in, so node can test it against a real repository.

export const MAX_FIGHTERS = 5;

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const samePath = (a, b) => slash(a).toLowerCase() === slash(b).toLowerCase();
export const firstLine = (text, n = 40) => {
  const line = String(text ?? "").split("\n").find((l) => l.trim())?.trim() ?? "";
  return line.length > n ? `${line.slice(0, n - 1)}…` : line;
};

export async function git(exec, cwd, args, timeout) {
  const r = await exec("git", ["-c", "core.quotepath=off", ...args], { cwd, ...(timeout ? { timeout } : {}) });
  return { ok: r.code === 0, out: (r.stdout ?? "").replace(/\s+$/, ""), err: (r.stderr || r.stdout || "").trim() };
}
async function must(exec, cwd, args, timeout) {
  const r = await git(exec, cwd, args, timeout);
  if (!r.ok) throw new Error(r.err || `git ${args[0]} failed.`);
  return r.out;
}

// What a folder is: { top, base, branch, dirty } or null outside git.
export async function repoAt(exec, folder) {
  const top = await git(exec, folder, ["rev-parse", "--show-toplevel"]);
  if (!top.ok) return null;
  const head = await git(exec, top.out, ["rev-parse", "HEAD"]);
  if (!head.ok) return null; // no commit yet: nothing to copy
  const branch = (await git(exec, top.out, ["branch", "--show-current"])).out;
  const status = await git(exec, top.out, ["--no-optional-locks", "status", "--porcelain"]);
  return { top: top.out, base: head.out, branch, dirty: status.out.split("\n").filter(Boolean).length };
}

export function newRound({ task, repo, fighters, root, now = Date.now() }) {
  const id = now.toString(36);
  const name = slash(repo.top).split("/").pop();
  return { id, task, repo: repo.top, base: repo.base, branch: repo.branch, createdAt: now, winner: null,
    space: `Combat: ${firstLine(task, 28)}`,
    fighters: fighters.slice(0, MAX_FIGHTERS).map((f, i) => fighter(root, name, id, i + 1, f)) };
}

export function fighter(root, repoName, id, n, spec) {
  return { n, agent: spec.agent, name: spec.name, model: spec.model ?? null, judge: Boolean(spec.judge),
    branch: `combat/${id}/${n}`, path: `${slash(root)}/${repoName}/combat-${id}-${n}`, error: null, startedAt: null };
}

export const title = (f) => `${f.n} · ${f.judge ? "Judge · " : ""}${f.name}${f.model ? ` ${f.model}` : ""}`;

// Never two agents in one folder: each fighter gets its own worktree and branch.
export async function makeWorktree(exec, round, f) {
  await must(exec, round.repo, ["worktree", "add", "-b", f.branch, f.path, round.base], 600_000);
}

// What a fighter changed since the round's start, committed or not.
export async function changes(exec, round, f) {
  const numstat = await git(exec, f.path, ["--no-optional-locks", "diff", "--numstat", "--no-renames", round.base]);
  if (!numstat.ok) return null; // its folder is gone
  const files = numstat.out.split("\n").map((l) => /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(l)).filter(Boolean)
    .map((m) => ({ path: m[3], added: Number(m[1]) || 0, deleted: Number(m[2]) || 0, untracked: false }));
  const others = await git(exec, f.path, ["ls-files", "--others", "--exclude-standard"]);
  for (const path of others.out.split("\n").filter(Boolean)) files.push({ path, added: 0, deleted: 0, untracked: true });
  const commits = Number((await git(exec, f.path, ["rev-list", "--count", `${round.base}..HEAD`])).out) || 0;
  const dirty = (await git(exec, f.path, ["--no-optional-locks", "status", "--porcelain"])).out.split("\n").filter(Boolean).length;
  return { files, commits, dirty, added: files.reduce((n, x) => n + x.added, 0), deleted: files.reduce((n, x) => n + x.deleted, 0) };
}

export async function fileDiff(exec, round, f, file) {
  const args = file.untracked
    ? ["diff", "--no-index", "--", "/dev/null", file.path] // exits 1 when they differ: that's the diff
    : ["diff", round.base, "--", file.path];
  const r = await git(exec, f.path, args);
  return r.out || r.err;
}

// Commits what a fighter left uncommitted, on its own branch.
export async function commitAll(exec, round, f) {
  if (!(await must(exec, f.path, ["--no-optional-locks", "status", "--porcelain"]))) return false;
  await must(exec, f.path, ["add", "-A"]);
  await must(exec, f.path, ["commit", "-m", `Agent Combat ${title(f)}: ${firstLine(round.task, 60)}`], 120_000);
  return true;
}

// The winner's branch into the branch the original checkout is on. A conflict
// changes nothing.
export async function keep(exec, round, f) {
  const target = await must(exec, round.repo, ["branch", "--show-current"]);
  if (!target) throw new Error("The original checkout isn't on a branch (detached HEAD).");
  await commitAll(exec, round, f);
  const merged = await git(exec, round.repo, ["merge", "--no-edit", f.branch], 600_000);
  if (!merged.ok) {
    if ((await git(exec, round.repo, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).ok) {
      await git(exec, round.repo, ["merge", "--abort"]);
      throw new Error(`${f.branch} conflicts with ${target}: nothing was merged. Its work is committed on ${f.branch}.`);
    }
    throw new Error(merged.err || "git merge failed.");
  }
  return target;
}

// Removes a fighter's folder. `keepBranch`: its work is committed first and stays
// on its branch; else folder and branch are deleted, work included.
export async function remove(exec, round, f, { keepBranch }) {
  const there = (await git(exec, f.path, ["rev-parse", "--git-dir"]).catch(() => ({ ok: false }))).ok;
  if (there) {
    if (keepBranch) await commitAll(exec, round, f);
    await must(exec, round.repo, ["worktree", "remove", ...(keepBranch ? [] : ["--force"]), f.path], 600_000);
  } else await git(exec, round.repo, ["worktree", "prune"]);
  if (!keepBranch) await git(exec, round.repo, ["branch", "-D", f.branch]);
}

// Windows can leave the emptied folder behind while a program is still on its way
// out of it. rmdir takes only an empty one. True once nothing is left.
export async function dropFolder(exec, path) {
  const windows = /^[A-Za-z]:/.test(path);
  const r = await exec(windows ? "cmd" : "sh", windows ? ["/c", "if", "exist", path.replace(/\//g, "\\"), "rmdir", path.replace(/\//g, "\\")]
    : ["-c", '[ ! -d "$1" ] || rmdir "$1"', "sh", path]).catch(() => null);
  return r?.code === 0;
}

// What the judge is asked. It reads the others' folders and writes only in its own.
export function judgeTask(round, others) {
  return [
    `Several agents did the same task in parallel, each in its own git worktree. Combine the best of their solutions here, in your own folder, and commit the result.`,
    ``,
    `The task they were given:`,
    round.task,
    ``,
    `Their solutions (read them, don't change them). Compare each with the starting commit using: git -C <folder> diff ${round.base}`,
    ...others.map((f) => `- ${title(f)}: ${f.path} (branch ${f.branch})`),
    ``,
    `When done, say briefly what you took from each and why.`,
  ].join("\n");
}

// The state shown for a fighter. `term`: its live terminal; `status`: its agent's.
export function stateOf(f, term, status, now = Date.now()) {
  if (f.error) return "failed";
  if (!term) return f.startedAt && now - f.startedAt < 20_000 ? "starting" : "closed";
  if (status === "working" || status === "blocked") return status;
  // Just started: idle until it reads the task.
  if (status === "idle" && f.startedAt && now - f.startedAt < 20_000) return "starting";
  if (status === "done" || status === "idle") return "finished";
  if (term.program?.shell) return f.startedAt && now - f.startedAt < 20_000 ? "starting" : "stopped";
  return "running";
}
