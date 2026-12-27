// Session engine for Apexline. No DOM, no three.js. Fixed 120 Hz substeps, deterministic for a given seed and input stream.
import { TrackPath } from '../core/path.js';
import { TEAMS } from '../core/teams.js';
import { SimTrack, SURF } from './simtrack.js';
import { Car, tyreStep, energyStep, gearStep } from './car.js';
import { control, dynamics, wallsAndTrack } from './player.js';
import { think, rivalStep, pitStep, contacts, pitLaneD, paceFactor, carGrip, carPower } from './rivals.js';
import { rng, clamp, compoundGrip, bestCompound, TYRES, RPM_IDLE, RPM_MAX, CAR_L } from './phys.js';
import { soloLap } from './line.js';
export { simulateSession } from './quick.js';
export { buildRacingLine } from './line.js';

export const DT = 1 / 120;
const MS = 160, GHZ = 20, GMAX = 420 * GHZ;
const NOINPUT = { steer: 0, throttle: 0, brake: 0, aero: false, overtake: false };
export const DEFAULT_ASSISTS = { autoThrottle: true, brake: 2, steer: 2, tc: true, abs: true, stability: true, racingLine: 2, autoAero: true };
const WETNESS = { dry: 0, clear: 0, sunny: 0, damp: 0.35, light: 0.4, drizzle: 0.35, wet: 0.75, rain: 0.75, heavy: 1, storm: 1 };
const O = { x: 0, y: 0, z: 0, tx: 0, tz: 0, k: 0, gr: 0, bk: 0, i: 0, s: 0, d: 0 };

export function pitSpec(track, L) {
  const p = track.pit || {}, side = p.side === 'L' ? 'L' : 'R', s0 = p.s0 ?? L - 380, s1 = p.s1 ?? 260, b0 = p.boxS0 ?? L - 140, b1 = p.boxS1 ?? 110, w = s => ((s % L) + L) % L;
  // speed limit applies along the garages only, not on the entry and exit roads
  const len = w(s1 - s0), a0 = Math.max(60, Math.min(len - 60, w(b0 - s0) - 45)), a1 = Math.min(len - 30, a0 + 90 + w(b1 - b0));
  return { side, sgn: side === 'R' ? 1 : -1, s0: w(s0), s1: w(s1), boxS0: w(b0), boxLen: w(b1 - b0), len, lim0: w(s0 + a0), limLen: Math.max(20, a1 - a0), offset: p.offset ?? 10 };
}

export class RaceSim {
  constructor(o) {
    this.track = o.track; this.path = o.path || new TrackPath(o.track); this.L = this.path.length; this.mode = o.mode || 'race'; this.seed = (o.seed ?? 1) >>> 0; this.rand = rng(this.seed * 7919 + 17);
    const free = this.mode === 'tt' || this.mode === 'practice';
    this.laps = o.laps > 0 ? o.laps : free ? Infinity : this.mode === 'quali' ? 3 : 5;
    this.difficulty = clamp(o.difficulty ?? 0.5, 0, 1); this.assists = Object.assign({}, DEFAULT_ASSISTS, o.assists || {}); this.damageOn = !!o.damage && o.damage !== 'off'; this.damageK = o.damage === 'full' ? 1 : 0.5; // 'off' | 'light'/true | 'full' (only 'full' can end a race)
    this.tyreWear = o.tyreWear === true || o.tyreWear == null ? 1 : +o.tyreWear || 0; if (this.mode === 'tt') this.tyreWear = 0;
    this._weather(o.weather); this.T = new SimTrack(this.path, this.track, compoundGrip(bestCompound(this.wetness), this.wetness)); this.line = this.T.line; this._gripW = this.wetness;
    this.time = 0; this.clock = 0; this.acc = 0; this.state = 'grid'; this.lightsOn = 0; this.events = []; this.cars = []; this.order = []; this.ring = []; this.ringN = 0; this.stats = { contacts: 0, touch: 0, stuck: 0, resets: 0, wallHits: 0 };
    this.fastestLap = { id: null, time: 0 }; this.flagTime = 0; this._sinceGo = 0; this._detT = -99; this._detId = null; this._frame = 0; this._stTime = 0; this._hold = 0.4 + 2.2 * this.rand(); this._go = 1.6; this.playerCar = null; this.sectors = this.track.sectors || [this.L / 3, this.L * 2 / 3];
    this.pit = pitSpec(this.track, this.L); this.startLineS = clamp(+this.track.startLineS || 0, 0, 400); // progress is signed distance from the FINISH line, so a slot ahead of it starts lap 1 part-way round and one behind it is not credited a lap when it first crosses
    this.wearK = this.tyreWear / (Math.max(this.laps === Infinity ? 40 : this.laps, 22) * this.L * 0.8);
    this._setup(o); this._sortOrder(); this._publish(0);
  }

  _weather(w) {
    this.weather = w ?? 'dry'; this._wx = null; const r = this.rand;
    if (typeof w === 'number') this.wetness = clamp(w, 0, 1); else if (w && typeof w === 'object') this.wetness = clamp(w.wetness ?? w.rain ?? 0, 0, 1);
    else if (w === 'changeable' || w === 'mixed') { const toWet = r() < 0.6; this.wetness = toWet ? 0 : 0.7; this._wx = { at: 0.2 + 0.4 * r(), to: toWet ? 0.55 + 0.35 * r() : 0, rate: 1 / 150 }; }
    else this.wetness = WETNESS[w] ?? 0;
    this.raining = this.wetness > 0.3;
  }

