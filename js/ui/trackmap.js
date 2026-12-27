// Circuit drawings from track data: outline, elevation profile, thumbnails and the HUD map projection.
import { svg } from './util.js';
import { poster } from './facts.js';
const cache = new Map();
export function getTrack(id) {
  if (!cache.has(id)) cache.set(id, fetch(`tracks/${id}.json`).then(r => { if (!r.ok) throw new Error('missing'); return r.json(); }).catch(e => { cache.delete(id); throw e; }));
  return cache.get(id);
}
export const putTrack = t => cache.set(t.id, Promise.resolve(t));
let thumbs; const getThumbs = () => thumbs ||= import('./thumbs.js').then(m => m.THUMBS).catch(() => ({}));

// Fits x/z into a box, north up. Returns {k,ox,oy} with px = x*k+ox, py = z*k+oy.
export function fit(xs, zs, w, h, pad = 8) {
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < xs.length; i++) { if (xs[i] < a) a = xs[i]; if (xs[i] > b) b = xs[i]; if (zs[i] < c) c = zs[i]; if (zs[i] > d) d = zs[i]; }
  const k = Math.min((w - pad * 2) / (b - a || 1), (h - pad * 2) / (d - c || 1)); return { k, ox: w / 2 - (a + b) / 2 * k, oy: h / 2 - (c + d) / 2 * k };
}
export function pathD(xs, zs, f, from = 0, to = xs.length, every = 3, close = true) {
  let s = ''; for (let i = from; i < to; i += every) s += (s ? 'L' : 'M') + (xs[i % xs.length] * f.k + f.ox).toFixed(1) + ' ' + (zs[i % xs.length] * f.k + f.oy).toFixed(1); return s + (close ? 'Z' : '');
}
const at = (t, s) => Math.floor(((s / t.length) % 1 + 1) % 1 * t.x.length);

// Large layout map with start line, direction, sectors, straight-mode zones and corner numbers.
export function trackMap(t, { w = 420, h = 300, line = poster(t.id)[1], stroke = 9, corners = true, zones = true, pad = 26, align = 'xMidYMid' } = {}) {
  // Tall, narrow circuits are laid on their side to fill a landscape screen; a north mark says so.
  const sp = A => { let a = 1e9, b = -1e9; for (const v of A) { if (v < a) a = v; if (v > b) b = v; } return b - a; }, turned = sp(t.z) / sp(t.x) > 1.55 && w > h, X = turned ? t.z : t.x, Z = turned ? t.x.map(v => -v) : t.z;
  const f = fit(X, Z, w, h, pad), n = X.length, P = i => [X[i % n] * f.k + f.ox, Z[i % n] * f.k + f.oy];
  const s0 = P(0), dir = P(6), a = Math.atan2(dir[1] - s0[1], dir[0] - s0[0]), px = -Math.sin(a), py = Math.cos(a); let extra = '';
  if (zones) for (const z of t.straightZones || []) { let i = at(t, z.s0), j = at(t, z.s1); if (j < i) j += n; extra += `<path d="${pathD(X, Z, f, i, j, 3, false)}" class="tm-zone" stroke-width="${stroke * .34}"/>`; }
  for (const s of t.sectors || []) { const i = at(t, s), p = P(i), q = P(i + 4), b = Math.atan2(q[1] - p[1], q[0] - p[0]); extra += `<path d="M${p[0] - Math.sin(b) * stroke} ${p[1] + Math.cos(b) * stroke}L${p[0] + Math.sin(b) * stroke} ${p[1] - Math.cos(b) * stroke}" class="tm-sector"/>`; }
  let lab = '';
  if (corners) { const used = [[s0[0] - px * (stroke + 14), s0[1] - py * (stroke + 14)]]; for (const c of t.corners || []) { const i = at(t, c.s), p = P(i), q = P(i + 4), o = P(i + n - 4), b = Math.atan2(q[1] - o[1], q[0] - o[0]), side = c.dir === 'L' ? 1 : -1; let done = false; // label sits on the outside of the bend
      for (const m of [side, -side]) for (const r of [stroke + 9, stroke + 18]) { if (done) break; const x = p[0] - Math.sin(b) * r * m, y = p[1] + Math.cos(b) * r * m; if (x < 7 || y < 8 || x > w - 7 || y > h - 5 || used.some(u => Math.hypot(u[0] - x, u[1] - y) < 14)) continue; let near = false; for (let k = 0; k < n; k += 6) { const z = P(k); if (Math.hypot(z[0] - x, z[1] - y) < stroke / 2 + 6) { near = true; break; } } if (near) continue; used.push([x, y]); done = true; lab += `<text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}">${c.n}</text>`; } } }
  const L = stroke * 1.1, ax = s0[0] + px * (L + 11) * -1, ay = s0[1] + py * (L + 11) * -1, ux = Math.cos(a), uy = Math.sin(a);
  return svg(`<svg class="trackmap" viewBox="0 0 ${w} ${h}" preserveAspectRatio="${align} meet" role="img" aria-label="${t.name} layout" style="--line:${line}"><path d="${pathD(X, Z, f)}" class="tm-line" stroke-width="${stroke}"/>${extra}
    <path d="M${s0[0] - px * L} ${s0[1] - py * L}L${s0[0] + px * L} ${s0[1] + py * L}" class="tm-start"/><path d="M${ax - ux * 8 - px * 5} ${ay - uy * 8 - py * 5}L${ax + ux * 8} ${ay + uy * 8}L${ax - ux * 8 + px * 5} ${ay - uy * 8 + py * 5}Z" class="tm-arrow"/>${lab}${turned && corners ? `<g transform="translate(14 ${h - 14})"><path d="M22-5 4 0 22 5Z" class="tm-arrow"/><text x="31" y="4">N</text></g>` : ''}</svg>`);
}
// Filled height profile over one lap.
export function elevation(t, { w = 300, h = 44 } = {}) {
  let lo = 1e9, hi = -1e9; for (const y of t.y) { if (y < lo) lo = y; if (y > hi) hi = y; } const span = Math.max(hi - lo, 25), n = t.y.length, step = Math.max(1, Math.floor(n / 150)); let d = '';
  for (let i = 0; i <= n; i += step) d += (d ? 'L' : 'M') + (i / n * w).toFixed(1) + ' ' + (h - 3 - (t.y[i % n] - lo) / span * (h - 8)).toFixed(1); d += `L${w} ${(h - 3 - (t.y[0] - lo) / span * (h - 8)).toFixed(1)}`;
  const el = svg(`<svg class="elev" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Height over one lap"><path class="el-fill" d="${d}L${w} ${h}L0 ${h}Z"/><path class="el-line" d="${d}"/></svg>`); el.range = hi - lo; return el;
}
export const heightRange = t => { let lo = 1e9, hi = -1e9; for (const y of t.y) { if (y < lo) lo = y; if (y > hi) hi = y; } return hi - lo; };
// Small icon-sized outline. Uses the pre-built thumbs.js and falls back to the full file when scrolled into view.
export function thumb(id, size = 56, stroke = 3.4) {
  const el = svg(`<svg class="thumb" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true"><path stroke-width="${stroke}"/></svg>`);
  const draw = (x, z, every) => el.firstChild.setAttribute('d', pathD(x, z, fit(x, z, size, size, stroke + 2), 0, x.length, every));
  getThumbs().then(T => { if (T[id]) return draw(T[id][0], T[id][1], 1); const io = new IntersectionObserver(e => { if (!e[0].isIntersecting) return; io.disconnect(); getTrack(id).then(t => draw(t.x, t.z, 8), () => { }); }); io.observe(el); });
  return el;
}
