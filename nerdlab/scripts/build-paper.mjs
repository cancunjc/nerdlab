// Builds the "Paper Agents" office style's animation: for each of the 22 cardboard characters, one sprite sheet per mood
// (cast/<id>/sheet-<mood>-body.svg and -arms.svg) and the rig that plays them (styles/paper/rig.json). The characters are
// NOT redrawn: every sheet places the existing paper pieces (torso, heads, arms and the mug of defaults/mods/nerds-agents/cast)
// frame by frame with <use>, so the cardboard look stays exactly as it is. Arms are redrawn only as the same stroke and
// hand circle, in the sleeve and skin colors read from each character's own arm piece (checked to match byte for byte).
//
// Same machinery as the Superheroes style (build-heroes.mjs): a sheet is a strip of whole-figure frames that cutout.js slides
// one frame per step (rig layer "sheet"), so the app rasterizes a strip once and only moves it.
//
//   node nerdlab/scripts/build-paper.mjs

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CAST = join(ROOT, "defaults", "mods", "nerds-agents", "cast");
const STYLE = join(ROOT, "defaults", "mods", "nerds-styles", "styles", "paper");
const IDS = readdirSync(CAST, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const must = (ok, msg) => { if (!ok) throw new Error(msg); };
const f1 = (v) => Math.round(v * 100) / 100;
const f4 = (v) => Math.round(v * 10000) / 10000;

// ---------- reading the paper pieces ----------
const innerOf = (t) => t.slice(t.indexOf("</defs>") + 7, t.lastIndexOf("</svg>")).trim();
const piece = (id, name) => innerOf(readFileSync(join(CAST, id, `${name}.svg`), "utf8"));
// The paper's shared defs (the cut-out shadow and the rainbow gradient), minimal.
const CUT = `<filter id="cut" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow in="SourceGraphic" dx="0.9" dy="1.2" stdDeviation="0.5" flood-color="#000" flood-opacity="0.45"/></filter>`;
const RAINBOW = `<linearGradient id="rainbow" x1="0" x2="1"><stop offset="0" stop-color="#E5484D"/><stop offset=".25" stop-color="#E8743B"/><stop offset=".5" stop-color="#F2C94C"/><stop offset=".75" stop-color="#46A758"/><stop offset="1" stop-color="#3186FF"/></linearGradient>`;

const ARM_RE = /^<path d="M([\d.]+) ([\d.]+) L([\d.]+) ([\d.]+)" stroke="(#\w+)" stroke-width="([\d.]+)" stroke-linecap="round" fill="none"\/><circle cx="[\d.]+" cy="[\d.]+" r="([\d.]+)" fill="(#\w+)" stroke="(#\w+)" stroke-width="([\d.]+)"\/>$/;
const DARK = new Set(["#2A1A14", "#120C0B", "#241714"]);

// Everything one character's frames need, read from its paper pieces.
function kit(id) {
  const m = piece(id, "arm-work-l").match(ARM_RE);
  must(m, `${id}: arm-work-l is not a stroke and a hand`);
  const [, , , , , sleeve, w, r, skin, edge, ew] = m;
  const arm = ([[sx, sy], [ex, ey]]) => `<path d="M${f1(sx)} ${f1(sy)} L${f1(ex)} ${f1(ey)}" stroke="${sleeve}" stroke-width="${w}" stroke-linecap="round" fill="none"/>` +
    `<circle cx="${f1(ex)}" cy="${f1(ey)}" r="${r}" fill="${skin}" stroke="${edge}" stroke-width="${ew}"/>`;
  // Proof that the redrawn arm is the paper's own: every arm piece must come out the same.
  const same = { "arm-work-l": [[[42, 66], [39, 79]]], "arm-work-r": [[[78, 66], [81, 79]]], "arm-rest-l": [[[42, 66], [43, 82]]], "arm-wave": [[[79, 64], [93, 32]]],
    "arm-cheer-l": [[[41, 64], [25, 28]]], "arm-cheer-r": [[[79, 64], [95, 28]]], "arm-sleep": [[[42, 68], [50, 83]], [[78, 68], [70, 83]]],
    "arm-clap-open": [[[42, 65], [47, 70]], [[78, 65], [73, 70]]], "arm-clap-shut": [[[42, 65], [56, 70]], [[78, 65], [64, 70]]] };
  for (const [name, arms] of Object.entries(same)) must(arms.map(arm).join("") === piece(id, name), `${id}: ${name} is not what the generator draws`);
  // The mug: its own group, then the arm holding it by the handle (the hand sits on the handle, at 81 75).
  const mugPiece = piece(id, "arm-mug"), end = mugPiece.indexOf("</g>") + 4;
  must(mugPiece.startsWith(`<g filter="url(#cut)" >`) && mugPiece.slice(end) === arm([[78, 66], [81, 75]]), `${id}: arm-mug is not a mug and an arm`);

  // The paper heads, plus the ones made from them: eyes glancing aside, a wide yawn.
  const heads = {};
  for (const e of ["work", "ask", "rest", "joy", "sleep"]) heads[e] = piece(id, `head-${e}`);
  for (const e of ["work", "ask", "rest"]) heads[`${e}-blink`] = piece(id, `head-${e}-blink`);
  const aside = (dx) => {
    let n = 0;
    const out = heads.rest.replace(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)" fill="(#[0-9A-Fa-f]{6})"\/>/g, (all, cx, cy, rr, fill) => {
      if (Number(rr) > 2 || !DARK.has(fill.toUpperCase())) return all;
      n++;
      return `<circle cx="${f1(Number(cx) + dx)}" cy="${cy}" r="${rr}" fill="${fill}"/>`;
    });
    must(n === 2, `${id}: ${n} pupils in head-rest`);
    return out;
  };
  heads["rest-l"] = aside(-2.4);
  heads["rest-r"] = aside(2.4);
  // Yawn: the shut-eyes head with its mouth swapped for a wide open one (drawn last, over any moustache).
  const MOUTH = [/<path d="M56 52 Q60 54.5 64 52"[^>]*\/>/, /<ellipse cx="60" cy="52.6" rx="4.1" ry="1.25"[^>]*\/>/];
  const mouth = MOUTH.find((re) => re.test(heads["rest-blink"]));
  const open = id === "kenny" ? [60, 50.5, 3, 3.6] : id === "cartman" ? [60, 55, 4.2, 4.4] : [60, 55.4, 3.6, 4.4];
  must(mouth || id === "kenny", `${id}: no mouth to open`);
  heads.yawn = (mouth ? heads["rest-blink"].replace(mouth, "") : heads["rest-blink"]) +
    `<g filter="url(#cut)"><ellipse cx="${open[0]}" cy="${open[1]}" rx="${open[2]}" ry="${open[3]}" fill="#5A1F1F"/></g>`;
  const torso = piece(id, "torso");
  const all = Object.values(heads).join("") + torso;
  const defs = CUT + (all.includes("url(#rainbow)") ? RAINBOW : "");
  return { arm, mug: mugPiece.slice(0, end), heads, torso, defs };
}

