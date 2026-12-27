// Rival cars, the pit lane and car-to-car contact. Rivals live in track coordinates (s,d) and obey the same engine,
// drag, downforce and grip laws as the player; their pace is only skill, car pace and difficulty.
import { G, MASS, KDF, KDR, OPEN_DF, OPEN_DR, ROLL, BRAKE_G, F_DRIVE_MAX, PIT_SPEED, CAR_L, CAR_W, MU0, LOAD_SENS, IZ, clamp } from './phys.js';
import { tyreGrip, drivePower } from './car.js';

const SIDE = 2.3;      // centre-to-centre room given when side by side
const F = { x: 0, y: 0, z: 0, tx: 0, tz: 0, k: 0, gr: 0, bk: 0, i: 0, s: 0, d: 0 };

// Corner-speed factor from skill, car and difficulty (1 = the ideal line's theoretical pace)
export function paceFactor(e, difficulty) { return 0.858 + 0.14 * Math.pow(clamp(difficulty, 0, 1), 0.8) - 0.042 * (1 - (e.pace ?? 0.9)) - 0.042 * (1 - (e.skill ?? 0.9)); }
export function carGrip(e) { return 1 - 0.05 * (1 - (e.pace ?? 0.9)); }
export function carPower(e, difficulty = 1) { return 1 - 0.04 * (1 - (e.pace ?? 0.9)) - 0.05 * (1 - clamp(difficulty, 0, 1)); }

// Choose where to put the car. Runs about ten times a second per rival.
export function think(sim, c) {
  const T = sim.T, ring = sim.ring, n = sim.ringN, s = c.s, i = T.i(s), v = Math.max(c._v, 8), aggr = c.entry.aggression ?? 0.5;
  const ap = T.apex[i], toApex = T.wrap(T.h * ap - s), kA = T.lk[ap], braking = toApex > 1 && T.vb[ap] < v * 1.02, cornerNear = Math.max(Math.abs(T.lk[i]), braking && toApex < v * 2.2 ? Math.abs(kA) : 0);
  // corner entry: chance of a mistake
  if (ap !== c._corner) {
    c._corner = ap;
    if (Math.abs(kA) > 0.006 && sim.state === 'racing' && sim._sinceGo > 6 && !c.finished) {
      const press = c._dirty > 0.3 ? 1.6 : 1, p = (0.0025 + 0.035 * (1 - (c.entry.skill ?? 0.9)) + 0.004 * aggr) * press * (1 + 1.6 * sim.wetness) * (1 + 0.8 * Math.max(0, c.tyre.wear - 0.7));
      if (c.rnd() < p) { c._mist = 1.6 + c.rnd(); c._mistD = -Math.sign(kA) * (1.2 + 2.2 * c.rnd()); if (c.rnd() < 0.035 + 0.05 * sim.wetness) c._spin = 2.6; }
    }
  }
  const lo = -T.wl[i] + 1.05, hi = T.wr[i] - 1.05, ld = T.ld[i];
  // nearest car in front that matters, and nearest behind
  let front = null, fds = 1e9, fv = 0, back = null, bds = 1e9;
  for (let k = 1; k < n; k++) { const o = ring[(c._ring + k) % n], ds = T.diff(o.s, s); if (ds > 55 || ds < 0) break; if (o._pit || o.ghosting > 0) continue; if (Math.abs(o.d - c.d) < 2.4 || o._v < v * 0.7) { front = o; fds = ds; fv = o._v; break; } }
  for (let k = 1; k < n; k++) { const o = ring[(c._ring - k + n) % n], ds = T.diff(s, o.s); if (ds > 40 || ds < 0) break; if (o._pit) continue; back = o; bds = ds; break; }
  // being lapped: stay predictable and give up the line on straights
  c._yield = back && back._prog - c._prog > T.L * 0.5 && bds < 25 ? 1 : 0;
  let want = c._laneOn ? c._lane : ld, on = c._laneOn;
  const closing = front ? (v - fv) + (c._pot - fv) * 0.6 + (c.slipstream > 0.3 ? 1.2 : 0) : 0;
  const trying = front && (fds < 9 + Math.max(0, closing) * (1.6 + aggr) || fv < v * 0.6) && (closing > 0.4 - 0.5 * aggr || fv < v * 0.7);
  if (sim._sinceGo < 3.2 && sim.mode === 'race') { on = true; want = c._gridD + (ld - c._gridD) * clamp((sim._sinceGo - 1.5) / 6, 0, 1); }
  else if (trying) {
    let best = 1e9, bl = 0, bOn = false;
    for (let q = -1; q < 7; q++) {
      const d = q < 0 ? ld : lo + (hi - lo) * q / 6; let cost = Math.abs(d - ld) * (0.10 + Math.min(1.2, cornerNear * 45)) + Math.abs(d - c.d) * 0.10 + (c._laneOn && Math.abs(d - c._lane) < 1 ? -0.9 : 0);
      for (let k = 1; k < n; k++) { const o = ring[(c._ring + k) % n], ds = T.diff(o.s, s); if (ds > 60 || ds < 0) break; if (o._pit) continue; const od = o.d, lat = Math.abs(od - d); if (lat < SIDE) cost += (SIDE - lat) * (2 + Math.max(0, v - o._v) * 0.9) * (1.1 - ds / 60); if (ds < 7.5 && (od - c.d) * (od - d) < 0) cost += 50; }
      for (let k = 1; k < n; k++) { const o = ring[(c._ring - k + n) % n], ds = T.diff(s, o.s); if (ds > 12 || ds < 0) break; if (o._pit) continue; const lat = Math.abs(o.d - d); if (lat < SIDE) cost += (SIDE - lat) * (1.2 + Math.max(0, o._v - v) * 0.5); if (ds < 7.5 && (o.d - c.d) * (o.d - d) < 0) cost += 50; }
      if (braking || toApex < v * 3) cost -= clamp((d - ld) * Math.sign(kA), -2, 2) * 0.25 * (0.5 + aggr); // prefer the inside of the next corner
      if (cost < best) { best = cost; bl = d; bOn = q >= 0; }
    }
    want = bl; on = bOn;
  } else if (back && !c._yield && bds < 16 && back._v > v + 0.6 && toApex < v * 4.5 && toApex > v * 1.4 && Math.abs(T.lk[i]) < 0.002 && c._defended !== ap && c.rnd() < aggr * 0.5) {
    c._defended = ap; on = true; want = clamp(ld + Math.sign(kA) * 2.6, lo, hi); c._laneT = 2.2; // one move only
  } else if (c._laneT > 0) { c._laneT -= 0.1; }
  else if (c._yield && cornerNear < 0.003) { on = true; want = clamp(ld + (ld > 0 ? -3 : 3), lo, hi); }
  else on = false;
  c._laneOn = on; c._lane = want;
}