  _setup(o) {
    const E = o.entries, T = this.T, race = this.mode === 'race', L = this.L; let teams = [];
    const lowFuel = race ? 1 : 1.03, traffic = race ? 99 : (o.traffic | 0); this._tr = traffic;
    for (let k = 0; k < E.length; k++) {
      const e = E[k], c = new Car(e, k, this.seed), r = this.rand; this.cars.push(c); c.isPlayer = e.id === o.playerId || (o.playerId == null && !!e.isPlayer);
      if (c.isPlayer) this.playerCar = c;
      c.gridPos = e.grid > 0 ? e.grid : k + 1; if (!teams.includes(e.team)) teams.push(e.team);
      c._perf = carGrip(e) * lowFuel; c._pw = carPower(e, c.isPlayer ? 1 : this.difficulty) * (race ? 1 : 1.01); c._fc = paceFactor(e, this.difficulty) * Math.sqrt(lowFuel); c._form = 1 + 0.006 * (r() - 0.5);
      const w = this.wetness; let cmp = bestCompound(w); if (cmp === 'medium') cmp = !race ? 'soft' : this.laps < 9 ? (r() < 0.6 ? 'soft' : 'medium') : r() < 0.35 ? 'soft' : r() < 0.9 ? 'medium' : 'hard';
      if (c.isPlayer && TYRES[o.compound]) cmp = o.compound; else if (TYRES[e.compound]) cmp = e.compound; c.tyre.compound = cmp; c.compoundsUsed.push(cmp); c._pitWear = 0.68 + 0.2 * r();
      const pd = race && !c.isPlayer ? 0.012 + 0.03 * Math.min(1, this.laps / 30) : 0; if (o.dnfs !== false && r() < pd) c._dnfAt = L * (0.2 + 0.75 * r()) * this.laps;
    }
    for (const c of this.cars) { let ti = TEAMS.findIndex(t => t.id === c.entry.team); if (ti < 0) ti = teams.indexOf(c.entry.team) % 11; c._boxS = T.wrap(this.pit.boxS0 + this.pit.boxLen * (ti + 0.5) / 11); c._boxD = T.pitBox ? T.pitBox(ti).d : pitLaneD(this, c._boxS) + this.pit.sgn * 3.6; }
    if (race) {
      const by = this.cars.slice().sort((a, b) => a.gridPos - b.gridPos), pole = this.track.gridSide === 'R' ? 1 : -1; by.forEach((c, k) => {
        c.gridPos = k + 1; const gp = this.startLineS - 10 - 8 * k, s = T.wrap(gp), i = T.i(s), w = (k % 2 ? -pole : pole), d = w * Math.min(3.4, 0.5 * (w > 0 ? T.wr[i] : T.wl[i])); this._place(c, s, d, 0); c._prog = c._gridP = gp; c._gridD = d; c._lane = d; c._laneOn = true; c._laneB = 1; c._path = !c.isPlayer;
        c._react = 0.17 + 0.16 * this.rand(); c._launchK = 0.86 + 0.12 * this.rand();
      });
    } else {
      this.state = 'racing'; this._sinceGo = 99; let t = 0;
      for (const c of this.cars) {
        c._path = !c.isPlayer;
        if (c.isPlayer) { const s = T.wrap(L - 380); this._place(c, s, T.get(T.ld, s), T.get(T.v, s) * 0.75); c._prog = s - L; c.lap = 0; }
        else if (t < traffic) { t++; const s = L * t / (traffic + 1); this._place(c, s, T.get(T.ld, s), T.get(T.v, s) * 0.8); c._prog = s - L; }
        else { c.hidden = true; c._prog = -L; this._place(c, 0, 0, 0); c.s = 0; }
        if (!c.isPlayer && c.hidden && this.mode !== 'tt') { // rivals' best laps, from the same physics solver
          const r = this.rand, g = carGrip(c.entry) * 1.03 * TYRES.soft.grip, base = soloLap(this.line, c._fc / Math.sqrt(1.03), c._pw, this.wetness < 0.18 ? g : g / TYRES.soft.grip);
          c._q = base * (1.001 + 0.004 * r() + (1 - (c.entry.skill ?? 0.9)) * 0.012 * r() + (r() < 0.06 ? 0.012 : 0) + (this.mode === 'practice' ? 0.006 + 0.012 * r() : 0)); c._qAt = this.line.lapTime * (0.9 + 1.9 * r());
        }
      }
    }
    this._tm = new Float64Array(this.cars.length * MS).fill(-1); this._tp = new Int32Array(this.cars.length * MS).fill(-1);
    this.ghost = { visible: false, x: 0, y: 0, z: 0, heading: 0, delta: 0 }; this._gh = null; this._rec = new Float32Array(this.playerCar ? GMAX * 4 : 0); this._best = null; this._recN = 0; this._ringBuild();
    this._sinceGoAll = 0;
  }
  _place(c, s, d, v) {
    const T = this.T; s = T.wrap(s); T.frame(s, d, O); c.s = c._sp = s; c.d = d; c._x = O.x; c._z = O.z; c._h = Math.atan2(O.tx, -O.tz); c._vx = v * O.tx; c._vz = v * O.tz; c._v = c._u = c.speed = v; c._vd = c._w = c._r = c._yaw = c._yawV = c._a = c._ay = c._sl = c._delta = c._steerF = c._dOff = c._psi = c._rs1 = c._fs1 = 0; c._i = O.i; c._k = O.k;
    let g = 1; while (g < 8 && v > [0, 22, 32, 42, 52, 62, 72, 82][g]) g++; c.gear = g;
  }
  _ringBuild() { this.ring.length = 0; for (const c of this.cars) if (!c.hidden) this.ring.push(c); this.ringN = this.ring.length; this._ringSort(); }
  _ringSort() { const R = this.ring, n = R.length; for (let a = 1; a < n; a++) { const c = R[a]; let b = a - 1; while (b >= 0 && R[b].s > c.s) { R[b + 1] = R[b]; b--; } R[b + 1] = c; } for (let a = 0; a < n; a++) R[a]._ring = a; this.ringN = n; }
  emit(e) { if (this.events.length < 400) this.events.push(e); }