// ---------- posing ----------
// A frame: { x, y, rot, sx, sy } moves the body about the feet (60, 90); head: { e, tilt, x, y } the head, which follows the neck
// (60, 62); back / mid / arms are arms behind the torso, over it, and in front of the laptop (their own strip);
// fx / afx are extra svg (canvas units) in the body strip and the arms strip.
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const move = (x, y) => [1, 0, 0, 1, x, y];
const turn = (deg, cx, cy) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return mul(move(cx, cy), mul([c, s, -s, c, 0, 0], move(-cx, -cy))); };
const grow = (sx, sy, cx, cy) => mul(move(cx, cy), mul([sx, 0, 0, sy, 0, 0], move(-cx, -cy)));
const at = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const mat = (m) => `matrix(${m.map(f4).join(" ")})`;
const isId = (m) => m.every((v, i) => Math.abs(v - [1, 0, 0, 1, 0, 0][i]) < 1e-4);
const poseOf = (f) => ({ x: 0, y: 0, sx: 1, sy: 1, rot: 0, ...f });
const bodyM = (f) => mul(move(f.x, f.y), mul(turn(f.rot, 60, 90), grow(f.sx, f.sy, 60, 90)));
function headM(f, h, M) {
  const [nx, ny] = at(M, [60, 62]), hs = 1 + (f.sx - 1) * 0.4, vs = 1 + (f.sy - 1) * 0.4;
  return mul(move(nx - 60 + (h.x ?? 0), ny - 62 + (h.y ?? 0)), mul(turn(f.rot + (h.tilt ?? 0), 60, 62), grow(hs, vs, 60, 62)));
}
const wrap = (m, inner) => (isId(m) ? inner : `<g transform="${mat(m)}">${inner}</g>`);

