// Shared helpers for the world builder: random numbers, noise, colours, a compact geometry builder and an occupancy map.
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

const PERM = new Float32Array(65536);
{ const r = rng(90210); for (let i = 0; i < 65536; i++) PERM[i] = r(); }
export function vnoise(x, y) { // value noise 0..1
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), X = xi & 255, Y = (yi & 255) << 8, X1 = (xi + 1) & 255, Y1 = ((yi + 1) & 255) << 8;
  const a = PERM[X | Y], b = PERM[X1 | Y], c = PERM[X | Y1], d = PERM[X1 | Y1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, o = 4) { let s = 0, a = .5, t = 0; for (let i = 0; i < o; i++) { s += vnoise(x, y) * a; t += a; a *= .5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; } return s / t; }
// Tileable noise: period p cells.
export function tnoise(x, y, p, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const m = q => ((q % p) + p) % p, h = (i, j) => PERM[((m(i) + seed * 37) & 255) | (((m(j) + seed * 91) & 255) << 8)];
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const s2l = c => c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
const HEXC = new Map();
export function lin(hex) { // '#rrggbb' -> linear [r,g,b] (cached, treat as read only)
  if (typeof hex !== 'string') return hex;
  let c = HEXC.get(hex); if (c) return c;
  let h = hex.slice(1); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16); c = [s2l((n >> 16 & 255) / 255), s2l((n >> 8 & 255) / 255), s2l((n & 255) / 255)]; HEXC.set(hex, c); return c;
}
export const mixc = (a, b, t) => { a = lin(a); b = lin(b); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
export const mulc = (a, k) => { a = lin(a); return [a[0] * k, a[1] * k, a[2] * k]; };

// Growable indexed geometry. Vertex format: position f32x3, normal i8x4, aC u16x4 (linear rgb + emissive), aT f32x3 (u,v,layer),
// aL u8x4 (light, sway, spare, spare), optional extra f32 attributes.
export class Geo {
  constructor(extra = null, cap = 1024) { // extra: {name:size}
    this.n = 0; this.cap = cap; this.extra = extra; this.P = new Float32Array(cap * 3); this.N = new Int8Array(cap * 4); this.C = new Uint16Array(cap * 4);
    this.T = new Float32Array(cap * 3); this.L = new Uint8Array(cap * 4); this.E = {}; if (extra) for (const k in extra) this.E[k] = new Float32Array(cap * extra[k]);
    this.I = new Uint32Array(cap * 2); this.ni = 0; this.J = []; this.cast = true; // triangles added while cast=false are drawn but skip the shadow pass
    this.reset();
  }
  reset() { this.ox = this.oy = this.oz = 0; this.c = 1; this.s = 0; this.k = 1; this.cr = this.cg = this.cb = 1; this.ce = 0; this.layer = 0; this.light = 1; this.sway = 0; this.u0 = 0; this.v0 = 0; this.su = 1; this.sv = 1; return this; }
  grow(nv, ni) {
    if (this.n + nv > this.cap) { let c = this.cap; while (c < this.n + nv) c *= 2; this.cap = c;
      const g = (A, m) => { const B = new A.constructor(c * m); B.set(A); return B; };
      this.P = g(this.P, 3); this.N = g(this.N, 4); this.C = g(this.C, 4); this.T = g(this.T, 3); this.L = g(this.L, 4); for (const k in this.E) this.E[k] = g(this.E[k], this.extra[k]); }
    if (this.ni + ni > this.I.length) { let c = this.I.length; while (c < this.ni + ni) c *= 2; const B = new Uint32Array(c); B.set(this.I); this.I = B; }
  }
  // Local frame: +x right, +y up, +z towards viewer; yaw is a compass heading for local -z.
  at(x, y, z, heading = 0, k = 1) { this.ox = x; this.oy = y; this.oz = z; this.c = Math.cos(heading); this.s = Math.sin(heading); this.k = k; return this; }
  col(c, e = 0) { c = lin(c); this.cr = c[0]; this.cg = c[1]; this.cb = c[2]; this.ce = e; return this; }
  tex(layer = 0, su = 1, sv = 1, u0 = 0, v0 = 0) { this.layer = layer; this.su = su; this.sv = sv; this.u0 = u0; this.v0 = v0; return this; }
  v(x, y, z, nx, ny, nz, u = 0, v = 0) { // local coords
    if (this.n + 1 > this.cap) this.grow(1, 0);
    const i = this.n++, c = this.c, s = this.s, k = this.k, a = i * 3, b = i * 4;
    this.P[a] = this.ox + (x * c - z * s) * k; this.P[a + 1] = this.oy + y * k; this.P[a + 2] = this.oz + (x * s + z * c) * k;
    this.N[b] = (nx * c - nz * s) * 127; this.N[b + 1] = ny * 127; this.N[b + 2] = (nx * s + nz * c) * 127;
    this.C[b] = clamp(this.cr) * 65535; this.C[b + 1] = clamp(this.cg) * 65535; this.C[b + 2] = clamp(this.cb) * 65535; this.C[b + 3] = clamp(this.ce) * 65535;
    this.T[a] = this.u0 + u * this.su; this.T[a + 1] = this.v0 + v * this.sv; this.T[a + 2] = this.layer;
    this.L[b] = clamp(this.light) * 255; this.L[b + 1] = clamp(this.sway) * 255;
    return i;
  }
  tri(a, b, c) { if (!this.cast) { this.J.push(a, b, c); return; } if (this.ni + 3 > this.I.length) this.grow(0, 3); const I = this.I; I[this.ni++] = a; I[this.ni++] = b; I[this.ni++] = c; }
  q(a, b, c, d) { if (!this.cast) { this.J.push(a, b, c, a, c, d); return; } if (this.ni + 6 > this.I.length) this.grow(0, 6); const I = this.I; let n = this.ni; I[n++] = a; I[n++] = b; I[n++] = c; I[n++] = a; I[n++] = c; I[n++] = d; this.ni = n; }
  // Quad from 4 local points, counter-clockwise from the visible side. uv spans [0..uw]x[0..vh], default metres.
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uw, vh) {
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = dx - ax, e2y = dy - ay, e2z = dz - az, f1x = cx - ax, f1y = cy - ay, f1z = cz - az;
    let gx = e2x, gy = e2y, gz = e2z; if (gx * gx + gy * gy + gz * gz < 1e-9) { gx = f1x; gy = f1y; gz = f1z; }
    let nx = e1y * gz - e1z * gy, ny = e1z * gx - e1x * gz, nz = e1x * gy - e1y * gx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) { nx = e1y * f1z - e1z * f1y; ny = e1z * f1x - e1x * f1z; nz = e1x * f1y - e1y * f1x; l = Math.hypot(nx, ny, nz) || 1; } nx /= l; ny /= l; nz /= l;
    if (uw === undefined) uw = Math.hypot(e1x, e1y, e1z); if (vh === undefined) vh = Math.hypot(e2x, e2y, e2z);
    const a = this.v(ax, ay, az, nx, ny, nz, 0, 0), b = this.v(bx, by, bz, nx, ny, nz, uw, 0), c = this.v(cx, cy, cz, nx, ny, nz, uw, vh), d = this.v(dx, dy, dz, nx, ny, nz, 0, vh); this.q(a, b, c, d);
  }
  // Axis-aligned box in the local frame: centre x,z, base y. faces: string of letters to skip ('b' bottom default).
  box(x, y, z, w, h, d, skip = 'b', topCol = null) {
    const a = x - w / 2, b = x + w / 2, e = z - d / 2, f = z + d / 2, t = y + h;
    if (!skip.includes('f')) this.quad(a, y, f, b, y, f, b, t, f, a, t, f);
    if (!skip.includes('k')) this.quad(b, y, e, a, y, e, a, t, e, b, t, e);
    if (!skip.includes('r')) this.quad(b, y, f, b, y, e, b, t, e, b, t, f);
    if (!skip.includes('l')) this.quad(a, y, e, a, y, f, a, t, f, a, t, e);
    if (!skip.includes('t')) { if (topCol) { const s = [this.cr, this.cg, this.cb, this.ce, this.layer]; this.col(topCol); this.layer = 0; this.quad(a, t, f, b, t, f, b, t, e, a, t, e); [this.cr, this.cg, this.cb, this.ce, this.layer] = s; } else this.quad(a, t, f, b, t, f, b, t, e, a, t, e); }
    if (!skip.includes('b')) this.quad(a, y, e, b, y, e, b, y, f, a, y, f);
  }
  // Tapered cylinder / cone / tower with smooth normals.
  cyl(x, y, z, r0, h, r1 = r0, seg = 8, cap = true, uRep = 1) {
    const base = this.n, sl = (r0 - r1) / (h || 1), nl = 1 / Math.hypot(1, sl);
    for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28318, c = Math.cos(a), s = Math.sin(a);
      this.v(x + c * r0, y, z + s * r0, c * nl, sl * nl, s * nl, i / seg * uRep, 0); this.v(x + c * r1, y + h, z + s * r1, c * nl, sl * nl, s * nl, i / seg * uRep, h); }
    for (let i = 0; i < seg; i++) { const o = base + i * 2; this.q(o, o + 1, o + 3, o + 2); }
    if (cap && r1 > .001) { const c0 = this.v(x, y + h, z, 0, 1, 0), b = this.n; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28318; this.v(x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1, 0, 1, 0); } for (let i = 0; i < seg; i++) this.tri(c0, b + i + 1, b + i); }
  }
  sphere(x, y, z, r, seg = 12, rings = 8, y0 = -1, sy = 1) { // y0=-1 full sphere, 0 = dome
    const base = this.n, a0 = Math.asin(y0);
    for (let j = 0; j <= rings; j++) { const p = a0 + (Math.PI / 2 - a0) * j / rings, cy = Math.cos(p), ny = Math.sin(p);
      for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28318, c = Math.cos(a) * cy, s = Math.sin(a) * cy; this.v(x + c * r, y + ny * r * sy, z + s * r, c, ny, s, i / seg * 4, j / rings * 2); } }
    for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const o = base + j * (seg + 1) + i; this.q(o, o + seg + 1, o + seg + 2, o + 1); }
  }
  // Square-section beam between two local points.
  beam(ax, ay, az, bx, by, bz, t) {
    let dx = bx - ax, dy = by - ay, dz = bz - az; const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    let ux, uy, uz; if (Math.abs(dy) > .95) { ux = 1; uy = 0; uz = 0; } else { const m = Math.hypot(dx, dz); ux = -dz / m; uy = 0; uz = dx / m; }
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux, h = t / 2;
    const p = (e, i, j) => [(e ? bx : ax) + (ux * i + vx * j) * h, (e ? by : ay) + (uy * i + vy * j) * h, (e ? bz : az) + (uz * i + vz * j) * h];
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let f = 0; f < 4; f++) { const g = c[f], k = c[(f + 1) % 4], A = p(0, g[0], g[1]), B = p(0, k[0], k[1]), C = p(1, k[0], k[1]), D = p(1, g[0], g[1]); this.quad(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], D[0], D[1], D[2]); }
  }
  // Extrude a convex-ish profile of [x,y] points (counter-clockwise seen from +z) along local z.
  prism(pts, z0, z1, caps = true) {
    const n = pts.length; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; this.quad(a[0], a[1], z1, a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1); }
    if (caps) for (let i = 1; i < n - 1; i++) { const a = pts[0], b = pts[i], c = pts[i + 1]; let o = this.n; this.v(a[0], a[1], z1, 0, 0, 1, a[0], a[1]); this.v(b[0], b[1], z1, 0, 0, 1, b[0], b[1]); this.v(c[0], c[1], z1, 0, 0, 1, c[0], c[1]); this.tri(o, o + 1, o + 2);
      o = this.n; this.v(a[0], a[1], z0, 0, 0, -1, a[0], a[1]); this.v(c[0], c[1], z0, 0, 0, -1, c[0], c[1]); this.v(b[0], b[1], z0, 0, 0, -1, b[0], b[1]); this.tri(o, o + 1, o + 2); }
  }
  // Gable or hipped roof over w x d rectangle.
  roof(x, y, z, w, d, h, hip = 0, over = .4) {
    const a = x - w / 2 - over, b = x + w / 2 + over, e = z - d / 2 - over, f = z + d / 2 + over, t = y + h, p = a + hip * d / 2, q = b - hip * d / 2;
    this.quad(a, y, f, b, y, f, q, t, z, p, t, z); this.quad(b, y, e, a, y, e, p, t, z, q, t, z);
    this.quad(b, y, f, b, y, e, q, t, z, q, t, z); this.quad(a, y, e, a, y, f, p, t, z, p, t, z);
  }
  build(THREE) {
    const nc = this.ni; if (this.J.length) { this.grow(0, this.J.length); this.I.set(this.J, this.ni); this.ni += this.J.length; this.J = []; } if (!this.ni) return null; const g = new THREE.BufferGeometry(), n = this.n; g.userData.cast = nc;
    g.setAttribute('position', new THREE.BufferAttribute(this.P.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.N.slice(0, n * 4), 4, true));
    g.setAttribute('aC', new THREE.BufferAttribute(this.C.slice(0, n * 4), 4, true));
    if (!this.noT) g.setAttribute('aT', new THREE.BufferAttribute(this.T.slice(0, n * 3), 3));
    g.setAttribute('aL', new THREE.BufferAttribute(this.L.slice(0, n * 4), 4, true));
    for (const k in this.E) g.setAttribute(k, new THREE.BufferAttribute(this.E[k].slice(0, n * this.extra[k]), this.extra[k]));
    g.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(this.I.subarray(0, this.ni)) : this.I.slice(0, this.ni), 1));
    g.computeBoundingSphere(); this.P = this.N = this.C = this.T = this.L = this.I = null; this.E = {}; return g;
  }
}

