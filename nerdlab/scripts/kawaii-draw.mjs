// The Kawaii pets style's characters: 22 chibi pets (dachshunds, chihuahuas, corgis, schnauzers, cats, a shiba, labradors,
// a pug and a bunny) drawn flat and pastel with a clean plum outline, like propuestas/img/ref-3-mascotas.jpeg. Every pet is
// the same body plan (a big round head over a small body behind the laptop, front paws on the desk) with its own species,
// colors and accessory (PETS), so cutout.js and the style's rig.json stack and animate all of them the same way. Every
// layer keeps the paper canvas (0 -12 120 116). Used by build-kawaii.mjs.
//
// Size: a sprite sheet draws its parts once in <defs> and places them per frame with <use>, with one decimal everywhere.

export const INK = "#4A3552";
const EYE = "#2F2238";
const VIEWBOX = "0 -12 120 116";

// ---------- colors ----------
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, t) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
const lighter = (c, t) => mix(c, "#FFFFFF", t), darker = (c, t) => mix(c, "#3A2442", t);

// ---------- tiny svg kit ----------
const f1 = (v) => Math.round(v * 10) / 10;
const n = (v) => String(f1(v));
const S = (d, fill, w = 1.5) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}"/>`;
const P = (d, fill, more = "") => `<path d="${d}" fill="${fill}"${more}/>`;
const L = (d, w = 1.2, col = INK, more = "") => `<path d="${d}" stroke="${col}" stroke-width="${w}"${more}/>`;
const E = (cx, cy, rx, ry, fill, w = 1.5, more = "") => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}"${w ? ` stroke="${INK}" stroke-width="${w}"` : ""}${more}/>`;
const C = (cx, cy, r, fill, w = 0, more = "") => E(cx, cy, r, r, fill, w, more);
const G = (body, tf) => `<g transform="${tf}">${body}</g>`;
const mirror = (body) => G(body, "translate(120 0) scale(-1 1)");
// Round caps and joins and no fill are the root's defaults (inherited), so a stroke needs no attributes for them.
export const ROOT = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
const doc = (body, defs = "", viewBox = VIEWBOX) => `<svg xmlns="http://www.w3.org/2000/svg" ${ROOT} viewBox="${viewBox}">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>\n`;
// A four-point sparkle.
export const sparkle = (x, y, r, fill = "#FFE98A") => S(`M${n(x)} ${n(y - r)} Q${n(x + r * 0.25)} ${n(y - r * 0.25)} ${n(x + r)} ${n(y)} Q${n(x + r * 0.25)} ${n(y + r * 0.25)} ${n(x)} ${n(y + r)} Q${n(x - r * 0.25)} ${n(y + r * 0.25)} ${n(x - r)} ${n(y)} Q${n(x - r * 0.25)} ${n(y - r * 0.25)} ${n(x)} ${n(y - r)}Z`, fill, 0.8);
export const heart = (x, y, s, fill = "#FF8FB1", w = 0.9) => S(`M${n(x)} ${n(y + s * 0.9)} C${n(x - s * 1.5)} ${n(y - s * 0.1)} ${n(x - s * 0.7)} ${n(y - s * 1.1)} ${n(x)} ${n(y - s * 0.3)} C${n(x + s * 0.7)} ${n(y - s * 1.1)} ${n(x + s * 1.5)} ${n(y - s * 0.1)} ${n(x)} ${n(y + s * 0.9)}Z`, fill, w);

