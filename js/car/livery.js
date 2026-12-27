// Canvas painter for car liveries and helmets. Everything drawn here is original to Apexline.
import { A, R } from './atlas.js';
const FONT = 'italic 900 100px "Avenir Next Condensed","HelveticaNeue-CondensedBlack","Arial Black","Arial Narrow",Impact,sans-serif';
const hx = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
const mixc = (a, b, t) => { const p = hx(a), q = hx(b); return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join()})`; };
const lum = h => { const [r, g, b] = hx(h); return (.3 * r + .59 * g + .11 * b) / 255; };
const rgba = (h, a) => `rgba(${hx(h).join()},${a})`;
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const poly = (c, p, close = true) => { c.beginPath(); p.forEach((q, i) => i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])); if (close) c.closePath(); };
const fillp = (c, col, ...p) => { c.fillStyle = col; poly(c, p); c.fill(); };

// own numeral design: chamfered strokes on a 4 x 7 grid
const DIG = { 0: [[[1, 0], [3.2, 0], [4, .8], [4, 6], [3, 7], [.8, 7], [0, 6.2], [0, 1], [1, 0], [3.2, 0]]], 1: [[[.7, 1.3], [2.3, 0], [2.3, 7]]], 2: [[[0, 0], [3.2, 0], [4, .8], [4, 2.9], [0, 4.6], [0, 7], [4, 7]]], 3: [[[0, 0], [3.2, 0], [4, .8], [4, 2.8], [3.3, 3.5], [1.1, 3.5]], [[3.3, 3.5], [4, 4.2], [4, 6.2], [3.2, 7], [0, 7]]],
  4: [[[2.5, 0], [0, 4.9], [4.4, 4.9]], [[3.2, 2.7], [3.2, 7]]], 5: [[[4, 0], [0, 0], [0, 3.1], [3.2, 3.1], [4, 3.9], [4, 6.2], [3.2, 7], [0, 7]]], 6: [[[4, 0], [.8, 0], [0, .8], [0, 6.2], [.8, 7], [3.2, 7], [4, 6.2], [4, 4], [3.2, 3.2], [0, 3.2]]], 7: [[[0, 0], [4, 0], [4, 1], [1.5, 7]]],
  8: [[[.8, 0], [3.2, 0], [4, .8], [4, 2.7], [3.2, 3.4], [.8, 3.4], [0, 2.7], [0, .8], [.8, 0], [3.2, 0]], [[.8, 3.4], [0, 4.1], [0, 6.2], [.8, 7], [3.2, 7], [4, 6.2], [4, 4.1], [3.2, 3.4]]], 9: [[[4, 3.8], [.8, 3.8], [0, 3], [0, .8], [.8, 0], [3.2, 0], [4, .8], [4, 6.2], [3.2, 7], [0, 7]]] };
// centred at (0,0), overall height h
export function drawNumber(c, num, h, col, outline, slant = -.16) {
  const s = String(num), u = h / 8.7, adv = 6.35, tot = s.length * adv - (adv - 4); c.save(); c.scale(u, u); c.transform(1, 0, slant, 1, 0, 0); c.translate(-tot / 2, -3.5); c.lineJoin = 'miter'; c.miterLimit = 3; c.lineCap = 'butt';
  for (const [w, k] of outline ? [[2.75, outline], [1.7, col]] : [[1.7, col]]) { c.strokeStyle = k; c.lineWidth = w; c.save(); for (const ch of s) { for (const p of DIG[ch] ?? []) { poly(c, p, false); c.stroke(); } c.translate(adv, 0); } c.restore(); }
  c.restore();
}
function word(c, t, x, y, w, h, col, rot = 0, outline) { c.save(); c.translate(x, y); if (rot) c.rotate(rot); c.font = FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; const m = c.measureText(t).width; const sy = h / 74, sx = Math.min(sy * 1.15, w / m); c.scale(sx, sy); if (outline) { c.strokeStyle = outline; c.lineWidth = 9; c.lineJoin = 'round'; c.strokeText(t, 0, 4); } c.fillStyle = col; c.fillText(t, 0, 4); c.restore(); }

const memo = {};
function voronoi() {
  const r = rng(7), P = [], out = []; for (let i = 0; i < 150; i++) P.push([-2.7 + r() * 5.2, -.1 + r() * 1.5]);
  for (let k = 0; k < 5; k++) P.forEach((p, i) => { let fx = 0, fy = 0; P.forEach((q, j) => { if (i !== j) { const dx = p[0] - q[0], dy = p[1] - q[1], d = dx * dx + dy * dy + 1e-4; if (d < .16) { fx += dx / d * .0032; fy += dy / d * .0032; } } }); p[0] += fx; p[1] += fy; });
  P.forEach((p, i) => { let cell = [[p[0] - .5, p[1] - .5], [p[0] + .5, p[1] - .5], [p[0] + .5, p[1] + .5], [p[0] - .5, p[1] + .5]];
    P.forEach((q, j) => { if (i === j || Math.hypot(q[0] - p[0], q[1] - p[1]) > .9) return; const nx = q[0] - p[0], ny = q[1] - p[1], m = (q[0] ** 2 + q[1] ** 2 - p[0] ** 2 - p[1] ** 2) / 2, o = [];
      for (let a = 0; a < cell.length; a++) { const A1 = cell[a], B1 = cell[(a + 1) % cell.length], da = A1[0] * nx + A1[1] * ny - m, db = B1[0] * nx + B1[1] * ny - m; if (da <= 0) o.push(A1); if (da * db < 0) { const s = da / (da - db); o.push([A1[0] + (B1[0] - A1[0]) * s, A1[1] + (B1[1] - A1[1]) * s]); } } cell = o; });
    if (cell.length > 2) out.push({ p, cell }); });
  return out;
}

/* Patterns paint in (z,a) metres: z -2.6 nose .. 2.3 tail, a = distance round the body from the top centre line (0) to the sill (~1.3).
   Side panels of the pods use the same space so shapes flow from tub to pod. */
const PAT = {
  sunburst(c, t) { // low sun on the flank throwing long tapering rays forward; dark tail
    const o = [.62, .98]; for (let i = 0; i < 8; i++) { const a = Math.PI + (i + .55) / 8 * 1.4, w = .03 - i * .0008, L = 4; fillp(c, t.secondary, [o[0], o[1]], [o[0] + Math.cos(a - w) * L, o[1] + Math.sin(a - w) * L], [o[0] + Math.cos(a + w) * L, o[1] + Math.sin(a + w) * L]); }
    fillp(c, t.secondary, [.5, -.1], [2.5, -.1], [2.5, 1.5], [.7, 1.5], [.62, .98]); fillp(c, t.accent, [.44, -.1], [.5, -.1], [.63, .98], [.6, .98]);
    for (let i = 0; i < 5; i++) fillp(c, t.primary, [o[0], o[1]], [2.6, .02 + i * .2], [2.6, .06 + i * .2 + i * .012]);
    c.fillStyle = t.secondary; c.beginPath(); c.arc(o[0], o[1], .4, 0, 7); c.fill(); c.fillStyle = t.primary; c.beginPath(); c.arc(o[0], o[1], .35, 0, 7); c.fill();
    fillp(c, t.secondary, [-2.7, -.1], [-2.2, -.1], [-2.35, .5], [-2.7, .5]); fillp(c, t.accent, [-2.2, -.1], [-2.17, -.1], [-2.32, .5], [-2.35, .5]); },
  aurora(c, t) { // hanging light curtains: each is many thin translucent veils stacked upward from a bright hem
    const hem = (z, k) => .4 + .17 * Math.sin(z * 1.45 + k * 1.5 + .4) + .06 * Math.sin(z * 3.9 + k * 2.1) + k * .17, tall = (z, k) => .3 + .14 * Math.sin(z * 2.3 + k * 2) + .05 * Math.sin(z * 9 + k);
    for (let k = 3; k >= 0; k--) { const col = [t.primary, '#6a4dff', t.accent, t.primary][k]; for (let i = 16; i >= 1; i--) { c.beginPath(); for (let z = -2.8; z <= 2.6; z += .04) c.lineTo(z, hem(z, k)); for (let z = 2.6; z >= -2.8; z -= .04) c.lineTo(z, hem(z, k) - tall(z, k) * i / 16); c.closePath(); c.fillStyle = rgba(col, .035 + .012 * (16 - i)); c.fill(); }
      c.strokeStyle = rgba(k === 1 ? '#b9a8ff' : t.accent, .9); c.lineWidth = .012; c.beginPath(); for (let z = -2.8; z <= 2.6; z += .04) c.lineTo(z, hem(z, k)); c.stroke(); } },
  feather(c, t) { const F = (x, y, l, r, col, col2) => { c.save(); c.translate(x, y); c.rotate(r); c.fillStyle = col; c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-l * .25, -l * .2, -l * .8, -l * .17, -l, 0); c.bezierCurveTo(-l * .75, l * .1, -l * .25, l * .13, 0, 0); c.fill(); c.strokeStyle = col2; c.lineWidth = .009; c.beginPath(); c.moveTo(0, 0); c.lineTo(-l * .93, -.004); c.stroke(); c.lineWidth = .005; for (let i = 1; i < 9; i++) { const q = -l * i / 10; c.beginPath(); c.moveTo(q, 0); c.lineTo(q - l * .09, -l * .1 * Math.sin(i / 10 * 3)); c.moveTo(q, 0); c.lineTo(q - l * .09, l * .07 * Math.sin(i / 10 * 3)); c.stroke(); } c.restore(); };
    for (let r = 0; r < 4; r++) for (let i = 4; i >= 0; i--) F(2.55 - r * .5 + i * .07, .12 + i * .24 + (r % 2) * .1, .86 - r * .07, .16 + i * .03, r % 3 === 2 ? t.accent : mixc(t.secondary, t.primary, r * .1), t.primary);
    fillp(c, t.secondary, [-2.7, -.1], [-2.2, -.1], [-2.34, .5], [-2.7, .5]); fillp(c, t.accent, [-2.2, -.1], [-2.15, -.1], [-2.29, .5], [-2.34, .5]); },
  split(c, t) { fillp(c, t.secondary, [-3, -.1], [-.55, -.1], [.75, 1.4], [-3, 1.4]); fillp(c, t.accent, [-.55, -.1], [-.4, -.1], [.9, 1.4], [.75, 1.4]); fillp(c, t.secondary, [-.36, -.1], [-.32, -.1], [.98, 1.4], [.94, 1.4]); fillp(c, t.primary, [-3, -.1], [-2.12, -.1], [-2.3, .5], [-3, .5]); fillp(c, t.secondary, [1.7, -.1], [1.78, -.1], [2.3, 1.4], [2.2, 1.4]); },
  chevron(c, t) { for (let i = 0; i < 9; i++) { const z = -1.9 + i * .47, w = .05 + i * .026, q = .5; fillp(c, i === 4 ? t.accent : t.secondary, [z + .42, -.1], [z + .42 + w, -.1], [z + w, q], [z + .5 + w, 1.4], [z + .5, 1.4], [z, q]); } fillp(c, t.secondary, [-2.7, -.1], [-2.28, -.1], [-2.42, .4], [-2.7, .4]); },
  cells(c, t) { // relaxed voronoi drawn as wing-vein cells
    (memo.cells ??= voronoi()).forEach(({ p, cell }, i) => { const k = Math.max(0, Math.min(1, (p[0] + 1.4) / 3.2)), hot = Math.sin(i * 12.9) > .72; if (hot || k > .15) { c.globalAlpha = hot ? 1 : k * .85; fillp(c, hot ? t.accent : t.secondary, ...cell); c.globalAlpha = 1; } c.strokeStyle = k > .75 ? t.primary : t.secondary; c.lineWidth = .012; c.lineJoin = 'round'; poly(c, cell); c.stroke(); }); },
  pinstripe(c, t) { const L = (a, w, col, dz = 0) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(-2.7, a * .55); c.bezierCurveTo(-1.6, a * .6, -1, a, -.2 + dz, a); c.lineTo(1.2, a); c.bezierCurveTo(1.7, a, 2, a * .7, 2.5, a * .6); c.stroke(); };
    L(.3, .034, t.secondary); L(.345, .009, t.accent); L(.255, .009, t.secondary); L(.86, .02, t.secondary); L(.9, .007, t.accent); L(1.02, .05, mixc(t.primary, '#000000', .45));
    fillp(c, t.secondary, [-2.7, -.1], [-2.36, -.1], [-2.36, .6], [-2.7, .6]); fillp(c, t.accent, [-2.34, -.1], [-2.325, -.1], [-2.325, .6], [-2.34, .6]); fillp(c, t.secondary, [1.78, -.1], [2.02, -.1], [2.02, 1.4], [1.78, 1.4]); fillp(c, t.accent, [2.04, -.1], [2.055, -.1], [2.055, 1.4], [2.04, 1.4]); },
  waves(c, t) { const W = (b, amp, len, ph, col, lw, lc) => { const y = z => b + amp * (Math.sin(z * len + ph) + .45 * Math.sin(z * len * 2 + ph * 2 + .6)) - .1 * (z + .2) * .8; c.beginPath(); c.moveTo(-3, 2); for (let z = -3; z <= 3; z += .03) c.lineTo(z, y(z)); c.lineTo(3, 2); c.closePath(); c.fillStyle = col; c.fill(); if (lw) { c.strokeStyle = lc; c.lineWidth = lw; c.beginPath(); for (let z = -3; z <= 3; z += .03) c.lineTo(z, y(z)); c.stroke(); } };
    W(.3, .06, 3.1, .4, mixc(t.primary, '#ffffff', .55), 0); W(.46, .065, 3.4, 1.9, mixc(t.primary, t.secondary, .35), .022, '#ffffff'); W(.62, .07, 2.9, 3.4, mixc(t.primary, t.secondary, .7), 0); W(.76, .06, 3.3, .2, t.secondary, .03, t.accent); },
  facets(c, t) { const r = rng(21), nx = 17, ny = 6, G = []; for (let j = 0; j <= ny; j++) { G.push([]); for (let i = 0; i <= nx; i++) G[j].push([-2.75 + i * .32 + (j % 2) * .16 + (r() - .5) * .16, -.12 + j * .28 + (r() - .5) * (j ? .15 : 0)]); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = G[j][i], b = G[j][i + 1], d = G[j + 1][i], e = G[j + 1][i + 1]; for (const T of [[a, b, d], [b, e, d]]) { const v = r(), q = r() < .13 + .12 * Math.max(0, T[0][0]); fillp(c, q ? (v > .5 ? t.secondary : mixc(t.secondary, t.primary, .35)) : v > .5 ? mixc(t.primary, '#ffffff', (v - .5) * .36) : mixc(t.primary, '#000000', (.5 - v) * 1.1), ...T); c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = .003; c.stroke(); } } },
  diagonal(c, t) { const B = [[-2.1, .16], [-1.86, .05], [-.5, .07], [-.36, .16], [-.1, .32], [1.02, .1], [1.2, .5], [1.8, 1.2]]; for (const [z, w] of B) fillp(c, t.secondary, [z, -.1], [z + w, -.1], [z + w - 1.05, 1.4], [z - 1.05, 1.4]); fillp(c, t.accent, [.24, -.1], [.28, -.1], [-.77, 1.4], [-.81, 1.4]); fillp(c, '#ffffff', [1.13, -.1], [1.17, -.1], [.12, 1.4], [.08, 1.4]); },
  topo(c, t) { const f = (x, y) => Math.sin(x * 1.9 + .4) * Math.cos(y * 3.1 + x * .8) + .55 * Math.sin(x * 3.7 - y * 4.3 + 1) + .3 * Math.sin(x * 6.1 + y * 5.7), s = .03, nx = 178, ny = 50, v = memo.topo ??= Array.from({ length: (ny + 1) * (nx + 1) }, (_, q) => f(-2.7 + (q % (nx + 1)) * s, -.05 + Math.floor(q / (nx + 1)) * s));
    for (let k = -8; k <= 9; k++) { const L = k * .19 + .03, main = k % 4 === 0; c.beginPath(); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = -2.7 + i * s, y = -.05 + j * s, q = [v[j * (nx + 1) + i], v[j * (nx + 1) + i + 1], v[(j + 1) * (nx + 1) + i + 1], v[(j + 1) * (nx + 1) + i]], C = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], p = []; for (let e = 0; e < 4; e++) { const a = q[e], b = q[(e + 1) % 4]; if ((a < L) !== (b < L)) { const m = (L - a) / (b - a), A1 = C[e], B1 = C[(e + 1) % 4]; p.push([A1[0] + (B1[0] - A1[0]) * m, A1[1] + (B1[1] - A1[1]) * m]); } } for (let e = 0; e + 1 < p.length; e += 2) { c.moveTo(p[e][0], p[e][1]); c.lineTo(p[e + 1][0], p[e + 1][1]); } }
      c.lineCap = 'round'; c.strokeStyle = k === 5 ? t.accent : main ? t.secondary : mixc(t.secondary, t.primary, .45); c.lineWidth = main || k === 5 ? .017 : .0085; c.stroke(); } fillp(c, t.secondary, [-2.7, -.1], [-2.38, -.1], [-2.44, .5], [-2.7, .5]); }
};
const BASE = { aurora: 'secondary' };
export const FINISH = { facets: [.5, .25], topo: [.22, 1], pinstripe: [.26, 1], cells: [.2, 1], split: [.24, 1] };

export function paintLivery(canvas, t, num, size) {
  canvas.width = canvas.height = size; const c = canvas.getContext('2d'); c.scale(size / A, size / A);
  const base = t[BASE[t.pattern] ?? 'primary'], pat = PAT[t.pattern] ?? PAT.split; c.fillStyle = base; c.fillRect(0, 0, A, A);
  const dark = '#0b0c10', onBase = lum(base) > .45 ? (lum(t.secondary) < .4 ? t.secondary : dark) : lum(t.accent) > .55 ? t.accent : '#ffffff';
  const clip = (r, fn) => { c.save(); c.beginPath(); c.rect(r.x - 3, r.y - 3, r.w + 6, r.h + 6); c.clip(); fn(); c.restore(); };
  /* body: both flanks from one drawing */
  const b = R.body, cy = b.y + 380;
  for (const s of [1, -1]) { c.save(); c.beginPath(); c.rect(b.x - 8, s > 0 ? cy - .5 : b.y - 8, b.w + 16, 388.5); c.clip(); c.translate(b.x + 2.6 * 400, cy); c.scale(400, 400 * s); pat(c, t); // dark sill and cockpit shading
    c.fillStyle = 'rgba(8,9,12,.92)'; poly(c, [[-1.1, .66], [-.5, .74], [2.4, .86], [2.4, 1.4], [-1.1, 1.4]]); c.fill(); c.restore(); }
  /* pods */
  const pod = (r, right) => clip(r, () => { c.save(); if (right) { c.translate(r.x + r.w, r.y + 2); c.scale(-400, 400); } else { c.translate(r.x, r.y + 2); c.scale(400, 400); } c.translate(.2, 0); c.save(); c.translate(0, -.36); pat(c, t); c.restore();
    c.fillStyle = 'rgba(8,9,12,.94)'; poly(c, [[-.3, .74], [.2, .84], [1.2, .72], [2.1, .46], [2.1, 1.1], [-.3, 1.1]]); c.fill();
    c.fillStyle = 'rgba(5,6,8,.9)'; for (let i = 0; i < 6; i++) { const z = .98 + i * .075; poly(c, [[z, .1], [z + .028, .1], [z + .085, .3 - i * .012], [z + .057, .3 - i * .012]]); c.fill(); } c.restore();
    const nm = t.name.split(' ')[0].toUpperCase(), X = z => right ? r.x + r.w - (z + .2) * 400 : r.x + (z + .2) * 400, light = t.pattern === 'split' ? t.primary : t.pattern === 'cells' ? '#ffffff' : null, sx = X(.62), sy = r.y + .555 * 400;
    // name sits on its own plate so it stays readable over any pattern
    const plate = NAMEP[t.pattern] ?? [base, onBase]; c.save(); c.translate(sx, sy); c.transform(1, 0, -.35, 1, 0, 0); c.fillStyle = plate[0]; c.fillRect(-215, -35, 430, 70); c.fillStyle = plate[2] ?? t.accent; c.fillRect(-215, 38, 430, 5); c.restore(); word(c, nm, sx, sy, 380, 50, plate[1]); });
  const NAMEP = { sunburst: [t.secondary, t.primary, t.accent], aurora: [t.secondary, '#ffffff', t.primary], feather: [t.primary, t.secondary, t.accent], split: [t.primary, t.secondary, t.accent], chevron: [t.secondary, t.accent, t.primary], cells: [t.secondary, '#ffffff', t.accent], pinstripe: [t.primary, t.accent, t.secondary], waves: [t.secondary, '#ffffff', t.accent], facets: ['#17181b', t.accent, t.secondary], diagonal: [t.accent, t.primary, t.secondary], topo: [t.primary, t.secondary, t.accent] };
  pod(R.podL, false); pod(R.podR, true);
  /* numbers: nose top (read from ahead), engine cover and fin sides */
  const plateCol = NAMEP[t.pattern][0], numCol = lum(plateCol) > .5 ? dark : '#ffffff', nz = z => b.x + (z + 2.6) * 400;
  c.save(); c.translate(nz(-1.62), cy); c.rotate(Math.PI / 2); c.fillStyle = plateCol; poly(c, [[-62, -52], [66, -52], [58, 50], [-70, 50]]); c.fill(); c.fillStyle = t.accent; c.fillRect(-68, 53, 126, 5); drawNumber(c, num, 84, numCol, null); c.restore();
  /* wings */
  const wing = (r, mirror, fn) => clip(r, () => { c.translate(r.x + (mirror ? r.w : 0), r.y); if (mirror) c.scale(-1, 1); fn(r.w, r.h); });
  const cA = plateCol, nm = t.name.split(' ')[0].toUpperCase(), wc = NAMEP[t.pattern][1];
  wing(R.rwFlapLo, false, (w, h) => { c.fillStyle = cA; c.fillRect(-4, -4, w + 8, h + 8); c.fillStyle = t.accent; c.fillRect(-4, h - 12, w + 8, 16); word(c, nm, w / 2, h * .48, w * .74, h * .6, wc); });
  wing(R.rwFlapUp, true, (w, h) => { c.fillStyle = cA; c.fillRect(-4, -4, w + 8, h + 8); word(c, nm, w / 2, h * .5, w * .74, h * .56, wc); });
  wing(R.rwMain, true, (w, h) => { c.fillStyle = base; c.fillRect(-4, -4, w + 8, h + 8); c.fillStyle = t.accent; c.fillRect(-4, h - 14, w + 8, 18); });
  const fw = (r, k) => wing(r, true, (w, h) => { c.fillStyle = k === 2 ? cA : base; c.fillRect(-4, -4, w + 8, h + 8); for (const s of [0, 1]) { c.save(); if (s) { c.translate(w, 0); c.scale(-1, 1); } fillp(c, k === 2 ? t.accent : t.secondary === base ? t.primary : t.secondary, [-4, -4], [w * (.1 + k * .03), -4], [w * (.06 + k * .03), h + 4], [-4, h + 4]); fillp(c, t.accent, [w * (.115 + k * .03), -4], [w * (.125 + k * .03), -4], [w * (.085 + k * .03), h + 4], [w * (.075 + k * .03), h + 4]); c.restore(); } });
  fw(R.fwMain, 0); fw(R.fwF1, 1); fw(R.fwF2, 2);
  const ep = (r, right) => clip(r, () => { c.save(); if (right) { c.translate(r.x + r.w, r.y); c.scale(-1, 1); } else c.translate(r.x, r.y); c.scale(400, 400); c.translate(-1.55, -.1); pat(c, t); c.restore(); });
  ep(R.rwepL, false); ep(R.rwepR, true);
  for (const [r, right] of [[R.rwepL, 0], [R.rwepR, 1]]) clip(r, () => { c.fillStyle = plateCol; c.save(); c.translate(r.x + r.w * (right ? .44 : .56), r.y + r.h * .34); c.transform(1, 0, -.2, 1, 0, 0); c.fillRect(-62, -44, 124, 88); c.restore(); c.translate(r.x + r.w * (right ? .44 : .56), r.y + r.h * .34); drawNumber(c, num, 66, numCol); });
  for (const r of [R.fwepL, R.fwepR]) clip(r, () => { c.fillStyle = plateCol; c.fillRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8); c.fillStyle = t.accent; c.fillRect(r.x - 4, r.y + r.h - 14, r.w + 8, 18); word(c, t.short, r.x + r.w / 2, r.y + r.h * .41, r.w * .5, 46, wc); });
  for (const [r, right] of [[R.finL, 0], [R.finR, 1]]) clip(r, () => { c.fillStyle = plateCol; c.fillRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8); c.save(); c.translate(r.x + r.w * (right ? .3 : .7), r.y + r.h * .42); drawNumber(c, num, 72, numCol); c.restore(); });
  /* swatches, tyre lettering mask (r = letters, g = ring), wheel cover, helmet */
  [t.primary, t.secondary, t.accent, '#ffffff', '#0a0b0d'].forEach((k, i) => { c.fillStyle = k; c.fillRect(R.sw.x + i * 70 - 4, R.sw.y - 5, 70, 70); });
  const s = R.side; c.fillStyle = '#000'; c.fillRect(s.x - 8, s.y - 8, s.w + 16, s.h + 16); c.fillStyle = '#f00'; c.save(); c.translate(s.x + s.w * .5, s.y + s.h * .5); c.font = '900 60px "Avenir Next","Arial Black",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.scale(1.25, .72); c.fillText('APEXLINE', 0, 3); c.restore(); c.fillStyle = '#0f0'; c.fillRect(s.x + s.w * .06, s.y + 22, s.w * .2, 15); c.fillRect(s.x + s.w * .74, s.y + 22, s.w * .2, 15);
  const w = R.cover; c.save(); c.translate(w.x + w.w / 2, w.y + w.h / 2); c.fillStyle = '#121418'; c.fillRect(-w.w / 2, -w.h / 2, w.w, w.h); for (let i = 0; i < 9; i++) { c.save(); c.rotate(i / 9 * 6.2832); c.fillStyle = i % 3 === 0 ? t.accent : lum(t.primary) > .12 ? t.primary : t.secondary; c.beginPath(); c.arc(0, 0, 126, -.24, .17); c.arc(0, 0, 98, .26, -.15, true); c.fill(); c.restore(); } c.restore();
  helmet(c, t, num);
  return canvas;
}
function helmet(c, t, num) { // u .5 = front; five original layouts picked by race number, team colours with personal twist
  const r = R.helmet, q = rng(num * 97 + 5), W = r.w, H = r.h, k = num % 5, sec = k % 2 ? t.primary : t.secondary, pri = k % 2 ? t.secondary : t.primary, acc = t.accent, hue = `hsl(${Math.floor(q() * 360)} 85% 56%)`;
  c.save(); c.beginPath(); c.rect(r.x, r.y, W, H); c.clip(); c.translate(r.x, r.y); c.fillStyle = pri; c.fillRect(0, 0, W, H);
  if (k === 0) { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? sec : hue; c.beginPath(); const x = (i + .5) / 8 * W; c.moveTo(x, 0); c.lineTo(x + 26, 0); c.lineTo(x + 52, H * .62); c.lineTo(x + 18, H * .62); c.fill(); } c.fillStyle = sec; c.fillRect(0, H * .68, W, H * .4); }
  if (k === 1) { c.fillStyle = sec; c.fillRect(0, H * .24, W, H * .1); c.fillStyle = hue; c.fillRect(0, H * .34, W, H * .035); c.fillStyle = sec; for (let i = 0; i < 16; i++) fillp(c, sec, [i * 40, H * .74], [i * 40 + 40, H * .74], [i * 40 + 20, H * .6]); c.fillRect(0, H * .74, W, H * .3); }
  if (k === 2) { c.fillStyle = sec; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W; x += 8) c.lineTo(x, H * (.5 + .17 * Math.cos(x / W * 6.283 * 2))); c.lineTo(W, H); c.fill(); c.strokeStyle = hue; c.lineWidth = 11; c.beginPath(); for (let x = 0; x <= W; x += 8) c.lineTo(x, H * (.46 + .17 * Math.cos(x / W * 6.283 * 2))); c.stroke(); c.fillStyle = hue; c.fillRect(0, 0, W, H * .12); }
  if (k === 3) { for (let j = 0; j < 7; j++) for (let i = 0; i < 20; i++) if ((i + j) % 2) { c.fillStyle = j % 3 ? sec : hue; const y = H * .04 + j * H * .075; fillp(c, c.fillStyle, [i * 32 + 16, y], [i * 32 + 32, y + H * .037], [i * 32 + 16, y + H * .075], [i * 32, y + H * .037]); } c.fillStyle = sec; c.fillRect(0, H * .7, W, H); }
  if (k === 4) { fillp(c, sec, [W * .5, 0], [W, 0], [W, H], [W * .5, H]); fillp(c, hue, [W * .46, 0], [W * .54, 0], [W * .54, H], [W * .46, H]); c.fillStyle = hue; c.fillRect(0, H * .72, W, H * .05); }
  c.fillStyle = acc; c.fillRect(0, H * .62, W, 7); // number on both temples, behind the visor
  for (const x of [.17, .83]) { c.save(); c.translate(W * x, H * .47); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0, 0, 40, 0, 7); c.fill(); drawNumber(c, num, 48, '#111318'); c.restore(); }
  c.restore();
}
