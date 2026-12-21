// The Kawaii pets style's office props and effects, drawn flat and pastel with the pets' plum outline (kawaii-draw.mjs).
// The office files keep the names scene.js looks for in an office folder, so the same scene draws them. Used by
// build-kawaii.mjs. Every cast layer keeps the paper canvas (0 -12 120 116).

import { draw, ROOT } from "./kawaii-draw.mjs";

const { G, S, P, L, E, C, n, heart, sparkle, INK, mix, lighter } = draw;
const doc = (body, viewBox, defs = "") => `<svg xmlns="http://www.w3.org/2000/svg" ${ROOT} viewBox="${viewBox}">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>\n`;
const CAST_VB = "0 -12 120 116";
const mirrorBox = (body, w) => G(body, `translate(${w} 0) scale(-1 1)`);

// ---------- the desk props (the cast folder's root) ----------
export function castProps() {
  const out = {};
  const put = (name, body, vb = CAST_VB) => (out[name] = doc(body, vb));
  put("chair", S("M35 49 H85 Q91 49 91 55 V80 Q91 89 82 89 H38 Q29 89 29 80 V55 Q29 49 35 49Z", "#B8A2EA", 1.6) + S("M40 54 H80 Q84 54 84 58 V80 Q84 85 80 85 H40 Q36 85 36 80 V58 Q36 54 40 54Z", "#D3C3F6", 1) +
    S("M27 70 h9 v16 h-9 a3 3 0 0 1 -3 -3 v-10 a3 3 0 0 1 3 -3Z", "#B8A2EA", 1.4) + S("M93 70 h-9 v16 h9 a3 3 0 0 0 3 -3 v-10 a3 3 0 0 0 -3 -3Z", "#B8A2EA", 1.4));
  put("laptop", S("M47 61 H73 Q77 61 77 65 V80 Q77 84 73 84 H47 Q43 84 43 80 V65 Q43 61 47 61Z", "#FFE9F3", 1.5) + S("M43 81.4 H77 V82.4 Q77 84.4 74.6 84.4 H45.4 Q43 84.4 43 82.4Z", "#E6CCF0", 1.2) + L("M46 64.4 H52", 1.2, "#FFFFFF"));
  put("laptop-closed", S("M45 81 H75 Q78 81 78 82.8 Q78 84.6 75 84.6 H45 Q42 84.6 42 82.8 Q42 81 45 81Z", "#FFE9F3", 1.4));
  put("lamp", P("M7 66 L23 66 L34 83 L-4 83Z", "#FFF1B8", ' opacity=".45"') + E(15, 82.4, 7, 1.9, "#E4D2F4", 1.3) + L("M15 82 L19 71.5 L13.5 66", 2.8, INK) + L("M15 82 L19 71.5 L13.5 66", 1.1, "#FFFFFF") +
    S("M8 65 L18.5 65 L22 71 L4.5 71Z", "#FFD65C", 1.4) + C(13, 71.4, 2.2, "#FFF6D0"));
  const sock = (x, y, w) => S(`M${x} ${y} h${w} v13 a3 3 0 0 1 -3 3 h-${w - 3} q-3 0 -3 -3Z`, "#FFFFFF", 1.4);
  const leg = (dx, lean) => G(sock(44 + dx, 86, 12) + P(`M${44 + dx} 94 h12 v3 h-12Z`, "#FF9DBE") + E(50 + dx, 101.4, 7, 2.6, "#FFFFFF", 1.4), lean ? `rotate(${lean} ${50 + dx} 86)` : "");
  put("legs", leg(0, 0) + leg(18, 0));
  put("legs-a", leg(0, 9) + leg(18, -9));
  put("legs-b", leg(0, -9) + leg(18, 9));
  put("bags", L("M47 47.6 Q52.5 50.6 58 47.6 M62 47.6 Q67.5 50.6 73 47.6", 1.5, "#8A6AA8", ' opacity=".5"'));
  put("steam", [86, 90.5].map((x) => L(`M${x} 66 Q${x - 3} 61 ${x} 56 Q${x + 3} 51 ${x} 46`, 1.8, "#FFFFFF", ' opacity=".85"')).join(""));

  // Waiting for you: a round speech bubble with a tail toward the head, and a "!?" inside (cutout.js blinks the "!?").
  put("bubble", S("M97 -3 C108 -3 113.5 2 113.5 8 C113.5 15 108 19.5 97 19.5 C95 19.5 93 19.3 91.3 19 L84 25 L86.5 17 C82 14.5 80.5 11.5 80.5 8 C80.5 2 86 -3 97 -3Z", "#FFFFFF", 1.5));
  put("bang", L("M92.6 1.2 V9.2", 2.8, "#FF5C8A") + C(92.6, 13, 1.5, "#FF5C8A") + L("M99.5 4 Q99.5 0.6 103 0.6 Q106.6 0.6 106.6 4 Q106.6 6.8 103 8 V9.6", 2.4, "#FF5C8A") + C(103, 13, 1.4, "#FF5C8A"));
  for (const [k, j] of [["a", 0], ["b", 1]]) put(`fx-alarm-${k}`, [[26, 16, -1, -1], [22, 28, -1, 0], [94, 12, 1, -1], [98, 24, 1, 0]]
    .map(([x, y, dx, dy]) => L(`M${n(x + dx * j)} ${n(y + dy * j)} l${dx * 4.4} ${dy * 3.6 - (dy ? 0 : 0.8)}`, 1.7, "#FF8FB1")).join(""));
  put("fx-sweat", [[33, 22, 1], [28.5, 31, 0.8]].map(([x, y, s]) => S(`M${x} ${y} q${n(-3 * s)} ${n(4.5 * s)} 0 ${n(6.5 * s)} q${n(3 * s)} ${n(-2 * s)} 0 ${n(-6.5 * s)}Z`, "#A8DCFF", 0.9)).join(""));
  // Typing: little hearts and sparkles pop beside the laptop, one side then the other.
  put("fx-tap-a", heart(100, 52, 2.6) + sparkle(106, 44, 2.6) + L("M95 58 l3 -2.4", 1.2, "#FF8FB1"));
  put("fx-tap-b", sparkle(14, 54, 2.8, "#BFE6FF") + heart(20, 46, 2.3, "#FFB8D2") + L("M25 60 l-3 -2.4", 1.2, "#8FC8F4"));
  // Finished: a green check badge with twinkles (two frames), and a little pastel confetti.
  for (const [k, big] of [["a", 1], ["b", 0.82]]) put(`fx-done-${k}`, S("M82 -5 H98 Q102 -5 102 -1 V11 Q102 15 98 15 H82 Q78 15 78 11 V-1 Q78 -5 82 -5Z", "#7FDDA4", 1.6) + L("M83 5.4 L88 10.4 L97 0", 3.6, "#FFFFFF") +
    sparkle(106, 2, 3.4 * big, "#FFE98A") + sparkle(74, 14, 2.6 * (1.8 - big), "#FFB8D2") + sparkle(98, -9, 2.2 * (1.8 - big), "#BFE6FF"));
  const cols = ["#FF9DBE", "#FFE98A", "#9AE6D0", "#B9A3F2", "#9CCBFF", "#FFC49A"];
  ["a", "b", "c"].forEach((k, i) => {
    let s = "";
    for (let j = 0; j < 12; j++) {
      const r = (m) => { const v = Math.sin(((i + 1) * 31 + j * 17 + m) * 12.9898) * 43758.5453; return v - Math.floor(v); };
      const x = 10 + r(1) * 100, y = -8 + r(2) * 50, c = cols[j % cols.length];
      s += j % 3 ? `<rect x="${n(x)}" y="${n(y)}" width="3" height="1.7" rx=".8" fill="${c}" transform="rotate(${n(r(3) * 180)} ${n(x)} ${n(y)})"/>` : `<circle cx="${n(x)}" cy="${n(y)}" r="1.3" fill="${c}"/>`;
    }
    put(`fx-confetti-${k}`, s);
  });
  put("fx-clap", L("M50 58 L46 54 M70 58 L74 54 M60 54 V49", 1.6, "#FF8FB1") + heart(52, 46, 2.2) + heart(69, 44, 1.9, "#FFB8D2"));
  put("fx-slurp", heart(76, 36, 2.1) + heart(82, 31, 1.6, "#FFB8D2"));
  // Asleep: two Zs (no snot bubble).
  const z = (x, y, s, c) => S(`M${n(x)} ${n(y)} h${n(7 * s)} l${n(-7 * s)} ${n(8 * s)} h${n(7 * s)}`, "none", 3.2 * s ** 0.5).replace('fill="none"', 'fill="none"') + L(`M${n(x)} ${n(y)} h${n(7 * s)} l${n(-7 * s)} ${n(8 * s)} h${n(7 * s)}`, 1.5 * s ** 0.5, c);
  put("fx-z-a", z(80, 20, 1.15, "#D8ECFF"));
  put("fx-z-b", z(76, 31, 0.8, "#EAD9FF"));
  return out;
}

