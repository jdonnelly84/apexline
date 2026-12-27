// The player's car: two-axle slip-angle model with load transfer, downforce, combined grip and driving aids.
// control() runs once per 120 Hz substep; dynamics() integrates four times inside it for a stiff, jitter-free tyre.
import { G, MASS, WB, CGF, CGR, IZ, HCG, TRACKW, CAR_L, CAR_W, LOAD_SENS, MU0, KDF, KDR, OPEN_DF, OPEN_DR, ROLL, BRAKE_G, F_DRIVE_MAX, clamp } from './phys.js';
import { tyreGrip, drivePower } from './car.js';

const EDGE_M = 1.3, EDGE_W = 0.85; // road-edge help: how early it starts (m) and how firmly it acts
const TB = 18, TC = 1.4, APEAK = 0.115, INNER = 4;
const F = { x: 0, y: 0, z: 0, tx: 0, tz: 0, k: 0, gr: 0, bk: 0, i: 0, s: 0, d: 0 };
const tyre = a => Math.sin(TC * Math.atan(TB * a));
const mix = (a, b, k) => a + (b - a) * k, lvl = x => x === true ? 1 : clamp((+x || 0) / 2, 0, 1); // aid levels: 0 off, 1 low, 2 full
const num = x => (x === x && x > -1e9 && x < 1e9) ? +x : 0;
// Per-side surface: [grip, drag g, code]
const S_GRIP = [0.5, 0.52, 0.93, 0.93, 1, 0.97], S_DRAG = [0.16, 0.55, 0.01, 0.01, 0, 0.002];

export function sideSurface(T, i, d) { // code: 0 grass 1 gravel 2/3 paved run-off 4 track 5 kerb
  if (d > 0) { const e = T.wr[i]; if (d <= e + 0.12) return 4; if (d < e + 1.1 && Math.abs(T.k[i]) > 0.0025) return 5; return T.rr[i]; }
  const e = T.wl[i]; if (-d <= e + 0.12) return 4; if (-d < e + 1.1 && Math.abs(T.k[i]) > 0.0025) return 5; return T.rl[i];
}