// Builds one mood's two strips: "body" (behind the laptop: back arms, torso, mid arms, head) and "arms" (in front of it).
function strips(k, frames, room = 0) {
  const defs = [], made = new Map();
  const use = (key, draw) => {
    if (!made.has(key)) { const g = `p${made.size}`; defs.push(`<g id="${g}">${draw()}</g>`); made.set(key, g); }
    return `<use href="#${made.get(key)}"/>`;
  };
  // An arm: [shoulder, hand], or { pts, mug: degrees, flip } holding the mug by the handle at its hand.
  const armUse = (a) => use(`a${JSON.stringify(a)}`, () => {
    if (!a.pts) return k.arm(a);
    const [hx, hy] = a.pts[1], r = a.mug ?? 0;
    const t = `translate(${f1(hx)} ${f1(hy)})${r ? ` rotate(${r})` : ""} translate(-81 -75)`;
    return `<g transform="${t}">${k.mug}</g>${k.arm(a.pts)}`;
  });
  const top = -12 - room, h = 116 + room;
  const doc = (cells, extra = "") => {
    const clip = `<clipPath id="c"><rect x="0" y="${top}" width="120" height="${h}"/></clipPath>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${top} ${120 * cells.length} ${h}"><defs>${k.defs}${clip}${defs.join("")}</defs>` +
      cells.map((c, i) => `<g transform="translate(${120 * i} 0)"><g clip-path="url(#c)">${c}</g></g>`).join("") + `</svg>\n`;
  };
  const body = doc(frames.map((fr) => {
    const f = poseOf(fr), hd = fr.head ?? {}, M = bodyM(f);
    return wrap(M, (fr.back ?? []).map(armUse).join("") + use("torso", () => k.torso) + (fr.mid ?? []).map(armUse).join("")) +
      wrap(headM(f, hd, M), use(`h:${hd.e ?? "rest"}`, () => k.heads[hd.e ?? "rest"])) + (fr.fx ?? "");
  }));
  made.clear(); defs.length = 0;
  const arms = frames.some((fr) => fr.arms?.length || fr.afx)
    ? doc(frames.map((fr) => wrap(bodyM(poseOf(fr)), (fr.arms ?? []).map(armUse).join("")) + (fr.afx ?? ""))) : null;
  return { body, arms };
}

// ---------- the moods ----------
const L_SH = [42, 66], R_SH = [78, 66];
const rad = (d) => (d * Math.PI) / 180;
const reach = ([sx, sy], deg, len) => [[sx, sy], [f1(sx + Math.cos(rad(deg)) * len), f1(sy + Math.sin(rad(deg)) * len)]];
const REST_L = [[42, 66], [43, 82]], MUG_DOWN = { pts: [[78, 66], [81, 75]], mug: 0 };
const line = (d, w, c, more = "") => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"${more}/>`;

