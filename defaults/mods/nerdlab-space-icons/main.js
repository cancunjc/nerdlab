// NerdLab: space icons (idea from Space icons by scarrillo and Space tree by PostHog).
//
// Each space in the sidebar can wear an icon instead of its letter (Lucide,
// Simple Icons or Material Symbols), with its own shape and color, and one tile
// size for every space. Icon libraries are downloaded once from npm, checked
// against a pinned SHA-512, unpacked under <app home>/data/nerdlab-space-icons/
// and listed in an index.json; the sidebar mods read the shared state
// `nerdlab.spaceIcons` and draw the SVG (small NERDLAB hooks in sheet-side and
// nerds-spaces).
//
// Opens as a dialog; props { space } targets that space, else the active one.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar } from "gpui-base";
import { run, props, closeOverlay, theme, spaces, openOverlay, checking, window, appHome, readTextFile, writeTextFile,
  exec, shared, setShared } from "nerdlab";

const STORE = "nerdlab.spaceIcons";
const DATA = () => "data/nerdlab-space-icons";
const FULL = () => `${appHome()}/data/nerdlab-space-icons`;

const LIBRARIES = {
  lucide: {
    title: "Lucide", version: "1.91.0",
    url: "https://registry.npmjs.org/lucide-static/-/lucide-static-1.91.0.tgz",
    sha512: "c80ab187c1f96625f326e9f2b0bcbe0e50abcdb9666ed64477f07674686013ffcb28aa6fd433bb166c8e772a620d8a0d42396a6a8d5f63bf35b45cd9b22048ce",
    dir: "icons", member: "package/icons", namesFrom: "icons/", tags: { member: "package/tags.json", path: "tags.json", kind: "lucide" },
  },
  simple: {
    title: "Simple Icons", version: "16.41.0",
    url: "https://registry.npmjs.org/simple-icons/-/simple-icons-16.41.0.tgz",
    sha512: "dbd9ce5168c394699c3e7d8838f6d846cbc30cf9d082d237587bf6166fc10f87957bcaed75ffa1d3bbf8ac011ca3407f8f1f47defb058cf6ca673adbcecff16d",
    dir: "icons", member: "package/icons", namesFrom: "icons/",
    tags: { member: "package/data/simple-icons.json", path: "data/simple-icons.json", kind: "simple" },
  },
  material: {
    title: "Material", version: "0.51.0",
    url: "https://registry.npmjs.org/@material-symbols/svg-400/-/svg-400-0.51.0.tgz",
    sha512: "3d80e47413be86622423edbe00a5dd40286e17bafeb3a62f8df3891bd1da344f0ae9edadea561be718d3b7e8aef0bc0942c734a0e0702a3d27f7bc2081efd4c6",
    dir: "rounded", member: "package/rounded", namesFrom: "rounded/",
  },
};
const SHAPES = [["square", "Square"], ["circle", "Circle"], ["plain", "Plain"]];
const COLORS = ["", "ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1", "#e5534b", "#d4a72c", "#33b3d6", "#6e7781"];

export const iconRelPath = (lib, name) => `${DATA()}/${lib}/${LIBRARIES[lib]?.dir ?? "icons"}/${name}.svg`;

function iconWords(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) iconWords(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) iconWords(v, out);
  return out;
}

function loadStore() {
  const live = shared(STORE);
  if (live && typeof live === "object" && !Array.isArray(live)) return normalizeStore(live);
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (saved && typeof saved === "object") { const s = normalizeStore(saved); setShared(STORE, s); return s; }
  } catch {}
  return normalizeStore(null);
}
function normalizeStore(raw) {
  const spacesMap = {};
  if (raw?.spaces && typeof raw.spaces === "object") {
    for (const [id, entry] of Object.entries(raw.spaces)) {
      if (!entry || typeof entry !== "object" || typeof entry.icon !== "string") continue;
      spacesMap[id] = {
        icon: entry.icon,
        shape: SHAPES.some(([v]) => v === entry.shape) ? entry.shape : (raw.defaultShape ?? "square"),
        color: typeof entry.color === "string" ? entry.color : (raw.defaultColor ?? ""),
      };
    }
  }
  const size = Number(raw?.size);
  return {
    spaces: spacesMap,
    size: Number.isFinite(size) ? Math.max(14, Math.min(24, Math.round(size))) : 18,
    defaultShape: SHAPES.some(([v]) => v === raw?.defaultShape) ? raw.defaultShape : "square",
    defaultColor: typeof raw?.defaultColor === "string" ? raw.defaultColor : "",
  };
}
function saveStore(store) {
  setShared(STORE, store);
  try { localStorage.setItem(STORE, JSON.stringify(store)); } catch {}
}

