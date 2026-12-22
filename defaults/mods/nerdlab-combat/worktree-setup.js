// NerdLab: per-repository worktree setup and teardown.
//
// Config lives in the main checkout (same files as the gallery's Worktree bootstrap):
//   .herdr/worktree-setup.json  { "on_created": [], "before_remove": [], "after_remove": [] }
//   .herdr/worktree-copy.list   gitignored files/globs to copy into every new worktree
// Step: { name, command, timeout (seconds, default 300) }.
// Shared by nerdlab-worktree, nerdlab-merge and nerds-agents (copied into each mod:
// a mod cannot import files from another mod's folder).

import { readTextFile, writeTextFile } from "nerdlab";

export const SETUP_FILE = ".herdr/worktree-setup.json";
export const COPY_FILE = ".herdr/worktree-copy.list";
export const SECTIONS = ["on_created", "before_remove", "after_remove"];
export const DEFAULT_TIMEOUT = 300;

const slash = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
export const joinPath = (base, rel) => `${slash(base)}/${String(rel).replace(/^\.\/+/, "").replace(/^\/+/, "")}`;

export function parseSetup(text) {
  let value = null;
  try { value = text ? JSON.parse(text) : null; } catch { value = null; }
  const out = { on_created: [], before_remove: [], after_remove: [] };
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const key of SECTIONS) {
    const raw = Array.isArray(value[key]) ? value[key] : [];
    for (const item of raw) {
      if (!item) continue;
      const command = String(item.command ?? item.run ?? "").trim();
      if (!command) continue;
      const name = String(item.name ?? "").trim() || command.split(/\s+/).slice(0, 2).join(" ");
      const timeout = Number(item.timeout);
      out[key].push({ name, command, timeout: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT });
    }
  }
  return out;
}

// One step per line: `name | command | timeout`. A line without `|` is the command itself.
export function parseStepsText(text) {
  const steps = [];
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split("|");
    let name = "", command = "", timeout = DEFAULT_TIMEOUT;
    if (parts.length === 1) {
      command = line;
      name = command.split(/\s+/).slice(0, 2).join(" ");
    } else {
      name = parts[0].trim();
      const last = parts[parts.length - 1].trim();
      if (parts.length >= 3 && /^\d+(\.\d+)?$/.test(last)) {
        timeout = Number(last);
        command = parts.slice(1, -1).join("|").trim();
      } else {
        command = parts.slice(1).join("|").trim();
      }
      if (!name) name = command.split(/\s+/).slice(0, 2).join(" ");
    }
    if (command) steps.push({ name, command, timeout });
  }
  return steps;
}

export const formatStepsText = (steps) =>
  (steps ?? []).map((s) => `${s.name || s.command} | ${s.command} | ${s.timeout ?? DEFAULT_TIMEOUT}`).join("\n");

export function parseCopyList(text) {
  const out = [];
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (!out.includes(line)) out.push(line);
  }
  return out;
}

export const formatCopyList = (list) => (list ?? []).join("\n");

export async function readConfigFiles(main, on = null) {
  const opts = { on };
  const [setupText, copyText] = await Promise.all([
    readTextFile(joinPath(main, SETUP_FILE), opts).catch(() => null),
    readTextFile(joinPath(main, COPY_FILE), opts).catch(() => null),
  ]);
  return {
    setup: parseSetup(setupText),
    copy: parseCopyList(copyText),
    rawSetup: setupText,
    rawCopy: copyText,
  };
}

// Writes only what changed. Remote machines are read-only from here (writeTextFile is local).
export async function saveConfigFiles(main, on, setup, copyList, raw = {}) {
  if (on) throw new Error("Editing worktree scripts on another machine isn't supported here; edit .herdr/ on that machine.");
  const clean = {};
  for (const key of SECTIONS) clean[key] = (setup?.[key] ?? []).map((s) => ({
    name: String(s.name ?? "").trim() || String(s.command ?? "").split(/\s+/).slice(0, 2).join(" "),
    command: String(s.command ?? "").trim(),
    timeout: Number(s.timeout) > 0 ? Number(s.timeout) : DEFAULT_TIMEOUT,
  })).filter((s) => s.command);
  const setupText = JSON.stringify(clean, null, 2) + "\n";
  const copyText = (copyList ?? []).length ? formatCopyList(copyList) + "\n" : "";
  const prevSetup = raw.rawSetup ?? null, prevCopy = raw.rawCopy ?? null;
  if (setupText !== prevSetup) await writeTextFile(joinPath(main, SETUP_FILE), setupText, prevSetup);
  if (copyText !== prevCopy && (copyText || prevCopy !== null)) await writeTextFile(joinPath(main, COPY_FILE), copyText, prevCopy);
  return { setupText, copyText };
}