// At a desk a figure is about 50 px tall, so a canvas unit is under a pixel: every motion is exaggerated to be seen.
function moods(k) {
  const out = {};
  const put = (name, frames, room) => { const s = strips(k, frames, room); out[`sheet-${name}-body`] = s.body; if (s.arms) out[`sheet-${name}-arms`] = s.arms; };

  // Asleep, 16 frames: two slow breaths while the head sinks, a nod nearly onto the desk, a startled jolt, then back to dozing.
  const sleepArms = [[[42, 68], [50, 83]], [[78, 68], [70, 83]]], jolted = [[[42, 68], [31, 66]], [[78, 68], [89, 66]]];
  const zz = [];
  for (let i = 0; i < 16; i++) {
    let f;
    if (i < 12) {
      const b = Math.sin(((i % 6) / 6) * Math.PI * 2);
      f = { sy: 1 + 0.04 * b, head: { e: "sleep", tilt: -4 * b + i * 0.5, y: -2.4 * b + i * 0.35 } };
    } else f = [
      { rot: 2, sy: 0.96, head: { e: "sleep", tilt: 12, y: 6 } },
      { rot: 3, sy: 0.94, head: { e: "sleep", tilt: 18, y: 9 } },
      { rot: -2, y: -5, sy: 1.08, head: { e: "ask", tilt: -4, y: -6 } },
      { sy: 1.02, head: { e: "sleep", tilt: 4, y: 0 } },
    ][i - 12];
    zz.push({ ...f, arms: i === 14 ? jolted : sleepArms });
  }
  put("sleep", zz);

  // Done, 12 frames: crouch, a moderate jump with both arms up, land, then pump a fist.
  const up = (l, r) => [[[41, 64], l], [[79, 64], r]];
  const pump = (r) => [[[41, 64], [36, 80]], [[79, 64], r]];
  put("cheer", [
    { head: { e: "joy" }, back: up([34, 52], [86, 52]) },
    { sy: 0.96, y: 1, head: { e: "joy", y: 1 }, back: up([30, 72], [90, 72]) },
    { y: -3, head: { e: "joy", tilt: -2 }, back: up([22, 22], [98, 22]) },
    { y: -6.5, rot: -2, head: { e: "joy", tilt: -4 }, back: up([14, 12], [106, 12]) },
    { y: -8, head: { e: "joy", tilt: 2 }, back: up([20, 6], [100, 6]) },
    { y: -6, rot: 2, head: { e: "joy", tilt: 4 }, back: up([14, 13], [106, 13]) },
    { y: -2.5, head: { e: "joy", tilt: 2 }, back: up([18, 26], [102, 26]) },
    { sy: 0.96, y: 1, head: { e: "joy", y: 1 }, back: up([22, 54], [98, 54]) },
    { head: { e: "joy" }, back: up([28, 40], [92, 40]) },
    { rot: 1, head: { e: "joy", tilt: 4 }, back: pump([100, 15]) },
    { head: { e: "joy", tilt: 1 }, back: pump([92, 46]) },
    { rot: 1, head: { e: "joy", tilt: 4 }, back: pump([101, 13]) },
  ], 10);

  // Needs you, 8 frames: the arm sweeps big waves beside the head while the body sways and hops and the head leans along.
  const sway = [-4, -2.5, 0, 2.5, 4, 2.5, 0, -2.5];
  put("wave", sway.map((r, i) => ({
    rot: r, y: -Math.abs(Math.sin((i / 8) * Math.PI * 2)) * 2.6, head: { e: i === 5 ? "ask-blink" : "ask", tilt: r * 2.2 },
    back: [reach([79, 64], -56 + 22 * Math.sin((i / 8) * Math.PI * 2), 40)], arms: [REST_L],
  })));

  // Typing, 16 frames: each key strike dips the body and tips the head toward the striking hand; then two hard pounds with
  // both fists, a lean in to read, and a blink.
  const tap = [
    [{ y: 1.4, head: { tilt: -5, y: 2.4 } }, [40.5, 83.5], [81, 71]],
    [{ y: -0.5, head: { tilt: -2, y: -0.6 } }, [40, 75], [81, 76]],
    [{ y: 1.4, head: { tilt: 5, y: 2.4 } }, [39, 71], [81.5, 83.5]],
    [{ y: -0.5, head: { tilt: 2, y: -0.6 } }, [39, 76], [81, 75]],
  ];
  const typing = [];
  for (let i = 0; i < 16; i++) {
    let [f, l, r] = tap[i % 4];
    f = { ...f, head: { e: "work", ...f.head } };
    if (i >= 8 && i < 12) {
      const down = i % 2 === 1;
      f = down ? { y: 2.4, head: { e: "work", y: 4, tilt: 0 } } : { y: -2, head: { e: "work", y: -2.2 } };
      [l, r] = down ? [[41, 83.5], [79, 83.5]] : [[37, 67], [83, 67]];
    }
    if (i === 12 || i === 13) f = { ...f, y: f.y + 1.2, head: { ...f.head, y: f.head.y + 3.4 } };
    if (i === 15) f = { ...f, head: { ...f.head, e: "work-blink" } };
    typing.push({ ...f, arms: [[L_SH, l], [R_SH, r]] });
  }
  put("type", typing);

  // Resting with the mug (frames of uneven length, see the rig's bins): looks left, blinks, looks right, takes a breath,
  // yawns big with a stretch, settles, then lifts the mug by its handle, sips with the head thrown back and puts it down.
  const hold = [MUG_DOWN, REST_L];
  const lift = [{ pts: [[78, 66], [86, 60]], mug: -10 }, REST_L];
  const sip = [{ pts: [[78, 66], [55, 60]], mug: -22 }, REST_L];
  put("rest", [
    { rot: -3, head: { e: "rest-l", tilt: -10, x: -2 }, arms: hold },
    { rot: -2, head: { e: "rest-blink", tilt: -6, x: -1 }, arms: hold },
    { rot: 3, sy: 1.02, head: { e: "rest-r", tilt: 10, x: 2 }, arms: hold },
    { sy: 1.04, head: { e: "rest", y: -1 }, arms: hold },
    { y: -2, sy: 1.05, head: { e: "yawn", tilt: -12, y: -3 }, arms: [MUG_DOWN, [L_SH, [31, 46]]] },
    { sy: 0.97, head: { e: "rest", tilt: 4, y: 1 }, arms: hold },
    { head: { e: "rest", tilt: 2 }, arms: lift },
    { y: -1, head: { e: "rest-blink", tilt: -10, y: -1 }, arms: sip },
    { head: { e: "rest", tilt: 3 }, arms: lift },
  ]);

  // Clapping, 6 frames: the hands swing apart and together twice, the body bouncing with each clap and the head nodding.
  const OPEN = [[38, 57], [82, 57]], SHUT = [[57, 69], [63, 69]];
  const clapAt = (d) => [[L_SH, [SHUT[0][0] + (OPEN[0][0] - SHUT[0][0]) * d, SHUT[0][1] + (OPEN[0][1] - SHUT[0][1]) * d]],
    [R_SH, [SHUT[1][0] + (OPEN[1][0] - SHUT[1][0]) * d, SHUT[1][1] + (OPEN[1][1] - SHUT[1][1]) * d]]];
  put("clap", [1, 0.55, 0, 0.8, 0.35, 0].map((d, i) => ({
    y: [0, -2.5, -3.5, -1.5, -1, -3][i], head: { e: "joy", tilt: [-5, -2, 4, 5, 2, -4][i] }, arms: clapAt(d),
    afx: d === 0 ? line("M52 62 L49 58.5 M68 62 L71 58.5 M60 59 V54.5", 1.3, "#FFFFFF", ' opacity=".85"') : "",
  })));
  return out;
}

