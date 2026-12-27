// Pure layout maths (no THREE, no DOM; safe to import from the simulation or node).
// Turns raw track data into consistent cross-sections: where the barrier really stands, where the pit lane runs,
// which parts of the lap are bridge decks, and how far the ground ribbon may extend before it meets another leg.
import { clamp, lerp, smooth } from './util.js';
import { TrackPath } from '../core/path.js';

export const KERB_W = 1.35;

// Where two legs of a street lap share one avenue the surveyed widths can overlap; pull both facing edges back so a wall fits between.
export function separateLegs(track) {
  const { x, y, z, wl, wr } = track, n = x.length, wide = Math.max(...wl, ...wr) * 2 + 2, lim = [new Float32Array(n).fill(99), new Float32Array(n).fill(99)]; let any = false;
  for (let i = 0; i < n; i++) { let b = wide * wide, m = -1; for (let k = 0; k < n; k++) { const dx = x[k] - x[i], dz = z[k] - z[i], d = dx * dx + dz * dz; if (d < b) { const a = Math.abs(i - k); if (Math.min(a, n - a) > 30 && Math.abs(y[k] - y[i]) < 3.4) { b = d; m = k; } } }
    if (m < 0) continue; const p = (i + n - 1) % n, q = (i + 1) % n, sd = (x[m] - x[i]) * -(z[q] - z[p]) + (z[m] - z[i]) * (x[q] - x[p]) > 0 ? 1 : 0, d = Math.sqrt(b) / 2 - 1; const w = (sd ? wr : wl)[i]; if (d < w) { lim[sd][i] = Math.max(3, d); any = true; } }
  if (!any) return track; const out = [wl.slice(), wr.slice()];
  for (let sd = 0; sd < 2; sd++) for (let i = 0; i < n; i++) for (let k = -14; k <= 14; k++) { const v = lim[sd][(i + k + n) % n] + Math.max(0, Math.abs(k) - 3) * .22; if (v < out[sd][i]) out[sd][i] = v; }
  return { ...track, wl: out[0], wr: out[1] };
}
// Doubles the sample density with the same Catmull-Rom curve the simulation drives on, so tight hairpins stay round.
export function refine(track0) { const track = separateLegs(track0);
  const n = track.x.length, cr = (A, i, a = A[(i + n - 1) % n], b = A[i], c = A[(i + 1) % n], d = A[(i + 2) % n]) => (9 * (b + c) - a - d) / 16, two = f => A => { if (!A || !A.length) return A; const o = new Array(n * 2), m = A.length; for (let i = 0; i < n; i++) { const B = m === n ? A : null; o[i * 2] = B ? A[i] : A[Math.floor(i * m / n)]; o[i * 2 + 1] = f(B || A, i); } return o; };
  const C = two(cr), M = two((A, i) => (A[i] + A[(i + 1) % n]) / 2), K = two((A, i) => A[i]), W = track.wall || {}, R = track.runoff || {}; return { ...track, x: C(track.x), y: C(track.y), z: C(track.z), wl: M(track.wl), wr: M(track.wr), bank: M(track.bank), wall: { l: M(W.l), r: M(W.r) }, runoff: { l: K(R.l), r: K(R.r) } };
}
export const fineLayout = track => { const t = refine(track); return new Layout(t, new TrackPath(t)); };
// Barrier distances as actually built (metres outside the track file's road edge, slightly negative where two legs overlap, one per original sample), for simulation use.
export function effectiveWalls(track, L = fineLayout(track)) { const f = (sd, raw) => Array.from({ length: track.x.length }, (_, i) => Math.round((L.wall[sd][i * 2] + L.w[sd][i * 2] - raw[i]) * 100) / 100); return { l: f(0, track.wl), r: f(1, track.wr) }; }

