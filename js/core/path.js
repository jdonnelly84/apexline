// Shared closed-loop track path. World: metres, Y up, x=east, z=south.
// s = distance along lap from the finish line; d = lateral offset, + = driver's right.
export class TrackPath {
  constructor(t) {
    this.data = t; this.length = t.length; this.n = t.x.length; this.step = t.length / this.n;
    const n = this.n;
    this.tx = new Float64Array(n); this.tz = new Float64Array(n); this.grade = new Float64Array(n);
    this.heading = new Float64Array(n); this.curv = new Float64Array(n); // curv>0 = right turn
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const dx = t.x[b] - t.x[a], dz = t.z[b] - t.z[a], l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l; this.grade[i] = (t.y[b] - t.y[a]) / l;
      this.heading[i] = Math.atan2(this.tx[i], -this.tz[i]); // 0=north, + = clockwise/right
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      this.curv[i] = wrapAngle(this.heading[b] - this.heading[a]) / (2 * this.step);
    }
  }
  wrap(s) { s %= this.length; return s < 0 ? s + this.length : s; }
  // Interpolated frame at s. Reuses `o` to avoid garbage.
  at(s, o = {}) {
    const f = this.wrap(s) / this.step, i = Math.floor(f) % this.n, j = (i + 1) % this.n, k = f - Math.floor(f), t = this.data;
    o.x = t.x[i] + (t.x[j] - t.x[i]) * k; o.y = t.y[i] + (t.y[j] - t.y[i]) * k; o.z = t.z[i] + (t.z[j] - t.z[i]) * k;
    let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * k, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * k;
    const l = Math.hypot(tx, tz) || 1; o.tx = tx / l; o.tz = tz / l; o.rx = -o.tz; o.rz = o.tx;
    o.heading = Math.atan2(o.tx, -o.tz); o.curv = this.curv[i] + (this.curv[j] - this.curv[i]) * k;
    o.grade = this.grade[i] + (this.grade[j] - this.grade[i]) * k;
    o.bank = t.bank[i] + (t.bank[j] - t.bank[i]) * k; // radians, + = right side lower
    o.wl = t.wl[i] + (t.wl[j] - t.wl[i]) * k; o.wr = t.wr[i] + (t.wr[j] - t.wr[i]) * k; o.i = i;
    return o;
  }
  pos(s, d, o = {}) { this.at(s, o); o.x += o.rx * d; o.z += o.rz * d; o.y -= Math.tan(o.bank) * d; return o; }
  // World -> {s,d}. hintS makes it a cheap local search (needed where track crosses itself, e.g. Suzuka).
  project(x, z, hintS = null, o = {}) {
    const t = this.data, n = this.n; let best = 1e18, bi = 0;
    if (hintS == null) { for (let i = 0; i < n; i++) { const q = (t.x[i]-x)**2 + (t.z[i]-z)**2; if (q < best) { best = q; bi = i; } } }
    else { const c = Math.round(this.wrap(hintS) / this.step), w = Math.ceil(60 / this.step);
      for (let k = -w; k <= w; k++) { const i = (c + k + n * 2) % n, q = (t.x[i]-x)**2 + (t.z[i]-z)**2; if (q < best) { best = q; bi = i; } } }
    const along = (x - t.x[bi]) * this.tx[bi] + (z - t.z[bi]) * this.tz[bi];
    o.s = this.wrap(bi * this.step + along); const p = this.at(o.s, this._p || (this._p = {}));
    o.d = (x - p.x) * p.rx + (z - p.z) * p.rz; return o;
  }
}
export function wrapAngle(a) { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; }
export async function loadTrack(id) { const r = await fetch(`tracks/${id}.json`); if (!r.ok) throw new Error(`Track ${id} failed to load`); return r.json(); }