export function rivalStep(sim, c, dt) {
  const T = sim.T, ring = sim.ring, n = sim.ringN, s = c.s, v = c._v, wet = sim.wetness; const i = T.i(s);
  c._grip = tyreGrip(c, wet) * c._perf;
  // ---- where to be laterally
  const rate = v / Math.max(0.3, 1 - T.k[i] * c.d), l0 = T.get(T.ld, s), l1 = T.get(T.ld1, s); let tgt = l0, tv = l1 * rate, ta = clamp(T.ld2[i] * rate * rate, -45, 45);
  if (c._laneOn) { const m = c._laneB = Math.min(1, c._laneB + dt * 0.9); tgt = l0 + (c._lane - l0) * m; tv *= 1 - m; ta *= 1 - m; c._laneHold = c._lane - l0; }
  else if (c._laneB > 0) { c._laneB = Math.max(0, c._laneB - dt * 0.7); const m = c._laneB; tgt = l0 + (c._lane - l0) * m; tv *= 1 - m; ta *= 1 - m; }
  if (c._mist > 0) { c._mist -= dt; const m = Math.min(1, c._mist); tgt += c._mistD * m; }
  let lo = -T.wl[i] + 0.95, hi = T.wr[i] - 0.95; if (l0 < lo) lo = l0; if (l0 > hi) hi = l0; if (c._mist > 0) { lo -= 1.5; hi += 1.5; }
  if (c._dnf) { const sd = c.d >= 0 ? 1 : -1, e = sd > 0 ? T.dr[i] - 1.3 : T.dl[i] - 1.3; tgt = sd * Math.min(e, (sd > 0 ? T.wr[i] : T.wl[i]) + 3); tv = ta = 0; lo = -e; hi = e; }
  // ---- traffic
  let vmax = 200, squeeze = false, vLo = -20, vHi = 20; const free = c._noBlock > 0; if (free) c._noBlock -= dt;
  if (!free) for (let dir = 0; dir < 2; dir++) for (let k = 1; k < n; k++) {
    const o = ring[(c._ring + (dir ? n - k : k)) % n], ds = T.diff(o.s, s); if (dir ? (ds > 0 || ds < -8.5) : (ds < 0 || ds > 90)) break;
    if (o._pit || o.ghosting > 0) continue; const dd = o.d - c.d, ad = Math.abs(dd), al = Math.abs(ds), pl = o.isPlayer ? 0.2 : 0, rs = (v - o._v) * (dir ? -1 : 1); // rs > 0: closing
    if (al < 6.4 + Math.max(0, rs) * 0.5 && ad > 1.2) { const lim = o._vd + (ad - 2.02 - pl) * 4.5 * (dd > 0 ? 1 : -1); if (dd > 0) { if (lim < vHi) vHi = lim; } else if (lim > vLo) vLo = lim; }
    if (al < 7.2) { // alongside: leave a car's width
      const room = SIDE + pl; if (ad > 1.35 || al < 4.2) { if (dd > 0) { const x = o.d - room; if (x < hi) { hi = x; if (tgt > x) { tgt = x; tv = Math.min(tv, o._vd); ta = 0; } } } else { const x = o.d + room; if (x > lo) { lo = x; if (tgt < x) { tgt = x; tv = Math.max(tv, o._vd); ta = 0; } } } }
    }
    if (!dir) { // ahead: never drive into the back of it
      const rv = o._vd - c._vd, n1 = dd + rv * 0.25, n2 = dd + rv * 0.5, near = dd * n2 < 0 ? 0 : Math.min(Math.abs(n1), Math.abs(n2)), overlap = Math.min(ad, near, Math.abs(o.d - tgt) + (al > 25 ? 0 : 0.6)); const gap = al - CAR_L;
      if (overlap < 2.12 && gap > (overlap < 1.8 ? -2.5 : -0.6)) { const g0 = 0.7 + 0.03 * v + (o.isPlayer ? 0.8 : 0), m = gap < g0 ? o._v + (gap - g0) * 1.6 : Math.sqrt(o._v * o._v + 2 * (19 + 0.25 * o._v) * c._grip * (gap - g0)); if (m < vmax) vmax = Math.max(0, m); }
    }
  }
  if (lo > hi) { const m = (lo + hi) / 2; lo = hi = m; squeeze = true; }
  const eL = -T.dl[i] + 1.05, eH = T.dr[i] - 1.05; tgt = clamp(tgt < lo ? lo : tgt > hi ? hi : tgt, eL, eH);
  // ---- how fast the road allows
  const sa = T.wrap(s + v * dt), ap = T.apex[i], fresh = c._grip / T.refGrip / c._perf; let cap = T.get(T.vb, sa) * c._fc * (fresh > 0.999 && fresh < 1.001 ? 1 : Math.pow(fresh, 0.65)) * (1 - 0.03 * c._dirty) * c._form;
  const off = c.d - T.ld[i]; c._pot = cap;
  if (off > 0.4 || off < -0.4) { const q = Math.min(1, Math.abs(off) / 3), ka = T.lk[ap], kc = T.k[ap], dh = T.ld[ap] + off, kLane = kc / Math.max(0.25, 1 - kc * clamp(dh, -T.wl[ap], T.wr[ap])), aa = Math.abs(ka), ke = Math.max(aa, aa + (Math.abs(kLane) - aa) * q); if (aa > 0.002) cap *= Math.max(0.6, Math.sqrt(aa / ke)); cap *= 1 - 0.004 * Math.min(4, Math.abs(off)); }
  if (c._mist > 0) cap *= c._mist > 1.2 ? 1.02 : 0.9; if (c._yield) cap *= 0.965; if (squeeze) cap *= 0.97; if (c.finished) cap *= 0.75;
  if (sim._sinceGo < 14 && c._prog < 1200) cap *= 0.94;
  const outside = c.d > T.wr[i] + 0.6 ? T.rr[i] : -c.d > T.wl[i] + 0.6 ? T.rl[i] : 4; c._surf = outside > 4 ? 4 : outside; if (outside < 2) cap = Math.min(cap, outside ? 32 : 40);
  if (vmax < cap) cap = vmax;
  // ---- forces
  const open = T.op[i] === 1 && sim._sinceGo > 6 && cap > v && wet < 0.5; c.aero = clamp(c.aero + (open ? 3.2 : -7) * dt, 0, 1);
  const kdf = KDF * T.line.wing * (1 - c.aero * (1 - OPEN_DF)), kdr = KDR * (1 - c.aero * (1 - OPEN_DR)) * (1 - 0.28 * c.slipstream), nn = Math.max(0.35, 1 + v * v * (kdf / MASS + T.kv[i]) / G), mu = MU0 * (1 - LOAD_SENS * (nn - 1)) * c._grip * (outside < 2 ? 0.5 : 1), lat = mu * nn * G;
  const kNow = T.lk[i], ay = kNow * v * v, use = Math.min(0.98, Math.abs(ay) / lat / Math.max(0.6, c._fc * c._fc)), ex = Math.sqrt(1 - use * use); const drag = kdr * v * v / MASS + ROLL * G, gr = G * T.gr[i];
  c._ex = use; let a;
  const P = drivePower(c, v);
  if (c._spin > 0) { c._spin -= dt; const w = c._spin > 0.6 ? 1 : 0; if (w) c._yaw += Math.max(0, 6.283185307 - c._yaw) / Math.max(0.3, c._spin - 0.5) * dt; if (c._spin <= 0) { c._yaw -= Math.round(c._yaw / 6.283185307) * 6.283185307; } a = -9; c.throttle = 0; c.brake = 0.4; if (c._spin < 0.6) c._yaw += (Math.round(c._yaw / 6.28318) * 6.28318 - c._yaw) * Math.min(1, dt * 7); }
  else if (c._dnf) { a = -3.2 - drag; c.throttle = 0; c.brake = 0.1; }
  else if (v > cap + 0.02) { const mx = Math.min(BRAKE_G * G, lat * 0.96 * (vmax <= cap ? 1 : Math.max(0.35, ex))) + drag; const need = (v - cap) / dt; a = -Math.min(need, mx); c.brake = clamp((-a - drag) / (BRAKE_G * G), 0, 1); c.throttle = c.brake > 0.02 ? 0 : 0.3; }
  else { const m = Math.min(Math.min(F_DRIVE_MAX, P / Math.max(3, v)) / MASS, lat * 0.655 * ex * c._launchK), full = m - drag - gr, need = (cap - v) / dt; a = Math.min(full, need); c.throttle = clamp((a + drag + gr) / Math.max(0.1, m), 0, 1); c.brake = 0; }
  if (c._launch > 0) { c._launch -= dt; a = 0; c.throttle = 0.4; }
  if (sim._sinceGo > 5) c._launchK = 1;
  const nv = Math.max(0, v + a * dt); c._a += (a - c._a) * Math.min(1, dt * 14);
  // ---- lateral motion (critically damped, limited)
  const om = 3.4, aMax = Math.min(14, 2 + v * 0.7) * (outside < 2 ? 0.5 : 1); let al = clamp(om * om * (tgt - c.d) + 2 * om * (tv - c._vd), -aMax, aMax) + ta; if (c._spin > 0.6) al = clamp(-c._vd * 2, -aMax, aMax);
  let vd = c._vd + al * dt; const vdM = Math.max(Math.abs(tv) + 0.2, 0.09 * v + 0.15); vd = clamp(vd, -vdM - 2 * (sim.time - c._contactT < 0.6 ? 1 : 0), vdM + 2 * (sim.time - c._contactT < 0.6 ? 1 : 0)); if (vHi < vLo) { const m = (vHi + vLo) / 2; vHi = vLo = m; } if (vd > vHi) vd = Math.max(vHi, c._vd - 28 * dt); if (vd < vLo) vd = Math.min(vLo, c._vd + 28 * dt); if (v < 0.5 && nv < 0.5) vd = 0;
  moveInFrame(sim, c, nv, vd, dt, eL, eH);
  c._ay += (ay + al * 0.3 - c._ay) * Math.min(1, dt * 14); c.wheelSlip = c._spin > 0 ? 0.9 : c._mist > 1 && c.brake > 0.2 ? 0.6 : clamp((use - 0.93) * 2, 0, 0.2);
  const ste = 3.4 * (kNow + al / Math.max(100, v * v)) * 1.05; c.steer += (clamp(ste, -0.42, 0.42) - c.steer) * Math.min(1, dt * 14);
}

