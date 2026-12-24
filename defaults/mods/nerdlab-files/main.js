// NerdLab: the Files panel plus file actions, editing and previews.
// upstream.js is the base class (the plain tree, a frozen copy of
// defaults/mods/files/main.js); everything NerdLab adds lives in this file.
//
// - Right-click a row, or the empty tree, for its menu. With the tree focused:
//   ↑/↓ move, →/← open and close folders, Enter opens, F2 renames, Delete
//   moves to the Recycle Bin, Ctrl+C / Ctrl+X / Ctrl+V copy, cut and paste files.
// - Text files open editable; Ctrl+S saves. Unsaved edits stay per file while
//   the app runs (● marks them). Markdown and HTML open in Preview (Code shows
//   the text); images show.
// - PDFs show as page images (Windows' own PDF renderer, in pages.ps1): the
//   first pages as soon as they're drawn, the rest follow; a file opened again
//   unchanged shows the pages drawn before. HTML Preview (web.ps1): Microsoft
//   Edge shows the editor's text in a window the preview's size, so the page's
//   responsive rules apply, and it's drawn again when the panel's width changes:
//   web.ps1 stays up as a small local server with Edge open, so the part in
//   sight shows in a moment; the header's arrow opens it in the default browser.
// - Word and PowerPoint files show as pages too: Microsoft Office (or
//   LibreOffice) turns them into a PDF first, read-only and with macros off.
//   Excel files (sheets.ps1, no Office needed for .xlsx) and CSV/TSV show as
//   a table with column letters and row numbers.
// - Markdown Preview draws ```mermaid blocks as diagrams (idea from Warp):
//   mermaid.ps1, with mermaid.js in Edge; tables are the Markdown view's own.
// - Ctrl+click a file path in a terminal (link.js): the file opens here, at
//   its line, even when it's outside the panel's folder.
// - The header's dock buttons put the panel on the right, on the left, or
//   maximized over the work area: the layout's files_dock option, saved in
//   settings.json like Settings > Look does (nerdlab/layout/generate.py).
//   ← from a file back to the list returns the panel to its narrowest width.
// - Search in files (header's magnifier, Ctrl+F / Ctrl+Shift+F in the tree, or
//   the view menu): ripgrep when installed, else git grep, else PowerShell;
//   matches grouped by file; a click opens the file at that line.
// - Find and replace in the open file (header's magnifier, Ctrl+F / Ctrl+H in
//   the editor): next/previous, match case, Replace and All. Editable files only
//   for replacing.
// - Right-click a file > Ask agent about this file… (or the header's chat
//   button in the viewer, and in the Changes panel): opens the prompt composer
//   (nerdlab-compose) with that file already mentioned as @path.
// - Ideas from herdr-powertools: icons by file type (icons.js; Settings > Look >
//   File icons), a dot on folders with changes inside, drag a row onto a
//   terminal to paste its path, and in the editor a strip of the lines changed
//   since the last commit (diff.js) with a ±N button that goes to the next one.
// - Ideas from herdr-mIDE: names colored by their git status, git-ignored files
//   dimmed, deleted files struck through with a Restore in their menu, files
//   dropped from Explorer copied into a folder (rows of the tree are moved), Open
//   in VS Code / Cursor / Windsurf / Zed, a folder in a new tab, and the header's
//   view button: hide git-ignored files, only changed files, word wrap, Go to file. Ctrl+P in the tree (Ctrl+Alt+P anywhere) is nerdlab-goto.
// Actions, editing and image previews work on this computer on Windows. On
// another machine, or with WSL, the panel stays read-only like Herdr's.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input, TextView, Scrollbar, ScrollHandle, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, writeTextFile, theme, settings, window, props,
  openOverlay, closeOverlay, notify, shared, setShared, appHome, checking, layoutOptions, run, layout } from "nerdlab";
import Files from "./upstream.js";

// Back from a file to the list, the panel goes back to its narrowest width: the file was what it got widened for.
// Only a panel sized in px (not maximized) and only in layouts whose side panel is the "panel" node.
function narrowPanel() {
  const find = (n) => (n?.id === "panel" ? n : (n?.children ?? []).reduce((f, c) => f ?? find(c), null));
  const panel = find(layout());
  if (panel?.size?.px != null && panel.min != null && panel.size.px > panel.min) run("layout.resize", { id: "panel", px: panel.min });
}
import { fileIcon, folderIcon } from "./icons.js";
import * as diff from "./diff.js";

// Copies of upstream.js helpers, which it keeps to itself.
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const TOTAL = 5000;