// An ignored path or glob: `*` stays within a folder, `**` crosses folders, a plain
// path also matches everything inside that folder.
function globToRegExp(pattern) {
  let p = slash(pattern).replace(/^\.\/+/, "").replace(/^\/+/, "");
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!/[*?]/.test(p)) return new RegExp(`^${esc(p)}(?:/.*)?$`);
  let out = "^";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") {
        i++;
        if (p[i + 1] === "/") i++;
        out += ".*";
      } else out += "[^/]*";
    } else if (c === "?") out += "[^/]";
    else out += esc(c);
  }
  return new RegExp(out + "$");
}

export function matchesCopy(path, patterns) {
  const p = slash(path);
  return (patterns ?? []).some((pattern) => globToRegExp(pattern).test(p));
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function copyOne(exec, src, dst, on, platform) {
  if (!on && platform === "windows") {
    const cmd = `$ErrorActionPreference='Stop'; $p=Split-Path -Parent ${psQuote(dst)}; if ($p) { New-Item -ItemType Directory -Force -Path $p | Out-Null }; Copy-Item -LiteralPath ${psQuote(src)} -Destination ${psQuote(dst)} -Force`;
    const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", cmd], { timeout: 60000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "copy failed").trim().split(/\r?\n/)[0]);
    return;
  }
  const r = await exec("sh", ["-c", 'mkdir -p "$(dirname "$2")" && cp -p "$1" "$2"', "sh", src, dst], { on, timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "copy failed").trim().split(/\r?\n/)[0]);
}

async function runSteps(exec, steps, { cwd, on, platform, phase, onStep }) {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const verb = phase === "setup" ? "Setting up" : "Removing";
    onStep?.({ phase, index: i + 1, total: steps.length, name: step.name, label: `${verb}: ${step.name} (${i + 1}/${steps.length})` });
    const timeout = Math.max(1, Number(step.timeout) || DEFAULT_TIMEOUT) * 1000;
    const r = !on && platform === "windows"
      ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", step.command], { cwd, timeout })
      : await exec("sh", ["-c", step.command], { cwd, on, timeout });
    if (r.code !== 0) {
      const message = (r.stderr || r.stdout || `exit ${r.code}`).trim().split(/\r?\n/).slice(-3).join(" | ");
      throw new Error(`${step.name}: ${message}`);
    }
  }
}

// Copy ignored files and run on_created in the new worktree.
export async function bootstrapWorktree(exec, { main, worktree, on = null, platform = null, onStep = () => {} }) {
  const { setup, copy } = await readConfigFiles(main, on);
  let copied = 0;
  if (copy.length) {
    onStep({ phase: "copy", label: "Copying local files..." });
    const listed = await exec("git", ["-c", "core.quotePath=false", "ls-files", "-z", "--others", "--ignored", "--exclude-standard"], { cwd: main, on, timeout: 60000 });
    if (listed.code !== 0) throw new Error((listed.stderr || "git ls-files failed").trim());
    const files = (listed.stdout || "").split("\0").filter(Boolean);
    for (const rel of files) {
      if (!matchesCopy(rel, copy)) continue;
      onStep({ phase: "copy", label: `Copying ${rel}...` });
      await copyOne(exec, joinPath(main, rel), joinPath(worktree, rel), on, platform);
      copied++;
    }
  }
  await runSteps(exec, setup.on_created, { cwd: worktree, on, platform, phase: "setup", onStep });
  return { copied, steps: setup.on_created.length };
}

// before_remove runs in the worktree; after_remove runs in the main checkout.
export async function teardownWorktree(exec, { main, worktree, on = null, platform = null, phase, onStep = () => {} }) {
  const { setup } = await readConfigFiles(main, on);
  const steps = setup[phase] ?? [];
  await runSteps(exec, steps, { cwd: phase === "after_remove" ? main : worktree, on, platform, phase, onStep });
  return { steps: steps.length };
}