  // ---- main entry: call once per rendered frame
  step(dt, input) {
    if (!(dt > 0)) return; this.acc += Math.min(dt, 0.1); const inp = input || NOINPUT; let k = 0;
    while (this.acc >= DT - 1e-9 && k++ < 14) { this._sub(inp); this.acc -= DT; }
    if (this.acc < 0) this.acc = 0; this._publish(this.acc);
  }

  _sub(inp) {
    const dt = DT, cars = this.cars, p = this.playerCar, T = this.T; this.clock += dt; this._frame++;
    if (this.state === 'grid' || this.state === 'lights') { this._startProc(inp, dt); if (this.state !== 'racing') return; }
    this.time += dt; this._sinceGo += dt; if (this._frame % 30 === 0) this._slow();
    this._ringSort(); const tick = this._frame % 12, R = this.ring, n = this.ringN;
    for (let a = 0; a < n; a++) this._air(R[a]);
    for (let a = 0; a < n; a++) {
      const c = R[a]; if (c.ghosting > 0) c.ghosting -= dt;
      if (c._pit) { pitStep(this, c, dt); if (c.isPlayer) { c.steer = c._delta; } }
      else if (c.isPlayer) { if (this._sinceGo < 0.22 && this.assists.autoThrottle && this.mode === 'race') continue; control(this, c, inp, dt); dynamics(this, c, dt); const hit = wallsAndTrack(this, c); if (hit > 0.6) this._wall(c, hit); }
      else { if (c._think !== tick && c.idx % 12 === tick) think(this, c); this._boost(c); rivalStep(this, c, dt); }
    }
    contacts(this);
    for (let a = 0; a < n; a++) this._after(R[a], dt);
    if (p && !p.hidden) this._playerRules(p, inp, dt);
    if (this._frame % 6 === 0) this._sortOrder();
    if (this._dirtyRing) { this._dirtyRing = false; this._ringBuild(); }
  }

  _startProc(inp, dt) {
    const p = this.playerCar; this._stTime += dt;
    if (this.state === 'grid') { if (this._stTime > this._go) { this.state = 'lights'; this._stTime = 0; this._setLights(1); } }
    else {
      const n = Math.min(5, 1 + Math.floor(this._stTime)); if (n > this.lightsOn) this._setLights(n);
      if (this._stTime > 5 + this._hold) { this.lightsOn = 0; this.state = 'racing'; this._sinceGo = 0; this.emit({ type: 'go' }); for (const c of this.cars) if (!c.isPlayer) c._launch = c._react; return; }
    }
    if (!p) return; const th = clamp(+inp.throttle || 0, 0, 1), free = this.state === 'lights' && !this.assists.tc && !this.assists.autoThrottle && !p._path;
    if (free && (th > 0.15 || p.speed > 0.01)) { // no launch control: touching the throttle really moves the car
      control(this, p, inp, dt); dynamics(this, p, dt); wallsAndTrack(this, p); this._after(p, dt);
      if (!p._jump && p._prog > p._gridP + 0.25) { p._jump = true; p.penalty += 5; this.emit({ type: 'penalty', id: p.id, reason: 'jumpstart', seconds: 5 }); }
    } else { p.throttle = th; p.steer = clamp(+inp.steer || 0, -1, 1) * 0.3; const t = RPM_IDLE + (RPM_MAX - 2500 - RPM_IDLE) * (this.assists.autoThrottle ? (this.state === 'lights' ? 0.75 : 0.15) : th); p.rpm += (t - p.rpm) * Math.min(1, dt * 9); }
    for (const c of this.cars) if (!c.isPlayer) c.rpm += ((this.state === 'lights' ? 9600 : 5200) + 600 * Math.sin(this.clock * 9 + c.idx * 2) - c.rpm) * Math.min(1, dt * 6);
  }
  _setLights(n) { this.lightsOn = n; this.emit({ type: 'lights', n }); }

