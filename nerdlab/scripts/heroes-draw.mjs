// The Heroes style's characters, drawn like the comic reference: chibi heads, thick ink, soft gradients, cel shadows
// and detailed eyes. Every character is the same body plan with its own hair, headwear, face and costume (CAST), so
// cutout.js and the style's rig.json stack and animate all of them the same way. Every layer keeps the paper canvas
// (0 -12 120 116). Used by build-heroes.mjs.

export const INK = "#1E1626";
const VIEWBOX = "0 -12 120 116";

// ---------- colors ----------
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, t) => "#" + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
const lighter = (c, t) => mix(c, "#FFFFFF", t), darker = (c, t) => mix(c, "#000000", t);
const skinTones = (base) => ({ skin: base, hi: lighter(base, 0.45), lo: mix(base, "#7A2E1A", 0.3), sh: mix(base, "#B0502F", 0.3), mid: mix(base, "#B0502F", 0.15) });
const tones = (base) => ({ base, hi: lighter(base, 0.32), lo: darker(base, 0.38) });

// ---------- tiny svg kit ----------
let defs = [], uid = 0, grads = new Map();
const id = (p) => `${p}${++uid}`;
const f1 = (v) => Math.round(v * 100) / 100;
const P = (d, fill, more = "") => `<path d="${d}" fill="${fill}"${more}/>`;
const inkd = (d, fill, w = 1.3) => P(d, fill, ` stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`);
const line = (d, w = 1, col = INK, more = "") => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
const clip = (d, body, rule = "") => {
  const c = id("k");
  defs.push(`<clipPath id="${c}"><path d="${d}"${rule ? ` clip-rule="${rule}"` : ""}/></clipPath>`);
  return `<g clip-path="url(#${c})">${body}</g>`;
};
// The same gradient twice in one file is defined once (grads: cleared with the file's defs).
const grad = (stops, { radial = false, x1 = 0, y1 = 0, x2 = 0, y2 = 1, cx = 0.35, cy = 0.3, r = 0.8 } = {}) => {
  const s = stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("");
  const key = radial ? `r${cx} ${cy} ${r}${s}` : `l${x1} ${y1} ${x2} ${y2}${s}`;
  if (!grads.has(key)) {
    const g = id("g");
    defs.push(radial ? `<radialGradient id="${g}" cx="${cx}" cy="${cy}" r="${r}">${s}</radialGradient>`
      : `<linearGradient id="${g}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${s}</linearGradient>`);
    grads.set(key, g);
  }
  return `url(#${grads.get(key)})`;
};
// A shape with a soft gradient, cel shadows and highlights clipped inside it, and an ink outline on top.
function part(d, fill, { shade = [], light = [], lines = [], w = 1.3, rule = "" } = {}) {
  const fr = rule ? ` fill-rule="${rule}"` : "";
  const inside = shade.map(([sd, c]) => P(sd, c)).join("") + light.join("") + lines.join("");
  return P(d, fill, fr) + (inside ? clip(d, inside, rule) : "") + P(d, "none", `${fr} stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"`);
}
// Like part, with a cel shadow along the lower right edge: a darker fill under a copy nudged up and left.
const rim = (d, c, { dx = -3, dy = -2, lines = [], w = 1.3, rule = "" } = {}) =>
  part(d, c.lo, { light: [P(d, grad([[0, c.hi], [0.5, c.base], [1, c.base]], { x1: 0.15, y1: 0, x2: 0.85, y2: 1 }), ` transform="translate(${dx} ${dy})"${rule ? ` fill-rule="${rule}"` : ""}`)], lines, w, rule });
const mx = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${f1(120 - Number(x))} ${y}`);
// A closed outline through pts, each side bulging outward (pts go clockwise on screen): curls, clouds, puffs.
function scallop(pts, bulge) {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length], len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const b = typeof bulge === "function" ? bulge(i) : bulge;
    d += ` Q${f1((x0 + x1) / 2 + ((y1 - y0) / len) * b)} ${f1((y0 + y1) / 2 - ((x1 - x0) / len) * b)} ${f1(x1)} ${f1(y1)}`;
  }
  return d + "Z";
}
const arc = (cx, cy, rx, ry, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => {
  const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
});
const cloud = (cx, cy, rx, ry, n, bulge) => scallop(arc(cx, cy, rx, ry, 0, 360, n).slice(0, n), bulge);
function star(cx, cy, r1, r2, n, rot = -90) {
  let d = "";
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180, r = i % 2 ? r2 : r1;
    d += `${i ? "L" : "M"}${f1(cx + Math.cos(a) * r)} ${f1(cy + Math.sin(a) * r)} `;
  }
  return d + "Z";
}
/** One layer's file: the drawing plus the gradients and clips it used. */
export function doc(body, viewBox = VIEWBOX) {
  const out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><defs>${defs.join("")}</defs>${body}</svg>\n`;
  defs = [];
  grads = new Map();
  return out;
}

// ---------- the cast ----------
// skin; iris; hair { style, color, ... }; hat; glasses; goggles; mask; beard / stache / freckles; mouth (its height,
// 0 under a beard); costume: suit, trim (collar, cuffs, buckle), cape + lining (null: none), glove (null: bare hands),
// badge { shape, bg, glyph, fg }; armor: Bruno's plate and pauldrons.
const B = (shape, bg, glyph, fg) => ({ shape, bg, glyph, fg });
export const CAST = {
  astro: { name: "Órbita", skin: "#F2C6A0", iris: "#3A7BC8", hair: { style: "bald", color: "#C98B5A" }, hat: "helmet",
    suit: "#E9ECF4", trim: "#3186FF", cape: "#3186FF", lining: "#1D5BC0", glove: "#3186FF", badge: B("circle", "#3186FF", "planet", "#F2C94C") },
  bea: { name: "Fórmula", skin: "#F6CDA8", iris: "#4E9A5E", hair: { style: "braids", color: "#E8C15A", band: "#F28BB0" }, mask: "#F38BA8",
    suit: "#2BAE66", trim: "#F4F1EA", cape: "#F4F1EA", lining: "#C9C4B8", glove: "#F4F1EA", badge: B("circle", "#F4F1EA", "flask", "#2BAE66") },
  bruno: { name: "Kernel", skin: "#EDB68C", iris: "#7B4A22", hair: { style: "short", color: "#7A4524" }, beard: "#7A4524", mouth: 0, armor: true,
    suit: "#B8262F", trim: "#F4C24D", cape: "#A81F2B", lining: "#3B0B12", glove: "#BFC8D4", badge: B("diamond", "#F4C24D", "server", "#B8262F") },
  cartman: { name: "Su Majestad", skin: "#F4C9A6", iris: "#6B4A2A", hair: { style: "short", color: "#6B4226" }, hat: "crown", mask: "#6A3FA0", chubby: true,
    suit: "#CF1F3D", trim: "#F2C94C", cape: "#F2C94C", lining: "#B8922A", glove: "#FFFFFF", badge: B("circle", "#F2C94C", "crown", "#CF1F3D") },
  clara: { name: "Capitana Celda", skin: "#F3C7A3", iris: "#8A6A2E", hair: { style: "bun", color: "#6E3B22" }, glasses: { kind: "round", color: "#2A2230" },
    suit: "#1F9E89", trim: "#F2A33A", cape: "#F2A33A", lining: "#B8741E", glove: "#F4E9DC", badge: B("shield", "#F4F1EA", "grid", "#1F9E89") },
  dario: { name: "Capitán Escudo", skin: "#F1C4A0", iris: "#6B4A2A", hair: { style: "curly", color: "#2A2026" }, glasses: { kind: "round", color: "#1E1626" },
    suit: "#2F6FD0", trim: "#E8B04A", cape: "#E8B04A", lining: "#A87A26", glove: "#E8B04A", badge: B("shield", "#E8B04A", "check", "#2F6FD0") },
  dex: { name: "Glitch", skin: "#7A4A2E", iris: "#3E2A1A", hair: { style: "short", color: "#1B1418" }, hat: "bucket", hatColor: "#2A3A8C", mask: "#2BD9A0",
    suit: "#3B3FB8", trim: "#2BD9A0", cape: "#2BD9A0", lining: "#1C9470", glove: "#2BD9A0", badge: B("hex", "#2BD9A0", "prompt", "#111427") },
  einstein: { name: "Doctor Cuántico", skin: "#F1C6A4", iris: "#5B7FA6", hair: { style: "wild", color: "#F2F2F2" }, stache: "#E9E9EE", mouth: -1, mask: "#1F2A6B",
    suit: "#3D4BA8", trim: "#F2C94C", cape: "#E5484D", lining: "#9E2A33", glove: "#F2F2F2", badge: B("circle", "#F2C94C", "atom", "#1F2A6B") },
  elon: { name: "Cohete", skin: "#F1C6A4", iris: "#4C7A4A", hair: { style: "sidepart", color: "#3A2A22" }, mask: "#1B1B22",
    suit: "#B8452F", trim: "#F4F1EA", cape: "#1B1B22", lining: "#000000", glove: "#1B1B22", badge: B("circle", "#F4F1EA", "rocket", "#B8452F") },
  fer: { name: "Gráfica", skin: "#F6D0B0", iris: "#3F8F5A", hair: { style: "long", color: "#C8502A" }, freckles: true, mask: "#F2A33A",
    suit: "#1E6F8A", trim: "#F2A33A", cape: "#F2A33A", lining: "#B8741E", glove: "#F4F1EA", badge: B("diamond", "#F4F1EA", "bars", "#1E6F8A") },
  gus: { name: "Engrane", skin: "#D9A06F", iris: "#6B4A2A", hair: { style: "spiky", color: "#5A3A22" }, goggles: true,
    suit: "#D9822B", trim: "#3A3A44", cape: "#5A3A22", lining: "#3A2414", glove: "#3A3A44", badge: B("circle", "#3A3A44", "gear", "#D9822B") },
  herme: { name: "Maestro D20", skin: "#F3C7A3", iris: "#7B4A22", hair: { style: "bob", color: "#4A2E1E", swept: true }, mask: "#E8B04A",
    suit: "#4B3A7A", trim: "#E8B04A", cape: "#1F7A4F", lining: "#13503A", glove: "#E8B04A", badge: B("hex", "#E8B04A", "d20", "#4B3A7A") },
  kenny: { name: "Chispa", skin: "#F4CCA8", iris: "#3A7BC8", hair: { style: "none", color: "#C99A5A" }, hat: "cowl", hatColor: "#2F6FD0",
    suit: "#2F6FD0", trim: "#F2C94C", cape: "#F2C94C", lining: "#B8922A", glove: "#F2C94C", badge: B("circle", "#F2C94C", "bolt", "#2F6FD0") },
  lana: { name: "Estrella Lanuda", skin: "#F6CFAE", iris: "#3A7BC8", hair: { style: "wavy", color: "#EFDDB0" }, mask: "#7A5CD6",
    suit: "#7A5CD6", trim: "#F2C94C", cape: "#F2C94C", lining: "#B8922A", glove: "#F1E7D3", badge: B("circle", "#F2C94C", "star", "#7A5CD6") },
  memo: { name: "Speedrun", skin: "#D9A06F", iris: "#4A3020", hair: { style: "short", color: "#2A1E18" }, hat: "cap", hatColor: "#E5484D", mask: "#2A2A35",
    suit: "#E5484D", trim: "#F4F1EA", cape: "#2A2A35", lining: "#111118", glove: "#2A2A35", badge: B("circle", "#F4F1EA", "stopwatch", "#E5484D") },
  nico: { name: "Capitán Pi", skin: "#F4CCA8", iris: "#3A7BC8", hair: { style: "short", color: "#8A5A32" }, hat: "propeller", glasses: { kind: "square", color: "#1B1B22" },
    suit: "#F2C94C", trim: "#3186FF", cape: "#3186FF", lining: "#1D5BC0", glove: "#E5484D", badge: B("circle", "#E5484D", "pi", "#FFFFFF") },
  pina: { name: "Corazón Neón", skin: "#F6D2B4", iris: "#4A3020", hair: { style: "bob", color: "#1E1A24" }, mask: "#F7A8C4",
    suit: "#E0467A", trim: "#FFFFFF", cape: "#26283A", lining: "#121320", glove: "#FFFFFF", badge: B("circle", "#FFFFFF", "heart", "#E0467A") },
  rocio: { name: "Robotina", skin: "#F4CCA8", iris: "#4E9A5E", hair: { style: "pigtails", color: "#8E5CC8" }, mask: "#5FC6A8",
    suit: "#7B4BB7", trim: "#F2C94C", cape: "#5FC6A8", lining: "#3A8C74", glove: "#F2C94C", badge: B("hex", "#F2C94C", "robot", "#7B4BB7") },
  sam: { name: "Infinito", skin: "#F2C6A0", iris: "#3A7BC8", hair: { style: "short", color: "#7A4E2A" }, mask: "#46C2D9",
    suit: "#6A4BC4", trim: "#46C2D9", cape: "#46C2D9", lining: "#2A8A9C", glove: "#46C2D9", badge: B("circle", "#46C2D9", "infinity", "#2A2245") },
  steve: { name: "Mr. Minimal", skin: "#F1C6A4", iris: "#5A3A22", hair: { style: "bald", color: "#9A9AA2" }, glasses: { kind: "round", color: "#2A2230" },
    suit: "#26272F", trim: "#E9ECF4", cape: null, glove: "#E9ECF4", badge: B("circle", "#E9ECF4", "ring", "#26272F") },
  tono: { name: "Sigma", skin: "#A86B45", iris: "#3E2A1A", hair: { style: "curly", color: "#1B1418", big: true }, glasses: { kind: "square", color: "#141018" },
    suit: "#2E2A6B", trim: "#F2C94C", cape: "#E5484D", lining: "#9E2A33", glove: "#F4F1EA", badge: B("circle", "#F2C94C", "sigma", "#2E2A6B") },
  viv: { name: "Onda", skin: "#8A5634", iris: "#3E2A1A", hair: { style: "bob", color: "#2BB3A8" }, headset: "#2A2A35", mask: "#B4A2F0",
    suit: "#1F1F2E", trim: "#B4A2F0", cape: "#B4A2F0", lining: "#7E6BC0", glove: "#B4A2F0", badge: B("circle", "#2BB3A8", "wave", "#1F1F2E") },
};

