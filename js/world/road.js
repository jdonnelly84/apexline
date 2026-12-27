// Road ribbon, kerbs, run-off, verges, pit lane and every kind of barrier, written into per-chunk geometry.
import { clamp, lerp, smooth, lin, mixc, hashStr, vnoise } from './util.js';
import { KERB_W, rubberLine } from './layout.js';
import { LAYER } from './textures.js';
import { buildRacingLine } from '../sim/line.js';

function lineData(ctx) { // reuse the simulation's racing line so the rubber sits where the cars actually run
  const L = ctx.L; try { const r = buildRacingLine(ctx.path0, ctx.track0), m = ctx.path0.n, n = L.n, k = n / m; if (!(r.d.length === m && r.v.length === m)) return rubberLine(L); const d = new Float32Array(n), v = new Float32Array(n), R = new Float32Array(n), brake = new Uint8Array(n); for (let i = 0; i < n; i++) { const f = i / k, a = Math.floor(f), b = (a + 1) % m, u = f - a; d[i] = r.d[a] + (r.d[b] - r.d[a]) * u; v[i] = r.v[a] + (r.v[b] - r.v[a]) * u; if (!(d[i] === d[i] && v[i] === v[i])) return rubberLine(L); }
    for (let i = 0; i < n; i++) { const j = (i + 2) % n, dec = (v[i] * v[i] - v[j] * v[j]) / (4 * L.step); brake[i] = dec > 10 ? 1 : 0; R[i] = clamp(.45 + (dec > 7 ? .45 : 0) + Math.min(.4, Math.abs(L.path.curv[i]) * 14)); } for (let i = 1; i < n - 1; i++) if (brake[i - 1] && brake[i + 1]) brake[i] = 1; const q = new Float32Array(n); for (let p = 0; p < 8; p++) { for (let i = 0; i < n; i++) q[i] = (R[(i + n - 1) % n] + R[i] * 2 + R[(i + 1) % n]) / 4; R.set(q); } return { d, r: R, v, brake };
  } catch (e) { return rubberLine(L); } }

const KERBS = { // kerb pair + outer lip, painted run-off pair
  def: ['#c4161c', '#efeeea', '#2f7a3a', '#2a5bb0', '#dfe3e6'], interlagos: ['#e8c21a', '#1f7a3c', '#1f7a3c', '#1f7a3c', '#e8c21a'], austin: ['#bd1a22', '#eeeeea', '#1f3f8f', '#1f3f8f', '#bd1a22'], miami: ['#18a7a0', '#f4f2ee', '#e2559b', '#1fb3ab', '#e887b4'], lasvegas: ['#7a2fb5', '#f1eff5', '#20222a', '#5a2a94', '#c43a7a'], jeddah: ['#0f8a5a', '#f1f2ee', '#0f8a5a', '#0f8a5a', '#e5e5dd'], sakhir: ['#c4161c', '#efeeea', '#c9b48a', '#c4161c', '#efeeea'], lusail: ['#7a1f3d', '#f1efe9', '#c9b48a', '#7a1f3d', '#e5ddcf'], yasmarina: ['#1c6fb8', '#f2f3f3', '#1c6fb8', '#1c6fb8', '#8fd0e8'], melbourne: ['#e2a512', '#f2f0ea', '#1f7a4c', '#1f7a4c', '#e2a512'], singapore: ['#c4161c', '#efeeea', '#38404c', '#c4161c', '#dfe3e6'], mexico: ['#c4161c', '#efeeea', '#12703c', '#12703c', '#efeeea'], monza: ['#c4161c', '#efeeea', '#2c7a3e', '#2c7a3e', '#c9ccd0'], portimao: ['#c4161c', '#efeeea', '#1c5fa8', '#1c5fa8', '#e6e8ea'], spa: ['#c4161c', '#f0efe9', '#e7c21c', '#2b5aa6', '#e7c21c'], baku: ['#c4161c', '#efeeea', '#2387b0', '#2387b0', '#e6e8ea'], madrid: ['#c4161c', '#f0e6c8', '#e2a81c', '#c4161c', '#e2a81c'], istanbul: ['#c4161c', '#efeeea', '#c4161c', '#b01a22', '#e6e8ea'], shanghai: ['#c4161c', '#efeeea', '#d8a51c', '#c4161c', '#d8a51c'], silverstone: ['#c4161c', '#efeeea', '#2f7a3a', '#1f3f7f', '#dfe3e6'], zandvoort: ['#e06a10', '#f0efe9', '#2b5aa6', '#e06a10', '#2b5aa6'] };