  _slow() { // four times a second
    if (this.mode === 'race' && this.flagTime && this.state === 'racing' && this.playerCar && (this.time - this.flagTime > 150 || (this.time - this.flagTime > 60 && this.cars.every(c => c.isPlayer || c.finished || c.retired)))) { this.state = 'finished'; this.emit({ type: 'finish', id: this.playerCar.id, time: 0, timeout: true }); }
    const w = this._wx, lead = this.order[0]; if (w && lead && lead._prog > w.at * this.L * Math.min(this.laps, 60)) { const t = w.to; this.wetness += clamp(t - this.wetness, -w.rate * 0.25, w.rate * 0.25); this.raining = t > 0.3 && this.wetness < t + 0.01; }
    if (Math.abs(this.wetness - this._gripW) > 0.04) { this._gripW = this.wetness; this.T.setGrip(compoundGrip(bestCompound(this.wetness), this.wetness)); this.line = this.T.line; }
    if (this.mode === 'race') for (const c of this.cars) if (!c.isPlayer && !c._pit && !c.pitRequest && !c.finished && !c.retired && this.laps >= 6) {
      const left = this.laps - c._prog / this.L, best = bestCompound(this.wetness), cur = compoundGrip(c.tyre.compound, this.wetness);
      if (left > 1.4 && compoundGrip(best, this.wetness) / cur > 1.07 && c.rnd() < 0.05) c.pitRequest = best === 'medium' ? 'soft' : best;
      else if (left > 2.2 && c.tyre.wear > c._pitWear) c.pitRequest = this.wetness > 0.18 ? best : left / Math.max(this.laps, 22) > 0.5 ? 'hard' : left / Math.max(this.laps, 22) > 0.33 ? 'medium' : 'soft';
    }
    if (this.mode !== 'race') for (const c of this.cars) if (c._q && !c.bestLap && this.time > c._qAt) { c.bestLap = c.lastLap = c._q; c.lap = 2; this.emit({ type: 'lap', id: c.id, time: c._q, best: true, lap: 1, valid: true }); }
  }

  _air(c) { // slipstream and dirty air from the nearest car ahead in line
    const T = this.T, R = this.ring, n = this.ringN; let sl = 0;
    if (!c._pit) for (let k = 1; k < n && k < 6; k++) { const o = R[(c._ring + k) % n], ds = T.diff(o.s, c.s); if (ds > 55 || ds < 0) break; if (o._pit || ds < 4) continue; const dd = Math.abs(o.d - c.d); if (dd < 2.4 && o._v > 15) { sl = (1 - (ds - 4) / 51) * (1 - dd / 2.4) * Math.min(1, o._v / 45); break; } }
    c.slipstream += (sl - c.slipstream) * 0.05; c._dirty = Math.min(1, c.slipstream * 1.4);
  }
  _boost(c) { // rivals follow the same overtake rule as the player
    const T = this.T, R = this.ring, n = this.ringN; if (!c.overtakeReady || c.energy < 0.25 || c.throttle < 0.95 || c._v < 45) { if (c.overtakeOn && (c.energy < 0.06 || c.throttle < 0.9 || !c.overtakeReady)) c.overtakeOn = false; return; }
    const o = R[(c._ring + 1) % n], b = R[(c._ring + n - 1) % n]; c.overtakeOn = (o !== c && T.diff(o.s, c.s) < 45 && T.diff(o.s, c.s) > 0) || (b !== c && T.diff(c.s, b.s) < 14 && T.diff(c.s, b.s) > 0);
  }

