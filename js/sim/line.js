// Racing line: minimum-curvature path inside the track limits, then a quasi-steady speed profile.
import { G, MASS, KDF, KDR, OPEN_DF, OPEN_DR, ROLL, BRAKE_G, F_DRIVE_MAX, P_ICE, ETA, muAt, elecNormal, wingDrag, clamp } from './phys.js';

const TOPV = 110;

// Zones where straight mode may be used. Track files supply them; otherwise find the long straights.
export function zoneMask(path, track) {
  const n = path.n, m = new Uint8Array(n);
  let z = track.straightZones;
  if (!z) {
    z = []; let start = -1, first = -1;
    for (let k = 0; k < 2 * n; k++) {
      const st = Math.abs(path.curv[k % n]) < 0.0016;
      if (st && start < 0) start = k;
      if (!st && start >= 0) { if (first < 0) first = start; if ((k - start) * path.step > 380 && start < n + first) z.push({ s0: start * path.step + 60, s1: k * path.step - 20 }); start = -1; }
    }
  }
  for (const q of z) { const len = path.wrap(q.s1 - q.s0); for (let a = 0; a <= len; a += path.step) m[Math.round(path.wrap(q.s0 + a) / path.step) % n] = 1; }
  return m;
}

// True minimum-curvature line: minimises the integral of curvature squared (plus eps times length) inside the track limits.
// Each pass linearises about the current line and solves the banded, box-constrained least squares problem exactly.
// Spacing is measured along the line itself, so bunching up on the inside of a corner is not free.
const PAD = 60;
function solveBand(A0, A1, A2, r, n, w) { // cyclic symmetric pentadiagonal, wrapped with an overlap
  const m = n + 2 * PAD, { a, b, c, x } = w;
  for (let j = 0; j < m; j++) {
    const i = ((j - PAD) % n + n) % n; let p = A0[i], q = A1[i], y = r[i];
    if (j > 0) { p -= b[j - 1] * b[j - 1]; q -= b[j - 1] * c[j - 1]; y -= b[j - 1] * x[j - 1]; }
    if (j > 1) { p -= c[j - 2] * c[j - 2]; y -= c[j - 2] * x[j - 2]; }
    p = Math.sqrt(Math.max(1e-14, p)); a[j] = p; b[j] = q / p; c[j] = A2[i] / p; x[j] = y / p;
  }
  for (let j = m - 1; j >= 0; j--) { let y = x[j]; if (j + 1 < m) y -= b[j] * x[j + 1]; if (j + 2 < m) y -= c[j] * x[j + 2]; x[j] = y / a[j]; }
}
function minCurve(cx, cz, nx, nz, lo, hi, d, n, eps, passes) {
  const F = () => new Float64Array(n), px = F(), pz = F(), H0 = F(), H1 = F(), H2 = F(), g = F(), A0 = F(), A1 = F(), A2 = F(), r = F(), act = new Int8Array(n), m = n + 2 * PAD, w = { a: new Float64Array(m), b: new Float64Array(m), c: new Float64Array(m), x: new Float64Array(m) };
  for (let i = 0; i < n; i++) act[i] = d[i] >= hi[i] - 1e-6 ? 1 : d[i] <= lo[i] + 1e-6 ? -1 : 0;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < n; i++) { px[i] = cx[i] + nx[i] * d[i]; pz[i] = cz[i] + nz[i] * d[i]; }
    H0.fill(1e-9); H1.fill(0); H2.fill(0); g.fill(0);
    for (let i = 0; i < n; i++) {
      const p = i ? i - 1 : n - 1, q = i < n - 1 ? i + 1 : 0, tx = px[q] - px[p], tz = pz[q] - pz[p], tl = Math.hypot(tx, tz) || 1, ux = -tz / tl, uz = tx / tl;
      const l = Math.max(0.05, (Math.hypot(px[q] - px[i], pz[q] - pz[i]) + Math.hypot(px[i] - px[p], pz[i] - pz[p])) / 2), k = 1 / (l * l * l);
      const c0 = nx[p] * ux + nz[p] * uz, c1 = -2 * (nx[i] * ux + nz[i] * uz), c2 = nx[q] * ux + nz[q] * uz, e = (cx[p] - 2 * cx[i] + cx[q]) * ux + (cz[p] - 2 * cz[i] + cz[q]) * uz;
      H0[p] += k * c0 * c0; H0[i] += k * c1 * c1; H0[q] += k * c2 * c2; H1[p] += k * c0 * c1; H1[i] += k * c1 * c2; H2[p] += k * c0 * c2; g[p] += k * c0 * e; g[i] += k * c1 * e; g[q] += k * c2 * e;
      if (eps) { const f = eps / l, ex = cx[q] - cx[i], ez = cz[q] - cz[i]; H0[i] += f; H0[q] += f; H1[i] -= f * (nx[i] * nx[q] + nz[i] * nz[q]); g[i] -= f * (ex * nx[i] + ez * nz[i]); g[q] += f * (ex * nx[q] + ez * nz[q]); }
    }
    for (let it = 0; it < 40; it++) { // active set on the track limits
      for (let i = 0; i < n; i++) {
        const p = i ? i - 1 : n - 1, q = i < n - 1 ? i + 1 : 0, pp = p ? p - 1 : n - 1, qq = q < n - 1 ? q + 1 : 0, v = j => act[j] > 0 ? hi[j] : lo[j]; A0[i] = H0[i];
        if (act[i]) { r[i] = v(i) * H0[i]; A1[i] = A2[i] = 0; continue; }
        let y = -g[i]; if (act[q]) y -= H1[i] * v(q); if (act[qq]) y -= H2[i] * v(qq); if (act[p]) y -= H1[p] * v(p); if (act[pp]) y -= H2[pp] * v(pp);
        r[i] = y; A1[i] = act[q] ? 0 : H1[i]; A2[i] = act[qq] ? 0 : H2[i];
      }
      solveBand(A0, A1, A2, r, n, w); const X = w.x; let ch = 0;
      for (let i = 0; i < n; i++) r[i] = act[i] ? (act[i] > 0 ? hi[i] : lo[i]) : X[i + PAD];
      const nxt = w.act || (w.act = new Int8Array(n));
      for (let i = 0; i < n; i++) {
        nxt[i] = act[i];
        if (act[i]) { const p = i ? i - 1 : n - 1, q = i < n - 1 ? i + 1 : 0, pp = p ? p - 1 : n - 1, qq = q < n - 1 ? q + 1 : 0, mu = -(H0[i] * r[i] + H1[i] * r[q] + H2[i] * r[qq] + H1[p] * r[p] + H2[pp] * r[pp] + g[i]); if (act[i] > 0 ? mu < 0 : mu > 0) { nxt[i] = 0; ch++; } }
        else if (r[i] > hi[i] + 1e-6) { nxt[i] = 1; ch++; } else if (r[i] < lo[i] - 1e-6) { nxt[i] = -1; ch++; }
      }
      act.set(nxt); if (!ch) break;
    }
    const f = pass ? 0.65 : 0.85; for (let i = 0; i < n; i++) d[i] += (clamp(r[i], lo[i], hi[i]) - d[i]) * f;
  }
}