// ---------- the office's props (named as scene.js looks for them) ----------
const PINK = "#FFB8D0", MINT = "#BFEBD4", LILAC = "#C9B6F2", CREAM = "#FFF4DE", BUTTER = "#FFE08A";
// A kitten facing right on a 32 x 24 canvas.
function kitten(pose) {
  const fur = "#FFF1DE", pat = "#F4B27A";
  const head = (x, y, shut = false, tilt = 0) => G(S(`M${x - 5} ${y - 3} L${x - 5.6} ${y - 9.4} L${x - 0.6} ${y - 5.6}Z`, fur, 1) + S(`M${x + 5} ${y - 3} L${x + 5.6} ${y - 9.4} L${x + 0.6} ${y - 5.6}Z`, fur, 1) + E(x, y, 6.4, 5.4, fur, 1.2) + P(`M${x - 5} ${y - 3.4} q3 -2 6 0`, pat) +
    (shut ? L(`M${x - 3.6} ${y} q1.4 1.4 2.8 0 M${x + 0.8} ${y} q1.4 1.4 2.8 0`, 0.9, INK) : C(x - 2.4, y, 0.9, INK) + C(x + 2.4, y, 0.9, INK)) + P(`M${x - 0.8} ${y + 1.6} h1.6 l-0.8 1Z`, "#F58AA6"), `rotate(${tilt} ${x} ${y})`);
  const leg = (x, y, r = 0) => G(E(x, y, 1.7, 3, fur, 1), `rotate(${r} ${x} ${y - 2})`);
  const tail = (d) => L(d, 2.8, INK) + L(d, 1.4, pat);
  switch (pose) {
    case "sit": return tail("M10 20 Q2 20 3 13") + E(13, 17, 6.4, 6.4, fur, 1.2) + leg(15.5, 20.4) + head(16, 8);
    case "bat": return tail("M10 20 Q2 20 3 13") + E(13, 17, 6.4, 6.4, fur, 1.2) + L("M18 14 L26 10", 3.8, INK) + L("M18 14 L26 10", 2.2, fur) + leg(11, 21) + head(16, 8, false, 8);
    case "sleep": return tail("M6 20 Q-1 17 3 12") + E(16, 17.4, 11, 6, fur, 1.2) + P("M9 14.5 q5 -3 9 0", pat) + head(25, 17, true, 12);
    case "leap": return G(tail("M10 18 Q3 13 4 6") + E(14, 14, 8, 4.6, fur, 1.2) + leg(8, 18, 40) + leg(21, 10, -50) + head(24, 7), "rotate(-14 16 14)");
    default: { const a = pose === "walk-a"; return tail(`M6 14 Q0 ${a ? 8 : 12} 2 ${a ? 4 : 8}`) + E(15, 14.4, 9, 5, fur, 1.2) + leg(a ? 9 : 11, 19.4, a ? 14 : -14) + leg(a ? 20 : 18, 19.4, a ? -14 : 14) + head(24.4, 9.6); }
  }
}
// The visiting bunny (the "lady" files): white, tall ears, a pink apron; facing right on a 64 x 84 canvas (-12 0 64 84).
function bunny(pose) {
  const fur = "#FFFFFF", pink = "#FFB5CB";
  const ears = S("M13 14 C8 0 9 -8 14 -8 C19 -8 20 4 19 14Z", fur, 1.4) + P("M13.8 11 C11 2 11 -4 14 -4.6 C17 -4 17.4 4 17 11Z", pink) + S("M22 14 C22 2 25 -5 30 -4 C34 -2 31 6 27 15Z", fur, 1.4) + P("M24 11 C24.4 3 26 -1 28.6 -1.4 C30 0 28.6 5 26.6 11Z", pink);
  const face = E(22, 21, 11.5, 10.5, fur, 1.5) + C(19.5, 21.4, 1.5, INK) + C(27.4, 21.4, 1.5, INK) + P("M22.4 24 h2.6 l-1.3 1.6Z", "#F58AA6") + E(15.5, 25, 2.6, 1.6, "#FF9DBE", 0, ' opacity=".6"') + E(30.5, 25, 2.6, 1.6, "#FF9DBE", 0, ' opacity=".6"');
  const body = S("M10 34 H34 L38 70 H6Z", "#C9B6F2", 1.5) + S("M13 38 H31 L33.4 66 H10.6Z", pink, 1.2) + heart(22, 52, 3.2, "#FFFFFF", 0.7);
  const arm = (x1, y1, x2, y2) => L(`M${x1} ${y1} L${x2} ${y2}`, 7, INK) + L(`M${x1} ${y1} L${x2} ${y2}`, 4.6, fur);
  const can = G(S("M0 -6 h13 v11 h-13Z", "#9AD7F2", 1.2) + L("M13 -2 L20 -8", 2.6, INK) + L("M13 -2 L20 -8", 1.2, "#9AD7F2"), "translate(34 44)");
  const glass = S("M36 38 h7 l-1 10 h-5Z", "#D9F0FF", 1.2) + P("M37 42 h5 l-0.4 5 h-4.2Z", "#8FD0F5");
  let extra = "";
  if (pose === "water") extra = arm(32, 40, 38, 47) + can;
  else if (pose === "drink") extra = arm(32, 40, 38, 44) + glass;
  else extra = arm(32, 40, 36, 52);
  return ears + body + arm(12, 40, 9, 54) + face + extra;
}
function owl(part) {
  const fur = "#C9A27A", belly = "#F5E2C4";
  if (part === "body") return E(20, 33, 13, 12.4, fur, 1.4) + E(20, 36, 8.6, 8, belly, 0) + S("M7.6 28 C4 33 4.6 40 8.8 43 C10.6 39 11.4 34 10.6 29Z", "#B38A62", 1.2) + S("M32.4 28 C36 33 35.4 40 31.2 43 C29.4 39 28.6 34 29.4 29Z", "#B38A62", 1.2) + E(15.6, 45.6, 3, 1.6, "#FFB35C", 1) + E(24.4, 45.6, 3, 1.6, "#FFB35C", 1);
  const eyes = (open) => (open ? [14.2, 25.8].map((x) => C(x, 15.4, 5, "#FFFFFF", 1) + C(x, 15.8, 3.2, EYE_C) + C(x - 1, 14.6, 1.1, "#FFFFFF")).join("") : L("M10 15.6 Q14.2 18.4 18.4 15.6 M21.6 15.6 Q25.8 18.4 30 15.6", 1.4, INK));
  const EYE_C = "#2F2238";
  return S("M8 4 L12.6 9 C16.4 7 23.6 7 27.4 9 L32 4 C34 8 34 12 33 15 C32.6 22 27 26 20 26 C13 26 7.4 22 7 15 C6 12 6 8 8 4Z", fur, 1.4) + eyes(part === "head") + S("M18.2 19.6 L21.8 19.6 L20 23.2Z", "#FFB35C", 0.9) + E(11.4, 21, 2.4, 1.5, "#FF9DBE", 0, ' opacity=".6"') + E(28.6, 21, 2.4, 1.5, "#FF9DBE", 0, ' opacity=".6"');
}
const grow = (s, droop) => {
  // A potted tree on 36 x 84: a pot, a trunk (taller each stage) and `s` rounded clumps of leaves (yellow-green and sagging when drooping).
  const g1 = droop ? "#D6CF7A" : "#9BE0AA", g2 = droop ? "#BDB45E" : "#74CC8B", top = 66 - (6 + s * 6.5);
  let out = S("M10 66 H26 L24.6 82 Q24.4 84 22.4 84 H13.6 Q11.6 84 11.4 82Z", "#FFB8D0", 1.4) + E(18, 66, 9, 2.4, "#FF9DBE", 1.2);
  out += L(`M18 66 V${n(top + 6)}`, 6.4, INK) + L(`M18 66 V${n(top + 6)}`, 3.6, "#C99A68");
  const blobs = [[18, top, 8 + s * 0.5], [9.5, top + 8, 6.4], [26.5, top + 7, 6.4], [18, top - 9, 6.6], [7, top - 1, 6], [29, top, 6], [18, top + 7, 7]].slice(0, Math.min(7, 1 + s));
  blobs.forEach(([x, y, r], i) => { out += C(x, y + (droop ? 3.5 : 0), r, i % 2 ? g2 : g1, 1.3); });
  if (s === 1) out = S("M10 66 H26 L24.6 82 Q24.4 84 22.4 84 H13.6 Q11.6 84 11.4 82Z", "#FFB8D0", 1.4) + E(18, 66, 9, 2.4, "#FF9DBE", 1.2) + L("M18 66 V60", 2.6, INK) + S("M18 61 q-7 -1 -9 -8 q7 -1 9 8Z M18 61 q7 -1 9 -8 q-7 -1 -9 8Z", g1, 1.2);
  return out;
};