// ---------- the cast ----------
// species: dachshund, chihuahua, corgi, schnauzer, cat, shiba, lab, pug, bunny. fur = main color, dark = ears and patches,
// light = muzzle and belly, inner = inside the ears. acc = the accessory. `trait` is what the style picker says about it.
export const PETS = {
  einstein: { name: "Turbo", trait: "Hyper little racer: finishes before anyone has started.", sp: "chihuahua", fur: "#4B3A3C", dark: "#35282C", light: "#D9A066", inner: "#F2A8B8", marks: "tanbrows", acc: "sweatband", accColor: "#FF6F8E" },
  clara: { name: "Daisy", trait: "Chatty sunshine: hums while she works.", sp: "corgi", fur: "#F2A65A", dark: "#E08C3E", light: "#FFF6E8", inner: "#FFB3C1", acc: "flower" },
  steve: { name: "Pixel", trait: "Night owl: the late builds are her favorite.", sp: "cat", fur: "#4E4A66", dark: "#3A3650", light: "#6A6688", inner: "#F59AB5", acc: "moonclip", whisk: true },
  dex: { name: "Honey", trait: "Gentle golden snoozer: the cozy heart of the office.", sp: "lab", fur: "#F2C879", dark: "#E4AE55", light: "#FBE3B0", inner: "#F2A0A8", acc: "none" },
  bruno: { name: "Biscuit", trait: "Loyal sprinter: never skips a commit.", sp: "corgi", fur: "#E99A52", dark: "#D4803A", light: "#FFF6E8", inner: "#FFB3C1", acc: "collar", accColor: "#5DA9E9" },
  pina: { name: "Mochi", trait: "Sweet but dramatic: announces every bug.", sp: "chihuahua", fur: "#FBE9D0", dark: "#F0D2AC", light: "#FFF7EA", inner: "#FFB8C6", acc: "bow", accColor: "#FF7DA5" },
  dario: { name: "Sir Noodle", trait: "Proper and polite: tips his tiny top hat to every merge.", sp: "dachshund", fur: "#43363F", dark: "#2E242C", light: "#D9A066", inner: "#D9A066", marks: "tanbrows", acc: "tophat" },
  astro: { name: "Luna", trait: "Dreamer: loves big refactors, head in the stars.", sp: "cat", fur: "#FFF6EE", dark: "#EBD9C8", light: "#FFFFFF", inner: "#FFB8C8", acc: "helmet", whisk: true },
  sam: { name: "Pepper", trait: "Cozy and careful: reads every diff twice.", sp: "schnauzer", fur: "#8D8A98", dark: "#6E6B7C", light: "#F4F0EA", inner: "#8D8A98", acc: "scarf", accColor: "#D9455B" },
  herme: { name: "Waffles", trait: "Chocolate dachshund (he): sleepy foodie, naps at the first chance.", sp: "dachshund", fur: "#7A4E3A", dark: "#5A3626", light: "#A5735A", inner: "#5A3626", marks: "tanbrows", tan: "#C98B5E", acc: "sweater", accColor: "#F2C25B" },
  elon: { name: "Miso", trait: "Cheerful tabby: always first to celebrate.", sp: "cat", fur: "#F4A55E", dark: "#D9823A", light: "#FFE3C4", inner: "#FFB0B8", marks: "stripes", acc: "none", whisk: true },
  lana: { name: "Gizmo", trait: "Grumpy-sweet perfectionist with a pencil behind the ear.", sp: "schnauzer", fur: "#9A98A6", dark: "#74728A", light: "#F6F2EC", inner: "#9A98A6", acc: "pencil" },
  memo: { name: "Cocoa", trait: "Easygoing chocolate lab: everybody's friend.", sp: "lab", fur: "#6B4A3C", dark: "#523629", light: "#9A735E", inner: "#F2A0A8", acc: "bucket", accColor: "#6FA8E8" },
  rocio: { name: "Peanut", trait: "Tiny and fearless (he): types at lightning speed.", sp: "chihuahua", fur: "#E3BE8A", dark: "#CFA56C", light: "#F5E2C4", inner: "#FFB0B8", acc: "headphones", accColor: "#7FB6F0" },
  fer: { name: "Bean", trait: "Cheerful goof: wears a propeller cap and means it.", sp: "corgi", fur: "#E0924A", dark: "#4A3B3C", light: "#FFF6E8", inner: "#FFB3C1", marks: "tricolor", acc: "propeller" },
  tono: { name: "Sprout", trait: "Curious pug: snorts when impressed.", sp: "pug", fur: "#E8C99A", dark: "#4B3B40", light: "#4B3B40", inner: "#4B3B40", acc: "sprout" },
  bea: { name: "Clover", trait: "Quiet and quick: hops from task to task.", sp: "bunny", fur: "#FFFFFF", dark: "#F0E2EE", light: "#FFFFFF", inner: "#FFB5CB", acc: "clover" },
  gus: { name: "Tango", trait: "Bookish tabby: reads the docs for fun.", sp: "cat", fur: "#B79A74", dark: "#7D6248", light: "#F1E4CF", inner: "#F5A5B0", marks: "stripes", acc: "glasses", whisk: true },
  nico: { name: "Nugget", trait: "Adventurous snack hunter in a polka-dot bandana.", sp: "dachshund", fur: "#C8693A", dark: "#A74F29", light: "#E8A06A", inner: "#C8693A", acc: "bandana", accColor: "#FFD35E" },
  viv: { name: "Kiko", trait: "Over-the-top enthusiast: high-fives everything.", sp: "shiba", fur: "#EDA057", dark: "#D4803A", light: "#FFF3E2", inner: "#FFB0B8", acc: "none" },
  kenny: { name: "Poppy", trait: "Playful calico with a jingling bell.", sp: "cat", fur: "#FFF2E4", dark: "#EE9A55", light: "#FFFFFF", inner: "#FFB0B8", marks: "calico", acc: "bell", whisk: true },
  cartman: { name: "Duke", trait: "Bossy little king: loud orders, soft heart.", sp: "dachshund", fur: "#EBD2A6", dark: "#CDAE7B", light: "#F8EAD0", inner: "#CDAE7B", acc: "crown" },
};

// ---------- the head ----------
// Every species answers: ears (left ear drawn once, mirrored for the right; `pivot` is where it swings), head (shape,
// markings, muzzle), nose y. Coordinates are canvas ones: the head is centred on (60, 41), the neck at (60, 62).
const NECK = [60, 62];
const FACE_Y = 42.5;