function optimise(path, track, eps) {
  const n = path.n, t = path.data, wall = track.wall, lo = new Float64Array(n), hi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const wl = wall && wall.l ? wall.l[i] : 5, wr = wall && wall.r ? wall.r[i] : 5;
    // Tyres may touch the painted edge/kerb, but keep clear of walls.
    lo[i] = -Math.max(0.3, t.wl[i] - 1.1 + Math.min(0.15, (wl - 1.75) * 0.5)); hi[i] = Math.max(0.3, t.wr[i] - 1.1 + Math.min(0.15, (wr - 1.75) * 0.5));
  }
  let d = null, prev = 0; const c0 = Math.max(1, Math.round(6 / path.step));
  for (const [st, passes] of c0 > 1 && n > 40 * c0 ? [[c0, 8], [1, 3]] : [[1, 8]]) { // rough line first, then full detail
    const m = Math.floor(n / st), F = () => new Float64Array(m), cx = F(), cz = F(), nx = F(), nz = F(), l = F(), h = F(), q = F();
    for (let k = 0; k < m; k++) { const i = Math.round(k * n / m) % n; cx[k] = t.x[i]; cz[k] = t.z[i]; nx[k] = -path.tz[i]; nz[k] = path.tx[i]; l[k] = lo[i]; h[k] = hi[i];
      if (d) { const f = k * prev / m, a = Math.floor(f) % prev, b = (a + 1) % prev, u = f - Math.floor(f); q[k] = clamp(d[a] + (d[b] - d[a]) * u, l[k], h[k]); } }
    minCurve(cx, cz, nx, nz, l, h, q, m, eps, passes); d = q; prev = m;
  }
  return d;
}

