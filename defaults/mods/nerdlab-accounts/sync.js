// NerdLab: an account's folder (`<app home>/claude-accounts/<id>`, its CLAUDE_CONFIG_DIR).
// It signs in on its own; the rest comes from ~/.claude:
// - folders are linked (LINKED), so skills, plugins and sessions are the same ones, and
//   every mod that looks for sessions in ~/.claude keeps finding them;
// - settings.json, CLAUDE.md and the MCP servers of ~/.claude.json are copied again when
//   they change there. What you change inside an account stays until then.
// Nothing here writes to ~/.claude, and credentials are never read.

import { appHome, exec, home, window } from "nerdlab";
import { exists, mkdir, readFile, writeFile } from "fs/promises";

const LINKED = ["projects", "sessions", "skills", "plugins", "commands", "agents", "output-styles"];
const COPIED = ["settings.json", "CLAUDE.md"];
const windows = () => window()?.platform === "windows";
const join = (...parts) => (windows() ? parts.join("/").replace(/\//g, "\\") : parts.join("/"));
const read = async (path) => ((await exists(path)) ? readFile(path, "utf8") : null);
const json = (text) => { try { return JSON.parse(text ?? "{}") ?? {}; } catch { return null; } };

export const usual = () => join(home(), ".claude");
export const folderOf = (id) => join(appHome(), "claude-accounts", id);

// A short fingerprint: enough to tell that a file changed.
export function mark(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}-${h.toString(36)}`;
}

// The account's .claude.json with the usual one's MCP servers, or null when there's nothing to add.
export function withServers(own, source) {
  const servers = source?.mcpServers;
  if (!own || !servers || !Object.keys(servers).length) return null;
  return { ...own, mcpServers: { ...(own.mcpServers ?? {}), ...servers } };
}

async function link(dir) {
  const missing = [];
  for (const name of LINKED) {
    if ((await exists(join(usual(), name))) && !(await exists(join(dir, name)))) missing.push(name);
  }
  if (!missing.length) return;
  const quote = (s) => `'${s.replace(/'/g, "''")}'`;
  const r = windows()
    ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference='Stop'; "
      + missing.map((n) => `New-Item -ItemType Junction -Path ${quote(join(dir, n))} -Target ${quote(join(usual(), n))} | Out-Null`).join("; ")])
    : await exec("sh", ["-c", 'for n in "$@"; do ln -s "$HOME/.claude/$n" "$0/$n" || exit 1; done', dir, ...missing]);
  if (r.code !== 0) throw new Error(`couldn't link ~/.claude's folders: ${(r.stderr ?? "").trim().split(/\r?\n/)[0]}`);
}

export async function sync(id) {
  const dir = folderOf(id);
  await mkdir(dir, { recursive: true });
  await link(dir);
  const notes = join(dir, ".nerdlab-sync.json");
  const before = json(await read(notes)) ?? {}, now = { ...before };
  for (const name of COPIED) {
    const text = await read(join(usual(), name));
    if (text === null || before[name] === mark(text)) continue;
    await writeFile(join(dir, name), text);
    now[name] = mark(text);
  }
  const source = json(await read(join(home(), ".claude.json")));
  const servers = mark(JSON.stringify(source?.mcpServers ?? {}));
  if (before.mcpServers !== servers) {
    const path = join(dir, ".claude.json");
    const next = withServers(json(await read(path)), source);
    if (next) await writeFile(path, JSON.stringify(next, null, 2));
    now.mcpServers = servers;
  }
  if (JSON.stringify(now) !== JSON.stringify(before)) await writeFile(notes, JSON.stringify(now));
}

// Who is signed in there: { signedIn, email }. Only looks whether the credentials file exists.
export async function who(id) {
  const dir = id ? folderOf(id) : usual();
  const account = json(await read(id ? join(dir, ".claude.json") : join(home(), ".claude.json")).catch(() => null))?.oauthAccount;
  const signedIn = windows() ? await exists(join(dir, ".credentials.json")) : Boolean(account);
  return { signedIn, email: signedIn ? account?.emailAddress ?? null : null };
}