function species(p) {
  const { fur, dark, light, inner } = p;
  const lowerFace = (extra = "") => S("M33.5 45 C41 40.5 50 41.5 60 37.5 C70 41.5 79 40.5 86.5 45 C86.5 56 75 63.5 60 63.5 C45 63.5 33.5 56 33.5 45Z", light, 0) + extra;
  const headBase = (rx = 27, ry = 22.5, cy = 41) => {
    const k = 0.5523, kb = 0.62;
    return S(`M${n(60 - rx)} ${n(cy)} C${n(60 - rx)} ${n(cy - ry * k)} ${n(60 - rx * k)} ${n(cy - ry)} 60 ${n(cy - ry)} C${n(60 + rx * k)} ${n(cy - ry)} ${n(60 + rx)} ${n(cy - ry * k)} ${n(60 + rx)} ${n(cy)} C${n(60 + rx)} ${n(cy + ry * kb)} ${n(60 + rx * kb)} ${n(cy + ry)} 60 ${n(cy + ry)} C${n(60 - rx * kb)} ${n(cy + ry)} ${n(60 - rx)} ${n(cy + ry * kb)} ${n(60 - rx)} ${n(cy)}Z`, fur, 1.6);
  };
  const muzzle = (rx, ry, cy, col) => E(60, cy, rx, ry, col, 0);
  const tanBrows = p.marks === "tanbrows" ? E(49.5, 35.5, 3.4, 2.4, p.tan ?? "#D9A066", 0) + E(70.5, 35.5, 3.4, 2.4, p.tan ?? "#D9A066", 0) : "";
  switch (p.sp) {
    case "dachshund": return {
      ear: S("M38 27 C28 26 22 36 23.5 51 C24.5 60 33 60.5 35.5 54 C39 46 40.5 36 41 29Z", dark, 1.5), pivot: [38, 28], noseY: 48.2,
      head: headBase(25, 23, 41) + muzzle(13, 9.5, 51.5, light) + tanBrows,
    };
    case "chihuahua": return {
      ear: S("M36 33 C30 24 25 15 21.5 6 C32 7 43 14 49 24Z", dark, 1.5) + P("M36.5 29 C33 23 29.5 17 27.5 12 C34 13 40 17 44 23Z", inner), pivot: [42, 28], noseY: 48.5,
      head: headBase(26, 22, 42) + muzzle(9.5, 6.8, 51.5, light) + tanBrows,
    };
    case "corgi": return {
      ear: S("M36 31 C30 22 30 10 35 3.5 C45 7 53 14 55 23Z", dark, 1.5) + P("M37.5 27 C34.5 20 34.5 12 37 8 C43 11 48 15 50 21Z", inner), pivot: [46, 27], noseY: 48.5,
      head: headBase(27.5, 22, 41.5) + lowerFace() + P("M56.5 24 C57 31 58.5 36 60 38 C61.5 36 63 31 63.5 24Z", light),
    };
    case "schnauzer": return {
      ear: S("M36 27 C29 19 32 9 40 8 C46 11 52 17 53 25Z", dark, 1.5), pivot: [46, 24], noseY: 47.5,
      head: headBase(27, 22.5, 41) +
        S("M36 47 C36 58 46 67 60 67 C74 67 84 58 84 47 C78 51 71 49 60 52 C49 49 42 51 36 47Z", light, 1.3) +
        L("M42 56 Q46 60 50 58 M78 56 Q74 60 70 58", 0.9, dark),
      brows: (x, side) => E(x + side * 1.5, 34.2, 4.6, 2, light, 0.8, ` transform="rotate(${side * -10} ${x} 35)"`),
    };
    case "cat": return {
      ear: S("M35.5 31 L31.5 6 Q44 9 52 22Z", fur, 1.5) + P("M37.5 27.5 L36 13 Q43 15 48 22Z", inner), pivot: [44, 27], noseY: 47.8,
      head: headBase(29.5, 22.5, 41.5) + (p.marks === "stripes" ? L("M60 20.5 L60 25.5 M53 21.5 L54.5 26 M67 21.5 L65.5 26", 1.6, dark)
        : p.marks === "calico" ? P("M40 25 C40 20 48 18.5 52 22 C50 29 44 31 40 28Z", dark) + P("M74 24 C80 24 84 30 82 35 C76 34 72 30 74 24Z", "#5B4A4E") : "") + muzzle(8, 5, 50.5, light),
      whisk: p.whisk,
    };
    case "shiba": return {
      ear: S("M37 31 C34 21 36 13 40.5 8.5 C47 12 52 18 54 25Z", fur, 1.5) + P("M39.5 26.5 C38 20 39 15 41 12.5 C45 15 48 18.5 49 22.5Z", inner), pivot: [46, 27], noseY: 48.3,
      head: headBase(27.5, 22, 41.5) + S("M33 47 C32 40 41 41 47 46 C52 48.5 68 48.5 73 46 C79 41 88 40 87 47 C86 57 74 63.5 60 63.5 C46 63.5 34 57 33 47Z", light, 0) + E(50, 34.5, 2.6, 1.9, light, 0) + E(70, 34.5, 2.6, 1.9, light, 0),
    };
    case "lab": return {
      ear: S("M39 27 C30 27 25 36 26 47 C27 53 35 53 38 47 C41 40 42 33 42 29Z", dark, 1.5), pivot: [40, 28], noseY: 48.5,
      head: headBase(26.5, 23, 41) + muzzle(13.5, 9, 51.5, light),
    };
    case "pug": return {
      ear: S("M37 28 C32 25 30 21 31 15.5 C38 15.5 46 20 49 26Z", dark, 1.5), pivot: [44, 26], noseY: 49.5,
      head: headBase(27, 22.5, 41.5) + E(60, 51, 14.5, 10.5, dark, 0) + L("M52 27 Q60 24 68 27 M54 31 Q60 28.5 66 31", 1.1, mix(fur, INK, 0.35)),
    };
    case "bunny": return {
      ear: S("M45 27 C36 8 36 -7 44 -8 C53 -8 54 12 53 27Z", fur, 1.5) + P("M45.8 23 C41 10 41 -1 44.4 -3 C49 -3 49.4 12 49 23Z", inner), pivot: [48, 27], noseY: 49,
      head: headBase(26.5, 22, 41.5) + muzzle(8.5, 5.8, 51, light),
    };
    default: throw new Error(`species ${p.sp}`);
  }
}