const SELF = "nerdlab-files";
// NERDLAB: the look of the nerds-* mods (notched pixel frames, square controls, their font), for the layouts whose Files
// block asks for it with `props: { frame: "pixel" }`. Other layouts keep the plain look. Its popups get the same prop.
const PIXEL_FONT = "JetBrains Mono";
let pixel = false; // set as each render starts
const wantsPixel = () => (pixel = props()?.frame === "pixel");
const round = (px) => (pixel ? 0 : px);
const notch = (c, [l, r, t, b]) => [
  div().absolute().left(l + 2).right(r + 2).top(t).bottom(b).bg(c),
  div().absolute().left(l).right(r).top(t + 2).bottom(b + 2).bg(c),
];
const box = (frame, fill, shadow) => [...notch(shadow, [2, 0, 2, 0]), ...notch(frame, [0, 2, 0, 2]), ...notch(fill, [2, 4, 2, 4])];
// A control's pixel frame, behind what is added to it next; `on`: pressed or chosen.
const framed = (el, t, on) => (pixel ? el.relative().children(box(t.surface, on ? t.selected : t.chrome, t.surface)) : el);
const framePopup = () => (pixel ? { frame: "none" } : {});
const popupProps = (extra) => (pixel ? { ...extra, frame: "pixel" } : extra);
const CLIPBOARD = "nerdlab-files.clipboard"; // { paths: [absolute], cut } — files to paste
const CHANGED = "nerdlab-files.changed"; // bumped after each action so every copy re-renders
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg"]);
const OFFICE = new Set(["doc", "docx", "rtf", "odt", "ppt", "pptx", "odp"]); // pages, through a PDF
const SHEETS = new Set(["xlsx", "xlsm", "xls", "ods"]); // a table, through sheets.ps1
const DELIMITED = { csv: ",", tsv: "\t" }; // a table, read here
const OPEN = "nerdlab-files.open"; // { path, line, column, at }: link.js asks the panel to show a file
const BAD_NAME = /[\\/:*?"<>|]/;
const PREFS = "nerdlab-files.prefs"; // { hideIgnored, onlyChanged, wrap }: the view button's choices
const pref = (name) => Boolean(shared(PREFS)?.[name]);
const setPref = (name, value) => setShared(PREFS, { ...(shared(PREFS) ?? {}), [name]: value });
// Programs that open a file or a folder, looked for once on this computer (findEditors).
const EDITORS = [["code", "VS Code"], ["cursor", "Cursor"], ["windsurf", "Windsurf"], ["zed", "Zed"]];
const markColor = (t, mark) => (mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked);
// Change marks: no marks, how soon after a key they're worked out again, how often HEAD is looked at.
const NO_MARKS = { marks: [], lines: 1 };
const MARK_AFTER = 200, HEAD_EVERY = 3000;
// One VM runs every copy of this mod: the panel and its popups share this.
const bus = globalThis[Symbol.for("nerdlab.files")] ??= { seq: 0, events: [], jobs: [], opens: [], worker: null };
// Page previews: the first pages, then the rest in batches of this many, up to the most shown.
const FIRST_PAGES = 2, PAGE_BATCH = 8, MOST_PAGES = 40;
// Folders whose tree the panel keeps after leaving them (refresh), the latest ones.
const REMEMBERED = 20;
// Search in files: at most this many files, matches per file and matches in total.
const SEARCH_FILES = 80, SEARCH_PER_FILE = 25, SEARCH_TOTAL = 300;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const local = (on) => !on && window()?.platform === "windows" && !settings()?.wsl;
const native = (p) => (/^([A-Za-z]:|\\\\)/.test(p) ? p.replace(/\//g, "\\") : p);
const trimmed = (p) => native(p).replace(/\\+$/, "");
const same = (a, b) => trimmed(a).toLowerCase() === trimmed(b).toLowerCase();
const inside = (p, folder) => trimmed(p).toLowerCase().startsWith(trimmed(folder).toLowerCase() + "\\");
const rebase = (p, from, to) => trimmed(to) + trimmed(p).slice(trimmed(from).length);
const baseName = (p) => native(p).split(/[\\/]/).filter(Boolean).pop() ?? p;
const parentAbs = (p) => trimmed(p).replace(/\\[^\\]*$/, "");
const parentOf = (rel) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");
const joinAbs = (folder, name) => `${trimmed(folder)}\\${name}`;
const message = (e) => String(e?.message ?? e);
const absolute = (p) => /^([A-Za-z]:[\\/]|\\\\|\/)/.test(p);
const extOf = (p) => (/\.([^.\\/]+)$/.exec(p ?? "")?.[1] ?? "").toLowerCase();
// A file path as the prompt composer's @ mention after the focused terminal's
// folder, quoted when it has spaces (same rule as nerdlab-compose).
function mentionOf(abs) {
  const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  const a = norm(abs), c = norm(focused()?.cwd);
  const rel = c && a.toLowerCase().startsWith(c.toLowerCase() + "/") ? a.slice(c.length + 1) : a;
  return "@" + (/\s/.test(rel) ? `"${rel}"` : rel) + " ";
}
function askAgentAbout(abs) {
  if (abs) openOverlay({ mod: "nerdlab-compose", kind: "dialog", width: 640, props: { text: mentionOf(abs) } });
}
// UTF-16 offset of a 1-based line and column, as the editor counts.
function offsetOf(text, line, column) {
  let at = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf("\n", at);
    if (next < 0) return text.length;
    at = next + 1;
  }
  const end = text.indexOf("\n", at);
  return Math.min(at + Math.max(0, (column ?? 1) - 1), end < 0 ? text.length : end);
}
// CSV/TSV rows: quoted fields may hold the delimiter, quotes ("") and line breaks.
function delimited(text, sep, maxRows = 5000) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length && rows.length < maxRows; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === sep) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
// Excel's column names: A … Z, AA, AB …
const letters = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const previewDir = () => `${appHome()}/mods/${SELF}/.preview`;
const HTML = /\.html?$/i;

// The folder's file:// URL, so a copy of the page elsewhere still finds its images and styles.
const folderUrl = (abs) => {
  const parts = parentAbs(abs).split("\\");
  if (abs.startsWith("\\\\")) return `file://${parts.slice(2).map(encodeURIComponent).join("/")}/`;
  return `file:///${parts.map((part, i) => (i === 0 ? part : encodeURIComponent(part))).join("/")}/`;
};
// The page as Edge should show it: links and images relative to the real file.
// The byte order mark makes Edge read it as the UTF-8 the editor holds.
function pageCopy(text, abs) {
  const add = `<base href="${folderUrl(abs)}">`;
  const head = /<head(\s[^>]*)?>/i, doctype = /^\s*<!doctype[^>]*>/i;
  const page = head.test(text) ? text.replace(head, (m) => m + add) : doctype.test(text) ? text.replace(doctype, (m) => m + add) : add + text;
  return "﻿" + page;
}

// Single-quoted PowerShell text; PowerShell also reads curly single quotes as quotes.
const q = (s) => "'" + String(s).replace(/['‘’‚‛]/g, "$&$&") + "'";
async function ps(script) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $ErrorActionPreference = 'Stop'; " + script], { timeout: 120000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "PowerShell failed").trim().split(/\r?\n/)[0].replace(/^[\w-]+ : /, ""));
  return r.stdout;
}

const ops = {
  async newFile(folder, name) {
    const p = joinAbs(folder, name);
    await ps(`New-Item -ItemType File -Path ${q(p)} | Out-Null`);
    return p;
  },
  async newFolder(folder, name) {
    const p = joinAbs(folder, name);
    await ps(`New-Item -ItemType Directory -Path ${q(p)} | Out-Null`);
    return p;
  },
  async rename(p, name) {
    await ps(`Rename-Item -LiteralPath ${q(trimmed(p))} -NewName ${q(name)}`);
    return joinAbs(parentAbs(p), name);
  },
  async trash(p) {
    await ps(`Add-Type -AssemblyName Microsoft.VisualBasic; $p = ${q(trimmed(p))}; $fs = [Microsoft.VisualBasic.FileIO.FileSystem]; `
      + `if (Test-Path -LiteralPath $p -PathType Container) { $fs::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } `
      + `else { $fs::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }`);
  },
  // Copies (or moves) each path into folder; a copy beside its original gets " - copy".
  async paste(paths, folder, cut) {
    const out = await ps(`$dest = ${q(trimmed(folder))}; $cut = ${cut ? "$true" : "$false"}; $out = @(); `
      + `foreach ($src in @(${paths.map(p => q(trimmed(p))).join(", ")})) { `
      + `$name = Split-Path -Leaf $src; $target = Join-Path $dest $name; `
      + `if ($cut -and ((Split-Path -Parent $src) -eq $dest)) { $out += $src; continue }; `
      + `if (($dest + '\\').StartsWith($src + '\\', [StringComparison]::OrdinalIgnoreCase)) { throw "Can't put $name inside itself" }; `
      + `if (Test-Path -LiteralPath $target) { `
      + `if ($cut) { throw "$name already exists there" }; `
      + `$folder = Test-Path -LiteralPath $src -PathType Container; `
      + `$base = if ($folder) { $name } else { [IO.Path]::GetFileNameWithoutExtension($name) }; `
      + `$ext = if ($folder) { '' } else { [IO.Path]::GetExtension($name) }; `
      + `$i = 1; do { $target = Join-Path $dest ($base + $(if ($i -eq 1) { ' - copy' } else { " - copy ($i)" }) + $ext); $i++ } while (Test-Path -LiteralPath $target) }; `
      + `if ($cut) { Move-Item -LiteralPath $src -Destination $target } else { Copy-Item -LiteralPath $src -Destination $target -Recurse }; `
      + `$out += $target }; ConvertTo-Json -Compress -InputObject @($out)`);
    return JSON.parse(out.trim() || "[]");
  },
  async open(p) { await ps(`Invoke-Item -LiteralPath ${q(trimmed(p))}`); },
  // A deleted file or folder back as the last commit has it, a staged deletion too.
  async restore(root, rel, on) {
    const r = await exec("git", ["--literal-pathspecs", "restore", "--source=HEAD", "--staged", "--worktree", "--", rel], { cwd: root, on, timeout: 60000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "git restore failed").trim().split(/\r?\n/)[0].replace(/^(fatal|error): /, ""));
  },
  // An editor's launcher (code.cmd, zed.exe…): it starts the editor and returns.
  async openIn(program, p) {
    const r = await exec(program, [trimmed(p)], { timeout: 30000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${baseName(program)} failed`).trim().split(/\r?\n/)[0]);
  },
  async reveal(p) { await ps(`Start-Process explorer.exe -ArgumentList ('/select,"{0}"' -f ${q(trimmed(p))})`); },
  // gpui loads images from the app's folder only, so a preview is a copy there.
  // Unique names, because gpui caches images by path.
  async preview(p, ext) {
    const name = `${Date.now()}.${ext}`;
    await ps(`$src = ${q(trimmed(p))}; if ((Get-Item -LiteralPath $src).Length -gt 26214400) { throw 'over 25 MB' }; `
      + `New-Item -ItemType Directory -Force -Path ${q(native(previewDir()))} | Out-Null; `
      + `Copy-Item -LiteralPath $src -Destination ${q(native(`${previewDir()}/${name}`))} -Force`);
    return `mods/${SELF}/.preview/${name}`;
  },
  // A PDF's pages as images in the preview folder: `max` of them from page `from`.
  // Later batches pass the `pdf` and `stamp` the first returned.
  // `width`: the panel's, in logical pixels; pages are drawn at twice that, for sharp text.
  // `since`: the source's write time when last drawn; { same: true } if it's still that.
  async pages(kind, abs, width, { from = 0, max = MOST_PAGES, pdf = null, stamp = String(Date.now()), since = null } = {}) {
    const dir = native(previewDir());
    const flag = pdf || kind === "pdf" ? "-Pdf" : "-Office", file = pdf ?? trimmed(abs);
    const out = await script("pages.ps1", [flag, file, "-Out", dir, "-Stamp", stamp, "-From", String(from), "-Max", String(max),
      "-Width", String(Math.min(3200, width * 2)), ...(since ? ["-Since", since] : [])]);
    if (out.same) return out;
    return { list: out.pages.map((name) => `mods/${SELF}/.preview/${name}`), ratios: out.ratios, total: out.total,
      pdf: out.pdf, modified: out.modified, stamp };
  },
  // An HTML file too long for the editor (mods read up to 1 MiB of text): PowerShell makes the
  // copy Edge shows, as pageCopy does. { file, key: changes with the file, start: its first text }.
  async longPage(abs) {
    const file = native(`${previewDir()}/${Date.now()}.html`);
    const out = await ps(`$src = Get-Item -LiteralPath ${q(trimmed(abs))}; if ($src.Length -gt 26214400) { throw 'over 25 MB' }; `
      + `$text = [IO.File]::ReadAllText($src.FullName, [Text.UTF8Encoding]::new($false, $true)); `
      + `$m = [regex]::Match($text, '(?i)<head(\\s[^>]*)?>'); if (-not $m.Success) { $m = [regex]::Match($text, '(?i)^\\s*<!doctype[^>]*>') }; `
      + `New-Item -ItemType Directory -Force -Path ${q(native(previewDir()))} | Out-Null; `
      + `[IO.File]::WriteAllText(${q(file)}, $text.Insert($m.Index + $m.Length, ${q(`<base href="${folderUrl(abs)}">`)}), [Text.UTF8Encoding]::new($true)); `
      + `ConvertTo-Json -Compress -InputObject @{ key = "$($src.LastWriteTimeUtc.Ticks) $($src.Length)"; start = $text.Substring(0, [Math]::Min($text.Length, 400000)) }`);
    return { file, ...JSON.parse(out.trim()) };
  },
  // An HTML page (the editor's text) as a browser `width` × `height` shows it, in strips.
  // The same text keeps its copy, so Edge (which stays open) only lays it out again.
  // `from`, `max` and `stamp` as for pages: the strips in sight first, then the rest.
  // `copy`: the page's copy when it's already made (longPage).
  async web(abs, text, width, height, { from = 0, max = MOST_PAGES, stamp = String(Date.now()), copy = null } = {}) {
    const dir = native(previewDir());
    let file = copy ?? (bus.webPage?.abs === abs && bus.webPage.text === text ? bus.webPage.file : null);
    if (!file) {
      file = `${dir}\\${stamp}.html`;
      await webServer(false); // it makes the folder
      await writeTextFile(file, pageCopy(text, abs), null);
      bus.webPage = { abs, text, file };
    }
    const ask = async (fresh) => {
      const { port, token } = await webServer(fresh);
      const query = Object.entries({ token, html: file, width, height, from, max, stamp })
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
      return exec("curl.exe", ["-s", "-S", "--max-time", "90", `http://127.0.0.1:${port}/?${query}`], { timeout: 100000 });
    };
    let r = await ask(false);
    if ([7, 52, 56].includes(r.code)) r = await ask(true); // the server is gone (idle, or the app restarted): start it again
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "curl failed").trim().split(/\r?\n/)[0]);
    const out = JSON.parse(r.stdout.trim());
    if (out.error) throw new Error(out.error);
    return { list: out.pages.map((name) => `mods/${SELF}/.preview/${name}`), ratios: out.ratios, total: out.total, stamp };
  },
  // A spreadsheet's sheets as rows of text: { sheets: [{ name, rows, more }] }.
  async sheets(abs) {
    return script("sheets.ps1", ["-File", trimmed(abs), "-Out", native(previewDir()), "-Stamp", String(Date.now())]);
  },
};

// A folder's entries through cmd's dir: ~70 ms, where upstream's PowerShell takes
// 1–3 s per folder. The folder is the working directory, so its name never goes
// through cmd's parser. chcp only applies to a cmd started after it (UTF-8 names),
// hence the inner cmd. "?" can't be in a file name: it splits folders from files.
// Folder links count as folders even when their target is gone.
async function fastDirectory(path) {
  const r = await exec("cmd", ["/d", "/c", "chcp 65001>nul & cmd /d /c dir /b /a:d ^& echo ? ^& dir /b /a:-d"], { cwd: native(path) });
  const lines = r.stdout.split(/\r?\n/), split = lines.findIndex(l => l.trim() === "?");
  if (split < 0) throw new Error(r.stderr || "Cannot list this folder");
  const entry = (dir) => (name) => ({ name, dir });
  return [...lines.slice(0, split).filter(n => n && n !== ".git").map(entry(true)),
    ...lines.slice(split + 1).filter(Boolean).map(entry(false))].slice(0, 501);
}

// Whether a local folder is gone: its parent lists without it, or is gone too.
// A parent too big to list whole counts as having it.
async function missing(abs) {
  const folder = trimmed(abs), parent = parentAbs(folder);
  if (!parent || parent === folder) return false;
  let entries;
  try { entries = await fastDirectory(/^[A-Za-z]:$/.test(parent) ? parent + "\\" : parent); }
  catch { return missing(parent); }
  const name = baseName(folder).toLowerCase();
  return entries.length <= 500 && !entries.some(e => e.dir && e.name.toLowerCase() === name);
}

// The HTML preview's server (web.ps1): started once per app run, asked with curl after. Copies share
// where it answers, not the start under way: that one never ends if its panel closes meanwhile.
let starting = null;
async function webServer(fresh) {
  if (fresh) bus.web = null;
  if (bus.web) return bus.web;
  starting ??= script("web.ps1", ["-Start", "-Out", native(previewDir())]).finally(() => { starting = null; });
  return (bus.web = await starting);
}

// Runs one of this mod's scripts and reads the JSON it prints.
async function script(name, args) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", native(`${appHome()}/mods/${SELF}/${name}`), ...args], { timeout: 180000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "PowerShell failed").trim().split(/\r?\n/)[0].replace(/^[\w-]+ : /, ""));
  return JSON.parse(r.stdout.trim());
}

// Search in files. `rg` (if installed) is fastest; else `git grep` in a
// repository; else PowerShell walks the folder. Every engine prints
// `path:line:text` (ripgrep: `path:line:column:text`), read into groups by file.
function parseFound(text, withColumn) {
  const files = new Map();
  let total = 0, limited = false;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw) continue;
    if (total >= SEARCH_TOTAL) { limited = true; break; }
    // Non-greedy path: the line's own text can hold ":12:34" too.
    const m = withColumn ? /^(.+?):(\d+):(\d+):(.*)$/.exec(raw) : /^(.+?):(\d+):(.*)$/.exec(raw);
    if (!m) continue;
    const rel = m[1].replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
    if (!rel) continue;
    let group = files.get(rel);
    if (!group) {
      if (files.size >= SEARCH_FILES) { limited = true; break; }
      group = { rel, matches: [] };
      files.set(rel, group);
    }
    if (group.matches.length >= SEARCH_PER_FILE) { limited = true; continue; }
    const line = Number(m[2]), column = withColumn ? Number(m[3]) : 1;
    group.matches.push({ line, column, text: (withColumn ? m[4] : m[3]).slice(0, 600) });
    total++;
  }
  const groups = [...files.values()];
  const flat = groups.flatMap(g => g.matches.map(m => ({ rel: g.rel, line: m.line, column: m.column })));
  return { groups, flat, limited };
}

async function searchInFiles(root, on, query, caseSensitive) {
  if (!local(on)) throw new Error("Search works on this computer only");
  const cwd = native(root), timeout = 45000;
  try {
    const r = await exec("rg", ["--vimgrep", "--no-heading", "--color", "never", "--no-messages", "-F", caseSensitive ? "-s" : "-i",
      "--max-count", String(SEARCH_PER_FILE), "--max-filesize", "2M", "--glob", "!**/node_modules/**", "--glob", "!**/.git/**",
      "-e", query, "."], { cwd, timeout });
    if (r.code === 0 || r.code === 1) return parseFound(r.stdout, true);
  } catch { /* ripgrep is not installed: try git grep */ }
  try {
    const r = await exec("git", ["--no-optional-locks", "-c", "color.grep=never", "grep", "-n", "-I", "-F",
      ...(caseSensitive ? [] : ["-i"]), "--untracked", "--no-color", "-e", query, "--", "."], { cwd, timeout });
    if (r.code === 0 || r.code === 1) return parseFound(r.stdout, false);
  } catch { /* not a git folder */ }
  const ps = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $ErrorActionPreference = 'SilentlyContinue'; "
    + `$root = ${q(native(root))}; $pat = ${q(query)}; $cs = ${caseSensitive ? "$true" : "$false"}; `
    + "$files = Get-ChildItem -LiteralPath $root -Recurse -File -Force -ErrorAction SilentlyContinue | Where-Object { $_.Length -lt 2097152 -and $_.FullName -notmatch '\\\\(?:\\.git|node_modules)\\\\' } | Select-Object -First 3000; "
    + "foreach ($f in $files) { $rel = $f.FullName.Substring($root.Length).TrimStart('\\','/').Replace('\\','/'); $n = 0; "
    + "foreach ($h in (Select-String -LiteralPath $f.FullName -SimpleMatch -Pattern $pat -CaseSensitive:$cs -ErrorAction SilentlyContinue | Select-Object -First 25)) { "
    + "if ($n -ge 25) { break }; '{0}:{1}:1:{2}' -f $rel, $h.LineNumber, $h.Line; $n++ } }";
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { cwd, timeout });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "Search failed").trim().split(/\r?\n/)[0]);
  return parseFound(r.stdout, true);
}

