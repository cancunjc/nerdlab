// Builds the "Heroes" office style's characters: the 22 Nerds in costume, drawn like the comic reference (see
// heroes-draw.mjs), plus the shared props, the comic effects and the rig.json that animates them
// (defaults/mods/nerds-styles/styles/heroes). Every layer keeps the paper canvas (0 -12 120 116), so cutout.js stacks
// them the same way.
//
//   node nerdlab/scripts/build-heroes.mjs

import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CAST, drawBeam, drawHero, drawOwl } from "./heroes-draw.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC = join(ROOT, "defaults", "mods", "nerds-agents", "cast");
const STYLE = join(ROOT, "defaults", "mods", "nerds-styles", "styles", "heroes");
const OUT = join(STYLE, "cast");
const VIEWBOX = "0 -12 120 116";
export const INK = "#14101A";

// ---------- svg helpers ----------
const DEFS = `<defs>
  <filter id="ink" x="-20%" y="-20%" width="140%" height="140%">
    <feMorphology in="SourceAlpha" operator="dilate" radius="0.85" result="fat"/>
    <feFlood flood-color="${INK}"/><feComposite in2="fat" operator="in" result="line"/>
    <feOffset in="line" dx="1.4" dy="1.6" result="off"/><feFlood flood-color="#000" flood-opacity="0.4"/><feComposite in2="off" operator="in" result="shadow"/>
    <feMerge><feMergeNode in="shadow"/><feMergeNode in="line"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>
  <pattern id="dots" width="2.2" height="2.2" patternUnits="userSpaceOnUse"><circle cx="1.1" cy="1.1" r=".55" fill="#000" fill-opacity=".34"/></pattern>
  <linearGradient id="rainbow" x1="0" x2="1"><stop offset="0" stop-color="#E5484D"/><stop offset=".25" stop-color="#E8743B"/>
    <stop offset=".5" stop-color="#F2C94C"/><stop offset=".75" stop-color="#46A758"/><stop offset="1" stop-color="#3186FF"/></linearGradient>
</defs>`;
const svg = (body, viewBox = VIEWBOX) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${DEFS}${body}</svg>\n`;
const inked = (body) => `<g filter="url(#ink)">${body}</g>`;
const f1 = (v) => Math.round(v * 100) / 100;
let written = 0;
const write = (path, body, viewBox) => {
  mkdirSync(dirname(join(OUT, path)), { recursive: true });
  writeFileSync(join(OUT, path), svg(body, viewBox));
  written++;
};

// The body of a paper layer (without its defs and the paper's shadow filter).
const bodyOf = (text) => {
  const start = text.includes("</defs>") ? text.indexOf("</defs>") + 7 : text.indexOf(">", text.indexOf("<svg")) + 1;
  return text.slice(start, text.lastIndexOf("</svg>")).replace(/\s*filter="url\(#cut\)"\s*/g, " ").replace(/\n\s*/g, "");
};

// Comic linework: every filled shape big enough gets a thin ink stroke (tiny dots, see-through and already-stroked
// shapes are left alone).
function lineArt(body, w = 0.75) {
  return body.replace(/<(path|ellipse|circle|rect)\b([^>]*?)\/>/g, (all, tag, attrs) => {
    if (/\bstroke=/.test(attrs) || /opacity=/.test(attrs) || /fill="none"/.test(attrs) || !/fill=/.test(attrs)) return all;
    const num = (k) => Number((attrs.match(new RegExp(`\\b${k}="([-\\d.]+)"`)) ?? [])[1] ?? 99);
    if (tag === "circle" && num("r") < 2.2) return all;
    if (tag === "ellipse" && (num("rx") < 1.8 || num("ry") < 1.8)) return all;
    if (tag === "rect" && (num("width") < 2.5 || num("height") < 2.5)) return all;
    return `<${tag}${attrs} stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
  });
}

const recolor = (body, map) => Object.entries(map).reduce((b, [from, to]) => (to ? b.replace(new RegExp(from, "gi"), to) : b), body);

