// HerdrProMax: Herdr's Files panel plus file actions, editing and previews
// (ideas from MahzzTerm). upstream.js is an exact copy of
// defaults/mods/files/main.js; copy it again after each upstream merge
// (promax/README.md). Everything ProMax adds lives in this file.
//
// - Right-click a row, or the empty tree, for its menu. With the tree focused:
//   ↑/↓ move, →/← open and close folders, Enter opens, F2 renames, Delete
//   moves to the Recycle Bin, Ctrl+C / Ctrl+X / Ctrl+V copy, cut and paste files.
// - Text files open editable; Ctrl+S saves. Unsaved edits stay per file while
//   the app runs (● marks them). Markdown has a Preview; images show.
// - PDFs show as page images (Windows' own PDF renderer, in pages.ps1). HTML
//   has a Preview too: Microsoft Edge prints the editor's text, as shown in
//   a browser, to pages; the header's arrow opens it in the default browser.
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
//   settings.json like Settings > Look does (promax/layout/generate.py).
// Actions, editing and image previews work on this computer on Windows. On
// another machine, or with WSL, the panel stays read-only like Herdr's.

import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input, TextView, Scrollbar, v_virtual_list } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, writeTextFile, theme, settings, window, props,
  openOverlay, closeOverlay, notify, shared, setShared, appHome, checking, layoutOptions } from "herdr";
import Files from "./upstream.js";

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

