// Small procedural modelling kit used to build the car. Pure maths, no THREE dependency.
// Every vertex carries: position, normal, uv, colour (linear rgb), material (rough, metal, clearcoat, carbon),
// and rig (type, wheel, weight 0..255, fx).
export const RIG = { STATIC: 0, SPIN: 1, HUB: 2, ARM: 3, FFLAP: 4, RFLAP: 5, SWHEEL: 6, HEAD: 7 };
export const FX = { NONE: 0, RAIN: 1, DISC: 2, SIDEWALL: 3, TREAD: 4, LED: 5, CHROME: 6, VISOR: 7, PAINT: 8 };

export const lin = h => {
  const n = typeof h === 'string' ? parseInt(h.slice(1), 16) : h;
  return [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
};
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Monotone cubic keyed curve: K([[x,y],...]) -> f(x). No overshoot, so stations stay where they were placed.
export function K(keys) {
  const n = keys.length, X = keys.map(k => k[0]), Y = keys.map(k => k[1]), d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((Y[i + 1] - Y[i]) / (X[i + 1] - X[i]));
  m[0] = d[0] ?? 0; m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  return x => {
    if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1];
    let i = 0; while (x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return Y[i] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + Y[i + 1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2);
  };
}
// Uniform cubic B-spline through a control polyline (2D or 3D), clamped or closed, resampled evenly by arc length.
export function spline(ctrl, m, { closed = false, fine = 12, even = true } = {}) {
  const n = ctrl.length, D = ctrl[0].length, P = i => {
    if (closed) return ctrl[(i % n + n) % n];
    if (i < 0) return ctrl[0].map((v, k) => 2 * v - ctrl[1][k]);
    if (i >= n) return ctrl[n - 1].map((v, k) => 2 * v - ctrl[n - 2][k]);
    return ctrl[i];
  };
  const segs = closed ? n : n - 1, pts = [];
  for (let i = 0; i < segs; i++) for (let j = 0; j < fine; j++) pts.push(bs(P(i - 1), P(i), P(i + 1), P(i + 2), j / fine, D));
  pts.push(closed ? pts[0].slice() : ctrl[n - 1].slice());
  return even ? resample(pts, m) : pts;
}
const bs = (a, b, c, d, t, D) => { const o = [], u = 1 - t, t2 = t * t, t3 = t2 * t;
  for (let k = 0; k < D; k++) o.push((u * u * u * a[k] + (3 * t3 - 6 * t2 + 4) * b[k] + (-3 * t3 + 3 * t2 + 3 * t + 1) * c[k] + t3 * d[k]) / 6); return o; };
export function resample(pts, m, from = 0) {
  const L = [0]; for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(...pts[i].map((v, k) => v - pts[i - 1][k])));
  const tot = L[L.length - 1], out = []; let i = 0;
  for (let j = 0; j < m; j++) { const s = from + (tot - from) * j / (m - 1); while (i < L.length - 2 && L[i + 1] < s) i++;
    const t = clamp((s - L[i]) / ((L[i + 1] - L[i]) || 1), 0, 1), p = pts[i].map((v, k) => v + (pts[i + 1][k] - v) * t); p.s = s; out.push(p); }
  return out;
}