const ROADTONE = { desert: '#5d5a56', park: '#58595b', street: '#525355', coast: '#57575a', forest: '#545658', hills: '#5a5958', 'night-city': '#4d4e52', marina: '#555558' };

export function prepRoad(ctx) {
  const { track, L } = ctx, n = L.n, st = L.step, F = () => new Float32Array(n); ctx.rub = lineData(ctx); ctx.pal = (KERBS[track.id] || KERBS.def).map(lin); ctx.roadCol = lin(ROADTONE[ctx.theme] || ROADTONE.park);
  // kerbs: inside at the apex, outside on entry and exit
  const K = ctx.kerb = [F(), F()], put = (sd, a, b, k = 1) => { const c = Math.max(2, Math.round((b - a) / st)); const i0 = L.idx(a); for (let j = 0; j <= c; j++) { const i = (i0 + j) % n, t = Math.min(1, j / 3, (c - j) / 3); K[sd][i] = Math.max(K[sd][i], k * t); } };
  const curv = L.path.curv; for (const c of track.corners || []) { const inn = c.dir === 'R' ? 1 : 0, wr = x => L.path.wrap(x), a = c.s0, len = wr(c.s1 - c.s0), ap = wr(c.s - c.s0); if (len > 900) continue; let mx = 0; L.each(c.s0, c.s1, i => { mx = Math.max(mx, Math.abs(curv[i])); }); if (mx < 1 / 420) continue;
    let lo = ap, hi = ap; const sg = c.dir === 'R' ? 1 : -1, ok = u => curv[L.idx(a + u)] * sg > mx * .45; while (lo > -10 && ok(lo)) lo -= st; while (hi < len + 10 && ok(hi)) hi += st; put(inn, a + lo - 6, a + hi + 8); put(1 - inn, a + Math.max(hi, len * .6), a + len + 34); if (mx > 1 / 160) put(1 - inn, a - 26, a + Math.min(lo, len * .25) + 6, .8); }
  for (let i = 0; i < n; i++) for (let sd = 0; sd < 2; sd++) if (L.deck[i] || (L.pit && L.pit.sd === sd && L.pit.on[i])) K[sd][i] = 0;
  // run-off types with tapered ends. mid[] = offset where the trap starts (gravel) or the tarmac ends
  ctx.rt = [new Uint8Array(n), new Uint8Array(n)]; ctx.mid = [F(), F()]; const raw = [track.runoff?.l, track.runoff?.r];
  for (let sd = 0; sd < 2; sd++) { const t = ctx.rt[sd], W = L.outer[sd]; for (let i = 0; i < n; i++) { let v = raw[sd]?.length ? raw[sd][Math.floor(i * raw[sd].length / n)] | 0 : ctx.street ? 3 : 0; if (L.deck[i] || L.under[i]) v = 3; if (v === 1 && W[i] < 5.5) v = ctx.street ? 3 : 0; t[i] = v; }
    for (let i = 0; i < n; i++) { let de = 14; for (let k = 1; k < 14; k++) if (t[(i + k) % n] !== t[i] || t[(i + n - k) % n] !== t[i]) { de = k; break; } const w = W[i]; ctx.mid[sd][i] = t[i] === 1 ? lerp(w, Math.min(KERB_W + 3.2, w * .5), smooth(.5, 12, de)) : t[i] === 2 ? lerp(KERB_W, w, smooth(.5, 12, de)) : w; } }
  // light per sample: night lamp pools, tunnel gloom, shade under bridges
  ctx.lampGap = ctx.street ? 34 : 52; const under = F(); for (const b of ctx.bridges) L.each(b.s - 7, b.s + 7, i => { under[i] = Math.max(under[i], .35); }); for (let i = 0; i < n; i++) if (L.under[i]) { let m = 0; for (const c of L.crossings) { const dd = Math.abs(((i - c.lo + n * 1.5) % n) - n / 2) * st; m = Math.max(m, 1 - smooth(6, 12, dd)); } under[i] = Math.max(under[i], m * .5); }
  // tunnel lamps every fourth sample (10 m): pools under each fitting, brighter towards the walls
  ctx.glow = (i, off = 0) => { i = (i + n) % n; return L.tunnel[i] ? (.6 + .28 * Math.cos((i & 3) * 1.5708)) * (off > -2.5 ? 1.12 : 1) : 0; };
  ctx.light = (i, sd, off) => { i = (i + n) % n; let v = 1; if (ctx.night) { const p = Math.cos(i * st / ctx.lampGap * 6.28318) * .5 + .5; v = (.8 + .34 * p) * (1 - .12 * smooth(0, 14, off)) * (off > 8 ? Math.exp(-(off - 8) / 60) : 1); } if (under[i]) v *= 1 - under[i]; if (L.tunnel[i]) v *= .5; const w = L.outer[sd]?.[i]; if (off > w - .8 && off < w + .2) v *= .78; return clamp(v / 1.14); };
}