export function officeProps() {
  const out = {};
  const put = (name, body, vb) => (out[name] = doc(body, vb));
  put("sun", [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<ellipse cx="0" cy="-12.4" rx="1.6" ry="2.6" fill="#FFD25C" stroke="${INK}" stroke-width=".8" transform="rotate(${a})"/>`).join("") + C(0, 0, 8.6, "#FFE27A", 1.4) + C(-3, -1, 1, INK) + C(3, -1, 1, INK) + L("M-1.6 2 q1.6 1.6 3.2 0", 0.9, INK) + E(-5.2, 2.4, 1.6, 1, "#FF9DBE", 0, ' opacity=".7"') + E(5.2, 2.4, 1.6, 1, "#FF9DBE", 0, ' opacity=".7"'), "-16 -16 32 32");
  put("sun-low", [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<ellipse cx="0" cy="-12.4" rx="1.6" ry="2.6" fill="#FFB88A" stroke="${INK}" stroke-width=".8" transform="rotate(${a})"/>`).join("") + C(0, 0, 8.6, "#FFC98F", 1.4) + C(-3, -1, 1, INK) + C(3, -1, 1, INK) + L("M-1.6 2 q1.6 1.6 3.2 0", 0.9, INK), "-16 -16 32 32");
  put("moon", S("M-2 -8.6 a8.6 8.6 0 1 0 8.6 10.6 a7 7 0 1 1 -8.6 -10.6Z", "#FFF1B8", 1.2) + C(-2.4, 1, 0.9, INK) + L("M-1.6 3.6 q1.2 1 2.4 0", 0.8, INK), "-10 -10 20 20");
  put("star", sparkle(4, 4, 3.6, "#FFF3A8"), "0 0 8 8");
  put("cloud", S("M5 12 Q0.5 12 0.8 8.2 Q1.2 5 4.6 5 Q5.6 1 10 1.6 Q13 -0.6 16 2.4 Q19.6 1 21.4 4.6 Q25 4.2 25.8 8 Q26.2 12 22 12Z", "#FFFFFF", 1.1), "-1 -1 28 15");
  put("cloud-gray", S("M9 26 Q2 26 2.6 19.6 Q3.2 14 8.4 14 Q10 7 17.6 8 Q23 4 28.4 8.8 Q35.6 6.6 38.6 12.6 Q46 12 47.4 18.6 Q48.4 26 40 26Z", "#CDC6E6", 1.3) + L("M16 19.4 q2 2 4 0 M30 19.4 q2 2 4 0", 1.1, INK) + L("M23 21 q2 2 4 0", 1, INK), "0 0 60 30");
  put("bird", L("M0.6 3.4 Q2.6 -0.4 5 3 Q7.4 -0.4 9.4 3.4", 1.5, "#8A6AA8"), "0 0 10 5");
  put("butterfly", S("M5 4 C1 -0.6 -0.4 3 1.4 5.4 C2.4 6.6 4 6 5 4Z", "#FFB8D0", 0.7) + S("M5 4 C9 -0.6 10.4 3 8.6 5.4 C7.6 6.6 6 6 5 4Z", "#C9B6F2", 0.7) + L("M5 3 V7", 1, INK), "-0.5 -0.5 11 9");
  put("plane-r", S("M2 6 H36 Q43 6 43 3.6 Q43 1 36 1.6 L12 1.6 Q7 1.6 2 6Z", "#FFFFFF", 1) + S("M2 6 L-0.4 0.8 L6 3Z", "#FFB8D0", 0.9) + C(30, 3.6, 1, "#8FC8F4") + C(25, 3.6, 1, "#8FC8F4") + C(20, 3.6, 1, "#8FC8F4"), "-1 -1 46 14");
  put("plane-l", mirrorBox(S("M2 6 H36 Q43 6 43 3.6 Q43 1 36 1.6 L12 1.6 Q7 1.6 2 6Z", "#FFFFFF", 1) + S("M2 6 L-0.4 0.8 L6 3Z", "#FFB8D0", 0.9) + C(30, 3.6, 1, "#8FC8F4") + C(25, 3.6, 1, "#8FC8F4") + C(20, 3.6, 1, "#8FC8F4"), 44), "-1 -1 46 14");
  put("ufo", S("M7 5 C7 -2 19 -2 19 5Z", "#BFEBD4", 1.1) + S("M1 9 C1 5.4 25 5.4 25 9 C25 12 1 12 1 9Z", "#C9B6F2", 1.2) + C(7, 9, 1, "#FFE98A") + C(13, 9.6, 1, "#FFE98A") + C(19, 9, 1, "#FFE98A"), "0 -1 26 15");
  put("yarn", C(5, 5, 4, "#FFB8D0", 1) + L("M2 3.4 Q5 6 8 3 M1.6 6.2 Q5 8.6 8.4 5.8", 0.8, "#FFFFFF") + L("M8.6 8 q1.4 1.2 0.4 2", 0.8, "#FF8FB1"), "0 0 10 10");
  put("sign", S("M4 3 Q16 0.4 28 3 Q31 4 30.6 8 L29.6 27 Q29 30.4 25.6 30.6 L6.4 30.6 Q3 30.4 2.4 27 L1.4 8 Q1 4 4 3Z", "#FF7BA3", 1.4) + P("M6 5.4 Q16 3.6 26 5.4 L26.6 8 Q16 6 5.4 8Z", "#FFFFFF", ' opacity=".35"'), "0 0 32 32");
  put("cooler", S("M4 0 H18 Q21 0 21 3 V21 Q21 26 16 26 H6 Q1 26 1 21 V3 Q1 0 4 0Z", "#CFEAFF", 1.5) + P("M5 4 H8 V16 H5Z", "#FFFFFF", ' opacity=".6"') +
    S("M3 25 H19 V28 H3Z", "#9CC8EE", 1.2) + S("M1.6 28 H20.4 V70 Q20.4 71.6 18.8 71.6 H3.2 Q1.6 71.6 1.6 70Z", "#FFF0F6", 1.5) + P("M1.8 28 H20.2 V32 H1.8Z", "#FFFFFF") +
    S("M4.2 37 h5 v5 h-5Z", "#7FB6F0", 1) + S("M12.8 37 h5 v5 h-5Z", "#FF8FB1", 1) + L("M4 49 H18", 2, "#E4D0EA") +
    S("M11 26 C7 21 3 22 4 26 C5 29 9 28 11 26 C13 28 17 29 18 26 C19 22 15 21 11 26Z", "#FF8FB1", 1.1) + C(11, 26.2, 1.8, "#FFC2D6", 0.9), "0 0 22 72");
  put("radio", S("M24 -3.4 L19 4", "none", 1) + L("M22.4 -4.4 L18 3.6", 1.4, INK) + S("M3 3.6 H25 Q27.4 3.6 27.4 6 V14.4 Q27.4 15.8 26 15.8 H2 Q0.6 15.8 0.6 14.4 V6 Q0.6 3.6 3 3.6Z", "#FF9DBE", 1.4) + S("M3.4 6.4 H14 V13.4 H3.4Z", "#FFF1F6", 1) + [5.6, 8.4, 11.2].map((y) => L(`M5 ${y} H12.4`, 0.7, "#E4B0C6")).join("") + C(19.2, 8.6, 2.4, "#FFE98A", 1) + C(23.2, 12.6, 1.5, "#BFEBD4", 0.9) + P("M16 6 h6", "none"), "0 -6 28 22");
  put("snake", [[8, 40, -14], [14, 24, -6], [20, 12, 0], [26, 24, 7], [31, 40, 15]].map(([x, h, r], i) => G(S(`M${x - 4} 64 Q${x - 5} ${64 - h * 1.2} ${x} ${64 - h * 1.6} Q${x + 5} ${64 - h * 1.2} ${x + 4} 64Z`, i % 2 ? "#74CC8B" : "#9BE0AA", 1.3) + L(`M${x} ${64 - h * 1.4} V62`, 0.9, "#D8F5DE"), `rotate(${r} ${x} 64)`)).join("") +
    S("M7 64 H29 L27 88 Q26.6 91 23.6 91 H12.4 Q9.4 91 9 88Z", "#FFD0E0", 1.5) + P("M7.4 64 H28.6 V68 H7.4Z", "#FFB8D0", ' stroke="' + INK + '" stroke-width="1.2"') + C(14.4, 78, 1.2, INK) + C(21.6, 78, 1.2, INK) + L("M16.8 80.4 q1.2 1.4 2.4 0", 0.9, INK) + E(11.8, 81, 2, 1.2, "#FF8FB1", 0, ' opacity=".7"') + E(24.2, 81, 2, 1.2, "#FF8FB1", 0, ' opacity=".7"'), "0 0 36 92");
  for (let s = 1; s <= 7; s++) {
    put(`tree-${s}`, grow(s, false), "0 0 36 84");
    put(`tree-${s}-droop`, grow(s, true), "0 0 36 84");
  }
  put("tree-7-bloom", grow(7, false) + [[10, 14], [26, 12], [18, 2], [8, 26], [29, 24], [19, 20]].map(([x, y]) => C(x, y, 2.2, "#FFB8D0", 0.7) + C(x, y, 0.8, "#FFE98A")).join(""), "0 0 36 84");
  // A Christmas tree like the reference: soft green tiers (same tier geometry as the paper pine, so the scene's lights line up),
  // a star, pastel baubles and bows, in a pink pot.
  const tier = (apex, y0, x0, x1, c) => S(`M40 ${apex} L${x0} ${y0} Q${n(x0 + (x1 - x0) / 10)} ${y0 + 4.2} ${n(x0 + (x1 - x0) / 5)} ${y0} Q${n(x0 + (x1 - x0) * 0.3)} ${y0 + 4.2} ${n(x0 + (x1 - x0) * 0.4)} ${y0} Q${n(x0 + (x1 - x0) * 0.5)} ${y0 + 4.2} ${n(x0 + (x1 - x0) * 0.6)} ${y0} Q${n(x0 + (x1 - x0) * 0.7)} ${y0 + 4.2} ${n(x0 + (x1 - x0) * 0.8)} ${y0} Q${n(x0 + (x1 - x0) * 0.9)} ${y0 + 4.2} ${x1} ${y0}Z`, c, 1.4);
  const ball = (x, y, c) => C(x, y, 2.4, c, 0.9) + C(x - 0.7, y - 0.8, 0.7, "#FFFFFF");
  put("pine", S("M22 134 H58 L55 150 H25Z", "#FFB8D0", 1.5) + S("M20 132 H60 V138 H20Z", "#FF9DBE", 1.4) + S("M36 120 H44 V134 H36Z", "#B88C5E", 1.2) +
    tier(76, 130, 2, 78, "#7FD39A") + tier(50, 102, 9, 71, "#8FDBA8") + tier(26, 75, 17, 63, "#7FD39A") + tier(6, 49, 26, 54, "#8FDBA8") +
    [[16, 124, "#FF9DBE"], [60, 124, "#9CCBFF"], [30, 118, "#FFE98A"], [48, 96, "#B9A3F2"], [22, 94, "#FF9DBE"], [58, 92, "#FFE98A"], [34, 68, "#9CCBFF"], [50, 70, "#FF9DBE"], [40, 44, "#FFE98A"]].map(([x, y, c]) => ball(x, y, c)).join("") +
    G(S("M40 107 C33 100 27 103 29 108 C31 112 37 111 40 107 C43 111 49 112 51 108 C53 103 47 100 40 107Z", "#FF9DBE", 1) + C(40, 107, 2, "#FFC2D6", 0.8), "translate(0 4)") +
    sparkle(40, 3, 7, "#FFE27A"), "0 0 80 150");
  // The owl on the sill (kawaii): one body, and two heads (eyes open and blinking) that the scene turns about the neck.
  put("owl-body", owl("body"), "0 0 40 48"); put("owl-head", owl("head"), "0 0 40 48"); put("owl-head-blink", owl("blink"), "0 0 40 48");
  for (const pose of ["sit", "bat", "sleep", "leap", "walk-a", "walk-b"]) {
    put(`cat-${pose}-r`, kitten(pose), "0 0 32 24");
    put(`cat-${pose}-l`, mirrorBox(kitten(pose), 32), "0 0 32 24");
  }
  const legs = (a) => [14, 26].map((x, i) => G(S(`M${x - 4} 68 h8 v14 q0 2 -2 2 h-4 q-2 0 -2 -2Z`, "#FFFFFF", 1.3) + P(`M${x - 4} 76 h8 v3 h-8Z`, "#FFB5CB") + E(x + 1.6, 83.6, 5.6, 2.2, "#FFFFFF", 1.3), a && `rotate(${i ? -a : a} ${x} 68)`)).join("");
  const R = (b) => b, Lf = (b) => mirrorBox(b, 40);
  const vbL = "-12 0 64 84";
  for (const pose of ["walk", "water", "drink"]) { put(`lady-${pose}-r`, R(bunny(pose)), vbL); put(`lady-${pose}-l`, Lf(bunny(pose)), vbL); }
  put("lady-legs-a-r", R(legs(10)), vbL); put("lady-legs-a-l", Lf(legs(10)), vbL);
  put("lady-legs-b-r", R(legs(-10)), vbL); put("lady-legs-b-l", Lf(legs(-10)), vbL);
  // A little heart sticker for the wall.
  put("sticker-heart", heart(5, 5, 3.4, "#FFB8D0", 0.8), "0 0 10 10");
  return out;
}

