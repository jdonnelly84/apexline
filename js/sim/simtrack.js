// Finely resampled track (about 1.25 m) in flat typed arrays, so the hot loops never touch JSON arrays or allocate.
import { clamp } from './phys.js';
import { buildRacingLine } from './line.js';
import { fineLayout, effectiveWalls } from '../world/layout.js';

// Barriers and pit lane exactly as the world builds them (pure maths, no three.js). Tracks without the data keep the raw values.
function built(track) { if (!track.wall || !track.pit) return null; const layout = fineLayout(track); return { layout, wall: effectiveWalls(track, layout) }; }

const SUB = 4;
export const SURF = ['grass', 'gravel', 'runoff', 'runoff', 'asphalt', 'kerb', 'pit'];
const cr = (a, b, c, d, u) => b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
const crd = (a, b, c, d, u) => 0.5 * (c - a + 2 * u * (2 * a - 5 * b + 4 * c - d) + 3 * u * u * (3 * (b - c) + d - a));

export class SimTrack {
  constructor(path, track, grip = 1) {
    const B = built(track); if (B) track = { ...track, wall: B.wall };
    this.path = path; this.track = track; this.L = path.length; const m = path.n, n = this.n = m * SUB; this.h = this.L / n; this.ih = n / this.L;
    const F = () => new Float64Array(n);
    this.x = F(); this.y = F(); this.z = F(); this.tx = F(); this.tz = F(); this.gr = F(); this.bk = F(); this.k = F(); this.wl = F(); this.wr = F(); this.dl = F(); this.dr = F();
    this.kv = F(); this.ld = F(); this.ld1 = F(); this.ld2 = F(); this.lk = F(); this.v = F(); this.vb = F(); this.rl = new Uint8Array(n); this.rr = new Uint8Array(n); this.op = new Uint8Array(n); this.zone = new Uint8Array(n); this.apex = new Int32Array(n);
    const t = track, W = t.wall || {}, R = t.runoff || {};
    for (let i = 0; i < m; i++) {
      const a = (i + m - 1) % m, c = (i + 1) % m, e = (i + 2) % m;
      for (let q = 0; q < SUB; q++) {
        const u = q / SUB, j = i * SUB + q, lin = (A, def) => A ? A[i] + (A[c] - A[i]) * u : def;
        this.x[j] = cr(t.x[a], t.x[i], t.x[c], t.x[e], u); this.z[j] = cr(t.z[a], t.z[i], t.z[c], t.z[e], u); this.y[j] = cr(t.y[a], t.y[i], t.y[c], t.y[e], u);
        const tx = crd(t.x[a], t.x[i], t.x[c], t.x[e], u), tz = crd(t.z[a], t.z[i], t.z[c], t.z[e], u), l = Math.hypot(tx, tz) || 1; this.tx[j] = tx / l; this.tz[j] = tz / l;
        this.gr[j] = lin(path.grade, 0); this.bk[j] = lin(t.bank, 0); this.k[j] = lin(path.curv, 0); this.wl[j] = lin(t.wl, 6); this.wr[j] = lin(t.wr, 6);
        this.dl[j] = this.wl[j] + Math.max(0.3, lin(W.l, 8)); this.dr[j] = this.wr[j] + Math.max(0.3, lin(W.r, 8));
        this.rl[j] = R.l ? R.l[i] : 0; this.rr[j] = R.r ? R.r[i] : 0;
      }
    }
    // Inside a tight bend the runoff cannot reach past the centre of curvature.
    for (let j = 0; j < n; j++) { const k = this.k[j]; if (k > 0.004) this.dr[j] = Math.min(this.dr[j], Math.max(this.wr[j] + 0.3, 0.8 / k)); if (k < -0.004) this.dl[j] = Math.min(this.dl[j], Math.max(this.wl[j] + 0.3, -0.8 / k)); }
    // A barrier may only close in gradually, so the end of a pit wall never shoves a car sideways.
    for (const D of [this.dl, this.dr]) for (let q = 2 * n - 1; q >= 0; q--) { const j = q % n, b = (j + 1) % n; if (D[j] > D[b] + 0.4 * this.h) D[j] = D[b] + 0.4 * this.h; }
    this.pitD = null; if (B && B.layout.pit) { const P = this.pitD = new Float32Array(n).fill(NaN); for (let j = 0; j < n; j++) { const d = B.layout.pitD(j * this.h); if (d != null) P[j] = d; } this.pitBox = k => B.layout.pitBox(k); }
    this.setGrip(grip);
  }
  // (Re)build the speed profile for the current conditions.
  setGrip(grip) {
    const ln = this.line = buildRacingLine(this.path, this.track, { grip }), m = this.path.n, n = this.n;
    this.refGrip = grip;
    for (let i = 0; i < m; i++) {
      const a = (i + m - 1) % m, c = (i + 1) % m, e = (i + 2) % m;
      for (let q = 0; q < SUB; q++) {
        const u = q / SUB, j = i * SUB + q;
        this.ld[j] = cr(ln.d[a], ln.d[i], ln.d[c], ln.d[e], u); this.lk[j] = ln.k[i] + (ln.k[c] - ln.k[i]) * u; this.kv[j] = ln.kv[i] + (ln.kv[c] - ln.kv[i]) * u;
        this.v[j] = ln.v[i] + (ln.v[c] - ln.v[i]) * u; this.vb[j] = ln.vb[i] + (ln.vb[c] - ln.vb[i]) * u;
        this.op[j] = ln.op[i] & ln.op[c]; this.zone[j] = ln.open[i]; this.apex[j] = ln.apex[i] * SUB;
      }
    }
    const w = 3;
    for (let j = 0; j < n; j++) this.ld1[j] = (this.ld[(j + w) % n] - this.ld[(j + n - w) % n]) / (2 * w * this.h);
    for (let j = 0; j < n; j++) this.ld2[j] = clamp((this.ld1[(j + w) % n] - this.ld1[(j + n - w) % n]) / (2 * w * this.h), -0.05, 0.05);
  }
  wrap(s) { const L = this.L; s = s >= L ? s - L : s < 0 ? s + L : s; return s >= L || s < 0 ? ((s % L) + L) % L : s; }
  diff(a, b) { let d = a - b; const L = this.L; if (d > L / 2) d -= L; else if (d < -L / 2) d += L; return d; }
  i(s) { const i = (s * this.ih) | 0; return i >= this.n ? i - this.n : i < 0 ? 0 : i; }
  get(A, s) { const f = s * this.ih, i = f | 0, a = i >= this.n ? i - this.n : i, b = a + 1 === this.n ? 0 : a + 1; return A[a] + (A[b] - A[a]) * (f - i); }
  // World frame at (s,d) into o
  frame(s, d, o) {
    const f = s * this.ih, i = f | 0, a = i >= this.n ? i - this.n : i, b = a + 1 === this.n ? 0 : a + 1, u = f - i;
    let tx = this.tx[a] + (this.tx[b] - this.tx[a]) * u, tz = this.tz[a] + (this.tz[b] - this.tz[a]) * u; const l = 1 / Math.sqrt(tx * tx + tz * tz); tx *= l; tz *= l;
    o.tx = tx; o.tz = tz; o.k = this.k[a] + (this.k[b] - this.k[a]) * u; o.gr = this.gr[a] + (this.gr[b] - this.gr[a]) * u; o.bk = this.bk[a] + (this.bk[b] - this.bk[a]) * u; o.i = a;
    o.x = this.x[a] + (this.x[b] - this.x[a]) * u - tz * d; o.z = this.z[a] + (this.z[b] - this.z[a]) * u + tx * d; o.y = this.y[a] + (this.y[b] - this.y[a]) * u - Math.tan(o.bk) * d;
    return o;
  }
  // Newton refinement of (s,d) for a world point near s0. Falls back to the shared path search when lost.
  locate(x, z, s0, o) {
    let s = s0;
    for (let q = 0; q < 3; q++) {
      this.frame(s, 0, o); const dx = x - o.x, dz = z - o.z, al = dx * o.tx + dz * o.tz, d = dz * o.tx - dx * o.tz;
      o.d = d; const c = 1 - d * o.k; s = this.wrap(s + clamp(al / (c < 0.25 ? 0.25 : c), -15, 15)); if (al < 0.01 && al > -0.01) break;
      if (q === 2 && Math.abs(al) > 4) { const p = this.path.project(x, z, s0, this._p || (this._p = {})); if (p.s === p.s) { s = p.s; o.d = p.d; } }
    }
    o.s = s; return o;
  }
}
