// The Nerds office, seen from the front, in cut paper like the cast: an indigo wall with two windows onto a paper city, a clock
// and a sign between them, a whiteboard under them (drawn by main.js), a little tree in the left corner and, on the right, the
// water cooler, a shelf with the radio and a snake plant (Christmas pines in both corners at Christmas); a striped carpet. Props are SVG cut-outs (office/*.svg, written by
// scripts/build-office.mjs); what changes with the hour or the work (sky, city, clock hands, the sign) is drawn here.
import { div, image, svg } from "gpui-kit";
// NERDLAB: theme() once per turn (a call costs ~0.1 ms); a new turn reads it again, so a theme change shows at the next render.
let _themeNow = null;
const th = () => _themeNow ?? (Promise.resolve().then(() => { _themeNow = null; }), (_themeNow = theme()));

import { shared, theme } from "nerdlab"; // NERDLAB: the active style says where the office art lives
import { ladySpot, LADY_H, catSpot, CAT_W, CAT_H } from "./visitors.js"; // NERDLAB: birds, plane, UFO, the lady with the water and the kitten
import { sunTimes } from "./sun.js"; // NERDLAB: the day's real sunrise and sunset

const U = 4;
const snap = (v) => Math.round(v / U) * U;
const r = (x, y, w, h, c) => div().absolute().left(x).top(y).w(w).h(h).bg(c);
const rnd = (i) => { const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return v - Math.floor(v); };
const officeDir = () => shared("nerds.style")?.assets?.office ?? "mods/nerds-agents/office";
const pic = (name, x, y, w, h) => image(`${officeDir()}/${name}.svg`).absolute().left(x).top(y).w(w).h(h);
// A paper piece: the shape plus its shadow, a little down and to the right.
const paper = (x, y, w, h, c, rad = 0) => [div().absolute().left(x + 1).top(y + 1.5).w(w).h(h).rounded(rad).bg("#00000038"), div().absolute().left(x).top(y).w(w).h(h).rounded(rad).bg(c)];
const INK = "#2A1A14", CREAM = "#EDE3C8";
// NERDLAB: the Superheroes style builds the office as a comic HQ (style.json "scene": "hq"): steel panels and a pipe on the
// wall, steel window frames with searchlights sweeping the night sky, a tiled floor, an owl on the sill and the radio's BZZT.
const isHQ = () => shared("nerds.style")?.scene === "hq";
// NERDLAB: the Kawaii pets style builds a pastel office (style.json "scene": "kawaii"): a lavender wall with a pink rail, round white
// window frames with curtains, snow at Christmas, an owl on the sill, wooden planks and a cream board.
const isKawaii = () => shared("nerds.style")?.scene === "kawaii";
const STEEL = "#5D6690", STEEL_HI = "#8C96C2", HQ_INK = "#14101A";
// A steel piece: plate, ink edge and a highlight along its top.
const steel = (x, y, w, h, rad = 1.5) => [div().absolute().left(x).top(y).w(w).h(h).rounded(rad).bg(STEEL).border(1.5).border_color(HQ_INK),
  div().absolute().left(x + 2).top(y + 1.5).w(Math.max(0, w - 4)).h(1.2).bg(STEEL_HI)];
// A curtain tied with a star, beside a window of the Kawaii office: x, the top, its height.
const curtain = (x, y, h) => [...paper(x, y, 13, h, "#D9C9F7", 5), div().absolute().left(x + 4).top(y + 3).w(2).h(h - 8).rounded(1).bg("#BEA9EE"),
  div().absolute().left(x + 8.5).top(y + 3).w(1.4).h(h - 8).rounded(1).bg("#EBE0FF")];
const PAPER_FONT = "Comic Sans MS";

export const yHorizon = (H) => snap(snap(H) * 0.3); // where the wall ends and the floor begins

// The time of day from the local clock: the sky, the city, the sun or the moon and the light on the floor follow it.
const PHASES = {
  night: { sky: "#1E2552", glow: "#2A316866", city: ["#2C3160", "#353B70"], dark: "#454B82", pool: "#ffffff07", stars: true, sun: null },
  dawn: { sky: "#7A5C9E", glow: "#F2A97B88", city: ["#4A4677", "#56528A"], dark: "#6A6699", pool: "#ffd9a00b", stars: false, sun: "sun-low" },
  day: { sky: "#86C3EE", glow: "#B9DEF688", city: ["#6F86B8", "#7E95C6"], dark: "#9DB1DA", pool: "#ffffff12", stars: false, sun: "sun" },
  dusk: { sky: "#8A4F7A", glow: "#F08A5D88", city: ["#3D3463", "#4A4072"], dark: "#5C5387", pool: "#ffb38a0b", stars: false, sun: "sun-low" },
};
// NERDLAB: the Kawaii office's softer colors for the same phases.
const PHASES_KW = {
  night: { sky: "#3F3A7C", glow: "#6A5FB066", city: ["#5A4FA0", "#6A5FB4"], dark: "#7C70C4" },
  dawn: { sky: "#B79AD8", glow: "#FFC9A488", city: ["#8F78C0", "#9E88CC"], dark: "#AD98D8" },
  day: { sky: "#9FD8FF", glow: "#D6EEFF88", city: ["#B7A4E6", "#C8B6F0"], dark: "#D6C8F6" },
  dusk: { sky: "#C78AB8", glow: "#FFB4A088", city: ["#7A62AE", "#8A72BC"], dark: "#9C84CC" },
};
export function phaseOf(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  // NERDLAB: the phases follow the day's sunrise and sunset (sun.js), not fixed hours: dawn from half an hour before sunrise to
  // an hour after, dusk from an hour before sunset to half an hour after. `up`: the sun is above the horizon.
  const { rise, set } = sunTimes(date);
  const dawn0 = rise - 0.5, day0 = rise + 1, dusk0 = set - 1, night0 = set + 0.5;
  const name = h >= dawn0 && h < day0 ? "dawn" : h >= day0 && h < dusk0 ? "day" : h >= dusk0 && h < night0 ? "dusk" : "night";
  // How far the sun (dawn to the end of dusk) or the moon (the rest) has crossed the sky, 0 to 1.
  const lit = night0 - dawn0;
  const progress = name === "night" ? (((h - night0) + 24) % 24) / (24 - lit) : (h - dawn0) / lit;
  return { name, h, up: h >= rise && h < set, progress: Math.max(0, Math.min(1, progress)) };
}