export function control(sim, c, inp, dt) {
  const T = sim.T, A = sim.assists, u = Math.max(0, c._u), v = c.speed;
  let steer = clamp(num(inp.steer), -1, 1), thr = clamp(num(inp.throttle), 0, 1), brk = clamp(num(inp.brake), 0, 1), overtake = !!inp.overtake;
  const cool = c.finished || c.retired; // car drives itself on the slow-down lap
  // steer: 0 off, 0.5 light, 1 medium, 2 strong. brake: 0 off, 1 emergencies, 1.5 medium, 2 full.
  let steerA = +A.steer || 0, brakeA = +A.brake || 0, autoT = !!A.autoThrottle, tc = lvl(A.tc), stab = lvl(A.stability);
  if (cool) { steer = 0; brk = 0; steerA = 3; brakeA = 2; autoT = true; tc = stab = 1; overtake = false; }
  // with automatic power on, pressing the power pedal hands speed back to the driver
  c._easy = !cool && !!inp.simple; if (c._easy) tc = 1; // on/off pedals: the car decides how much of each it can use
  const push = !cool && autoT && !!A.override && thr > 0.3, ownThr = thr, pace = clamp(A.cornerPace | 0, 0, 2), traffic = cool || A.traffic === undefined ? brakeA : A.traffic ? Math.max(1, brakeA) : 0;
  // --- steering: smoothing first, so noisy or slow tilt never reaches the tyres directly
  const tau = steerA > 1 ? 0.085 : steerA ? 0.07 : 0.05; let ds = (steer - c._steerF) * (1 - Math.exp(-dt / tau)); ds = clamp(ds, -7 * dt, 7 * dt); c._steerF += ds;
  const s = c.s, i = T.i(s), look = u * 0.09, sl = T.wrap(s + look), sb = Math.sin(T.bk[i]), bankA = G * sb; // banking adds grip and pulls downhill
  const wetG = c._grip, kdf = c._kdf, nn = Math.max(0.35, 1 + v * v * (kdf / MASS + c._kv + Math.max(0, c._k * sb)) / G);
  const cap = MU0 * (1 - LOAD_SENS * (nn - 1)) * nn * G * wetG * c._surfG, uu = Math.max(u, 5), kLim = Math.min(0.13, (cap + (c._k * sb > 0 ? Math.abs(bankA) : 0)) / (uu * uu));
  // Tilt asks for a share of the grip available at this speed, so the same tilt feels the same at 80 and 300 km/h.
  // The last part of the travel over-drives the front tyres; less of that is possible with stability on.
  const st = c._steerF, as = Math.abs(st), ex0 = as > 0.88 ? (as - 0.88) / 0.12 : 0; c._kLim = kLim;
  let kD = st * kLim, exD = Math.sign(st) * ex0 * mix(0.05, 0.015, stab);
  // --- line-following aid, yields to what the player clearly wants
  const lineK = T.get(T.lk, sl), hl = c._psi - Math.atan(T.get(T.ld1, s) / Math.max(0.25, 1 - T.get(T.k, s) * c.d)); // angle to the line, allowing for the shorter way round on the inside
  if (steerA && u > 4 && Math.abs(c._psi) < 1.2) {
    const want = c._steerF - clamp(lineK / kLim, -1, 1);
    const amp = steerA === 3 ? 0 : steerA === 2 ? 5.5 : 9, sm = Math.abs(want) < 0.12 ? 0 : want - Math.sign(want) * 0.12;
    c._dOff += (sm * amp - c._dOff * 1.1) * dt;
    const marg = steerA > 1 ? 1.4 : 1.0, ld = T.get(T.ld, s); let tgt = ld + c._dOff;
    // steer round slower cars ahead at the strongest level
    if (steerA === 2 && A.traffic !== false) tgt += sim.avoidShift(c, tgt, dt);
    let lo = Math.min(0, -T.wl[i] + marg), hi = Math.max(0, T.wr[i] - marg);
    // the line itself may use the whole road; moving away from it stops a little earlier, which prevents cut corners
    if (steerA > 1) { lo = Math.min(0, Math.max(lo, Math.min(ld, lo + 0.9))); hi = Math.max(0, Math.min(hi, Math.max(ld, hi - 0.9))); } if (tgt < lo) { tgt = lo; } if (tgt > hi) { tgt = hi; }
    c._tgt = steerA <= 1 ? c.d : tgt;
    c._dOff = clamp(c._dOff, lo - ld - 1.5, hi - ld + 1.5);
    const e = c.d - tgt, om = 2.6, uf = Math.max(u, 9);
    // slowly trim out a steady error, so the car settles on its target instead of beside it
    if (steerA > 1 && Math.abs(e) < 2.5 && Math.abs(c._ayN) < 0.92) c._eI = clamp((c._eI || 0) + e * (e * (c._eI || 0) < 0 ? 6 : 1.6) * dt, -0.9, 0.9); else c._eI = (c._eI || 0) * (1 - 2 * dt);
    const kc = clamp(lineK - (2 * 0.95 * om * Math.sin(hl) * uf + om * om * clamp(e + c._eI, -4, 4)) / (uf * uf), -kLim, kLim);
    // authority rises when the car is predicted to leave the road
    const pd = c.d + Math.sin(c._psi) * u * 0.55, edge = Math.max(pd - (T.wr[i] - 0.9), -pd - (T.wl[i] - 0.9)), out = Math.max(edge, Math.abs(e) - 3.2);
    const w = steerA === 3 ? 1 : steerA === 2 ? clamp(0.72 + 0.28 * (out + 1.5) / 1.1, 0.72, 1) : steerA === 1 ? clamp(0.22 + 0.5 * (out + 0.4) / 1.4, 0.22, 0.72) : clamp(0.1 + 0.35 * (edge + 0.2) / 1.2, 0.1, 0.45); // light never cares which line you take
    c._assistW = w; kD = kD * (1 - w) + kc * w; exD *= 1 - w;
  } else { c._dOff = 0; c._eI = 0; c._assistW = 0; c._tgt = c.d; }
  // --- road-edge help: does nothing until the car's present path leaves the road, then turns it back and eases the speed
  let wideE = 0;
  if (A.edge && steerA < 1 && !cool && u > 6 && Math.abs(c._psi) < 1.2) {
    const kr = T.get(T.k, sl), vd = Math.sin(c._psi) * u, rel = clamp(c._r * u - kr / Math.max(0.25, 1 - kr * c.d) * u * u, -25, 25); // sideways speed and acceleration against the road
    let ex = -9, side = 1; for (let q = 1; q < 4; q++) { const tq = q * 0.3, p = c.d + vd * tq + 0.5 * rel * tq * tq, a = p - T.wr[i], b = -p - T.wl[i]; if (a > ex) { ex = a; side = 1; } if (b > ex) { ex = b; side = -1; } }
    const we = clamp((ex + EDGE_M) / 1.6, 0, 1) * EDGE_W;
    if (we > 0) {
      const om = 2.6, uf = Math.max(u, 9), te = clamp(c.d, -T.wl[i] + 1.6, T.wr[i] - 1.6);
      const ke = clamp(kr / Math.max(0.25, 1 - kr * c.d) - (2 * 0.95 * om * Math.sin(c._psi) * uf + om * om * (c.d - te)) / (uf * uf), -kLim, kLim);
      if ((kD - ke) * side > 0) { kD += (ke - kD) * we; exD *= 1 - we; c._assistW = Math.max(c._assistW, we); } // only ever turns you back towards the road
      if (Math.abs(c._ayN) > 0.7 && c._ayN * side < 0) wideE = clamp((ex + EDGE_M) / 2.5, 0, 1); // already turning as hard as the tyres allow
    }
  }
  // curvature -> front wheel angle: geometry, slip difference between the axles, then a yaw-rate correction
  const ayT = kD * u * u - bankA * Math.min(1, u / 10), fr = Math.min(1, Math.abs(ayT) / Math.max(cap, 1)), aF = Math.tan(Math.asin(Math.min(0.97, fr * 1.06)) / TC) / TB, aR = Math.tan(Math.asin(Math.min(0.93, fr * 0.95)) / TC) / TB;
  let del = WB * kD + Math.sign(ayT) * (aF - aR) + exD; if (u > 5) del += clamp((kD - c._r / u) * WB * (steerA ? 1.6 : mix(0.5, 1.6, stab)), -0.05, 0.05); del = clamp(del, -0.46, 0.46);
  // --- countersteer help: catches the rear before it goes
  const ve = Math.max(3, Math.abs(c._u)), ar = -Math.atan2(c._w - CGR * c._r, ve), over = Math.abs(ar) - mix(0.105, 0.075, stab);
  if (over > 0 && u > 6 && (cool || A.counter !== false)) del -= Math.sign(ar) * Math.min(0.3, over) * mix(0.75, 1.1, stab);
  if (stab && u > 8) { const af = del - Math.atan2(c._w + CGF * c._r, ve); if (Math.abs(af) > APEAK * 1.05) del -= Math.sign(af) * (Math.abs(af) - APEAK * 1.05) * 0.8 * stab; }
  del = clamp(del, -0.46, 0.46); c._delta += clamp(del - c._delta, -4.5 * dt, 4.5 * dt); c.steer = c._delta;
  // --- speed aids
  let vt = T.get(T.vb, T.wrap(s + u * 0.06)) * Math.pow(wetG / T.refGrip, 0.65) * (1 - 0.05 * c._dirty - 0.11 * c.damage);
  const off = Math.abs(c.d - T.get(T.ld, s)), ap = T.apex[i], kd = T.k[ap] * (c.d - T.ld[ap]);
  vt *= (1 - 0.006 * Math.min(4, off)) * (kd > 0 ? Math.sqrt(Math.max(0.55, 1 - 0.7 * kd)) : 1);
  vt *= cool ? 0.62 : brakeA === 2 ? (steerA === 2 ? 0.925 : 0.91) + 0.0275 * pace : brakeA > 1 ? 0.925 + 0.0125 * pace : 0.97;
  if (brakeA && u > 5 && c._rev === 0 && !push) {
    const over2 = u - vt;
    if (brakeA === 2) { if (over2 > 0) { brk = Math.max(brk, clamp(over2 * 0.55, 0.0, 1)); } if (over2 > -0.6) thr = Math.min(thr, clamp(-over2 / 0.6, 0, 1)); }
    else if (brakeA > 1) { if (over2 > 0.7) { brk = Math.max(brk, clamp((over2 - 0.7) * 0.4, 0, 1)); thr = 0; } }
    else if (over2 > 2.5) { brk = Math.max(brk, clamp((over2 - 2.5) * 0.16, 0, 0.75)); thr = 0; }
  }
  if (autoT) {
    let a = 1; if (brakeA) a = clamp((vt - u) / 0.8, 0, 1);
    // without braking help the driver chooses when to slow, but the throttle still eases when the front is saturated
    else if (Math.abs(c._ayN) > 0.93 && u > 15) a = 0.35;
    thr = Math.max(brk > 0.05 ? 0 : a, 0); if (brakeA === 2 && brk <= 0.02 && u < 5) thr = 1;
    if (push) thr = brk > 0.05 ? 0 : ownThr;
  }
  // with strong steering help, ease off while the car is being pushed wide of where it wants to be
  if (steerA === 2 && autoT && brakeA && u > 12 && !push) { const e = c.d - c._tgt, wide = -e * Math.sign(c._ayN); if (wide > 0.7 && Math.abs(c._ayN) > 0.7) thr *= clamp(1 - (wide - 0.7) * 0.8, 0.1, 1); }
  if (wideE > 0 && !push) { thr *= 1 - wideE; if (brakeA) brk = Math.max(brk, 0.35 * wideE); }
  const lane = traffic && !push ? sim.playerFollow(c) : 999; // avoids running into the car ahead
  if (traffic === 2 && lane < u) { thr = 0; brk = Math.max(brk, clamp((u - lane) * 0.4, 0, 1)); }
  else if (traffic && lane < u - 3) { thr = 0; brk = Math.max(brk, clamp((u - lane - 3) * 0.2, 0, 0.75)); }
  // reverse: hold the brake at a standstill
  if (sim.state === 'racing' && !cool) {
    const wantR = clamp(num(inp.brake), 0, 1) > 0.5 && (autoT || num(inp.throttle) < 0.1);
    if (!c._rev) { c._still = wantR && v < 0.6 ? c._still + dt : 0; if (c._still > 0.45) c._rev = 1; }
    else if (!wantR && (autoT || num(inp.throttle) > 0.1)) { c._rev = 0; c._still = 0; }
  } else c._rev = 0;
  c._thr += clamp(thr - c._thr, -9 * dt, mix(4.5, 6.5, tc) * dt); c._brk += clamp(brk - c._brk, -12 * dt, 9 * dt);
  if (c._brk > 0.02 && brk > 0) c._thr = Math.min(c._thr, 0.15);
  c.throttle = c._thr; c.brake = c._brk; if (c._rev) { c.throttle = 0.3; c.brake = 0; }
  // --- active aero
  const zone = T.zone[i] === 1, lapOne = sim._sinceGo < 6;
  if (A.autoAero || cool) { const need = Math.max(Math.abs(T.lk[i]), Math.abs(T.get(T.lk, T.wrap(s + u * 0.5)))) * u * u / Math.max(cap, 1); c._aeroOn = zone && T.op[i] === 1 && c.throttle > 0.7 && need < (c._aeroOn ? 0.4 : 0.25) && Math.abs(c._ayN) < (c._aeroOn ? 0.55 : 0.3) && !(sim.wetness > 0.5); }
  else { if (inp.aero && zone && !(sim.wetness > 0.5)) c._aeroOn = true; if (!inp.aero || !zone) c._aeroOn = false; }
  if (c.brake > 0.05 || c.throttle < 0.2 || lapOne) c._aeroOn = false;
  c.aeroAvailable = zone && !lapOne && !(sim.wetness > 0.5);
  c.aero = clamp(c.aero + (c._aeroOn ? 3.2 : -7) * dt, 0, 1);
  if (!cool && A.autoOvertake && Math.abs(lineK) * u * u < 0.3 * cap && c.throttle > 0.9) overtake = true;
  c.overtakeOn = overtake && c.overtakeReady && c.energy > 0.02 && c.throttle > 0.5;
}