export function moveInFrame(sim, c, nv, vd, dt, eL, eH) {
  const T = sim.T; let d = c.d + vd * dt; if (d < eL) { d = c.d < eL ? Math.min(eL, c.d + 3 * dt) : eL; if (vd < 0) vd = 0; } if (d > eH) { d = c.d > eH ? Math.max(eH, c.d - 3 * dt) : eH; if (vd > 0) vd = 0; }
  const k = T.k[T.i(c.s)], q = Math.max(0.3, 1 - k * d), sv = nv / q; c.s = T.wrap(c.s + sv * dt); c.d = d; c._v = nv; c._vd = vd; c.speed = nv;
  if (c._yawV || c._yaw) { c._yaw += c._yawV * dt; c._yawV *= Math.exp(-5 * dt); if (c._spin <= 0) c._yaw *= Math.exp(-3.5 * dt); if (Math.abs(c._yawV) < 1e-3 && Math.abs(c._yaw) < 1e-3) c._yawV = c._yaw = 0; }
  T.frame(c.s, d, F); c._k = F.k; c._x = F.x; c._z = F.z; const h0 = Math.atan2(F.tx, -F.tz), sl0 = nv > 1 ? Math.atan(vd / Math.max(nv, 6)) : 0, sl = c._sl += (sl0 - c._sl) * Math.min(1, dt * 14), h = h0 + sl * Math.min(1, nv / 5) + c._yaw + clamp(c._ay * 0.0006, -0.03, 0.03);
  let dh = h - c._h; dh -= 6.283185307 * Math.round(dh / 6.283185307); c._r += (dh / dt - c._r) * Math.min(1, dt * 20); c._h = Math.abs(h) < 40 ? h : c._h + dh;
  c._vx = nv * F.tx - vd * F.tz; c._vz = nv * F.tz + vd * F.tx; c._psi = sl + c._yaw; c._u = nv; c._i = F.i;
}