// Where everything on the wall is, shared by the drawing and by the clickable spots over it (main.js).
// The season on the wall: Christmas (Dec 1 to Jan 6), Day of the Dead (Oct 28 to Nov 2), Mexican Independence Day (Sep 1 to 16).
export function seasonOf(now = new Date()) {
  const mo = now.getMonth(), dd = now.getDate();
  return mo === 11 || (mo === 0 && dd <= 6) ? "xmas" : (mo === 9 && dd >= 28) || (mo === 10 && dd <= 2) ? "muertos" : mo === 8 && dd <= 16 ? "patrias" : null;
}
// Height of the Christmas pines (office/pine.svg is 80 x 150 units; the left one's right edge is at 0.32 of it).
const pineHeight = (base) => Math.max(110, Math.min(200, base - 8));

export function sceneLayout(W, H, now = new Date()) {
  W = snap(W); H = snap(H);
  const yH = yHorizon(H), base = yH - 8;
  // The right corner: the water cooler, then the snake plant; the radio stands on a shelf above the cooler.
  const plant2 = { x: W - 42, y: base - 92, w: 36, h: 92 };
  const cooler = { x: plant2.x - 30, y: base - 72, w: 22, h: 72 };
  const radio = { x: cooler.x - 3, y: cooler.y - 30, w: 28, h: 22 };
  const shelf = { x: cooler.x - 8, y: radio.y + 21, w: 38, h: 4 };
  const cw = cooler.x, x0 = 42, usable = cw - 12 - x0;
  const two = usable >= 100;
  const gap = two ? Math.max(32, snap(usable * 0.26)) : 0;
  const wA = two ? snap((usable - gap) / 2) : usable, wB = usable - wA - gap;
  const winY = snap(yH * 0.1), winH = snap(yH * 0.58);
  const wins = [{ x: x0, w: snap(wA), seed: 1 }, ...(two ? [{ x: x0 + wA + gap, w: snap(wB), seed: 4 }] : [])].map((o) => ({ ...o, y: winY, h: winH }));
  const buildings = wins.flatMap((wn) => {
    const bw = snap(wn.w / 6);
    return Array.from({ length: 6 }, (_, i) => {
      const bh = snap(14 + rnd(i + wn.seed * 7) * wn.h * 0.5);
      return { x: wn.x + i * bw, y: wn.y + wn.h - bh, w: bw - 2, h: bh, i, seed: wn.seed };
    });
  });
  const cx = two ? x0 + wA + Math.floor(gap / 2) : snap(W * 0.5), cr = Math.min(14, Math.floor(gap / 2) - 2) || 14;
  const rr = Math.max(8, cr);
  const sign = gap >= 44 && base - 48 >= 88 ? { x: cx - 16, y: 48, w: 32, h: 32 } : null;
  // The whiteboard under the windows, between the tree and the water cooler, when there is room. It hangs on the wall, so at
  // Christmas it starts past the left pine instead of running over it.
  const sill = winY + winH + 4, bx = seasonOf(now) === "xmas" ? Math.max(x0 - 2, snap(pineHeight(base) * 0.32) + 4) : x0 - 2, bw = cw - 8 - bx, bh = 18;
  const board = base - sill >= 30 && bw >= 96 ? { x: bx, y: snap(sill + Math.max(6, (base - sill - bh) / 2 - 4)), w: bw, h: bh } : null;
  return { W, H, yH, base, cw, wins, buildings, two, cx, cy: 26, rr, sign, board, cooler, radio, shelf, plant2,
    plant: { x: 0, y: base - 84, w: 36, h: 84 } };
}