// Straights use 5 m pieces, tight corners 2.5 m, so detail goes where the eye can see facets.
export function planSteps(ctx, ch) { const c = ctx.L.path.curv, g = ctx.L.path.grade, n = ctx.L.n, st = ctx.L.step, o = [ch.i0]; let k = ch.i0; while (k < ch.i1) { let d = 1; if (!(k & 1) && k + 2 <= ch.i1) { const a = k % n, b = (k + 1) % n, e = (k + 2) % n; if (Math.max(Math.abs(c[a]), Math.abs(c[b]), Math.abs(c[e])) < 1 / 130 && Math.abs(g[e] - g[a]) < .035) d = 2; } k += d; o.push(k); } ch.steps = o; }
let SPAN = 1;
export function buildRibbon(ctx, ch) {
  const { L, T, kerb, rt, mid, pal, street, night } = ctx, n = L.n, st = L.step, S = ch.surf, G = ch.grd, X = ch.sol, P = L.pit, tn = L.track.bank, path = L.path, tc = [0, 0, 0], pv = ctx.pave;
  const nrm = i => { const tb = -Math.tan(tn[i]), g = path.grade[i], rx = L.rx[i], rz = L.rz[i], tx = path.tx[i], tz = path.tz[i]; const x = tb * tz - rz * g, y = rz * tx - rx * tz, z = rx * g - tb * tx, l = 1 / Math.hypot(x, y, z); return [x * l, y * l, z * l]; };
  const sOf = k => k * st - (ch.last ? L.path.length : 0);
  // one surface quad between samples a (index k) and b (k+1); offsets are signed-from-edge distances on side sd
  const sv = (k, sd, off, N, kind, p, x0, x1, x2, x3, dy = 0) => { const i = k % n, w = L.w[sd][i], sg = sd ? 1 : -1; S.light = ctx.light(i, sd, off); S.sway = ctx.glow(i, off); const v = S.v(L.px(i, sd, off), L.ribY(i, sd, off) + dy, L.pz(i, sd, off), N[0], N[1], N[2]), o = v * 4, A = S.E.aS, B = S.E.aX; A[o] = sg * (w + off); A[o + 1] = sOf(k); A[o + 2] = kind; A[o + 3] = p; B[o] = x0; B[o + 1] = x1; B[o + 2] = x2; B[o + 3] = x3; return v; };
  const quadS = (sd, a, b, c, d) => sd ? S.q(a, b, c, d) : S.q(d, c, b, a); // a,b on sample k (inner, outer); c,d on k+1 (outer, inner)
  const gv = (k, sd, off, y, N, grav, pave, dark, mow) => { const i = k % n, x = L.px(i, sd, off), z = L.pz(i, sd, off); T.tone(x, z, off, 0, tc); if (grav) { const c = ctx.gravCol, q = .9 + .2 * vnoise(x / 6, z / 6); G.cr = c[0] * q; G.cg = c[1] * q; G.cb = c[2] * q; } else { G.cr = tc[0] * mow; G.cg = tc[1] * mow; G.cb = tc[2] * mow; } G.light = ctx.light(i, sd, off) * dark; G.sway = ctx.glow(i, off); const v = G.v(x, y, z, N[0], N[1], N[2]); G.L[v * 4 + 1] = 0; G.L[v * 4 + 2] = grav ? 255 : 0; G.L[v * 4 + 3] = pave ? 255 : 0; return v; };
  const strip = (k, sd, a0, a1, b0, b1, Na, Nb, kind, o = {}) => { // kind: 'g' grass 't' gravel 'p' paving, or number = surface kind
    const k1 = k + SPAN;
    if (a1 - a0 < .01 && b1 - b0 < .01) return; const i = k % n, j = k1 % n; const m = Math.max(1, Math.ceil(Math.max(a1 - a0, b1 - b0) / 15));
    for (let q = 0; q < m; q++) { const u = q / m, v = (q + 1) / m, A0 = lerp(a0, a1, u), A1 = lerp(a0, a1, v), B0 = lerp(b0, b1, u), B1 = lerp(b0, b1, v);
      if (typeof kind === 'number') { S.cr = o.c[0]; S.cg = o.c[1]; S.cb = o.c[2]; const p = o.p || (x => x); quadS(sd, sv(k, sd, A0, Na, kind, p(A0, 0), ...o.xa), sv(k, sd, A1, Na, kind, p(A1, 0), ...o.xa), sv(k1, sd, B1, Nb, kind, p(B1, 1), ...o.xb), sv(k1, sd, B0, Nb, kind, p(B0, 1), ...o.xb)); }
      else { const y = (ii, off) => o.y ? o.y(ii, off) : L.ribY(ii, sd, off), gr = kind === 't', pa = kind === 'p' || (kind === 'g' && pv > .5), mow = kind === 'g' && ctx.mow && !pa ? (Math.floor(k / 6) % 2 ? 1.05 : .955) : 1; const a = gv(k, sd, A0, y(i, A0), Na, gr, pa, 1, mow), b = gv(k, sd, A1, y(i, A1), Na, gr, pa, 1, mow), c = gv(k1, sd, B1, y(j, B1), Nb, gr, pa, 1, mow), d = gv(k1, sd, B0, y(j, B0), Nb, gr, pa, 1, mow); if (sd) G.q(a, b, c, d); else G.q(d, c, b, a); } } };
  const KP = [[0, 0], [.25, .022], [.75, .046], [1.08, .052], [KERB_W, 0]], kh = street ? .7 : 1, z4 = [0, 0, 0, 0], runC = ctx.runCol, conc = lin('#a5a39c'), ap = [0, 0, 0];
  for (let q0 = 0; q0 < ch.steps.length - 1; q0++) {
    const k = ch.steps[q0], k1 = ch.steps[q0 + 1], sg0 = (k1 - k) * st, i = k % n, j = k1 % n, Na = (SPAN = k1 - k, nrm(i)), Nb = nrm(j), R = ctx.rub, wi = [L.w[0][i], L.w[1][i]], wj = [L.w[0][j], L.w[1][j]];
    // road, centre split so crown and varying widths interpolate well
    S.cr = ctx.roadCol[0]; S.cg = ctx.roadCol[1]; S.cb = ctx.roadCol[2]; const xa = [wi[0], wi[1], R.d[i], R.r[i]], xb = [wj[0], wj[1], R.d[j], R.r[j]];
    const rv = (kk, d, N, x) => { const q = kk % n; const sd = d > 0 ? 1 : 0; return sv(kk, sd, Math.abs(d) - L.w[sd][q], N, 0, 0, ...x); };
    const c0 = rv(k, -wi[0], Na, xa), c1 = sv(k, 1, -wi[1], Na, 0, 0, ...xa), c2 = rv(k, wi[1], Na, xa), d0 = rv(k1, -wj[0], Nb, xb), d1 = sv(k1, 1, -wj[1], Nb, 0, 0, ...xb), d2 = rv(k1, wj[1], Nb, xb); S.q(c0, c1, d1, d0); S.q(c1, c2, d2, d1);
    for (let sd = 0; sd < 2; sd++) {
      const Oi = L.outer[sd][i], Oj = L.outer[sd][j], ei = L.ext[sd][i], ej = L.ext[sd][j], kwi = Math.min(KERB_W, Oi), kwj = Math.min(KERB_W, Oj), pit = P && P.sd === sd && (P.on[i] || P.on[j]);
      if (pit) {
        const ii = P.on[i] ? P.in[i] : 0, ij = P.on[j] ? P.in[j] : 0, oi = P.on[i] ? P.out[i] : 0, oj = P.on[j] ? P.out[j] : 0, bi = P.box[i] > .98 ? 1 : 0, bj = P.box[j] > .98 ? 1 : 0, u = path.wrap(i * st - P.s0) - P.bs0, cf = 11 / (P.bs1 - P.bs0);
        strip(k, sd, 0, ii, 0, ij, Na, Nb, 1, { c: runC, xa: z4, xb: z4 }); strip(k, sd, ii, oi, ij, oj, Na, Nb, 3, { c: runC, p: (x, e) => x - (e ? ij : ii), xa: [oi - ii, Math.min(bi, bj), u * cf, 0], xb: [oj - ij, Math.min(bi, bj), (u + sg0) * cf, 0] }); strip(k, sd, oi, Oi, oj, Oj, Na, Nb, 1, { c: runC, xa: z4, xb: z4 });
      } else {
        const Ka = kerb[sd][i], Kb = kerb[sd][j];
        if (Ka > 0 || Kb > 0) { S.cr = S.cg = S.cb = 1; for (let q = 0; q < 4; q++) { const [o0, h0] = KP[q], [o1, h1] = KP[q + 1], f = kwi / KERB_W, g = kwj / KERB_W, t = (h1 - h0) / (o1 - o0) * kh, sg = sd ? -1 : 1, NN = (N, K) => { const x = N[0] + L.rx[i] * t * K * sg * 3, z = N[2] + L.rz[i] * t * K * sg * 3, l = 1 / Math.hypot(x, N[1], z); return [x * l, N[1] * l, z * l]; }, na = NN(Na, Ka), nb = NN(Nb, Kb); quadS(sd, sv(k, sd, o0 * f, na, 2, o0 / KERB_W, 0, 0, 0, 0, h0 * Ka * kh), sv(k, sd, o1 * f, na, 2, o1 / KERB_W, 0, 0, 0, 0, h1 * Ka * kh), sv(k1, sd, o1 * g, nb, 2, o1 / KERB_W, 0, 0, 0, 0, h1 * Kb * kh), sv(k1, sd, o0 * g, nb, 2, o0 / KERB_W, 0, 0, 0, 0, h0 * Kb * kh)); } }
        else strip(k, sd, 0, kwi, 0, kwj, Na, Nb, 1, { c: runC, xa: z4, xb: z4 });
        const t = rt[sd][i], mi = clamp(rt[sd][i] === t ? mid[sd][i] : Oi, kwi, Oi), mj = clamp(rt[sd][j] === t ? mid[sd][j] : t === 1 ? Oj : t === 2 ? kwj : Oj, kwj, Oj);
        if (t === 1) { strip(k, sd, kwi, mi, kwj, mj, Na, Nb, 'g'); strip(k, sd, mi, Oi, mj, Oj, Na, Nb, 't'); }
        else if (t === 2) { const pa = street ? 0 : 1, wa = clamp(mi - 4, .1, 7), wb = clamp(mj - 4, .1, 7), fa = pa * smooth(5, 9, mi), fb = pa * smooth(5, 9, mj); strip(k, sd, kwi, mi, kwj, mj, Na, Nb, 1, { c: runC, xa: [fa, wa, 0, 0], xb: [fb, wb, 0, 0] }); strip(k, sd, mi, Oi, mj, Oj, Na, Nb, 'g'); }
        else if (t === 3) strip(k, sd, kwi, Oi, kwj, Oj, Na, Nb, 1, { c: street ? ctx.roadCol : runC, xa: z4, xb: z4 });
        else strip(k, sd, kwi, Oi, kwj, Oj, Na, Nb, 'g');
      }
      // behind the barrier, then a bank down (or up) into the terrain
      const deck = L.deck[i] && L.deck[j], cz = L.cause[i] > .25 || L.cause[j] > .25 || L.deck[i] || L.deck[j]; strip(k, sd, Oi, ei, Oj, ej, Na, Nb, cz ? 4 : 'g', cz ? { c: conc, xa: z4, xb: z4 } : {});
      const oi = L.out[sd][i], oj = L.out[sd][j], xi = L.px(i, sd, oi), zi = L.pz(i, sd, oi), xj = L.px(j, sd, oj), zj = L.pz(j, sd, oj), quay = L.quay[sd][i] || L.quay[sd][j];
      if (cz || quay) { const yi = L.ribY(i, sd, ei), yj = L.ribY(j, sd, ej), bi = deck ? yi - 1.15 : quay ? yi - 6 : Math.min(yi - .5, T.at(xi, zi) - .6), bj = deck ? yj - 1.15 : quay ? yj - 6 : Math.min(yj - .5, T.at(xj, zj) - .6);
        X.at(0, 0, 0).tex(LAYER.concrete, .25, .25).col(deck ? '#b9bcbd' : '#a29e95'); X.light = ctx.light(i, sd, 12) * .9; const A = [L.px(i, sd, ei), yi, L.pz(i, sd, ei)], B = [L.px(j, sd, ej), yj, L.pz(j, sd, ej)]; if (sd) X.quad(A[0], bi, A[2], B[0], bj, B[2], ...B, ...A, sg0, yi - bi); else X.quad(B[0], bj, B[2], A[0], bi, A[2], ...A, ...B, sg0, yi - bi);
        if (deck && sd) { const o = L.ext[0][i], p = L.ext[0][j], C = [L.px(i, 0, o), L.ribY(i, 0, o) - 1.15, L.pz(i, 0, o)], D = [L.px(j, 0, p), L.ribY(j, 0, p) - 1.15, L.pz(j, 0, p)]; X.col('#7b7d7d'); X.light = night ? .5 : .55; X.quad(A[0], bi, A[2], ...C, ...D, B[0], bj, B[2]); }
      } else { const up = (ii, off) => off > L.ext[sd][ii] + .02 ? T.at(L.px(ii, sd, off), L.pz(ii, sd, off)) - .3 : L.ribY(ii, sd, L.ext[sd][ii]); if (oi - ei < 9.1 && oj - ej < 9.1) strip(k, sd, ei, oi, ej, oj, Na, Nb, 'g', { y: up }); else { const mi2 = (ei + oi) / 2, mj2 = (ej + oj) / 2, um = (ii, off) => { const e = L.ext[sd][ii], o = L.out[sd][ii]; return lerp(L.ribY(ii, sd, e), T.at(L.px(ii, sd, o), L.pz(ii, sd, o)) - .3, smooth(0, 1, (off - e) / (o - e))); }; strip(k, sd, ei, mi2, ej, mj2, Na, Nb, 'g', { y: um }); strip(k, sd, mi2, oi, mj2, oj, Na, Nb, 'g', { y: um }); } }
    }
  }
}

