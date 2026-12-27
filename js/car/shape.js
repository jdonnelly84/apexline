// Original open-wheel car, modelled in code. Car frame: forward -z, right +x, up y, origin on the ground at car centre.
import { Kit, K, spline, resample, RIG, FX, clamp, mix, smooth, norm, add, sub, cross, dot } from './kit.js';
import { UV, R } from './atlas.js';

export const DIM = { FZ: -1.55, RZ: 1.85, FR: .355, RR: .36, FW: .28, RW: .38, FX: .80, RX: .752,
  FPIV: [.205, -2.155], RPIV: [.852, 2.425], SW: [0, .628, -.175], SWT: .34 };
const M = { paint: [.3, .12, 1, 0], satin: [.45, .1, .4, 0], carbon: [.38, .1, .7, 1], matte: [.62, .05, .1, 1], black: [.75, 0, 0, 0], rubber: [.86, 0, 0, 0],
  metal: [.28, .95, 0, 0], alloy: [.38, .8, .2, 0], gloss: [.12, .1, 1, 0], cloth: [.9, 0, 0, 0], glass: [.03, 1, 0, 0] };
const C = { white: [1, 1, 1], carbon: [.022, .023, .026], black: [.006, .006, .007], rubber: [.012, .012, .013], tread: [.017, .017, .018], alloy: [.1, .105, .115], steel: [.45, .45, .47],
  foam: [.018, .018, .02], disc: [.05, .045, .04], cloth: [.6, .6, .6] };
const S = { P: () => UV.sw(0), S: () => UV.sw(1), A: () => UV.sw(2), W: () => UV.sw(3), K: () => UV.sw(4) };

const LODS = [
  { l: 0, tubDz: .085, tubM: 16, covR: 26, covM: 18, podR: 24, podM: 28, wn: 16, seg: 40, prof: 1, haloN: 36, haloS: 10, hx: 28, hy: 20, arm: 8, slab: 10, fine: 1 },
  { l: 1, tubDz: .22, tubM: 7, covR: 9, covM: 7, podR: 8, podM: 11, wn: 6, seg: 18, prof: .5, haloN: 14, haloS: 5, hx: 10, hy: 8, arm: 4, slab: 4, fine: 0 },
  { l: 2, tubDz: .75, tubM: 4, covR: 4, covM: 4, podR: 4, podM: 5, wn: 4, seg: 7, prof: .25, haloN: 5, haloS: 3, hx: 6, hy: 4, arm: 3, slab: 1, fine: 0 }
];

export function buildShape(lod) {
  const D = LODS[lod], k = new Kit(), hi = lod === 0, lo = lod === 2;
  tub(k, D); cover(k, D); k.mirror(() => pod(k, D), swapPod); airbox(k, D); floor(k, D); rear(k, D); rearWing(k, D); frontWing(k, D);
  k.mirror(() => { wheel(k, D, true); wheel(k, D, false); }, u => { const q = R.side, x = u[0] * 2048, y = u[1] * 2048; return y >= q.y && y <= q.y + q.h && x >= q.x && x <= q.x + q.w ? [(2 * q.x + q.w - x) / 2048, u[1]] : u; }); halo(k, D); driver(k, D);
  if (!lo) { k.mirror(() => suspension(k, D)); k.mirror(() => mirrorPod(k, D)); }
  if (hi) { cockpit(k, D); trinkets(k, D); }
  k.bakeAO(hi ? {} : { cell: .06, rays: 16, steps: 7 });
  for (let i = 0; i < k.n; i++) if (k.rig[i * 4] === RIG.RFLAP) k.col[i * 4 + 3] = Math.max(.85, k.col[i * 4 + 3]); // keep the wing lettering legible from the chase camera
  return k;
}

// Split a row grid where the surface zone changes, so uv/material jumps stay crisp instead of smearing across the atlas.
function zones(rows, f) {
  const out = []; let z = null; const cl = (r, q) => r.map(p => { const c = p.slice(); Object.assign(c, { a: p.a, sd: p.sd, zn: q }); return c; });
  for (let i = 0; i < rows.length - 1; i++) { const q = f(i); if (q !== z) { out.push(cl(rows[i], q)); z = q; } out.push(cl(rows[i + 1], q)); } return out; }