  _after(c, dt) {
    const T = this.T, L = this.L; let ds = T.diff(c.s, c._sp); if (ds > 40 || ds < -40) ds = 0; const p0 = c._prog, p1 = c._prog = p0 + ds; c._sp = c.s;
    if (!c._path || c._pit) energyStep(c, c.speed, dt); else energyStep(c, c._v, dt); gearStep(c, c.speed, dt);
    tyreStep(c, this.wetness, c._path ? c._ex : Math.min(1.1, Math.abs(c._ayN) + 0.3 * c.brake), c.wheelSlip, dt, this.wearK);
    if (!c.isPlayer) this._watch(c, dt);
    // mini-sector clock for gaps
    if (p1 >= 0 && ds > 0) { const m = Math.floor(p1 / L * MS); if (m !== c._ms) { c._ms = m; const q = c.idx * MS + m % MS; this._tm[q] = this.time; this._tp[q] = m; } }
    if (ds > 0 && !c.finished) {
      const det = this.track.overtakeDetect; if (det != null && this.mode === 'race') { const a = T.diff(c.s, det); if (a >= 0 && a < ds) { const r = p1 > L * 0.9 && this.wetness < 0.5 && this.time - this._detT < 1.0 && this._detId !== c.id && !c._pit; c.overtakeReady = r; if (r && c.isPlayer) this.emit({ type: 'overtakeReady', id: c.id }); this._detT = this.time; this._detId = c.id; } }
      const v = Math.max(1, c._v), lp = p1 - c._laps * L;
      if (p1 >= 0) {
        if (c._laps * L === 0 && p0 < 0 && this.mode !== 'race') { c._lapStart = this.time - p1 / v; c._secStart = c._lapStart; c.sector = 0; c._recOn = true; this._recN = 0; c.lapInvalid = false; c.lap = 1; }
        if (c.sector < 2 && lp >= this.sectors[c.sector]) { const t = this.time - (lp - this.sectors[c.sector]) / v; c.sectorTimes[c.sector] = t - c._secStart; this.emit({ type: 'sector', id: c.id, sector: c.sector + 1, time: t - c._secStart }); c._secStart = t; c.sector++; }
        if (lp >= L) this._line(c, this.time - (lp - L) / v);
      }
    }
  }
  _line(c, t) { // crossed the finish line
    const lt = t - c._lapStart, race = this.mode === 'race'; c._laps++; c.sectorTimes[2] = t - c._secStart; for (let k = 0; k < 3; k++) { c.lastSectors[k] = c.sectorTimes[k]; c.sectorTimes[k] = 0; } c.lastLap = lt; const ok = race || !c.lapInvalid, best = ok && (!c.bestLap || lt < c.bestLap); if (best) c.bestLap = lt;
    if (best && (!this.fastestLap.time || lt < this.fastestLap.time)) { this.fastestLap.time = lt; this.fastestLap.id = c.id; }
    this.emit({ type: 'lap', id: c.id, time: lt, best, lap: c._laps, valid: ok, sectors: c.lastSectors.slice() });
    if (c.isPlayer && this._recN > 0) { if (best) { this._best = { trackId: this.track.id, lapTime: lt, n: this._recN, data: this._rec.slice(0, this._recN * 4) }; if (this.mode === 'tt' && (!this._gh || lt < this._gh.lapTime)) this._gh = this._best; } this._recN = 0; }
    c._lapStart = c._secStart = t; c.sector = 0; c.lapInvalid = false;
    if (c._laps >= this.laps || (race && this.flagTime)) { c.finished = true; c.finishTime = t; c.overtakeOn = false; if (race && !this.flagTime) this.flagTime = t; this.emit({ type: 'finish', id: c.id, time: t }); if (c.isPlayer || !this.playerCar) { this._sortOrder(); if (c.isPlayer || this.cars.every(q => q.finished || q.retired)) this.state = 'finished'; } else if (this.playerCar.retired) this.state = 'finished'; }
    else c.lap = c._laps + 1;
  }

  _watch(c, dt) { // rivals: breakdowns, pit entry, and a guard against ever getting stuck
    if (c._pit || c.retired) return;
    if (c._prog > c._dnfAt && !c._dnf && !c.finished) { c._dnf = true; c.dnfReason = c.rnd() < 0.5 ? 'power unit' : c.rnd() < 0.6 ? 'gearbox' : 'hydraulics'; }
    if (c._dnf) { if (c._v < 0.3) { c._still += dt; if (c._still > 0.2 && !c.retired) this._retire(c, c.dnfReason); } return; }
    if (c._v < 1.5 && c._spin <= 0 && this._sinceGo > 4) { c._stuck += dt; if (c._stuck > 4) { c._stuck = 0; c._noBlock = 3; c.ghosting = 2.5; c._laneOn = false; this.stats.stuck++; } } else c._stuck = 0;
    if (c.pitRequest && !c.finished) this._pitGate(c);
  }
  _retire(c, reason) { c.retired = true; c.dnfReason = reason; c._retT = this.time; c.speed = c._v = c._vx = c._vz = 0; this.emit({ type: 'dnf', id: c.id, reason }); if (c.isPlayer) this.state = 'finished'; else { c.hidden = true; this._dirtyRing = true; } }
  _pitGate(c) { const a = this.T.diff(c.s, this.pit.s0); if (a >= 0 && a < 3 && c._prog > 100 && Math.abs(c._psi) < 1) this._enterPit(c); }
  _enterPit(c) {
    c._pit = 1; c.inPit = true; c._path = true; c._pitDone = false; c.pitTime = 0; c._pitC = c.pitRequest; c.pitRequest = null; c._v = Math.max(0, c._v); c._laneOn = false; c._laneB = 0; c._mist = 0; c._rev = 0; c._yaw = c._psi; c._yawV = 1e-9;
    c._pitDur = 2.1 + 0.7 * c.rnd() + (c.rnd() < 0.06 ? 2.5 : 0) + (c.damage > 0.1 ? 6 * c.damage + 1 : 0); this.emit({ type: 'pit', id: c.id, phase: 'enter' });
  }
  pitExit(c) { c.ghosting = 0.4; c._yaw = 0; c._yawV = 0; if (c.isPlayer) { c._path = false; c._sl = c._delta = c._steerF = 0; c._r = 0; c._thr = 0.5; c._brk = 0; const h = c._h; c._u = c._vx * Math.sin(h) - c._vz * Math.cos(h); c._w = c._vx * Math.cos(h) + c._vz * Math.sin(h); c._dOff = c.d - this.T.get(this.T.ld, c.s); } this.emit({ type: 'pit', id: c.id, phase: 'exit', time: c.pitTime }); }
  // compound: 'soft'|'medium'|'hard'|'inter'|'wet', or null to cancel. Takes effect at the next pit entry.
  requestPit(compound) { const p = this.playerCar; if (!p || p._pit || p.finished) return false; p.pitRequest = compound && TYRES[compound] ? compound : null; return !!p.pitRequest; }