// ---- pit lane: both the player and rivals are carried along the lane automatically
export function pitLaneD(sim, s) { const p = sim.pit, i = sim.T.i(s), known = sim.T.pitD ? sim.T.pitD[i] : NaN; if (known === known) return known; const ins = sim.T.wrap(s - p.s0), out = sim.T.wrap(p.s1 - s), side = p.sgn, edge = side > 0 ? sim.T.wr[i] : sim.T.wl[i], lane = edge + p.offset; const r = Math.min(80, p.len * 0.25), m = smooth(Math.min(ins / r, out / r)); return side * (edge - 1.6 + (lane - edge + 1.6) * m); }
function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
export function pitStep(sim, c, dt) {
  const T = sim.T, p = sim.pit, s = c.s, v = c._v, ins = T.wrap(s - p.s0), toBox = T.diff(c._boxS, s); c.pitTime += dt; c._surf = 6; c.aero = Math.max(0, c.aero - 7 * dt); c.overtakeOn = false;
  const zn = T.wrap(s - p.lim0) < p.limLen ? 0 : T.wrap(p.lim0 - s) < p.len ? 1 : 2; // 0 inside the limiter zone, 1 before it, 2 after it
  let tgt = pitLaneD(sim, s), cap = zn === 0 ? PIT_SPEED : zn === 1 ? Math.min(46, Math.sqrt(PIT_SPEED * PIT_SPEED + 2 * 18 * T.wrap(p.lim0 - s))) : 58, hold = false; const wait = c._pit === 1;
  if (wait && toBox < 26 && toBox > -1) tgt += (c._boxD - tgt) * smooth((26 - toBox) / 14);
  if (c._pit === 3) { const gone = -toBox; tgt += (c._boxD - tgt) * (1 - smooth(gone / 14)); if (gone > 22) c._pit = 4; }
  if (wait) cap = Math.min(cap, Math.sqrt(Math.max(0, 2 * 9 * (toBox - 0.05))) + (toBox > 0.3 ? 0.4 : 0));
  for (let k = 0; k < sim.cars.length; k++) { const o = sim.cars[k]; if (o === c || !o._pit) continue; const ds = T.diff(o.s, s); if (ds > 0 && ds < 40) { const same = Math.abs(o.d - c.d) < 1.9 || (wait && o._boxS === c._boxS && o._pit === 2 && toBox < 40); if (same) cap = Math.min(cap, Math.max(0, o._v + (ds - 6.6) * 1.2)); } if (c._pit === 2 && o._pit !== 2 && o._v > 3 && o._boxS !== c._boxS && ds < 2 && ds > -16) hold = true; }
  if (wait && toBox < 0.35) { c._pit = 2; c._hold = c._pitDur + (c.penalty > c._served ? c.penalty - c._served : 0); if (c.penalty > c._served) { sim.emit({ type: 'penaltyServed', id: c.id, seconds: c.penalty - c._served }); c.penalty = c._served; } sim.emit({ type: 'pit', id: c.id, phase: 'stop', duration: c._hold }); }
  let nv;
  if (c._pit === 2) {
    nv = 0; c._hold -= dt;
    if (c._hold <= 0 && !c._pitDone) { c._pitDone = true; c.tyre.compound = c._pitC; c.tyre.wear = 0; c.tyre.temp = 80; if (c.compoundsUsed.indexOf(c._pitC) < 0) c.compoundsUsed.push(c._pitC); c.damage = 0; c.pitStops++; }
    if (c._pitDone && !hold) { c._pit = 3; sim.emit({ type: 'pit', id: c.id, phase: 'release', compound: c._pitC }); }
  } else { const lim = cap, a = v > lim ? -Math.min(42, (v - lim) / dt) : Math.min(v < PIT_SPEED ? 11 : 8, (lim - v) / dt); nv = Math.max(0, v + a * dt); c.brake = v > lim + 0.05 ? 0.5 : 0; c.throttle = v < lim - 0.05 ? 0.5 : 0.15; }
  const vd = clamp((tgt - c.d) * 3, -Math.max(0.3, nv * 0.32), Math.max(0.3, nv * 0.32)) * (nv < 0.2 ? 0 : 1); c._a += (0 - c._a) * dt * 5; c._ay = 0; c.steer = clamp(vd / Math.max(4, nv) * 0.8, -0.3, 0.3);
  moveInFrame(sim, c, nv, vd, dt, -60, 60); c.wheelSlip = 0;
  if (c._pit === 4 && T.wrap(p.s1 - c.s) > p.len) { c._pit = 0; c.inPit = false; sim.pitExit(c); }
}

