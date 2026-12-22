// Agent Combat's git work against a real repository: node --test nerdlab/tests/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoAt, newRound, makeWorktree, changes, fileDiff, keep, remove, commitAll, stateOf, judgeTask, git, dropFolder, MAX_FIGHTERS } from "../../defaults/mods/nerdlab-combat/round.js";

// The mods' exec.
const exec = (cmd, args, options = {}) => new Promise((resolve) => execFile(cmd, args, { cwd: options.cwd },
  (error, stdout, stderr) => resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr })));

async function repo() {
  const root = await mkdtemp(join(tmpdir(), "nerdlab-combat-"));
  const main = join(root, "app");
  await exec("git", ["init", "-q", "-b", "main", main]);
  for (const [k, v] of [["user.email", "t@example.test"], ["user.name", "Test"], ["core.autocrlf", "false"]]) await git(exec, main, ["config", k, v]);
  await writeFile(join(main, "a.txt"), "one\n");
  await git(exec, main, ["add", "-A"]);
  await git(exec, main, ["commit", "-qm", "start"]);
  return { root, main };
}

test("a round: three copies, one fails, compare, keep one, clean without loss", async () => {
  const { root, main } = await repo();
  try {
    await writeFile(join(main, "dirty.txt"), "not committed\n");
    const found = await repoAt(exec, main);
    assert.equal(found.dirty, 1);
    const fighters = [1, 2, 3].map(() => ({ agent: "claude", name: "Claude Code", model: "haiku" }));
    const round = newRound({ task: "Add a line", repo: found, fighters, root: join(root, "wt") });
    assert.equal(new Set(round.fighters.map((f) => f.path)).size, 3);
    for (const f of round.fighters) await makeWorktree(exec, round, f);
    const [one, two, three] = round.fighters;
    assert.equal(existsSync(join(one.path, "dirty.txt")), false);

    await writeFile(join(one.path, "a.txt"), "one\ntwo\n"); // left uncommitted
    await writeFile(join(one.path, "new.txt"), "n\n");
    await writeFile(join(two.path, "a.txt"), "uno\n"); // committed
    await commitAll(exec, round, two);
    await writeFile(join(three.path, "half.txt"), "half done\n"); // "closed midway"

    const c1 = await changes(exec, round, one);
    assert.deepEqual([c1.files.map((f) => f.path).sort(), c1.commits, c1.dirty], [["a.txt", "new.txt"], 0, 2]);
    assert.match(await fileDiff(exec, round, one, c1.files.find((f) => f.path === "a.txt")), /^\+two$/m);
    assert.match(await fileDiff(exec, round, one, c1.files.find((f) => f.path === "new.txt")), /^\+n$/m);
    assert.deepEqual([(await changes(exec, round, two)).commits, (await changes(exec, round, two)).dirty], [1, 0]);
    assert.match(judgeTask(round, round.fighters), /git -C <folder> diff/);

    assert.equal(await keep(exec, round, one), "main");
    assert.equal(await readFile(join(main, "a.txt"), "utf8"), "one\ntwo\n");
    assert.equal(await readFile(join(main, "dirty.txt"), "utf8"), "not committed\n");
    // The other copies are untouched, the half-done one included.
    assert.equal(await readFile(join(three.path, "half.txt"), "utf8"), "half done\n");

    // A second winner that clashes merges nothing and keeps its work committed.
    await assert.rejects(keep(exec, round, two), /conflicts/);
    assert.equal((await git(exec, main, ["status", "--porcelain"])).out, "?? dirty.txt");

    // Folders removed, branches (and the uncommitted work) kept.
    await remove(exec, round, three, { keepBranch: true });
    assert.equal(existsSync(three.path), false);
    assert.equal((await git(exec, main, ["show", `${three.branch}:half.txt`])).out, "half done");
    // Deleting is the only thing that loses work, and it's asked for.
    await remove(exec, round, two, { keepBranch: false });
    assert.equal((await git(exec, main, ["rev-parse", "--verify", two.branch])).ok, false);
    assert.equal(await changes(exec, round, two), null);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("not git, at most five, and what each state means", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nerdlab-plain-"));
  try { assert.equal(await repoAt(exec, dir), null); } finally { await rm(dir, { recursive: true, force: true }); }
  const round = newRound({ task: "t", repo: { top: "C:\\code\\app", base: "abc" }, fighters: Array.from({ length: 8 }, () => ({ agent: "claude", name: "Claude" })), root: "C:\\wt" });
  assert.equal(round.fighters.length, MAX_FIGHTERS);
  assert.match(round.fighters[0].path, /^C:\/wt\/app\/combat-/);
  const f = { startedAt: 0 };
  const agentTerm = { program: { agent: true } };
  assert.equal(stateOf({ error: "no" }, null, null), "failed");
  assert.equal(stateOf({ startedAt: 1000 }, null, null, 2000), "starting");
  assert.equal(stateOf(f, null, null, 60_000), "closed");
  assert.equal(stateOf(f, agentTerm, "working"), "working");
  assert.equal(stateOf(f, agentTerm, "idle"), "finished");
  assert.equal(stateOf(f, { program: { shell: true } }, null, 60_000), "stopped");
});

test("the emptied folder goes; one with files stays", async () => {
  const root = await mkdtemp(join(tmpdir(), "nerdlab combat "));
  const empty = join(root, "empty"), full = join(root, "full");
  await mkdir(empty); await mkdir(full); await writeFile(join(full, "work.txt"), "keep me");
  assert.equal(await dropFolder(exec, empty.replace(/\\/g, "/")), true);
  assert.equal(await dropFolder(exec, empty.replace(/\\/g, "/")), true);
  assert.equal(await dropFolder(exec, full.replace(/\\/g, "/")), false);
  assert.equal(existsSync(empty), false);
  assert.equal(existsSync(join(full, "work.txt")), true);
  await rm(root, { recursive: true, force: true });
});