// ---------- the rig (cutout.js plays it; see rigZones there) ----------
// Every mood but "away" is a "figure": the sheets draw the whole character, the paper pieces stay out. The paper's own
// effects ride on top: the "!?" balloon, the Zs, the steam.
const L = (src, z, more = {}) => ({ src, z, ...more });
const S = (name, z, frames, period, more = {}) => L(`{id}/sheet-${name}.svg`, z, { sheet: frames, period, still: true, ...more });
const REST_BINS = [0, 0.14, 0.2, 0.36, 0.5, 0.56, 0.7, 0.82, 0.94, 1];
// A Z that rises, drifts and fades, one way (the paper's z.svg).
const Z = (period, drift, still = false) => L("z.svg", "over", { still, seq: [["top", [[0, 6], [1, -16]], period, "ease-out"], ["left", [[0, drift[0]], [0.5, drift[1]], [1, drift[2]]], period, "ease-in-out"],
  ["opacity", [[0, 0], [0.12, 1], [0.7, 0.9], [1, 0]], period, "linear"]] });
export const RIG = {
  base: [],
  modes: {
    typing: { figure: true, vary: 0.2, add: [S("type-body", "torso", 16, 1600), S("type-arms", "front", 16, 1600)] },
    waving: { figure: true, vary: 0.15, add: [
      S("wave-body", "torso", 8, 960), S("wave-arms", "front", 8, 960),
      L("bubble.svg", "over", { still: true }),
      L("bang.svg", "over", { still: true, loops: [["opacity", 0.25, 1, 700]] }),
    ] },
    urgent: { figure: true, vary: 0.1, add: [
      S("wave-body", "torso", 8, 520), S("wave-arms", "front", 8, 520),
      L("bubble.svg", "over", { still: true }),
      L("bang.svg", "over", { still: true, loops: [["opacity", 0.25, 1, 300]] }),
    ] },
    cheer: { figure: true, vary: 0.2, add: [S("cheer-body", "torso", 12, 1700, { room: 10 })] },
    asleep: { figure: true, vary: 0.25, add: [S("sleep-body", "torso", 16, 4800), S("sleep-arms", "front", 16, 4800),
      Z(2600, [-4, 0, -2], true), Z(3500, [-1, 3, 1]), Z(4300, [2, 5, 3])] },
    rest: { figure: true, vary: 0.2, add: [
      S("rest-body", "torso", 9, 7000, { bins: REST_BINS }), S("rest-arms", "front", 9, 7000, { bins: REST_BINS }),
      L("steam.svg", "over", { spans: [[0, 0.68]], period: 7000, still: true, loops: [["top", 0, -5, 2000], ["opacity", 0.9, 0.15, 2000]] }),
    ] },
    clap: { figure: true, vary: 0.15, add: [S("clap-body", "torso", 6, 600), S("clap-arms", "front", 6, 600)] },
  },
};

// ---------- go ----------
let written = 0, bytes = 0;
for (const id of IDS) {
  for (const f of readdirSync(join(CAST, id)).filter((f) => f.startsWith("sheet-"))) rmSync(join(CAST, id, f));
  const files = moods(kit(id));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(CAST, id), { recursive: true });
    writeFileSync(join(CAST, id, `${name}.svg`), text);
    written++; bytes += Buffer.byteLength(text);
  }
}
writeFileSync(join(STYLE, "rig.json"), JSON.stringify(RIG, null, 1) + "\n");
console.log(`paper: ${written} sheets for ${IDS.length} characters, ${(bytes / 1024).toFixed(0)} KB`);