// ---------- lettering ----------
// A small hand-lettered comic alphabet, drawn as strokes on a 4 x 6 grid (no font needed): ink outline, a colored
// stroke on top and a hard shadow.
const GLYPH = {
  A: "M0 6 L2 0 L4 6 M0.8 3.9 L3.2 3.9", B: "M0 0 L0 6 L2.8 6 Q4 6 4 4.5 Q4 3 2.6 3 L0 3 M0 0 L2.5 0 Q3.7 0 3.7 1.5 Q3.7 3 2.6 3",
  C: "M4 0.9 Q3.2 0 2 0 Q0 0 0 3 Q0 6 2 6 Q3.2 6 4 5.1", E: "M4 0 L0 0 L0 6 L4 6 M0 3 L3 3",
  G: "M4 0.9 Q3.2 0 2 0 Q0 0 0 3 Q0 6 2 6 Q4 6 4 3.6 L2.4 3.6", H: "M0 0 L0 6 M4 0 L4 6 M0 3 L4 3", I: "M0 0 L2 0 M1 0 L1 6 M0 6 L2 6",
  K: "M0 0 L0 6 M4 0 L0 3.6 M1.3 2.6 L4 6", L: "M0 0 L0 6 L4 6", M: "M0 6 L0 0 L2 3.2 L4 0 L4 6", N: "M0 6 L0 0 L4 6 L4 0",
  O: "M2 0 Q4 0 4 3 Q4 6 2 6 Q0 6 0 3 Q0 0 2 0Z", P: "M0 6 L0 0 L2.6 0 Q4 0 4 1.6 Q4 3.2 2.6 3.2 L0 3.2",
  R: "M0 6 L0 0 L2.6 0 Q4 0 4 1.6 Q4 3.2 2.6 3.2 L0 3.2 M2 3.2 L4 6", S: "M4 0.9 Q3.2 0 2 0 Q0 0 0 1.6 Q0 3 2 3 Q4 3 4 4.4 Q4 6 2 6 Q0.8 6 0 5.1",
  T: "M0 0 L4 0 M2 0 L2 6", U: "M0 0 L0 4 Q0 6 2 6 Q4 6 4 4 L4 0", W: "M0 0 L0.8 6 L2 2.6 L3.2 6 L4 0", Z: "M0 0 L4 0 L0 6 L4 6",
  "!": "M0.5 0 L0.5 4 M0.5 5.9 L0.5 6", "¡": "M0.5 0 L0.5 0.1 M0.5 2 L0.5 6", "?": "M0 1.3 Q0 0 2 0 Q4 0 4 1.6 Q4 3 2 3.4 L2 4.2 M2 5.9 L2 6",
  "-": "M0.4 3 L2.6 3", "·": "M0.5 3 L0.5 3.1",
};
const WIDTH = { I: 2, "!": 1, "¡": 1, "-": 3, "·": 1 };
// `text` at (x, y) (top-left), letters `h` tall; each letter bounces a little (seeded).
export function letters(text, x, y, h, { fill = "#FFE45C", ink = INK, tilt = 0, bounce = 0.12, seed = 1, shadow = true } = {}) {
  const s = h / 6;
  let cx = 0, out = "";
  const width = [...text].reduce((w, ch) => w + (ch === " " ? 2 : (WIDTH[ch] ?? 4)) + 1.4, -1.4);
  [...text].forEach((ch, i) => {
    if (ch === " ") { cx += 3.4; return; }
    const d = GLYPH[ch];
    const dy = Math.sin(seed * 3.1 + i * 1.7) * bounce * 6, r = Math.sin(seed * 1.3 + i * 2.3) * 7;
    const g = `<g transform="translate(${f1(cx)} ${f1(dy)}) rotate(${f1(r)} 2 3)">` +
      (shadow ? `<path d="${d}" transform="translate(.55 .65)" stroke="#000" stroke-opacity=".45" stroke-width="2.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : "") +
      `<path d="${d}" stroke="${ink}" stroke-width="2.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<path d="${d}" stroke="${fill}" stroke-width="1.25" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    out += g;
    cx += (WIDTH[ch] ?? 4) + 1.4;
  });
  return `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${tilt} ${f1(width * s / 2)} ${f1(h / 2)}) scale(${f1(s)})">${out}</g>`;
}
export const lettersWidth = (text, h) => ([...text].reduce((w, ch) => w + (ch === " " ? 2 : (WIDTH[ch] ?? 4)) + 1.4, -1.4) * h) / 6;

// A jagged starburst: `n` spikes around (cx, cy), radii jittered by `seed` (another seed = the next "boiling" frame).
export function burst(cx, cy, rx, ry, n, seed, fill, ink = INK, inner = 0.72) {
  let d = "";
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 + seed * 0.07, j = 1 + Math.sin(seed * 7.3 + i * 4.1) * 0.12;
    const k = i % 2 ? inner : j;
    d += `${i ? "L" : "M"}${f1(cx + Math.cos(a) * rx * k)} ${f1(cy + Math.sin(a) * ry * k)} `;
  }
  return `<path d="${d}Z" fill="${fill}" stroke="${ink}" stroke-width="1.2" stroke-linejoin="round"/>`;
}