// opts: { music, now (Date), spaces: [{ id, name, status, active }], needYou, load, shipped, droop }.
// A boolean is the old signature (music playing).
export function scene(W, H, opts = {}) {
  if (typeof opts === "boolean") opts = { music: opts };
  const Lo = sceneLayout(W, H, opts.now ?? new Date());
  ({ W, H } = Lo);
  const { yH, base, wins, buildings, cx, cy, rr } = Lo;
  const now = opts.now ?? new Date();
  const KW = isKawaii();
  const ph = phaseOf(now), P = KW ? { ...PHASES[ph.name], ...PHASES_KW[ph.name] } : PHASES[ph.name];
  const L = [];
  const HQ = isHQ(), xmasNow = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);

  // Back wall: indigo paper, a lighter band with a rail, a dark skirting and a dark line under the ceiling.
  if (KW) {
    // NERDLAB: the Kawaii wall: lavender, a pale ceiling band, a lighter rail over a darker lower band with little hearts, a pink skirting.
    L.push(r(0, 0, W, yH, "#857EC2"), r(0, 0, W, 8, "#EADFF9"), r(0, 8, W, 3, "#CDBDEB"), r(0, yH - 42, W, 5, "#EADFF9"), r(0, yH - 37, W, 29, "#6F67AC"), r(0, base, W, 8, "#FFD0E2"));
    for (let x = 14, i = 0; x < W - 8; x += 44, i++) L.push(pic(i % 2 ? "star" : "sticker-heart", x, yH - 28 + (i % 2) * 3, 9, 9));
  } else if (!HQ) L.push(r(0, 0, W, yH, "#3A3F6E"), r(0, 0, W, 6, "#262A52"), r(0, yH - 42, W, 5, "#5A61A0"), r(0, yH - 37, W, 29, "#454B82"), r(0, base, W, 8, "#23264A"));
  else {
    // NERDLAB: the HQ wall: steel panels (seams with rivets), a pipe under the ceiling, a steel rail and a dark skirting.
    L.push(r(0, 0, W, yH, "#2B2E52"));
    for (let x = 64; x < W; x += 64) {
      L.push(r(x, 14, 1.5, yH - 56, "#1E2142"), r(x + 1.5, 14, 1, yH - 56, "#3A3E6B"));
      for (const y of [18, yH - 47]) L.push(...[-4, 4].map((d) => div().absolute().left(x + d).top(y).size(2.2).rounded_full().bg("#4C5288")));
    }
    L.push(r(0, 0, W, 8, "#1A1C36"), r(0, 8, W, 5, "#4A4F7A"), r(0, 8, W, 1.2, "#7A80B0"), r(0, 13, W, 1, HQ_INK));
    for (let x = 36; x < W; x += 128) L.push(div().absolute().left(x).top(6).w(6).h(9).rounded(1).bg("#3A3E6B").border(1).border_color(HQ_INK));
    L.push(r(0, yH - 42, W, 5, "#4C5288"), r(0, yH - 42, W, 1, "#7A80B0"), r(0, yH - 37, W, 29, "#33375F"), r(0, base - 2, W, 2, "#F2C94C44"), r(0, base, W, 8, "#1A1C36"));
  }

  // Where the sun or the moon is: it crosses both windows from left to right as the hours go by, highest at midday or midnight.
  const span = wins.reduce((n, wn) => n + wn.w - 20, 0);
  let along = ph.progress * span;
  const bodyWin = wins.find((w) => { if (along <= w.w - 20) return true; along -= w.w - 20; return false; }) ?? wins[wins.length - 1];
  const bodyX = bodyWin.x + 10 + Math.min(along, bodyWin.w - 20), bodyY = bodyWin.y + 14 + (1 - Math.sin(Math.PI * ph.progress)) * bodyWin.h * 0.3;

  // NERDLAB: what crosses the sky (visitors.js): one copy per window, all on the same path in office units, each clipped by its
  // window, so it passes behind the wall between them. Herdr's transition carries it from one side to the other.
  const x0w = wins[0].x, x1w = wins[wins.length - 1].x + wins[wins.length - 1].w;
  const flyers = (opts.visitors ?? []).filter((v) => ["birds", "plane", "ufo"].includes(v.kind));
  // NERDLAB: the weather (visitors.js): a gray cloud drifts over the sun, rain or snow while the spell lasts.
  const weather = (opts.visitors ?? []).find((v) => v.kind === "weather") ?? null;
  const covered = Boolean(weather) && weather.x === "sun", wet = covered && weather.weather !== "cloudy";
  const flurries = (opts.visitors ?? []).filter((v) => v.kind === "snow");
  const span2 = x1w - x0w;
  const flyer = (v, wn) => {
    const r2 = v.dir < 0 ? "l" : "r";
    const body = v.kind === "birds"
      ? [[0, 2], [7, 4.5], [13, 0]].map(([x, y], i) => pic("bird", x, y, 6, 3).loop("height", { from: 3, to: 1, period: 240 + i * 50, easing: "ease-in-out" }))
      : v.kind === "plane"
        ? [pic(`plane-${r2}`, 0, 0, 26, 7), ...(P.sun === "sun" ? [] : [div().absolute().left(v.dir < 0 ? 24 : 1).top(0).size(1.6).rounded_full().bg("#FF5A5A").loop("opacity", { from: 0.1, to: 1, period: 700, easing: "linear" })])]
        : [div().absolute().left(0).top(0).w(18).h(10).child(pic("ufo", 0, 0, 18, 10)).loop("top", { from: 0, to: -2, period: 900, easing: "ease-in-out" })];
    return div().id(`${v.id}-${wn.seed}`).absolute().left((v.x === "L" ? x0w - 40 : x1w + 10) - wn.x).top(Math.round(v.y * wn.h)).w(26).h(12)
      .transition("left", { duration: Math.max(16, v.dur), easing: "linear" }).children(body);
  };

  // Windows onto the city: a cream frame, the sky of the hour with a glow low down, stars and the moon at night, clouds and the sun by day.
  for (const wn of wins) {
    L.push(...(HQ ? steel(wn.x - 6, wn.y - 6, wn.w + 12, wn.h + 12, 2) : paper(wn.x - 5, wn.y - 5, wn.w + 10, wn.h + 10, KW ? "#FFFFFF" : CREAM, KW ? 7 : 2)));
    const sky = [r(0, wn.h * 0.55, wn.w, wn.h * 0.45, P.glow)];
    // NERDLAB: in the HQ, two searchlights sweep the sky from the city at dusk and at night (svgs turned natively).
    if (HQ && (P.stars || ph.name === "dusk")) for (const j of [0, 1]) sky.push(svg(`${officeDir()}/beam.svg`).absolute()
      .left(Math.round(wn.w * (j ? 0.7 : 0.24)) - 13).top(-Math.round(wn.h * 0.25)).w(26).h(Math.round(wn.h * 1.25)).text_color("#FFF1A88C")
      .loop("rotate", { from: j ? -10 : -28, to: j ? 28 : 10, period: 7000 + j * 2600 + wn.seed * 900, easing: "ease-in-out", pivot: [0.5, 1] }));
    // NERDLAB: and at Christmas it snows over the city: each flake falls one way (a sequence), from its own start.
    if ((HQ || KW) && xmasNow) for (let i = 0; i < 12; i++) {
      const f = rnd(i * 3 + wn.seed * 11), x = Math.floor(rnd(i * 5 + wn.seed) * (wn.w - 3)), y0 = -4 + f * (wn.h + 6);
      sky.push(div().absolute().left(x).top(-4).size(i % 3 ? 1.6 : 2.4).rounded_full().bg("#FFFFFF")
        .sequence("top", { keys: [[0, y0], [1 - f, wn.h + 2], [1 - f, -4], [1, y0]], period: 5200 + (i % 4) * 1300 })
        .loop("left", { from: x, to: x + 3, period: 1700 + (i % 3) * 500 }));
    }
    if (P.stars) for (let i = 0; i < 5; i++) sky.push(pic("star", 5 + i * Math.floor((wn.w - 14) / 4), 5 + Math.floor(rnd(i + wn.seed) * wn.h * 0.28), 7, 7)
      .loop("opacity", { from: 0.35, to: 1, period: 1500 + i * 400, easing: "ease-in-out" }));
    if (ph.name === "day") sky.push(div().absolute().left(0).top(8 + wn.seed * 2).w(wn.w).h(14)
      .child(pic("cloud", wn.w * 0.12, 0, 30, 14).loop("left", { from: wn.w * 0.12, to: wn.w * 0.45, period: 24000 + wn.seed * 4000, easing: "ease-in-out" })));
    if (wn === bodyWin && (!P.sun || ph.up)) sky.push(P.sun ? pic(P.sun, bodyX - wn.x - 16, bodyY - wn.y - 16, 32, 32) : pic("moon", bodyX - wn.x - 10, bodyY - wn.y - 10, 20, 20));
    sky.push(...flyers.map((v) => flyer(v, wn))); // NERDLAB
    // NERDLAB: the weather in this window: a grayer sky in rain or snow, the cloud over the sun, rain flickering, falling snow.
    if (wet) sky.push(r(0, 0, wn.w, wn.h, "#5E6A8066"));
    if (weather) sky.push(div().id(`${weather.id}-${wn.seed}`).absolute()
      .left((weather.x === "L" ? x0w - 80 : weather.x === "R" ? x1w + 10 : bodyX - 36) - wn.x).top(Math.round(bodyY - 19 - wn.y)).w(72).h(36)
      .transition("left", { duration: Math.max(16, weather.dur), easing: "ease-in-out" }).child(pic("cloud-gray", 0, 0, 72, 36)));
    if (wet && weather.weather === "rain") for (let i = 0; i < 14; i++) sky.push(r(Math.floor(rnd(i * 3 + wn.seed) * (wn.w - 2)), Math.floor(rnd(i * 7 + wn.seed) * (wn.h - 8)), 0.8, 7, "#D5E0F2")
      .loop("opacity", { from: 0, to: 0.9, period: 260 + (i % 5) * 110, easing: "linear" }));
    for (const v of flurries) v.flakes.forEach((fl, i) => sky.push(div().id(`${v.id}-${i}-${wn.seed}`).absolute()
      .left(x0w + fl.f * span2 - wn.x + (v.y === "bottom" ? fl.drift : 0)).top(v.y === "bottom" ? wn.h + 4 : -4).size(fl.size).rounded_full().bg("#FFFFFF")
      .transition("left", { duration: Math.max(16, v.dur), easing: "linear" }).transition("top", { duration: Math.max(16, v.dur), easing: "linear" })));
    L.push(div().absolute().left(wn.x).top(wn.y).w(wn.w).h(wn.h).overflow_hidden().bg(P.sky).children(sky));
  }

  // The city: one building per space (in the order of the spaces list, as many as there are buildings). A space with an agent at
  // work is lit up, one that needs you blinks a red light on its roof, one that shipped shows a green one; the floor you are on
  // has a blue roof line. The other buildings keep a few lights at night.
  const spaceList = opts.spaces ?? [];
  for (const b of buildings) {
    const k = buildings.indexOf(b), sp = spaceList[k] ?? null, st = sp?.status ?? null;
    L.push(r(b.x, b.y, b.w, b.h, P.city[b.i % 2]));
    if (sp?.active) L.push(r(b.x, b.y, b.w, 2, th().ansi4));
    const cols = Math.max(1, Math.floor((b.w - 2) / 6)), rows = Math.max(1, Math.min(5, Math.floor((b.h - 5) / 9)));
    for (let q = 0; q < rows * cols; q++) {
      const lx = b.x + 2 + (q % cols) * 6, ly = b.y + 5 + Math.floor(q / cols) * 9;
      const seed = rnd(q + b.i * 13 + b.seed * 5);
      const on = st === "working" ? seed > 0.2 : st === "blocked" ? seed > 0.5 : st ? q === 0 : P.stars ? seed > 0.65 : false;
      const win = div().absolute().left(lx).top(ly).w(4).h(4.5).rounded(0.5).bg(on ? "#F9D86A" : P.dark);
      L.push(!on ? win : win.loop("opacity", { from: st === "working" ? 0.45 : 0.6, to: 1, period: st === "working" ? 700 + ((q * 137 + b.i * 61) % 600) : 2000 + q * 700, easing: "ease-in-out" }));
    }
    if (st === "blocked") L.push(div().absolute().left(b.x + Math.floor(b.w / 2) - 3).top(b.y - 6).size(6).rounded_full().bg("#E5484D").loop("opacity", { from: 0.2, to: 1, period: 480, easing: "linear" }));
    else if (st === "done") L.push(div().absolute().left(b.x + Math.floor(b.w / 2) - 3).top(b.y - 6).size(6).rounded_full().bg("#46A758"));
  }
  // the middle bar of each window and its sill
  for (const wn of wins) L.push(...(HQ ? [r(wn.x + wn.w / 2 - 2, wn.y, 4, wn.h, HQ_INK), r(wn.x + wn.w / 2 - 1, wn.y, 2, wn.h, STEEL), ...steel(wn.x - 9, wn.y + wn.h + 4, wn.w + 18, 6, 1)]
    : KW ? [r(wn.x + wn.w / 2 - 1.5, wn.y, 3, wn.h, "#FFFFFF"), ...paper(wn.x - 8, wn.y + wn.h + 4, wn.w + 16, 5, "#FFD0E2", 2.5),
      ...curtain(wn.x - 15, wn.y - 8, wn.h + 10), ...curtain(wn.x + wn.w + 2, wn.y - 8, wn.h + 10), pic("star", wn.x - 12, wn.y + wn.h * 0.55, 8, 8), pic("star", wn.x + wn.w + 5, wn.y + wn.h * 0.55, 8, 8)]
      : [r(wn.x + wn.w / 2 - 1.5, wn.y, 3, wn.h, CREAM), ...paper(wn.x - 8, wn.y + wn.h + 4, wn.w + 16, 5, "#D8CBA8", 1)]));
  // NERDLAB: the HQ's owl on the last sill: now and then it turns its head one way, then the other, and it blinks.
  if (HQ || KW) {
    const lw = wins[wins.length - 1], ow = 18, oh = 21.6, ox = lw.x + lw.w - ow - 2, oy = lw.y + lw.h + 5 - oh;
    const head = (name) => pic(name, ox, oy, ow, oh).sequence("rotate", { keys: [[0, 0], [0.55, 0], [0.6, -18], [0.74, -18], [0.8, 14], [0.9, 14], [0.95, 0]],
      period: 11000, easing: "ease-in-out", pivot: [0.5, 25 / 48] });
    L.push(pic("owl-body", ox, oy, ow, oh), head("owl-head"), head("owl-head-blink").sequence("opacity", { keys: [[0, 0], [0.3, 1], [0.33, 0]], easing: "step", period: 4300 }));
  }

  // The clock between the windows shows the real time: a white face, four ticks, and the hands drawn as rows of dots.
  const hand = (len, ang, t) => {
    const o = [];
    for (let s = 0; s <= len; s += 1) o.push(div().absolute().left(cx + Math.sin(ang) * s - t / 2).top(cy - Math.cos(ang) * s - t / 2).size(t).rounded_full().bg(INK));
    return o;
  };
  const mins = now.getMinutes(), hrs = (now.getHours() % 12) + mins / 60;
  L.push(div().absolute().left(cx - rr + 1).top(cy - rr + 1.5).size(rr * 2).rounded_full().bg("#00000038"),
    div().absolute().left(cx - rr).top(cy - rr).size(rr * 2).rounded_full().bg("#FFFFFF").border(HQ || KW ? 3 : 2).border_color(HQ ? STEEL : KW ? "#FF9DBE" : INK),
    ...[0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 2, d = rr - 4.5; return div().absolute().left(cx + Math.sin(a) * d - 1).top(cy - Math.cos(a) * d - 1).size(2).bg(INK); }),
    ...hand(rr - 5, (mins / 60) * 2 * Math.PI, 1.8), ...hand(Math.max(3, rr - 8), (hrs / 12) * 2 * Math.PI, 2.6),
    div().absolute().left(cx - 1.75).top(cy - 1.75).size(3.5).rounded_full().bg("#E5484D"));

  // The sign under the clock: a red card with how many agents are waiting on you. Nothing when nobody is; the board has the rest.
  if (Lo.sign && (opts.needYou ?? 0) > 0) {
    const { x, y, w, h } = Lo.sign, n = opts.needYou;
    L.push(div().absolute().left(x - 3).top(y - 3).w(w + 6).h(h + 6).rounded(4).bg("#E5484D55").loop("opacity", { from: 0.2, to: 1, period: 900, easing: "ease-in-out" }),
      pic("sign", x, y, w, h),
      div().absolute().left(x).top(y + 2).w(w).h(h - 12).flex().items_center().justify_center().font_family(PAPER_FONT).font_bold().text_size(n > 9 ? 12 : 15).text_color("#FFFFFF").child(n > 99 ? "99+" : String(n)),
      div().absolute().left(x).top(y + h - 12).w(w).h(9).flex().items_center().justify_center().font_family(PAPER_FONT).font_bold().text_size(6).text_color("#FFFFFF").child("WAITING"));
  }

  // No room for the sign (a narrow office): the count rides on the clock as a small red badge instead.
  if (!Lo.sign && (opts.needYou ?? 0) > 0) {
    const n = opts.needYou, bx = cx + rr - 6, by = cy + rr - 8;
    L.push(div().absolute().left(bx).top(by).w(12).h(10).rounded(2).bg("#E5484D").loop("opacity", { from: 0.4, to: 1, period: 900, easing: "ease-in-out" }),
      div().absolute().left(bx).top(by).w(12).h(10).flex().items_center().justify_center().font_family(PAPER_FONT).font_bold().text_size(7.5).text_color("#FFFFFF").child(n > 9 ? "9+" : String(n)));
  }

  // NERDLAB: the season on the wall, under the ceiling (away from the clock): Christmas (Dec 1 to Jan 6) a garland with blinking
  // bulbs, Christmas pines in both corners and snow some days; Day of the Dead (Oct 28 to Nov 2) paper banners and an altar with a candle;
  // Mexican Independence Day (Sep 1 to 16) tricolor pennants.
  const season = seasonOf(now);
  const clear = (x, w) => x + w < cx - rr - 3 || x > cx + rr + 3;
  if (season === "xmas") {
    L.push(r(0, 8, W, 1.5, "#2F7A45"));
    for (let x = 2; x < W; x += 8) L.push(div().absolute().left(x).top(4.5).w(9).h(7).rounded_full().bg(x % 16 ? "#3E9B55" : "#2F7A45"));
    for (let x = 22; x < W; x += 56) L.push(div().absolute().left(x).top(6).w(6).h(5).rounded(1.5).bg("#D62839"), div().absolute().left(x + 2).top(10).w(2).h(4).bg("#B01E2E"));
    ["#E5484D", "#F2C94C", "#5B8DEF", "#46A758"].forEach((c, j) => { for (let x = 6 + j * 11; x < W; x += 44) if (clear(x, 3)) L.push(div().absolute().left(x).top(12).size(3).rounded_full().bg(c)
      .loop("opacity", { from: 0.25, to: 1, period: 700 + j * 260, easing: "ease-in-out" })); });
  } else if (season === "muertos" || season === "patrias") {
    const colors = season === "muertos" ? ["#E5487A", "#F28C1E", "#8B5CF6", "#46A758", "#3B82F6", "#F2C94C"] : ["#1F8A4C", "#F4F1EA", "#D62839"];
    L.push(r(0, 7, W, 1, "#E8D6B5"));
    for (let x = 3, i = 0; x < W - 6; x += season === "muertos" ? 14 : 11, i++) if (clear(x, 12))
      L.push(svg(`${officeDir()}/${season === "muertos" ? "picado" : "pennant"}.svg`).absolute().left(x).top(8).w(season === "muertos" ? 12 : 10).h(season === "muertos" ? 14 : 12)
        .text_color(colors[i % colors.length]).loop("top", { from: 8, to: 9.5, period: 1800 + (i % 4) * 300, easing: "ease-in-out" }));
  }
  if (season === "muertos") {
    // On the first window's sill, where the agents' heads don't hide it.
    const ox = wins[0].x + 4, oy = wins[0].y + wins[0].h + 4 - 30;
    L.push(pic("ofrenda", ox, oy, 34, 30), div().absolute().left(ox + 5).top(oy + 7).w(3).h(6).rounded_full().bg("#FFC23D")
      .loop("opacity", { from: 0.65, to: 1, period: 340, easing: "linear" }));
  }

  // The little tree in the left corner grows with the work shipped today: a new branch at 1, 4, 8, 13, 19 and 26 tasks, blossoms
  // from 30. While someone has waited on you for a long time it droops: the branches sag and the leaves yellow.
  const shipped = Math.max(0, opts.shipped ?? 0), droop = Boolean(opts.droop);
  const stage = 1 + [1, 4, 8, 13, 19, 26].filter((n) => shipped >= n).length;
  // NERDLAB: a big Christmas pine (office/pine.svg, 80 x 150 units, its trunk at x 40) with its left edge at `px`, standing on the
  // floor: baubles, gold tinsel, a star and blinking bulbs along the tinsel. At Christmas one stands in each corner, half of it
  // past the edge.
  const pineH = pineHeight(Lo.base), pk = pineH / 150;
  const pine = (px) => {
    const py = Lo.base + 4 - pineH;
    L.push(pic("pine", px, py, 80 * pk, pineH));
    // Along each tier's tinsel (a curve from y to y + 7 at the middle and back, half width hw), in tree units.
    const bulbs = [[106.5, 21.7], [79.2, 17.4], [53.4, 12.2], [29.7, 7.8]].flatMap(([y, hw]) => Array.from({ length: 8 }, (_, i) => {
      const t = (i + 1) / 9;
      return [40 - hw + 2 * hw * t, y + 14 * t * (1 - t) + 1.8];
    }));
    bulbs.forEach(([x, y], i) => { const bx = px + x * pk; if (bx > 0 && bx < W) L.push(div().absolute().left(bx - 1.4).top(py + y * pk - 1.4).size(2.8).rounded_full()
      .bg(["#FF5A5A", "#FFD23F", "#7FB2FF", "#FFFFFF", "#7CE38B"][i % 5]).loop("opacity", { from: 0.15, to: 1, period: 500 + (i % 7) * 150, easing: "ease-in-out" })); });
  };
  // NERDLAB: at Christmas the pine takes the little tree's place (the clock still has today's count).
  if (season === "xmas") pine(pineH * 0.32 - 80 * pk);
  else L.push(pic(`tree-${stage}${droop ? "-droop" : stage === 7 && shipped >= 30 ? "-bloom" : ""}`, Lo.plant.x + 2, Lo.plant.y, Lo.plant.w, Lo.plant.h));

  // The right corner: the water cooler (a bubble rises in its jug now and then), the shelf with the radio (notes float out while
  // the music plays) and the snake plant.
  const { cooler: c, radio: rd, shelf: sh, plant2: p2 } = Lo;
  // NERDLAB: at Christmas a big pine stands in the corner instead of the snake plant, half of it past the right edge and behind
  // the cooler.
  if (season === "xmas") pine(W - pineH * 0.32);
  L.push(pic("cooler", c.x, c.y, c.w, c.h),
    // Loop values are kept small and relative to a normally placed lane: Herdr doesn't scale loop values by the zoom.
    div().absolute().left(c.x + 10).top(c.y + 3).w(2).h(18).child(div().absolute().left(0).top(16).size(2.5).rounded_full().bg("#E6F2FB").loop("top", { from: 16, to: 0, period: 2600, easing: "ease-in" })),
    ...paper(sh.x, sh.y, sh.w, sh.h, KW ? "#F4E3F2" : "#B07A48", 1),
    pic("radio", rd.x, rd.y, rd.w, rd.h));
  if (opts.music) L.push(...[0, 1].map((i) => div().absolute().left(rd.x + 18 + i * 7).top(rd.y - 14).w(8).h(12)
    .child(div().absolute().left(0).top(0).text_size(10).text_color(th().ansi3).child(i ? "♫" : "♪").loop("top", { from: 2, to: -2, period: 900 + i * 300, easing: "ease-in-out" }))
    .loop("opacity", { from: 0.25, to: 1, period: 1100 + i * 400, easing: "ease-in-out" })));
  // NERDLAB: in the HQ the radio crackles while it plays: a BZZT! flashes beside it now and then.
  if (HQ && opts.music) L.push(pic("bzzt", rd.x - 27, rd.y - 6, 30, 12).sequence("opacity", { keys: [[0, 1], [0.16, 0]], easing: "step", period: 2600 })
    .loop("left", { from: rd.x - 28, to: rd.x - 26, period: 120, easing: "linear" }));
  if (season !== "xmas") L.push(pic("snake", p2.x, p2.y, p2.w, p2.h));

  // A striped carpet, a shadow along the wall, and a pool of window light under each window.
  if (KW) {
    // NERDLAB: the Kawaii floor: light rose wooden planks (it sits beside the light pink panels), a seam along each and a few joints.
    L.push(r(0, yH, W, H - yH, "#E2B4CD"));
    for (let y = yH + 14, i = 0; y < H; y += 22, i++) {
      L.push(r(0, y, W, 1.5, "#00000024"), r(0, y + 1.5, W, 1, "#FFFFFF10"));
      for (let x = (i % 3) * 70 + 40; x < W; x += 210) L.push(r(x, y - 22, 1.2, 22, "#0000001E"));
    }
  } else if (!HQ) {
    L.push(r(0, yH, W, H - yH, "#5C4A63"));
    for (let y = yH + 18; y < H; y += 26) L.push(r(0, y, W, 2, "#00000018"));
  } else {
    // NERDLAB: the HQ floor: big purple tiles.
    L.push(r(0, yH, W, H - yH, "#3B3662"));
    for (let y = yH + 16; y < H; y += 22) L.push(r(0, y, W, 1.5, "#00000026"));
    for (let x = 22; x < W; x += 44) L.push(r(x, yH, 1.5, H - yH, "#0000001C"));
  }
  L.push(r(0, yH, W, 6, "#00000030"));
  // NERDLAB: the light follows the sun (or the moon): it slants away from it (to the right in the morning, straight at midday,
  // to the left in the evening) and reaches further across the floor the lower it is.
  const half = (x1w - x0w) / 2;
  const slant = Math.round(Math.max(-1, Math.min(1, (x0w + half - bodyX) / half)) * 7), rows = Math.round(5 + (1 - Math.sin(Math.PI * ph.progress)) * 6);
  // NERDLAB: a cloud over the sun takes the light off the floor, slowly.
  L.push(div().id("nerds-pools").absolute().left(0).top(0).w(W).h(H).opacity(covered ? 0.12 : 1).transition("opacity", { duration: 4000, easing: "ease-in-out" })
    .children(wins.flatMap((wn) => Array.from({ length: rows }, (_, i) => r(wn.x + Math.round(wn.w * 0.075) + i * slant, yH + 8 + i * 8, Math.round(wn.w * 0.85), 8, P.pool)))));

  // NERDLAB: the lady (visitors.js) walks along the wall on the carpet, behind the desks: a bob and swapping legs while she walks,
  // a glass of water at the cooler, and drops from her watering can over a plant.
  for (const v of (opts.visitors ?? []).filter((x) => x.kind === "lady")) {
    const d = v.dir < 0 ? "l" : "r", walking = v.pose === "walk";
    const legs = walking
      ? [pic(`lady-legs-a-${d}`, 0, 0, 64, 84).loop("opacity", { from: 1, to: 0, period: 520, easing: "linear" }), pic(`lady-legs-b-${d}`, 0, 0, 64, 84).loop("opacity", { from: 0, to: 1, period: 520, easing: "linear" })]
      : [pic(`lady-legs-b-${d}`, 0, 0, 64, 84)];
    const drops = v.pose === "water"
      ? [0, 1, 2].map((i) => div().absolute().left((d === "r" ? 62 : 1) + i * 1.5 * (d === "r" ? 1 : -1)).top(42).w(2).h(30)
        .child(div().absolute().left(0).top(0).size(1.8).rounded_full().bg("#7FC8F8").loop("top", { from: 0, to: 26, period: 520 + i * 130, easing: "ease-in" })))
      : [];
    const figure = div().absolute().left(0).top(0).w(64).h(84).children([...legs, pic(`lady-${walking ? "walk" : v.pose}-${d}`, 0, 0, 64, 84)]);
    L.push(div().id(v.id).absolute().left(ladySpot(v.x, Lo) - 12).top(yH + 6 - LADY_H).w(64).h(84)
      .transition("left", { duration: Math.max(16, v.dur), easing: "linear" })
      .child(walking ? figure.loop("top", { from: 0, to: -1.5, period: 260, easing: "ease-in-out" }) : figure)
      .children(drops));
  }

  // NERDLAB: the kitten (visitors.js) plays along the back of the office: trotting legs while it moves, a leap at the
  // butterfly fluttering ahead of it (which flies up out of reach), paws at its ball of yarn, a sit, or a nap with its z's.
  for (const v of (opts.visitors ?? []).filter((x) => x.kind === "cat" && x.pose !== "desknap")) {
    const d = v.dir < 0 ? "l" : "r", moving = v.pose === "run" || v.pose === "walk", beat = v.pose === "run" ? 300 : 480;
    const cat = (p) => pic(`cat-${p}-${d}`, 0, 0, CAT_W, CAT_H);
    const figure = div().absolute().left(0).top(0).w(CAT_W).h(CAT_H).children(moving
      ? [cat("walk-a").loop("opacity", { from: 1, to: 0, period: beat, easing: "linear" }), cat("walk-b").loop("opacity", { from: 0, to: 1, period: beat, easing: "linear" })]
      : [cat(v.pose)]);
    const ahead = (w) => (v.dir < 0 ? -w - 2 : CAT_W + 2);
    const extra = [];
    if (v.play === "yarn") {
      const ball = div().absolute().left(0).top(0).w(8).h(8).child(pic("yarn", 0, 0, 8, 8));
      extra.push(div().absolute().left(ahead(8) - (v.pose === "bat" ? 6 * Math.sign(v.dir) : 0)).top(CAT_H - 8).w(8).h(8)
        .child(v.pose === "bat" ? ball.loop("top", { from: 0, to: -5, period: 380, easing: "ease-out" }).loop("left", { from: 0, to: 5 * Math.sign(v.dir), period: 760, easing: "ease-in-out" }) : ball));
    }
    if (v.play === "butterfly") {
      const wings = pic("butterfly", 0, 0, 8, 6).loop("height", { from: 6, to: 2, period: 170, easing: "ease-in-out" });
      extra.push(div().id(`${v.id}-fly`).absolute().left(ahead(8)).top(v.pose === "leap" ? -30 : -12).w(8).h(6).transition("top", { duration: 500, easing: "ease-out" })
        .child(div().absolute().left(0).top(0).w(8).h(6).child(wings).loop("top", { from: 0, to: -5, period: 900, easing: "ease-in-out" }).loop("left", { from: 0, to: 3, period: 1300, easing: "ease-in-out" })));
    }
    if (v.pose === "sleep") extra.push(...[0, 1, 2].map((i) => div().absolute().left((v.dir < 0 ? 2 : 22) + i * 3).top(6 - i * 5).text_size(5 + i).font_bold().text_color(th().terminal_foreground).child("z")
      .loop("opacity", { from: 0.1, to: 1, period: 1400 + i * 400, easing: "ease-in-out" })));
    const move = v.pose === "leap" ? { from: 0, to: -9, period: 800, easing: "ease-in-out" } : v.pose === "bat" ? { from: 0, to: -1, period: 380, easing: "ease-in-out" }
      : moving ? { from: 0, to: v.pose === "run" ? -2 : -1, period: beat, easing: "ease-in-out" } : null;
    const x = catSpot(v.x, Lo), sillOf = wins.find((wn) => x + CAT_W / 2 >= wn.x - 8 && x + CAT_W / 2 <= wn.x + wn.w + 8) ?? wins[0];
    const y = v.y === "sill" ? sillOf.y + sillOf.h + 5 - CAT_H : v.y === "radio" ? rd.y + 5 - CAT_H : yH + 9 - CAT_H;
    L.push(div().id(v.id).absolute().left(x).top(y).w(CAT_W).h(CAT_H)
      .transition("left", { duration: Math.max(16, v.dur), easing: "linear" }).transition("top", { duration: 450, easing: "ease-out" })
      .child(move ? figure.loop("top", move) : figure)
      .children(extra));
  }

  // NERDLAB: at dusk and night the room is dim; the desks (main.js, drawn over this) have their lamps on.
  if (ph.name === "night" || ph.name === "dusk") L.push(r(0, 0, W, H, ph.name === "night" ? (KW ? "#1A0F4040" : "#060A2070") : (KW ? "#2A184A1C" : "#0A0F2A38")));

  return div().absolute().left(0).top(0).w(W).h(H).overflow_hidden().children(L);
}

// Where each desk stands: x as a fraction of the width, y of the floor. Two staggered columns.
export const SLOTS = [
  [0.27, 0.0], [0.74, 0.1], [0.27, 0.62], [0.74, 0.72], [0.27, 1.0], [0.74, 1.0],
];