/* ---------- body sections ---------- */
const T = {
  yt: K([[-2.56, .235], [-2.42, .282], [-2.2, .345], [-1.9, .432], [-1.55, .52], [-1.1, .602], [-.7, .648], [-.4, .668], [0, .688], [.5, .72], [.8, .74]]),
  yb: K([[-2.56, .125], [-2.35, .13], [-2.1, .172], [-1.8, .205], [-1.5, .21], [-1.15, .165], [-.8, .1], [-.4, .062], [.8, .05]]),
  w: K([[-2.56, .078], [-2.4, .1], [-2.1, .122], [-1.8, .144], [-1.5, .17], [-1.1, .208], [-.7, .252], [-.35, .296], [0, .325], [.4, .335], [.8, .33]]),
  nt: K([[-2.5, 2.5], [-1.5, 3.1], [-.6, 3.6], [.8, 3.6]]), nb: K([[-2.5, 2.6], [-1, 3.4], [.8, 4.5]]), ym: K([[-2.5, .5], [-1.4, .56], [-.5, .66], [.8, .7]])
};
const TIP = -2.5, OPEN = [-.43, .53];
const rim = z => { const t = (z - .05) / .48; return Math.abs(t) >= 1 ? 0 : .232 * (1 - Math.abs(t) ** 2.6) ** .5 * mix(1, .9, smooth(.1, -.4, z)); };
function tubSection(z, m, cut = true) { // right half, top centre -> bottom centre; .s = arc from top centre
  const yt = T.yt(z), yb = T.yb(z), w = T.w(z), ym = mix(yb, yt, T.ym(z)), nt = T.nt(z), nb = T.nb(z), P = [];
  for (let i = 0; i <= 36; i++) { const a = Math.PI / 2 * i / 36, s = Math.sin(a) ** (2 / nt), c = Math.cos(a) ** (2 / nt); P.push([w * s, ym + (yt - ym) * c]); }
  for (let i = 1; i <= 36; i++) { const a = Math.PI / 2 * i / 36, s = Math.sin(a) ** (2 / nb), c = Math.cos(a) ** (2 / nb); P.push([w * c, ym - (ym - yb) * s]); }
  // gentle scallop below the chine keeps the flanks from looking tubular
  for (const p of P) { const q = (p[1] - yb) / (yt - yb); p[0] *= 1 - .07 * smooth(-2.1, -1.2, z) * Math.exp(-(((q - .36) / .2) ** 2)); }
  let from = 0; const r = cut ? rim(z) : 0;
  if (r > 0) { let L = 0; for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); if (P[i][0] >= r) { from = L + d * (r - P[i - 1][0]) / (P[i][0] - P[i - 1][0]); break; } L += d; } }
  return resample(P, m, from);
}
const rimPt = z => { const p = tubSection(z, 2)[0]; return [p[0], p[1], z]; };
function tub(k, D) {
  let zs = []; for (let z = TIP; z < .8; z += D.tubDz * (z < -1.6 ? .8 : 1)) zs.push(z); zs.push(.8);
  const ends = D.l === 0 ? [0, .004, .015, .034, .06, .095] : D.l === 1 ? [0, .03, .1] : [0, .08];
  zs = zs.filter(z => !ends.some(e => Math.abs(z - OPEN[0] - e) < .03 || Math.abs(z - OPEN[1] + e) < .03)); for (const e of ends) zs.push(OPEN[0] + e, OPEN[1] - e);
  zs.sort((a, b) => a - b);
  const tip = D.l === 0 ? [1, .97, .88, .72, .5, .25, 0] : D.l === 1 ? [1, .8, 0] : [1, 0], rows = [], N = D.tubM;
  const mk = (z, zr, sc) => { const h = tubSection(z, N), cy = (T.yt(z) + T.yb(z)) / 2, row = []; let r;
    for (let j = N - 1; j >= 0; j--) { r = [h[j][0] * sc, cy + (h[j][1] - cy) * sc, zr]; r.a = h[j].s * sc; r.sd = 1; row.push(r); }
    for (let j = 0; j < N; j++) { r = [-h[j][0] * sc, cy + (h[j][1] - cy) * sc, zr]; r.a = h[j].s * sc; r.sd = -1; row.push(r); } return row; };
  for (const q of tip) rows.push(mk(TIP, TIP - .075 * q, Math.sqrt(1 - q * q)));
  for (const z of zs) if (z > TIP) rows.push(mk(z, z, 1));
  k.set({ mat: M.paint, col: C.white, rig: [0, 0, 0], fx: FX.PAINT });
  k.patch(rows, { uv: p => UV.body(p[2], p.a, p.sd), skip: (i, j) => j === N - 1 && rows[i][0][2] > OPEN[0] - .001 && rows[i][0][2] < OPEN[1] - .001 });
  k.set({ fx: 0 });
}
const E = { // engine cover control points by z: [x,y] curves
  yt: K([[.5, .955], [.8, .95], [1.15, .885], [1.55, .74], [1.95, .57], [2.25, .455]]), wt: K([[.5, .07], [.8, .066], [1.2, .05], [1.6, .04], [2.25, .034]]),
  x3: K([[.5, .115], [.8, .108], [1.2, .09], [1.6, .078], [2.25, .058]]), y3: K([[.5, .8], [.8, .78], [1.2, .69], [1.6, .57], [2, .44], [2.25, .385]]),
  x4: K([[.5, .245], [.8, .235], [1.2, .19], [1.6, .14], [2.25, .068]]), y4: K([[.5, .752], [.8, .728], [1.2, .625], [1.6, .5], [2, .395], [2.25, .355]]),
  x5: K([[.5, .368], [.8, .355], [1.2, .285], [1.6, .19], [2.25, .08]]), y5: K([[.5, .71], [.8, .665], [1.2, .55], [1.6, .43], [2.25, .315]]),
  y7: K([[.5, .05], [1.4, .06], [1.8, .14], [2.25, .23]])
};
const coverTop = z => E.yt(z);
function cover(k, D) {
  const n = D.covR, N = D.covM, rows = [];
  for (let i = 0; i <= n; i++) { const z = mix(.5, 2.25, (i / n) ** 1.05), yt = E.yt(z), wt = E.wt(z);
    const h = spline([[0, yt], [wt, yt], [wt * 1.25, mix(yt, E.y3(z), .45)], [E.x3(z), E.y3(z)], [E.x4(z), E.y4(z)], [E.x5(z), E.y5(z)], [E.x5(z), mix(E.y5(z), E.y7(z), .5)], [E.x5(z) * .8, E.y7(z)], [0, E.y7(z)]], N, { fine: 8 });
    const row = [], lean = smooth(1.1, .5, z), zz = y => z + lean * .11 * smooth(.72, .95, y); let r;
    for (let j = N - 1; j >= 0; j--) { r = [h[j][0], h[j][1], zz(h[j][1])]; r.a = h[j].s; r.sd = 1; row.push(r); }
    for (let j = 1; j < N; j++) { r = [-h[j][0], h[j][1], zz(h[j][1])]; r.a = h[j].s; r.sd = -1; row.push(r); } rows.push(row); }
  k.set({ mat: M.paint, col: C.white, fx: FX.PAINT });
  k.patch(rows, { uv: p => UV.body(p[2], p.a, p.sd) }); k.set({ fx: 0 });
  k.set({ mat: M.carbon, col: C.carbon }); k.cap(rows[0], [0, 0, -1], { centre: [0, .7, .5] }); k.cap(rows[n], [0, 0, 1]);
  // tail fin
  if (D.l < 2) {
    const zt = K([[0, 0], [.35, .075], [.7, .125], [1, .13]]), f = (u, v) => { const z = mix(1.02, 2.16, u), y0 = coverTop(z) - .03; return [0, mix(y0, coverTop(z) + zt(u), v), z + .05 * v * u]; };
    const uvf = r => (p, i, j) => { const u = (p[2] - 1.02) / 1.2, v = 1 - (p[1] - coverTop(clamp(p[2], .5, 2.2)) + .03) / .18; return UV.rect(r, r === R.finR ? 1 - u : u, v); };
    k.set({ mat: M.paint, col: C.white, fx: FX.PAINT }); const L = D.l ? [5, 1] : [16, 3];
    const flip = 1; k.slab(f, .011, L[0], L[1], { a: { uv: uvf(R.finL) }, b: { uv: uvf(R.finR) }, r: { uv: S.S } }); k.set({ fx: 0 });
  }
}
const ell = (cx, cy, w, h, n, seg, z) => { const r = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); r.push([cx + Math.sign(s) * Math.abs(s) ** (2 / n) * w, cy + Math.sign(c) * Math.abs(c) ** (2 / n) * h, typeof z === 'function' ? z(c) : z]); } return r; };
function airbox(k, D) {
  const n = [28, 10, 6][D.l], q = (z, g, rk = 1) => ell(0, .868, .082 + g, .073 + g, 2.5, n, c => z + rk * .035 * c);
  const rows = D.l === 0 ? [q(.86, -.03), q(.6, -.012), q(.51, -.008), q(.497, -.002), q(.494, .005), q(.5, .012), q(.53, .017), q(.65, .019), q(.8, .012), q(1.0, -.012)] : D.l === 1 ? [q(.7, -.012), q(.5, -.004), q(.5, .012), q(.65, .018), q(1, -.012)] : [q(.52, 0), q(.52, .014), q(1, -.012)];
  const dk = D.l === 0 ? 3 : D.l === 1 ? 1 : 0, lip = D.l === 0 ? 6 : D.l === 1 ? 2 : 0;
  k.patch(zones(rows, i => i < dk ? 0 : i < lip ? 1 : 2), { orient: 'out', col: p => p.zn ? C.white : C.black, mat: p => p.zn ? M.paint : M.black, fx: p => p.zn === 2 ? FX.PAINT : 0, uv: p => !p.zn ? [-1, -1] : p.zn === 1 ? S.A() : UV.body(p[2], Math.abs(p[0]) + (p[1] < .868 ? .1 : 0), Math.sign(p[0]) || 1) });
  k.set({ mat: M.black, col: C.black }); k.cap(rows[0].slice(0, n), [0, 0, -1]);
}
/* ---------- sidepods ---------- */
const PODS = [
  [-.13, [.338, .592], [.49, .618], [.665, .612], [.722, .572], [.69, .455], [.57, .412], [.45, .41], [.35, .43], [.332, .51]],
  [.1, [.318, .638], [.49, .655], [.69, .638], [.748, .585], [.705, .42], [.585, .315], [.49, .24], [.35, .2], [.3, .45]],
  [.4, [.29, .662], [.47, .662], [.69, .626], [.752, .558], [.705, .375], [.585, .225], [.55, .06], [.32, .05], [.27, .4]],
  [.8, [.25, .64], [.42, .628], [.645, .576], [.726, .5], [.69, .33], [.58, .19], [.56, .05], [.29, .05], [.23, .38]],
  [1.2, [.19, .555], [.33, .536], [.525, .482], [.6, .41], [.585, .275], [.5, .16], [.485, .05], [.23, .05], [.17, .33]],
  [1.6, [.11, .455], [.22, .436], [.35, .39], [.408, .33], [.4, .23], [.355, .14], [.34, .06], [.15, .06], [.1, .28]],
  [2.02, [.055, .38], [.11, .368], [.165, .338], [.195, .295], [.19, .235], [.175, .18], [.165, .13], [.09, .12], [.05, .24]]
];
const PF = PODS[0].slice(1).map((_, i) => [K(PODS.map(s => [s[0], s[i + 1][0]])), K(PODS.map(s => [s[0], s[i + 1][1]]))]);
const podRing = (z, m) => spline(PF.map(f => [f[0](z), f[1](z)]), m, { closed: true, fine: 10 });
function swapPod(u) { const q = R.podR, x = u[0] * 2048, y = u[1] * 2048; return x >= q.x - 1 && x <= q.x + q.w + 1 && y >= q.y && y <= q.y + q.h ? [(R.podL.x + q.x + q.w - x) / 2048, u[1]] : u; }
function pod(k, D) {
  const m = D.podM + 1, n = D.podR, rows = [], z0 = -.13, rake = y => (y - .5) * -.22; // upper lip leads
  const inset = (ring, d) => ring.map((p, i) => { const a = ring[i ? i - 1 : m - 2], b = ring[i < m - 1 ? i + 1 : 1], t = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...t) || 1; const q = [p[0] - t[1] / l * -d, p[1] + t[0] / l * -d]; q.s = p.s; return q; });
  const push = (ring, z, dark) => rows.push(ring.map(p => { const fade = smooth(.5, -.1, z), r = [p[0], p[1], z + rake(p[1]) * fade]; r.a = p.s; r.dk = dark; return r; }));
  const f = podRing(z0, m);
  if (D.l === 0) { push(inset(f, .035), z0 + .26, 1); push(inset(f, .022), z0 + .1, 1); push(inset(f, .018), z0 + .02, 1); push(inset(f, .013), z0 - .002, .5); push(inset(f, .006), z0 - .008, 0); push(f, z0, 0); }
  else if (D.l === 1) { push(inset(f, .025), z0 + .2, 1); push(inset(f, .015), z0, 1); push(f, z0, 0); } else { push(f, z0, 0); }
  for (let i = 1; i <= n; i++) { const z = mix(z0, 2.02, (i / n) ** (D.l ? 1 : 1.12)); push(podRing(z, m), z, 0); }
  const dk = D.l === 0 ? 3 : D.l === 1 ? 1 : 0, lip = D.l === 0 ? 5 : D.l === 1 ? 2 : 0;
  k.patch(zones(rows, i => i < dk ? 0 : i < lip ? 1 : 2), { col: p => p.zn ? C.white : C.black, fx: p => p.zn === 2 ? FX.PAINT : 0, mat: p => p.zn ? M.paint : M.black, uv: p => !p.zn ? [-1, -1] : p.zn === 1 ? S.A() : UV.podR(p[2], p.a) });
  k.set({ mat: M.black, col: C.black }); k.cap(rows[0].slice(0, m - 1), [0, 0, -1]); k.cap(rows[rows.length - 1].slice(0, m - 1), [0, 0, 1]);
}
/* ---------- floor, diffuser, tail ---------- */
const floorW = K([[-.78, .3], [-.62, .47], [-.42, .66], [-.2, .735], [.3, .745], [1.15, .735], [1.36, .63], [1.54, .56]]);
function floor(k, D) {
  k.set({ mat: M.carbon, col: C.carbon, rig: [0, 0, 0], fx: 0 });
  const n = [26, 8, 4][D.l], m = [6, 2, 1][D.l], y = (z, v) => .055 + .075 * smooth(-.42, -.78, z) + (D.l < 2 ? .022 * v ** 8 : 0);
  k.mirror(() => {
    k.slab((u, v) => { const z = mix(-.78, 1.54, u); return [mix(.02, floorW(z), v), y(z, v), z]; }, .014, n, m, D.l === 2 ? { rim: false } : {});
    if (D.l === 0) {
      // edge wing with stays
      k.slab((u, v) => { const z = mix(-.12, 1.16, u), b = Math.sin(u * Math.PI) ** .3; return [floorW(z) - .012 + .05 * v * b + .004, .098 + .016 * v, z]; }, .008, 20, 2, { r: { uv: S.A, col: () => C.white, mat: () => M.paint } });
      for (const z of [-.02, .3, .62, .94, 1.1]) k.box([floorW(z) - .004, .083, z], [.006, .05, .035]);
      for (const [x, h] of [[.3, .1], [.4, .085], [.5, .07]]) k.slab((u, v) => [x + .1 * u * u + .03 * v, mix(.03, .06 + h, v * (1 - .35 * u)), mix(-.8 + (x - .3) * .9, -.4 + (x - .3) * .5, u)], .007, 8, 3);
      for (const z of [.86, 1.0]) k.slab((u, v) => [mix(.6, .7, v), .068 + .035 * u, z + .1 * u], .006, 3, 2);
    }
    if (D.l < 2) k.slab((u, v) => { const z = mix(-.62, -.16, u); return [mix(.57, .742, smooth(0, 1, u)) + .015 * v, mix(.055, .055 + mix(.05, .15, Math.sin(Math.min(1, u * 1.25) * 1.57)) * (1 - .45 * smooth(.7, 1, u)), v), z + .06 * v]; }, .009, D.l ? 3 : 12, D.l ? 1 : 3, { r: { mat: () => M.paint, col: () => C.white, uv: S.A } });
  });
  const dy = u => .05 + .235 * u ** 1.55, dn = [12, 4, 2][D.l];
  k.slab((u, v) => [mix(-.475, .475, v), dy(u), mix(1.46, 2.3, u)], .012, dn, D.l ? 2 : 10);
  if (D.l < 2) { k.mirror(() => { k.slab((u, v) => { const z = mix(1.5, 2.3, u); return [.478 - .012 * v, mix(.05 + .075 * u ** 3, dy(u) + .03 * u, v), z]; }, .009, D.l ? 2 : 10, 2);
    if (!D.l) for (const x of [.13, .24, .35]) k.slab((u, v) => [x + .03 * u, mix(.055 + .11 * u ** 2, dy(u * .92 + .06), v), mix(1.6, 2.22, u)], .006, 8, 2); }); }
  if (!D.l) { k.set({ mat: M.black, col: [.05, .035, .02] }); k.box([0, .036, .35], [.3, .022, 2.0]); }
}
function rear(k, D) {
  const n = [18, 8, 5][D.l], sec = (z, w, h, y) => ell(0, y, w, h, 3.2, n, z);
  k.set({ mat: M.carbon, col: C.carbon });
  const rs = D.l === 0 ? [[2.0, .09, .085, .325], [2.2, .078, .072, .33], [2.38, .062, .062, .337], [2.5, .052, .062, .345], [2.515, .046, .056, .345]] : [[2.05, .09, .08, .325], [2.515, .05, .06, .345]];
  const rows = rs.map(r => sec(...r)); k.patch(rows); k.cap(rows[rows.length - 1].slice(0, n), [0, 0, 1]);
  k.set({ mat: M.gloss, col: [.12, .004, .004], fx: FX.RAIN });
  if (D.l) k.box([0, .345, 2.52], [.075, .1, .014]); else for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) k.box([(c - 1) * .024, .305 + r * .02, 2.519], [.019, .015, .012]);
  k.set({ fx: 0 });
  if (D.l < 2) { // exhaust
    const s = [18, 8][D.l], ring = (r, z) => ell(0, .462 - (z - 2.1) * -.06, r, r, 2, s, z), ex = [ring(.036, 2.12), ring(.043, 2.38), ring(.047, 2.385), ring(.05, 2.38), ring(.052, 2.1)];
    k.set({ mat: [.42, .9, 0, 0], col: [.2, .16, .12] }); k.patch(ex, { col: (p, i) => i === 0 ? C.black : i === 1 ? [.05, .04, .04] : [.22, .18, .14] }); k.set({ mat: M.black, col: C.black }); k.cap(ex[0].slice(0, s), [0, 0, 1]);
  }
}
function rearWing(k, D) {
  const W = .49, wn = D.wn, xs = D.l === 0 ? [-W, -.36, -.2, 0, .2, .36, W] : D.l === 1 ? [-W, 0, W] : [-W, W], paint = { mat: M.paint, col: C.white, fx: FX.PAINT };
  const face = (up, lowr) => p => { const u = (p[0] + W) / (2 * W); return p.k < 0 ? UV.rect(up, u, 1 - p.xc) : UV.rect(lowr, u, 1 - p.xc); };
  k.set({ ...paint, rig: [0, 0, 0] }); const sp = x => .016 * (1 - (x / W) ** 2);
  k.wing(xs.map(x => ({ x, y: .79 - sp(x), z: 2.19, c: .235, a: .17, t: .12, cam: .09 })), wn, { uv: p => p.k < 0 ? UV.rect(R.rwMain, (p[0] + W) / (2 * W), 1 - p.xc) : [-1, -1], col: p => p.k < 0 ? C.white : C.carbon, mat: p => p.k < 0 ? M.paint : M.carbon, fx: p => p.k < 0 ? FX.PAINT : 0 });
  k.set({ rig: [RIG.RFLAP, 0, 1] });
  k.wing(xs.map(x => ({ x: x * .985, y: .838, z: 2.405, c: .165, a: .6, t: .1, cam: .08 })), wn, { uv: face(R.rwFlapUp, R.rwFlapLo) });
  k.set({ rig: [0, 0, 0], fx: 0 });
  const zf = K([[.36, 2.27], [.5, 2.215], [.7, 2.15], [.8, 2.14], [.935, 2.165]]), zb = K([[.36, 2.42], [.46, 2.45], [.6, 2.52], [.72, 2.59], [.935, 2.6]]), n = [[8, 12], [2, 5], [1, 2]][D.l];
  k.set(paint);
  k.mirror(() => {
    const uv = r => p => UV.rect(r, (p[2] - 2.1) / .56, 1 - (p[1] - .33) / .63);
    const f = (u, v) => { const y = mix(.36, .935, v); return [W + .004 - .045 * smooth(.56, .36, y), y, mix(zf(y), zb(y), u)]; };
    // outer face reads left-to-right from tail to nose on the right side
    const o = p => { const u = 1 - (p[2] - 2.1) / .56; return UV.rect(R.rwepR, u, 1 - (p[1] - .33) / .63); };
    const probe = cross(sub(f(.51, .5), f(.5, .5)), sub(f(.5, .51), f(.5, .5)))[0] > 0, inn = { uv: S.S };
    k.slab(f, .011, n[0], n[1], { a: probe ? { uv: o } : inn, b: probe ? inn : { uv: o }, r: { uv: S.A } });
  }, u => { const q = R.rwepR, x = u[0] * 2048, y = u[1] * 2048; return x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h ? [(R.rwepL.x + q.x + q.w - x) / 2048, u[1]] : u; });
  k.set({ mat: M.carbon, col: C.carbon, fx: 0 });
  if (D.l < 2) {
    k.wing((D.l ? [-.455, .455] : [-.455, -.2, 0, .2, .455]).map(x => ({ x, y: .372 + .02 * (x / .455) ** 2, z: 2.25, c: .15, a: .28, t: .11, cam: .06 })), D.l ? 6 : 12);
    const pf = K([[.36, 2.02], [.5, 2.06], [.68, 2.1], [.83, 2.2]]), pb = K([[.36, 2.2], [.5, 2.17], [.68, 2.19], [.83, 2.36]]);
    k.mirror(() => k.slab((u, v) => { const y = mix(.36, .812, v); return [.078, y, mix(pf(y), pb(y), u)]; }, (u) => .003 + .011 * Math.sin(Math.PI * clamp(u, .03, .97)) ** .6, D.l ? 1 : 6, D.l ? 2 : 10));
    if (!D.l) { const r = [[.002, 2.3], [.014, 2.32], [.02, 2.38], [.019, 2.43], [.008, 2.48], [.001, 2.49]].map(([q, z]) => ell(0, .862, q, q * 1.25, 2, 12, z)); k.patch(r, { uv: S.A, col: () => C.white }); }
  }
}
/* ---------- front wing ---------- */
function frontWing(k, D) {
  const m = {
    main: { z: K([[0, -2.6], [.25, -2.585], [.55, -2.53], [.8, -2.47], [.89, -2.455]]), y: K([[0, .128], [.18, .125], [.4, .1], [.65, .088], [.89, .092]]), c: K([[0, .27], [.5, .27], [.89, .235]]), a: K([[0, .05], [.3, .1], [.89, .12]]), t: .1 },
    f1: { z: K([[0, -2.35], [.3, -2.31], [.55, -2.275], [.89, -2.235]]), y: K([[0, .165], [.35, .152], [.89, .14]]), c: K([[0, .12], [.35, .15], [.6, .15], [.89, .125]]), a: K([[0, .2], [.35, .36], [.89, .4]]), t: .1 },
    f2: { z: K([[0, -2.24], [.3, -2.18], [.55, -2.14], [.89, -2.125]]), y: K([[0, .2], [.35, .216], [.89, .2]]), c: K([[0, .1], [.3, .135], [.55, .125], [.89, .095]]), a: K([[0, .35], [.35, .55], [.89, .58]]), t: .095 }
  };
  const st = (q, xs) => xs.map(x => { const a = Math.abs(x); return { x, y: q.y(a), z: q.z(a), c: q.c(a), a: q.a(a), t: q.t, cam: .085 }; });
  const xs = D.l === 0 ? [.075, .16, .25, .34, .44, .55, .66, .77, .885] : D.l === 1 ? [.08, .34, .6, .885] : [.08, .885], W = .89;
  const opt = r => ({ uv: p => p.k < 0 ? UV.rect(r, (p[0] + W) / (2 * W), 1 - p.xc) : [-1, -1], col: p => p.k < 0 ? C.white : C.carbon, mat: p => p.k < 0 ? M.paint : M.carbon, fx: p => p.k < 0 ? FX.PAINT : 0 });
  k.set({ mat: M.paint, col: C.white, rig: [0, 0, 0], fx: 0 });
  const full = [...xs.map(x => -x).reverse(), 0, ...xs]; k.wing(st(m.main, full), D.wn, opt(R.fwMain));
  for (const s of [1, -1]) { const X = xs.map(x => x * s); if (s < 0) X.reverse();
    k.set({ rig: [0, 0, 0] }); if (D.l < 2) k.wing(st(m.f1, X), D.wn, opt(R.fwF1));
    k.set({ rig: [RIG.FFLAP, 0, 1] }); k.wing(st(m.f2, X), D.wn, opt(R.fwF2)); }
  k.set({ rig: [0, 0, 0], fx: FX.PAINT });
  const zf = K([[.05, -2.5], [.16, -2.46], [.29, -2.3]]), zb = K([[.05, -2.0], [.2, -2.0], [.29, -2.03]]), n = [[10, 5], [3, 2], [1, 1]][D.l];
  k.mirror(() => {
    const f = (u, v) => { const y = mix(.05, .29, v); return [.888 + .03 * u * u * (1 - .5 * v), y, mix(zf(y), zb(y), u)]; }, o = p => UV.rect(R.fwepR, 1 - (p[2] + 2.52) / .55, 1 - (p[1] - .04) / .27);
    const pr = cross(sub(f(.51, .5), f(.5, .5)), sub(f(.5, .51), f(.5, .5)))[0] > 0, inn = { uv: S.S };
    k.slab(f, .01, n[0], n[1], { a: pr ? { uv: o } : inn, b: pr ? inn : { uv: o }, r: { uv: S.A } });
    if (D.l === 0) { k.set({ mat: M.carbon, col: C.carbon, fx: 0 });
      k.slab((u, v) => [.888 + .055 * v * Math.sin(Math.PI * clamp(u * .85 + .12, 0, 1)), .052 + .022 * u * u, mix(-2.49, -2.0, u)], .008, 10, 2);
      k.wing([{ x: .893, y: .096, z: -2.34, c: .2, a: .14, t: .07 }, { x: .945, y: .108, z: -2.27, c: .13, a: .2, t: .07 }], 10, { uv: S.A, mat: () => M.paint, col: () => C.white });
    }
  }, u => { const q = R.fwepR, x = u[0] * 2048, y = u[1] * 2048; return x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h ? [(q.x * 2 + q.w - x) / 2048, (y - q.y + R.fwepL.y) / 2048] : u; });
  k.set({ fx: 0 });
}
/* ---------- wheels ---------- */
function wheel(k, D, front) {
  const [cz, r, w, cx, id] = front ? [DIM.FZ, DIM.FR, DIM.FW, DIM.FX, 1] : [DIM.RZ, DIM.RR, DIM.RW, DIM.RX, 3], h = w / 2, cy = r, X = v => cx + v, seg = D.seg, side = s => D.l === 0
    ? [[.236, s * (h - .022)], [.255, s * (h - .006)], [.29, s * h], [.32, s * (h - .005)], [r - .018, s * (h - .017)], [r - .006, s * (h - .034)], [r - .001, s * (h - .058)]]
    : D.l === 1 ? [[.236, s * (h - .02)], [.29, s * h], [r - .016, s * (h - .015)], [r - .001, s * (h - .05)]] : [[.23, s * (h - .01)], [r - .02, s * h], [r, s * (h - .05)]];
  const so = side(1), si = side(-1), nT = D.l === 2 ? 1 : 2; // so: outer bead -> tread
  k.set({ rig: [RIG.SPIN, id, 0], mat: M.rubber, col: C.rubber, fx: FX.SIDEWALL });
  const sideN = D.l === 0 ? 5 : D.l === 1 ? 3 : 2;
  for (const s of [so, si]) for (let q = 0; q < 2; q++) { // half circles so the lettering strip can repeat
    const sg = Math.max(4, seg / 2 | 0), P = s.slice(0, sideN).map(([rr, x]) => { const row = []; for (let i = 0; i <= sg; i++) { const a = (q + i / sg) * Math.PI; const p = [X(x), cy + Math.cos(a) * rr, cz + Math.sin(a) * rr]; p.u = i / sg; p.v = (rr - .236) / (r - .018 - .236); row.push(p); } return row; });
    k.patch(P, { orient: [s === so ? 1 : -1, 0, 0], uv: p => UV.rect(R.side, s === so ? 1 - p.u : p.u, 1 - p.v) });
  }
  k.set({ fx: FX.TREAD, col: C.tread });
  const tr = [...so.slice(sideN - 1), ...(nT > 1 ? [[r + .001, 0]] : []), ...si.slice(sideN - 1).reverse()]; k.lathe(tr.map(([a, b]) => [a, X(b)]), seg, cy, cz);
  k.set({ fx: 0, mat: M.alloy, col: C.alloy });
  const o = h - .022, cov = p => { const q = R.cover, y = (p[1] - cy) / .215, z = (p[2] - cz) / .215; return UV.rect(q, .5 - z * .49, .5 - y * .49); };
  if (D.l === 2) { k.set({ mat: M.satin, col: C.white }); const ring = []; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; ring.push([X(o), cy + Math.cos(a) * .232, cz + Math.sin(a) * .232]); } k.cap(ring, [1, 0, 0], { uv: cov });
    k.set({ mat: M.black, col: C.black }); k.cap(ring.map(p => [X(-h + .02), p[1], p[2]]), [-1, 0, 0]); return; }
  if (D.l === 1) { k.lathe([[.237, X(o)], [.224, X(o - .004)], [.21, X(o - .02)]], seg, cy, cz, { uv: S.A, col: () => C.white, orient: [1, 0, 0] }); k.set({ mat: M.satin, col: C.white }); k.lathe([[.212, X(o - .02)], [.125, X(o - .012)], [.05, X(o - .03)], [.001, X(o - .012)]], seg, cy, cz, { uv: cov, orient: [1, 0, 0] });
    k.set({ mat: M.black, col: C.black }); k.lathe([[.237, X(-o)], [.12, X(-o + .03)], [.001, X(-o + .03)]], seg, cy, cz, { orient: [-1, 0, 0] }); return; }
  // rim: lip, barrel, cover annulus, spokes, disc, nut
  k.lathe([[.2365, X(o - .004)], [.236, X(o + .006)], [.229, X(o + .008)], [.223, X(o)], [.216, X(o - .018)]], seg, cy, cz, { uv: S.A, col: () => C.white, orient: [1, 0, 0] });
  k.set({ mat: M.satin, col: C.white }); k.lathe([[.217, X(o - .018)], [.19, X(o - .008)], [.16, X(o - .006)], [.135, X(o - .014)], [.128, X(o - .024)], [.13, X(o - .05)]], seg, cy, cz, { uv: cov, orient: [1, 0, 0] });
  k.set({ mat: M.alloy, col: C.alloy }); const ns = 9;
  for (let i = 0; i < ns; i++) for (const e of [-1, 1]) { const a0 = i / ns * Math.PI * 2; k.slab((u, v) => { const rr = mix(.036, .134, u), a = a0 + e * mix(.13, .1, u) + (v - .5) * mix(.2, .085, u) + .22 * u; return [X(o - .034 + .014 * Math.sin(u * Math.PI * .9)), cy + Math.cos(a) * rr, cz + Math.sin(a) * rr]; }, .012, 3, 1); }
  k.set({ mat: M.alloy, col: C.steel }); k.lathe([[.046, X(o - .045)], [.044, X(o - .018)], [.036, X(o - .012)], [.03, X(o - .012)]], 14, cy, cz, { orient: [1, 0, 0] }); k.lathe([[.03, X(o - .014)], [.028, X(o + .004)], [.02, X(o + .007)], [.001, X(o + .007)]], 10, cy, cz, { uv: S.A, col: () => C.white, orient: [1, 0, 0] });
  k.set({ mat: M.black, col: C.disc, fx: FX.DISC }); k.lathe([[.17, X(o - .075)], [.165, X(o - .068)], [.075, X(o - .068)], [.03, X(o - .066)]], 30, cy, cz, { orient: [1, 0, 0] });
  k.set({ fx: 0, mat: M.black, col: C.black }); k.lathe([[.222, X(o - .03)], [.215, X(o - .09)], [.17, X(o - .09)]], 28, cy, cz, { orient: [1, 0, 0] });
  // inner side: barrel plus a stationary brake drum with duct
  k.set({ mat: M.alloy, col: [.04, .042, .046] }); k.lathe([[.2365, X(-o + .004)], [.236, X(-o - .006)], [.226, X(-o - .006)], [.215, X(-o + .05)]], seg, cy, cz, { orient: [-1, 0, 0] });
  k.set({ mat: M.carbon, col: C.carbon, rig: [RIG.HUB, id, 0] }); k.lathe([[.212, X(-o + .05)], [.205, X(-o + .006)], [.19, X(-o - .006)], [.1, X(-o - .014)], [.001, X(-o - .012)]], 26, cy, cz, { orient: [-1, 0, 0] });
  const ix = X(-o - .014); k.slab((u, v) => [ix - .03 + .034 * u, mix(-.05, .05, v) + cy + (front ? .03 : -.01), cz - .21 + .13 * u], .06, 3, 3, {});
}
/* ---------- suspension ---------- */
function suspension(k, D) {
  const arm = (out, inn, id, c = .024, th = .0075) => { k.set({ mat: [.5, .05, .25, 1], col: [.015, .015, .017], rig: [RIG.ARM, id, 0], fx: 0 }); const n = D.l ? 1 : 3, p = []; for (let i = 0; i <= n; i++) p.push(out.map((v, q) => mix(v, inn[q], i / n))); k.tube(p, [th, c], D.arm, { nocap: true, wt: (_, i) => 1 - i / n }); };
  const F = DIM.FZ, Rz = DIM.RZ;
  arm([.69, .468, F + .01], [.12, .43, F - .24], 1); arm([.69, .468, F + .02], [.15, .468, F + .26], 1);
  arm([.69, .235, F - .01], [.1, .238, F - .25], 1); arm([.69, .235, F + .02], [.15, .232, F + .29], 1);
  arm([.68, .25, F + .005], [.14, .45, F + .04], 1, .017, .0085); if (!D.l) arm([.69, .345, F - .11], [.12, .345, F - .15], 1, .018, .007);
  arm([.6, .492, Rz - .02], [.09, .44, Rz - .3], 3); arm([.6, .492, Rz + .01], [.05, .405, Rz + .27], 3);
  arm([.6, .215, Rz - .02], [.16, .2, Rz - .36], 3); arm([.6, .215, Rz + .02], [.06, .285, Rz + .3], 3);
  arm([.62, .36, Rz], [.05, .345, Rz + .03], 3, .018, .018); if (!D.l) { arm([.6, .3, Rz + .12], [.05, .33, Rz + .19], 3, .016, .007); arm([.6, .24, Rz - .04], [.08, .47, Rz - .13], 3, .015, .0085); }
}
/* ---------- halo, mirrors, driver, cockpit ---------- */
function halo(k, D) {
  const h = [[.272, .67, .5], [.283, .765, .46], [.28, .835, .3], [.262, .864, .06], [.205, .874, -.17], [.105, .876, -.335], [0, .876, -.385]], full = [...h, ...h.slice(0, -1).reverse().map(p => [-p[0], p[1], p[2]])];
  k.set({ mat: M.paint, col: C.white, rig: [0, 0, 0], fx: 0 });
  const hp = spline(full, D.haloN, {}), band = i => D.l === 0 && ((i > 10 && i < 13) || (i > D.haloN - 15 && i < D.haloN - 12));
  const hr = []; { const seg = D.haloS, n = hp.length; for (let i = 0; i < n; i++) { const t = norm(sub(hp[Math.min(n - 1, i + 1)], hp[Math.max(0, i - 1)])), s2 = norm(cross(t, [0, 1, 0])), u = norm(cross(s2, t)), row = []; for (let q = 0; q <= seg; q++) { const w = q / seg * Math.PI * 2, c = Math.cos(w), e = Math.sin(w), g = D.l ? 1 : .85; row.push(add(add(hp[i], u, Math.sign(c) * Math.abs(c) ** g * .0215), s2, Math.sign(e) * Math.abs(e) ** g * .027)); } hr.push(row); } }
  k.patch(zones(hr, i => band(i) ? 1 : 0), { uv: p => p.zn ? S.A() : S.S() });
  const pl = spline([[0, .872, -.36], [0, .825, -.43], [0, .74, -.52], [0, .63, -.63]], D.l ? 3 : 10, {});
  k.tube(pl, t => [mix(.015, .034, smooth(0, .3, t)) + .02 * t * t, .0125 + .005 * (1 - Math.sin(Math.PI * t))], D.l ? 4 : 10, { uv: S.S, nocap: true });
}
function mirrorPod(k, D) {
  const cx = .445, cy = .742, cz = -.36, n = D.l ? 6 : 14, q = (z, w, h) => ell(cx, cy, w, h, 3, n, c => z);
  k.set({ mat: M.paint, col: C.white, rig: [0, 0, 0], fx: 0 });
  const rows = D.l ? [q(cz - .07, .03, .008), q(cz, .085, .03)] : [q(cz - .075, .02, .003), q(cz - .065, .05, .014), q(cz - .035, .076, .025), q(cz, .086, .031), q(cz + .008, .084, .029), q(cz + .006, .08, .026)];
  k.patch(rows, { uv: (p, i) => D.l ? S.P() : i > 3 ? S.K() : S.P() });
  if (D.l) k.cap(rows[1].slice(0, n), [0, 0, 1], { col: () => C.black, uv: () => [-1, -1], mat: () => M.glass });
  else { k.set({ mat: M.glass, col: [.75, .78, .8], fx: FX.CHROME }); const v0 = k.n; k.cap(q(cz + .004, .081, .027).slice(0, n), [0, 0, 1]);
    for (let i = v0; i < k.n; i++) { const m = norm([-.34 + (k.pos[i * 3] - cx) * 1.1, .035 + (k.pos[i * 3 + 1] - cy) * 1.6, .93]); k.nor.splice(i * 3, 3, ...m); } // slightly convex, aimed at the driver
    k.set({ mat: M.carbon, col: C.carbon, fx: 0 });
    k.tube([[.27, .6, cz + .03], [.36, .665, cz - .01], [.42, .722, cz - .025]], [.006, .016], 8, { nocap: true }); k.tube([[.38, .6, -.13], [.41, .66, -.25], [.44, .722, cz - .02]], [.006, .011], 6, { nocap: true }); }
}
export const HEAD = [0, .742, .185];
function driver(k, D) {
  const [hx, hy, hz] = HEAD, nu = D.hx, nv = D.hy, rows = [];
  for (let i = 0; i <= nv; i++) { const t = i / nv * Math.PI, y = Math.cos(t), s = Math.sin(t), row = [];
    for (let j = 0; j <= nu; j++) { const a = (j / nu + .5) * Math.PI * 2, fx = Math.sin(a), fz = -Math.cos(a); // starts at the back; u=.5 faces forward
      let rx = .124, rz = fz < 0 ? .15 : .148, ry = y > 0 ? .128 : .15; const jaw = y < 0 ? 1 - .22 * y * y * (fz > 0 ? 1.3 : .75) : 1; const p = [hx + fx * s ** .92 * rx * jaw, hy + y * ry, hz + fz * s ** .92 * rz * jaw]; p.u = j / nu; p.v = i / nv; row.push(p); } rows.push(row); }
  k.set({ mat: M.gloss, col: C.white, rig: [RIG.HEAD, 0, 1], fx: 0 }); k.patch(rows, { uv: p => UV.rect(R.helmet, 1 - p.u, p.v) });
  if (D.l < 2) { // visor, proud of the shell
    const vn = D.l ? 6 : 18, vm = D.l ? 2 : 5, V = []; for (let i = 0; i <= vm; i++) { const row = []; for (let j = 0; j <= vn; j++) { const a = (j / vn - .5) * 2.75, e = Math.abs(j / vn - .5) * 2, th = mix(1.2, 1.86 - .1 * e ** 3, i / vm) + .06 * e * e, s = Math.sin(th) ** .92, y = Math.cos(th), g = D.l ? .008 : .004; row.push([hx + Math.sin(a) * s * (.124 + g), hy + y * (y > 0 ? .128 : .15), hz - Math.cos(a) * s * ((Math.cos(a) > 0 ? .15 : .148) + g)]); } V.push(row); }
    k.set({ mat: [.06, .6, 1, 0], col: [.012, .013, .02], fx: FX.VISOR }); k.patch(V, { orient: [0, 0, -1] }); k.set({ fx: 0 });
  }
  if (!D.l) k.slab((u, v) => [0, hy + .128 * Math.sin(mix(1.5, .5, u)) + .012 * v * Math.sin(Math.PI * u), hz + .146 * Math.cos(mix(1.5, .5, u)) + .008 * v], .05, 5, 1, { mat: () => M.gloss, uv: S.A });
  // headrest horseshoe and shoulders
  k.set({ rig: [0, 0, 0], mat: M.cloth, col: C.foam }); const hp = [[.197, .652, -.02], [.195, .674, .12], [.187, .7, .28], [.15, .72, .4], [.07, .725, .45], [0, .725, .46]];
  if (D.l < 2) k.tube(spline([...hp, ...hp.slice(0, -1).reverse().map(p => [-p[0], p[1], p[2]])], D.l ? 9 : 26, {}), D.l ? [.045, .034] : t => { const e = .3 + .7 * Math.min(1, Math.min(t, 1 - t) * 9) ** .5; return [.043 * e, .033 * e]; }, D.l ? 5 : 12, { pow: .75 });
  if (D.l < 2) { const s = D.l ? 6 : 14, T2 = [[.62, .06, .07], [.6, .1, .09], [.55, .19, .11], [.45, .2, .12], [.3, .19, .13]].map(([y, w, d]) => { const r = []; for (let i = 0; i <= s; i++) { const a = i / s * Math.PI * 2; r.push([Math.sin(a) * w, y, .22 + Math.cos(a) * d]); } return r; });
    k.set({ col: C.white }); k.patch(T2, { uv: S.S }); }
  if (D.l) { k.set({ mat: M.black, col: C.black }); const lp = []; const n = D.l === 1 ? 7 : 4; for (let i = 0; i <= n; i++) { const p = rimPt(mix(OPEN[0] + .001, OPEN[1] - .001, i / n)); lp.push([p[0], p[1] - .02, p[2]]); } for (let i = n - 1; i > 0; i--) lp.push([-lp[i][0], lp[i][1], lp[i][2]]); k.cap(lp, [0, 1, 0], { centre: [0, .64, .05] }); }
}
// steering wheel local -> car: lx right, ly up in the wheel plane, lz towards the driver
export const swAxis = [0, Math.sin(DIM.SWT), Math.cos(DIM.SWT)], swUp = [0, Math.cos(DIM.SWT), -Math.sin(DIM.SWT)];
const sw = (x, y, z) => { const c = DIM.SW; return [c[0] + x, c[1] + y * swUp[1] + z * swAxis[1], c[2] + y * swUp[2] + z * swAxis[2]]; };
function cockpit(k, D) {
  // inner walls
  const n = 22, rows = [];
  for (let i = 0; i <= n; i++) { const z = mix(OPEN[0] + .0008, OPEN[1] - .0008, .5 - .5 * Math.cos(i / n * Math.PI)), p = rimPt(z), h = [[p[0], p[1]], [p[0] * .985, p[1] - .012], [p[0] * .97, p[1] - .08], [p[0] * .95, .4], [p[0] * .75, .24], [0, .21]], row = [];
    for (let j = 0; j < h.length; j++) row.push([h[j][0], h[j][1], z]); for (let j = h.length - 2; j >= 0; j--) row.push([-h[j][0], h[j][1], z]); rows.push(row); }
  k.set({ mat: M.matte, col: [.014, .0145, .016], rig: [0, 0, 0], fx: 0 }); k.patch(rows, { orient: 'in' });
  // padded coaming
  const lp = []; for (let i = 0; i <= 26; i++) { const p = rimPt(mix(OPEN[0] + .0005, OPEN[1] - .0005, .5 - .5 * Math.cos(i / 26 * Math.PI))); lp.push([p[0], p[1] + .002, p[2]]); } for (let i = 25; i > 0; i--) lp.push([-lp[i][0], lp[i][1], lp[i][2]]);
  k.set({ mat: M.cloth, col: C.foam }); k.tube(lp, [.009, .012], 8, { closed: true });
  // steering column + yoke
  k.set({ mat: M.carbon, col: C.carbon, rig: [RIG.SWHEEL, 0, 1] }); k.tube([sw(0, 0, -.16), sw(0, 0, -.01)], .02, 10);
  const pl = (x, y, zf, d, o) => { // extruded plate from an outline in the wheel plane
    const ring = x.map((v, i) => sw(v, y[i], zf)), back = x.map((v, i) => sw(v, y[i], zf - d)); k.cap(ring, swAxis, o); k.cap(back, swAxis.map(v => -v), o); k.patch([[...ring, ring[0]], [...back, back[0]]].map(r => r.map(p => p.slice())), o); };
  const ol = [[-.1, .055], [-.075, .07], [.075, .07], [.1, .055], [.115, .02], [.112, -.02], [.09, -.05], [.045, -.062], [-.045, -.062], [-.09, -.05], [-.112, -.02], [-.115, .02]]; pl(ol.map(p => p[0]), ol.map(p => p[1]), .012, .024, {});
  const bz = [[-.062, .052], [.062, .052], [.066, .048], [.066, -.018], [.062, -.022], [-.062, -.022], [-.066, -.018], [-.066, .048]]; k.set({ mat: M.gloss, col: C.black }); pl(bz.map(p => p[0]), bz.map(p => p[1]), .018, .008, {});
  for (const s of [1, -1]) { k.set({ mat: M.cloth, col: C.foam }); const g = spline([[.098, .062, 0], [.124, .06, .002], [.136, .03, .004], [.137, -.01, .004], [.128, -.045, .002], [.1, -.058, 0]].map(p => [p[0] * s, p[1], p[2]]), 12, {}); k.tube(g.map(p => sw(...p)), [.0165, .014], 10); }
  const btn = (x, y, r, c, h = .006) => { k.set({ mat: M.satin, col: c }); const n2 = 10, a = [], b = []; for (let i = 0; i <= n2; i++) { const t = i / n2 * Math.PI * 2; a.push(sw(x + Math.cos(t) * r, y + Math.sin(t) * r, .012)); b.push(sw(x + Math.cos(t) * r * .85, y + Math.sin(t) * r * .85, .012 + h)); } k.patch([a, b]); k.cap(b.slice(0, n2), swAxis); };
  const B = [[.4, .008, .008], [.005, .2, .03], [.55, .3, .005], [.008, .05, .45], [.4, .4, .4], [.3, .015, .22]];
  for (const s of [1, -1]) { btn(s * .085, .042, .0075, B[s > 0 ? 0 : 1]); btn(s * .092, .018, .0075, B[s > 0 ? 2 : 3]); btn(s * .092, -.008, .0075, B[s > 0 ? 4 : 5]); btn(s * .06, -.041, .0125, [.03, .03, .032], .013); } btn(0, -.042, .013, [.45, .2, .02], .013);
  k.set({ fx: FX.LED }); for (let i = 0; i < 11; i++) { const c = i < 4 ? [.0, .75, .04] : i < 8 ? [.9, .008, .005] : [.02, .05, 1]; k.set({ mat: [.4, 0, 0, i / 11], col: c }); const x = (i - 5) * .0108, q = (a, b) => sw(x + a * .0042, .0605 + b * .0032, .0128); k.patch([[q(-1, -1), q(-1, 1)], [q(1, -1), q(1, 1)]], { orient: swAxis }); }
  k.set({ fx: 0 });
  // paddles
  for (const s of [1, -1]) { k.set({ mat: M.carbon, col: C.carbon }); k.slab((u, v) => sw(s * mix(.05, .125, u), mix(.008, .042, v), -.026), .004, 2, 2); }
  // gloves and forearms
  for (const s of [1, -1]) {
    k.set({ mat: M.cloth, col: C.white, rig: [RIG.SWHEEL, 0, 1] });
    const c0 = [s * .147, .006, -.002], G = []; for (let i = 0; i <= 10; i++) { const t = i / 10 * Math.PI, row = []; for (let j = 0; j <= 14; j++) { const a = j / 14 * Math.PI * 2; row.push(sw(c0[0] + Math.sin(t) * Math.cos(a) * .024 + s * .006, c0[1] - .006 + Math.cos(t) * .046, c0[2] - .006 + Math.sin(t) * Math.sin(a) * .031)); } G.push(row); } k.patch(G, { uv: S.P });
    for (let f = 0; f < 4; f++) { const y = .036 - f * .021, r = [.0098, .0104, .0102, .009][f]; k.tube(spline([[s * .162, y, -.016], [s * .15, y + .001, -.03], [s * .128, y + .002, -.027], [s * .113, y + .002, -.008], [s * .112, y, .009], [s * .12, y - .001, .014]].map(p => sw(...p)), 8, {}), t => r * (1 - .25 * t ** 3), 6, { uv: f % 2 ? S.S : S.P }); }
    k.tube(spline([[s * .155, .03, .016], [s * .138, .046, .022], [s * .118, .052, .02], [s * .098, .052, .019]].map(p => sw(...p)), 7, {}), t => .0125 * (1 - .3 * t * t), 8, { uv: S.A });
    const wr = sw(s * .158, -.022, .012), el = [s * .2, .47, .16], pth = [0, .12, .3, .55, .8, 1].map(t => { const p = wr.map((v, i) => mix(v, el[i], t)); p[0] += s * .02 * Math.sin(t * Math.PI); return p; });
    k.tube(pth, t => mix(.026, .047, t ** .7), 12, { nocap: true, wt: (p, i) => clamp(1 - i / 4, 0, 1), uv: (p, i) => i === 0 ? S.A() : S.S() });
  }
}
function trinkets(k, D) {
  k.set({ mat: M.carbon, col: C.carbon, rig: [0, 0, 0], fx: 0 });
  // camera pod above the airbox, pitot on the nose, small antenna
  k.box([0, .962, .66], [.02, .02, .05]); k.patch([[.001, .55], [.016, .56], [.022, .6], [.022, .68], [.012, .73], [.001, .74]].map(([r, z]) => ell(0, .982, r * 1.5, r * .8, 2.6, 12, z)), { uv: S.A, col: () => C.white, mat: () => M.paint });
  k.wing([{ x: -.13, y: .984, z: .6, c: .05, a: 0, t: .1, cam: 0 }, { x: .13, y: .984, z: .6, c: .05, a: 0, t: .1, cam: 0 }], 8);
  k.tube([[0, .585, -1.15], [0, .665, -1.15], [0, .672, -1.19]], .004, 6);
  k.tube([[0, .86, 1.2], [0, .97, 1.24]], [.012, .003], 6);
}