// ---------- accessories ----------
// head: over the head (in head coordinates, so it tilts with it); neck: on the body at the neck, under the head.
const ACC = {
  none: () => ({}),
  glasses: () => ({ head: C(48.5, FACE_Y, 8, "#FFFFFF", 0, ' fill-opacity=".28"') + C(71.5, FACE_Y, 8, "#FFFFFF", 0, ' fill-opacity=".28"') +
    L(`M40.5 ${FACE_Y} a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M63.5 ${FACE_Y} a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M56.5 ${FACE_Y - 1} Q60 ${FACE_Y - 3} 63.5 ${FACE_Y - 1}`, 1.5, INK) }),
  helmet: () => ({ head: `<circle cx="60" cy="41.5" r="35.5" fill="#CFE6FA" fill-opacity=".2" stroke="#9CC2E4" stroke-width="1.8"/>` + L("M37 22 Q42 13 52 10.5", 2, "#FFFFFF", ' opacity=".8"') + L("M60 6 L60 -1", 1.4, INK) + C(60, -2.5, 3, "#FF6F8E", 1.2) }),
  bucket: (p) => ({ head: S("M36.5 24 C36.5 8 83.5 8 83.5 24 C70 27 50 27 36.5 24Z", p.accColor, 1.5) + S("M29 25.5 C42 29.5 78 29.5 91 25.5 C86 21.5 34 21.5 29 25.5Z", mix(p.accColor, "#FFFFFF", 0.2), 1.5) + L("M38 20.5 C50 22.5 70 22.5 82 20.5", 1, "#FFFFFF", ' opacity=".6"') }),
  tophat: () => ({ head: G(S("M45 24 L47 7 C56 4.5 64 4.5 73 7 L75 24Z", "#3E3342", 1.4) + P("M45.4 21 L74.6 21 L74.9 24 L45.1 24Z", "#FF8FB1") + S("M40 25 C48 27.5 72 27.5 80 25 C74 22 46 22 40 25Z", "#3E3342", 1.4), "rotate(-9 60 24)"), neck: S("M52 63.5 L60 66.5 L68 63.5 L68 69 L60 66.5 L52 69Z", "#FF8FB1", 1.1) + C(60, 66.4, 2, "#E5668F", 1) }),
  crown: () => ({ head: S("M45 24 L43.5 8 L52 15.5 L60 5 L68 15.5 L76.5 8 L75 24Z", "#FFD65C", 1.4) + C(60, 18.5, 2, "#FF6F8E", 0.8) + C(51, 20, 1.3, "#7FC8FF") + C(69, 20, 1.3, "#7FC8FF") }),
  bow: (p) => ({ head: G(S("M71 22 C77 16 83 19 83 24 C83 30 76 28 71 24Z M71 22 C65 16 60 19 60.5 24 C61 29 67 28 71 24Z", p.accColor, 1.2) + C(71, 23, 2.4, mix(p.accColor, "#FFFFFF", 0.35), 1), "rotate(14 71 23)") }),
  flower: () => ({ head: [0, 1, 2, 3, 4].map((i) => C(76 + Math.cos(i * 1.2566) * 4.2, 26 + Math.sin(i * 1.2566) * 4.2, 3, "#FFFFFF", 1)).join("") + C(76, 26, 2.4, "#FFD35E", 1) }),
  sweatband: (p) => ({ head: S("M34.6 33 C42 27 78 27 85.4 33 L84.6 38 C78 33 42 33 35.4 38Z", p.accColor, 1.3) + C(60, 31.4, 2.4, "#FFFFFF", 0.9) }),
  headphones: (p) => ({ head: L("M33 40 C31 14 89 14 87 40", 3.6, INK) + L("M33 40 C31 14 89 14 87 40", 2, "#FFFFFF") + S("M28 34 h6.5 a2.5 2.5 0 0 1 2.5 2.5 v10 a2.5 2.5 0 0 1 -2.5 2.5 h-6.5 a2.5 2.5 0 0 1 -2.5 -2.5 v-10 a2.5 2.5 0 0 1 2.5 -2.5Z", p.accColor, 1.4) + mirror(S("M28 34 h6.5 a2.5 2.5 0 0 1 2.5 2.5 v10 a2.5 2.5 0 0 1 -2.5 2.5 h-6.5 a2.5 2.5 0 0 1 -2.5 -2.5 v-10 a2.5 2.5 0 0 1 2.5 -2.5Z", p.accColor, 1.4)) }),
  propeller: () => ({ head: S("M38 25 C40 10 80 10 82 25 C70 28 50 28 38 25Z", "#7FC8FF", 1.5) + P("M60 11.5 C52 12 46 15 43 20 C47 18 54 17 60 17Z", "#FF8FB1") + P("M60 11.5 C68 12 74 15 77 20 C73 18 66 17 60 17Z", "#FFE98A") + L("M60 11 L60 6", 1.6, INK) + S("M52 5 Q60 2 68 5 Q60 8 52 5Z", "#FF6F8E", 1) }),
  sprout: () => ({ head: S("M60 20 Q59 14 60 11", "none", 1.6) + S("M60 14 C54 14 50 10 50.5 5.5 C56 5 60 8.5 60 14Z", "#8BD99A", 1.2) + S("M60 12 C65 11 69 7.5 68.5 3.5 C63.5 3 60 6.5 60 12Z", "#6CC784", 1.2) }),
  clover: () => ({ head: [[-3, -3], [3, -3], [-3, 3], [3, 3]].map(([dx, dy]) => S(`M${74 + dx * 0.6} ${27 + dy * 0.6} a2.8 2.8 0 1 1 ${n(dx * 0.1)} ${n(dy * 0.1)}Z`, "#8BD99A", 0.8)).join("") + C(74, 27, 1.3, "#FFFFFF", 0) }),
  pencil: () => ({ head: G(S("M71 26 L84 12 L87 15 L74 29Z", "#FFD35E", 1.1) + P("M84 12 L87 15 L88.6 11.4Z", "#FF8FB1") + P("M71 26 L74 29 L69.8 29.6Z", "#F3DDBE"), "rotate(-6 76 22)") }),
  moonclip: () => ({ head: S("M74 23 a6 6 0 1 0 5 9 a4.8 4.8 0 1 1 -5 -9Z", "#FFE98A", 1.1) + sparkle(83, 25, 2.6) }),
  bell: () => ({ neck: S("M46 63 C52 67 68 67 74 63 L74 66.5 C68 70.5 52 70.5 46 66.5Z", "#FF7D8A", 1.1) + C(60, 71, 2.8, "#FFD65C", 1) + L("M58 71 h4", 0.7, INK) }),
  collar: (p) => ({ neck: S("M45.5 63 C52 67.5 68 67.5 74.5 63 L74.5 66.8 C68 71.5 52 71.5 45.5 66.8Z", p.accColor, 1.1) + C(60, 72, 2.6, "#FFD65C", 1) }),
  scarf: (p) => ({ neck: S("M42 62.5 C50 68 70 68 78 62.5 L79 69.5 C70 75 50 75 41 69.5Z", p.accColor, 1.2) + L("M47 65.5 L48.5 73 M54 68 L55 75 M61 68.6 L61 75.6 M68 68 L67 75 M73 65.5 L71.5 73", 0.9, lighter(p.accColor, 0.55)) + S("M66 72 L69 86 L76 85 L73 71Z", p.accColor, 1.1) }),
  bandana: (p) => ({ neck: S("M43 62.5 C50 66 70 66 77 62.5 L60 82Z", p.accColor, 1.2) + [[52, 67], [68, 67], [60, 72], [56, 76.5], [64, 76.5]].map(([x, y]) => C(x, y, 1.15, "#FFFFFF")).join("") }),
  sweater: (p) => ({ torso: S("M36 83 C34 68 42 62 60 62 C78 62 86 68 84 83Z", p.accColor, 1.4) + L("M40 76 H80 M39 70.5 H81", 1.2, darker(p.accColor, 0.18)), neck: S("M48 62 C54 66.5 66 66.5 72 62 L71 67 C65 71 55 71 49 67Z", darker(p.accColor, 0.08), 1.2) }),
};

// ---------- faces ----------
// Expressions: eyes (dot, wide, happy, shut), look [dx, dy], lid (0..1 of the eye closed), brows [left, right] (raise, + is
// up), mouth (flat, w, smile, open, grin, o, snore), blush (opacity).
const XE = 11.5; // eyes sit at 60 +- XE
const EXPR = {
  work: { eyes: "dot", look: [0, 1.3], lid: 0.12, brows: [-1, -1], mouth: "flat", blush: 0.5 },
  "work-shut": { eyes: "shut", mouth: "flat", blush: 0.5 },
  squint: { eyes: "dot", look: [0, 1.6], lid: 0.45, brows: [-2, -2], mouth: "flat", blush: 0.5 },
  ask: { eyes: "wide", look: [1.2, -0.6], brows: [2, 2.6], mouth: "o", blush: 0.7 },
  shout: { eyes: "wide", look: [0.6, -0.4], brows: [3, 3], mouth: "grin", blush: 0.7 },
  rest: { eyes: "dot", look: [-0.6, 0.4], lid: 0.32, brows: [0, 0], mouth: "w", blush: 0.65 },
  "rest-shut": { eyes: "shut", mouth: "w", blush: 0.65 },
  "rest-l": { eyes: "dot", look: [-2, 0.4], lid: 0.32, mouth: "w", blush: 0.65 },
  "rest-r": { eyes: "dot", look: [2, 0.4], lid: 0.32, mouth: "w", blush: 0.65 },
  sip: { eyes: "happy", mouth: "w", blush: 0.8 },
  yawn: { eyes: "shut", mouth: "yawn", blush: 0.6 },
  joy: { eyes: "happy", mouth: "grin", blush: 0.85 },
  sleep: { eyes: "shut", mouth: "snore", blush: 0.6 },
  drowsy: { eyes: "dot", look: [0, 0.8], lid: 0.7, brows: [-1, -1], mouth: "o", blush: 0.55 },
};