// Sets one of the shown layout's options in settings.json the way Settings
// does: read, change, write back only if nobody changed it meanwhile.
async function setLayoutOption(key, value) {
  const file = `${appHome()}/settings.json`, name = shared("layout") ?? "main";
  let error;
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await readTextFile(file);
    const person = raw ? JSON.parse(raw) : {};
    if (!person || typeof person !== "object" || Array.isArray(person)) throw new Error("settings.json has errors: fix it first");
    const layouts = person.layouts && typeof person.layouts === "object" ? person.layouts : {};
    const mine = layouts[name] && typeof layouts[name] === "object" ? layouts[name] : {};
    person.layouts = { ...layouts, [name]: { ...mine, [key]: value } };
    try {
      await writeTextFile(file, JSON.stringify(person, null, 2) + "\n", raw);
      return;
    } catch (e) { error = e; }
  }
  throw error;
}

// Tells every copy what changed (they re-render through setShared).
function post(event) {
  bus.events.push({ ...event, seq: ++bus.seq });
  if (bus.events.length > 100) bus.events.splice(0, bus.events.length - 100);
  setShared(CHANGED, bus.seq);
}

// Work a popup starts runs in the panel's task: closing a popup cancels its own, and a promise the
// popup settles would make what follows the popup's too. So the panel starts it when it draws (startJobs).
// `list`: bus.jobs run one after another; bus.opens (opening a program) wait for nothing.
function enqueue(job, list = bus.jobs) {
  list.push(job);
  setShared(CHANGED, ++bus.seq);
}
async function attempt(job) {
  try { await job(); } catch (e) { notify({ title: "File action failed", body: message(e), level: "error" }); }
}

async function paste(folder) {
  const clip = shared(CLIPBOARD);
  if (!clip?.paths?.length) return;
  const made = await ops.paste(clip.paths, folder, clip.cut);
  if (clip.cut) {
    setShared(CLIPBOARD, null);
    clip.paths.forEach((p, i) => made[i] && !same(p, made[i]) && post({ moved: [p, made[i]] }));
  }
  if (made.length) post({ reveal: made[made.length - 1] });
}

// Files dropped on the tree: copied in from elsewhere, moved when they're already in the
// panel's folder (a row dragged onto another folder).
async function drop(paths, folder, root) {
  const within = paths.filter(p => inside(p, root)), from = paths.filter(p => !inside(p, root));
  const moved = within.length ? await ops.paste(within, folder, true) : [];
  within.forEach((p, i) => moved[i] && !same(p, moved[i]) && post({ moved: [p, moved[i]] }));
  const copied = from.length ? await ops.paste(from, folder, false) : [];
  const last = [...moved, ...copied].pop();
  if (last) post({ reveal: last });
}

// The editors installed here, as [{ id, path }] (path: its launcher).
async function findEditors() {
  const out = await ps(`$found = @(); foreach ($n in @(${EDITORS.map(([id]) => q(id)).join(", ")})) { `
    + `$c = Get-Command $n -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; `
    + `if ($c) { $found += @{ id = $n; path = $c.Source } } }; ConvertTo-Json -Compress -InputObject @($found)`);
  return JSON.parse(out.trim() || "[]");
}

// The header's view button: choices kept in shared state, and Go to file.
function viewItems() {
  const toggle = (name, label) => ({ label, check: pref(name), run: () => setPref(name, !pref(name)) });
  return [
    [toggle("hideIgnored", "Hide git-ignored files"), toggle("onlyChanged", "Only changed files")],
    [toggle("wrap", "Word wrap")],
    [
      { label: "Go to file…", keys: "Ctrl+Alt+P", run: () => run("mod.open", { name: "nerdlab-goto" }) },
      { label: "Search in files…", keys: "Ctrl+Shift+F", run: () => post({ search: true }) },
    ],
  ];
}

function menuItems(p) {
  if (p.view) return viewItems();
  const tg = p.target, acts = local(p.on), folder = tg.dir ? tg.abs : parentAbs(tg.abs);
  const ask = (kind, target) => () => openOverlay({ mod: SELF, kind: "dialog", width: 420, ...framePopup(), props: popupProps({ nerdlab: "ask", ask: kind, target }) });
  const job = (fn) => () => enqueue(fn), open = (fn) => () => enqueue(fn, bus.opens);
  const copies = [
    { label: "Copy path", run: (cx) => cx.write_to_clipboard(native(tg.abs)) },
    { label: "Copy relative path", run: (cx) => cx.write_to_clipboard(native(tg.rel)) },
  ];
  // A file git says was deleted: only bringing it back.
  if (tg.deleted) return [
    [{ label: tg.dir ? "Restore folder" : "Restore file", run: job(async () => { await ops.restore(p.root, tg.rel, p.on); post({ reveal: tg.abs }); }) }],
    copies,
  ];
  const groups = [];
  if (!tg.root && acts) groups.push([
    { label: tg.dir ? "Open in Explorer" : "Open with default app", run: open(() => ops.open(tg.abs)) },
    { label: "Reveal in Explorer", run: open(() => ops.reveal(tg.abs)) },
  ]);
  const opens = (acts ? bus.editors ?? [] : []).map(({ id, path }) =>
    ({ label: `Open in ${EDITORS.find(([e]) => e === id)?.[1] ?? id}`, run: open(() => ops.openIn(path, tg.abs)) }));
  if (tg.dir) opens.push({ label: "Open in new tab", run: () => run("tab.new", { name: baseName(tg.abs), folder: tg.abs }) });
  if (opens.length) groups.push(opens);
  if (!tg.root && !tg.dir) groups.push([{ label: "Ask agent about this file…", run: () => askAgentAbout(tg.abs) }]);
  if (acts) groups.push([
    { label: "New file…", run: ask("newFile", { abs: folder, dir: true }) },
    { label: "New folder…", run: ask("newFolder", { abs: folder, dir: true }) },
  ]);
  const edit = [];
  if (!tg.root && acts) edit.push(
    { label: "Rename…", keys: "F2", run: ask("rename", tg) },
    { label: "Cut", keys: "Ctrl+X", run: () => setShared(CLIPBOARD, { paths: [tg.abs], cut: true }) },
    { label: "Copy", keys: "Ctrl+C", run: () => setShared(CLIPBOARD, { paths: [tg.abs], cut: false }) },
  );
  if (acts && shared(CLIPBOARD)?.paths?.length) edit.push({ label: "Paste", keys: "Ctrl+V", run: job(() => paste(folder)) });
  if (edit.length) groups.push(edit);
  if (!tg.root) groups.push(copies);
  else groups.push([{ label: "Refresh", run: () => post({}) }]);
  if (!tg.root && acts) groups.push([{ label: "Move to Recycle Bin", keys: "Del", danger: true, run: ask("trash", tg) }]);
  return groups;
}

export default class ProFiles extends Files {
  init(p, cx) {
    this.ui = props()?.nerdlab; // "menu" or "ask": this copy is one of the panel's popups
    this.handle = cx.focus_handle();
    if (this.ui) return this.initPopup(cx);
    this.drafts = new Map(); // native absolute path → { text, original }: unsaved edits
    this.visible = [];
    this.search = null; // { input, query, caseSensitive, groups, flat, at, ... }: Search in files
    this.finder = null; // { find, rep, query, caseSensitive, matches, at }: Find and replace
    this.searchScroll = ScrollHandle.new();
    this.seen = bus.seq;
    super.init(p, cx);
    if (!checking() && local(null)) {
      bus.pages = new Map(); // native absolute path → { width, text, modified, pages }: previews drawn whole
      bus.webPage = null; // { abs, text, file }: the HTML copy Edge has open
      ps(`Remove-Item -Path ${q(native(previewDir()) + "\\*")} -Force -Recurse -ErrorAction SilentlyContinue`).catch(() => {});
    }
    if (!checking() && local(null) && !bus.editors) {
      findEditors().then(list => { bus.editors = list; }, () => { bus.editors = []; });
    }
  }

  // ---- The popups: a context menu and a name / confirm dialog ----

  initPopup(cx) {
    this.handle.focus();
    this.at = 0;
    const p = props();
    if (this.ui === "menu") {
      this.groups = menuItems(p);
      this.actions = this.groups.flat();
      return;
    }
    if (p.ask === "trash") return;
    const value = p.ask === "rename" ? baseName(p.target.abs) : "";
    this.input = InputState.new({ value });
    const dot = p.ask === "rename" && !p.target.dir ? value.lastIndexOf(".") : -1;
    this.input.set_selected_range({ start: 0, end: dot > 0 ? dot : value.length });
    this.input.on("submit", (_e, cx) => this.answer(cx));
    this.input.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
  }

  choose(i, cx) {
    const it = this.actions[i];
    if (!it) return;
    closeOverlay(props()?.overlay);
    it.run(cx);
  }