export function dynamics(sim, c, dt) {
  const T = sim.T, A = sim.assists, cool = c.finished || c.retired, tc = cool || c._easy ? 1 : lvl(A.tc), abs = cool || c._easy || !!A.abs, stab = cool ? 1 : lvl(A.stability), h = dt / INNER;
  T.locate(c._x, c._z, c.s, F); const i = F.i, gr = F.gr, bk = F.bk, psi0 = wrap(c._h - Math.atan2(F.tx, -F.tz));
  c._psi = psi0; c._kv = T.kv[i];
  // surfaces under left and right wheels
  const cs = Math.cos(psi0) * 0.8, sl = sideSurface(T, i, F.d - cs), sr = sideSurface(T, i, F.d + cs), gl = S_GRIP[sl], grr = S_GRIP[sr];
  const wet = sim.wetness, offWet = 1 - 0.25 * wet, sg = 0.5 * ((sl < 2 ? gl * offWet : gl) + (sr < 2 ? grr * offWet : grr)); c._surfG = sg;
  const rough = 0.5 * (S_DRAG[sl] + S_DRAG[sr]) * G, worst = Math.min(sl, sr) < 2 ? Math.min(sl, sr) : (sl === 5 || sr === 5) ? 5 : Math.min(sl, sr) < 4 ? 2 : 4; c._surf = worst;
  c._grip = tyreGrip(c, wet) * c._perf;
  const wake = 1 - 0.10 * c._dirty, dmg = 1 - 0.16 * c.damage, kdf = c._kdf = KDF * T.line.wing * (1 - c.aero * (1 - OPEN_DF)) * wake * dmg, kdr = KDR * (1 - c.aero * (1 - OPEN_DR)) * (1 - 0.28 * c.slipstream) * (1 + 0.12 * c.damage);
  const P = drivePower(c, Math.max(0, c._u)), g = c._grip * sg, sb = Math.sin(bk), cb = Math.cos(bk), rev = c._rev;
  let vx = c._vx, vz = c._vz, H = c._h, r = c._r, x = c._x, z = c._z, u = 0, w = 0, axS = c._a, ayS = c._ay, pullR = (sr < 2 ? 1 : 0) - (sl < 2 ? 1 : 0);
  const hold = c._thr < 0.02 && !rev, brakeHold = c.brake > 0.05;
  const rearB = c._easy ? 0.9 - 0.65 * (1 - stab) * clamp(Math.abs(c._ayN) * 1.25 - 0.25, 0, 1) : 0.9; // on/off brake: without stability control, the rear brakes let go as the car turns, as a careful foot would
  for (let q = 0; q < INNER; q++) {
    const sh = Math.sin(H), ch = Math.cos(H), fx = sh, fz = -ch, rx = ch, rz = sh; // forward, right
    u = vx * fx + vz * fz; w = vx * rx + vz * rz; const sp2 = u * u + w * w, sp = Math.sqrt(sp2), ue = Math.max(3, Math.abs(u));
    // loads
    const N = MASS * Math.max(0.35 * G, G * cb + sp2 * (kdf / MASS + c._kv) + (u * r) * sb), dfx = MASS * axS * HCG / WB, front = sp2 * kdf * 0.46 + (N - sp2 * kdf) * (CGR / WB);
    let Nf = Math.max(300, front - dfx), Nr = Math.max(300, N - front + dfx); const W0 = MASS * G;
    const lt = Math.min(0.9, Math.abs(ayS) * MASS * HCG / TRACKW / N * 2), ls = LOAD_SENS * (N * (1 + 0.25 * lt * lt) / W0 - 1), mu = MU0 * (1 - ls) * g;
    const Df = mu * Nf * 0.99, Dr = mu * Nr * 1.06;
    // longitudinal demand
    let Fdr = c._thr * Math.min(F_DRIVE_MAX, P / Math.max(3, u)) , Fb = c.brake * Math.min(BRAKE_G * G * MASS, mu * N * (abs ? 0.97 : 1.22)), dir = u > 0.05 ? 1 : u < -0.05 ? -1 : 0;
    if (rev) { Fdr = u > -7 ? -5000 : 0; Fb = 0; }
    const af = c._delta - Math.atan2(w + CGF * r, ue) * (u >= -1 ? 1 : -1), ar = -Math.atan2(w - CGR * r, ue) * (u >= -1 ? 1 : -1);
    let lf = tyre(af), lr = tyre(ar);
    // rear drive
    if (!tc && Fdr > Dr * 1.03) Fdr = Dr * 1.03;
    let slipR = c._rs1, slipF = c._fs1; const capX = 0.98 * Dr * Math.sqrt(Math.max(0.06, 1 - 0.92 * lr * lr)); let Fxr = Fdr;
    if (Fdr > capX * 0.96) { if (tc === 1) { Fxr = capX * 0.96; slipR += (0.12 - slipR) * 8 * h; } else if (tc) { slipR += (Math.min(0.4, (Fdr / capX - 0.96) * 0.8) - slipR) * 6 * h; Fxr = capX * (1 - 0.12 * slipR); } else { slipR += (Math.min(1, (Fdr / capX - 0.96) * 1.3) - slipR) * 5 * h; Fxr = capX * (1 - 0.18 * slipR); } } else slipR += -slipR * 9 * h;
    // brakes, with balance following the load when ABS is on
    const bias = Nf / (Nf + Nr) + (abs ? 0 : 0.06); let Fbf = Fb * bias, Fbr = Fb - Fbf; const capF = Df * Math.sqrt(Math.max(0.06, 1 - 0.92 * lf * lf)), capR = Dr * Math.sqrt(Math.max(0.06, 1 - 0.92 * lr * lr));
    if (abs) { Fbf = Math.min(Fbf, 0.97 * capF); Fbr = Math.min(Fbr, rearB * capR); slipF += -slipF * 9 * h; }
    else {
      if (Fbf > capF) { slipF += (Math.min(1, (Fbf / capF - 1) * 2.2) - slipF) * 4 * h; Fbf = capF * (1 - 0.16 * slipF); } else slipF += -slipF * 9 * h;
      Fbr = Math.min(Fbr, capR * 0.95);
    }
    c._rs1 = slipR; c._fs1 = slipF;
    const xf = Fbf / Df, xr = (Fxr + Fbr) / Dr; lf *= Math.sqrt(Math.max(0.05, 1 - xf * xf)) * (1 - 0.5 * slipF); lr *= Math.sqrt(Math.max(0.05, 1 - xr * xr)) * (1 - 0.32 * slipR);
    const Ff = Df * lf, Fr = Dr * lr, cd = Math.cos(c._delta), sd = Math.sin(c._delta);
    const along = Math.cos(psi0) * gr, resist = (kdr * sp2 + MASS * (ROLL * G + rough * Math.min(1, sp / 8 + 0.2)));
    let ax = (Fxr - dir * (Fbf * cd + Fbr) - Ff * sd * (u > 0 ? 1 : -1)) / MASS - (sp > 0.05 ? resist * u / sp / MASS : 0) - G * along;
    let ay = (Ff * cd + Fr) / MASS - (sp > 0.05 ? resist * w / sp / MASS : 0) + G * sb * Math.cos(psi0) + G * gr * Math.sin(psi0) * 0;
    let mz = (CGF * Ff * cd - CGR * Fr) / IZ - r * 1.5;
    if (stab && u > 6) { const rT = clamp(u * Math.tan(c._delta) / (WB + 0.0012 * u * u), -mu * N / MASS / u, mu * N / MASS / u); if (r * r > rT * rT * 1.02 || r * rT < 0) mz -= (r - rT) * 7 * stab; }
    mz += pullR * Math.min(1, sp / 30) * 0.35;
    r += mz * h; const du = ax * h; let nu = u + du; if (dir !== 0 && (brakeHold || hold) && nu * u < 0) nu = 0; const dv = nu - u, dw = ay * h;
    vx += dv * fx + dw * rx; vz += dv * fz + dw * rz;
    // low speed: blend to pure rolling so the car is steady when crawling or stopped
    if (sp < 7) {
      const kb = sp < 2.5 ? 1 : (7 - sp) / 4.5, b = kb * Math.min(1, 30 * h); u = vx * fx + vz * fz; w = vx * rx + vz * rz; const rk = u * Math.tan(c._delta) / WB, wk = CGR * rk;
      r += (rk - r) * b; const e = (wk - w) * b; vx += e * rx; vz += e * rz;
      if ((hold || brakeHold) && Math.abs(u) < 0.35) { vx = 0; vz = 0; r = 0; }
    }
    H += r * h; x += vx * h; z += vz * h;
    axS += (ax - axS) * Math.min(1, 14 * h); ayS += ((Ff * cd + Fr) / MASS - ayS) * Math.min(1, 14 * h); c._ayN = ayS / Math.max(1, mu * N / MASS); c._lat = Math.max(Math.abs(af), Math.abs(ar));
  }
  if (!(x === x && z === z && vx === vx && vz === vz && H === H && r === r)) { T.frame(c.s, T.get(T.ld, c.s), F); x = F.x; z = F.z; H = Math.atan2(F.tx, -F.tz); vx = vz = r = axS = ayS = 0; c._delta = c._steerF = 0; }
  r = clamp(r, -5, 5); c._vx = vx; c._vz = vz; c._h = H; c._r = r; c._x = x; c._z = z; c._a = axS; c._ay = ayS;
  const ex = Math.max(0, c._lat - APEAK) * 5 * Math.min(1, Math.abs(c._u) / 15); c.wheelSlip = clamp(Math.max(ex, c._rs1, c._fs1), 0, 1);
}
function wrap(a) { return a > Math.PI ? a - 2 * Math.PI * Math.ceil((a - Math.PI) / (2 * Math.PI)) : a < -Math.PI ? a + 2 * Math.PI * Math.ceil((-a - Math.PI) / (2 * Math.PI)) : a; }

