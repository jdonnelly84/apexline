// Height field that follows the circuit, joins the verge ribbons and never pokes through them.
import { clamp, lerp, smooth, fbm, vnoise, lin, mixc, Geo } from './util.js';

export const GROUND = { // base, second tone, distant tone per theme (track.scene.ground overrides the base)
  desert: ['#b79a6c', '#a88656', '#c4a878'], park: ['#5d7f3a', '#4c6c30', '#6a8a44'], street: ['#8a8983', '#7c7b76', '#8f8e88'], coast: ['#a08d66', '#8d7b58', '#a3946e'], forest: ['#4b6833', '#3d5829', '#44612f'], hills: ['#7f8446', '#6c7238', '#8c8f52'], 'night-city': ['#55565a', '#4a4b4f', '#5a5b60'], marina: ['#99938a', '#8a857c', '#8f8b7c'] };
const HILL = { desert: 5, park: 9, street: .6, coast: 2.5, forest: 46, hills: 40, 'night-city': .5, marina: 14 };

export class Terrain {
  constructor(track, L, q) {
    this.L = L; const S = track.scene || {}, th = this.theme = S.theme || 'park', b = L.b, m = 330, cell = this.cell = Math.max(q.name === 'low' ? 22 : 17, Math.max(b.x1 - b.x0, b.z1 - b.z0) / 135);
    const axis = (a, c) => { const n = Math.ceil((c - a + 2 * m) / cell), o = []; let g = cell, p = a - m; const pre = []; for (let k = 0; k < 9; k++) { g *= 1.62; p -= g; pre.unshift(p); } for (let k = 0; k <= n; k++) o.push(a - m + k * cell); g = cell; p = o[o.length - 1]; for (let k = 0; k < 9; k++) { g *= 1.62; p += g; o.push(p); } return { v: Float32Array.from(pre.concat(o)), lo: 9, a0: a - m, n }; };
    this.ax = axis(b.x0, b.x1); this.az = axis(b.z0, b.z1); const nx = this.nx = this.ax.v.length, nz = this.nz = this.az.v.length, N = nx * nz; this.h = new Float32Array(N); this.dist = new Float32Array(N); this.near = new Int32Array(N); this.sd = new Uint8Array(N); this.wet = new Uint8Array(N);
    // coarse copy of the lap for smooth inverse-distance blending
    const n = L.n, st = Math.max(3, Math.round(n / 140)), cx = [], cy = [], cz = [], ci = []; for (let i = 0; i < n; i += st) { cx.push(L.x[i]); cy.push(L.y[i]); cz.push(L.z[i]); ci.push(i); }
    const hill = S.hills ?? HILL[th] ?? 8, wat = []; for (const w of S.water || []) { const on = new Uint8Array(n); let lo = 1e9; L.each(w.s0, w.s1, i => { on[i] = 1; lo = Math.min(lo, L.y[i]); }); wat.push({ on, sd: w.side === 'L' ? 0 : 1, d: w.dist, lv: lo - (w.dist < 30 ? 1.9 : 1.3) }); }
    for (const l of S.landmarks || []) if (l.type === 'lake') { const i = L.idx(l.s), sd = l.side === 'L' ? 0 : 1; wat.push({ c: [L.px(i, sd, l.dist + 75), L.pz(i, sd, l.dist + 75)], r: 70, lv: L.y[i] - 1.5 }); }
    this.wat = wat; const m1 = cx.length;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = this.ax.v[i], z = this.az.v[j], k = j * nx + i; let sw = 0, sy = 0, bd = 1e18, bi = 0; for (let q2 = 0; q2 < m1; q2++) { const dx = x - cx[q2], dz = z - cz[q2], d2 = dx * dx + dz * dz + 60; const w = 1 / (d2 * d2); sw += w; sy += w * cy[q2]; if (d2 < bd) { bd = d2; bi = q2; } }
      let base = sy / sw, dn, ni, sd; const far = Math.sqrt(bd);
      if (far < 150) { dn = L.edge(x, z, 140); ni = L._i; sd = L._sd; if (ni < 0) { dn = 140; } } else { dn = far - 7; ni = -1; }
      if (ni < 0) { ni = ci[bi]; sd = (x - L.x[ni]) * L.rx[ni] + (z - L.z[ni]) * L.rz[ni] > 0 ? 1 : 0; }
      this.dist[k] = dn; this.near[k] = ni; this.sd[k] = sd; const amp = hill * smooth(25, 420, dn), nse = (fbm(x / 260 + 7, z / 260 + 3, 4) - .36) * 2.1; let h = base + nse * amp + (fbm(x / 60, z / 60, 2) - .5) * Math.min(3, hill * .2) * smooth(12, 60, dn); if (dn > 420) h += smooth(420, 2600, dn) * hill * (1.2 + 2 * fbm(x / 900, z / 900, 3));
      if (dn < 140) { const e = L.ext[sd][ni], pl = L.ribY(ni, sd, Math.min(Math.max(dn, 0), e)); let w = 1 - smooth(e + 3, e + 62, dn); h = lerp(h, pl, w); if (L.cause[ni] > 0) h = lerp(h, L.low[ni], smooth(0, .55, L.cause[ni])); }
      for (const w of wat) { let u; if (w.on) { if (sd !== w.sd || !w.on[ni]) continue; u = dn - w.d; } else u = w.r * (.8 + .4 * vnoise(x / 40, z / 40)) - Math.hypot(x - w.c[0], z - w.c[1]); u = Math.min(u, dn - L.ext[sd][ni] - 2); if (w.on && w.d < 46 && L.quay[sd][ni]) u = dn - w.d; if (u > -26 && dn > 4) { const t = smooth(-26, 8, u); h = lerp(Math.max(h, w.lv + .7), w.lv - 3.2, w.d < 46 && w.on ? smooth(-6, 5, u) : t); if (u > -14) this.wet[k] = 1; } }
      this.h[k] = h;
    }
    // shore vertices beside water stay above its surface
    if (wat.length) { const lv = new Float32Array(N).fill(-1e9); for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (!this.wet[k]) continue; const y = this.levelAt(i, j); for (let a = -1; a < 2; a++) for (let b2 = -1; b2 < 2; b2++) lv[k + a * nx + b2] = Math.max(lv[k + a * nx + b2], y); } for (let k = 0; k < N; k++) if (!this.wet[k] && this.dist[k] > 6) this.h[k] = Math.max(this.h[k], lv[k] + .8); }
    // clamp under every ribbon
    for (let i = 0; i < n; i++) for (let sd = 0; sd < 2; sd++) { const E = L.ext[sd][i], w = L.w[sd][i], dk = L.deck[i]; for (let o = -w; ; o += 6.5) { if (o > E) o = E; this.press(L.px(i, sd, o), L.pz(i, sd, o), L.ribY(i, sd, o) - (dk ? 5.2 : .38)); if (o >= E) break; } }
  }
  levelAt(i, j) { const k = j * this.nx + i; for (const w of this.wat) { if (w.on) { if (w.on[this.near[k]] && this.sd[k] === w.sd) return w.lv; } else if (Math.hypot(this.ax.v[i] - w.c[0], this.az.v[j] - w.c[1]) < w.r + 70) return w.lv; } return this.wat[0].lv; }
  cellOf(A, v) { const V = A.v; if (v >= A.a0 && v < A.a0 + A.n * this.cell) return A.lo + Math.min(A.n - 1, Math.floor((v - A.a0) / this.cell)); let a = 0, b = V.length - 2; while (a < b) { const m = (a + b + 1) >> 1; if (V[m] <= v) a = m; else b = m - 1; } return a; }
  press(x, z, y) { const i = this.cellOf(this.ax, x), j = this.cellOf(this.az, z), k = j * this.nx + i, h = this.h; if (h[k] > y) h[k] = y; if (h[k + 1] > y) h[k + 1] = y; if (h[k + this.nx] > y) h[k + this.nx] = y; if (h[k + this.nx + 1] > y) h[k + this.nx + 1] = y; }
  at(x, z) { // exact height of the drawn triangles
    const i = this.cellOf(this.ax, x), j = this.cellOf(this.az, z), X = this.ax.v, Z = this.az.v, k = j * this.nx + i, h = this.h, u = clamp((x - X[i]) / (X[i + 1] - X[i])), v = clamp((z - Z[j]) / (Z[j + 1] - Z[j])), a = h[k], b = h[k + 1], c = h[k + this.nx], d = h[k + this.nx + 1]; return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  // Height of whatever is on top: verge ribbon near the road, terrain elsewhere.
  top(x, z) { const L = this.L, d = L.edge(x, z, 80), i = L._i, s = L._sd; if (i >= 0) { const e = L.ext[s][i], o = L.out[s][i]; if (d <= e) return L.ribY(i, s, Math.max(d, 0)); if (d < o) return Math.max(this.at(x, z), lerp(L.ribY(i, s, e), this.at(x, z) - .3, (d - e) / (o - e))); } return this.at(x, z); }
  nearAt(x, z) { const i = this.cellOf(this.ax, x), j = this.cellOf(this.az, z), X = this.ax.v, Z = this.az.v, k = (z - Z[j] > (Z[j + 1] - Z[j]) / 2 ? j + 1 : j) * this.nx + (x - X[i] > (X[i + 1] - X[i]) / 2 ? i + 1 : i), o = this._n || (this._n = {}); o.d = this.dist[k]; o.i = this.near[k]; o.s = this.sd[k]; return o; }
  isWet(x, z) { const i = this.cellOf(this.ax, x), j = this.cellOf(this.az, z), k = j * this.nx + i, w = this.wet; return w[k] | w[k + 1] | w[k + this.nx] | w[k + this.nx + 1]; }
  green(x, z, dn) { return smooth(.5, .6, fbm(x / 90 + 31, z / 90 + 5, 3)) * smooth(18, 34, dn); } // parks and planted plots inside the city
  tone(x, z, dn, slope, out) { // vertex colour shared with the verges
    const G = this.G || (this.G = (() => { const s = this.L.track.scene || {}, g = GROUND[this.theme] || GROUND.park, b = s.ground || g[0]; const B = this.urban ? mixc(b, '#8d8c88', .62) : lin(b), k = (h, f) => { const c = lin(h), r = lin(g[0]); return [B[0] * c[0] / r[0], B[1] * c[1] / r[1], B[2] * c[2] / r[2]].map(v => clamp(v)); }; return [B, k(g[1]), k(g[2])]; })());
    if (this.urban) { const g = lin('#5f7a42'), w = this.green(x, z, dn); const n = fbm(x / 40, z / 40, 2); for (let c = 0; c < 3; c++) out[c] = lerp(G[0][c] * (.86 + .28 * n), g[c], w); return out; }
    const n = fbm(x / 70 + 3, z / 70 + 9, 3), t = smooth(.35, .68, n), f = smooth(60, 400, dn) * .7; for (let c = 0; c < 3; c++) { let v = lerp(G[0][c], G[1][c], t); v = lerp(v, G[2][c], f); out[c] = v; } if (slope > .35) { const r = lin('#7d715d'), w = smooth(.35, .8, slope); for (let c = 0; c < 3; c++) out[c] = lerp(out[c], r[c], w); } return out;
  }
  build(THREE, mat, night, pave) {
    const { nx, nz, h } = this, X = this.ax.v, Z = this.az.v, T = [], tile = 26, L = this.L, c = [0, 0, 0], meshes = [];
    const cover = (k) => this.dist[k] < L.ext[this.sd[k]][this.near[k]] - .5 && !L.cause[this.near[k]];
    for (let J = 0; J < nz - 1; J += tile) for (let I = 0; I < nx - 1; I += tile) {
      const g = new Geo(null, 900), i1 = Math.min(I + tile, nx - 1), j1 = Math.min(J + tile, nz - 1), w = i1 - I + 1;
      for (let j = J; j <= j1; j++) for (let i = I; i <= i1; i++) { const k = j * nx + i, iL = Math.max(0, i - 1), iR = Math.min(nx - 1, i + 1), jU = Math.max(0, j - 1), jD = Math.min(nz - 1, j + 1), dx = (h[j * nx + iR] - h[j * nx + iL]) / (X[iR] - X[iL]), dz = (h[jD * nx + i] - h[jU * nx + i]) / (Z[jD] - Z[jU]), l = 1 / Math.hypot(dx, 1, dz), dn = this.dist[k]; this.tone(X[i], Z[j], dn, Math.hypot(dx, dz), c);
        const pv = pave * (1 - smooth(300, 700, dn)) * (this.urban ? 1 - this.green(X[i], Z[j], dn) : 1); g.cr = c[0]; g.cg = c[1]; g.cb = c[2]; g.light = night ? .16 + .84 * Math.exp(-Math.max(dn - 14, 0) / 26) : 1; const v = g.v(X[i], h[k], Z[j], -dx * l, l, -dz * l); g.L[v * 4 + 1] = 0; g.L[v * 4 + 2] = this.wet[k] ? 160 : 0; g.L[v * 4 + 3] = pv * 255; }
      for (let j = J; j < j1; j++) for (let i = I; i < i1; i++) { const k = j * nx + i, a = (j - J) * w + i - I; if (cover(k) && cover(k + 1) && cover(k + nx) && cover(k + nx + 1)) { const p = this.near[k], d = q => { const e = Math.abs(this.near[q] - p); return Math.min(e, L.n - e); }; if (d(k + 1) < 7 && d(k + nx) < 7 && d(k + nx + 1) < 9) continue; } g.tri(a, a + w, a + 1); g.tri(a + 1, a + w, a + w + 1); }
      const geo = g.build(THREE); if (geo) { const M = new THREE.Mesh(geo, mat); M.receiveShadow = true; M.name = 'terrain'; meshes.push(M); }
    } return meshes;
  }
  buildWater(THREE, mat, night) {
    if (!this.wat.length) return null; const g = new Geo(null, 4096), { nx, nz, wet } = this, X = this.ax.v, Z = this.az.v; const lv = (i, j) => this.levelAt(i, j);
    const c = lin(night ? '#070d14' : this.theme === 'park' || this.theme === 'forest' ? '#1c3a34' : '#0d4a63'); g.cr = c[0]; g.cg = c[1]; g.cb = c[2]; for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i; if (!(wet[k] | wet[k + 1] | wet[k + nx] | wet[k + nx + 1])) continue; const y = wet[k] ? lv(i, j) : wet[k + 1] ? lv(i + 1, j) : wet[k + nx] ? lv(i, j + 1) : lv(i + 1, j + 1); const a = g.v(X[i], y, Z[j], 0, 1, 0), b = g.v(X[i], y, Z[j + 1], 0, 1, 0), d = g.v(X[i + 1], y, Z[j + 1], 0, 1, 0), e = g.v(X[i + 1], y, Z[j], 0, 1, 0); g.q(a, b, d, e); }
    const geo = g.build(THREE); if (!geo) return null; const M = new THREE.Mesh(geo, mat); M.name = 'water'; return M;
  }
}