export class Layout {
  constructor(track, path) {
    this.track = track; this.path = path; const n = this.n = path.n, st = this.step = path.step, T = track;
    this.x = T.x; this.y = T.y; this.z = T.z; this.w = [T.wl, T.wr]; this.rx = new Float64Array(n); this.rz = new Float64Array(n);
    for (let i = 0; i < n; i++) { this.rx[i] = -path.tz[i]; this.rz[i] = path.tx[i]; }
    this.buildHash(); this.findCrossings();
    const F = () => new Float32Array(n);
    this.room = [F(), F()]; this.wall = [F(), F()]; this.ext = [F(), F()]; this.out = [F(), F()];
    const rawWall = [T.wall?.l, T.wall?.r];
    for (let sd = 0; sd < 2; sd++) {
      const room = this.room[sd], tmp = F();
      for (let i = 0; i < n; i += 2) tmp[i] = this.findRoom(i, sd); for (let i = 1; i < n; i += 2) tmp[i] = Math.min(tmp[i - 1], tmp[(i + 1) % n]);
      for (let i = 0; i < n; i++) { let m = 1e9; for (let k = -2; k <= 2; k++) m = Math.min(m, tmp[(i + k + n) % n]); room[i] = m; }
      for (let i = 0; i < n; i++) { let m = 0; for (let k = -4; k <= 4; k++) m += room[(i + k + n) % n]; tmp[i] = Math.min(room[i] + .6, m / 9); }
      room.set(tmp);
      const W = this.wall[sd], raw = rawWall[sd];
      for (let i = 0; i < n; i++) { let v = raw && raw.length ? +raw[Math.floor(i * raw.length / n)] : 9; if (!(v > 0)) v = 1; tmp[i] = v; }
      // soften one-sample jumps without ever moving a barrier closer than the data says by more than the blur
      for (let p = 0; p < 4; p++) { for (let i = 0; i < n; i++) W[i] = (tmp[(i + n - 1) % n] + 2 * tmp[i] + tmp[(i + 1) % n]) / 4; tmp.set(W); }
      for (let i = 0; i < n; i++) {
        let v = Math.min(W[i], Math.max(room[i] - 1.4, .9)); if (this.deck[i]) v = Math.min(v, 1.1); else if (this.cause[i] > 0) v = Math.min(v, lerp(14, 1.1, smooth(0, .8, this.cause[i])));
        if (this.under[i]) v = Math.min(v, 3.4); W[i] = Math.max(v, .8);
      }
    }
    this.layPit();
    for (let sd = 0; sd < 2; sd++) for (let i = 0; i < n; i++) {
      const c = this.cause[i], beyond = this.deck[i] ? .45 : lerp(7, .5, smooth(0, .7, c)); let base = this.outer[sd][i];
      this.ext[sd][i] = Math.max(base + .45, Math.min(base + beyond, this.room[sd][i] - .3));
      this.out[sd][i] = c > .25 || this.deck[i] ? this.ext[sd][i] : Math.max(this.ext[sd][i] + .3, Math.min(this.ext[sd][i] + 11, this.room[sd][i]));
    }
    this.markWaterEdges();
    this._lim = { l: 0, r: 0 }; this.tunnel = new Uint8Array(n);
    for (const t of T.scene?.tunnels || []) this.each(t.s0, t.s1, i => { this.tunnel[i] = 1; });
  }
  idx(s) { return Math.round(this.path.wrap(s) / this.step) % this.n; }
  each(s0, s1, f) { const a = this.idx(s0); let c = Math.round(this.path.wrap(s1 - s0) / this.step); if (c === 0 && s1 !== s0) c = this.n - 1; for (let k = 0; k <= c; k++) f((a + k) % this.n, k, c); }
  buildHash() {
    const n = this.n, X = this.x, Z = this.z; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < n; i++) { x0 = Math.min(x0, X[i]); x1 = Math.max(x1, X[i]); z0 = Math.min(z0, Z[i]); z1 = Math.max(z1, Z[i]); }
    this.b = { x0, x1, z0, z1 }; const c = this.hc = 24; this.hw = Math.floor((x1 - x0) / c) + 1; this.hh = Math.floor((z1 - z0) / c) + 1; const N = this.hw * this.hh;
    const start = this.hs = new Int32Array(N + 1), cell = new Int32Array(n); for (let i = 0; i < n; i++) { cell[i] = Math.floor((X[i] - x0) / c) + this.hw * Math.floor((Z[i] - z0) / c); start[cell[i] + 1]++; }
    for (let i = 0; i < N; i++) start[i + 1] += start[i]; const f = start.slice(), L = this.hl = new Int32Array(n); for (let i = 0; i < n; i++) L[f[cell[i]]++] = i;
    this._i = -1; this._sd = 0;
  }
  // Distance from (x,z) to the nearest road edge within rad (negative on the road). Ignores samples more than `above` metres over yRef.
  edge(x, z, rad = 60, yRef = 1e9, above = 1e9) {
    const R = rad + 12, c = this.hc, b = this.b, X = this.x, Z = this.z, i0 = Math.max(0, Math.floor((x - R - b.x0) / c)), i1 = Math.min(this.hw - 1, Math.floor((x + R - b.x0) / c)), j0 = Math.max(0, Math.floor((z - R - b.z0) / c)), j1 = Math.min(this.hh - 1, Math.floor((z + R - b.z0) / c));
    let best = rad, bi = -1, bs = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * this.hw + i; for (let q = this.hs[k], e = this.hs[k + 1]; q < e; q++) {
      const m = this.hl[q], dx = x - X[m], dz = z - Z[m]; if (this.y[m] > yRef + above) continue; const sd = dx * this.rx[m] + dz * this.rz[m] > 0 ? 1 : 0, d = Math.sqrt(dx * dx + dz * dz) - this.w[sd][m]; if (d < best) { best = d; bi = m; bs = sd; } } }
    this._i = bi; this._sd = bs; return best;
  }
  findRoom(i, sd) {
    const sg = sd ? 1 : -1, w = this.w[sd][i], rx = this.rx[i] * sg, rz = this.rz[i] * sg; let ok = 1;
    for (let o = 2; o <= 64; o += o < 12 ? 1.5 : 3) { const x = this.x[i] + rx * (w + o), z = this.z[i] + rz * (w + o); if (this.edge(x, z, o + 1, this.y[i], 3.4) < o - .55 - o * .02) break; ok = o; }
    return ok;
  }
  findCrossings() {
    const n = this.n, st = this.step, gapS = Math.ceil(70 / st); this.deck = new Uint8Array(n); this.under = new Uint8Array(n); this.cause = new Float32Array(n); this.low = new Float32Array(n).fill(0); this.crossings = []; this.open = new Uint8Array(n);
    const X = this.x, Z = this.z, Y = this.y, c = this.hc, b = this.b;
    // real crossovers only: segments that intersect in plan
    for (let i = 0; i < n; i++) { const cx = Math.floor((X[i] - b.x0) / c), cz = Math.floor((Z[i] - b.z0) / c), i2 = (i + 1) % n;
      for (let j = Math.max(0, cz - 1); j <= Math.min(this.hh - 1, cz + 1); j++) for (let k = Math.max(0, cx - 1); k <= Math.min(this.hw - 1, cx + 1); k++) for (let q = this.hs[j * this.hw + k]; q < this.hs[j * this.hw + k + 1]; q++) {
        const m = this.hl[q], da = Math.abs(i - m); if (m <= i || Math.min(da, n - da) < gapS) continue; const m2 = (m + 1) % n;
        const o = (ax, az, bx, bz, px, pz) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);
        if (o(X[i], Z[i], X[i2], Z[i2], X[m], Z[m]) * o(X[i], Z[i], X[i2], Z[i2], X[m2], Z[m2]) <= 0 && o(X[m], Z[m], X[m2], Z[m2], X[i], Z[i]) * o(X[m], Z[m], X[m2], Z[m2], X[i2], Z[i2]) <= 0) this.crossings.push(Y[i] > Y[m] ? { up: i, lo: m } : { up: m, lo: i });
      } }
    for (const cr of this.crossings) {
      const { up, lo } = cr, span = Math.ceil(90 / st); cr.dy = Y[up] - Y[lo]; if (cr.dy < 3.6) { for (const c of [up, lo]) for (let k = -Math.ceil(26 / st); k <= Math.ceil(26 / st); k++) this.open[(c + k + n) % n] = 1; continue; } // too shallow for a bridge: leave a level crossing with no barriers across it
      for (let k = -span; k <= span; k++) { const i = (up + k + n) % n; let d = 1e9; for (let q = -span; q <= span; q++) { const m = (lo + q + n) % n, e = Math.hypot(X[i] - X[m], Z[i] - Z[m]) - Math.max(this.w[0][m], this.w[1][m]) - Math.max(this.w[0][i], this.w[1][i]) * .5; if (e < d) d = e; }
        if (d < 5.2 && Y[i] - Y[lo] > 2) this.deck[i] = 1; this.cause[i] = Math.max(this.cause[i], 1 - smooth(14, 62, d)); this.low[i] = Y[lo]; }
      for (let q = -span; q <= span; q++) { const m = (lo + q + n) % n; let d = 1e9; for (let k = -span; k <= span; k++) { const i = (up + k + n) % n; d = Math.min(d, Math.hypot(X[i] - X[m], Z[i] - Z[m]) - Math.max(this.w[0][i], this.w[1][i])); } if (d < 14) this.under[m] = 1; }
    }
  }
  layPit() {
    const n = this.n, p = this.track.pit, F = () => new Float32Array(n); this.outer = [F(), F()]; this.outer[0].set(this.wall[0]); this.outer[1].set(this.wall[1]);
    this.pit = null; if (!p) return; const sd = p.side === 'L' ? 0 : 1, path = this.path, len = path.wrap(p.s1 - p.s0) || 1, bs0 = path.wrap(p.boxS0 - p.s0), bs1 = path.wrap(p.boxS1 - p.s0);
    const P = this.pit = { sd, len, s0: p.s0, s1: p.s1, bs0, bs1, on: new Uint8Array(n), in: F(), out: F(), wall: F(), box: F() };
    const rr = Math.min(80, len * .25), W = this.wall[sd], O = this.outer[sd], room = this.room[sd];
    this.each(p.s0, p.s1, (i, k) => {
      const u = k * this.step, m = Math.min(smooth(0, rr, u), smooth(0, rr, len - u)), c = -1.6 + 11.6 * m, box = Math.min(smooth(bs0 - 45, bs0 - 4, u), 1 - smooth(bs1 + 4, bs1 + 45, u));
      const lim = Math.max(room[i] - 1, 7), inn = Math.max(0, c - 2.6); let out = Math.max(0, c + 2.6 + box * 7.8); if (out > lim) out = lim;
      P.on[i] = 1; P.in[i] = Math.min(inn, Math.max(0, out - 5)); P.out[i] = out; P.box[i] = out - P.in[i] > 12 ? box : 0; P.wall[i] = P.in[i] > 2.4 ? P.in[i] - .55 : 0; O[i] = Math.max(Math.min(W[i], lim), out + .7);
    });
    // taper the outside barrier into and out of the pit zone so it never steps sideways across the lane
    for (let pass = 0; pass < 28; pass++) for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n, m = Math.max(O[a], O[b]) - 1.1; if (O[i] < m && !this.deck[i] && !this.under[i]) O[i] = Math.min(m, Math.max(room[i] - 1, O[i])); }
    for (let i = 0; i < n; i++) W[i] = P.wall[i] || O[i];
  }
  markWaterEdges() { // where water starts close to the track the ground ribbon ends in a quay wall
    this.quay = [new Uint8Array(this.n), new Uint8Array(this.n)];
    for (const w of this.track.scene?.water || []) { const sd = w.side === 'L' ? 0 : 1; this.each(w.s0, w.s1, i => { const e = Math.max(w.dist, this.outer[sd][i] + .7); if (e < this.room[sd][i] && e < 46 && !this.deck[i]) { this.ext[sd][i] = e; this.out[sd][i] = e + .05; this.quay[sd][i] = 1; } }); }
  }
  // Height of the ground ribbon at `off` metres outside the road edge.
  ribY(i, sd, off) {
    const w = this.w[sd][i], o = this.outer[sd][i], f = off > o ? o + (off - o) * .25 : off; return this.y[i] - Math.tan(this.track.bank[i]) * (sd ? 1 : -1) * (w + f);
  }
  px(i, sd, off) { return this.x[i] + this.rx[i] * (sd ? 1 : -1) * (this.w[sd][i] + off); }
  pz(i, sd, off) { return this.z[i] + this.rz[i] * (sd ? 1 : -1) * (this.w[sd][i] + off); }
  // Lateral room for a car centre line: positive metres from the centre line to the barrier on each side. Reuses one object.
  wallLimits(s) {
    const f = this.path.wrap(s) / this.step, i = Math.floor(f) % this.n, j = (i + 1) % this.n, k = f - Math.floor(f), o = this._lim, W = this.wall, w = this.w;
    o.l = (w[0][i] + W[0][i]) * (1 - k) + (w[0][j] + W[0][j]) * k; o.r = (w[1][i] + W[1][i]) * (1 - k) + (w[1][j] + W[1][j]) * k; return o;
  }
  // Signed lateral offset of the pit fast-lane centre at s, or null outside the pit zone.
  pitD(s) {
    const P = this.pit; if (!P) return null; const f = this.path.wrap(s) / this.step, i = Math.floor(f) % this.n, j = (i + 1) % this.n, k = f - Math.floor(f); if (!P.on[i]) return null; const J = P.on[j] ? j : i, sg = P.sd ? 1 : -1;
    const c = q => this.w[P.sd][q] + P.in[q] + Math.min(2.6, (P.out[q] - P.in[q]) / 2); return sg * lerp(c(i), c(J), k);
  }
  pitBox(k, count = 11) { // stop position for team k: {s,d}
    const P = this.pit, u = P.bs0 + (P.bs1 - P.bs0) * (k + .5) / count, s = this.path.wrap(P.s0 + u), i = this.idx(s); return { s, d: (P.sd ? 1 : -1) * (this.w[P.sd][i] + P.in[i] + 6.2) };
  }
}
// Grid slot k (0 = pole): car centre position. The painted front bar is 3 m further on.
export function gridSlot(track, k) { const pole = track.gridSide === 'L' ? -1 : 1, sg = k % 2 ? -pole : pole, w = Math.min(track.wl[0], track.wr[0]); return { s: ((track.startLineS || 0) - 10 - k * 8 + track.length) % track.length, d: sg * Math.min(3.4, w * .5) }; }