function faceParts(p, sp, x) {
  const ny = sp.noseY;
  const eye = (cx, side) => {
    const look = x.look ?? [0, 0], lid = x.lid ?? 0;
    if (x.eyes === "happy") return L(`M${n(cx - 4.2)} ${n(FACE_Y + 1.6)} Q${n(cx)} ${n(FACE_Y - 4.4)} ${n(cx + 4.2)} ${n(FACE_Y + 1.6)}`, 2, EYE);
    if (x.eyes === "shut") return L(`M${n(cx - 4)} ${n(FACE_Y - 0.6)} Q${n(cx)} ${n(FACE_Y + 3.6)} ${n(cx + 4)} ${n(FACE_Y - 0.6)}`, 1.9, EYE);
    const wide = x.eyes === "wide", rx = wide ? 3.7 : 3.2, ry = (wide ? 4.6 : 4) * (1 - lid * 0.6), ex = cx + look[0], ey = FACE_Y + look[1] + (4 * lid * 0.6) * 0.5;
    return E(ex, ey, rx, ry, EYE, 0) + C(ex - 1.1, ey - ry * 0.38, wide ? 1.4 : 1.2, "#FFFFFF") + C(ex + 1.3, ey + ry * 0.38, 0.6, "#FFFFFF", 0, ' opacity=".85"') +
      (lid > 0.2 ? L(`M${n(cx - 4.3)} ${n(ey - ry - 0.4)} H${n(cx + 4.3)}`, 1.3, mix(p.fur, INK, 0.35)) : "");
  };
  const brow = (cx, raise, side) => (raise === undefined || sp.brows ? "" : L(`M${n(cx - 3.6)} ${n(FACE_Y - 7.5 - raise)} Q${n(cx)} ${n(FACE_Y - 9.2 - raise - Math.abs(raise) * 0.2)} ${n(cx + 3.6)} ${n(FACE_Y - 7.5 - raise + side * (raise > 1.5 ? -1.4 : 0))}`, 1.1, mix(p.fur, INK, 0.55)));
  const nose = p.sp === "cat" ? P(`M${n(60 - 2.4)} ${n(ny - 1.2)} Q60 ${n(ny - 2)} ${n(62.4)} ${n(ny - 1.2)} Q60 ${n(ny + 2)} ${n(57.6)} ${n(ny - 1.2)}Z`, "#F58AA6") + L(`M57.6 ${n(ny - 1.2)} Q60 ${n(ny + 2)} 62.4 ${n(ny - 1.2)}`, 0.5, INK, ' opacity=".5"')
    : p.sp === "bunny" ? P(`M${n(58.2)} ${n(ny - 1.6)} h3.6 q0 2.4 -1.8 3 q-1.8 -0.6 -1.8 -3Z`, "#F58AA6")
      : E(60, ny, p.sp === "pug" || p.sp === "lab" ? 4.2 : 3.6, 2.7, p.sp === "pug" ? "#2A1E30" : "#3A2A3E", 0) + E(59, ny - 0.9, 1.2, 0.7, "#FFFFFF", 0, ' opacity=".7"');
  const my = ny + 2.2;
  const mouth = {
    flat: L(`M57 ${n(my + 1.4)} Q60 ${n(my + 3)} 63 ${n(my + 1.4)}`, 1.1, EYE),
    w: L(`M60 ${n(ny + 1.8)} V${n(my + 0.4)} M56.2 ${n(my + 0.6)} Q58 ${n(my + 3.4)} 60 ${n(my + 0.6)} Q62 ${n(my + 3.4)} 63.8 ${n(my + 0.6)}`, 1.2, EYE),
    o: E(60, my + 3.2, 2.6, 3.2, "#7A2F4A", 0) + E(60, my + 4.6, 1.6, 1.3, "#FF8FA8", 0),
    grin: S(`M54.4 ${n(my + 0.4)} Q60 ${n(my + 9.5)} 65.6 ${n(my + 0.4)}Z`, "#7A2F4A", 1) + E(60, my + 5.6, 2.8, 2, "#FF8FA8", 0),
    yawn: E(60, my + 4, 4.6, 5.6, "#7A2F4A", 1) + E(60, my + 7, 3, 2.4, "#FF8FA8", 0),
    snore: E(60, my + 2.8, 1.6, 1.9, "#7A2F4A", 0),
  }[x.mouth ?? "flat"];
  const blush = E(60 - 19.5, FACE_Y + 6.8, 4.6, 2.8, "#FF8FB1", 0, ' opacity=".65"') + E(60 + 19.5, FACE_Y + 6.8, 4.6, 2.8, "#FF8FB1", 0, ' opacity=".65"');
  const whisk = sp.whisk ? L("M34 46 L42 47 M34 51 L42 50 M86 46 L78 47 M86 51 L78 50", 0.8, INK, ' opacity=".5"') : "";
  const sbrow = sp.brows ? sp.brows(60 - XE - 0.5, -1) + sp.brows(60 + XE + 0.5, 1) : "";
  const raise = x.brows ?? [0, 0];
  // the parts every expression shares (cheeks, whiskers, nose) and the ones that change (eyes, brows, mouth)
  return { fixed: blush + whisk + nose + sbrow, vary: eye(60 - XE, -1) + eye(60 + XE, 1) + brow(60 - XE, raise[0], -1) + brow(60 + XE, raise[1], 1) + mouth };
}
const face = (p, sp, x) => { const f = faceParts(p, sp, x); return f.fixed + f.vary; };