  _wall(c, v) {
    this.stats.wallHits++; if (this.time - c._evT > 0.35 && v > 1) { c._evT = this.time; this.emit({ type: 'contact', id: c.id, other: 'wall', v }); }
    if (this.damageOn && v > 3) { c.damage = Math.min(1, c.damage + (v - 3) * 0.022 * this.damageK); if (v > 32 && this.damageK === 1 && this.mode === 'race' && !c.finished) this._retire(c, 'accident'); }
  }

  _playerRules(c, inp, dt) {
    const T = this.T; if (c._pit || c.finished || c.retired) { c.wrongWay = false; return; }
    if (c.pitRequest) { this._pitGate(c); if (c._pit) return; }
    // track limits: whole car beyond the line, and no time lost by it
    const i = c._i, over = Math.abs(c.d) - 0.95 * Math.abs(Math.cos(c._psi)) - (c.d > 0 ? T.wr[i] : T.wl[i]);
    if (over > 0.1) { if (!c._offTrack) { c._offTrack = true; c._offT = 0; c._offMin = 1e9; } c._offT += dt; const q = c.speed / Math.max(10, T.v[i]); if (q < c._offMin) c._offMin = q; }
    else if (c._offTrack && over < -0.3) {
      c._offTrack = false; const pushed = this.time - c._contactT < 2.5;
      if (c._offT > 0.25 && !pushed && this._sinceGo > 6 && c._offMin > 0.62) {
        if (this.mode !== 'race') { if (c._prog > 0) { c.lapInvalid = true; this.emit({ type: 'warning', id: c.id, reason: 'laptime-deleted' }); } }
        else { c.warnings++; if (c.warnings > 3) { c.penalty += 5; c.warnings = 0; this.emit({ type: 'penalty', id: c.id, reason: 'track-limits', seconds: 5 }); } else this.emit({ type: 'warning', id: c.id, reason: 'track-limits', count: c.warnings }); }
      }
    }
    const back = Math.cos(c._psi) < -0.3 && c._v < -2 && !c._rev; c._wwT = back ? c._wwT + dt : Math.max(0, c._wwT - 3 * dt); if (c._wwT > 0.8 && !c.wrongWay) { c.wrongWay = true; this.emit({ type: 'warning', id: c.id, reason: 'wrong-way' }); } else if (c._wwT === 0) c.wrongWay = false;
    // stuck: beached, or nose against a barrier
    if (c.speed < 1.5 && this._sinceGo > 5 && !(inp.brake > 0.5 && c._surf >= 4 && Math.abs(c._psi) < 0.8)) { c._stuck += dt; const auto = this.assists.autoThrottle || (this.assists.brake | 0) === 2; if (c._stuck > 1.5 && !c._stuckMsg) { c._stuckMsg = true; this.emit({ type: 'stuck', id: c.id }); } if (auto && c._stuck > 2.5) this.resetPlayer(); } else { c._stuck = 0; c._stuckMsg = false; }
    if (c._recOn || (this.mode === 'race' && c._prog >= 0)) { const lt = this.time - c._lapStart; if (lt * GHZ >= this._recN && this._recN < GMAX) { const q = this._recN * 4, r = this._rec; r[q] = c._x; r[q + 1] = c.y; r[q + 2] = c._z; r[q + 3] = c._h; this._recN++; } }
  }
  // Put the player back on the road, slightly further back, rolling and briefly untouchable.
  resetPlayer() {
    const c = this.playerCar; if (!c || c._pit || c.retired || this.state === 'grid' || this.state === 'lights') return false; const T = this.T, s = T.wrap(c.s - 6), pr = c._prog - 6; this._place(c, s, T.get(T.ld, s), 14); c._prog = pr; c.ghosting = 2.5; c._stuck = 0; c._rev = 0; c._still = 0; c._offTrack = false; c.wrongWay = false; c._wwT = 0; c._thr = 0; c._brk = 0; this.stats.resets++; if (this.mode !== 'race') c.lapInvalid = true; this.emit({ type: 'reset', id: c.id }); return true;
  }

