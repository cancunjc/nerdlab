// Builds the "Kawaii pets" office style (defaults/mods/nerds-styles/styles/kawaii): the 22 pets drawn by kawaii-draw.mjs as
// sprite sheets (plus the few still layers the away figure and the pickers use), the desk props and effects and the pastel
// office from kawaii-office.mjs, the style.json (with the pets' names and traits), the preview and the rig.json that
// animates them. Every cast layer keeps the paper canvas (0 -12 120 116), so cutout.js stacks them the same way.
//
//   node nerdlab/scripts/build-kawaii.mjs

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PETS, drawPet, drawSheets } from "./kawaii-draw.mjs";
import { castProps, officeProps, previewSvg } from "./kawaii-office.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const STYLE = join(ROOT, "defaults", "mods", "nerds-styles", "styles", "kawaii");
const CAST = join(STYLE, "cast"), OFFICE = join(STYLE, "office");
let written = 0, bytes = 0;
const put = (dir, path, text) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
  written++;
  bytes += Buffer.byteLength(text);
};

// ---------- the rig (cutout.js plays it; see rigZones there) ----------
// Every mood but "away" is a "figure": the sprite sheets (kawaii-draw.mjs drawSheets) draw the whole pet, the paper layers
// stay out. A sheet slides one frame per step, one way round its period; "vary" gives each pet its own tempo (up to that
// share faster or slower, by its slot) so a room never moves in step. Effects ride on top with windows, spans and loops.
const Ly = (src, z, more = {}) => ({ src, z, ...more });
const Sh = (name, z, frames, period, more = {}) => Ly(`{id}/sheet-${name}.svg`, z, { sheet: frames, period, still: true, ...more });
const REST_BINS = [0, 0.14, 0.2, 0.36, 0.5, 0.56, 0.7, 0.82, 0.94, 1];
// A Z that rises, drifts and fades, one way.
const Z = (src, period) => Ly(src, "over", { seq: [["top", [[0, 5], [1, -17]], period, "ease-out"], ["left", [[0, -1], [0.5, 4], [1, 2]], period, "ease-in-out"],
  ["opacity", [[0, 0], [0.12, 1], [0.7, 0.9], [1, 0]], period, "linear"]] });