// ---------- head ----------
const FACE = "M60 16.5 C76.5 16.5 86.5 27 86.5 41 C86.5 55 76 63.5 60 63.5 C44 63.5 33.5 55 33.5 41 C33.5 27 43.5 16.5 60 16.5Z";
const FACE_CHUBBY = "M60 16.5 C78 16.5 88.5 27 88.5 42 C88.5 57 77 64.5 60 64.5 C43 64.5 31.5 57 31.5 42 C31.5 27 42 16.5 60 16.5Z";
const BEARD = "M33.6 42 C32.6 56 41 71 60 74.5 C79 71 87.4 56 86.4 42 C84.4 48.4 80.6 51.8 76 52 C72 52.2 69 50.4 66 50.7 C63.5 51 61.6 52.3 60 52.3 C58.4 52.3 56.5 51 54 50.7 C51 50.4 48 52.2 44 52 C39.4 51.8 35.6 48.4 33.6 42Z";
const STACHE = "M46 53.8 C49.4 49.4 56 49.2 60 52 C64 49.2 70.6 49.4 74 53.8 C71.4 56.4 66 56.4 60 54.4 C54 56.4 48.6 56.4 46 53.8Z";
const BIG_STACHE = "M43.6 54.4 C46 48.4 55 47.6 60 50.6 C65 47.6 74 48.4 76.4 54.4 C74 55 72.6 57.2 69 56.6 C66 57.4 62.4 55.4 60 54.2 C57.6 55.4 54 57.4 51 56.6 C47.4 57.2 46 55 43.6 54.4Z";

function ear(side, s) {
  const d = "M36 36.5 C29.5 34 27 40.5 28.6 45.2 C30 49.4 33 50.6 36 49.2Z", inner = "M32.6 39.6 C30.6 41.6 31 45 33.2 46.4";
  const e = part(d, s.skin, { shade: [["M28 44 C30 50 34 51 37 49 L37 52 L27 52Z", s.lo]] }) + line(inner, 0.9, s.lo);
  return side < 0 ? e : e.replace(/d="([^"]*)"/g, (_, p) => `d="${mx(p)}"`);
}

function brow(side, inner, outer, color, thick = 2.6) {
  const ox = 40.5, ix = 55.5, mid = Math.min(inner, outer) - 2.2;
  let d = `M${ox} ${outer} Q${(ox + ix) / 2} ${f1(mid)} ${ix} ${inner} Q${ix + 0.8} ${f1(inner + thick * 0.55)} ${f1(ix - 0.6)} ${f1(inner + thick)} ` +
    `Q${(ox + ix) / 2} ${f1(mid + thick * 1.05)} ${f1(ox + 0.6)} ${f1(outer + thick * 0.7)} Q${ox - 0.8} ${f1(outer + thick * 0.3)} ${ox} ${outer}Z`;
  if (side > 0) d = mx(d);
  return inkd(d, color, 0.9);
}

// An open eye: white, iris with gradient, pupil, two catchlights, a heavy upper lash line and (optionally) a lowered lid.
function eye(cx, cy, { look = [0, 0], lid = 0, side = -1, iris, skin }) {
  const W = `M${cx - 5.2} ${cy} C${cx - 5.2} ${cy - 6.8} ${cx + 5.2} ${cy - 6.8} ${cx + 5.2} ${cy} C${cx + 5.2} ${cy + 6} ${cx - 5.2} ${cy + 6} ${cx - 5.2} ${cy}Z`;
  const ix = cx + look[0], iy = cy + 0.6 + look[1];
  const irisG = grad([[0, lighter(iris, 0.38)], [0.55, iris], [1, darker(iris, 0.5)]], { radial: true, cx: 0.5, cy: 0.75, r: 0.75 });
  const lidY = cy - 6 + lid * 9;
  const inside = `<circle cx="${ix}" cy="${iy}" r="3.6" fill="${irisG}" stroke="${INK}" stroke-width=".6"/>` +
    `<circle cx="${ix}" cy="${iy}" r="1.75" fill="#140E16"/>` +
    `<circle cx="${f1(ix - 1.2)}" cy="${f1(iy - 1.4)}" r="1.2" fill="#FFFFFF"/><circle cx="${f1(ix + 1.25)}" cy="${f1(iy + 1.2)}" r=".55" fill="#FFFFFF"/>` +
    P(`M${cx - 6} ${cy - 7} L${cx + 6} ${cy - 7} L${cx + 6} ${f1(cy - 5.2)} C${cx + 3} ${f1(cy - 6.6)} ${cx - 3} ${f1(cy - 6.6)} ${cx - 6} ${f1(cy - 5.2)}Z`, "#00000022") +
    (lid > 0 ? P(`M${cx - 6} ${cy - 8} L${cx + 6} ${cy - 8} L${cx + 6} ${f1(lidY)} Q${cx} ${f1(lidY + 1.6)} ${cx - 6} ${f1(lidY)}Z`, skin.skin) +
      line(`M${cx - 5.4} ${f1(lidY + 0.2)} Q${cx} ${f1(lidY + 1.8)} ${cx + 5.4} ${f1(lidY + 0.2)}`, 1.5) : "");
  const lash = side < 0
    ? `M${cx - 5.6} ${cy - 0.2} C${cx - 4.6} ${cy - 7} ${cx + 4.2} ${cy - 7.4} ${cx + 5.5} ${cy - 1.2} M${cx - 5.4} ${cy - 1.4} L${cx - 7.2} ${cy - 2.6}`
    : `M${cx + 5.6} ${cy - 0.2} C${cx + 4.6} ${cy - 7} ${cx - 4.2} ${cy - 7.4} ${cx - 5.5} ${cy - 1.2} M${cx + 5.4} ${cy - 1.4} L${cx + 7.2} ${cy - 2.6}`;
  return P(W, "#FFFFFF") + clip(W, inside) + P(W, "none", ` stroke="${INK}" stroke-width=".8"`) + line(lash, 1.9) +
    line(`M${cx - 3} ${cy + 6.3} Q${cx} ${cy + 7.1} ${cx + 3} ${cy + 6.3}`, 0.6, skin.lo);
}
const eyeShut = (cx, cy, side) => line(`M${cx - 5} ${cy + 0.6} Q${cx} ${cy + 3.6} ${cx + 5} ${cy + 0.6}`, 1.7) +
  line(side < 0 ? `M${cx - 5} ${cy + 0.6} L${cx - 6.8} ${cy - 0.4}` : `M${cx + 5} ${cy + 0.6} L${cx + 6.8} ${cy - 0.4}`, 1.3);
const eyeHappy = (cx, cy) => line(`M${cx - 4.8} ${cy + 2} Q${cx} ${cy - 4.6} ${cx + 4.8} ${cy + 2}`, 2);

const MOUTH = {
  firm: P("M54.4 59.4 Q60 57.4 65.6 59.4 Q60 61.2 54.4 59.4Z", "#3A1218", ` stroke="${INK}" stroke-width="1"`) + line("M56.2 59 Q60 58.1 63.8 59", 0.9, "#FFFFFF"),
  o: `<ellipse cx="60" cy="59.6" rx="2.9" ry="3.5" fill="#3A1218" stroke="${INK}" stroke-width="1.1"/><ellipse cx="60" cy="61.6" rx="1.8" ry="1.1" fill="#E46B79"/>`,
  grin: inkd("M50.6 56.4 Q60 54.6 69.4 56.4 Q68.4 66.4 60 67 Q51.6 66.4 50.6 56.4Z", "#3A1218", 1.2) +
    clip("M50.6 56.4 Q60 54.6 69.4 56.4 Q68.4 66.4 60 67 Q51.6 66.4 50.6 56.4Z",
      P("M50 55 L70 55 L70 58.8 Q60 57.6 50 58.8Z", "#FFFFFF") + P("M53.5 64.2 Q60 59.8 66.5 64.2 L66 68 L54 68Z", "#E46B79")),
  smile: line("M54 58 Q60 61.8 66 58", 1.4) + line("M53.4 57.4 L54.4 58.6 M66.6 57.4 L65.6 58.6", 0.9),
  snore: `<ellipse cx="60" cy="59.4" rx="2.3" ry="1.9" fill="#3A1218" stroke="${INK}" stroke-width="1"/>`,
};