export class Kit {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.mat = []; this.rig = []; this.idx = []; this.n = 0;
    this.st = { mat: [.5, 0, 0, 0], col: [1, 1, 1], rig: [0, 0, 0], fx: 0 }; }
  set(o) { Object.assign(this.st, o); return this; }
  // Low-level: add a vertex grid P[i][j]. opts: closeJ (wrap j), orient 'out'|'in'|[x,y,z] (average normal direction)|'keep',
  // uv(p,i,j), col(p,i,j), wt(p,i,j) rig weight, flat (no weld), noweld.
  patch(P, o = {}) {
    const ni = P.length, nj = P[0].length, base = this.n, st = this.st, tri = [];
    const pts = []; for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) pts.push(P[i][j]);
    for (let i = 0; i < ni - 1; i++) for (let j = 0; j < nj - 1; j++) {
      const a = i * nj + j, b = a + 1, c = a + nj, d = c + 1;
      if (o.skip && o.skip(i, j)) continue;
      // split along the shorter diagonal
      if (dist2(pts[a], pts[d]) <= dist2(pts[b], pts[c])) tri.push(a, c, d, a, d, b); else tri.push(a, c, b, b, c, d);
    }
    this.tris(pts, tri, o, (k) => [Math.floor(k / nj), k % nj]);
    return base;
  }
  // Arbitrary indexed triangles with smooth, position-welded normals.
  tris(pts, tri, o = {}, ij = k => [k, 0]) {
    const st = this.st, N = pts.length, nor = new Float64Array(N * 3), keep = []; let cen = [0, 0, 0];
    for (const p of pts) cen = add(cen, p, 1 / N);
    let vol = 0, avg = [0, 0, 0];
    for (let t = 0; t < tri.length; t += 3) {
      const a = pts[tri[t]], b = pts[tri[t + 1]], c = pts[tri[t + 2]], f = cross(sub(b, a), sub(c, a));
      if (dot(f, f) < 1e-16) continue; // drop degenerate triangles
      keep.push(tri[t], tri[t + 1], tri[t + 2]); vol += dot(f, sub(a, cen)); avg = add(avg, f);
    }
    const or = o.orient ?? 'out';
    let flip = false;
    if (or === 'out') flip = vol < 0; else if (or === 'in') flip = vol > 0; else if (Array.isArray(or)) flip = dot(avg, or) < 0;
    for (let t = 0; t < keep.length; t += 3) {
      if (flip) { const q = keep[t + 1]; keep[t + 1] = keep[t + 2]; keep[t + 2] = q; }
      const ia = keep[t], ib = keep[t + 1], ic = keep[t + 2], f = cross(sub(pts[ib], pts[ia]), sub(pts[ic], pts[ia]));
      for (const k of [ia, ib, ic]) { nor[k * 3] += f[0]; nor[k * 3 + 1] += f[1]; nor[k * 3 + 2] += f[2]; }
    }
    if (!o.noweld) { // weld normals of coincident vertices (seams, poles)
      const map = new Map();
      for (let k = 0; k < N; k++) { const p = pts[k], h = Math.round(p[0] * 2e4) + ',' + Math.round(p[1] * 2e4) + ',' + Math.round(p[2] * 2e4); (map.get(h) ?? map.set(h, []).get(h)).push(k); }
      for (const g of map.values()) if (g.length > 1) { let s = [0, 0, 0]; for (const k of g) s = add(s, [nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]]);
        for (const k of g) { nor[k * 3] = s[0]; nor[k * 3 + 1] = s[1]; nor[k * 3 + 2] = s[2]; } }
    }
    const base = this.n;
    for (let k = 0; k < N; k++) {
      const p = pts[k], [i, j] = ij(k), n = norm([nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]]);
      const c = o.col ? o.col(p, i, j) : st.col, u = o.uv ? o.uv(p, i, j) : [-1, -1], m = o.mat ? o.mat(p, i, j) : st.mat;
      this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(u[0], u[1]); this.col.push(c[0], c[1], c[2], 1);
      this.mat.push(m[0], m[1], m[2], m[3]);
      this.rig.push(st.rig[0], st.rig[1], Math.round((o.wt ? o.wt(p, i, j) : st.rig[2]) * 255), o.fx ? o.fx(p, i, j) : st.fx);
    }
    this.n += N; for (const k of keep) this.idx.push(base + k);
    return base;
  }
  // Flat cap over a ring of points, fanned from its centroid (ring should be star-shaped).
  cap(ring, dir, o = {}) {
    const c = [0, 0, 0]; for (const p of ring) { c[0] += p[0] / ring.length; c[1] += p[1] / ring.length; c[2] += p[2] / ring.length; }
    if (o.centre) { c[0] = o.centre[0]; c[1] = o.centre[1]; c[2] = o.centre[2]; }
    const pts = [...ring.map(p => p.slice()), c], t = [];
    for (let i = 0; i < ring.length; i++) t.push(i, (i + 1) % ring.length, ring.length);
    this.tris(pts, t, { ...o, orient: dir });
  }
  // Tube along a path. rad: number | [ra,rb] | f(t)->[ra,rb]; ra along `up`-ish axis, rb sideways.
  tube(path, rad, seg = 8, o = {}) {
    const n = path.length, rings = [], closed = o.closed, up0 = o.up ?? [0, 1, 0], pw = o.pow ?? 1;
    for (let i = 0; i < n; i++) {
      const a = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const t = norm(sub(b, a)); let s = cross(t, up0); if (dot(s, s) < 1e-6) s = cross(t, [1, 0, 0]); s = norm(s); const u = norm(cross(s, t));
      const r = typeof rad === 'function' ? rad(i / (n - 1), i) : rad, ra = r[0] ?? r, rb = r[1] ?? r, ring = [];
      for (let k = 0; k <= seg; k++) { const w = k / seg * Math.PI * 2, c = Math.cos(w), q = Math.sin(w), cu = Math.sign(c) * Math.abs(c) ** pw, sq = Math.sign(q) * Math.abs(q) ** pw;
        ring.push(add(add(path[i], u, cu * ra), s, sq * rb)); }
      rings.push(ring);
    }
    if (closed) rings.push(rings[0].map(p => p.slice()));
    this.patch(rings, o);
    if (!closed && !o.nocap) { const d = norm(sub(path[0], path[1])), e = norm(sub(path[n - 1], path[n - 2]));
      this.cap(rings[0].slice(0, seg), d, o); this.cap(rings[n - 1].slice(0, seg), e, o); }
    return rings;
  }
  // Surface of revolution about the X axis through (cy,cz). prof: [[radius, x],...]
  lathe(prof, seg, cy, cz, o = {}) {
    const P = prof.map(([r, x]) => { const row = []; for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2; row.push([x, cy + Math.cos(a) * r, cz + Math.sin(a) * r]); } return row; });
    this.patch(P, o);
  }
  // Thin curved plate. f(u,v)->point, thickness th (number or f(u,v)); both faces + rims.
  slab(f, th, nu, nv, o = {}) {
    const G = [], T = (u, v) => typeof th === 'function' ? th(u, v) : th, A = [], B = [], e = 1e-3;
    for (let i = 0; i <= nu; i++) { const a = [], b = [], g = []; for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv, p = f(u, v), du = sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v)), dv = sub(f(u, Math.min(1, v + e)), f(u, Math.max(0, v - e)));
      const n = norm(cross(du, dv)), t = T(u, v) / 2; g.push(n); a.push(add(p, n, t)); b.push(add(p, n, -t)); } A.push(a); B.push(b); G.push(g); }
    const m = G[nu >> 1][nv >> 1];
    this.patch(A, { ...o, ...(o.a ?? {}), orient: m }); this.patch(B, { ...o, ...(o.b ?? {}), orient: m.map(v => -v) });
    if (o.rim === false) return;
    const edge = (row1, row2) => { // rounded-looking flat rim
      const mid = row1[row1.length >> 1], q = f(.5, .5); this.patch([row1.map(p => p.slice()), row2.map(p => p.slice())], { ...o, ...(o.r ?? {}), orient: norm(sub(mid, q)) }); };
    edge(A[0], B[0]); edge(A[nu], B[nu]); edge(A.map(r => r[0]), B.map(r => r[0])); edge(A.map(r => r[nv]), B.map(r => r[nv]));
  }
  // Lifting surface. st: [{x,y,z,c,a,t}] = leading edge, chord, incidence (trailing edge up +), thickness ratio. camber downwards.
  wing(st, n, o = {}) {
    const rows = st.map(s => {
      const row = [], ca = Math.cos(s.a), sa = Math.sin(s.a), cam = s.cam ?? .07;
      for (let k = 0; k <= n; k++) { // k: TE -> upper -> LE -> lower -> TE
        const q = k / n * 2 - 1, up = q < 0, t = Math.abs(q), xc = (1 - Math.cos(t * Math.PI)) / 2;
        const th = 5 * s.t * (.2969 * Math.sqrt(xc) - .126 * xc - .3516 * xc * xc + .2843 * xc ** 3 - .1015 * xc ** 4) + .003 / s.c * xc;
        const c = -cam * 4 * xc * (1 - xc), yy = (c + (up ? th : -th)) * s.c, zz = xc * s.c;
        const p = [s.x, s.y + zz * sa + yy * ca, s.z + zz * ca - yy * sa]; p.k = q; p.xc = xc; row.push(p);
      } return row; });
    this.patch(rows, { ...o });
    if (!o.nocap) { this.cap(rows[0].slice(0, n), [Math.sign(st[0].x - st[st.length - 1].x), 0, 0], { ...o, uv: o.capuv }); this.cap(rows[rows.length - 1].slice(0, n), [Math.sign(st[st.length - 1].x - st[0].x), 0, 0], { ...o, uv: o.capuv }); }
    return rows;
  }
  // Box with optional taper, centred; for tiny details.
  box(c, s, o = {}) {
    const [x, y, z] = c, [a, b, d] = s.map(v => v / 2), F = [[[1,0,0],[0,1,0],[0,0,1]],[[-1,0,0],[0,1,0],[0,0,1]],[[0,1,0],[1,0,0],[0,0,1]],[[0,-1,0],[1,0,0],[0,0,1]],[[0,0,1],[1,0,0],[0,1,0]],[[0,0,-1],[1,0,0],[0,1,0]]];
    for (const [n, u, v] of F) { const q = (i, j) => [x + (n[0] + u[0] * i + v[0] * j) * a, y + (n[1] + u[1] * i + v[1] * j) * b, z + (n[2] + u[2] * i + v[2] * j) * d];
      this.patch([[q(-1, -1), q(-1, 1)], [q(1, -1), q(1, 1)]], { ...o, orient: n }); }
  }
  // Run fn, then append an x-mirrored copy of everything it added. swap(uv)->uv remaps texture coords; wheels swap L/R.
  mirror(fn, swap) {
    const v0 = this.n, i0 = this.idx.length; fn(); const v1 = this.n, i1 = this.idx.length, d = v1 - v0;
    for (let k = v0; k < v1; k++) {
      this.pos.push(-this.pos[k * 3], this.pos[k * 3 + 1], this.pos[k * 3 + 2]); this.nor.push(-this.nor[k * 3], this.nor[k * 3 + 1], this.nor[k * 3 + 2]);
      let u = [this.uv[k * 2], this.uv[k * 2 + 1]]; if (swap) u = swap(u); this.uv.push(u[0], u[1]);
      for (let q = 0; q < 4; q++) { this.col.push(this.col[k * 4 + q]); this.mat.push(this.mat[k * 4 + q]); }
      const w = this.rig[k * 4 + 1]; this.rig.push(this.rig[k * 4], w ^ 1, this.rig[k * 4 + 2], this.rig[k * 4 + 3]);
    }
    for (let t = i0; t < i1; t += 3) this.idx.push(this.idx[t] + d, this.idx[t + 2] + d, this.idx[t + 1] + d);
    this.n += d;
  }
  // Voxel ambient occlusion written to colour alpha. Skips spinning parts and seams in one pass.
  bakeAO({ cell = .045, rays = 26, steps = 9, strength = 1 } = {}) {
    const X0 = -1.05, Y0 = -.02, Z0 = -2.8, nx = Math.ceil(2.1 / cell), ny = Math.ceil(1.15 / cell), nz = Math.ceil(5.6 / cell), g = new Uint8Array(nx * ny * nz), P = this.pos;
    const put = (x, y, z) => { const i = (x - X0) / cell | 0, j = (y - Y0) / cell | 0, k = (z - Z0) / cell | 0; if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) g[(k * ny + j) * nx + i] = 1; };
    for (let t = 0; t < this.idx.length; t += 3) {
      const a = this.idx[t] * 3, b = this.idx[t + 1] * 3, c = this.idx[t + 2] * 3;
      const l = Math.max(Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]), Math.hypot(P[a] - P[c], P[a + 1] - P[c + 1], P[a + 2] - P[c + 2]), Math.hypot(P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]));
      const m = Math.max(1, Math.ceil(l / (cell * .8)));
      for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) { const u = i / m, v = j / m, w = 1 - u - v; put(P[a] * w + P[b] * u + P[c] * v, P[a + 1] * w + P[b + 1] * u + P[c + 1] * v, P[a + 2] * w + P[b + 2] * u + P[c + 2] * v); }
    }
    const D = []; for (let i = 0; i < rays; i++) { const y = 1 - 2 * (i + .5) / rays, r = Math.sqrt(1 - y * y), a = i * 2.399963; D.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    for (let k = 0; k < this.n; k++) {
      if (this.rig[k * 4] === RIG.SPIN) continue;
      const N = [this.nor[k * 3], this.nor[k * 3 + 1], this.nor[k * 3 + 2]], o = [P[k * 3] + N[0] * cell * 1.3, P[k * 3 + 1] + N[1] * cell * 1.3, P[k * 3 + 2] + N[2] * cell * 1.3];
      let s = 0, w = 0;
      for (const d of D) { const c = dot(d, N); if (c < .12) continue; let occ = 0;
        for (let q = 1; q <= steps; q++) { const r = cell * (.4 + q), x = o[0] + d[0] * r, y = o[1] + d[1] * r, z = o[2] + d[2] * r;
          if (y < 0) { occ = .45; break; }
          const i = (x - X0) / cell | 0, j = (y - Y0) / cell | 0, l = (z - Z0) / cell | 0;
          if (i < 0 || j < 0 || l < 0 || i >= nx || j >= ny || l >= nz) break;
          if (g[(l * ny + j) * nx + i]) { occ = 1 - q / (steps + 3); break; } }
        s += c * (1 - occ); w += c; }
      const v = clamp(w ? s / w : 1, 0, 1); this.col[k * 4 + 3] = clamp(1 - (1 - v ** 1.15) * strength, .06, 1);
    }
  }
}
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