// Barriers, then refresh of the track-relative state. Returns impact speed (0 if none).
export function wallsAndTrack(sim, c) {
  const T = sim.T; T.locate(c._x, c._z, c.s, F); let hit = 0; const th = Math.atan2(F.tx, -F.tz); let psi = wrap(c._h - th);
  const ext = 0.5 * CAR_L * Math.abs(Math.sin(psi)) + 0.5 * CAR_W * Math.abs(Math.cos(psi)), i = F.i; const rx = -F.tz, rz = F.tx;
  const hiW = T.get(T.dr, F.s) - ext, loW = -T.get(T.dl, F.s) + ext, side = F.d > hiW ? 1 : F.d < loW ? -1 : 0;
  if (side && !c.inPit) {
    const pen = side > 0 ? F.d - hiW : loW - F.d; c._x -= rx * side * pen; c._z -= rz * side * pen; F.d -= side * pen;
    let vn = (c._vx * rx + c._vz * rz) * side, vt = c._vx * F.tx + c._vz * F.tz;
    if (vn > 0) {
      hit = vn; const dn = vn * 1.12, sp = Math.hypot(vn, vt) || 1; // scrub grows with the angle of impact
      vt -= Math.sign(vt) * Math.min(Math.abs(vt), dn * (0.30 + 0.6 * vn / sp)); vn -= dn;
      c._vx = vt * F.tx + vn * side * rx; c._vz = vt * F.tz + vn * side * rz;
      // the nose is pushed round towards the wall's direction
      const al = Math.abs(psi) < 1.571 ? psi : psi - Math.sign(psi) * Math.PI, into = Math.sin(psi) * side * Math.sign(Math.cos(psi));
      c._r *= 0.4; if (into > 0) c._r -= Math.sign(al) * Math.min(1.6, 0.25 + hit * 0.16) * Math.min(1, Math.abs(al) * 6);
    }
    if (Math.abs(psi) < 0.5 && psi * side > 0) c._h -= psi * 0.05;
  }
  c.s = F.s; c.d = F.d; c._psi = wrap(c._h - th); c._k = F.k;
  const sh = Math.sin(c._h), ch = Math.cos(c._h); c._u = c._vx * sh - c._vz * ch; c._w = c._vx * ch + c._vz * sh; c.speed = Math.sqrt(c._vx * c._vx + c._vz * c._vz);
  c._v = c._vx * F.tx + c._vz * F.tz; c._vd = c._vx * rx + c._vz * rz; c._i = F.i;
  return hit;
}