// ---------- the body ----------
const BODY_CY = 76;
function torso(p, sp) {
  const long = p.sp === "dachshund";
  const acc = ACC[p.acc]?.(p) ?? {};
  const body = long
    ? S("M25 84 C24 69 38 62.5 60 62.5 C82 62.5 96 69 95 84 C95 90 84 91 60 91 C36 91 26 90 25 84Z", p.fur, 1.6)
    : S("M38 84 C37 69 46 62.5 60 62.5 C74 62.5 83 69 82 84 C82 90 74 91 60 91 C46 91 38 90 38 84Z", p.fur, 1.6);
  const belly = long ? "" : p.sp === "bunny" || p.sp === "cat" || p.sp === "corgi" || p.sp === "shiba" || p.sp === "chihuahua" ? E(60, 78, 9, 8, p.light, 0, ' opacity=".9"') : "";
  const patch = p.marks === "calico" ? P("M72 66 C79 68 82 75 80 82 C75 80 70 74 72 66Z", p.dark) : "";
  return (acc.torso ? "" : body + belly + patch) + (acc.torso ? body + acc.torso : "") + (acc.neck ?? "");
}
const tailOf = (p) => {
  const { fur, dark } = p;
  switch (p.sp) {
    case "dachshund": return S("M82 76 C94 74 100 66 98 56 C101 66 98 80 84 83Z", fur, 1.4);
    case "chihuahua": return S("M80 78 C92 78 98 70 96 58 C103 68 98 84 82 85Z", fur, 1.4);
    case "corgi": return E(84.5, 80, 6.5, 5.5, p.fur, 1.5);
    case "schnauzer": return S("M80 78 C88 74 91 68 90 61 C95 69 94 80 84 84Z", fur, 1.4);
    case "cat": return S("M80 82 C96 82 102 72 98 58 C97 56 94 56 94.5 59 C97 70 92 76 80 76Z", p.marks === "calico" ? p.dark : fur, 1.4);
    case "shiba": return S("M80 80 C92 84 100 76 96 66 C94 60 86 60 87 66 C90 70 88 74 80 74Z", fur, 1.5) + P("M92 64.5 C95 67 95.6 70 94 72", "#FFF3E2");
    case "lab": return S("M80 78 C90 76 96 68 95 60 C100 70 96 82 83 85Z", fur, 1.4);
    case "pug": return S("M80 78 C90 82 95 74 91 68 C89 74 85 74 80 73Z", p.dark, 1.4);
    case "bunny": return C(84.5, 81, 5.5, "#FFFFFF", 1.5);
    default: return "";
  }
};

// ---------- limbs and the mug ----------
// A front leg: from the shoulder through any bend to the paw; a sausage of fur with a pad on the end.
const limb = (p, pts, pad = true) => {
  const d = "M" + pts.map(([x, y]) => `${n(x)} ${n(y)}`).join(" L");
  const end = pts[pts.length - 1];
  return L(d, 9.4, INK) + L(d, 6.4, p.fur) + (pad ? paw(p, end) : "");
};
const paw = (p, [x, y]) => C(x, y, 4.3, p.fur, 1.5);
// A paw holding a mug by the handle: the leg goes behind the mug, the paw closes over the handle.
const holding = (p, pts, m) => limb(p, [...pts, m.hold], false) + m.svg + paw(p, m.hold);
// A mug at (x, y) tilted by `rot` degrees, handle on its right; returns the svg and where the handle is held.
function mug(x, y, rot) {
  const hold = [x + 8.2 * Math.cos((rot * Math.PI) / 180), y + 8.2 * Math.sin((rot * Math.PI) / 180)];
  return {
    hold,
    svg: G(L("M5 -3.2 C11.4 -3.6 11.4 4.4 5 4", 3.4, INK) + L("M5 -3.2 C11.4 -3.6 11.4 4.4 5 4", 1.2, "#FFFFFF") +
      S("M-6 -6.5 H6 V3.5 C6 7.5 3.4 9 0 9 C-3.4 9 -6 7.5 -6 3.5Z", "#FFFFFF", 1.5) + heart(0, 0.8, 2.1, "#FF7DA5", 0.5) + E(0, -6.5, 6, 1.4, "#8A5A3C", 1), `translate(${n(x)} ${n(y)}) rotate(${n(rot)})`),
  };
}

// ---------- every static layer of one pet (the away figure, the pickers' fallbacks) ----------
const doc1 = (body) => doc(body);
function headStatic(p, sp, expr) {
  return sp.ear + mirror(sp.ear) + sp.head + face(p, sp, expr) + (ACC[p.acc]?.(p).head ?? "");
}
export function drawPet(id) {
  const p = PETS[id], sp = species(p), out = {};
  const put = (name, body) => (out[name] = doc1(body));
  put("head-rest", headStatic(p, sp, EXPR.rest));
  put("head-rest-blink", headStatic(p, sp, EXPR["rest-shut"]));
  put("torso", tailOf(p) + torso(p, sp));
  put("arm-rest-l", limb(p, [[42, 66], [43, 82]]));
  const m = mug(84, 73, 0);
  put("arm-mug", holding(p, [[78, 66], [82, 70]], m));
  return out;
}

// ---------- sprite sheets ----------
// A sheet is a strip of frames side by side, each the paper canvas (120 wide, 116 tall) with `room` more above it for jumps.
// cutout.js shows one frame at a time by sliding the strip behind a window the size of one frame (a "sheet" rig layer).
// A frame's pose: lifted by y (negative is up) and moved by x, squashed or stretched (sx, sy) about the feet (60, 90) and
// leaned by rot degrees about them; the head follows the neck and adds its own tilt, nudge, expression and ear angles.
const poseOf = (f) => ({ x: 0, y: 0, sx: 1, sy: 1, rot: 0, tail: 0, ...f });
// translate(t) rotate(deg about c) scale(sx sy about c) as one matrix.
function around(c, t, deg, sx, sy) {
  const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  const a = co * sx, b = si * sx, cc = -si * sy, d = co * sy;
  const m = [a, b, cc, d, c[0] + t[0] - (a * c[0] + cc * c[1]), c[1] + t[1] - (b * c[0] + d * c[1])].map((v) => Math.round(v * 1000) / 1000);
  return m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 ? `translate(${m[4]} ${m[5]})` : `matrix(${m.join(" ")})`;
}
const bodyT = (f) => around([60, 90], [f.x, f.y], f.rot, f.sx, f.sy);
function neckOf(f) {
  const a = (f.rot * Math.PI) / 180, dy = (62 - 90) * f.sy;
  return [60 + f.x - dy * Math.sin(a), 90 + f.y + dy * Math.cos(a)];
}
function headT(f, h) {
  const [nx, ny] = neckOf(f), hs = 1 + (f.sx - 1) * 0.4, vs = 1 + (f.sy - 1) * 0.4;
  return around([60, 62], [nx - 60 + (h.x ?? 0), ny - 62 + (h.y ?? 0)], f.rot + (h.tilt ?? 0), hs, vs);
}