  answer(cx) {
    if (this.busy) return;
    const p = props(), tg = p.target, kind = p.ask;
    const name = this.input ? this.input.value().trim() : "";
    if (kind !== "trash") {
      if (!name || name === "." || name === ".." || BAD_NAME.test(name)) {
        this.error = "A name can't be empty or use \\ / : * ? \" < > |";
        cx.notify();
        return;
      }
      if (kind === "rename" && name === baseName(tg.abs)) return closeOverlay(p.overlay);
    }
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (kind === "trash") {
          await ops.trash(tg.abs);
          post({ trashed: tg.abs });
        } else if (kind === "rename") {
          const to = await ops.rename(tg.abs, name);
          post({ moved: [tg.abs, to] });
          post({ reveal: to });
        } else {
          const made = await (kind === "newFile" ? ops.newFile : ops.newFolder)(tg.abs, name);
          post({ reveal: made, open: kind === "newFile" });
        }
        closeOverlay(p.overlay);
      } catch (e) {
        this.error = message(e);
        this.busy = false;
        cx.notify();
      }
    });
  }

  renderMenu() {
    wantsPixel();
    const t = theme();
    let n = -1;
    const row = (it) => {
      const i = ++n;
      return h_flex().id(`pf-mi-${i}`).h(31).px(8).gap(9).rounded(round(7)).items_center().justify_between()
        .text_color(it.danger ? t.ansi1 : t.foreground)
        .when(i === this.at, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.choose(i, cx))
        .child(div().flex_1().child(it.label))
        .child(div().text_size(11).text_color(it.check ? t.accent : t.dim).child(it.keys ?? (it.check ? "✓" : "")));
    };
    const count = this.actions.length;
    return v_flex().id("pf-menu").track_focus(this.handle).w_full().min_h(0).p(5).text_size(12.8)
      .when(!pixel, el => el.bg(t.popover))
      .when(pixel, el => el.relative().pr(9).pb(9).font_family(PIXEL_FONT).text_size(12).children(box(t.ansi0, t.popover, t.surface)))
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % count;
        else if (e.key === "up") this.at = (this.at + count - 1) % count;
        else if (e.key === "enter") this.choose(this.at, cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .children(this.groups.flatMap((group, g) => [
        ...(g > 0 ? [div().mx(7).my(4).h(1).bg(t.border)] : []),
        ...group.map(row),
      ]));
  }

  renderAsk() {
    wantsPixel();
    const t = theme(), p = props(), tg = p.target, kind = p.ask;
    const title = {
      newFile: "New file", newFolder: "New folder", rename: `Rename ${baseName(tg.abs)}`,
      trash: `Move ${baseName(tg.abs)} to the Recycle Bin?`,
    }[kind];
    const ok = { newFile: "Create", newFolder: "Create", rename: "Rename", trash: "Move to Recycle Bin" }[kind];
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(round(8))
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .hover(s => s.opacity(0.88)).on_click((_e, cx) => action(cx)).child(text);
    return v_flex().id("pf-ask").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(p.overlay);
        else if (e.key === "enter" && kind === "trash") this.answer(cx);
        else return;
        cx.stop_propagation();
      })
      .w_full().min_h(0).p(18).text_color(t.foreground)
      .when(!pixel, el => el.bg(t.popover))
      .when(pixel, el => el.relative().pr(22).pb(22).font_family(PIXEL_FONT).children(box(t.ansi0, t.popover, t.surface)))
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .when(kind === "trash", el => el.child(div().pt(12).text_size(12.5).text_color(t.muted)
        .child("You can restore it from the Recycle Bin.")))
      .when(kind !== "trash", el => el
        .child(div().pt(16).pb(7).text_size(11.5).text_color(t.dim).truncate()
          .child(kind === "rename" ? "Name" : `In ${native(tg.abs)}`))
        .child(Input.new(this.input).h(36).px(10).rounded(round(9)).border_1().border_color(t.accent).bg(t.background)
          .text_size(12.8).text_color(t.foreground)))
      .when(Boolean(this.error), el => el.child(div().pt(8).text_size(11.5).text_color(t.ansi1).child(this.error)))
      .child(h_flex().pt(20).gap(8).justify_end()
        .child(button("pf-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
        .child(button("pf-ok", ok, true, (cx) => this.answer(cx))));
  }

  // ---- The panel ----

  acts() { return Boolean(this.root) && local(this.on); }
  abs(rel) { return native(under(this.root, rel)); }
  relOf(abs) {
    if (!this.root) return null;
    if (same(abs, this.root)) return "";
    if (!inside(abs, this.root)) return null;
    return trimmed(abs).slice(trimmed(this.root).length + 1).replace(/\\/g, "/");
  }
  entryOf(rel) { return (this.entries.get(parentOf(rel)) ?? []).find(e => e.name === rel.split("/").pop()); }
  target(rel) { return { abs: this.abs(rel), rel, dir: Boolean(this.entryOf(rel)?.dir) }; }
  // Where new items and pastes go: the selected folder, the selected file's folder, or the root.
  here() {
    const e = this.sel != null && this.entryOf(this.sel);
    return e ? (e.dir ? this.abs(this.sel) : parentAbs(this.abs(this.sel))) : this.root;
  }
  ask(kind, target) {
    openOverlay({ mod: SELF, kind: "dialog", width: 420, ...framePopup(), props: popupProps({ nerdlab: "ask", ask: kind, target }) });
  }
  menu(rel, cx, extra = null) {
    cx.stop_propagation();
    if (!this.root) return;
    this.handle.focus();
    if (rel != null) this.sel = rel;
    const target = rel != null ? { ...this.target(rel), ...extra } : { abs: this.root, rel: "", dir: true, root: true };
    openOverlay({ mod: SELF, kind: "popup", width: 240, ...framePopup(), props: popupProps({ nerdlab: "menu", target, on: this.on, root: this.root }) });
    cx.notify();
  }
  viewMenu() {
    openOverlay({ mod: SELF, kind: "popup", width: 250, ...framePopup(), props: popupProps({ nerdlab: "menu", view: true }) });
  }
  // Files dropped on a row (into its folder) or on the tree (the panel's folder).
  dropped(paths, folder, cx) {
    cx.stop_propagation();
    if (!this.acts() || !paths?.length) return;
    // The row's drop may reach the tree too: one copy is enough.
    const key = paths.join("\n");
    if (bus.dropped?.key === key && Date.now() - bus.dropped.at < 500) return;
    bus.dropped = { key, at: Date.now() };
    const into = folder ?? this.root, root = this.root;
    enqueue(() => drop(paths, into, root));
  }

  // git's marks for the files under the panel's folder: lowercase relative path → { rel, mark }.
  relMarks() {
    if (this.relFor !== this.marks || this.relRoot !== this.root) {
      this.relFor = this.marks; this.relRoot = this.root; this.byRel = new Map();
      const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
      const base = this.root ? norm(this.root).toLowerCase() + "/" : null;
      for (const [k, mark] of Object.entries(this.marks ?? {})) {
        const p = norm(k);
        if (base && p.toLowerCase().startsWith(base)) this.byRel.set(p.slice(base.length).toLowerCase(), { rel: p.slice(base.length), mark });
      }
    }
    return this.byRel;
  }
  markOf(rel) { return this.relMarks().get(rel.toLowerCase())?.mark; }
  // A row of the tree, or of the changed files (whose folders may not be read yet).
  entryAt(rel) {
    const mark = pref("onlyChanged") && this.markOf(rel);
    return this.entryOf(rel) ?? (mark && mark !== "D" ? { name: rel.split("/").pop(), dir: false } : null);
  }

  // The git-ignored paths under the panel's folder (a whole ignored folder is one path),
  // read again after each git status (upstream's refresh replaces this.marks).
  scanIgnored(cx) {
    if (!this.root || this.ignoredFor === this.marks || this.ignoring) return;
    this.ignoredFor = this.marks; this.ignoring = true;
    const context = this.context;
    cx.spawn(async cx => {
      try {
        const r = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"],
          { cwd: context.cwd, on: context.on, timeout: 20000 });
        if (this.context !== context) return;
        const next = r.code === 0 ? r.stdout.split("\0").filter(Boolean).map(p => p.replace(/\/$/, "")) : [];
        const changed = this.ignoredIn !== context || next.join("\0") !== [...(this.ignored ?? [])].join("\0");
        this.ignored = new Set(next); this.ignoredIn = context;
        if (changed) cx.notify();
      } catch { /* no git here: nothing is ignored */ }
      finally { this.ignoring = false; if (this.context !== context) cx.notify(); }
    });
  }
  // Whether a folder (or something in it) is git-ignored: itself or a folder above it.
  ignoredUnder(rel) {
    const set = this.ignoredIn === this.context ? this.ignored : null;
    for (let at = rel; set && at; at = parentOf(at)) if (set.has(at)) return true;
    return false;
  }

  // What git says was deleted right inside `prefix` and isn't on disk: files, and the
  // first missing folder of what went whole.
  ghosts(prefix) {
    const names = new Set((this.entries.get(prefix) ?? []).map(e => e.name.toLowerCase()));
    const start = prefix ? prefix.toLowerCase() + "/" : "", out = new Map();
    for (const [low, { rel, mark }] of this.relMarks()) {
      if (mark !== "D" || !low.startsWith(start)) continue;
      const rest = rel.slice(start.length), cut = rest.indexOf("/"), name = cut < 0 ? rest : rest.slice(0, cut);
      if (!name || names.has(name.toLowerCase()) || out.has(name.toLowerCase())) continue;
      out.set(name.toLowerCase(), { name, dir: cut >= 0, rel: prefix ? `${prefix}/${name}` : name });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  // upstream.js's loadFolder with fastDirectory. cmd can't start in a network
  // (\\server) folder, so those, other machines and any failure use upstream's.
  // Its PowerShell errors come with a stack; the panel shows only their first line
  // (e.g. "Cannot find path '…' because it does not exist" for a deleted folder).
  // A folder deleted or moved while shown is dropped from the tree with no error
  // (the panel's own folder shows as empty).
  async loadFolder(path, context) {
    const { on, cwd: root } = context, abs = path ? under(root, path) : root;
    const upstream = () => super.loadFolder(path, context).catch((e) => {
      throw new Error(message(e).trim().split(/\r?\n/)[0].replace(/^[\w-]+ : /, ""));
    });
    if (!local(on) || /^[\\/]{2}/.test(abs)) return upstream();
    if (path && !this.folders.has(path)) return;
    let entries;
    try { entries = await fastDirectory(abs); }
    catch {
      if (!(await missing(abs))) return upstream();
      if (!this.current(context)) return;
      if (!path) { this.entries.set("", []); return; }
      for (const f of [...this.folders]) if (f === path || f.startsWith(path + "/")) { this.folders.delete(f); this.entries.delete(f); }
      return;
    }
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(500, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > 500 || used + entries.length > TOTAL) this.limited = true;
  }

  // Back in a folder shown before (another space, another pane's folder): its tree, git
  // marks and ignored files show at once from the last visit while upstream's refresh
  // reads them again (each folder's listing, then the marks, replace what was kept).
  // A folder new to the panel shows once its listing is in, not after git status
  // (upstream draws only when its whole refresh ends).
  refresh(cx) {
    const leaving = this.context, next = key(), visiting = next !== leaving?.key;
    this.trees ??= new Map(); // context key → { entries, marks, ignored }, oldest first
    if (visiting && leaving && this.entries.get("")?.length) {
      this.trees.delete(leaving.key);
      this.trees.set(leaving.key, { entries: this.entries, marks: this.marks, ignored: this.ignoredIn === leaving ? this.ignored : null });
      if (this.trees.size > REMEMBERED) this.trees.delete(this.trees.keys().next().value);
    }
    super.refresh(cx);
    if (!visiting || this.context?.key !== next) return;
    const tree = this.trees.get(next), context = this.context;
    if (tree) {
      for (const [path, entries] of tree.entries) if (!path || this.folders.has(path)) this.entries.set(path, entries);
      this.marks = tree.marks;
      if (tree.ignored) { this.ignored = tree.ignored; this.ignoredIn = context; this.ignoredFor = this.marks; }
      return;
    }
    cx.spawn(async cx => {
      while (this.loading && this.context === context && !this.entries.has("")) await cx.sleep(25);
      cx.notify();
    });
  }

  reload(cx) {
    if (this.context) this.context.catchUp = true;
    this.refreshIfDue(cx);
    cx.notify();
  }

  // Starts what enqueue() left, from this panel's own draw. A worker whose panel closed counts as done.
  startJobs(cx) {
    for (const job of bus.opens.splice(0)) cx.spawn(() => attempt(job));
    if (!bus.jobs.length || (bus.worker && !bus.worker.is_done())) return;
    bus.worker = cx.spawn(async () => { while (bus.jobs.length) await attempt(bus.jobs.shift()); });
  }

  // Applies what our popups (or another copy) did.
  catchUp(cx) {
    this.startJobs(cx);
    for (const ev of bus.events) {
      if (ev.seq <= this.seen) continue;
      this.seen = ev.seq;
      if (this.context) this.context.catchUp = true;
      if (ev.moved) this.moved(...ev.moved);
      if (ev.trashed) this.trashed(ev.trashed);
      if (ev.reveal) this.reveal(ev.reveal, ev.open, cx);
      if (ev.search) cx.timer.after(0, (cx) => { this.openSearch(cx); cx.notify(); });
    }
  }
  moved(from, to) {
    const hit = (p) => same(p, from) || inside(p, from);
    for (const [k, d] of [...this.drafts]) if (hit(k)) { this.drafts.delete(k); this.drafts.set(rebase(k, from, to), d); }
    if (!this.root) return;
    if (this.fileAbs && hit(this.fileAbs)) {
      const next = rebase(this.fileAbs, from, to), rel = this.relOf(next);
      if (rel != null) { this.fileAbs = next; this.file = rel; }
    }
    const folders = new Set();
    for (const f of this.folders) {
      const rel = hit(this.abs(f)) ? this.relOf(rebase(this.abs(f), from, to)) : f;
      if (rel) folders.add(rel);
    }
    this.folders = folders;
    if (this.sel != null && hit(this.abs(this.sel))) this.sel = this.relOf(rebase(this.abs(this.sel), from, to));
  }
  trashed(p) {
    const hit = (x) => same(x, p) || inside(x, p);
    for (const k of [...this.drafts.keys()]) if (hit(k)) this.drafts.delete(k);
    if (this.fileAbs && hit(this.fileAbs)) { this.fileAbs = null; this.show(null); }
    if (this.sel != null && this.root && hit(this.abs(this.sel))) this.sel = null;
  }
  reveal(p, open, cx) {
    const rel = this.relOf(p);
    if (!rel) return;
    const parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) this.folders.add(parts.slice(0, i).join("/"));
    this.sel = rel;
    if (open) this.show(rel, cx);
  }

  // A terminal link (link.js) asked to show a file. Old asks (shared state is
  // saved) are ignored, so a restart doesn't reopen them.
  follow(cx) {
    const ask = shared(OPEN);
    if (!ask?.at || ask.at <= (this.followed ?? 0) || Date.now() - ask.at > 15000 || checking()) return;
    this.followed = ask.at;
    const abs = native(ask.path);
    this.goto = ask.line ? { abs, line: ask.line, column: ask.column } : null;
    if (this.relOf(abs)) this.reveal(abs, true, cx);
    else this.show(abs, cx);
  }

  // ---- Find and replace in the open file ----

  dropFinder(release = true) {
    const f = this.finder;
    if (!f) return;
    this.finder = null;
    if (release) { try { f.find.release(); f.rep.release(); } catch {} }
  }

  closeFinder(refocus = true) {
    const had = Boolean(this.finder);
    this.dropFinder();
    if (had && refocus && this.code) this.code.focus();
  }

  // Recomputes the matches from the editor's current text. `anchor` picks the
  // first match at or after that offset; without it the current match is kept.
  finderMatches(anchor = null) {
    const f = this.finder, code = this.code;
    if (!f || !code) return;
    const query = f.find.value();
    f.query = query;
    const text = code.value(), matches = [];
    if (query) {
      const rx = new RegExp(escapeRe(query), f.caseSensitive ? "g" : "gi");
      for (let m; matches.length < 5000 && (m = rx.exec(text));) {
        if (!m[0].length) { rx.lastIndex++; continue; }
        matches.push({ start: m.index, end: m.index + m[0].length });
      }
    }
    f.matches = matches;
    if (anchor != null) {
      const ix = matches.findIndex(m => m.start >= anchor);
      f.at = ix < 0 ? 0 : ix;
    } else if (f.at >= matches.length) f.at = 0;
    if (f.at < 0) f.at = 0;
  }

  selectFinderMatch() {
    const f = this.finder, m = f?.matches[f.at];
    if (m && this.code) this.code.set_selected_range({ start: m.start, end: m.end });
  }

  openFinder(cx, replace = false) {
    if (!this.code || this.mode !== "code") return;
    if (!this.finder) {
      const code = this.code, range = code.selected_range();
      const picked = range.end > range.start ? code.value().slice(range.start, range.end) : "";
      const seed = picked && !picked.includes("\n") && picked.length <= 200 ? picked : "";
      const find = InputState.new({ placeholder: "Find", value: seed });
      const rep = InputState.new({ placeholder: "Replace with" });
      this.finder = { find, rep, query: seed, caseSensitive: false, matches: [], at: 0 };
      find.on("change", (_e, cx) => {
        if (this.finder?.find !== find || this.code !== code) return;
        this.finderMatches(code.selected_range().start);
        this.selectFinderMatch();
        cx.notify();
      });
      find.on("submit", (e, cx) => this.finderStep(e?.shift ? -1 : 1, cx));
      this.finderMatches(range.start);
      if (seed) this.selectFinderMatch();
    }
    const f = this.finder;
    cx.timer.after(30, (cx) => {
      if (this.finder !== f) return;
      (replace && this.editable ? f.rep : f.find).focus();
    });
    cx.notify();
  }

  finderStep(dir, cx) {
    const f = this.finder;
    if (!f || !this.code) return;
    this.finderMatches();
    if (!f.matches.length) { cx.notify(); return; }
    f.at = ((f.at + dir) % f.matches.length + f.matches.length) % f.matches.length;
    this.selectFinderMatch();
    cx.notify();
  }

  finderReplace(cx) {
    const f = this.finder, code = this.code;
    if (!f || !code || !this.editable) return;
    this.finderMatches();
    const m = f.matches[f.at];
    if (!m) return;
    const text = f.rep.value();
    code.set_selected_range({ start: m.start, end: m.end });
    code.replace(text);
    this.track(); this.remark(cx);
    this.finderMatches(m.start + text.length);
    this.selectFinderMatch();
    cx.notify();
  }

  finderReplaceAll(cx) {
    const f = this.finder, code = this.code;
    if (!f || !code || !this.editable) return;
    this.finderMatches();
    if (!f.matches.length) return;
    const text = f.rep.value();
    let out = code.value();
    for (let i = f.matches.length - 1; i >= 0; i--) {
      const m = f.matches[i];
      out = out.slice(0, m.start) + text + out.slice(m.end);
    }
    code.set_value(out);
    this.track(); this.remark(cx);
    this.finderMatches(0);
    this.selectFinderMatch();
    cx.notify();
  }

  renderFinder(t) {
    const f = this.finder;
    const iconBtn = (id, label, tip, active, action) => h_flex().id(id).tooltip(tip).h(24).min_w(24).px(6).flex_none()
      .items_center().justify_center().rounded(round(6)).cursor_pointer().text_size(11.5).text_color(active ? t.foreground : t.muted)
      .when(active, el => el.bg(t.selected)).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => action(cx)).child(label);
    const textBtn = (id, label, enabled, action) => h_flex().id(id).h(26).px(8).flex_none().items_center().justify_center()
      .rounded(round(6)).border_1().border_color(t.input).bg(t.raised).text_size(11.5).text_color(enabled ? t.foreground : t.dim)
      .when(enabled, el => el.cursor_pointer().hover(s => s.opacity(0.88))).on_click((_e, cx) => action(cx)).child(label);
    const count = !f.query ? "" : f.matches.length ? `${f.at + 1}/${f.matches.length}` : "No matches";
    return v_flex().id("pf-finder").flex_none().px(10).py(6).gap(5).bg(t.raised).border_b(1).border_color(t.border)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.closeFinder();
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().gap(5).items_center()
        .child(Input.new(f.find).flex_1().min_w(0).h(28).px(8).rounded(round(7)).border_1().border_color(t.accent)
          .bg(t.background).text_size(12).text_color(t.foreground))
        .child(div().flex_none().text_size(11).text_color(f.matches.length ? t.dim : t.muted).child(count))
        .child(iconBtn("pf-case", "Aa", "Match case", f.caseSensitive, (cx) => {
          f.caseSensitive = !f.caseSensitive;
          this.finderMatches(this.code?.selected_range().start ?? 0);
          this.selectFinderMatch();
          cx.notify();
        }))
        .child(iconBtn("pf-find-prev", "↑", "Previous match (Shift+Enter)", false, (cx) => { this.finderStep(-1, cx); f.find.focus(); }))
        .child(iconBtn("pf-find-next", "↓", "Next match (Enter)", false, (cx) => { this.finderStep(1, cx); f.find.focus(); }))
        .child(iconBtn("pf-find-close", "✕", "Close find (Esc)", false, (cx) => { this.closeFinder(); cx.notify(); })))
      .when(this.editable, el => el.child(h_flex().gap(5).items_center()
        .child(Input.new(f.rep).flex_1().min_w(0).h(28).px(8).rounded(round(7)).border_1().border_color(t.input)
          .bg(t.background).text_size(12).text_color(t.foreground))
        .child(textBtn("pf-replace", "Replace", f.matches.length > 0, (cx) => { this.finderReplace(cx); f.find.focus(); }))
        .child(textBtn("pf-replace-all", "All", f.matches.length > 0, (cx) => { this.finderReplaceAll(cx); f.find.focus(); }))));
  }

  // ---- Search in files ----

  openSearch(cx) {
    if (!this.root || !this.acts()) return;
    if (this.search) {
      if (this.file) { this.show(null); narrowPanel(); }
      this.search.input.focus();
      cx.notify();
      return;
    }
    if (this.file) { this.show(null); narrowPanel(); }
    this.dropFinder();
    const input = InputState.new({ placeholder: "Search in files…" });
    const s = this.search = { input, query: "", caseSensitive: false, groups: [], flat: [], limited: false,
      at: 0, running: false, error: null, token: 0, debounce: 0, rowOf: [] };
    input.on("change", (_e, cx) => {
      if (this.search !== s) return;
      s.debounce++;
      s.query = input.value().trim();
      s.error = null;
      s.groups = []; s.flat = []; s.limited = false; s.at = 0; s.rowOf = [];
      if (!s.query) { s.token++; s.running = false; cx.notify(); return; }
      s.running = true;
      const gen = s.debounce;
      cx.timer.after(220, (cx) => { if (this.search === s && s.debounce === gen) this.runSearch(cx); });
      cx.notify();
    });
    input.on("submit", (_e, cx) => {
      if (this.search !== s) return;
      if (s.flat.length && !s.running) {
        const hit = s.flat[s.at];
        if (hit) this.openResult(hit.rel, hit.line, hit.column, cx);
      } else {
        s.debounce++;
        this.runSearch(cx);
      }
      cx.notify();
    });
    cx.timer.after(30, (cx) => { if (this.search === s) s.input.focus(); });
    cx.notify();
  }

  closeSearch(refocus = true, release = true) {
    const s = this.search;
    if (!s) return;
    s.token++; s.debounce++;
    this.search = null;
    if (release) { try { s.input.release(); } catch {} }
    if (refocus) this.handle.focus();
  }

  runSearch(cx) {
    const s = this.search;
    if (!s) return;
    const query = s.input.value().trim();
    s.query = query;
    if (!query) { s.token++; s.running = false; s.groups = []; s.flat = []; s.limited = false; s.error = null; cx.notify(); return; }
    const token = ++s.token, root = this.root, on = this.on, cs = s.caseSensitive;
    s.running = true; s.error = null;
    cx.spawn(async (cx) => {
      try {
        const found = await searchInFiles(root, on, query, cs);
        if (this.search !== s || s.token !== token) return;
        s.groups = found.groups; s.flat = found.flat; s.limited = found.limited; s.at = 0; s.running = false;
        this.searchScroll.scroll_to_item(0);
      } catch (e) {
        if (this.search !== s || s.token !== token) return;
        s.groups = []; s.flat = []; s.limited = false; s.error = message(e); s.running = false;
      }
      cx.notify();
    });
  }

  searchKey(e, cx) {
    const s = this.search;
    if (!s) return;
    if (e.key === "escape") { this.closeSearch(); cx.stop_propagation(); cx.notify(); }
    else if ((e.key === "down" || e.key === "up") && s.flat.length) {
      s.at = (s.at + (e.key === "down" ? 1 : s.flat.length - 1)) % s.flat.length;
      this.searchScroll.scroll_to_item(s.rowOf[s.at] ?? 0);
      cx.stop_propagation();
      cx.notify();
    }
  }

  openResult(rel, line, column, cx) {
    const abs = this.abs(rel);
    this.sel = rel;
    // The line is what the engines agree on (ripgrep's column counts UTF-8 bytes).
    this.goto = { abs, line, column: 1 };
    this.show(rel, cx);
    cx.notify();
  }

  renderSearchBar(t, cx) {
    const s = this.search;
    const chip = (id, label, tip, active, action) => h_flex().id(id).tooltip(tip).h(24).px(7).flex_none().items_center()
      .justify_center().rounded(round(6)).cursor_pointer().text_size(11.5).text_color(active ? t.foreground : t.muted)
      .when(active, el => el.bg(t.selected)).hover(el => el.bg(t.hover))
      .on_click((_e, cx) => action(cx)).child(label);
    const count = !s.query ? "" : s.error ? "" : s.running ? "Searching…"
      : s.flat.length ? `${s.flat.length}${s.limited ? "+" : ""} ${s.limited || s.flat.length !== 1 ? "matches" : "match"}` : "";
    return h_flex().id("pf-searchbar").flex_none().px(10).py(7).gap(6).items_center().border_b(1).border_color(t.border)
      .on_key_down((e, cx) => this.searchKey(e, cx))
      .child(Input.new(s.input).flex_1().min_w(0).h(30).px(9).rounded(round(7)).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.5).text_color(t.foreground))
      .child(chip("pf-search-case", "Aa", "Match case", s.caseSensitive, (cx) => {
        s.caseSensitive = !s.caseSensitive;
        this.runSearch(cx);
        cx.notify();
      }))
      .when(Boolean(count), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(count)))
      .child(chip("pf-search-close", "✕", "Close search (Esc)", false, (cx) => { this.closeSearch(); cx.notify(); }));
  }

  renderSearchResults(t, cx) {
    const s = this.search;
    if (s.error) return div().flex_1().min_h(0).p(10).text_size(12).text_color(t.ansi1).child(s.error);
    if (!s.flat.length) return div().flex_1().min_h(0).p(10).text_size(12).text_color(t.dim)
      .child(s.running ? "Searching…" : "No matches");
    const rows = [], rowOf = s.rowOf = [];
    const rx = new RegExp(escapeRe(s.query), s.caseSensitive ? "" : "i");
    let at = -1;
    for (const g of s.groups) {
      rows.push(h_flex().id(`pf-srch-file-${g.rel}`).h(26).flex_none().px(8).gap(6).items_center().rounded(round(6))
        .child(svg("mods/files/file.svg").size(13).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(g.rel))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(String(g.matches.length))));
      for (const m of g.matches) {
        const i = ++at;
        rowOf[i] = rows.length;
        const line = m.text.replace(/\t/g, "  ").replace(/\r$/, "");
        const hit = rx.exec(line);
        const from = hit ? hit.index : 0, to = hit ? from + hit[0].length : 0;
        const start = Math.max(0, from - 36), end = Math.min(line.length, to + 110);
        const before = (start > 0 ? "…" : "") + line.slice(start, from);
        const mid = hit ? line.slice(from, to) : "";
        const after = line.slice(to, end) + (end < line.length ? "…" : "");
        rows.push(h_flex().id(`pf-srch-${i}`).h(26).flex_none().pl(26).pr(8).gap(8).items_center().rounded(round(6)).cursor_pointer()
          .when(i === s.at, el => el.bg(t.selected)).hover(el => el.bg(t.hover))
          .on_click((_e, cx) => this.openResult(g.rel, m.line, m.column, cx))
          .child(div().flex_none().w(42).text_right().text_size(11).text_color(t.dim).child(String(m.line)))
          .child(h_flex().flex_1().min_w(0).overflow_hidden().text_size(12).text_color(t.foreground)
            .when(before.length > 0, el => el.child(div().flex_none().child(before)))
            .when(mid.length > 0, el => el.child(div().flex_none().font_semibold().text_color(t.accent).child(mid)))
            .when(after.length > 0, el => el.child(div().flex_none().child(after)))));
      }
    }
    return v_flex().id("pf-search-results").track_scroll(this.searchScroll).flex_1().min_h(0)
      .overflow_y_scrollbar().p(6).gap(1).children(rows);
  }

  key(e, cx) {
    const k = e.keystroke, list = this.visible, i = list.indexOf(this.sel);
    const entry = this.sel != null ? this.entryAt(this.sel) : null;
    const acts = this.acts();
    if (k === "down" || k === "up") {
      const next = list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + (k === "down" ? 1 : -1)))];
      if (next !== undefined) this.sel = next;
    } else if (k === "right" && entry?.dir) { if (!this.folders.has(this.sel)) this.toggle(this.sel, cx); }
    else if (k === "left" && this.sel != null) {
      if (entry?.dir && this.folders.has(this.sel)) this.toggle(this.sel, cx);
      else if (this.sel.includes("/")) this.sel = parentOf(this.sel);
    } else if (k === "enter" && entry) { if (entry.dir) this.toggle(this.sel, cx); else this.show(this.sel, cx); }
    else if (k === "escape" && this.search) this.closeSearch();
    else if (k === "escape" && this.sel != null) this.sel = null;
    else if (k === "f2" && acts && entry) this.ask("rename", this.target(this.sel));
    else if (k === "delete" && acts && entry) this.ask("trash", this.target(this.sel));
    else if ((k === "ctrl-c" || k === "ctrl-x") && acts && entry) setShared(CLIPBOARD, { paths: [this.abs(this.sel)], cut: k === "ctrl-x" });
    else if (k === "ctrl-v" && acts && shared(CLIPBOARD)?.paths?.length) { const folder = this.here(); enqueue(() => paste(folder)); }
    else if (k === "ctrl-p") run("mod.open", { name: "nerdlab-goto" });
    else if ((k === "ctrl-shift-f" || k === "ctrl-f") && local(this.on)) this.openSearch(cx);
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // ---- The file view: editable text, Markdown preview, images ----

  show(path, cx) {
    this.dropFinder();
    this.stash();
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    // A path outside the panel's folder (a terminal link) is shown by its absolute path.
    const outside = Boolean(path) && absolute(path);
    this.fileAbs = outside ? native(path) : path && this.root ? this.abs(path) : null;
    this.picture = null; this.conflict = null; this.mode = "code"; this.original = null; this.editable = false;
    this.diff = NO_MARKS; this.head = null; this.long = null;
    this.pages = null; this.pagesFor = null; this.pagesError = null; this.pageJob = null; this.table = null; this.tableFor = null;
    if (!path || !cx) return;
    const context = this.context, abs = this.fileAbs, on = outside ? null : this.on;
    const ext = extOf(path) || "txt";
    if (ext === "pdf" || OFFICE.has(ext)) {
      if (!local(on)) { this.fileError = "Page previews work on this computer only"; return; }
      this.renderPages(cx, ext === "pdf" ? "pdf" : "office");
      return;
    }
    if (SHEETS.has(ext)) {
      if (!local(on)) { this.fileError = "Spreadsheet previews work on this computer only"; return; }
      cx.spawn(async cx => {
        try {
          const book = await ops.sheets(abs);
          if (this.fileAbs === abs) this.table = { sheets: book.sheets ?? [], at: 0 };
        } catch (e) { if (this.fileAbs === abs) this.fileError = `Cannot preview this spreadsheet: ${message(e)}`; }
        finally { cx.notify(); }
      });
      return;
    }
    if (IMAGES.has(ext.toLowerCase())) {
      if (!local(on)) { this.fileError = "Image previews work on this computer only"; return; }
      cx.spawn(async cx => {
        try {
          const picture = await ops.preview(abs, ext.toLowerCase());
          if (this.fileAbs === abs && this.current(context)) this.picture = picture;
        } catch (e) { if (this.fileAbs === abs) this.fileError = `Cannot preview this image: ${message(e)}`; }
        finally { cx.notify(); }
      });
      return;
    }
    cx.spawn(async cx => {
      try {
        const draft = this.drafts.get(abs);
        const page = HTML.test(path) && local(on);
        let text = draft ? draft.original : await readTextFile(outside ? abs : under(this.root, path), { on })
          .catch(e => { if (page) return undefined; throw e; });
        // An HTML page longer than the editor takes still shows whole in the preview.
        const long = page && (text === undefined || text?.length > 400000)
          ? await ops.longPage(abs).catch(e => { if (text === undefined) throw e; return null; }) : null;
        text = long ? long.start : text;
        if (this.fileAbs !== abs || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), big = Boolean(long) || text.length > 400000;
        this.original = text; this.long = long;
        this.editable = !big && local(on);
        this.wrapped = pref("wrap");
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: !this.editable, soft_wrap: this.wrapped,
          value: draft ? draft.text : big ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        if (this.editable) this.code.on("change", (_e, cx) => { this.track(); this.remark(cx); cx.notify(); });
        // The next render reads HEAD's copy (readHead); a truncated file never matches it.
        this.head = null; this.headOid = undefined; this.headAt = big ? Infinity : 0; this.diff = NO_MARKS;
        if (DELIMITED[ext] || ext === "md" || ext === "markdown" || HTML.test(path)) this.mode = "preview";
        const goto = this.goto;
        if (goto && same(goto.abs, abs) && goto.line) {
          this.goto = null;
          const at = offsetOf(this.code.value(), goto.line, goto.column);
          this.code.set_selected_range({ start: at, end: at });
          this.mode = "code";
          this.code.focus();
        }
        if (this.mode === "preview" && HTML.test(path) && local(on)) this.renderPages(cx, "html");
      } catch { if (this.fileAbs === abs && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  // ---- Changes since the last commit (idea and diff.js from herdr-powertools) ----
  // A file git has is held against HEAD: a strip beside the text marks the lines
  // added (green), changed (blue) and deleted (red), unsaved typing included.

  // Reads the file as HEAD has it, when HEAD's copy is not the one read before. At most
  // every HEAD_EVERY ms (render asks again, so a commit shows).
  readHead(cx) {
    const abs = this.fileAbs, code = this.code;
    if (!abs || !code || this.heading || Date.now() - this.headAt < HEAD_EVERY) return;
    this.heading = true; this.headAt = Date.now();
    const on = absolute(this.file ?? "") ? null : this.on;
    const cwd = abs.replace(/[\\/][^\\/]*$/, "") || "/", name = abs.split(/[\\/]/).pop();
    const git = (...args) => exec("git", ["--no-optional-locks", ...args], { cwd, on, timeout: 10000 });
    cx.spawn(async cx => {
      try {
        const at = await git("rev-parse", "--verify", "--quiet", `HEAD:./${name}`);
        const oid = at.code === 0 ? at.stdout.trim() : null;
        if (this.code !== code || oid === this.headOid) return;
        let text = null;
        if (oid) {
          const blob = await git("cat-file", "blob", oid);
          if (this.code !== code || blob.code !== 0) return;
          if (!blob.stdout.includes("\0") && blob.stdout.length <= 400000) text = blob.stdout;
        }
        this.headOid = oid; this.head = text;
        if (this.mark()) cx.notify();
      } catch { /* no git, or the machine is away: the next look tries again */ }
      finally { this.heading = false; }
    });
  }

  // Works the marks out again. True when they changed.
  mark() {
    const before = this.diff;
    this.diff = this.head === null || !this.code ? NO_MARKS : diff.compare(this.head, this.code.value());
    return JSON.stringify(before) !== JSON.stringify(this.diff);
  }

  // Once for a burst of typing.
  remark(cx) {
    if (this.marking || this.head === null) return;
    this.marking = true;
    cx.timer.after(MARK_AFTER, cx => { this.marking = false; if (this.mark()) cx.notify(); });
  }

  // Selects a change's lines (the next one after the cursor when `m` is null). The editor
  // only scrolls as far as the selection needs, so the cursor goes past the change first,
  // then above it, then onto it: its first lines end up in sight with a few around them.
  goChange(m, cx) {
    const code = this.code;
    if (!code || this.mode !== "code") return;
    const text = code.value();
    if (!m) {
      const line = text.slice(0, code.selected_range().start).split("\n").length - 1;
      m = diff.next(this.diff.marks, line, 1);
    }
    if (!m) return;
    const at = line => { const o = diff.range(text, { line: Math.max(0, Math.min(this.diff.lines - 1, line)), count: 0 }).start; return { start: o, end: o }; };
    const moves = [at(m.line + m.count + 3), at(m.line - 3), diff.range(text, m)];
    const step = (i, cx) => {
      if (this.code !== code || code.value() !== text) return;
      code.set_selected_range(moves[i]);
      if (i + 1 < moves.length) cx.timer.after(40, cx => step(i + 1, cx));
      else { code.focus(); cx.notify(); }
    };
    step(0, cx);
  }

  // The strip: the whole file from top to bottom (Herdr's editor doesn't say how far it is
  // scrolled), as tall as its lines would be and no taller than the pane. A click goes there.
  ruler(t, font) {
    const lines = Math.max(1, this.diff.lines), color = { added: t.ansi2, changed: t.ansi4, deleted: t.ansi1 };
    // GPUI's line height: the golden ratio of the text size (as herdr-powertools measures it).
    const row = Math.round((Number(font?.font_size) || 13) * 1.618034);
    return div().w(8).flex_none().border_l(1).border_color(t.border)
      .child(div().id("pf-ruler").relative().w_full().h(lines * row).max_h("100%").overflow_hidden()
        .children(this.diff.marks.map((m, i) => {
          // What reaches the last line hangs from the bottom, so its least height stays inside.
          const last = m.line + Math.max(1, m.count) >= lines;
          return div().id(`pf-mark-${i}`).absolute().left(0).w_full().min_h(4).cursor_pointer()
            .when(last, el => el.bottom(0))
            .when(!last, el => el.top(`${(m.line / lines) * 100}%`))
            .h(`${(m.count / lines) * 100}%`)
            .tooltip(diff.say(m))
            .on_click((_e, cx) => this.goChange(m, cx))
            .child(div().ml(2).w(4).h_full().min_h(4).rounded(round(1)).bg(color[m.kind]));
        })));
  }

  // Turns the open PDF, or the HTML in the editor, into page images. A PDF: the first
  // FIRST_PAGES show at once, the rest follow in batches; pages drawn whole before, at
  // least this wide, show again when the file hasn't changed. HTML: the page at the
  // preview's width (responsive), again only when the text or the width changed.
  renderPages(cx, kind) {
    const abs = this.fileAbs, context = this.context, html = kind === "html", long = html ? this.long : null;
    const text = html ? long?.key ?? this.code.value() : null, copy = long?.file;
    const width = html ? Math.max(240, Math.round(this.pagesWidth ?? this.panelWidth ?? 800)) : Math.max(480, Math.round(this.panelWidth ?? 1280));
    const busy = this.pageJob;
    if ((busy?.running && busy.text === text && busy.width === width) || (html && this.pages?.width === width && this.pagesFor === text)) return;
    const kept = bus.pages?.get(abs), fits = kept && (html ? kept.width === width : kept.width >= width);
    if (html && fits && kept.text === text) { this.pages = kept.pages; this.pagesFor = text; return; }
    const job = this.pageJob = { running: true, text, width };
    const live = () => this.pageJob === job && this.fileAbs === abs && this.current(context);
    this.pagesError = null;
    cx.spawn(async cx => {
      try {
        const height = Math.max(300, Math.round((this.panelHeight ?? 900) - 42));
        const first = html
          ? await ops.web(abs, text, width, height, { max: FIRST_PAGES, copy })
          : await ops.pages(kind, abs, width, { max: FIRST_PAGES, since: fits ? kept.modified : null });
        if (!live()) return;
        if (first.same) { this.pages = kept.pages; return; }
        this.pages = { ...first, width }; this.pagesFor = text; cx.notify();
        // HTML's rest in one go: its server answers at once; a PDF's in batches.
        const batch = html ? MOST_PAGES : PAGE_BATCH;
        for (let from = first.list.length; from < Math.min(first.total, MOST_PAGES); from += batch) {
          const rest = { from, max: Math.min(batch, MOST_PAGES - from), stamp: first.stamp, copy };
          const more = html ? await ops.web(abs, text, width, height, rest) : await ops.pages(kind, abs, width, { ...rest, pdf: first.pdf });
          if (!live()) return;
          this.pages = { ...this.pages, list: [...this.pages.list, ...more.list], ratios: [...this.pages.ratios, ...more.ratios] };
          cx.notify();
        }
        bus.pages?.set(abs, { width, text, modified: first.modified, pages: this.pages });
      } catch (e) {
        if (live()) this.pagesError = `Cannot preview this ${{ pdf: "PDF", office: "document" }[kind] ?? "page"}: ${message(e)}`;
      } finally { job.running = false; cx.notify(); }
    });
  }

  // Keeps the open file's edits as a draft (or drops the draft once they match the file).
  track() {
    const text = this.code.value(), eol = (s) => s.replace(/\r\n/g, "\n");
    if (eol(text) === eol(this.original)) this.drafts.delete(this.fileAbs);
    else this.drafts.set(this.fileAbs, { text, original: this.original });
  }
  stash() { if (this.code && this.editable && this.fileAbs) this.track(); }
  dirty() { return Boolean(this.fileAbs && this.drafts?.has(this.fileAbs)); }

  save(cx, force = false) {
    if (!this.code || !this.editable || this.saving) return;
    const abs = this.fileAbs, original = this.original;
    let text = this.code.value();
    // Keep a Windows file's line endings if the editor gave plain \n back.
    if (original.includes("\r\n") && !text.includes("\r\n")) text = text.replace(/\n/g, "\r\n");
    this.saving = true;
    cx.spawn(async cx => {
      try {
        await writeTextFile(abs, text, force ? await readTextFile(abs) : original);
        if (this.fileAbs === abs) { this.original = text; this.conflict = null; this.track(); }
        else this.drafts.delete(abs);
        notify({ title: `Saved ${baseName(abs)}`, level: "success", timeout: 2000 });
      } catch (e) {
        if (this.fileAbs === abs) this.conflict = message(e);
        else notify({ title: `Couldn't save ${baseName(abs)}`, body: message(e), level: "error" });
      } finally { this.saving = false; cx.notify(); }
    });
  }
  // Drops the open file's edits and reads it again.
  discard(cx) {
    this.drafts.delete(this.fileAbs);
    const file = this.file;
    this.fileAbs = null;
    this.show(file, cx);
    cx.notify();
  }

  // The folders with a changed file somewhere inside (git's marks), as lowercase "/" paths.
  changedFolders() {
    if (this.changedFor !== this.marks) {
      this.changedFor = this.marks;
      this.changed = new Set();
      for (const p of Object.keys(this.marks ?? {})) {
        let at = p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
        for (let cut = at.lastIndexOf("/"); cut > 0; cut = at.lastIndexOf("/")) {
          at = at.slice(0, cut);
          if (this.changed.has(at)) break;
          this.changed.add(at);
        }
      }
    }
    return this.changed;
  }

  rows(prefix, depth, out, t) {
    if (prefix === "" && depth === 0) this.visible = [];
    if (out.length >= TOTAL || depth > 40) return out;
    const clip = shared(CLIPBOARD);
    // Icons by file type (herdr-powertools), unless Settings > Look > File icons says Plain.
    const typed = layoutOptions()?.file_icons !== "plain", dark = Boolean(settings()?.dark), changed = this.changedFolders();
    const parentName = prefix.split("/").pop() || null;
    // Git-ignored entries are dimmed, or left out (Hide git-ignored files).
    const hide = pref("hideIgnored"), ignoredHere = this.ignoredUnder(prefix);
    const ignoredSet = this.ignoredIn === this.context ? this.ignored : null;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.markOf(path);
      const ignored = ignoredHere || Boolean(ignoredSet?.has(path));
      if (ignored && hide) continue;
      const abs = this.abs(path), cut = clip?.cut && clip.paths?.some(p => same(p, abs)), draft = this.drafts.has(abs);
      const inner = entry.dir && !mark && changed.has(under(this.root, path).replace(/\\/g, "/").toLowerCase());
      // The name in its git status's color (herdr-mIDE), dim when ignored or cut.
      const nameColor = cut || (ignored && !mark) ? t.dim : mark ? markColor(t, mark) : null;
      this.visible.push(path);
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(round(7)).cursor_pointer()
        .when(path === this.sel, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        // Drag a row onto a terminal to paste its path there (herdr-powertools).
        .drag_paths([abs], { on: this.on ?? null })
        .on_drop((e, cx) => this.dropped(e.paths, entry.dir ? abs : parentAbs(abs), cx))
        .on_mouse_down("right", (_e, cx) => this.menu(path, cx))
        .on_click((_e, cx) => { this.sel = path; this.handle.focus(); if (entry.dir) this.toggle(path, cx); else this.show(path, cx); cx.notify(); })
        .child(entry.dir ? svg(`mods/files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(typed
          ? image(entry.dir ? folderIcon(entry.name, parentName, open, dark) : fileIcon(entry.name, parentName, dark)).size(16).flex_none().when(cut || ignored, el => el.opacity(0.45))
          : svg(`mods/files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(cut || ignored ? t.dim : t.muted))
        .child(div().flex_1().min_w(0).truncate().when(Boolean(nameColor), el => el.text_color(nameColor)).child(entry.name))
        .when(draft, el => el.child(div().text_size(11).text_color(t.accent).child("●")))
        .when(inner, el => el.child(div().id(`file-dot-${path}`).size(6).rounded(round(3)).flex_none().bg(t.blocked).tooltip("Changes inside")))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(markColor(t, mark)).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    // Deleted files, struck through, with Restore in their menu (herdr-mIDE).
    if (this.entries.has(prefix)) for (const g of this.ghosts(prefix)) {
      if (out.length >= TOTAL) break;
      out.push(h_flex().id(`file-gone-${g.rel}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(round(7)).cursor_pointer()
        .when(g.rel === this.sel, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_mouse_down("right", (_e, cx) => this.menu(g.rel, cx, { deleted: true, dir: g.dir }))
        .on_click((_e, cx) => { this.sel = g.rel; this.handle.focus(); cx.notify(); })
        .child(div().w(12).flex_none())
        .child(typed
          ? image(g.dir ? folderIcon(g.name, parentName, false, dark) : fileIcon(g.name, parentName, dark)).size(16).flex_none().opacity(0.45)
          : svg(`mods/files/${g.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(t.ansi1).line_through().child(g.name))
        .child(div().id(`file-gone-mark-${g.rel}`).text_size(11).text_color(t.ansi1).tooltip("Deleted: right-click to restore").child("D")));
    }
    return out;
  }

  // Only changed files (the view button): every file git marks under the panel's folder,
  // one row each with its folder beside it, deleted ones struck through.
  changedRows(t) {
    const typed = layoutOptions()?.file_icons !== "plain", dark = Boolean(settings()?.dark);
    const list = [...this.relMarks().values()].sort((a, b) => a.rel.localeCompare(b.rel)).slice(0, TOTAL);
    this.visible = list.filter(x => x.mark !== "D").map(x => x.rel);
    return list.map(({ rel, mark }) => {
      const gone = mark === "D", name = rel.split("/").pop(), folder = parentOf(rel), abs = this.abs(rel);
      return h_flex().id(`file-changed-${rel}`).h(28).flex_none().px(8).gap(7).items_center().rounded(round(7)).cursor_pointer()
        .when(rel === this.sel, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .when(!gone, el => el.drag_paths([abs], { on: this.on ?? null }))
        .on_mouse_down("right", (_e, cx) => this.menu(rel, cx, { deleted: gone, dir: false }))
        .on_click((_e, cx) => { this.sel = rel; this.handle.focus(); if (!gone) this.show(rel, cx); cx.notify(); })
        .child(typed
          ? image(fileIcon(name, folder.split("/").pop() || null, dark)).size(16).flex_none().when(gone, el => el.opacity(0.45))
          : svg("mods/files/file.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_none().max_w("65%").truncate().text_color(markColor(t, mark)).when(gone, el => el.line_through()).child(name))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(folder))
        .child(div().text_size(11).text_color(markColor(t, mark)).child(mark));
    });
  }

  // The open CSV/TSV as a table, parsed again only when its text changes.
  csvTable(sep) {
    const text = this.code.value();
    if (this.tableFor !== text) {
      this.tableFor = text;
      this.csv = { sheets: [{ name: "", rows: delimited(text, sep), more: false }], at: 0 };
    }
    return this.csv;
  }

  // Rows of text with Excel's column letters and row numbers; sheet chips when there are several.
  renderTable(table, t) {
    const sheet = table.sheets[table.at] ?? { rows: [] }, rows = sheet.rows ?? [];
    const cols = rows.reduce((n, r) => Math.max(n, r.length), 0), rowH = 24, ch = 7;
    // Each column as wide as its longest value in the first rows, within limits.
    sheet.widths ??= Array.from({ length: cols }, (_, c) =>
      Math.min(40, Math.max(3, ...rows.slice(0, 400).map(r => String(r[c] ?? "").length))) * ch + 14);
    const numW = String(rows.length).length * ch + 18, total = numW + sheet.widths.reduce((a, b) => a + b, 0);
    const cell = (text, w, head) => div().w(w).h_full().flex_none().px(6).flex().items_center().border_r(1).border_color(t.border)
      .when(head, el => el.bg(t.raised).text_color(t.dim).justify_center()).child(div().min_w(0).truncate().child(text));
    const line = (cells, n) => h_flex().w(total).h(rowH).flex_none().border_b(1).border_color(t.border)
      .child(cell(n, numW, true)).children(cells);
    return v_flex().flex_1().min_h(0).text_size(12)
      .when(table.sheets.length > 1, el => el.child(h_flex().id("pf-sheets").flex_none().px(8).py(5).gap(2).overflow_x_scroll()
        .border_b(1).border_color(t.border).children(table.sheets.map((s, i) => h_flex().id(`pf-sheet-${i}`).h(22).px(8).flex_none()
          .items_center().rounded(round(6)).text_size(11.5).cursor_pointer().text_color(i === table.at ? t.foreground : t.dim)
          .when(i === table.at, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { table.at = i; cx.notify(); }).child(s.name || `Sheet ${i + 1}`)))))
      .child(rows.length === 0
        ? div().p(12).text_color(t.dim).child("Empty sheet")
        : div().flex_1().min_h(0).relative()
          .child(div().id("pf-table-x").size_full().overflow_x_scrollbar()
            .child(v_flex().w(total).h_full()
              .child(line(sheet.widths.map((w, c) => cell(letters(c), w, true)), ""))
              .child(div().flex_1().min_h(0).child(v_virtual_list("pf-table", rows.length, rowH, (i) => String(i), (range) =>
                rows.slice(range.start, range.end).map((r, k) => line(sheet.widths.map((w, c) => cell(String(r[c] ?? ""), w)), String(range.start + k + 1))))
                .size_full()))))
          .child(Scrollbar.vertical("pf-table").viewport_from_layout().absolute().inset_0()))
      .when(Boolean(sheet.more), el => el.child(div().flex_none().px(12).py(4).text_size(11).text_color(t.dim)
        .child(`Showing the first ${rows.length} rows`)));
  }

  // The Markdown with each ```mermaid block as its picture, once drawn (local only).
  markdownText(text, cx) {
    if (!/```mermaid/.test(text) || !local(null)) return text;
    const dark = Boolean(settings()?.dark), missing = [];
    this.diagrams ??= new Map();
    const out = text.replace(/^```mermaid[^\n]*\r?\n([\s\S]*?)^```[ \t]*$/gm, (block, code) => {
      const key = `${dark ? "dark" : "light"}\n${code.trim()}`, got = this.diagrams.get(key);
      if (got?.png) return `![diagram](data:image/png;base64,${got.png})`;
      if (!got) missing.push(key);
      return `${block}\n\n*${got?.error ? `Mermaid: ${got.error}` : "Drawing the diagram…"}*`;
    });
    if (missing.length && !checking()) {
      for (const key of missing) this.diagrams.set(key, { pending: true });
      cx.spawn(async (cx) => {
        try {
          const stamp = String(Date.now()), dir = native(previewDir()), input = `${previewDir()}/${stamp}-mermaid.json`;
          await ps(`New-Item -ItemType Directory -Force -Path ${q(dir)} | Out-Null`);
          await writeTextFile(input, JSON.stringify(missing.map((k) => k.slice(k.indexOf("\n") + 1))), null);
          const drawn = await script("mermaid.ps1", ["-In", native(input), "-Out", dir, "-Stamp", stamp, "-Background", theme().background, ...(dark ? ["-Dark"] : [])]);
          missing.forEach((key, i) => this.diagrams.set(key, drawn[i]?.png ? { png: drawn[i].png } : { error: drawn[i]?.error ?? "no picture" }));
        } catch (e) {
          for (const key of missing) this.diagrams.set(key, { error: String(e.message ?? e) });
        }
        cx.notify();
      });
    }
    return out;
  }

  render(cx) {
    wantsPixel();
    if (this.ui === "menu") return this.renderMenu();
    if (this.ui === "ask") return this.renderAsk();
    this.catchUp(cx);
    if (key() !== this.context?.key) { this.sel = null; this.closeSearch(false, false); this.refresh(cx); }
    else this.refreshIfDue(cx);
    this.follow(cx);
    if (this.code && !checking()) this.readHead(cx);
    if (!checking()) this.scanIgnored(cx);
    if (this.code && this.wrapped !== pref("wrap")) { this.wrapped = pref("wrap"); this.code.set_soft_wrap(this.wrapped); }
    const flat = pref("onlyChanged") && Boolean(this.root), filtered = flat || pref("hideIgnored");
    const t = theme();
    const font = this.code ? settings() : null;
    const bare = props()?.bare === true, acts = this.acts(), dirty = this.dirty();
    const dock = layoutOptions()?.files_dock; // undefined when the shown layout has no such option
    const markdown = Boolean(this.code) && /\.(md|markdown)$/i.test(this.file ?? "");
    const html = Boolean(this.code) && HTML.test(this.file ?? "");
    const ext = extOf(this.file);
    const pdf = (ext === "pdf" || OFFICE.has(ext)) && !this.fileError;
    const sep = this.code ? DELIMITED[ext] : undefined, csv = Boolean(sep);
    const sheet = SHEETS.has(ext) && !this.fileError;
    const preview = (markdown || html || csv) && this.mode === "preview";
    // HTML is laid out for the width it was shown at: a resized panel shows it again.
    const drawnAt = this.pageJob?.running ? this.pageJob.width : this.pages?.width;
    if (html && preview && drawnAt && local(this.on) && !checking()
      && this.pagesWidth && Math.abs(this.pagesWidth - drawnAt) > 4 && !this.reflowing) {
      this.reflowing = true;
      cx.timer.after(150, (cx) => { this.reflowing = false; if (this.mode === "preview" && HTML.test(this.file ?? "")) this.renderPages(cx, "html"); });
    }
    // An image only takes the size it's given, so each page gets the measured width and its own height.
    // HTML keeps the width it was laid out at until it's shown again at the new one.
    const pad = html ? 0 : 12, width = html && this.pages?.width ? this.pages.width : Math.max(0, (this.pagesWidth ?? 0) - 2 * pad);
    const pages = () => this.pages
      ? v_flex().id("pf-pages").flex_1().min_h(0).overflow_y_scrollbar().when(!html, el => el.p(pad).gap(10))
        .on_size_change((size, cx) => { if (size.width !== this.pagesWidth) { this.pagesWidth = size.width; cx.notify(); } })
        .children(this.pages.list.map((page, i) => image(page).w(width).h(width * (this.pages.ratios[i] ?? 1.4)).flex_none()))
        .when(this.pages.total > this.pages.list.length, el => el.child(div().p(8).text_size(11).text_color(t.dim)
          .child(this.pageJob?.running && !this.pagesError
            ? `Drawing pages ${this.pages.list.length + 1}–${Math.min(this.pages.total, MOST_PAGES)} of ${this.pages.total}…`
            : this.pagesError || `Showing the first ${this.pages.list.length} of ${this.pages.total} pages`)))
      : div().p(12).text_color(t.dim).child(this.pagesError || "Rendering…");
    // NERDLAB: in the pixel look the frame carries the pressed state and hover only brightens the icon or label.
    const tool = (id, icon, tip, action, on = false) => framed(h_flex().id(id).tooltip(tip).size(22).flex_none().items_center().justify_center().rounded(round(6))
      .cursor_pointer().text_color(on ? t.foreground : t.muted).hover(s => (pixel ? s.text_color(t.foreground) : s.bg(t.hover)))
      .when(on && !pixel, el => el.bg(t.selected)), t, on)
      .on_click((_e, cx) => action(cx)).child(svg(`mods/${SELF}/${icon}.svg`).size(14).when(pixel, el => el.relative()));
    const chip = (id, label, on, action) => framed(h_flex().id(id).h(22).px(7).flex_none().items_center().rounded(round(6))
      .text_size(11.5).cursor_pointer().text_color(on ? t.foreground : t.dim).when(on && !pixel, el => el.bg(t.selected))
      .hover(s => (pixel ? s.text_color(t.foreground) : s.bg(t.hover))), t, on).on_click((_e, cx) => action(cx))
      .child(pixel ? div().relative().font_bold().child(label) : label);
    const dockButton = (value, icon, tip) => framed(h_flex().id(`pf-dock-${value}`).tooltip(tip).size(22).flex_none().items_center().justify_center()
      .rounded(round(6)).cursor_pointer().text_color(dock === value ? t.foreground : t.dim).when(dock === value && !pixel, el => el.bg(t.selected))
      .hover(s => (pixel ? s.text_color(t.foreground) : s.bg(t.hover))), t, dock === value)
      .on_click((_e, cx) => {
        if (dock === value) return;
        cx.spawn(async () => {
          try { await setLayoutOption("files_dock", value); }
          catch (e) { notify({ title: "Couldn't move the Files panel", body: message(e), level: "error" }); }
        });
      })
      .child(svg(`mods/${SELF}/${icon}.svg`).size(14).when(pixel, el => el.relative()));
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .on_size_change((size) => { this.panelWidth = size.width; this.panelHeight = size.height; })
      .when(!bare && !pixel, el => el.rounded(round(10)).bg(t.background).border_1().border_color(t.border))
      // NERDLAB: the pixel frame, with room inside for it and its shadow.
      .when(pixel, el => el.relative().pl(2).pr(4).pt(2).pb(4).font_family(PIXEL_FONT).text_size(12).children(box(t.surface, t.background, "#00000055")))
      .child(h_flex().relative().h(bare ? 32 : 42).flex_none().px(14).gap(pixel ? 6 : 8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(this.file), el => el.child(div().id("files-back").tooltip("Back to the file list").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); narrowPanel(); cx.notify(); }).child("←")))
        .child((pixel ? div().font_bold() : bare ? div().font_medium() : div().font_semibold()).child(pixel ? "FILES" : "Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim)
          .child((dirty ? "● " : "") + (this.file && absolute(this.file) ? baseName(this.file) : this.file ?? this.root?.split(/[\\/]/).pop() ?? "")))
        .when(!this.file && acts, el => el
          .child(tool("pf-new-file", "file-plus", "New file", () => this.ask("newFile", { abs: this.here(), dir: true })))
          .child(tool("pf-new-folder", "folder-plus", "New folder", () => this.ask("newFolder", { abs: this.here(), dir: true }))))
        .when(!this.file && Boolean(this.root), el => el.child(tool("pf-refresh", "refresh", "Refresh", (cx) => this.reload(cx))))
        .when(!this.file && Boolean(this.root) && local(this.on), el => el.child(tool("pf-search", "search", "Search in files (Ctrl+Shift+F)", (cx) => this.openSearch(cx), Boolean(this.search))))
        .when(Boolean(this.file) && Boolean(this.fileAbs), el => el.child(tool("pf-ask", "ask", "Ask the agent about this file", () => askAgentAbout(this.fileAbs))))
        .when(!this.file && flat, el => el.child(chip("pf-only-changed", "Changed", true, () => setPref("onlyChanged", false))
          .tooltip("Only changed files: click to show them all")))
        .child(tool("pf-view", "view", "View options", () => this.viewMenu(), filtered))
        .when(markdown || html || csv, el => el
          .child(chip("pf-code", "Code", !preview, (cx) => { this.mode = "code"; cx.notify(); }))
          .child(chip("pf-preview", "Preview", preview, (cx) => {
            this.mode = "preview";
            if (html) this.renderPages(cx, "html");
            cx.notify();
          })))
        .when((html || pdf || sheet || csv) && local(this.on), el => el.child(tool("pf-browser", "external", html ? "Open in browser" : "Open in the default app", (cx) => {
          const abs = this.fileAbs;
          cx.spawn(async () => {
            try { await ops.open(abs); }
            catch (e) { notify({ title: `Couldn't open ${baseName(abs)}`, body: message(e), level: "error" }); }
          });
        })))
        .when(Boolean(this.code) && !preview, el => el.child(tool("pf-find", "search", "Find and replace (Ctrl+F / Ctrl+H)", (cx) => this.openFinder(cx))))
        .when(Boolean(this.code) && !preview && this.diff.marks.length > 0, el => el.child(chip("pf-changes", `±${this.diff.marks.length}`, false, (cx) => this.goChange(null, cx))
          .tooltip(`${this.diff.marks.length === 1 ? "1 change" : `${this.diff.marks.length} changes`} since the last commit: go to the next`)))
        .when(dirty, el => el.child(chip("pf-save", "Save", true, (cx) => this.save(cx))))
        .when(dock !== undefined, el => el.child(h_flex().flex_none().gap(2).pl(4)
          .child(dockButton("left", "dock-left", "Files on the left"))
          .child(dockButton("right", "dock-right", "Files on the right"))
          .child(dockButton("max", "dock-max", "Maximize Files")))))
      .when(Boolean(this.conflict), el => el.child(h_flex().flex_none().px(14).py(6).gap(8).items_center().text_size(12)
        .bg(t.raised).border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).text_color(t.ansi1).child(`Not saved: ${this.conflict}. The file may have changed on disk.`))
        .child(chip("pf-overwrite", "Overwrite", true, (cx) => this.save(cx, true)))
        .child(chip("pf-reload", "Reload", false, (cx) => this.discard(cx)))))
      .when(!this.file && Boolean(this.search), el => el.child(this.renderSearchBar(t, cx)))
      .when(!this.file, el => el.child(this.search?.query
        ? this.renderSearchResults(t, cx)
        : v_flex().id("files-tree").track_focus(this.handle)
          .on_key_down((e, cx) => this.key(e, cx))
          .on_mouse_down("right", (_e, cx) => this.menu(null, cx))
          .on_drop((e, cx) => this.dropped(e.paths, null, cx))
          .flex_1().min_h(0).overflow_y_scrollbar().p(6).children(flat ? this.changedRows(t) : this.rows("", 0, [], t))
          .when(flat && !this.error && this.relMarks().size === 0, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.loading ? "Loading files…" : "No changed files")))
          .when(!flat && (Boolean(this.error) || !this.entries.get("")?.length), el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
          .when(flat && Boolean(this.error), el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error)))
          .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.picture
        ? h_flex().flex_1().min_h(0).p(12).items_center().justify_center().child(image(this.picture).size_full())
        : pdf
          ? pages()
        : sheet
          ? this.table ? this.renderTable(this.table, t) : div().p(12).text_color(t.dim).child("Reading the spreadsheet…")
        : this.code
          ? preview
            ? html
              ? pages()
            : csv
              ? this.renderTable(this.csvTable(sep), t)
              : TextView.markdown("pf-markdown", this.markdownText(this.code.value(), cx)).selectable().scrollable().flex_1().min_h(0).px(16).py(10)
            : v_flex().flex_1().min_h(0)
              .on_key_down((e, cx) => {
                const k = e.keystroke;
                if (k === "ctrl-s" || k === "cmd-s") { this.save(cx); cx.stop_propagation(); }
                else if (k === "ctrl-f" || k === "cmd-f") { this.openFinder(cx, false); cx.stop_propagation(); }
                else if (k === "ctrl-h" || k === "cmd-h") { this.openFinder(cx, true); cx.stop_propagation(); }
                else if (e.key === "escape" && this.finder) { this.closeFinder(); cx.stop_propagation(); cx.notify(); }
              })
              .when(Boolean(this.finder), el => el.child(this.renderFinder(t)))
              .child(h_flex().flex_1().min_h(0).items_start()
                .child(Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_w(0).h_full())
                .when(this.diff.marks.length > 0, el => el.child(this.ruler(t, font))))
          : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