// ---------- shared props and effects (the cast folder's root) ----------
function shared() {
  const props = { chair: { "#2E3558": "#24263A", "#3E4775": "#B8343F" }, laptop: {}, "laptop-closed": {}, lamp: {}, legs: {}, "legs-a": {}, "legs-b": {}, bags: {} };
  for (const [name, map] of Object.entries(props)) {
    const body = bodyOf(readFileSync(join(SRC, `${name}.svg`), "utf8"));
    write(`${name}.svg`, name === "bags" ? body : inked(lineArt(recolor(body, map))));
  }
  // Waiting for you: a jagged shout balloon with a tail toward the head, and "!?" inside (cutout.js blinks the "!?").
  write("bubble.svg", `<path d="${jag(98, 10, 16, 12, 16, 3)} M89 19.5 L83 29 L94 21Z" fill="#FFFFFF" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round" fill-rule="nonzero"/>`);
  write("bang.svg", letters("!?", 92.6, 4.6, 11, { fill: "#E5484D", tilt: -6, seed: 2 }));
  write("z.svg", letters("Z", 87, 21, 9, { fill: "#E9ECF4", ink: "#2A2245", tilt: -10, seed: 4 }));
  write("steam.svg", [91, 95.5].map((x) => `<path d="M${x} 62 Q${x - 3} 57 ${x} 52 Q${x + 3} 47 ${x} 42" stroke="${INK}" stroke-width="3.2" fill="none" stroke-linecap="round"/>` +
    `<path d="M${x} 62 Q${x - 3} 57 ${x} 52 Q${x + 3} 47 ${x} 42" stroke="#FFFFFF" stroke-width="1.6" fill="none" stroke-linecap="round"/>`).join(""));
  // Typing: "TAP" right of the laptop and "TAP!" left of it, each with motion ticks by the hand.
  const ticks = (x, y, dir) => [0, 1, 2].map((i) => `<path d="M${x + dir * i * 2.6} ${y - i * 2.4} l${dir * 2.6} -2.2" stroke="${INK}" stroke-width="1.2" stroke-linecap="round"/>`).join("");
  write("fx-tap-a.svg", letters("TAP", 89, 44, 7.2, { fill: "#FFE45C", tilt: -9, seed: 1 }) + ticks(86, 76, 1));
  write("fx-tap-b.svg", letters("TAP!", 7, 47, 7.2, { fill: "#7FE3FF", tilt: 8, seed: 5 }) + ticks(34, 76, -1));
  // Finished: a starburst with "¡LISTO!", two jittered frames so it "boils"; action lines and confetti behind and around.
  for (const [k, seed] of [["a", 1], ["b", 2]]) {
    write(`fx-listo-${k}.svg`, burst(90, 8, 27, 14, 13, seed, "#FFE45C") + burst(90, 8, 20.5, 10, 13, seed + 5, "#FF8A3D", "none", 0.8) +
      letters("¡LISTO!", 90 - lettersWidth("¡LISTO!", 8) / 2, 3.6, 8, { fill: "#FFFFFF", ink: "#B0122A", tilt: -7, seed: seed + 2 }));
    write(`fx-lines-${k}.svg`, actionLines(seed));
  }
  ["a", "b", "c"].forEach((k, i) => write(`fx-confetti-${k}.svg`, confetti(i + 1)));
  // Sipping: "SLURP" by the mug at the mouth.
  write("fx-slurp.svg", letters("SLURP", 76, 30, 6, { fill: "#FFB4D0", tilt: -12, seed: 3 }));
  // Waiting: sweat drops and emanata (the little alarm strokes around a worried head), two frames.
  write("fx-sweat.svg", [[33, 22, 1], [28.5, 31, 0.8]].map(([x, y, s]) => `<path d="M${x} ${y} q${-3 * s} ${4.5 * s} 0 ${6.5 * s} q${3 * s} ${-2 * s} 0 ${-6.5 * s}Z" fill="#9AD7FF" stroke="${INK}" stroke-width=".8"/>`).join(""));
  for (const [k, j] of [["a", 0], ["b", 1]]) write(`fx-alarm-${k}.svg`, [[24, 14, -1, -1], [20, 26, -1, 0], [96, 12, 1, -1], [100, 24, 1, 0]]
    .map(([x, y, dx, dy]) => `<path d="M${x + dx * j} ${y + dy * j} l${dx * 5} ${dy * 4 - (dy ? 0 : 1)}" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`).join(""));
  // Asleep: a snot bubble (cutout.js grows and shrinks it).
  write("fx-snore.svg", `<circle cx="72" cy="48" r="4.2" fill="#CFEFFF" fill-opacity=".75" stroke="${INK}" stroke-width=".8"/><path d="M69.8 46 q1.2 -1.2 2.6 -1.3" stroke="#FFFFFF" stroke-width="1" stroke-linecap="round" fill="none"/>`);
  write("fx-clap.svg", letters("CLAP!", 80, 50, 6.4, { fill: "#FFE45C", tilt: -12, seed: 6 }));
}
const jag = (cx, cy, rx, ry, n, seed) => {
  let d = "";
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2, k = i % 2 ? 0.86 : 1 + Math.sin(seed + i * 2.7) * 0.06;
    d += `${i ? "L" : "M"}${f1(cx + Math.cos(a) * rx * k)} ${f1(cy + Math.sin(a) * ry * k)} `;
  }
  return d + "Z";
};
function actionLines(seed) {
  let s = "";
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + seed * 0.14, r0 = 50 + ((i * 7 + seed * 3) % 6), r1 = r0 + 9 + ((i * 5 + seed) % 7);
    if (Math.sin(a) > 0.55) continue; // not under the desk
    const p = (r, da) => `${f1(60 + Math.cos(a + da) * r)} ${f1(40 + Math.sin(a + da) * r * 0.8)}`;
    s += `<path d="M${p(r0, 0)} L${p(r1, 0.035)} L${p(r1, -0.035)}Z" fill="${INK}" opacity=".75"/>`;
  }
  return s;
}
function confetti(seed) {
  const cols = ["#FF5C7A", "#FFE45C", "#5CFFE0", "#FF9D5C", "#9CC8FF", "#FF5CE1"];
  let s = "";
  for (let i = 0; i < 16; i++) {
    const r = (n) => { const v = Math.sin((seed * 31 + i * 17 + n) * 12.9898) * 43758.5453; return v - Math.floor(v); };
    const x = 8 + r(1) * 104, y = -10 + r(2) * 56, c = cols[i % cols.length];
    s += i % 3 ? `<rect x="${f1(x)}" y="${f1(y)}" width="3.2" height="1.8" fill="${c}" stroke="${INK}" stroke-width=".4" transform="rotate(${f1(r(3) * 180)} ${f1(x)} ${f1(y)})"/>`
      : `<circle cx="${f1(x)}" cy="${f1(y)}" r="1.3" fill="${c}" stroke="${INK}" stroke-width=".4"/>`;
  }
  return s;
}