// ---- contact
const mm = { d: 0, nx: 0, nz: 0 };
export function contacts(sim) {
  const T = sim.T, ring = sim.ring, n = sim.ringN;
  for (let a = 0; a < n; a++) {
    const p = ring[a]; if (p._pit === 2 || p.ghosting > 0) continue;
    for (let k = 1; k < n && k < 8; k++) {
      const q = ring[(a + k) % n], ds = T.diff(q.s, p.s); if (ds < 0 || ds > 6.5) break; if (q.ghosting > 0 || (p._pit !== 0) !== (q._pit !== 0) || p._pit) continue;
      const dd = q.d - p.d; if (dd > 5.5 || dd < -5.5) continue;
      if (p._path && q._path) { // two rivals: boxes aligned with the road (q is ahead)
        const ox = CAR_L - ds, oy = CAR_W - Math.abs(dd); if (ox <= 0 || oy <= 0) continue; const sg = dd >= 0 ? 1 : -1;
        if (oy < ox * 0.8) { const rel = (q._vd - p._vd) * sg, m = oy * 0.25; p.d -= sg * m; q.d += sg * m; if (rel < 0) { const j = -rel * 0.58; p._vd -= sg * j; q._vd += sg * j; } bump(sim, p, q, Math.max(0, -rel)); }
        else { const rel = p._v - q._v, m = ox * 0.2; p.s = T.wrap(p.s - m); q.s = T.wrap(q.s + m); if (rel > 0) { const j = rel * 0.55; p._v = Math.max(0, p._v - j); q._v += j; } bump(sim, p, q, Math.max(0, rel)); }
      } else { const pl = p._path ? q : p, ai = p._path ? p : q; playerContact(sim, pl, ai); }
    }
  }
}
function bump(sim, p, q, v) {
  sim.stats.touch++; p._contactT = q._contactT = sim.time; if (v < 0.4) return;
  if (sim.time - Math.max(p._evT, q._evT) > 0.6) { sim.stats.contacts++; p._evT = q._evT = sim.time; sim.emit({ type: 'contact', id: p.id, other: q.id, v }); }
  if (sim.damageOn && v > 4) { p.damage = Math.min(1, p.damage + (v - 4) * 0.012 * sim.damageK); q.damage = Math.min(1, q.damage + (v - 4) * 0.012 * sim.damageK); }
}
function axis(nx, nz, rx, rz, a, b, first) { // separation along one axis, b relative to a at (rx,rz)
  const ha = 0.5 * CAR_L, hw = 0.5 * CAR_W, ea = ha * Math.abs(a.fx * nx + a.fz * nz) + hw * Math.abs(-a.fz * nx + a.fx * nz), eb = ha * Math.abs(b.fx * nx + b.fz * nz) + hw * Math.abs(-b.fz * nx + b.fx * nz);
  const dist = rx * nx + rz * nz, o = ea + eb - Math.abs(dist); if (o <= 0) return false; if (first || o < mm.d) { mm.d = o; const s = dist >= 0 ? 1 : -1; mm.nx = nx * s; mm.nz = nz * s; } return true;
}
const BA = { fx: 0, fz: 0 }, BB = { fx: 0, fz: 0 };
function playerContact(sim, p, q) { // p: player (world), q: rival (track frame). Normal points from p to q.
  const T = sim.T, rx = q._x - p._x, rz = q._z - p._z; if (rx * rx + rz * rz > 33) return;
  BA.fx = Math.sin(p._h); BA.fz = -Math.cos(p._h); BB.fx = Math.sin(q._h); BB.fz = -Math.cos(q._h);
  if (!axis(BA.fx, BA.fz, rx, rz, BA, BB, true) || !axis(-BA.fz, BA.fx, rx, rz, BA, BB) || !axis(BB.fx, BB.fz, rx, rz, BA, BB) || !axis(-BB.fz, BB.fx, rx, rz, BA, BB)) return;
  const nx = mm.nx, nz = mm.nz, pen = mm.d, rel = (p._vx - q._vx) * nx + (p._vz - q._vz) * nz; T.frame(q.s, q.d, F);
  const nt = nx * F.tx + nz * F.tz, nr = -nx * F.tz + nz * F.tx, sh = Math.min(pen, 0.5) * 0.5;
  if (p._path) { const m = nt * sh; p.s = T.wrap(p.s - m); p.d -= nr * sh; } else { p._x -= nx * sh; p._z -= nz * sh; }
  const m = nt * sh; q.s = T.wrap(q.s + m); q.d += nr * sh;
  if (rel > 0) {
    const j = rel * 0.54; p._vx -= j * nx; p._vz -= j * nz; q._v = Math.max(0, q._v + j * nt); q._vd += clamp(j * nr, -5, 5);
    // turning effect, limited so a tap never becomes an instant spin
    const lx = clamp(rx * 0.5 * BA.fx + rz * 0.5 * BA.fz, -2.4, 2.4), side = -BA.fz * nx + BA.fx * nz; p._r += clamp(-lx * side * j * MASS / IZ * 0.4, -0.9, 0.9) * (sim.assists.stability ? 0.5 : 1);
    q._yawV += clamp(lx * side * j * 0.12, -1.2, 1.2) + (j > 7 && Math.abs(side) > 0.5 ? Math.sign(side) * 0.8 : 0); if (j > 11 && Math.abs(side) > 0.6) q._spin = Math.max(q._spin, 2.2);
  }
  bump(sim, p, q, Math.max(0, rel));
}