const RIG = {
  base: [],
  modes: {
    typing: { figure: true, vary: 0.3, add: [
      Sh("type-body", "torso", 12, 1400), Sh("type-arms", "front", 12, 1400),
      Ly("fx-tap-a.svg", "over", { window: [0, 0.5], period: 1400, scale: { from: 1.1, to: 0.88, period: 1400, anchor: [100, 48] } }),
      Ly("fx-tap-b.svg", "over", { window: [0.5, 1], period: 1400, scale: { from: 0.88, to: 1.1, period: 1400, anchor: [16, 50] } }),
    ] },
    waving: { figure: true, vary: 0.25, add: [
      Sh("wave-body", "torso", 8, 960),
      Ly("bubble.svg", "over", { still: true, scale: { from: 0.95, to: 1.08, period: 480, anchor: [89, 24] } }),
      Ly("bang.svg", "over", { still: true, scale: { from: 0.9, to: 1.16, period: 480, anchor: [98, 10] }, loops: [["left", -0.6, 0.6, 160, "linear"]] }),
      Ly("fx-alarm-{f}.svg", "over", { frames: ["a", "b"], period: 300 }),
      Ly("fx-sweat.svg", "head", { loops: [["top", -0.5, 2.4, 1500, "ease-in"], ["opacity", 1, 0.35, 1500]] }),
    ] },
    urgent: { figure: true, vary: 0.15, body: [["top", 0, -3, 280, "ease-out"], ["left", -0.8, 0.8, 140, "linear"]], add: [
      Sh("wave-body", "torso", 8, 520),
      Ly("bubble.svg", "over", { still: true, scale: { from: 0.92, to: 1.12, period: 300, anchor: [89, 24] } }),
      Ly("bang.svg", "over", { still: true, scale: { from: 0.86, to: 1.22, period: 300, anchor: [98, 10] }, loops: [["left", -1, 1, 120, "linear"]] }),
      Ly("fx-alarm-{f}.svg", "over", { frames: ["a", "b"], period: 180 }),
      Ly("fx-sweat.svg", "head", { loops: [["top", -0.5, 2.4, 900, "ease-in"]] }),
    ] },
    cheer: { figure: true, vary: 0.3, add: [
      Sh("cheer-body", "torso", 12, 1900, { room: 12 }),
      Ly("fx-confetti-{f}.svg", "over", { frames: ["a", "b", "c"], period: 1700 }),
      Ly("fx-done-{f}.svg", "over", { frames: ["a", "b"], period: 600, scale: { from: 1.04, to: 0.96, period: 1500, anchor: [90, 8] } }),
    ] },
    asleep: { figure: true, vary: 0.3, add: [
      Sh("sleep-body", "torso", 12, 4800), Sh("sleep-arms", "front", 12, 4800), Z("fx-z-a.svg", 2600), Z("fx-z-b.svg", 3500),
    ] },
    rest: { figure: true, vary: 0.3, body: [["top", 0, -1.4, 2600, "ease-in-out"]], add: [
      Sh("rest-body", "torso", 9, 7000, { bins: REST_BINS }), Sh("rest-arms", "front", 9, 7000, { bins: REST_BINS }),
      Ly("fx-slurp.svg", "over", { spans: [[0.82, 0.94]], period: 7000, loops: [["top", 0, -1.2, 500, "ease-out"]] }),
      Ly("steam.svg", "over", { spans: [[0, 0.68]], period: 7000, still: true, loops: [["top", 0, -5, 2000], ["opacity", 0.9, 0.15, 2000]] }),
    ] },
    clap: { figure: true, vary: 0.25, add: [
      Sh("clap-body", "torso", 6, 600), Sh("clap-arms", "front", 6, 600),
      Ly("fx-clap.svg", "over", { spans: [[2 / 6, 3 / 6], [5 / 6, 1]], period: 600 }),
    ] },
    away: { add: [] },
  },
};

// Start clean (the style folder itself stays: a shell may be standing in it).
for (const f of ["cast", "office", "preview.svg", "rig.json", "style.json"]) rmSync(join(STYLE, f), { recursive: true, force: true });
for (const [name, svg] of Object.entries(castProps())) put(CAST, `${name}.svg`, svg);
for (const [name, svg] of Object.entries(officeProps())) put(OFFICE, `${name}.svg`, svg);
// The pennants and the papel picado of the seasons are tinted svgs: copied as they are.
for (const f of ["pennant.svg", "picado.svg", "ofrenda.svg"]) {
  const src = join(ROOT, "defaults", "mods", "nerds-agents", "office", f);
  mkdirSync(OFFICE, { recursive: true });
  copyFileSync(src, join(OFFICE, f));
  written++;
}
for (const id of Object.keys(PETS)) {
  for (const [name, svg] of Object.entries({ ...drawPet(id), ...drawSheets(id) })) put(CAST, `${id}/${name}.svg`, svg);
}
const look = (id) => { const d = drawPet(id); return [d.torso, d["head-rest"], d["arm-rest-l"]]; };
put(STYLE, "preview.svg", previewSvg({ a: look("bruno"), b: look("sam"), c: look("astro") }));
put(STYLE, "rig.json", JSON.stringify(RIG, null, 1) + "\n");
put(STYLE, "style.json", JSON.stringify({
  name: "Kawaii pets",
  description: "A pastel pet office: 22 chibi dachshunds, chihuahuas, corgis, schnauzers, cats and friends at their desks, with curtains, a Christmas tree and a cozy radio.",
  theme: "nerds-kawaii",
  scene: "kawaii",
  assets: { office: "office", cast: "cast", rig: "rig.json" },
  names: Object.fromEntries(Object.entries(PETS).map(([id, p]) => [id, { name: p.name, trait: p.trait }])),
}, null, 2) + "\n");
console.log(`kawaii: ${written} files, ${(bytes / 1e6).toFixed(2)} MB in ${STYLE}`);