  // ---- helpers used by the driving aids
  playerFollow(c) { // speed that avoids running into the car directly ahead
    const T = this.T, R = this.ring, n = this.ringN; let m = 999; if (c.ghosting > 0) return m;
    for (let k = 1; k < n && k < 5; k++) { const o = R[(c._ring + k) % n], ds = T.diff(o.s, c.s); if (ds > 45 || ds < 0) break; if (o._pit || o.ghosting > 0) continue; const dd = o.d - c.d, n2 = dd + (o._vd - c._vd) * 0.4, aim = Math.abs(o.d + o._vd * 0.3 - c._tgt) + 0.3, near = dd * n2 < 0 ? 0 : Math.min(Math.abs(dd), Math.abs(n2), ds < 22 ? aim : 9); if (near < 2.15) { const gap = ds - CAR_L, g0 = 1.4 + 0.035 * c._u, q = gap < g0 ? o._v + (gap - g0) * (gap > -2 ? 1.6 : 0) : Math.sqrt(o._v * o._v + 2 * (12 + 0.16 * o._v) * c._grip * (gap - g0)); if (q < m) m = Math.max(0, q); } }
    return m;
  }
  avoidShift(c, tgt, dt) { // strongest steering aid: aim beside slower or neighbouring cars
    const T = this.T, R = this.ring, n = this.ringN, i = T.i(c.s), v = c._v; let want = 0; if (c.ghosting <= 0) {
      for (let k = 1; k < n && k < 6; k++) { const o = R[(c._ring + k) % n], ds = T.diff(o.s, c.s); if (ds > 60 || ds < 0) break; if (o._pit || o.ghosting > 0) continue; const cl = Math.max(0, v - o._v), dd = tgt - o.d; if (ds > 9 + cl * 2.2 || Math.abs(dd) > 2.5) continue; let sd = c._avSide; if (!sd) { const wt = c._steerF - clamp(T.lk[i] * v * v / 40, -1, 1); sd = Math.abs(wt) > 0.18 ? Math.sign(wt) : (T.wr[i] - o.d > o.d + T.wl[i] ? 1 : -1); if (Math.abs(c.d - o.d) > 1.2) sd = Math.sign(c.d - o.d); c._avSide = sd; } want = o.d + sd * 2.6 - tgt; break; }
      let lo = -99, hi = 99; // never aim across a car that is alongside
      for (let dir = 0; dir < 2; dir++) for (let k = 1; k < n && k < 5; k++) { const o = R[(c._ring + (dir ? n - k : k)) % n], ds = Math.abs(T.diff(o.s, c.s)); if (ds > 14) break; if (o === c || o._pit || o.ghosting > 0) continue; const cl = dir ? o._v - v : v - o._v; if (ds > 6.6 + Math.max(0, cl) * 0.5 || Math.abs(o.d - c.d) < 1.2) continue; const q = o.d + clamp(o._vd * 0.3, -1, 1); if (o.d > c.d) hi = Math.min(hi, q - 2.4); else lo = Math.max(lo, q + 2.4); }
      const g = tgt + want; if (lo > hi) lo = hi = (lo + hi) / 2; if (g > hi) want = hi - tgt; if (g < lo) want = lo - tgt;
    }
    if (!want) c._avSide = 0; c._av += clamp(want - c._av, -9 * dt, 9 * dt); return c._av;
  }

  _sortOrder() {
    const A = this.order, C = this.cars; if (A.length !== C.length) { A.length = 0; for (const c of C) A.push(c); if (this.mode === 'race') A.sort((a, b) => a.gridPos - b.gridPos); }
    const race = this.mode === 'race', n = A.length;
    for (let a = 1; a < n; a++) { const c = A[a]; let b = a - 1; while (b >= 0 && this._before(c, A[b], race)) { A[b + 1] = A[b]; b--; } A[b + 1] = c; }
    const L = this.L; for (let a = 0; a < n; a++) {
      const c = A[a]; c.pos = a + 1; if (!race) { const f = A[0]; c.gapLeader = c.bestLap && f.bestLap ? c.bestLap - f.bestLap : 0; c.gapAhead = a && c.bestLap && A[a - 1].bestLap ? c.bestLap - A[a - 1].bestLap : 0; continue; }
      if (a === 0 || c._ms < 0) { c.gapAhead = c.gapLeader = 0; continue; } if (c.finished && A[a - 1].finished) { c.gapAhead = c.finishTime - A[a - 1].finishTime; c.gapLeader = c.finishTime - A[0].finishTime; continue; }
      c.gapAhead = this._gap(c, A[a - 1]); c.gapLeader = this._gap(c, A[0]);
    }
  }
  _gap(c, o) { const m = c._ms, q = o.idx * MS + m % MS, me = this._tm[c.idx * MS + m % MS]; if (this._tp[q] === m) return Math.max(0, me - this._tm[q]); return Math.max(0, (o._prog - c._prog) / Math.max(20, this.L / (this.line.lapTime * 1.06))); }
  _before(a, b, race) {
    if (!race) return a.bestLap > 0 && (!b.bestLap || a.bestLap < b.bestLap); if (a.retired !== b.retired) return b.retired; if (a.finished && b.finished) return a._laps !== b._laps ? a._laps > b._laps : a.finishTime < b.finishTime; if (a.finished !== b.finished) return a.finished ? a._laps >= b._laps : a._laps > b._laps;
    return a._prog > b._prog;
  }