// Everything the speed profile needs to know about the geometry of the line
function geometry(path, d) {
  const n = path.n, t = path.data, x = new Float64Array(n), z = new Float64Array(n), ds = new Float64Array(n), k = new Float64Array(n), kv = new Float64Array(n), gr = new Float64Array(n), bk = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = t.x[i] - path.tz[i] * d[i]; z[i] = t.z[i] + path.tx[i] * d[i]; gr[i] = path.grade[i]; bk[i] = t.bank ? t.bank[i] : 0; }
  for (let i = 0; i < n; i++) { const b = (i + 1) % n; ds[i] = Math.hypot(x[b] - x[i], z[b] - z[i]) || path.step; }
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n, ax = x[i] - x[a], az = z[i] - z[a], bx = x[b] - x[i], bz = z[b] - z[i];
    raw[i] = 2 * (ax * bz - az * bx) / ((ds[a] * ds[i] * Math.hypot(x[b] - x[a], z[b] - z[a])) || 1); // + = right
  }
  for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n; k[i] = 0.25 * raw[a] + 0.5 * raw[i] + 0.25 * raw[b]; }
  // vertical curvature over about 40 m, so noisy elevation can't shake the car
  const w = Math.max(1, Math.round(20 / path.step));
  for (let i = 0; i < n; i++) kv[i] = clamp((path.grade[(i + w) % n] - path.grade[(i + n - w) % n]) / (2 * w * path.step), -0.0015, 0.004);
  return { ds, k, kv, gr, bk };
}

// Lateral capacity (m/s^2) at speed v
export function latCap(v, k, kv, bank, kdf, grip) {
  const v2 = v * v, sb = Math.sin(bank) * (k > 0 ? 1 : -1); // + helps this corner
  const nn = Math.max(0.35, Math.cos(bank) + v2 * (kdf / MASS + kv + Math.abs(k) * sb) / G);
  return muAt(nn) * grip * nn * G + G * sb;
}