let uid = 0;
function sheets(p, frames, room = 0, { bodyless = false } = {}) {
  const sp = species(p), acc = ACC[p.acc]?.(p) ?? {};
  const defs = [], made = new Map();
  const use = (key, draw) => {
    if (!made.has(key)) { const g = `u${++uid}`; defs.push(`<g id="${g}">${draw()}</g>`); made.set(key, g); }
    return `<use href="#${made.get(key)}"/>`;
  };
  const limbUse = (a) => use(`limb:${JSON.stringify(a)}`, () => (a.mug ? holding(p, a.pts, mug(...a.mug)) : limb(p, a.pts ?? a)));
  const strip = (cells) => {
    const top = -12 - room, h = 116 + room, cell = `c${++uid}`;
    defs.push(`<clipPath id="${cell}"><rect x="0" y="${top}" width="120" height="${h}"/></clipPath>`);
    return doc(cells.map((c, i) => `<g transform="translate(${120 * i} 0)"><g clip-path="url(#${cell})">${c}</g></g>`).join(""), defs.join(""), `0 ${top} ${120 * cells.length} ${h}`);
  };
  const body = bodyless ? null : strip(frames.map((fr) => {
    const f = poseOf(fr), h = fr.head ?? {}, [ea, eb] = h.ea ?? [0, 0];
    const [px, py] = sp.pivot;
    const tail = `<g transform="${f.tail ? `rotate(${n(f.tail)} 80 78)` : ""}">${use("tail", () => tailOf(p))}</g>`;
    const ear = (a, mir) => `<g transform="${mir ? "translate(120 0) scale(-1 1) " : ""}${a ? `rotate(${n(a)} ${px} ${py})` : ""}">${use("ear", () => sp.ear)}</g>`;
    return `<g transform="${bodyT(f)}">${tail}${(fr.back ?? []).map(limbUse).join("")}${use("torso", () => torso(p, sp))}${(fr.mid ?? []).map(limbUse).join("")}</g>` +
      `<g transform="${headT(f, h)}">${ear(ea, false)}${ear(eb, true)}${use("head", () => sp.head)}${use("facefix", () => faceParts(p, sp, EXPR.rest).fixed)}${use(`face:${h.e ?? "rest"}`, () => faceParts(p, sp, EXPR[h.e ?? "rest"]).vary)}${acc.head ? use("acc", () => acc.head) : ""}</g>` + (fr.fx ?? "");
  }));
  const anyArms = frames.some((fr) => fr.arms?.length);
  made.clear();
  const arms = anyArms ? strip(frames.map((fr) => `<g transform="${bodyT(poseOf(fr))}">${(fr.arms ?? []).map(limbUse).join("")}</g>`)) : null;
  return { body, arms };
}
const LA = [42, 67], RA = [78, 67];
const swing = ([sx, sy], a1, a2, l1 = 11, l2 = 14) => {
  const r = (d) => (d * Math.PI) / 180, e = [sx + Math.cos(r(a1)) * l1, sy + Math.sin(r(a1)) * l1];
  return [[sx, sy], e, [e[0] + Math.cos(r(a2)) * l2, e[1] + Math.sin(r(a2)) * l2]];
};