  // Interpolated state for drawing. pitch/roll/heading follow three.js: rotation.set(pitch, -heading, roll, 'YXZ').
  _publish(acc) {
    const T = this.T, C = this.cars; for (let a = 0; a < C.length; a++) {
      const c = C[a]; if (c.hidden) { c.speed = 0; continue; } const moving = this.state === 'racing' || this.state === 'finished' || c.speed > 0 ? acc : 0;
      c.x = c._x + c._vx * moving; c.z = c._z + c._vz * moving; c.vx = c._vx; c.vz = c._vz; c.yawRate = c._r; let h = c._h + clamp(c._r, -6, 6) * moving; c.heading = h;
      let s = c.s + c._v * moving; s = s >= T.L ? s - T.L : s < 0 ? s + T.L : s; T.frame(s, c.d, O); c.y = O.y; const cp = Math.cos(c._psi), sp = Math.sin(c._psi), sq = Math.min(1, c.speed / 5);
      const shake = (c._surf < 2 ? 0.006 : c._surf === 5 ? 0.0035 : 0) * Math.min(1, c.speed / 30), wob = shake ? Math.sin(this.clock * 71 + c.idx) * shake : 0;
      c.pitch = Math.atan(O.gr) * cp + O.bk * sp * -1 + clamp(c._a * 0.00045, -0.025, 0.02) * sq + wob; c.roll = -O.bk * cp - Math.atan(O.gr) * sp + clamp(c._ay * 0.00055, -0.025, 0.025) * sq + wob * 0.7;
      c.gForceLat = c._ay / 9.81; c.gForceLong = c._a / 9.81; c.surface = SURF[c._surf]; c.progress = c._prog; c.lapTime = c.finished ? c.lastLap : Math.max(0, this.time - c._lapStart); if (c._prog < 0 && this.mode !== 'race') c.lapTime = 0; c.wetness = this.wetness;
    }
    const g = this._gh, p = this.playerCar, G = this.ghost; if (g && p) { const f = p.lapTime * GHZ, i = Math.floor(f); if (p._prog >= 0 && i < g.n - 1) { const u = f - i, q = i * 4, D = g.data; let dh = D[q + 7] - D[q + 3]; dh -= 6.283185307 * Math.round(dh / 6.283185307); G.x = D[q] + (D[q + 4] - D[q]) * u; G.y = D[q + 1] + (D[q + 5] - D[q + 1]) * u; G.z = D[q + 2] + (D[q + 6] - D[q + 2]) * u; G.heading = D[q + 3] + dh * u; G.visible = true; } else G.visible = false; } else G.visible = false;
  }

  getGhost() { const b = this._best; return b ? { trackId: b.trackId, lapTime: b.lapTime, hz: GHZ, n: b.n, data: Array.from(b.data, v => Math.round(v * 1000) / 1000) } : null; }
  setGhost(g) { this._gh = g && g.n > 1 && g.data && g.trackId === this.track.id && (g.hz ?? GHZ) === GHZ ? { trackId: g.trackId, lapTime: g.lapTime, n: g.n, data: Float32Array.from(g.data) } : null; return !!this._gh; }

  // Classification now. Cars still running are projected to the flag from their own average pace.
  result() {
    const L = this.L, race = this.mode === 'race', rows = [];
    if (race) {
      let win = Infinity; for (const c of this.cars) { if (c.retired) continue; const t = this._eta(c); if (this.laps - 0 <= c._laps + (c.finished ? 0 : 1e9)) win = Math.min(win, t); }
      for (const c of this.cars) {
        let laps = c._laps, time = c.finishTime; if (!c.finished && !c.retired) { const sp = this._pace(c), pw = c._prog + Math.max(0, win - this.time) * sp; laps = clamp(Math.ceil(pw / L - 1e-6), 1, this.laps); if (laps <= c._laps) laps = Math.min(this.laps, c._laps + 1); time = this.time + (laps * L - c._prog) / sp; }
        rows.push({ c, laps, t: c.retired ? 0 : time + c.penalty });
      }
      rows.sort((a, b) => a.c.retired !== b.c.retired ? (a.c.retired ? 1 : -1) : a.c.retired ? b.c._prog - a.c._prog : a.laps !== b.laps ? b.laps - a.laps : a.t - b.t);
    } else { for (const c of this.cars) rows.push({ c, laps: c._laps, t: c.bestLap || c._q || 0 }); rows.sort((a, b) => (a.t || 1e9) - (b.t || 1e9)); }
    const f = rows[0], fl = this.fastestLap; let fid = fl.id, ft = fl.time; if (!race) { fid = f && f.t ? f.c.id : null; ft = f ? f.t : 0; }
    const order = rows.map((r, k) => ({ pos: k + 1, id: r.c.id, entry: r.c.entry, team: r.c.entry.team, driver: r.c.entry.driver, isPlayer: r.c.isPlayer, grid: r.c.gridPos, laps: r.laps, time: r.t, gap: r.t && f.t ? r.t - f.t : 0, lapsDown: race ? f.laps - r.laps : 0, bestLap: r.c.bestLap || (race ? 0 : r.t), status: r.c.retired ? 'dnf' : 'finished', dnfReason: r.c.dnfReason, penalty: r.c.penalty, pits: r.c.pitStops, compounds: r.c.compoundsUsed.slice(), fastestLap: r.c.id === fid }));
    const me = order.find(r => r.isPlayer); return { mode: this.mode, trackId: this.track.id, laps: this.laps, weather: this.weather, order, fastestLap: { id: fid, time: ft }, playerPos: me ? me.pos : null };
  }
  _pace(c) { const t = this.time; return c._prog > this.L * 0.3 && t > 20 ? c._prog / t : this.L / (this.line.lapTime / c._fc * 1.03); }
  _eta(c) { return c.finished ? c.finishTime : this.time + (this.laps * this.L - c._prog) / this._pace(c); }
}