// ---- barriers ----
export function planBarriers(ctx) { // per side, per sample: 0 none 1 armco 2 concrete+fence 3 tyres+armco 4 parapet  and fence / hoarding flags
  const { L, track, street, R } = ctx, n = L.n, st = L.step; ctx.bar = [new Uint8Array(n), new Uint8Array(n)]; ctx.fence = [new Uint8Array(n), new Uint8Array(n)]; ctx.ads = [new Int8Array(n).fill(-1), new Int8Array(n).fill(-1)];
  for (let sd = 0; sd < 2; sd++) { const b = ctx.bar[sd]; for (let i = 0; i < n; i++) b[i] = L.tunnel[i] || L.open[i] ? 0 : L.deck[i] ? 4 : street || ctx.rt[sd][i] === 3 ? 2 : 1; }
  for (const c of track.corners || []) { const out = c.dir === 'R' ? 0 : 1, len = L.path.wrap(c.s1 - c.s0); if (len > 700) continue; L.each(c.s0 + len * .25, c.s1 + 45, i => { if (ctx.bar[out][i] === 1 && L.outer[out][i] > 9 && !(L.pit && L.pit.sd === out && L.pit.on[i])) ctx.bar[out][i] = 3; }); }
  for (const s of ctx.stands) L.each(s.s0 - 15, s.s1 + 15, i => { ctx.fence[s.sd][i] = 1; });
  for (let sd = 0; sd < 2; sd++) for (let i = 0; i < n; i++) if (ctx.bar[sd][i] === 2 || ctx.bar[sd][i] === 4) ctx.fence[sd][i] = 1;
  // hoardings: runs of one brand, denser on straights by the line, in braking zones and on corner exits
  for (let sd = 0; sd < 2; sd++) for (let i = 0; i < n - 1;) { const s = i * st, nearS = Math.min(s, L.path.length - s) < 420, bz = ctx.rub.brake[i], tight = L.outer[sd][i] < 16; const run = 6 + (R() * 7 | 0) * 2; if (R() < (nearS ? .9 : bz ? .8 : street ? .55 : tight ? .42 : .5)) { const a = R() * 12 | 0; for (let k = 0; k < run && i + k < n; k++) { const j = i + k; if (ctx.bar[sd][j]) ctx.ads[sd][j] = a; } } i += run + (R() < .6 ? 0 : 4 + (R() * 7 | 0) * 2); }
}
const adUV = a => [LAYER.adA + (a >> 2), 1 - ((a & 3) + 1) / 4];
export function buildBarriers(ctx, ch) {
  const { L, night, bar, fence, ads } = ctx, n = L.n, st = L.step, X = ch.sol, C = ch.cut, P = L.pit, glow = night ? .12 : 0; X.at(0, 0, 0); C.at(0, 0, 0); X.cast = true;
  const pt = (i, sd, off, h) => [L.px(i, sd, off), L.ribY(i, sd, off) + h, L.pz(i, sd, off)];
  // face between samples i,j on side sd seen from the track (or from behind when back)
  const face = (g, i, j, sd, oa, ha, ob, hb, oaj, obj, u0, u1, v0, v1, back = false, read = false) => { const A = pt(i, sd, oa, ha), B = pt(i, sd, ob, hb), D = pt(j, sd, oaj, ha), E = pt(j, sd, obj, hb), fl = (sd === 1) !== back; const [p, q, r, s] = fl ? [D, A, B, E] : [A, D, E, B]; if (fl && !read) { const t = u0; u0 = u1; u1 = t; } const o = g.n; g.quad(...p, ...q, ...r, ...s, 1, 1); const U = g.T, set = (k, u, v) => { U[(o + k) * 3] = u; U[(o + k) * 3 + 1] = v; }; set(0, u0, v0); set(1, u1, v0); set(2, u1, v1); set(3, u0, v1); };
  const fenceSeg = (i, j, sd, oi, oj, h0, h1, k, k1) => { C.tex(LAYER.fence).col('#ffffff', 0); C.light = ctx.light(i, sd, 3); C.sway = 0; const u = k * st / 2, um = k1 * st / 2; face(C, i, j, sd, oi, h0, oi, h1 - .7, oj, oj, u, um, h0 / 2, (h1 - .7) / 2); face(C, i, j, sd, oi, h1 - .7, oi - .45, h1, oj, oj - .45, u, um, 0, .4); X.tex(0).col('#8d9498', 0); X.light = C.light; const a = pt(i, sd, oi + .08, h0 - .1); a.sd = sd; const b = pt(i, sd, oi + .08, h1 - .7), c = pt(i, sd, oi - .4, h1); post(a, b, i, .1); post(b, c, i, .08); };
  const post = (a, b, i, t) => { const h = t / 2, tx = L.path.tx[i] * h, tz = L.path.tz[i] * h, rx = L.rx[i] * h, rz = L.rz[i] * h; X.quad(a[0] - rx - tx, a[1], a[2] - rz - tz, a[0] + rx - tx, a[1], a[2] + rz - tz, b[0] + rx - tx, b[1], b[2] + rz - tz, b[0] - rx - tx, b[1], b[2] - rz - tz); const s = a.sd ? -1 : 1; X.quad(a[0] + (rx - tx) * s, a[1], a[2] + (rz - tz) * s, a[0] + (rx + tx) * s, a[1], a[2] + (rz + tz) * s, b[0] + (rx + tx) * s, b[1], b[2] + (rz + tz) * s, b[0] + (rx - tx) * s, b[1], b[2] + (rz - tz) * s); };
  for (let q0 = 0; q0 < ch.steps.length - 1; q0++) { const k = ch.steps[q0], k1 = ch.steps[q0 + 1], sg0 = (k1 - k) * st, i = k % n, j = k1 % n;
    for (let sd = 0; sd < 2; sd++) {
      const b = bar[sd][i], Oi = L.outer[sd][i], Oj = L.outer[sd][j], ad = ads[sd][i], lit = ctx.light(i, sd, Math.min(Oi, 9)); X.light = lit; if (!b) continue; if (P && P.sd === sd && P.box[i] > .98 && P.box[j] > .98 && ctx.pitBuilt) continue;
      
      const u = k * st / 4, v = u + sg0 / 4; X.cast = true;
      if (b === 2 || b === 4) { const h = b === 4 ? 1.0 : 1.06; X.tex(LAYER.concrete).col(ctx.wallCol); face(X, i, j, sd, Oi, -.25, Oi, h, Oj, Oj, u, v, 0, .98); X.col('#d5d3cc'); face(X, i, j, sd, Oi, h, Oi + .3, h, Oj, Oj + .3, u, v, .5, .55); X.col('#a19e97'); face(X, i, j, sd, Oi + .3, -.3, Oi + .3, h, Oj + .3, Oj + .3, u, v, 0, .98, true); }
      else { let o = Oi, oj = Oj; if (b === 3) { o += 1.25; oj += 1.25; X.tex(LAYER.tyre).col('#ffffff'); face(X, i, j, sd, Oi, -.1, Oi + .06, 1.12, Oj, Oj + .06, k * st / 3.6, k1 * st / 3.6, 0, 1); X.tex(0).col('#161719'); face(X, i, j, sd, Oi + .06, 1.12, Oi + 1.3, 1.12, Oj + .06, Oj + 1.3, 0, 1, 0, 1); if (bar[sd][(i + n - 1) % n] !== 3) { const a = pt(i, sd, Oi, -.1), c = pt(i, sd, Oi + 1.3, -.1); X.quad(...(sd ? c : a), ...(sd ? a : c), (sd ? a : c)[0], a[1] + 1.2, (sd ? a : c)[2], (sd ? c : a)[0], a[1] + 1.2, (sd ? c : a)[2]); X.quad(...(sd ? a : c), ...(sd ? c : a), (sd ? c : a)[0], a[1] + 1.2, (sd ? c : a)[2], (sd ? a : c)[0], a[1] + 1.2, (sd ? a : c)[2]); } }
        X.cast = false; X.tex(LAYER.armco).col('#e6eaec'); for (let r = 0; r < 3; r++) { const y0 = .1 + r * .33, v0 = r / 3, vm = v0 + 1 / 6, v1 = v0 + 1 / 3; face(X, i, j, sd, o + .05, y0, o - .035, y0 + .155, oj + .05, oj - .035, u, v, v0, vm); face(X, i, j, sd, o - .035, y0 + .155, o + .05, y0 + .31, oj - .035, oj + .05, u, v, vm, v1); } X.cast = true; X.col('#8b9194'); face(X, i, j, sd, o + .06, .08, o + .06, 1.08, oj + .06, oj + .06, u, v, 0, 1, true); }
      X.cast = false; if (ad >= 0) { const [ly, v0] = adUV(ad), o = b === 1 ? .07 : .035, h0 = b === 3 ? .1 : .06, h1 = b === 3 ? 1.08 : 1.0; X.tex(ly).col('#ffffff', glow); const wu = k1 - k > 1 ? 1 : .5, hu = wu < 1 && (k & 1) === (sd ? 0 : 1) ? .5 : 0; face(X, i, j, sd, Oi - o, h0, Oi - o, h1, Oj - o, Oj - o, hu, hu + wu, v0 + .004, v0 + .246, false, true); }
      if (fence[sd][i]) { const back = b === 1 ? .35 : b === 3 ? 1.75 : .12; fenceSeg(i, j, sd, Oi + back, Oj + back, b === 1 || b === 3 ? .9 : 1, b === 4 ? 3.2 : 3.9, k, k1); }
    }
    // pit wall with its own fence and team stands
    if (P && P.wall[i] && P.wall[j]) { const sd = P.sd, a = P.wall[i], b = P.wall[j], u = k * st / 4, v = u + sg0 / 4; X.light = ctx.light(i, sd, 2); X.tex(LAYER.concrete).col('#e9e8e4'); face(X, i, j, sd, a, -.2, a, 1.1, b, b, u, v, 0, 1); face(X, i, j, sd, a + .3, -.2, a + .3, 1.1, b + .3, b + .3, u, v, 0, 1, true); face(X, i, j, sd, a, 1.1, a + .3, 1.1, b, b + .3, u, v, .5, .6); const nd = (Math.floor(k / 10) * 7 + 3) % 12, wu = k1 - k > 1 ? 1 : .5, hu = wu < 1 && (k & 1) === (sd ? 0 : 1) ? .5 : 0, [ly, v0] = adUV(nd); X.tex(ly).col('#fff', glow); face(X, i, j, sd, a - .03, .1, a - .03, 1.02, b - .03, b - .03, hu, hu + wu, v0 + .004, v0 + .246, false, true); if (P.box[i] > .9) { C.tex(LAYER.fence).col('#ffffff', 0); C.light = X.light; face(C, i, j, sd, a + .15, 1.1, a + .15, 2.3, b + .15, b + .15, k * st / 2, k1 * st / 2, .5, 1.1); X.tex(0).col('#8d9498'); const p = pt(i, sd, a + .15, 1); p.sd = sd; post(p, [p[0], p[1] + 1.35, p[2]], i, .07); } }
  }
}
