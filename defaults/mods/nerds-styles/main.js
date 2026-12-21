// NerdLab office styles: one package with the office art, the characters and the color palette. This mod lists the
// styles and applies the chosen one: it saves it in shared("nerds.style") (the office and the characters read their art
// folders from there) and switches the app's colors with app.theme.
//
// A style is a folder with style.json (name, description, theme, assets: office, cast and optionally rig, the
// characters' extra animation; scene: how the office is built, "paper", "hq" or "kawaii"; names: optional { <character id>:
// { name, trait } } the character picker shows instead of the id), preview.svg and its art. Shipped styles live
// in mods/nerds-styles/styles/<id>/ (listed in styles/index.json); personal ones in <app home>/nerds-styles/<id>/ (listed
// in nerds-styles/index.json). In style.json, an asset path starting with "@/" is relative to the app home; any other
// is relative to the style's own folder.

import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, closeOverlay, run, shared, setShared, theme, appHome, readTextFile, checking } from "nerdlab";

const SELF = "nerds-styles";
const SOURCES = [{ dir: "mods/nerds-styles/styles", shipped: true }, { dir: "nerds-styles", shipped: false }];
const DEFAULT_ID = "paper";

const readJson = async (rel) => {
  try { const t = await readTextFile(`${appHome()}/${rel}`); return t ? JSON.parse(t) : null; } catch { return null; }
};

// Every style found, shipped first. Each: { id, name, description, theme, scene, names, assets (app-home-relative), preview }.
export async function loadStyles() {
  const out = [];
  for (const src of SOURCES) {
    const ids = (await readJson(`${src.dir}/index.json`))?.styles ?? [];
    for (const id of ids) {
      if (typeof id !== "string" || !/^[\w-]+$/.test(id) || out.some((s) => s.id === id)) continue;
      const base = `${src.dir}/${id}`, m = await readJson(`${base}/style.json`);
      if (!m || typeof m.name !== "string") continue;
      const path = (p) => (typeof p !== "string" ? null : p.startsWith("@/") ? p.slice(2) : `${base}/${p}`);
      out.push({ id, name: m.name, description: m.description ?? "", theme: typeof m.theme === "string" ? m.theme : null,
        scene: ["hq", "kawaii"].includes(m.scene) ? m.scene : "paper", names: m.names && typeof m.names === "object" ? m.names : null,
        assets: { office: path(m.assets?.office), cast: path(m.assets?.cast), rig: path(m.assets?.rig) }, preview: `${base}/preview.svg` });
    }
  }
  return out;
}

export function applyStyle(style) {
  setShared("nerds.style", { id: style.id, name: style.name, theme: style.theme, scene: style.scene, names: style.names ?? null, assets: style.assets });
  if (style.theme) run("app.theme", { name: style.theme });
}

export default class StylePicker extends View {
  init(_props, cx) {
    this.overlay = props()?.overlay ?? null;
    this.styles = null;
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.handle.focus();
    cx.spawn(async (cx) => { this.styles = await loadStyles(); cx.notify(); });
  }

  choose(style, cx) {
    applyStyle(style);
    cx.notify();
    if (this.overlay) closeOverlay(this.overlay);
  }

  card(style, current, t) {
    const on = style.id === current;
    return v_flex().id(`style-${style.id}`).w(150).flex_none().gap(6).p(8).rounded(8).cursor_pointer()
      .border_2().border_color(on ? t.accent : t.border ?? "#313244").bg(t.surface ?? "#181825")
      .on_click((_e, cx) => this.choose(style, cx))
      .child(image(style.preview).w(130).h(176).rounded(4))
      .child(div().text_size(13).font_bold().text_color(t.foreground).child(style.name + (on ? "  ✓" : "")))
      .child(div().text_size(11).text_color(t.muted).child(style.description));
  }

  render(_cx) {
    const t = theme();
    const current = shared("nerds.style")?.id ?? DEFAULT_ID;
    return v_flex().id(SELF).track_focus(this.handle).size_full().gap(10).p(16).rounded(12).border_1().border_color(t.border ?? "#313244")
      .bg(t.chrome ?? "#11111b")
      .child(div().text_size(15).font_bold().text_color(t.foreground).child("Office style"))
      .child(div().text_size(12).text_color(t.muted).child("Changes the office, the characters and the colors of the app together."))
      .child(h_flex().gap(12).flex_wrap()
        .children((this.styles ?? []).map((s) => this.card(s, current, t))));
  }
}