// ---------- the HQ office (styles/heroes/office) ----------
// The paper office's props with comic linework (the same file names, so scene.js finds them), plus the HQ's own: the owl,
// the searchlight beam and the radio's BZZT. The pennants and the papel picado are drawn as tinted svgs: copied as they are.
const OFFICE_SRC = join(ROOT, "defaults", "mods", "nerds-agents", "office"), OFFICE = join(STYLE, "office");
// The cast's ink filter, its line and shadow scaled to a prop's canvas (the cast's is 116 units tall).
const inkFilter = (viewBox) => {
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number), k = Math.max(w, h) / 116;
  return DEFS.slice(DEFS.indexOf("<filter"), DEFS.indexOf("</filter>") + 9)
    .replace('x="-20%" y="-20%" width="140%" height="140%"', 'x="-30%" y="-30%" width="160%" height="160%"')
    .replace('radius="0.85"', `radius="${f1(0.85 * k)}"`).replace('dx="1.4" dy="1.6"', `dx="${f1(1.4 * k)}" dy="${f1(1.6 * k)}"`);
};
function office() {
  rmSync(OFFICE, { recursive: true, force: true });
  mkdirSync(OFFICE, { recursive: true });
  const put = (name, text) => { writeFileSync(join(OFFICE, name), text); written++; };
  for (const f of readdirSync(OFFICE_SRC).filter((f) => f.endsWith(".svg"))) {
    if (f === "pennant.svg" || f === "picado.svg") { copyFileSync(join(OFFICE_SRC, f), join(OFFICE, f)); written++; continue; }
    const text = readFileSync(join(OFFICE_SRC, f), "utf8");
    const viewBox = text.match(/viewBox="([^"]+)"/)[1];
    const own = text.includes("<defs>") ? text.slice(text.indexOf("<defs>") + 6, text.indexOf("</defs>")) : "";
    put(f, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><defs>${own}${inkFilter(viewBox)}</defs>${inked(lineArt(bodyOf(text), f1(0.75 * Math.min(1, Math.max(0.3, Math.max(...viewBox.split(/[\s,]+/).slice(2).map(Number)) / 116)))))}</svg>\n`);
  }
  for (const [name, text] of Object.entries(drawOwl())) put(`${name}.svg`, text);
  put("beam.svg", drawBeam());
  const bolt = (x, y, s, r) => `<path d="M0 -4 L2.4 -4 L0.8 -0.6 L3 -0.6 L-1.6 4.6 L-0.4 0.8 L-2.4 0.8Z" transform="translate(${x} ${y}) rotate(${r}) scale(${s})" fill="#FFE45C" stroke="${INK}" stroke-width=".5" stroke-linejoin="round"/>`;
  put("bzzt.svg", svg(bolt(4, 7, 1.1, -20) + letters("BZZT!", 8, 3, 9, { fill: "#FFE45C", tilt: -6, seed: 7 }) + bolt(41, 9, 1, 18), "0 0 46 18"));
}

// ---------- the style picker's preview (160 x 220) ----------
// The HQ at night: steel wall and windows with searchlights over the city, the tiled floor, three heroes at their consoles.
function preview() {
  const inner = (svgText, x, y, w) => svgText.replace(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="([^"]+)">/, `<svg x="${x}" y="${y}" width="${w}" height="${f1(w * 116 / 120)}" viewBox="$1">`);
  const hero = (id, x, y, w, face) => {
    const L = drawHero(id);
    return ["cape-a", "torso", "arm-work-l", "arm-work-r", `head-${face}`].map((n) => inner(L[n].trim(), x, y, w)).join("");
  };
  const win = (x) => `<rect x="${x - 4}" y="10" width="60" height="46" rx="2" fill="#5D6690" stroke="${INK}" stroke-width="1.5"/>` +
    `<rect x="${x}" y="14" width="52" height="38" fill="#2A2560"/>` +
    `<path d="M${x + 14} 52 L${x + 2} 14 L${x + 12} 14Z M${x + 38} 52 L${x + 44} 14 L${x + 52} 14 L${x + 52} 20Z" fill="#FFF1A8" opacity=".35"/>` +
    [[0, 22], [9, 14], [18, 26], [27, 18], [36, 24], [45, 12]].map(([bx, h], i) => `<rect x="${x + bx}" y="${52 - h}" width="8" height="${h}" fill="${i % 2 ? "#353B70" : "#2C3160"}"/>` +
      `<rect x="${x + bx + 2}" y="${52 - h + 3}" width="2" height="2" fill="#F9D86A"/><rect x="${x + bx + 5}" y="${52 - h + 8}" width="2" height="2" fill="#F9D86A"/>`).join("") +
    `<rect x="${x + 24.5}" y="14" width="3" height="38" fill="#5D6690"/>`;
  const desk = (x, y, w, c) => `<rect x="${x}" y="${y}" width="${w}" height="6" rx="1" fill="${c}" stroke="${INK}" stroke-width="1"/>` +
    `<rect x="${x + 3}" y="${y + 6}" width="${w - 6}" height="14" fill="#2E3260" stroke="${INK}" stroke-width="1"/><rect x="${x + 7}" y="${y + 9}" width="${w - 14}" height="8" rx="1" fill="#F7EFD8" stroke="${INK}" stroke-width=".8"/>`;
  const body = `<rect width="160" height="220" fill="#3B3662"/>` + [96, 118, 140, 162, 184, 206].map((y) => `<rect y="${y}" width="160" height="1.2" fill="#00000026"/>`).join("") +
    [22, 66, 110, 154].map((x) => `<rect x="${x}" y="78" width="1.2" height="142" fill="#0000001C"/>`).join("") +
    `<rect width="160" height="78" fill="#2B2E52"/><rect width="160" height="6" fill="#1A1C36"/><rect y="6" width="160" height="4" fill="#4A4F7A"/>` +
    `<rect y="58" width="160" height="4" fill="#4C5288"/><rect y="62" width="160" height="12" fill="#33375F"/><rect y="74" width="160" height="4" fill="#1A1C36"/>` +
    win(14) + win(94) + `<rect x="40" y="63" width="80" height="9" rx="1" fill="#5D6690" stroke="${INK}" stroke-width="1"/><rect x="42" y="64.5" width="76" height="6" fill="#0B1B1F"/>` +
    `<text x="80" y="69.6" text-anchor="middle" font-family="Consolas, monospace" font-weight="bold" font-size="5" fill="#7CFFA0">SHIPPED · NOW</text>` +
    hero("bruno", 4, 78, 76, "work") + desk(10, 138, 64, "#B8262F") + hero("bea", 80, 78, 76, "joy") + desk(86, 138, 64, "#2BAE66") +
    hero("dex", 42, 138, 76, "ask") + desk(48, 198, 64, "#3B3FB8");
  writeFileSync(join(STYLE, "preview.svg"), svg(body, "0 0 160 220"));
  written++;
}