// ---------- hair: what goes behind the face (back), over the forehead (top), and on the very top (crown) ----------
const SHORT_BACK = "M31.5 45 C26 30 33 11 56 9.5 C79 8 94 22 88.5 45 C87.5 51 85.5 53 83 53 C84.5 44 84 34 78 28 L42 28 C36 34 35.5 44 37 53 C34.5 53 32.5 51 31.5 45Z";
const SHORT_TOP = "M33.5 40.5 C29.5 31 31.5 22 37 17.5 C38 13 43 10 48 10.5 C51 7.5 57 6.8 61 8.6 C65 6.6 71 7.6 74 10.6 C79 10.6 84 14.4 85.4 19.6 C89 24 89.4 32 87 39 C85 32.5 81 28.5 76 26.5 C75 30.5 70 32.6 65 30.2 C61 33.6 54 33.6 50.5 30.2 C46 33.2 40 35.2 33.5 40.5Z";
const SHORTER_BACK = "M32 44 C27 30 34 11 57 9.8 C80 8.6 94 22 88 44 C87 48 85.5 49 84 48 C84.5 40 83 33 78 28 L42 28 C37 33 35.5 40 36 48 C34.5 49 33 48 32 44Z";
// Curls: the top half of an ellipse, then a bumpy fringe back across the forehead.
function curlyTop(cx, cy, rx, ry, fringe) {
  return arc(cx, cy, rx, ry, 180, 360, 9).concat(fringe);
}
function hairStyle(h) {
  const c = tones(h.color), soft = (d, lines = []) => rim(d, c, { lines }), hiLine = (d, w = 1.6) => line(d, w, c.hi, ' opacity=".9"');
  switch (h.style) {
    case "short":
      return { back: part(SHORT_BACK, c.lo, { shade: [["M70 8 C92 18 94 40 88 54 L120 54 L120 0Z", darker(c.base, 0.55)]] }),
        top: SHORT_TOP, lines: [line("M55 11 C52 16.4 50 22.4 50.5 30.2", 0.8), line("M71 10.5 C73 16 74 21 76 26.5", 0.8), line("M63.4 12.6 C63.4 19 64 25 65 30.2", 0.8),
          line("M42.4 17 C39.4 23 37.4 30 36.2 36", 0.8), hiLine("M41.4 19.4 C45.4 15.2 51 13.6 55.6 14.2", 1.7), hiLine("M59.6 13.2 C63.6 12.4 67.4 13 70.4 15", 1.5)] };
    case "sidepart":
      return { back: part(SHORTER_BACK, c.lo),
        top: "M33.5 40 C30.5 27 37 12 57 10.2 C78 8.6 90 20 87.2 38 C86 33 84 29.5 80.5 27 C76 31 70 28.6 66 25.4 C58 30 46 32 38.5 33.6 C36.5 35 35 37.4 33.5 40Z",
        lines: [line("M66 25.4 C65 20 64.4 15 64.6 10.6", 0.9), line("M58 27.6 C52 22 46 18 40 18", 0.8), hiLine("M42 20.6 C48 15 56 13 62 13.4"), hiLine("M70 13.6 C75 15 79 18 81 22", 1.3)] };
    case "bob": {
      const back = "M29.5 58 C25 40 28 12 60 10 C92 12 95 40 90.5 58 C88 61 84 61.5 81.5 59.5 C83 50 83 40 80 34 L40 34 C37 40 37 50 38.5 59.5 C36 61.5 32 61 29.5 58Z";
      const top = h.swept
        ? "M33.4 42 C30 24 41 11 60 11 C80 11 90 24 86.6 40 C85 36 84 33 82 31 C74 33 64 27 54 30 C46 32.4 40 31 37 32 C35 35 34 38 33.4 42Z"
        : "M33.4 42 C31 24 40 11.4 60 11.4 C80 11.4 89 24 86.6 42 C86 37 85.4 34 84 31.4 L36 31.4 C34.6 34 34 37 33.4 42Z";
      return { back: soft(back, [line("M33 50 C32.6 54 33.6 57 35 59", 0.8), line("M87 50 C87.4 54 86.4 57 85 59", 0.8)]), top,
        lines: h.swept ? [line("M54 30 C56 22 60 16 66 13", 0.8), hiLine("M40 22 C46 15 54 13.6 60 13.6")]
          : [line("M48 31.4 L49 24 M60 31.4 L60 22 M72 31.4 L71 24", 0.8), hiLine("M40 21 C46 15 54 13.6 60 13.6"), hiLine("M66 14 C72 14.6 77 17 80 20.6", 1.3)] };
    }
    case "long": {
      const back = "M29 86 C20 62 23 30 36 16 C44 8 76 8 84 16 C97 30 100 62 91 86 C86 88 82 86 81 82 C84 68 84 52 80 40 L40 40 C36 52 36 68 39 82 C38 86 34 88 29 86Z";
      return { back: soft(back, [line("M33 50 C31 62 31 74 33 84", 0.9), line("M87 50 C89 62 89 74 87 84", 0.9), line("M37 60 C36 70 36.6 78 38 84", 0.8)]),
        top: "M33.5 43 C30 26 40 11 60 11 C80 11 90 26 86.5 43 C83 32 74 24 63 21.6 L60 26 L57 21.6 C46 24 37 32 33.5 43Z",
        lines: [line("M60 26 L60 12.4", 0.8), hiLine("M40 26 C44 18 50 14.4 56 13.6"), hiLine("M64 13.6 C71 14.6 77 18 80 23", 1.4)] };
    }
    case "bun":
      return { back: part(SHORTER_BACK, c.lo) + rim(cloud(60, 6.4, 9.6, 8.4, 9, 1.2), c) + line("M52 9 C55 4 62 3 66 5", 1.2, c.hi),
        top: "M33.6 40 C31.6 24 42 12 60 12 C78 12 88.4 24 86.4 40 C82 30 72 25 60 25 C48 25 38 30 33.6 40Z",
        lines: [line("M60 25 C58 19 58 15 60 12.4", 0.8), line("M48 26.6 C50 20 54 15.6 59 13.4", 0.8), line("M72 26.6 C70 20 66 15.6 61 13.4", 0.8), hiLine("M40 26 C44 19 50 15 56 14")] };
    case "curly": {
      const k = h.big ? 1.18 : 1;
      const back = cloud(60, 29 - (k - 1) * 8, 31 * k, 25 * k, 14, 3.4 * k);
      const fringe = [[86, 40], [82, 31], [76, 30.6], [70, 27.4], [63, 30.6], [56, 27.8], [49, 30.6], [43, 29], [38, 33]];
      const top = scallop(curlyTop(60, 29 - (k - 1) * 6, 28 * k, 19.5 * k, fringe), (i) => (i < 9 ? 3 * k : 2.2));
      return { back: rim(back, { ...c, base: c.lo, hi: c.base }),
        top, lines: [hiLine("M42 18 Q45 15 48 16"), hiLine("M54 12.6 Q57.6 10 61 11.6"), hiLine("M68 13 Q71.6 11.4 74.6 13.6"), hiLine("M37 26 Q38.6 22.6 41.4 22.2", 1.2)] };
    }
    case "wild": {
      const back = cloud(60, 30, 38, 27, 16, 4.6);
      const puff = (x) => cloud(x, 31, 9.4, 9.6, 8, 2.2);
      return { back: rim(back, c, { dx: -3, dy: -2.4 }), top: null,
        crown: rim(puff(35), c) + rim(puff(85), c) + rim(cloud(60, 13, 10, 5, 8, 1.8), c) };
    }
    case "wavy": {
      const back = cloud(60, 33, 34, 31, 16, 4.2);
      const fringe = [[87, 42], [84, 32], [76, 29], [68, 31.4], [60, 27.6], [52, 31.4], [44, 29], [37, 33]];
      return { back: rim(back, { ...c, base: c.base, lo: darker(c.base, 0.25) }), top: scallop(curlyTop(60, 28, 28, 18.5, fringe), (i) => (i < 9 ? 3.2 : 2.6)),
        lines: [hiLine("M42 19 Q47 14 53 14.4"), hiLine("M64 13.6 Q70 13.6 75 17"), line("M60 27.6 C59 22 60 17 63 13.6", 0.8)] };
    }
    case "braids": {
      const braid = (side) => {
        let s = "";
        for (let i = 0; i < 7; i++) {
          const x = side < 0 ? 32.6 - i * 0.6 : 87.4 + i * 0.6, y = 46 + i * 5.2, t = (i % 2 ? 1 : -1) * 18 * side;
          s += `<g transform="rotate(${t} ${f1(x)} ${f1(y)})">` +
            rim(`M${f1(x)} ${y - 4} C${f1(x + 4.4)} ${y - 3.4} ${f1(x + 4)} ${y + 3.4} ${f1(x)} ${y + 4} C${f1(x - 4)} ${y + 3.4} ${f1(x - 4.4)} ${y - 3.4} ${f1(x)} ${y - 4}Z`, c, { dx: -1.2, dy: -1, w: 1 }) + "</g>";
        }
        const x = side < 0 ? 28.6 : 91.4;
        return s + inkd(`M${x - 2.6} 82 L${x + 2.6} 82 L${x + 3} 85.4 L${x - 3} 85.4Z`, h.band, 0.9) +
          rim(`M${x - 2.4} 85.4 L${x + 2.4} 85.4 L${x + 3.4} 91 Q${x} 92.4 ${x - 3.4} 91Z`, c, { dx: -0.6, dy: -0.6, w: 1 });
      };
      return { back: part(SHORTER_BACK, c.lo) + braid(-1) + braid(1),
        top: "M33.6 41 C31.6 24 42 12 60 12 C78 12 88.4 24 86.4 41 C83 31 72 25.6 62 25 L60 28 L58 25 C48 25.6 37 31 33.6 41Z",
        lines: [line("M60 28 L60 12.6", 0.8), hiLine("M41 25 C45 18 51 14.6 56 14"), hiLine("M64 14 C70 15 75 18 78 22", 1.3)],
        crown: line("M34.6 27.6 C41 13.4 79 13.4 85.4 27.6", 5.6) + line("M34.6 27.6 C41 13.4 79 13.4 85.4 27.6", 3.6, h.band) + line("M42 19.6 C48 15.6 54 14.6 58 14.6", 1, "#FFFFFF", ' opacity=".7"') };
    }
    case "pigtails": {
      const puff = (x) => rim(cloud(x, 30, 10.4, 11, 10, 2), c) + `<circle cx="${x < 60 ? x + 8.6 : x - 8.6}" cy="31" r="2.6" fill="#F2C94C" stroke="${INK}" stroke-width=".9"/>`;
      return { back: puff(23) + puff(97) + part(SHORTER_BACK, c.lo),
        top: "M33.6 40 C31.6 24 42 12 60 12 C78 12 88.4 24 86.4 40 C84 33 79 29 72 27 C66 30.6 56 29.4 49 27 C42 29 37 33 33.6 40Z",
        lines: [line("M72 27 C70 21 66 16 60 13", 0.8), hiLine("M40 24 C44 18 50 14.6 56 14"), hiLine("M66 14.4 C71 15.4 75 18 77.6 21.4", 1.3)] };
    }
    case "spiky": {
      const top = "M33.5 40 L31 30 L35.6 28.4 L32.6 18 L41 20.6 L41.6 9 L49 15 L53.6 3.4 L58.6 12.6 L65 2.6 L68.4 12.4 L77.4 6.6 L76.6 16.6 L87.6 14.6 L84.4 23.6 L90 28.6 L86.6 30.4 L87 40 C84 32 80 29 76 28 L72 32 L67 27.6 L60 33 L54 28 L47 32.6 L43 28.6 C38 31 35 35 33.5 40Z";
      return { back: part(SHORTER_BACK, c.lo), top,
        lines: [line("M49 15 L52 26 M58.6 12.6 L59.6 24 M68.4 12.4 L67 23 M41.6 20 L45 27", 0.8), hiLine("M45 14 L50 10 M57 9 L63 6.6 M70 10 L75 9", 1.4)] };
    }
    case "bald": {
      const tuft = "M30.2 47 C27.6 40 29.6 31.6 35.2 28.6 C36.4 31.6 36.6 33.6 36 36 C35 39.4 35 43.6 36.4 48.4 C34 49.6 31.6 49.4 30.2 47Z";
      return { back: rim(tuft, c, { dx: 1, dy: -1 }) + rim(mx(tuft), c, { dx: -1, dy: -1 }), top: null };
    }
    default:
      return { back: "", top: null };
  }
}