const swatch = (t, color, fallback) => !color ? fallback : (/^#[0-9a-f]{6}$/i.test(color) ? color : (t[color] ?? fallback));

export default class SpaceIcons extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props() ?? {};
    this.spaceId = p.space ?? spaces().find((s) => s.active)?.id ?? spaces()[0]?.id ?? null;
    this.store = loadStore();
    this.lib = "lucide";
    this.states = { lucide: "loading", simple: "loading", material: "loading" };
    this.indexes = {};
    this.errors = {};
    this.query = "";
    this.search = InputState.new({ placeholder: "Search icons..." });
    this.search.on("change", (_e, cx) => { this.query = this.search.value(); cx.notify(); });
    if (!checking()) {
      cx.timer.after(120, () => { try { this.search.focus(); } catch {} });
      for (const lib of Object.keys(LIBRARIES)) this.loadIndex(lib, cx);
    } else {
      for (const lib of Object.keys(LIBRARIES)) this.states[lib] = "ready";
    }
  }

  close() { closeOverlay(props()?.overlay); }

  entry() {
    const e = this.store.spaces[this.spaceId];
    return e ?? { icon: "", shape: this.store.defaultShape, color: this.store.defaultColor };
  }

  update(patch) {
    if (!this.spaceId) return;
    const prev = this.entry();
    const next = { ...prev, ...patch };
    this.store = {
      ...this.store,
      spaces: { ...this.store.spaces, [this.spaceId]: next },
    };
    saveStore(this.store);
  }

  pick(icon) {
    this.update({ icon });
  }

  resetSpace() {
    if (!this.spaceId) return;
    const spacesMap = { ...this.store.spaces };
    delete spacesMap[this.spaceId];
    this.store = { ...this.store, spaces: spacesMap };
    saveStore(this.store);
  }

  applyShapeToAll() {
    const shape = this.entry().shape;
    const spacesMap = {};
    for (const [id, e] of Object.entries(this.store.spaces)) spacesMap[id] = { ...e, shape };
    this.store = { ...this.store, defaultShape: shape, spaces: spacesMap };
    saveStore(this.store);
  }

  applyColorToAll() {
    const color = this.entry().color;
    const spacesMap = {};
    for (const [id, e] of Object.entries(this.store.spaces)) spacesMap[id] = { ...e, color };
    this.store = { ...this.store, defaultColor: color, spaces: spacesMap };
    saveStore(this.store);
  }

  setSize(size) {
    this.store = { ...this.store, size: Math.max(14, Math.min(24, size)) };
    saveStore(this.store);
  }

  async loadIndex(lib, cx) {
    try {
      const text = await readTextFile(`${FULL()}/${lib}/index.json`);
      if (!text) { this.states[lib] = "missing"; }
      else {
        const index = JSON.parse(text);
        this.indexes[lib] = { names: Array.isArray(index.names) ? index.names : [], words: index.words ?? {} };
        this.states[lib] = "ready";
      }
    } catch (e) {
      this.states[lib] = "missing";
      this.errors[lib] = String(e?.message ?? e);
    }
    cx?.notify?.();
  }

  // Download, verify SHA-512, extract the icon folder and write index.json.
  downloadLib(lib, cx) {
    if (this.states[lib] === "downloading") return;
    const spec = LIBRARIES[lib];
    this.states[lib] = "downloading";
    this.errors[lib] = "";
    cx.notify();
    cx.spawn(async (cx) => {
      const win = !checking() && window()?.platform === "windows";
      const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
      const dataDir = FULL();
      const archive = `${dataDir}/.download-${lib}.tgz`;
      const tmp = `${dataDir}/${lib}.tmp`;
      const final = `${dataDir}/${lib}`;
      const runShell = (cmd) => win
        ? exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", cmd], { timeout: 80000 })
        : exec("sh", ["-c", cmd], { timeout: 80000 });
      try {
        await runShell(win ? `New-Item -ItemType Directory -Force -Path ${q(dataDir)} | Out-Null`
          : `mkdir -p ${q(dataDir)}`);
        const dl = await exec(win ? "curl.exe" : "curl", ["-sSL", "--fail", "--max-time", "120", spec.url, "-o", archive], { timeout: 130000 });
        if (dl.code !== 0) throw new Error((dl.stderr || "download failed").trim().split(/\r?\n/).pop());
        let hash = "";
        if (win) {
          const h = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
            `(Get-FileHash -Algorithm SHA512 -LiteralPath ${q(archive)}).Hash`], { timeout: 30000 });
          hash = (h.stdout ?? "").trim().toLowerCase();
        } else {
          const h = await exec("shasum", ["-a", "512", archive], { timeout: 30000 });
          hash = (h.stdout ?? "").trim().split(/\s+/)[0].toLowerCase();
        }
        if (hash !== spec.sha512) throw new Error(`SHA-512 mismatch for ${spec.title}: the download was not installed.`);
        // List names from the archive before extracting.
        const tar = win ? "tar.exe" : "tar";
        const listed = await exec(tar, ["-tzf", archive], { timeout: 60000 });
        if (listed.code !== 0) throw new Error((listed.stderr || "could not list the archive").trim().split(/\r?\n/).pop());
        const names = [];
        for (const line of (listed.stdout ?? "").split(/\r?\n/)) {
          const member = line.replace(/^package\//, "");
          if (!member.startsWith(spec.namesFrom) || !member.endsWith(".svg")) continue;
          const name = member.slice(spec.namesFrom.length, -4);
          if (name && !name.includes("/")) names.push(name);
        }
        names.sort();
        if (!names.length) throw new Error(`${spec.title} has no icons to unpack.`);
        if (win) await runShell(`if (Test-Path -LiteralPath ${q(tmp)}) { Remove-Item -LiteralPath ${q(tmp)} -Recurse -Force }; New-Item -ItemType Directory -Force -Path ${q(tmp)} | Out-Null`);
        else await runShell(`rm -rf ${q(tmp)} && mkdir -p ${q(tmp)}`);
        const members = [spec.member, ...(spec.tags ? [spec.tags.member] : [])];
        const ex = await exec(tar, ["-xzf", archive, "-C", tmp, "--strip-components=1", ...members], { timeout: 120000 });
        if (ex.code !== 0) throw new Error((ex.stderr || "could not extract the archive").trim().split(/\r?\n/).pop());
        const words = {};
        if (spec.tags) {
          try {
            const raw = await readTextFile(`${tmp}/${spec.tags.path}`);
            const parsed = raw ? JSON.parse(raw) : null;
            if (spec.tags.kind === "lucide" && parsed && typeof parsed === "object") {
              for (const [name, tags] of Object.entries(parsed)) words[name] = iconWords(tags).join(" ");
            } else if (spec.tags.kind === "simple" && Array.isArray(parsed)) {
              for (const item of parsed) {
                if (!item || typeof item !== "object") continue;
                const name = String(item.slug ?? "").toLowerCase();
                if (name) words[name] = iconWords([item.title, item.slug, item.aliases]).join(" ").toLowerCase();
              }
            }
          } catch { /* search still matches names */ }
        }
        if (win) await runShell(`if (Test-Path -LiteralPath ${q(final)}) { Remove-Item -LiteralPath ${q(final)} -Recurse -Force }; Move-Item -LiteralPath ${q(tmp)} -Destination ${q(final)}; Remove-Item -LiteralPath ${q(archive)} -Force -ErrorAction SilentlyContinue`);
        else await runShell(`rm -rf ${q(final)} && mv ${q(tmp)} ${q(final)} && rm -f ${q(archive)}`);
        const index = { lib, count: names.length, names, words };
        await writeTextFile(`${final}/index.json`, JSON.stringify(index), null);
        this.indexes[lib] = { names, words };
        this.states[lib] = "ready";
        this.errors[lib] = "";
      } catch (e) {
        this.states[lib] = "missing";
        this.errors[lib] = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  filtered() {
    const index = this.indexes[this.lib];
    if (!index) return [];
    const q = this.query.trim().toLowerCase();
    if (!q) return index.names.slice(0, 96).map((name) => ({ name, more: false }));
    const starts = [], contains = [];
    for (const name of index.names) {
      const lower = name.toLowerCase();
      if (lower.startsWith(q)) starts.push(name);
      else if (lower.includes(q) || (index.words[name] ?? "").toLowerCase().includes(q)) contains.push(name);
      if (starts.length >= 96) break;
    }
    return [...starts, ...contains].slice(0, 96).map((name) => ({ name }));
  }

  tile(t, label, active, action, size = 26) {
    return div().id(`si-${label.replace(/[^a-z0-9]+/gi, "-")}`).h(size).px(8).flex().items_center().justify_center()
      .rounded(6).cursor_pointer().text_size(11).text_color(active ? t.accent : t.muted)
      .when(active, (el) => el.bg(t.selected))
      .when(!active, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click(action).child(label);
  }

  render(cx) {
    const t = theme();
    const e = this.entry();
    const space = spaces().find((s) => s.id === this.spaceId);
    const spaceName = space?.name ?? "Space";
    const size = this.store.size;
    const shape = e.shape;
    const color = e.color;
    const currentColor = shared("space.colors")?.[this.spaceId] ?? "ansi6";
    const fallback = swatch(t, currentColor, t.ansi6);
    const bg = swatch(t, color, fallback);
    const spec = e.icon ? e.icon.split(":") : null;
    const iconLib = spec && LIBRARIES[spec[0]] ? spec[0] : null;
    const iconName = spec ? spec.slice(1).join(":") : "";
    const glyphColor = shape === "plain" ? bg : "#ffffff";
    const preview = h_flex().size(size).flex_none().items_center().justify_center()
      .rounded(shape === "circle" ? 999 : shape === "plain" ? 0 : 5)
      .when(shape !== "plain", (el) => el.bg(bg))
      .child(iconLib ? svg(iconRelPath(iconLib, iconName)).size(Math.round(size * 0.72)).flex_none().text_color(glyphColor)
        : div().text_size(Math.round(size * 0.55)).font_bold().text_color(shape === "plain" ? bg : "#ffffff")
            .child([...spaceName][0]?.toUpperCase() ?? "?"));
    const libState = this.states[this.lib];
    const items = this.filtered();
    const index = this.indexes[this.lib];
    const query = this.query.trim();
    const swatches = h_flex().gap(4).items_center().flex_none()
      .children(COLORS.map((c) => {
        const fill = swatch(t, c, fallback);
        const on = (color || "") === c;
        return div().id(`si-color-${c || "auto"}`).size(18).rounded(4).cursor_pointer().flex_none()
          .bg(fill).border_1().border_color(on ? t.accent : t.border)
          .tooltip(c ? c : "Space color")
          .when(c === "", (el) => el.child(div().size_full().flex().items_center().justify_center().text_size(9).font_bold().text_color(t.background).child("A")))
          .on_click((_e, cx) => { this.update({ color: c }); cx.notify(); });
      }));
    const grid = libState === "missing"
      ? v_flex().p(14).gap(8).items_center()
          .child(div().text_size(12).text_color(t.muted).child(this.errors[this.lib] || `Download ${LIBRARIES[this.lib].title} once (npm, SHA-512 checked).`))
          .child(div().id("si-download").h(28).px(12).rounded(6).bg(t.accent).text_color(t.accent_foreground).cursor_pointer().flex().items_center().text_size(12).font_medium()
            .on_click((_e, cx) => this.downloadLib(this.lib, cx)).child(`Download ${LIBRARIES[this.lib].title}`))
      : (libState === "downloading" || libState === "loading")
        ? div().p(14).text_color(t.muted).child(libState === "loading" ? "Loading…" : "Downloading…")
        : (libState === "ready" && items.length === 0)
          ? div().p(14).text_color(t.dim).child("No icons match.")
          : libState === "ready"
            ? v_flex().gap(2)
                .child(h_flex().flex_wrap().gap(2).children(items.map(({ name }) => {
                  const selected = e.icon === `${this.lib}:${name}`;
                  return div().id(`si-icon-${name}`).size(34).flex_none().flex().items_center().justify_center().rounded(6)
                    .cursor_pointer().tooltip(name)
                    .when(selected, (node) => node.bg(t.selected))
                    .when(!selected, (node) => node.hover((s) => s.bg(t.hover)))
                    .on_click((_e, cx) => { this.pick(`${this.lib}:${name}`); cx.notify(); })
                    .child(svg(iconRelPath(this.lib, name)).size(18).flex_none().text_color(selected ? t.accent : t.foreground));
                })))
                .when(Boolean(index) && (query ? true : index.names.length > items.length), (node) => node.child(div().p(6).text_size(11).text_color(t.dim)
                  .child(query ? `${items.length} shown · refine the search to see more` : `${items.length} of ${index.names.length} · type to search`)))
            : div();
    return v_flex().id("nerdlab-space-icons").track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
      })
      .size_full().p(14).gap(9).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().font_semibold().text_size(14).child("Space icon"))
        .child(div().text_size(11.5).text_color(t.dim).child(spaceName))
        .when(Boolean(e.icon), (el) => el.child(this.tile(t, "Reset", false, (_e, cx) => { this.resetSpace(); cx.notify(); })))
        .child(this.tile(t, "Esc", false, () => this.close())))
      .child(h_flex().gap(10).items_center().flex_none().p(9).rounded(8).bg(t.raised)
        .child(preview)
        .child(v_flex().gap(6).flex_1().min_w(0)
          .child(h_flex().gap(4).items_center()
            .child(div().w(46).flex_none().text_size(11).text_color(t.dim).child("Shape"))
            .children(SHAPES.map(([value, label]) => this.tile(t, label, shape === value, (_e, cx) => { this.update({ shape: value }); cx.notify(); }))))
          .child(h_flex().gap(4).items_center().flex_wrap()
            .child(div().w(46).flex_none().text_size(11).text_color(t.dim).child("Color"))
            .child(swatches))))
      .child(h_flex().gap(4).items_center().flex_none()
        .children(Object.entries(LIBRARIES).map(([id, lib]) => this.tile(t, lib.title, this.lib === id, (_e, cx) => {
          this.lib = id; cx.notify();
          if (this.states[id] === "loading") this.loadIndex(id, cx);
        }))))
      .child(h_flex().flex_none().px(4)
        .child(div().flex_1().h(26).px(8).border_1().border_color(t.input).bg(t.background).rounded(6)
          .child(div().size_full().on_key_down((ev, cx) => { if (ev.key === "escape") { this.close(); cx.stop_propagation(); } })
            .child(Input.new(this.search).h_full().text_size(11.5).text_color(t.foreground)))))
      .child(div().relative().flex_1().min_h(0)
        .child(v_flex().id("si-grid-scroll").size_full().overflow_y_scroll().child(grid))
        .child(Scrollbar.vertical("si-grid-scroll").absolute().inset_0()))
      .child(h_flex().flex_none().gap(8).items_center().text_size(11).text_color(t.dim)
        .child(div().child("All spaces"))
        .child(h_flex().gap(4).items_center()
          .child(this.tile(t, "−", false, (_e, cx) => { this.setSize(this.store.size - 2); cx.notify(); }))
          .child(div().w(34).text_center().text_color(t.foreground).child(`${size}px`))
          .child(this.tile(t, "+", false, (_e, cx) => { this.setSize(this.store.size + 2); cx.notify(); })))
        .child(div().flex_1())
        .child(this.tile(t, "Shape to all", false, (_e, cx) => { this.applyShapeToAll(); cx.notify(); }))
        .child(this.tile(t, "Color to all", false, (_e, cx) => { this.applyColorToAll(); cx.notify(); })));
  }
}