// ---------- one hero ----------
function hero(id) {
  for (const [name, body] of Object.entries(drawHero(id))) {
    mkdirSync(join(OUT, id), { recursive: true });
    writeFileSync(join(OUT, id, `${name}.svg`), body);
    written++;
  }
}

// ---------- the rig (cutout.js plays it; see rigZones there) ----------
// Periods share Herdr's one loop clock: flip-books go there and back, so a 3-frame book plays a b c c b a.
const L = (src, z, more = {}) => ({ src, z, ...more });
// Canvas points the rig turns about: the neck (heads) and the right shoulder (the waving arm).
const NECK = [60, 62], SHOULDER_R = [79, 64];
export const RIG = {
  base: [L("{id}/cape-{f}.svg", "under", { key: "cape", frames: ["a", "b", "c"], period: 1800, still: true })],
  modes: {
    typing: {
      drop: ["arm-work-l", "arm-work-r"],
      body: [["top", 0, -0.8, 760]],
      head: [["rotate", -1.5, 1.5, 2800, "ease-in-out", NECK]],
      add: [
        L("{id}/arm-type-l-{f}.svg", "front", { frames: ["a", "b", "c"], period: 480, still: true }),
        L("{id}/arm-type-r-{f}.svg", "front", { frames: ["c", "b", "a"], period: 480, still: true }),
        L("fx-tap-a.svg", "over", { window: [0, 0.5], period: 1400, scale: { from: 1.12, to: 0.86, period: 1400, anchor: [100, 48] } }),
        L("fx-tap-b.svg", "over", { window: [0.5, 1], period: 1400, scale: { from: 0.86, to: 1.12, period: 1400, anchor: [16, 50] } }),
      ],
    },
    waving: {
      drop: ["arm-wave", "bubble", "bang"],
      head: [["rotate", -4, 4, 1300, "ease-in-out", NECK]],
      add: [
        L("{id}/arm-wave-a.svg", "back", { still: true, pose: [["rotate", -6, 16, 640, "ease-in-out", SHOULDER_R]] }),
        L("bubble.svg", "over", { still: true, scale: { from: 0.95, to: 1.06, period: 900, anchor: [89, 24] } }),
        L("bang.svg", "over", { still: true, scale: { from: 0.9, to: 1.14, period: 900, anchor: [98, 10] }, loops: [["left", -0.5, 0.5, 160, "linear"]] }),
        L("fx-alarm-{f}.svg", "over", { frames: ["a", "b"], period: 300 }),
        L("fx-sweat.svg", "head", { loops: [["top", -0.5, 2.4, 1500, "ease-in"], ["opacity", 1, 0.35, 1500]] }),
      ],
    },
    urgent: {
      drop: ["arm-wave", "bubble", "bang"],
      body: [["left", -0.7, 0.7, 180, "linear"]],
      head: [["rotate", -2.5, 2.5, 300, "ease-in-out", NECK]],
      add: [
        L("{id}/arm-wave-a.svg", "back", { still: true, pose: [["rotate", -8, 22, 340, "ease-in-out", SHOULDER_R]] }),
        L("bubble.svg", "over", { still: true, scale: { from: 0.92, to: 1.1, period: 420, anchor: [89, 24] } }),
        L("bang.svg", "over", { still: true, scale: { from: 0.86, to: 1.2, period: 420, anchor: [98, 10] }, loops: [["left", -0.9, 0.9, 120, "linear"]] }),
        L("fx-alarm-{f}.svg", "over", { frames: ["a", "b"], period: 180 }),
        L("fx-sweat.svg", "head", { loops: [["top", -0.5, 2.4, 900, "ease-in"]] }),
      ],
    },
    cheer: {
      drop: ["arm-cheer-l", "arm-cheer-r", "cape"],
      head: [["rotate", -5, 5, 720, "ease-in-out", NECK]],
      add: [
        L("fx-lines-{f}.svg", "under", { frames: ["a", "b"], period: 200 }),
        L("{id}/cape-{f}.svg", "under", { frames: ["up-a", "up-b"], period: 260, still: true }),
        L("{id}/arm-pump-l-{f}.svg", "back", { frames: ["a", "b", "c"], period: 440, still: true }),
        L("{id}/arm-pump-r-{f}.svg", "back", { frames: ["c", "b", "a"], period: 440, still: true }),
        L("fx-confetti-{f}.svg", "over", { frames: ["a", "b", "c"], period: 960 }),
        L("fx-listo-{f}.svg", "over", { frames: ["a", "b"], period: 240, scale: { from: 1.08, to: 0.9, period: 720, anchor: [90, 8] } }),
      ],
    },
    asleep: {
      body: [["top", 0, 0.9, 2800]],
      head: [["rotate", 0, 3, 2800, "ease-in-out", NECK]],
      add: [L("fx-snore.svg", "head", { scale: { from: 0.25, to: 1, period: 2800, anchor: [70, 50] } })],
    },
    // Resting: the mug comes up to the mouth every 7 s (eyes shut, "SLURP") and goes back down; steam only while it's down.
    rest: {
      drop: ["arm-mug", "steam"],
      add: [
        L("{id}/arm-{f}.svg", "front", { frames: ["mug", "sip-b", "sip-c"], bins: [0, 0.7, 0.82, 1], period: 7000, still: true }),
        L("{id}/head-rest-blink.svg", "head", { window: [0.82, 1], period: 7000 }),
        L("fx-slurp.svg", "over", { window: [0.86, 1], period: 7000, loops: [["left", -0.5, 0.5, 140, "linear"]] }),
        L("steam.svg", "over", { window: [0, 0.68], period: 7000, still: true, loops: [["top", 0, -5, 2000], ["opacity", 0.9, 0.15, 2000]] }),
      ],
    },
    clap: { add: [L("fx-clap.svg", "over", { window: [0.5, 1], period: 680 })] },
    away: { drop: ["cape"], add: [L("{id}/cape-{f}.svg", "under", { frames: ["a", "b", "c"], period: 640, still: true })] },
  },
};

rmSync(OUT, { recursive: true, force: true });
shared();
office();
preview();
for (const id of Object.keys(CAST)) hero(id);
writeFileSync(join(STYLE, "rig.json"), JSON.stringify(RIG, null, 1) + "\n");
console.log(`heroes: ${written} layers in ${OUT}`);