// ---------- headwear, glasses, masks ----------
function hat(kind, color, look) {
  const c = tones(color ?? "#888888");
  switch (kind) {
    case "bucket":
      return rim("M37 29 C36 13 46 7 60 7 C74 7 84 13 83 29Z", c, { lines: [line("M38 24.6 C50 22 70 22 82 24.6", 1.2, c.lo)] }) +
        rim("M25 31 C25 25 40 22.6 60 22.6 C80 22.6 95 25 95 31 C95 35.6 80 34.4 60 34.4 C40 34.4 25 35.6 25 31Z", c, { dx: -2, dy: -1.6 }) +
        inkd("M55.4 11.6 H64.6 V15.6 Q64.6 19.4 60 21 Q55.4 19.4 55.4 15.6Z", look.trim, 0.9) + line("M57.6 15.6 L59.4 17.4 L62.6 13.8", 1.1, c.lo);
    case "cap":
      return rim("M33 31 C32 12 44 6 60 6 C76 6 88 12 87 31 C78 27 42 27 33 31Z", c, { lines: [line("M60 6.4 L60 27.6", 0.8, c.lo), line("M44 10 C40 16 38 22 37.6 28.6", 1.6, c.hi)] }) +
        line("M33.6 30.4 C44 26.6 76 26.6 86.4 30.4", 4.2) + line("M33.6 30.4 C44 26.6 76 26.6 86.4 30.4", 2.4, "#1E1A24") +
        rim("M70 28.4 C82 23.6 100 24.6 105 31 C99 34.4 84 33.4 72 31.4Z", c, { dx: -1, dy: -1.4 }) + `<circle cx="60" cy="6.6" r="1.6" fill="${c.lo}" stroke="${INK}" stroke-width=".8"/>`;
    case "propeller": {
      const dome = "M34 30.6 C33 12 45 7 60 7 C75 7 87 12 86 30.6 C76 27 44 27 34 30.6Z";
      const g = (col) => grad([[0, lighter(col, 0.3)], [1, col]], { x2: 0.4, y2: 1 });
      return P(dome, "#000") + clip(dome, P("M20 0 L49 0 L49 40 L20 40Z", g("#E5484D")) + P("M49 0 L71 0 L71 40 L49 40Z", g("#F2C94C")) + P("M71 0 L100 0 L100 40 L71 40Z", g("#3186FF")) +
        P("M74 6 C84 12 88 20 87 31 L100 31 L100 0Z", "#00000030") + line("M40 12 C37 17 36 22 35.6 27", 1.6, "#FFFFFF", ' opacity=".55"')) + P(dome, "none", ` stroke="${INK}" stroke-width="1.3"`) +
        line("M49 8.4 C47.4 15 47 22 47.6 28.4 M71 8.4 C72.6 15 73 22 72.4 28.4", 0.9) +
        line("M34.4 30 C46 27 74 27 85.6 30", 3.6) + line("M34.4 30 C46 27 74 27 85.6 30", 1.8, "#1E1A24") +
        inkd("M58.8 -0.6 H61.2 V7.4 H58.8Z", "#C9CED8", 0.8) + inkd("M49 -1 C49 -3.4 71 -3.4 71 -1 C71 1.4 49 1.4 49 -1Z", "#F2C94C", 1) +
        line("M51 -1.8 C55 -2.6 58 -2.6 59 -2.2", 0.9, "#FFFFFF") + `<circle cx="60" cy="-1" r="1.8" fill="#E5484D" stroke="${INK}" stroke-width=".8"/>`;
    }
    case "cowl": {
      const out = "M27.4 52 C23 30 33 7.6 60 7 C87 7.6 97 30 92.6 52 C90.6 64 84 71 75 73 L45 73 C36 71 29.4 64 27.4 52Z";
      const hole = "M60 27.6 C73 27.6 81.6 35 81.6 45.6 C81.6 56.6 72.6 64 60 64 C47.4 64 38.4 56.6 38.4 45.6 C38.4 35 47 27.6 60 27.6Z";
      const fin = (s) => { const d = "M39 15.4 L31.6 -1.6 L46.6 10.6Z"; return rim(s < 0 ? d : mx(d), c, { dx: -1, dy: -1, w: 1.1 }); };
      return fin(-1) + fin(1) + rim(`${out} ${hole}`, c, { rule: "evenodd", lines: [line("M38 18 C33 26 31 36 31.6 46", 1.8, c.hi, ' opacity=".8"'), line("M84 56 C82 64 78 68 72 70.4", 1, c.lo)] }) +
        inkd("M57.6 11.6 L64.6 11.6 L61.4 16.4 L65.4 16.4 L55.6 25.4 L58.6 18.6 L54.6 18.6Z", "#F2C94C", 0.9);
    }
    case "crown": {
      const d = "M38.6 23 L35.4 5.4 L46.4 14 L52.6 1.4 L60 11.6 L67.4 1.4 L73.6 14 L84.6 5.4 L81.4 23 C70 20.6 50 20.6 38.6 23Z";
      return part(d, grad([[0, "#FFE9A0"], [0.5, "#F2C94C"], [1, "#B8922A"]], { x2: 0.3, y2: 1 }), { shade: [["M72 0 L90 0 L84 24 L72 22Z", "#B8922A"]], lines: [line("M40 17.6 C52 15.6 68 15.6 80 17.6", 1, "#B8922A")] }) +
        [[35.4, 5.4], [52.6, 1.4], [67.4, 1.4], [84.6, 5.4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.9" fill="#FFF3C4" stroke="${INK}" stroke-width=".8"/>`).join("") +
        `<circle cx="60" cy="18.4" r="2.6" fill="#CF1F3D" stroke="${INK}" stroke-width=".8"/><circle cx="47" cy="19.2" r="1.7" fill="#3186FF" stroke="${INK}" stroke-width=".7"/>` +
        `<circle cx="73" cy="19.2" r="1.7" fill="#2BAE66" stroke="${INK}" stroke-width=".7"/><circle cx="59.2" cy="17.4" r=".8" fill="#FFFFFF"/>`;
    }
    default:
      return "";
  }
}
// The space helmet: a glass bubble over everything, its collar on the shoulders and an antenna.
const helmet = () => line("M60 3 L60 -5", 1.8) + `<circle cx="60" cy="-6.4" r="2.6" fill="#E5484D" stroke="${INK}" stroke-width="1"/><circle cx="59.2" cy="-7.2" r=".8" fill="#FFFFFF"/>` +
  `<circle cx="60" cy="38" r="35" fill="${grad([[0, "#FFFFFF"], [0.7, "#BFE3FF"], [1, "#7FB8E6"]], { radial: true, cx: 0.4, cy: 0.3, r: 0.75 })}" fill-opacity=".22" stroke="${INK}" stroke-width="1.5"/>` +
  line("M33 22 C38 12 48 6.4 58 5.6", 3, "#FFFFFF", ' opacity=".75"') + line("M86.6 50 C85 56 81.6 61 77 64.6", 1.8, "#FFFFFF", ' opacity=".5"') +
  `<circle cx="38" cy="28" r="1.6" fill="#FFFFFF" opacity=".85"/>`;

function glasses({ kind, color }) {
  const glare = (cx) => line(`M${cx - 3.6} 37.6 L${cx - 1.4} 35.6`, 1, "#FFFFFF", ' opacity=".8"');
  if (kind === "square") {
    const lens = (cx) => `<rect x="${cx - 7.6}" y="34.4" width="15.2" height="13" rx="2.6" fill="#FFFFFF" fill-opacity=".14" stroke="${color}" stroke-width="2.6"/>`;
    return lens(50) + lens(70) + line("M57.6 39.6 Q60 38.4 62.4 39.6", 2.2, color) + line("M42.4 38.6 L35 37.4 M77.6 38.6 L85 37.4", 2, color) + glare(50) + glare(70);
  }
  const lens = (cx) => `<circle cx="${cx}" cy="41" r="7.4" fill="#FFFFFF" fill-opacity=".14" stroke="${color}" stroke-width="1.8"/>`;
  return lens(50) + lens(70) + line("M57.4 39.8 Q60 38.2 62.6 39.8", 1.6, color) + line("M42.6 39.4 L35 38 M77.4 39.4 L85 38", 1.5, color) + glare(50) + glare(70);
}
const goggles = () => line("M30 41 L90 41", 6.4) + line("M30 41 L90 41", 4.4, "#5A3A22") +
  [50, 70].map((cx) => `<circle cx="${cx}" cy="41" r="8" fill="${grad([[0, "#D8F4FF"], [1, "#5FB4E6"]], { radial: true, cx: 0.4, cy: 0.35, r: 0.8 })}" fill-opacity=".55" stroke="${INK}" stroke-width="1.2"/>` +
    `<circle cx="${cx}" cy="41" r="8" fill="none" stroke="#B87333" stroke-width="2.6"/><circle cx="${cx}" cy="41" r="9.4" fill="none" stroke="${INK}" stroke-width=".9"/>` +
    line(`M${cx - 4.4} 37.4 L${cx - 1.6} 35`, 1.3, "#FFFFFF", ' opacity=".9"')).join("") + inkd("M57.6 39.2 H62.4 V42.8 H57.6Z", "#B87333", 0.8);
const headset = (color) => line("M29.6 44 C26 12 94 12 90.4 44", 4.6) + line("M29.6 44 C26 12 94 12 90.4 44", 2.8, color) +
  [30, 90].map((x) => rim(`M${x - 4.6} 44 C${x - 4.6} 36.6 ${x + 4.6} 36.6 ${x + 4.6} 44 C${x + 4.6} 51.4 ${x - 4.6} 51.4 ${x - 4.6} 44Z`, tones(color), { dx: -1, dy: -1 })).join("") +
  line("M31 50 C33 57 40 59.6 48 58.6", 2.6) + line("M31 50 C33 57 40 59.6 48 58.6", 1.2, "#5A5A66") + `<ellipse cx="49" cy="58.4" rx="2.4" ry="1.8" fill="#2A2A35" stroke="${INK}" stroke-width=".8"/>`;
// The domino mask: drawn under the eyes, which sit in its holes.
function mask(color) {
  const c = tones(color);
  const d = "M36.4 40.6 C36 33.4 44 31.2 50 32.8 C54 33.8 57 35.4 60 35.4 C63 35.4 66 33.8 70 32.8 C76 31.2 84 33.4 83.6 40.6 C83.2 47.6 76.6 50.2 70 48.6 C65.6 47.6 62.6 44.6 60 44.6 C57.4 44.6 54.4 47.6 50 48.6 C43.4 50.2 36.8 47.6 36.4 40.6Z";
  return rim(d, c, { dx: -1.4, dy: -1.2, w: 1.1, lines: [line("M40 36 C43 33.6 47 33.2 50 33.8", 1.2, "#FFFFFF", ' opacity=".55"')] });
}

function head(look, { eyes, brows: [bi, bo], mouth, blush = 0.3, tilt = 0 }) {
  const s = skinTones(look.skin), hs = hairStyle(look.hair), hc = tones(look.hair.color);
  const face = look.chubby ? FACE_CHUBBY : FACE;
  const skinG = grad([[0, s.hi], [0.55, s.skin], [1, s.mid]], { radial: true, cx: 0.38, cy: 0.32, r: 0.75 });
  let out = hs.back;
  out += ear(-1, s) + ear(1, s);
  const fringeShadow = hs.top ? [[hs.top, s.sh, ` transform="translate(0 2.6)"`]] : [];
  out += P(face, skinG) + clip(face, P("M74 17 C85 23 88.5 34 87 46 C85.5 57 77 63.5 64 64.5 C76 58 81.5 50 81.5 40 C81.5 30 78.5 23 74 17Z", s.sh) +
    fringeShadow.map(([d, c, t]) => P(d, c, t)).join("") +
    `<ellipse cx="44" cy="37" rx="4.4" ry="2.4" fill="#FFFFFF" opacity=".35" transform="rotate(-25 44 37)"/>` +
    (look.hair.style === "bald" ? `<ellipse cx="50" cy="22" rx="7" ry="3" fill="#FFFFFF" opacity=".4" transform="rotate(-18 50 22)"/>` : "")) +
    P(face, "none", ` stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"`);
  out += `<ellipse cx="44.5" cy="47.6" rx="3.8" ry="2.1" fill="#F26D78" opacity="${blush}"/><ellipse cx="75.5" cy="47.6" rx="3.8" ry="2.1" fill="#F26D78" opacity="${blush}"/>`;
  if (look.freckles) out += [[41, 46], [44, 48.4], [47, 46.4], [73, 46.4], [76, 48.4], [79, 46]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".75" fill="${s.lo}"/>`).join("");
  if (look.beard) {
    const b = tones(look.beard);
    out += part(BEARD, grad([[0, b.base], [0.7, b.base], [1, b.lo]], { x2: 0, y2: 1 }), {
      shade: [["M69 54 C80 52.6 85 47.4 86.8 43 C87.6 58 79 71 60 74.8 C70 69 74 62 69 54Z", b.lo], ["M33 62 C42 72 52 75 60 75 C68 75 78 72 87 62 L87 80 L33 80Z", b.lo]],
      lines: [line("M39.6 54 C41.6 60 44.6 64.4 49 67.4", 0.8), line("M80.4 54 C78.4 60 75.4 64.4 71 67.4", 0.8),
        line("M53.6 64.6 C54.6 68.6 56.6 71.4 58.6 73.4", 0.8), line("M66.4 64.6 C65.4 68.6 63.4 71.4 61.4 73.4", 0.8),
        line("M43.4 54.6 C45.4 58.6 47.6 61.6 50.6 63.6", 1.4, b.hi), line("M36.6 46 C37 50 38 53 39.6 55.6", 1.2, b.hi)],
    });
  }
  // nose
  out += `<ellipse cx="60.3" cy="49.4" rx="2.8" ry="1.5" fill="${s.lo}" opacity=".55"/>` + line("M57.4 48.9 Q60 51.2 62.8 48.9", 0.95) +
    `<circle cx="59.2" cy="46.9" r=".8" fill="#FFFFFF" opacity=".7"/>`;
  const dy = look.mouth ?? -3;
  out += dy ? `<g transform="translate(0 ${dy})">${MOUTH[mouth]}</g>` : MOUTH[mouth];
  if (look.beard) out += part(STACHE, darker(look.beard, 0.25), { light: [line("M49.6 52.4 Q54 50.6 57.8 52", 1, lighter(look.beard, 0.3))], w: 1.1 });
  if (look.stache) out += rim(BIG_STACHE, tones(look.stache), { dx: -1, dy: -1, w: 1.1, lines: [line("M48 52.4 Q53 50.4 57.6 51.8", 1, "#FFFFFF")] });
  if (look.mask) out += mask(look.mask);
  const iris = look.iris, sk = s;
  if (eyes.kind === "open") out += eye(50, 41, { ...eyes, side: -1, iris, skin: sk }) + eye(70, 41, { ...eyes, side: 1, iris, skin: sk });
  else if (eyes.kind === "shut") out += eyeShut(50, 41, -1) + eyeShut(70, 41, 1);
  else if (eyes.kind === "happy") out += eyeHappy(50, 41) + eyeHappy(70, 41);
  if (look.goggles) out += goggles();
  if (look.glasses) out += glasses(look.glasses);
  if (hs.top) out += rim(hs.top, hc, { lines: hs.lines ?? [] });
  if (hs.crown) out += hs.crown;
  const browColor = darker(look.hair.color, 0.3);
  if (look.hat === "cowl") out += hat("cowl", look.hatColor, look);
  out += brow(-1, bi, bo, browColor) + brow(1, bi, bo, browColor);
  if (look.hat && look.hat !== "cowl" && look.hat !== "helmet") out += hat(look.hat, look.hatColor, look);
  if (look.headset) out += headset(look.headset);
  if (look.hat === "helmet") out += helmet();
  return tilt ? `<g transform="rotate(${tilt} 60 58)">${out}</g>` : out;
}

// ---------- torso ----------
const CHEST = "M35.5 90 L37.5 69 C38.5 60.5 47 56.5 60 56.5 C73 56.5 81.5 60.5 82.5 69 L84.5 90Z";
const PAULDRON = "M28.6 67.6 C27.6 59 34.4 54.8 42 55.8 C47.2 56.6 49.8 60 48.8 63.6 C47.4 67.6 41.2 70.2 35 70.6 C31.4 70.9 28.8 70 28.6 67.6Z";
function pauldron(side, look) {
  const g = tones(look.glove);
  const steelG = grad([[0, lighter(look.glove, 0.7)], [0.45, look.glove], [1, darker(look.glove, 0.35)]], { x1: 0, y1: 0, x2: 0.6, y2: 1 });
  let s = part(PAULDRON, steelG, { shade: [["M28 68 C34 70 42 68.6 49.4 62 L50 72 L27 72Z", g.lo]],
    lines: [line("M31 64.4 C33.6 60.4 39 58.6 45.6 59.6", 0.9, g.lo), line("M30.4 67.6 C33.6 64.6 39 63.4 46 63.8", 0.8, g.lo), line("M33 60 C35.6 57.8 39.4 57 42.6 57.4", 1.4, "#FFFFFF", ' opacity=".8"')] }) +
    `<circle cx="34.4" cy="66.6" r=".75" fill="${look.trim}" stroke="${INK}" stroke-width=".4"/><circle cx="43.6" cy="65" r=".75" fill="${look.trim}" stroke="${INK}" stroke-width=".4"/>`;
  if (side > 0) s = s.replace(/(d|cx)="([^"]*)"/g, (all, k, v) => (k === "d" ? `d="${mx(v)}"` : `cx="${f1(120 - Number(v))}"`));
  const cx = side < 0 ? 39.5 : 80.5;
  return `<g transform="translate(${cx} 64) scale(.84) translate(${-cx} -64)">${s}</g>`;
}

const GLYPHS = {
  atom: (c) => [0, 60, 120].map((a) => `<ellipse cx="0" cy="0" rx="5.2" ry="1.9" fill="none" stroke="${c}" stroke-width="1.1" transform="rotate(${a})"/>`).join("") + `<circle r="1.3" fill="${c}"/>`,
  grid: (c) => `<rect x="-4.3" y="-4.3" width="8.6" height="8.6" fill="none" stroke="${c}" stroke-width="1.3"/><path d="M-1.4 -4.3 V4.3 M1.4 -4.3 V4.3 M-4.3 -1.4 H4.3 M-4.3 1.4 H4.3" stroke="${c}" stroke-width=".9"/>`,
  ring: (c) => `<circle r="3.6" fill="none" stroke="${c}" stroke-width="2"/>`,
  prompt: (c) => `<path d="M-4 -3 L-1 0 L-4 3 M0.5 3.4 H4.5" stroke="${c}" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  server: (c) => [-4.4, -1.2, 2].map((y) => `<rect x="-4.5" y="${y}" width="9" height="2.5" rx=".6" fill="${c}" stroke="${INK}" stroke-width=".35"/>`).join(""),
  heart: (c) => `<path d="M0 4.6 C-6 0.4 -4.2 -5 0 -2 C4.2 -5 6 0.4 0 4.6Z" fill="${c}"/>`,
  check: (c) => `<path d="M-4 0 L-1 3 L4.4 -3.4" stroke="${c}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  planet: (c) => `<circle r="3" fill="${c}"/><ellipse rx="5.6" ry="1.6" fill="none" stroke="${c}" stroke-width="1" transform="rotate(-20)"/>`,
  infinity: (c) => `<path d="M0 0 C-2 -3 -5.4 -3 -5.4 0 C-5.4 3 -2 3 0 0 C2 -3 5.4 -3 5.4 0 C5.4 3 2 3 0 0Z" fill="none" stroke="${c}" stroke-width="1.6"/>`,
  d20: (c) => `<path d="M0 -5 L4.3 -2.5 L4.3 2.5 L0 5 L-4.3 2.5 L-4.3 -2.5Z" fill="none" stroke="${c}" stroke-width="1.1"/><path d="M0 -2.6 L2.4 1.6 L-2.4 1.6Z" fill="${c}"/>`,
  rocket: (c) => `<path d="M0 -5 C2.6 -3 2.6 1 1.8 3 L-1.8 3 C-2.6 1 -2.6 -3 0 -5Z" fill="${c}"/><path d="M-1.8 0.6 L-3.6 4 L-1.6 3Z M1.8 0.6 L3.6 4 L1.6 3Z" fill="${c}"/><path d="M-1 3.2 L0 5.6 L1 3.2Z" fill="#F2A33A"/>`,
  star: (c) => `<path d="${star(0, 0, 5.2, 2.2, 5)}" fill="${c}"/>`,
  stopwatch: (c) => `<circle cx="0" cy="1" r="3.9" fill="none" stroke="${c}" stroke-width="1.4"/><path d="M0 1 V-1.4 M0 1 L1.8 2" stroke="${c}" stroke-width="1.1" stroke-linecap="round"/><rect x="-1" y="-5.4" width="2" height="1.6" fill="${c}"/>`,
  robot: (c) => `<rect x="-4" y="-2.6" width="8" height="6.4" rx="1.2" fill="${c}"/><circle cx="-1.6" cy="0.4" r=".95" fill="#F2C94C"/><circle cx="1.6" cy="0.4" r=".95" fill="#F2C94C"/><path d="M0 -2.6 V-4.4" stroke="${c}" stroke-width="1"/><circle cy="-4.8" r=".8" fill="${c}"/>`,
  bars: (c) => [[-4.5, 4], [-1.2, 7], [2.1, 9.4]].map(([x, h]) => `<rect x="${x}" y="${4.6 - h}" width="2.4" height="${h}" fill="${c}"/>`).join(""),
  sigma: (c) => `<path d="M3.6 -4.4 H-3.4 L0.6 0 L-3.4 4.4 H3.6" stroke="${c}" stroke-width="1.6" fill="none" stroke-linejoin="round"/>`,
  flask: (c) => `<path d="M-1 -4.6 V-1 L-4 4 H4 L1 -1 V-4.6Z" fill="${c}"/><path d="M-2 -4.6 H2" stroke="${c}" stroke-width="1.2"/>`,
  gear: (c) => `<g fill="${c}">${[0, 45, 90, 135].map((a) => `<rect x="-0.9" y="-5" width="1.8" height="10" transform="rotate(${a})"/>`).join("")}<circle r="3.4"/></g><circle r="1.3" fill="#3A3A44"/>`,
  pi: (c) => `<path d="M-4 -3 H4 M-1.8 -3 L-2.4 4 M2 -3 V4" stroke="${c}" stroke-width="1.7" fill="none" stroke-linecap="round"/>`,
  wave: (c) => `<path d="M-5 0 H-3.6 L-2.4 -3.6 L-0.8 3.6 L0.6 -2.2 L1.9 2 L3 0 H5" stroke="${c}" stroke-width="1.3" fill="none" stroke-linejoin="round" stroke-linecap="round"/>`,
  bolt: (c) => `<path d="M-1.4 -5 L3 -5 L0.6 -1 L3.6 -1 L-2.6 5.6 L-0.6 0.6 L-3 0.6Z" fill="${c}"/>`,
  crown: (c) => `<path d="M-5 3 V-3 L-2.5 0 L0 -4.6 L2.5 0 L5 -3 V3Z" fill="${c}"/>`,
};
const BADGE = {
  circle: "M60 66.6 a8 8 0 1 0 0.01 0Z",
  diamond: "M60 66.4 L68 74.4 L60 82.4 L52 74.4Z",
  shield: "M52.2 67 H67.8 V74.4 Q67.8 81 60 83.6 Q52.2 81 52.2 74.4Z",
  hex: "M60 66.4 L67.2 70.5 V78.3 L60 82.4 L52.8 78.3 V70.5Z",
};
function badge({ shape, bg, glyph, fg }) {
  return inkd(BADGE[shape], grad([[0, lighter(bg, 0.35)], [1, darker(bg, 0.12)]]), 1.1) +
    `<g transform="translate(60 74.6)">${GLYPHS[glyph](fg)}</g>` + line("M55.4 69.6 L58 67.6", 0.9, "#FFFFFF", ' opacity=".8"');
}
function torso(look) {
  const c = tones(look.suit), lo = darker(look.suit, 0.42);
  const g = grad([[0, lighter(look.suit, 0.3)], [0.4, look.suit], [1, lo]], { x1: 0.1, y1: 0, x2: 0.9, y2: 1 });
  let s = part(CHEST, g, {
    shade: [["M69.6 57.4 C78 59 82 63 82.6 69 L84.6 90 L73.6 90 C76 78 75 66 69.6 57.4Z", lo]],
    lines: [line("M43.6 70.4 C49.6 74.6 55.6 74.6 59.4 72.4", 0.9, lo), line("M76.4 70.4 C70.4 74.6 64.4 74.6 60.6 72.4", 0.9, lo),
      line("M60 64 L60 90", 0.8, lo), line("M42.6 61 C40.4 65 39.6 71 39.2 79", 1.8, c.hi, ' opacity=".9"'), line("M46 82 Q60 85 74 82", 0.8, lo)],
  });
  s += line("M43.6 59.2 C50 64.6 70 64.6 76.4 59.2", 4.2) + line("M43.6 59.2 C50 64.6 70 64.6 76.4 59.2", 2.4, look.trim) + line("M47 60.6 C52 63 56 63.4 59 63.4", 0.8, lighter(look.trim, 0.6));
  s += inkd("M36.2 84.2 L83.8 84.2 L84.3 89 L35.7 89Z", darker(look.suit, 0.6), 1) + inkd("M56.6 83.4 L63.4 83.4 L63.4 89.6 L56.6 89.6Z", look.trim, 0.9);
  s += badge(look.badge);
  return look.armor ? s + pauldron(-1, look) + pauldron(1, look) : s;
}

// ---------- arms ----------
// pts: shoulder, [elbow], hand. The sleeve is the suit; the forearm from the cuff down is the glove (Bruno: a steel
// gauntlet over a dark undersuit), the fist the glove or the bare hand.
function arm(pts, look, { mug: holding = null } = {}) {
  if (pts.length === 2) {
    const [[x0, y0], [x1, y1]] = pts, out = x0 < 60 ? -1 : 1, len = Math.hypot(x1 - x0, y1 - y0);
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len, k = out * Math.sign(nx || 1) * 1.6;
    pts = [[x0, y0], [f1((x0 + x1) / 2 + nx * k), f1((y0 + y1) / 2 + ny * k)], [x1, y1]];
  }
  const [s, e, h] = pts, side = s[0] < 60 ? -1 : 1;
  const at = (t) => [f1(e[0] + (h[0] - e[0]) * t), f1(e[1] + (h[1] - e[1]) * t)];
  const len = Math.hypot(h[0] - e[0], h[1] - e[1]) || 1, ux = (h[0] - e[0]) / len, uy = (h[1] - e[1]) / len;
  const upper = look.armor ? "#5A1A22" : look.suit, fore = look.armor ? look.glove : look.suit;
  const glove = look.glove ?? look.skin, fistColor = look.armor ? look.skin : glove;
  const [c0, c1] = [at(look.armor ? 0.62 : 0.5), at(look.armor ? 0.86 : 0.66)], cuff = `M${c0[0]} ${c0[1]} L${c1[0]} ${c1[1]}`;
  let out = (holding ?? "") +
    line(`M${s[0]} ${s[1]} L${e[0]} ${e[1]} L${h[0]} ${h[1]}`, 9.6) + `<circle cx="${h[0]}" cy="${h[1]}" r="5.6" fill="${INK}"/>` +
    line(`M${s[0]} ${s[1]} L${e[0]} ${e[1]}`, 7, upper) + line(`M${e[0]} ${e[1]} L${h[0]} ${h[1]}`, 7.6, fore);
  if (!look.armor) out += line(`M${c0[0]} ${c0[1]} L${h[0]} ${h[1]}`, 7.6, glove);
  out += line(`M${f1(e[0] - uy * 1.6)} ${f1(e[1] + ux * 1.6)} L${f1(c0[0] - uy * 1.6)} ${f1(c0[1] + ux * 1.6)}`, 1.6, darker(fore, 0.3)) +
    line(`M${f1(e[0] + uy * 1.9)} ${f1(e[1] - ux * 1.9)} L${f1(c0[0] + uy * 1.9)} ${f1(c0[1] - ux * 1.9)}`, 1.3, "#FFFFFF", ' opacity=".6"') +
    line(cuff, 9.4) + line(cuff, 7.6, look.armor ? look.trim : glove) + line(cuff, 1.2, look.armor ? "#FFF3C4" : lighter(glove, 0.5), ' opacity=".7"');
  const fist = `M${h[0] - 4.7} ${h[1]} a4.7 4.7 0 1 0 9.4 0 a4.7 4.7 0 1 0 -9.4 0Z`;
  out += part(fist, grad([[0, lighter(fistColor, 0.45)], [0.6, fistColor], [1, darker(fistColor, 0.12)]], { radial: true, cx: 0.35, cy: 0.3, r: 0.8 }),
    { shade: [[`M${h[0] - 6} ${h[1] + 1.2} Q${h[0]} ${h[1] + 6.4} ${h[0] + 6} ${h[1] + 1.2} L${h[0] + 6} ${h[1] + 7} L${h[0] - 6} ${h[1] + 7}Z`, darker(fistColor, 0.15)]], w: 1.1 });
  for (const t of [-1.6, 1.6]) {
    const px = -uy * t, py = ux * t;
    out += line(`M${f1(h[0] + px + ux * 1.2)} ${f1(h[1] + py + uy * 1.2)} L${f1(h[0] + px + ux * 3.8)} ${f1(h[1] + py + uy * 3.8)}`, 0.7, darker(fistColor, 0.3));
  }
  return out + (look.armor ? pauldron(side, look) : "");
}
// A mug held at (x, y) (its body's top-left), tilted; a band in the hero's suit color.
const mug = (look, x, y, tilt = 0) => `<g transform="rotate(${tilt} ${x + 6} ${y + 7})">` +
  line(`M${x + 12} ${y + 3.5} Q${x + 17.5} ${y + 4} ${x + 17} ${y + 8} Q${x + 16.5} ${y + 12} ${x + 12} ${y + 11}`, 4.4) +
  line(`M${x + 12} ${y + 3.5} Q${x + 17.5} ${y + 4} ${x + 17} ${y + 8} Q${x + 16.5} ${y + 12} ${x + 12} ${y + 11}`, 2.2, "#F4ECE2") +
  part(`M${x} ${y + 1} Q${x} ${y} ${x + 1} ${y} L${x + 11} ${y} Q${x + 12} ${y} ${x + 12} ${y + 1} L${x + 12} ${y + 13} Q${x + 12} ${y + 14} ${x + 11} ${y + 14} L${x + 1} ${y + 14} Q${x} ${y + 14} ${x} ${y + 13}Z`, "#F4ECE2",
    { shade: [[`M${x + 8.5} ${y} L${x + 13} ${y} L${x + 13} ${y + 15} L${x + 8.5} ${y + 15}Z`, "#D6CBBE"], [`M${x - 1} ${y + 4} L${x + 13} ${y + 4} L${x + 13} ${y + 7.4} L${x - 1} ${y + 7.4}Z`, look.suit]],
      lines: [line(`M${x + 2.2} ${y + 9} L${x + 2.2} ${y + 12}`, 1, "#FFFFFF")], w: 1.1 }) +
  `<ellipse cx="${x + 6}" cy="${y + 0.9}" rx="5.2" ry="1.1" fill="#4A2A18" stroke="${INK}" stroke-width=".6"/></g>`;

// ---------- cape (behind) ----------
function cape(look, frame) {
  const s = { a: 0, b: 1.8, c: -1.4 }[frame] ?? 0;
  const hi = lighter(look.cape, 0.18), lo = darker(look.cape, 0.35), edge = lighter(look.cape, 0.35);
  const capeG = grad([[0, hi], [0.5, look.cape], [1, lo]], { x1: 0, y1: 0, x2: 0, y2: 1 });
  if (frame.startsWith("up")) {
    const w = frame === "up-a" ? 0 : 3;
    const out = `M46 57 Q26 ${50 - w} ${10 - w} ${38 - w} Q${16 - w} 56 ${6 - w} ${68 + w} Q20 ${66 + w} 27 82 L93 82 Q100 ${66 + w} ${114 + w} ${68 + w} Q${104 + w} 56 ${110 + w} ${38 - w} Q94 ${50 - w} 74 57Z`;
    return part(out, capeG, { shade: [[`M${6 - w} ${68 + w} Q20 ${66 + w} 27 82 L20 90 L0 90Z`, look.lining], [`M${114 + w} ${68 + w} Q100 ${66 + w} 93 82 L100 90 L120 90Z`, look.lining]],
      lines: [line(`M30 60 Q22 66 ${16 - w} ${64 + w}`, 0.9), line(`M90 60 Q98 66 ${104 + w} ${64 + w}`, 0.9),
        line(`M24 49 Q18 46 ${12 - w} ${41 - w}`, 1.6, edge, ' opacity=".8"'), line(`M96 49 Q102 46 ${108 + w} ${41 - w}`, 1.6, edge, ' opacity=".8"')] });
  }
  const body = `M44 58 Q${32 - s} 61 ${28 - s} 71 Q${26 - s * 1.5} 81 ${23.5 - s * 2} 93 L${96.5 + s * 2} 93 Q${94 + s * 1.5} 81 ${92 + s} 71 Q${88 + s} 61 76 58Z`;
  return part(body, capeG, {
    shade: [[`M${23.5 - s * 2} 93 Q${26 - s * 1.5} 81 ${28 - s} 71 L${32 - s} 71 Q${30 - s * 1.2} 82 ${29 - s * 1.6} 93Z`, look.lining],
      [`M${96.5 + s * 2} 93 Q${94 + s * 1.5} 81 ${92 + s} 71 L${88 + s} 71 Q${90 + s * 1.2} 82 ${91 + s * 1.6} 93Z`, look.lining]],
    lines: [line(`M${33 - s} 74 Q${31 - s} 83 ${30 - s * 1.8} 92`, 0.9), line(`M${87 + s} 74 Q${89 + s} 83 ${90 + s * 1.8} 92`, 0.9),
      line(`M${30 - s} 66 Q${28 - s} 72 ${27 - s * 1.2} 78`, 1.5, edge, ' opacity=".75"')],
  });
}

// ---------- every layer of one hero ----------
const WORK = { eyes: { kind: "open", look: [0, 1.3], lid: 0.2 }, brows: [37, 30.6], mouth: "firm", blush: 0.18 };
const ASK = { eyes: { kind: "open", look: [1.2, -0.4], lid: 0 }, brows: [29.6, 32.4], mouth: "o", blush: 0.3 };
const REST = { eyes: { kind: "open", look: [-0.8, 0.5], lid: 0.42 }, brows: [33, 32.2], mouth: "smile", blush: 0.32 };
const shut = (h) => ({ ...h, eyes: { kind: "shut" } });
const ARMS = {
  "arm-cheer-l": [[41, 64], [25, 28]], "arm-cheer-r": [[79, 64], [95, 28]], "arm-rest-l": [[42, 66], [43, 82]],
  "arm-wave": [[79, 64], [93, 32]], "arm-work-l": [[42, 66], [39, 79]], "arm-work-r": [[78, 66], [81, 79]],
};

/** Every layer of hero `id`: { "head-work": svg, ... }. */
export function drawHero(id) {
  const look = CAST[id], out = {};
  const put = (name, body) => (out[name] = doc(body));
  put("head-work", head(look, WORK));
  put("head-work-blink", head(look, shut(WORK)));
  put("head-ask", head(look, ASK));
  put("head-ask-blink", head(look, shut(ASK)));
  put("head-rest", head(look, REST));
  put("head-rest-blink", head(look, shut(REST)));
  put("head-joy", head(look, { eyes: { kind: "happy" }, brows: [30.4, 30.8], mouth: "grin", blush: 0.5 }));
  put("head-sleep", head(look, { eyes: { kind: "shut" }, brows: [33.4, 33], mouth: "snore", blush: 0.35, tilt: 13 }));
  put("torso", torso(look));
  for (const [name, pts] of Object.entries(ARMS)) put(name, arm(pts, look));
  put("arm-mug", arm([[78, 66], [82.5, 74]], look, { mug: mug(look, 85, 63) }));
  put("arm-sleep", arm([[42, 68], [50, 83]], look) + arm([[78, 68], [70, 83]], look));
  put("arm-clap-open", arm([[42, 65], [47, 70]], look) + arm([[78, 65], [73, 70]], look));
  put("arm-clap-shut", arm([[42, 65], [56, 70]], look) + arm([[78, 65], [64, 70]], look));
  // Without a cape the frames are empty, so the rig stays the same for everyone.
  for (const k of ["a", "b", "c"]) put(`cape-${k}`, look.cape ? cape(look, k) : "");
  return out;
}

// ---------- sprite sheets: whole-figure animation ----------
// A sheet is a strip of frames side by side, each the paper canvas (120 wide, 116 tall) with `room` more above it for
// jumps. cutout.js shows one frame at a time by sliding the strip behind a window the size of one frame (a "sheet" rig
// layer), so the app rasterizes the strip once and only moves it: cheap even with 22 heroes on screen. The parts (heads,
// torso, cape, repeated arms) are drawn once in <defs> and placed per frame with <use>.
// A frame's pose: lifted by y (negative is up) and moved by x, squashed or stretched (sx, sy) about the feet (60, 90) and
// leaned by rot degrees about them; the head follows the neck (60, 62) and adds its own tilt, nudge and expression.
const SLEEP = { eyes: { kind: "shut" }, brows: [33.4, 33], mouth: "snore", blush: 0.35 };
const DROWSY = { eyes: { kind: "open", look: [0, 0.8], lid: 0.74 }, brows: [36, 28.6], mouth: "o", blush: 0.3 };
const JOY = { eyes: { kind: "happy" }, brows: [30.4, 30.8], mouth: "grin", blush: 0.5 };
const SQUINT = { eyes: { kind: "open", look: [0, 1.6], lid: 0.48 }, brows: [38.4, 29.6], mouth: "firm", blush: 0.2 };
const SHOUT = { eyes: { kind: "open", look: [0.6, -0.6], lid: 0 }, brows: [28.4, 33.4], mouth: "grin", blush: 0.36 };
const YAWN = { eyes: { kind: "shut" }, brows: [31, 33], mouth: "o", blush: 0.3 };
const looking = (dx) => ({ ...REST, eyes: { ...REST.eyes, look: [dx, 0.3] } });
const EXPR = { work: WORK, "work-shut": shut(WORK), squint: SQUINT, ask: ASK, shout: SHOUT, rest: REST, "rest-shut": shut(REST),
  "rest-l": looking(-1.8), "rest-r": looking(1.8), yawn: YAWN, joy: JOY, sleep: SLEEP, drowsy: DROWSY };

const poseOf = (f) => ({ x: 0, y: 0, sx: 1, sy: 1, rot: 0, ...f });
const bodyT = (f) => `translate(${f1(f.x)} ${f1(f.y)}) rotate(${f1(f.rot)} 60 90) translate(60 90) scale(${f1(f.sx)} ${f1(f.sy)}) translate(-60 -90)`;
function neckOf(f) {
  const a = (f.rot * Math.PI) / 180, dx = 0, dy = (62 - 90) * f.sy;
  return [60 + f.x + dx * Math.cos(a) - dy * Math.sin(a), 90 + f.y + dx * Math.sin(a) + dy * Math.cos(a)];
}
function headT(f, h) {
  const [nx, ny] = neckOf(f), hs = 1 + (f.sx - 1) * 0.4, vs = 1 + (f.sy - 1) * 0.4;
  return `translate(${f1(nx - 60 + (h.x ?? 0))} ${f1(ny - 62 + (h.y ?? 0))}) rotate(${f1(f.rot + (h.tilt ?? 0))} 60 62) translate(60 62) scale(${f1(hs)} ${f1(vs)}) translate(-60 -62)`;
}
// A snot bubble from the nose, r units across (0: none); "pop" draws it bursting.
function snot(r) {
  if (r === "pop") return [0, 60, 120, 180, 240, 300].map((a) => {
    const t = (a * Math.PI) / 180, cx = 67, cy = 53;
    return line(`M${f1(cx + Math.cos(t) * 3)} ${f1(cy + Math.sin(t) * 3)} L${f1(cx + Math.cos(t) * 6.4)} ${f1(cy + Math.sin(t) * 6.4)}`, 1, "#8FD8FF");
  }).join("") + `<circle cx="72" cy="50" r=".9" fill="#BFEFFF" stroke="${INK}" stroke-width=".4"/><circle cx="64" cy="58" r=".8" fill="#BFEFFF" stroke="${INK}" stroke-width=".4"/>`;
  if (!r) return "";
  const cx = f1(62.4 + r * 0.8), cy = f1(51.2 + r * 0.5);
  return `<circle cx="${cx}" cy="${cy}" r="${f1(r)}" fill="#BFEFFF" fill-opacity=".6" stroke="${INK}" stroke-width=".7"/>` +
    line(`M${f1(cx - r * 0.55)} ${f1(cy - r * 0.2)} Q${f1(cx - r * 0.45)} ${f1(cy - r * 0.6)} ${f1(cx - r * 0.05)} ${f1(cy - r * 0.68)}`, Math.max(0.5, r * 0.16), "#FFFFFF");
}
// A little four-point sparkle at (x, y).
const sparkle = (x, y, r, c = "#FFE45C") => inkd(star(x, y, r, r * 0.32, 4, 0), c, 0.6);

// Draws a mood's frames into its sheets: "body" (cape, arms behind, torso, head, effects: behind the laptop) and "arms"
// (hands on the desk or laptop: in front of it). Each frame: { pose..., head: { e, tilt, x, y, extra }, cape, back: [arm
// points...], arms: [arm points...] (front), mid: [arm points] (over the torso), fx (canvas units, not posed) }.
function sheets(look, frames, room = 0, { bodyless = false } = {}) {
  const made = new Map();
  const use = (key, draw) => {
    if (!made.has(key)) { const g = id("u"); defs.push(`<g id="${g}">${draw()}</g>`); made.set(key, g); }
    return `<use href="#${made.get(key)}"/>`;
  };
  const armUse = (a) => use(`arm:${JSON.stringify(a)}`, () => (a.mug ? arm(a.pts, look, { mug: mug(look, ...a.mug) }) : arm(a.pts ?? a, look)));
  const strip = (cells) => {
    const cell = id("c"), top = -12 - room, h = 116 + room;
    defs.push(`<clipPath id="${cell}"><rect x="0" y="${top}" width="120" height="${h}"/></clipPath>`);
    return doc(cells.map((c, i) => `<g transform="translate(${120 * i} 0)"><g clip-path="url(#${cell})">${c}</g></g>`).join(""), `0 ${top} ${120 * cells.length} ${h}`);
  };
  made.clear(); // each strip is its own file: its parts are defined in it
  const body = bodyless ? null : strip(frames.map((fr) => {
    const f = poseOf(fr), h = fr.head ?? {};
    const capeKey = fr.cape ?? "a";
    return `<g transform="${bodyT(f)}">${look.cape ? use(`cape:${capeKey}`, () => cape(look, capeKey)) : ""}${(fr.back ?? []).map(armUse).join("")}` +
      `${use("torso", () => torso(look))}${(fr.mid ?? []).map(armUse).join("")}</g>` +
      `<g transform="${headT(f, h)}">${use(`head:${h.e ?? "rest"}`, () => head(look, EXPR[h.e ?? "rest"]))}${h.extra ?? ""}</g>` + (fr.fx ?? "");
  }));
  const anyArms = frames.some((fr) => fr.arms?.length);
  made.clear();
  const arms = anyArms ? strip(frames.map((fr) => `<g transform="${bodyT(poseOf(fr))}">${(fr.arms ?? []).map(armUse).join("")}</g>`)) : null;
  return { body, arms };
}
const L_ARM = [42, 66], R_ARM = [78, 66];
// An arm from the shoulder at angles (degrees, 0 = right, 90 = down): upper arm `a1`, forearm `a2`.
const swing = ([sx, sy], a1, a2, l1 = 14, l2 = 20) => {
  const r = (d) => (d * Math.PI) / 180, e = [f1(sx + Math.cos(r(a1)) * l1), f1(sy + Math.sin(r(a1)) * l1)];
  return [[sx, sy], e, [f1(e[0] + Math.cos(r(a2)) * l2), f1(e[1] + Math.sin(r(a2)) * l2)]];
};

/** The sprite sheets of hero `id`: { "sheet-sleep-body": svg, "sheet-sleep-arms": svg, ... }. */
export function drawSheets(id) {
  const look = CAST[id], out = {};
  const put = (name, { body, arms }) => { out[`sheet-${name}-body`] = body; if (arms) out[`sheet-${name}-arms`] = arms; };
  const sleepArms = [[[42, 68], [50, 83]], [[78, 68], [70, 83]]];

  // Everything is exaggerated: at a desk a hero is about 50 px tall, so a canvas unit is under half a pixel.
  // Asleep, 16 frames: two deep breaths while it sinks and a snot bubble swells, the head droops nearly to the desk,
  // the bubble pops and it jolts half awake, then dozes off again.
  const zz = [];
  for (let i = 0; i < 16; i++) {
    let f;
    if (i < 12) {
      const b = Math.sin(((i % 6) / 6) * Math.PI * 2);
      f = { sy: 1 + 0.055 * b, sx: 1 - 0.02 * b, head: { e: "sleep", tilt: 16 - 7 * b, y: -3 * b + i * 0.35 } };
    } else f = [
      { rot: 2, sy: 0.95, head: { e: "sleep", tilt: 28, y: 7 } },
      { rot: 3, sy: 0.93, head: { e: "sleep", tilt: 34, y: 10 } },
      { rot: -2, y: -5, sy: 1.1, head: { e: "drowsy", tilt: -4, y: -6 } },
      { sy: 1.02, head: { e: "sleep", tilt: 10, y: 0 } },
    ][i - 12];
    const r = i < 13 ? 1.6 + i * 0.78 + (i < 12 ? -0.9 * Math.sin(((i % 6) / 6) * Math.PI * 2) : 0) : 0;
    f.head.extra = i === 13 ? snot("pop") : snot(i < 13 ? r : 0);
    f.arms = i === 14 ? [[[42, 68], [47, 72]], [[78, 68], [73, 72]]] : sleepArms;
    zz.push(f);
  }
  put("sleep", sheets(look, zz));

  // Cheering, 12 frames: crouch, spring up with the cape flying, fists high at the top, land squashed, then pump a fist.
  const up = (l, r) => [[[41, 64], l], [[79, 64], r]];
  put("cheer", sheets(look, [
    { head: { e: "joy" }, back: up([34, 52], [86, 52]), cape: "a" },
    { sx: 1.12, sy: 0.84, head: { e: "joy", y: 2 }, back: up([30, 72], [90, 72]), cape: "a" },
    { y: -8, sx: 0.9, sy: 1.14, head: { e: "joy", tilt: -3 }, back: up([22, 18], [98, 18]), cape: "up-a",
      fx: line("M30 62 V80 M90 62 V80 M36 70 V88 M84 70 V88", 1.4, "#FFFFFF", ' opacity=".7"') },
    { y: -18, sx: 0.96, sy: 1.06, rot: -4, head: { e: "joy", tilt: -8 }, back: up([13, 13], [107, 13]), cape: "up-b",
      fx: sparkle(16, 8, 4) + sparkle(104, 12, 3.4, "#7FE3FF") },
    { y: -23, head: { e: "joy", tilt: 3 }, back: up([19, 5], [101, 5]), cape: "up-a", fx: sparkle(12, 18, 3, "#FF8AC8") + sparkle(108, 4, 4.4) },
    { y: -20, rot: 4, head: { e: "joy", tilt: 9 }, back: up([11, 17], [109, 17]), cape: "up-b", fx: sparkle(18, 2, 3.4, "#7FE3FF") + sparkle(102, 20, 3) },
    { y: -11, sx: 0.94, sy: 1.08, head: { e: "joy", tilt: 4 }, back: up([16, 28], [104, 28]), cape: "up-a" },
    { sx: 1.15, sy: 0.82, head: { e: "joy", y: 2.4 }, back: up([20, 56], [100, 56]), cape: "a" },
    { sx: 1.04, sy: 0.95, head: { e: "joy" }, back: up([28, 44], [92, 44]), cape: "b" },
    { sy: 1.04, rot: 2, head: { e: "joy", tilt: 7 }, back: [[[41, 64], [36, 80]], [[79, 64], [101, 14]]], cape: "c" },
    { sy: 0.97, head: { e: "joy", tilt: 2 }, back: [[[41, 64], [36, 80]], [[79, 64], [92, 46]]], cape: "a" },
    { sy: 1.04, rot: 2, head: { e: "joy", tilt: 8 }, back: [[[41, 64], [36, 80]], [[79, 64], [102, 12]]], cape: "b", fx: sparkle(106, 10, 3.6) },
  ], 28));

  // Needs you, 8 frames: the arm sweeps big waves over the head while the body sways and hops and the head leans along.
  const sway = [-5, -3, 0, 3, 5, 3, 0, -3], fore = [-128, -110, -88, -64, -48, -64, -88, -110];
  put("wave", sheets(look, sway.map((r, i) => ({
    rot: r, y: -Math.abs(Math.sin((i / 8) * Math.PI * 2)) * 5, sy: i % 4 === 0 ? 0.96 : 1.02, head: { e: i % 4 < 2 ? "ask" : "shout", tilt: r * 2 },
    back: [swing([79, 64], -38, fore[i], 15, 21)], cape: ["a", "b", "c", "b"][i % 4], arms: [[[42, 66], [43, 82]]],
  }))));

  // Typing, 16 frames (body and hands on the same clock): each key strike bounces the body down and tips the head toward
  // the striking hand; then two hard pounds with both fists, a lean in to read, and a blink.
  const tap = [
    [{ y: 1.6, sy: 0.955, head: { tilt: -5, y: 2.6 } }, [40, 80.5], [80, 70]],
    [{ y: -0.6, sy: 1.02, head: { tilt: -2, y: -0.8 } }, [41, 72], [80, 73]],
    [{ y: 1.6, sy: 0.955, head: { tilt: 5, y: 2.6 } }, [40, 70], [80.5, 80.5]],
    [{ y: -0.6, sy: 1.02, head: { tilt: 2, y: -0.8 } }, [40, 73], [79, 72]],
  ];
  const typing = [];
  for (let i = 0; i < 16; i++) {
    let [f, l, r] = tap[i % 4];
    f = { ...f, head: { e: "work", ...f.head } };
    if (i >= 8 && i < 12) {
      const down = i % 2 === 1;
      f = down ? { y: 2.6, sy: 0.92, head: { e: "squint", y: 4.4 } } : { y: -2.4, sy: 1.06, head: { e: "squint", y: -2.4 } };
      [l, r] = down ? [[41, 81], [79, 81]] : [[37, 63], [83, 63]];
    }
    if (i === 12 || i === 13) f = { ...f, y: f.y + 1.4, sy: f.sy - 0.03, head: { ...f.head, e: "squint", y: f.head.y + 3.4 } };
    if (i === 15) f = { ...f, head: { ...f.head, e: "work-shut" } };
    typing.push({ ...f, cape: ["a", "b", "c", "b"][i % 4], arms: [[L_ARM, l], [R_ARM, r]] });
  }
  put("type", sheets(look, typing));

  // Resting with the mug (frames of uneven length, see the rig's bins): looks left, blinks, looks right, takes a breath,
  // yawns big, settles, then lifts the mug, sips with the head thrown back and puts it down.
  const holdMug = [{ pts: [[78, 66], [82.5, 74]], mug: [85, 63] }, [[42, 66], [43, 82]]];
  const sipB = [{ pts: [[78, 66], [87, 76], [85, 63]], mug: [82, 50, -12] }, [[42, 66], [43, 82]]];
  const sipC = [{ pts: [[78, 66], [84, 77], [73, 57]], mug: [60, 44, -32] }, [[42, 66], [43, 82]]];
  put("rest", sheets(look, [
    { rot: -3, head: { e: "rest-l", tilt: -10, x: -2 }, arms: holdMug },
    { rot: -2, head: { e: "rest-shut", tilt: -6, x: -1 }, arms: holdMug },
    { rot: 3, sy: 1.02, head: { e: "rest-r", tilt: 10, x: 2 }, arms: holdMug },
    { sy: 1.04, head: { e: "rest", y: -1 }, arms: holdMug },
    { y: -2, sy: 1.08, head: { e: "yawn", tilt: -14, y: -3 }, arms: holdMug },
    { sy: 0.97, head: { e: "rest", tilt: 4, y: 1 }, arms: holdMug },
    { head: { e: "rest", tilt: 2 }, arms: sipB },
    { y: -1, head: { e: "rest-shut", tilt: -12, y: -1 }, arms: sipC },
    { head: { e: "rest", tilt: 3 }, arms: sipB },
  ]));

  // Clapping, 6 frames: hands come together twice with a flash, the body bouncing with each clap.
  const clapAt = (d) => [[[42, 65], [56 - d, 69]], [[78, 65], [64 + d, 69]]];
  put("clap", sheets(look, [9, 4, 0, 6, 3, 0].map((d, i) => ({
    y: [0, -3, -4.5, -2, -1, -3.5][i], sy: d === 0 ? 0.95 : 1.02, head: { e: "joy", tilt: [-5, -2, 4, 5, 2, -4][i] }, arms: clapAt(d),
    fx: d === 0 ? sparkle(60, 62, 4.6) + line("M52 60 L49 57 M68 60 L71 57 M60 56 V52", 1.2, "#FFE45C") : "",
  }))));
  return out;
}

// ---------- the HQ's owl (on a window sill) and the searchlight beam ----------
// The owl is a body and a head on one 40 x 48 canvas, so the scene turns the head about the neck (20, 25).
const OWL = { feather: "#8A5A36", lo: "#5E3A22", hi: "#B98256", belly: "#E9D3AE", disc: "#F3E3C4" };
export function drawOwl() {
  const c = { base: OWL.feather, lo: OWL.lo, hi: OWL.hi }, vb = "0 0 40 48";
  const body = rim("M20 17 C29 17 33 25 33 32 C33 40 28 45.4 20 45.4 C12 45.4 7 40 7 32 C7 25 11 17 20 17Z", c, { dx: -2, dy: -1.6 }) +
    part("M20 24.6 C26 24.6 28 30 28 34.4 C28 40 24.6 43.4 20 43.4 C15.4 43.4 12 40 12 34.4 C12 30 14 24.6 20 24.6Z", OWL.belly,
      { lines: [[29, 0], [33.4, 1], [37.8, 0]].flatMap(([y, o]) => [16, 20, 24].map((x) => line(`M${x - 1.6 + o} ${y} L${x + o} ${y + 1.4} L${x + 1.6 + o} ${y}`, 0.7, "#B48A5E"))), w: 1 }) +
    rim("M8.4 27 C4.6 31 4.6 38 8.8 42 C10.6 38 11.4 33 10.6 28Z", c, { dx: 0.8, dy: -0.8, w: 1 }) + rim("M31.6 27 C35.4 31 35.4 38 31.2 42 C29.4 38 28.6 33 29.4 28Z", c, { dx: -0.8, dy: -0.8, w: 1 }) +
    [15.4, 24.6].map((x) => inkd(`M${x - 2.6} 45 L${x - 1.6} 47.4 L${x} 45.8 L${x + 1.6} 47.4 L${x + 2.6} 45Z`, "#F2A33A", 0.8)).join("");
  const head = (open) => {
    const eyeOf = (x) => open
      ? `<circle cx="${x}" cy="15.4" r="4.4" fill="#FFFFFF" stroke="${INK}" stroke-width=".8"/><circle cx="${x}" cy="15.6" r="3.2" fill="${grad([[0, "#FFE08A"], [1, "#E8A23A"]], { radial: true, cx: 0.5, cy: 0.6, r: 0.7 })}"/>` +
        `<circle cx="${x}" cy="15.8" r="1.7" fill="#140E16"/><circle cx="${x - 0.9}" cy="14.6" r=".8" fill="#FFFFFF"/>`
      : line(`M${x - 3.6} 15.6 Q${x} 18.4 ${x + 3.6} 15.6`, 1.3);
    return rim("M8.6 3 L13 8.4 C16.6 6.6 23.4 6.6 27 8.4 L31.4 3 C33.6 7.4 34 11 33 14.6 C32.6 21.6 27 26 20 26 C13 26 7.4 21.6 7 14.6 C6 11 6.4 7.4 8.6 3Z", c, { dx: -1.6, dy: -1.4 }) +
      `<ellipse cx="14.6" cy="15.6" rx="6" ry="5.8" fill="${OWL.disc}" stroke="${INK}" stroke-width=".7"/><ellipse cx="25.4" cy="15.6" rx="6" ry="5.8" fill="${OWL.disc}" stroke="${INK}" stroke-width=".7"/>` +
      eyeOf(14.6) + eyeOf(25.4) + inkd("M18.2 19.6 L21.8 19.6 L20 23.4Z", "#F2A33A", 0.8) + line("M11 7.6 C14 5.6 17 5.4 19 5.6", 1, OWL.hi);
  };
  return { "owl-body": doc(body, vb), "owl-head": doc(head(true), vb), "owl-head-blink": doc(head(false), vb) };
}
// A searchlight beam (an svg: the scene tints and turns it), widest at the top, fading out upward.
export function drawBeam() {
  const g = id("g");
  defs.push(`<linearGradient id="${g}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".9"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>`);
  return doc(`<path d="M18 200 L22 200 L40 0 L0 0Z" fill="url(#${g})"/>`, "0 0 40 200");
}