/** The sprite sheets of pet `id`: { "sheet-sleep-body": svg, "sheet-sleep-arms": svg, ... }. */
export function drawSheets(id) {
  const p = PETS[id], out = {};
  const put = (name, { body, arms }) => { if (body) out[`sheet-${name}-body`] = body; if (arms) out[`sheet-${name}-arms`] = arms; };
  const wag = (i, amp, per) => Math.sin((i / per) * Math.PI * 2) * amp;

  // Everything is exaggerated: at a desk a pet is about 50 px tall, so a canvas unit is under one pixel.
  // Asleep, 12 frames: two slow breaths with the head on its paws, a twitch of the ears, a drowsy half-wake, back to sleep.
  const slp = [[LA[0] + 6, 81], [RA[0] - 6, 81]];
  const sleepArms = [{ pts: [[42, 70], slp[0]] }, { pts: [[78, 70], slp[1]] }];
  put("sleep", sheets(p, Array.from({ length: 12 }, (_, i) => {
    const b = Math.sin(((i % 5) / 5) * Math.PI * 2);
    if (i < 10) return { sy: 1 + 0.05 * b, sx: 1 - 0.02 * b, tail: wag(i, 4, 5), head: { e: "sleep", tilt: 13 - 5 * b, y: 4 - 2.4 * b, ea: [-8 + 3 * b, 8 - 3 * b] }, arms: sleepArms };
    return i === 10 ? { y: -3, sy: 1.07, tail: 10, head: { e: "drowsy", tilt: -3, y: -3, ea: [16, -16] }, arms: sleepArms } : { sy: 0.97, head: { e: "sleep", tilt: 18, y: 7, ea: [-10, 10] }, arms: sleepArms };
  })));

  // Cheering, 12 frames (moderate): two small hops with paws up and ears flapping, a landing, then a calm paw pump.
  const upArms = (l, r) => [[[42, 66], ...[l]], [[78, 66], ...[r]]].map((a) => ({ pts: a }));
  const cheer = [
    { y: 0, sy: 0.97, head: { e: "joy" }, back: upArms([34, 54], [86, 54]) },
    { sx: 1.04, sy: 0.94, head: { e: "joy", y: 1 }, back: upArms([33, 62], [87, 62]), tail: -12 },
    { y: -6, sx: 0.97, sy: 1.04, head: { e: "joy", tilt: -4, ea: [14, -14] }, back: upArms([27, 34], [93, 34]), tail: 18, fx: sparkle(20, 22, 3.4) + sparkle(100, 16, 3, "#BFE6FF") },
    { y: -8, head: { e: "joy", tilt: 3, ea: [20, -20] }, back: upArms([24, 28], [96, 28]), tail: -14, fx: sparkle(102, 26, 3.4) + sparkle(16, 14, 2.8, "#FFB8D2") },
    { y: -3, sy: 1.02, head: { e: "joy", tilt: -2, ea: [8, -8] }, back: upArms([28, 40], [92, 40]), tail: 14 },
    { sx: 1.05, sy: 0.94, head: { e: "joy", y: 1 }, back: upArms([32, 60], [88, 60]), tail: -10 },
    { y: -5, sx: 0.98, sy: 1.04, head: { e: "joy", tilt: 4, ea: [-14, 14] }, back: upArms([27, 36], [93, 36]), tail: 16, fx: sparkle(18, 30, 3) + sparkle(104, 22, 3.4) },
    { y: -7, head: { e: "joy", tilt: -3, ea: [18, -18] }, back: upArms([25, 30], [95, 30]), tail: -16, fx: sparkle(100, 14, 3) },
    { y: -2, sy: 1.02, head: { e: "joy", tilt: 2 }, back: upArms([29, 44], [91, 44]), tail: 12 },
    { sx: 1.03, sy: 0.96, head: { e: "joy", y: 1 }, back: [{ pts: [[42, 66], [37, 80]] }, { pts: swing(RA, -50, -75) }], tail: -8 },
    { sy: 1.02, head: { e: "joy", tilt: 3, ea: [6, -6] }, back: [{ pts: [[42, 66], [37, 80]] }, { pts: swing(RA, -40, -90) }], tail: 10 },
    { head: { e: "joy", tilt: 1 }, back: [{ pts: [[42, 66], [37, 80]] }, { pts: swing(RA, -45, -80) }], tail: -6 },
  ];
  put("cheer", sheets(p, cheer, 12));

  // Needs you, 8 frames: the right paw sweeps big waves over the head while the body sways and the ears flap.
  const sway = [-5, -3, 0, 3, 5, 3, 0, -3], fore = [-125, -105, -85, -65, -48, -65, -85, -105];
  put("wave", sheets(p, sway.map((r, i) => ({
    rot: r, y: -Math.abs(Math.sin((i / 8) * Math.PI * 2)) * 4.5, sy: i % 4 === 0 ? 0.96 : 1.02, tail: wag(i, 22, 4),
    head: { e: i % 4 < 2 ? "ask" : "shout", tilt: r * 1.8, ea: [wag(i, 14, 4), wag(i, -14, 4)] },
    back: [{ pts: swing(RA, -45, fore[i], 12, 15) }], mid: [{ pts: [[42, 66], [43, 82]] }],
  }))));

  // Typing, 12 frames: each key strike bounces the body and tips the head toward the striking paw; two hard pounds, a lean
  // in to read, an ear twitch and a blink.
  const tap = [
    [{ y: 1.8, sy: 0.95, head: { tilt: -6, y: 3 } }, [46, 81], [75, 74]],
    [{ y: -0.6, sy: 1.02, head: { tilt: -2, y: -0.8 } }, [46, 75], [75, 76]],
    [{ y: 1.8, sy: 0.95, head: { tilt: 6, y: 3 } }, [45, 74], [74, 81]],
    [{ y: -0.6, sy: 1.02, head: { tilt: 2, y: -0.8 } }, [45, 76], [74, 75]],
  ];
  const typing = [];
  for (let i = 0; i < 12; i++) {
    let [f, l, r] = tap[i % 4];
    f = { ...f, head: { e: "work", ...f.head, ea: [i === 5 ? 12 : 0, i === 5 ? -12 : 0] } };
    if (i >= 6 && i < 9) {
      const down = i % 2 === 0;
      f = down ? { y: 2.8, sy: 0.92, head: { e: "squint", y: 4.6 } } : { y: -2.4, sy: 1.06, head: { e: "squint", y: -2.2 } };
      [l, r] = down ? [[46, 82], [74, 82]] : [[45, 70], [75, 70]];
    }
    if (i === 9) f = { ...f, y: 1.6, sy: 0.96, head: { ...f.head, e: "squint", y: 3.6 } };
    if (i === 11) f = { ...f, head: { ...f.head, e: "work-shut" } };
    typing.push({ ...f, tail: wag(i, 12, 6), arms: [{ pts: [[42, 68], l] }, { pts: [[78, 68], r] }] });
  }
  put("type", sheets(p, typing));

  // Resting with the mug (frames of uneven length, see the rig's bins): looks left, blinks, looks right, takes a breath,
  // yawns big, settles, then lifts the mug, sips with the head thrown back and puts it down. The paw holds the handle.
  const hold = { pts: [[78, 67], [81, 71]], mug: [84, 74, 0] }, left = { pts: [[42, 67], [43, 82]] };
  const sipB = { pts: [[78, 67], [84, 64]], mug: [74, 54, -26] }, sipC = { pts: [[78, 67], [83, 62]], mug: [66, 50, -48] };
  put("rest", sheets(p, [
    { rot: -3, tail: -6, head: { e: "rest-l", tilt: -9, x: -2, ea: [4, 0] }, arms: [hold, left] },
    { rot: -2, tail: 6, head: { e: "rest-shut", tilt: -6, x: -1, ea: [0, 0] }, arms: [hold, left] },
    { rot: 3, sy: 1.02, tail: -8, head: { e: "rest-r", tilt: 9, x: 2, ea: [0, 6] }, arms: [hold, left] },
    { sy: 1.04, tail: 8, head: { e: "rest", y: -1, ea: [-4, 4] }, arms: [hold, left] },
    { y: -2, sy: 1.08, tail: 0, head: { e: "yawn", tilt: -12, y: -3, ea: [10, -10] }, arms: [hold, left] },
    { sy: 0.97, tail: 10, head: { e: "rest", tilt: 4, y: 1 }, arms: [hold, left] },
    { tail: -8, head: { e: "rest", tilt: 2, ea: [0, 0] }, arms: [sipB, left] },
    { y: -1, tail: 12, head: { e: "sip", tilt: -12, y: -1, ea: [-6, 6] }, arms: [sipC, left] },
    { tail: -10, head: { e: "rest", tilt: 3 }, arms: [sipB, left] },
  ]));

  // Clapping, 6 frames: paws come together twice with a flash, the body bouncing with each clap.
  const clapAt = (d) => [{ pts: [[42, 66], [56 - d, 70]] }, { pts: [[78, 66], [64 + d, 70]] }];
  put("clap", sheets(p, [9, 4, 0, 6, 3, 0].map((d, i) => ({
    y: [0, -3, -4.5, -2, -1, -3.5][i], sy: d === 0 ? 0.95 : 1.02, tail: wag(i, 14, 3), head: { e: "joy", tilt: [-5, -2, 4, 5, 2, -4][i], ea: [wag(i, 10, 3), wag(i, -10, 3)] }, arms: clapAt(d),
    fx: d === 0 ? sparkle(60, 62, 4.4) + L("M52 60 L49 57 M68 60 L71 57 M60 56 V52", 1.3, "#FF8FB1") : "",
  }))));
  return out;
}
export const draw = { VIEWBOX, doc, G, S, P, L, E, C, n, f1, heart, sparkle, INK, mix, lighter, darker };