export function speedProfile(geo, step, open, o) {
  const n = geo.k.length, { ds, k, kv, gr, bk } = geo, grip = o.grip, wing = o.wing, pw = o.power ?? 1, el = o.elec ?? 0.88;
  const kdf = KDF * wing, kdr = KDR * wingDrag(wing), vb = new Float32Array(n), v = new Float32Array(n), op = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const ak = Math.abs(k[i]);
    const solve = kd => { let a = 4, b = TOPV; if (latCap(b, k[i], kv[i], bk[i], kd, grip) * 0.975 >= ak * b * b) return b; for (let q = 0; q < 16; q++) { const m = (a + b) / 2; if (latCap(m, k[i], kv[i], bk[i], kd, grip) * 0.975 >= ak * m * m) a = m; else b = m; } return a; };
    vb[i] = solve(kdf);
    if (open[i] && solve(kdf * OPEN_DF) > 97) op[i] = 1;
  }
  let mi = 0; for (let i = 1; i < n; i++) if (vb[i] < vb[mi]) mi = i;
  for (let q = 1; q <= n; q++) { // braking, backwards from the slowest point
    const i = (mi - q + n + n) % n, b = (i + 1) % n; let u = vb[b];
    for (let it = 0; it < 2; it++) {
      const cap = latCap(u, k[i], kv[i], bk[i], kdf, grip), use = Math.min(0.98, Math.abs(k[i]) * u * u / cap);
      const dec = Math.min(BRAKE_G * G * Math.min(1, grip * 1.05), cap * 0.94 * Math.sqrt(1 - use * use)) + kdr * u * u / MASS + G * gr[i];
      const w = Math.sqrt(Math.max(4, vb[b] * vb[b] + 2 * dec * ds[i])); u = Math.min(TOPV, w);
    }
    if (u < vb[i]) vb[i] = u;
  }
  v.set(vb); let T = 0;
  for (let q = 0; q < 2 * n; q++) { // power, forwards (two laps so the start speed settles)
    const i = (mi + q) % n, b = (i + 1) % n, u = v[i], w = accelStep(u, ds[i], k[i], kv[i], bk[i], gr[i], op[i], kdf, kdr, grip, pw, el);
    v[b] = Math.min(vb[b], w); if (q >= n) T += ds[i] * 2 / (u + v[b]);
  }
  // next speed-limiting point for every sample
  const apex = new Int32Array(n); let a = mi;
  for (let q = 0; q < 2 * n; q++) { const i = (mi - q + 2 * n) % n, b = (i + 1) % n; if (vb[i] <= vb[b]) a = i; apex[i] = a; }
  return { v, vb, op, apex, lapTime: T };
}
export function driveForce(u, pw, el) { return Math.min(F_DRIVE_MAX, (P_ICE + el * elecNormal(u)) * ETA * pw / Math.max(u, 3)); }
function accelStep(u, ds, k, kv, bk, gr, op, kdf, kdr, grip, pw, el) {
  const kd = op ? kdf * OPEN_DF : kdf, kr = op ? kdr * OPEN_DR : kdr, cap = latCap(u, k, kv, bk, kd, grip), use = Math.min(0.98, Math.abs(k) * u * u / cap);
  const f = Math.min(driveForce(u, pw, el), MASS * cap * 0.655 * Math.sqrt(1 - use * use));
  const a = (f - kr * u * u) / MASS - ROLL * G - G * gr;
  return Math.sqrt(Math.max(9, u * u + 2 * a * ds));
}

const cache = new WeakMap();
// -> {d,v} per sample as in the SPEC, plus vb (speed limit ignoring engine power), k (line curvature), apex, open, wing, lapTime.
export function buildRacingLine(path, track, o = {}) {
  const grip = (o.grip ?? 1) * (track.gripFactor ?? 1);
  let c = cache.get(track);
  if (!c) {
    let best = null; const open = zoneMask(path, track);
    for (const eps of [0, 2e-5, 8e-5]) {
      const d = optimise(path, track, eps), geo = geometry(path, d);
      for (const wing of [1]) { const p = speedProfile(geo, path.step, open, { grip: track.gripFactor ?? 1, wing }); if (!best || p.lapTime < best.T) best = { T: p.lapTime, d, geo, wing }; }
    }
    c = { d: Float32Array.from(best.d), geo: best.geo, open, wing: best.wing }; cache.set(track, c);
  }
  const p = speedProfile(c.geo, path.step, c.open, { grip, wing: o.wing ?? c.wing, power: o.power, elec: o.elec });
  return { d: c.d, v: p.v, vb: p.vb, op: p.op, apex: p.apex, k: c.geo.k, kv: c.geo.kv, ds: c.geo.ds, geo: c.geo, open: c.open, wing: o.wing ?? c.wing, lapTime: p.lapTime, grip };
}
// Lap time of a car that corners at fc times the reference speed with pw times the power (used for quali and quick results).
export function soloLap(line, fc, pw, grip = 1) {
  const { vb, k, kv, ds, op, geo } = line, n = vb.length, g = line.grip * grip * fc * fc, kdf = KDF * line.wing, kdr = KDR * wingDrag(line.wing), f = fc * Math.pow(grip, 0.65);
  let mi = 0; for (let i = 1; i < n; i++) if (vb[i] < vb[mi]) mi = i;
  let u = vb[mi] * f, T = 0;
  for (let q = 0; q < n; q++) { const i = (mi + q) % n, b = (i + 1) % n, w = Math.min(vb[b] * f, accelStep(u, ds[i], k[i], kv[i], geo.bk[i], geo.gr[i], op[i], kdf, kdr, g, pw, 0.88)); T += 2 * ds[i] / (u + w); u = w; }
  return T;
}