const SELF = "promax-files";
const CLIPBOARD = "promax-files.clipboard"; // { paths: [absolute], cut } — files to paste
const CHANGED = "promax-files.changed"; // bumped after each action so every copy re-renders
const IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg"]);
const OFFICE = new Set(["doc", "docx", "rtf", "odt", "ppt", "pptx", "odp"]); // pages, through a PDF
const SHEETS = new Set(["xlsx", "xlsm", "xls", "ods"]); // a table, through sheets.ps1
const DELIMITED = { csv: ",", tsv: "\t" }; // a table, read here
const OPEN = "promax-files.open"; // { path, line, column, at }: link.js asks the panel to show a file
const BAD_NAME = /[\\/:*?"<>|]/;
// One VM runs every copy of this mod: the panel and its popups share this.
const bus = globalThis[Symbol.for("promax.files")] ??= { seq: 0, events: [], jobs: [], waiters: new Set() };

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
// The page as Edge should print it: sheets as wide as the panel, one after
// another, no margins, backgrounds kept, links and images relative to the real
// file. The byte order mark makes Edge read it as the UTF-8 the editor holds.
function printable(text, abs, width) {
  const add = `<base href="${folderUrl(abs)}"><style>@page{size:${width}px ${Math.round(width * 1.4)}px;margin:0}`
    + `html{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style>`;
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
  // A PDF's pages, or an HTML page's (from its text), as images in the preview folder.
  // `width`: the panel's, in logical pixels; pages are drawn at twice that, for sharp text.
  async pages(kind, abs, text, width) {
    const stamp = String(Date.now()), dir = native(previewDir());
    let file = trimmed(abs);
    if (kind === "html") {
      await ps(`New-Item -ItemType Directory -Force -Path ${q(dir)} | Out-Null`);
      file = `${dir}\\${stamp}.html`;
      await writeTextFile(file, printable(text, abs, width), null);
    }
    const flag = { html: "-Html", pdf: "-Pdf", office: "-Office" }[kind];
    const out = await script("pages.ps1", [flag, file, "-Out", dir, "-Stamp", stamp, "-Width", String(Math.min(3200, width * 2))]);
    return { list: out.pages.map((name) => `mods/${SELF}/.preview/${name}`), ratios: out.ratios, total: out.total };
  },
  // A spreadsheet's sheets as rows of text: { sheets: [{ name, rows, more }] }.
  async sheets(abs) {
    return script("sheets.ps1", ["-File", trimmed(abs), "-Out", native(previewDir()), "-Stamp", String(Date.now())]);
  },
};

// Runs one of this mod's scripts and reads the JSON it prints.
async function script(name, args) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", native(`${appHome()}/mods/${SELF}/${name}`), ...args], { timeout: 180000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "PowerShell failed").trim().split(/\r?\n/)[0].replace(/^[\w-]+ : /, ""));
  return JSON.parse(r.stdout.trim());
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

// Work a popup starts runs in the panel's task: closing a popup cancels its own.
function enqueue(job) {
  bus.jobs.push(job);
  for (const wake of bus.waiters) wake();
  bus.waiters.clear();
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

function menuItems(p) {
  const tg = p.target, acts = local(p.on), folder = tg.dir ? tg.abs : parentAbs(tg.abs);
  const ask = (kind, target) => () => openOverlay({ mod: SELF, kind: "dialog", width: 420, props: { promax: "ask", ask: kind, target } });
  const job = (fn) => () => enqueue(fn);
  const groups = [];
  if (!tg.root && acts) groups.push([
    { label: tg.dir ? "Open in Explorer" : "Open with default app", run: job(() => ops.open(tg.abs)) },
    { label: "Reveal in Explorer", run: job(() => ops.reveal(tg.abs)) },
  ]);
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
  if (!tg.root) groups.push([
    { label: "Copy path", run: (cx) => cx.write_to_clipboard(native(tg.abs)) },
    { label: "Copy relative path", run: (cx) => cx.write_to_clipboard(native(tg.rel)) },
  ]);
  else groups.push([{ label: "Refresh", run: () => post({}) }]);
  if (!tg.root && acts) groups.push([{ label: "Move to Recycle Bin", keys: "Del", danger: true, run: ask("trash", tg) }]);
  return groups;
}

export default class ProFiles extends Files {
  init(p, cx) {
    this.ui = props()?.promax; // "menu" or "ask": this copy is one of the panel's popups
    this.handle = cx.focus_handle();
    if (this.ui) return this.initPopup(cx);
    this.drafts = new Map(); // native absolute path → { text, original }: unsaved edits
    this.visible = [];
    this.seen = bus.seq;
    super.init(p, cx);
    cx.spawn(async () => {
      for (;;) {
        while (bus.jobs.length) {
          const job = bus.jobs.shift();
          try { await job(); } catch (e) { notify({ title: "File action failed", body: message(e), level: "error" }); }
        }
        await new Promise(resolve => bus.waiters.add(resolve));
      }
    });
    if (!checking() && local(null)) ps(`Remove-Item -Path ${q(native(previewDir()) + "\\*")} -Force -Recurse -ErrorAction SilentlyContinue`).catch(() => {});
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
    const t = theme();
    let n = -1;
    const row = (it) => {
      const i = ++n;
      return h_flex().id(`pf-mi-${i}`).h(31).px(8).gap(9).rounded(7).items_center().justify_between()
        .text_color(it.danger ? t.ansi1 : t.foreground)
        .when(i === this.at, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.choose(i, cx))
        .child(div().flex_1().child(it.label))
        .child(div().text_size(11).text_color(t.dim).child(it.keys ?? ""));
    };
    const count = this.actions.length;
    return v_flex().id("pf-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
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
    const t = theme(), p = props(), tg = p.target, kind = p.ask;
    const title = {
      newFile: "New file", newFolder: "New folder", rename: `Rename ${baseName(tg.abs)}`,
      trash: `Move ${baseName(tg.abs)} to the Recycle Bin?`,
    }[kind];
    const ok = { newFile: "Create", newFolder: "Create", rename: "Rename", trash: "Move to Recycle Bin" }[kind];
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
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
      .w_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .when(kind === "trash", el => el.child(div().pt(12).text_size(12.5).text_color(t.muted)
        .child("You can restore it from the Recycle Bin.")))
      .when(kind !== "trash", el => el
        .child(div().pt(16).pb(7).text_size(11.5).text_color(t.dim).truncate()
          .child(kind === "rename" ? "Name" : `In ${native(tg.abs)}`))
        .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent).bg(t.background)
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
    openOverlay({ mod: SELF, kind: "dialog", width: 420, props: { promax: "ask", ask: kind, target } });
  }
  menu(rel, cx) {
    cx.stop_propagation();
    if (!this.root) return;
    this.handle.focus();
    if (rel != null) this.sel = rel;
    const target = rel != null ? this.target(rel) : { abs: this.root, rel: "", dir: true, root: true };
    openOverlay({ mod: SELF, kind: "popup", width: 240, props: { promax: "menu", target, on: this.on } });
    cx.notify();
  }
  reload(cx) {
    if (this.context) this.context.catchUp = true;
    this.refreshIfDue(cx);
    cx.notify();
  }

  // Applies what our popups (or another copy) did.
  catchUp(cx) {
    for (const ev of bus.events) {
      if (ev.seq <= this.seen) continue;
      this.seen = ev.seq;
      if (this.context) this.context.catchUp = true;
      if (ev.moved) this.moved(...ev.moved);
      if (ev.trashed) this.trashed(ev.trashed);
      if (ev.reveal) this.reveal(ev.reveal, ev.open, cx);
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

  key(e, cx) {
    const k = e.keystroke, list = this.visible, i = list.indexOf(this.sel);
    const entry = this.sel != null ? this.entryOf(this.sel) : null;
    const acts = this.acts();
    if (k === "down" || k === "up") {
      const next = list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + (k === "down" ? 1 : -1)))];
      if (next !== undefined) this.sel = next;
    } else if (k === "right" && entry?.dir) { if (!this.folders.has(this.sel)) this.toggle(this.sel, cx); }
    else if (k === "left" && this.sel != null) {
      if (entry?.dir && this.folders.has(this.sel)) this.toggle(this.sel, cx);
      else if (this.sel.includes("/")) this.sel = parentOf(this.sel);
    } else if (k === "enter" && entry) { if (entry.dir) this.toggle(this.sel, cx); else this.show(this.sel, cx); }
    else if (k === "escape" && this.sel != null) this.sel = null;
    else if (k === "f2" && acts && entry) this.ask("rename", this.target(this.sel));
    else if (k === "delete" && acts && entry) this.ask("trash", this.target(this.sel));
    else if ((k === "ctrl-c" || k === "ctrl-x") && acts && entry) setShared(CLIPBOARD, { paths: [this.abs(this.sel)], cut: k === "ctrl-x" });
    else if (k === "ctrl-v" && acts && shared(CLIPBOARD)?.paths?.length) { const folder = this.here(); enqueue(() => paste(folder)); }
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // ---- The file view: editable text, Markdown preview, images ----

  show(path, cx) {
    this.stash();
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    // A path outside the panel's folder (a terminal link) is shown by its absolute path.
    const outside = Boolean(path) && absolute(path);
    this.fileAbs = outside ? native(path) : path && this.root ? this.abs(path) : null;
    this.picture = null; this.conflict = null; this.mode = "code"; this.original = null; this.editable = false;
    this.pages = null; this.pagesFor = null; this.pagesError = null; this.table = null; this.tableFor = null;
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
        const text = draft ? draft.original : await readTextFile(outside ? abs : under(this.root, path), { on });
        if (this.fileAbs !== abs || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), big = text.length > 400000;
        this.original = text;
        this.editable = !big && local(on);
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: !this.editable,
          value: draft ? draft.text : big ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        if (this.editable) this.code.on("change", (_e, cx) => { this.track(); cx.notify(); });
        if (DELIMITED[ext]) this.mode = "preview";
        const goto = this.goto;
        if (goto && same(goto.abs, abs) && goto.line) {
          this.goto = null;
          const at = offsetOf(this.code.value(), goto.line, goto.column);
          this.code.set_selected_range({ start: at, end: at });
          this.mode = "code";
          this.code.focus();
        }
      } catch { if (this.fileAbs === abs && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  // Turns the open PDF, or the HTML in the editor, into page images.
  renderPages(cx, kind) {
    const abs = this.fileAbs, context = this.context, text = kind === "html" ? this.code.value() : null;
    if (this.rendering === abs || (kind === "html" && this.pagesFor === text)) return;
    this.rendering = abs; this.pagesError = null;
    cx.spawn(async cx => {
      try {
        const pages = await ops.pages(kind, abs, text, Math.max(480, Math.round(this.panelWidth ?? 1280)));
        if (this.fileAbs === abs && this.current(context)) { this.pages = pages; this.pagesFor = text; }
      } catch (e) {
        if (this.fileAbs === abs) this.pagesError = `Cannot preview this ${{ pdf: "PDF", office: "document" }[kind] ?? "page"}: ${message(e)}`;
      } finally { if (this.rendering === abs) this.rendering = null; cx.notify(); }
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

  rows(prefix, depth, out, t) {
    if (prefix === "" && depth === 0) this.visible = [];
    if (out.length >= TOTAL || depth > 40) return out;
    const clip = shared(CLIPBOARD);
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      const abs = this.abs(path), cut = clip?.cut && clip.paths?.some(p => same(p, abs)), draft = this.drafts.has(abs);
      this.visible.push(path);
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(path === this.sel, el => el.bg(t.selected))
        .hover(s => s.bg(t.hover))
        .on_mouse_down("right", (_e, cx) => this.menu(path, cx))
        .on_click((_e, cx) => { this.sel = path; this.handle.focus(); if (entry.dir) this.toggle(path, cx); else this.show(path, cx); cx.notify(); })
        .child(entry.dir ? svg(`mods/files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(cut ? t.dim : t.muted))
        .child(div().flex_1().min_w(0).truncate().when(cut, el => el.text_color(t.dim)).child(entry.name))
        .when(draft, el => el.child(div().text_size(11).text_color(t.accent).child("●")))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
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
          .items_center().rounded(6).text_size(11.5).cursor_pointer().text_color(i === table.at ? t.foreground : t.dim)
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
    if (this.ui === "menu") return this.renderMenu();
    if (this.ui === "ask") return this.renderAsk();
    this.catchUp(cx);
    if (key() !== this.context?.key) { this.sel = null; this.refresh(cx); }
    else this.refreshIfDue(cx);
    this.follow(cx);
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
    // An image only takes the size it's given, so each page gets the measured width and its own height.
    const pad = html ? 0 : 12, width = Math.max(0, (this.pagesWidth ?? 0) - 2 * pad);
    const pages = () => this.pages
      ? v_flex().id("pf-pages").flex_1().min_h(0).overflow_y_scrollbar().when(!html, el => el.p(pad).gap(10))
        .on_size_change((size, cx) => { if (size.width !== this.pagesWidth) { this.pagesWidth = size.width; cx.notify(); } })
        .children(this.pages.list.map((page, i) => image(page).w(width).h(width * (this.pages.ratios[i] ?? 1.4)).flex_none()))
        .when(this.pages.total > this.pages.list.length, el => el.child(div().p(8).text_size(11).text_color(t.dim)
          .child(`Showing the first ${this.pages.list.length} of ${this.pages.total} pages`)))
      : div().p(12).text_color(t.dim).child(this.pagesError || "Rendering…");
    const tool = (id, icon, tip, action) => h_flex().id(id).tooltip(tip).size(22).flex_none().items_center().justify_center().rounded(6)
      .cursor_pointer().text_color(t.muted).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => action(cx)).child(svg(`mods/${SELF}/${icon}.svg`).size(14));
    const chip = (id, label, on, action) => h_flex().id(id).h(22).px(7).flex_none().items_center().rounded(6)
      .text_size(11.5).cursor_pointer().text_color(on ? t.foreground : t.dim).when(on, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => action(cx)).child(label);
    const dockButton = (value, icon, tip) => h_flex().id(`pf-dock-${value}`).tooltip(tip).size(22).flex_none().items_center().justify_center()
      .rounded(6).cursor_pointer().text_color(dock === value ? t.foreground : t.dim).when(dock === value, el => el.bg(t.selected))
      .hover(s => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (dock === value) return;
        cx.spawn(async () => {
          try { await setLayoutOption("files_dock", value); }
          catch (e) { notify({ title: "Couldn't move the Files panel", body: message(e), level: "error" }); }
        });
      })
      .child(svg(`mods/${SELF}/${icon}.svg`).size(14));
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .on_size_change((size) => { this.panelWidth = size.width; })
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .when(Boolean(this.file), el => el.child(div().id("files-back").tooltip("Back to the file list").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←")))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim)
          .child((dirty ? "● " : "") + (this.file && absolute(this.file) ? baseName(this.file) : this.file ?? this.root?.split(/[\\/]/).pop() ?? "")))
        .when(!this.file && acts, el => el
          .child(tool("pf-new-file", "file-plus", "New file", () => this.ask("newFile", { abs: this.here(), dir: true })))
          .child(tool("pf-new-folder", "folder-plus", "New folder", () => this.ask("newFolder", { abs: this.here(), dir: true }))))
        .when(!this.file && Boolean(this.root), el => el.child(tool("pf-refresh", "refresh", "Refresh", (cx) => this.reload(cx))))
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
      .when(!this.file, el => el.child(v_flex().id("files-tree").track_focus(this.handle)
        .on_key_down((e, cx) => this.key(e, cx))
        .on_mouse_down("right", (_e, cx) => this.menu(null, cx))
        .flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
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
                if (e.keystroke !== "ctrl-s" && e.keystroke !== "cmd-s") return;
                this.save(cx);
                cx.stop_propagation();
              })
              .child(Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0))
          : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