// Relaxed racing line used only for the darker rubbered-in strip.
export function rubberLine(L) {
  const n = L.n, d = new Float32Array(n), r = new Float32Array(n), W = L.w, c = L.path.curv; let q = new Float32Array(n);
  for (let it = 0; it < 260; it++) { const st = it < 160 ? 8 : it < 220 ? 4 : 2;
    for (let i = 0; i < n; i++) { const a = (i + n - st) % n, b = (i + st) % n, mx = (L.x[a] + L.rx[a] * d[a] + L.x[b] + L.rx[b] * d[b]) / 2, mz = (L.z[a] + L.rz[a] * d[a] + L.z[b] + L.rz[b] * d[b]) / 2;
      const t = (mx - L.x[i]) * L.rx[i] + (mz - L.z[i]) * L.rz[i]; q[i] = clamp(d[i] + (t - d[i]) * .9, -W[0][i] + 1.3, W[1][i] - 1.3); } d.set(q); }
  const v = new Float32Array(n); let vmax = 92; for (let i = 0; i < n; i++) v[i] = Math.min(vmax, Math.sqrt(32 / Math.max(Math.abs(c[i]) * .8, 1e-4)));
  for (let p = 0; p < 2; p++) { for (let k = 2 * n - 1; k >= 0; k--) { const i = k % n, j = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * 38 * L.step)); } for (let k = 0; k < 2 * n; k++) { const i = k % n, j = (i + n - 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * 11 * L.step)); } }
  const brake = new Uint8Array(n); for (let i = 0; i < n; i++) { const j = (i + 1) % n, dec = (v[i] * v[i] - v[j] * v[j]) / (2 * L.step); brake[i] = dec > 12 ? 1 : 0; r[i] = clamp(.45 + (dec > 8 ? .45 : 0) + Math.min(.4, Math.abs(c[i]) * 14)); }
  for (let p = 0; p < 3; p++) { for (let i = 0; i < n; i++) q[i] = (r[(i + n - 1) % n] + r[i] * 2 + r[(i + 1) % n]) / 4; r.set(q); }
  return { d, r, v, brake };
}