// ---------- the style picker's preview (160 x 220) ----------
export function previewSvg(layers) {
  // layers: { id: { name: svg-of-layer-file } } supplied by the builder for three pets (head, torso, tail, arms already drawn).
  const sh = (x, y, w, c) => `<rect x="${x + 2}" y="${y + 3}" width="${w}" height="${6}" rx="3" fill="#00000026"/>` + `<rect x="${x}" y="${y}" width="${w}" height="${6}" rx="3" fill="${c}" stroke="${INK}" stroke-width="1.2"/>` +
    `<rect x="${x + 3}" y="${y + 6}" width="${w - 6}" height="14" rx="3" fill="${mix(c, "#000000", 0.12)}" stroke="${INK}" stroke-width="1.2"/><rect x="${x + 7}" y="${y + 9}" width="${w - 14}" height="8" rx="2" fill="#FFF8E8" stroke="${INK}" stroke-width=".8"/>`;
  const win = (x) => `<rect x="${x}" y="12" width="54" height="52" rx="7" fill="#FFFFFF" stroke="${INK}" stroke-width="1.4"/><rect x="${x + 4}" y="16" width="46" height="44" rx="4" fill="#4B4690"/>` +
    [[0, 22], [10, 14], [20, 26], [30, 18], [38, 24]].map(([bx, h], i) => `<rect x="${x + 5 + bx}" y="${60 - h}" width="8" height="${h}" rx="1.4" fill="${["#7C6FC4", "#6E62B6"][i % 2]}"/><rect x="${x + 7 + bx}" y="${60 - h + 4}" width="2" height="2" fill="#FFE98A"/><rect x="${x + 7 + bx}" y="${60 - h + 10}" width="2" height="2" fill="#FFE98A"/>`).join("") +
    `<rect x="${x + 25}" y="16" width="3" height="44" fill="#FFFFFF"/>` + sparkle(x + 12, 24, 3.2, "#FFF3A8") + sparkle(x + 40, 32, 2.4, "#FFF3A8") +
    `<path d="M${x - 8} 10 h14 v56 q-7 -4 -14 0Z" fill="#D9C9F5" stroke="${INK}" stroke-width="1.2"/><path d="M${x + 62} 10 h-14 v56 q7 -4 14 0Z" fill="#D9C9F5" stroke="${INK}" stroke-width="1.2"/>`;
  const pet = (ls, x, y, w) => ls.map((svg) => svg.replace(/^<svg[^>]*>/, `<svg x="${x}" y="${y}" width="${w}" height="${n((w * 116) / 120)}" viewBox="${CAST_VB}">`)).join("");
  const body = `<rect width="160" height="220" rx="0" fill="#7B74B5"/>` + [96, 118, 140, 162, 184, 206].map((y) => `<rect y="${y}" width="160" height="1.2" fill="#00000022"/>`).join("") +
    `<rect width="160" height="80" fill="#8A83C4"/><rect y="62" width="160" height="4" fill="#E8DDF7"/><rect y="66" width="160" height="14" fill="#6A62A6"/><rect y="80" width="160" height="4" fill="#00000030"/><rect width="160" height="6" fill="#E8DDF7"/>` +
    win(14) + win(94) + `<rect x="40" y="64" width="80" height="10" rx="5" fill="#FFF6E6" stroke="${INK}" stroke-width="1"/><rect x="45" y="67" width="14" height="4" rx="1.5" fill="#7FDDA4"/>` +
    `<text x="92" y="71.4" text-anchor="middle" font-family="Trebuchet MS, Verdana, sans-serif" font-weight="bold" font-size="5.2" fill="#6A5A9A">SHIPPED · 4 MIN AGO</text>` +
    pet(layers.a, 4, 80, 76) + sh(10, 138, 64, "#C9B6F2") + pet(layers.b, 80, 80, 76) + sh(86, 138, 64, "#8EDCC4") + pet(layers.c, 42, 140, 76) + sh(48, 198, 64, "#FFB8D0") +
    heart(18, 100, 3, "#FFB8D0", 0.8) + sparkle(146, 106, 4);
  return doc(body, "0 0 160 220");
}