// 4 m occupancy bitmap used to keep scenery off the track and off other scenery.
export class Occ {
  constructor(x0, z0, x1, z1, c = 4) { this.c = c; this.x0 = x0; this.z0 = z0; this.w = Math.ceil((x1 - x0) / c) + 1; this.h = Math.ceil((z1 - z0) / c) + 1; this.b = new Uint8Array(this.w * this.h); }
  mark(x, z, hw, hd, heading = 0, val = 1) {
    const c = Math.cos(heading), s = Math.sin(heading), st = this.c * .7;
    for (let a = -hw; ; a += st) { if (a > hw) a = hw; for (let b = -hd; ; b += st) { if (b > hd) b = hd; this.dot(x + a * c - b * s, z + a * s + b * c, val); if (b >= hd) break; } if (a >= hw) break; }
  }
  dot(x, z, val = 1) { const i = Math.round((x - this.x0) / this.c), j = Math.round((z - this.z0) / this.c); if (i >= 0 && j >= 0 && i < this.w && j < this.h) this.b[j * this.w + i] |= val; }
  get(x, z) { const i = Math.round((x - this.x0) / this.c), j = Math.round((z - this.z0) / this.c); return i >= 0 && j >= 0 && i < this.w && j < this.h ? this.b[j * this.w + i] : 0; }
  free(x, z, hw, hd = hw, heading = 0, mask = 255) {
    const c = Math.cos(heading), s = Math.sin(heading), st = this.c * .9;
    for (let a = -hw; ; a += st) { if (a > hw) a = hw; for (let b = -hd; ; b += st) { if (b > hd) b = hd; if (this.get(x + a * c - b * s, z + a * s + b * c) & mask) return false; if (b >= hd) break; } if (a >= hw) break; } return true;
  }
}
