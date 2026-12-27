// State shared by every car. Public fields follow docs/SPEC.md; names starting with _ are internal.
import { TYRES, compoundGrip, wearGrip, clamp, GEAR_V, RPM_MAX, RPM_IDLE, muAt, KDF, KDR, MASS, G, OPEN_DF, OPEN_DR, E_CAP, P_EL, P_ICE, ETA, elecNormal, elecBoost } from './phys.js';

export class Car {
  constructor(entry, idx, seed) {
    this.id = entry.id; this.entry = entry; this.idx = idx; this.isPlayer = false;
    this.x = 0; this.y = 0; this.z = 0; this.heading = 0; this.pitch = 0; this.roll = 0; this.s = 0; this.d = 0; this.speed = 0; this.vx = 0; this.vz = 0; this.yawRate = 0; this.steer = 0;
    this.rpm = RPM_IDLE; this.gear = 1; this.throttle = 0; this.brake = 0; this.aero = 0; this.lap = 1; this.progress = 0; this.pos = idx + 1; this.gridPos = idx + 1;
    this.tyre = { compound: 'medium', wear: 0, temp: 82 }; this.energy = 0.85; this.overtakeReady = false; this.overtakeOn = false; this.wheelSlip = 0; this.surface = 'asphalt'; this.damage = 0; this.inPit = false; this.pitRequest = null; this.pitStops = 0; this.pitTime = 0;
    this.lapTime = 0; this.lastLap = 0; this.bestLap = 0; this.lapInvalid = false; this.sectorTimes = [0, 0, 0]; this.lastSectors = [0, 0, 0]; this.sector = 0; this.finished = false; this.finishTime = 0; this.penalty = 0; this.warnings = 0; this.wrongWay = false;
    this.gapAhead = 0; this.gapLeader = 0; this.retired = false; this.dnfReason = null; this.hidden = false; this.ghosting = 0; this.gForceLat = 0; this.gForceLong = 0; this.slipstream = 0; this.compoundsUsed = [];
    // physics state
    this._x = 0; this._z = 0; this._h = 0; this._r = 0; this._vx = 0; this._vz = 0; // world (player)
    this._v = 0; this._vd = 0; this._yaw = 0; this._yawV = 0; this._a = 0; this._ay = 0;  // path frame (rivals, pit lane)
    this._prog = 0; this._lapStart = 0; this._secStart = 0; this._laps = 0; this._t = 0; this._ms = -1;
    this._grip = 1; this._perf = 1; this._pw = 1; this._fc = 1; this._dirty = 0; this._ring = 0; this._rs = (seed ^ Math.imul(idx + 1, 0x9E3779B1)) | 0;
    this._lane = 0; this._laneOn = false; this._defended = -1; this._think = 0; this._corner = -1; this._mist = 0; this._mistD = 0; this._spin = 0; this._stuck = 0; this._contactT = -9; this._evT = -9; this._launch = 0; this._launchK = 1; this._dnfAt = 1e12; this._yield = 0; this._ex = 1; this._lat = 0;
    this._steerF = 0; this._delta = 0; this._rs1 = 0; this._fs1 = 0; this._thr = 0; this._brk = 0; this._offT = 0; this._offMin = 0; this._wwT = 0; this._rev = 0; this._dOff = 0; this._aeroOn = false; this._still = 0; this._bias = 0;
    this._pit = 0; this._pitS = 0; this._pitD0 = 0; this._boxS = 0; this._hold = 0; this._pitDur = 0; this._pitC = null; this._offTrack = false;
    this._pe = 0; this._u = 0; this._w = 0; this._psi = 0; this._k = 0; this._kv = 0; this._kdf = 2.7; this._surfG = 1; this._surf = 4; this._ayN = 0; this._assistW = 0; this._i = 0; this.aeroAvailable = false; this._pot = 0; this._laneB = 0; this._laneT = 0; this._laneHold = 0; this._gridD = 0; this._form = 1; this._dnf = false; this._noBlock = 0; this._laneOff = false; this._pitDone = false; this._served = 0; this._sp = 0; this._av = 0; this._avSide = 0; this._react = 0.2; this._jump = false; this._pitWear = 0.75; this._recOn = false; this._stuckMsg = false; this._retT = 0; this._q = 0; this._qAt = 0; this.wetness = 0; this._kLim = 0.1; this._gridP = 0; this._tgt = 0; this._boxD = 0; this._sl = 0; this._path = false; // true when moved in path coordinates
  }
  rnd() { let a = this._rs = (this._rs + 0x6D2B79F5) | 0, t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
}

export function tyreGrip(c, wet) {
  const T = TYRES[c.tyre.compound] || TYRES.medium, dt = (c.tyre.temp - T.topt) / (c.tyre.temp < T.topt ? 60 : 45);
  return compoundGrip(c.tyre.compound, wet) * wearGrip(c.tyre.wear) * Math.max(0.88, 1 - 0.16 * dt * dt);
}
// work: 0..1+ how hard the tyre is being used; slip: extra sliding
export function tyreStep(c, wet, work, slip, dt, wearK) {
  const T = TYRES[c.tyre.compound] || TYRES.medium, v = c.speed, q = Math.min(1, v / 40);
  const target = T.topt - 26 + (30 * work + 38 * slip) * q * (0.75 + 0.25 * T.warm) - 30 * wet * (T.wet < 0.6 ? 1 : 0.35);
  c.tyre.temp += (target - c.tyre.temp) * dt * (0.045 * T.warm + 0.05 * slip);
  if (wearK > 0 && v > 5) c.tyre.wear = Math.min(1, c.tyre.wear + wearK / T.life * dt * v * (0.45 + 0.75 * work * work + 2.2 * slip) * (T.wet > 0.6 && wet < 0.25 ? 3 : 1));
}
export function drivePower(c, v) { // W at the wheels; also returns the electric share through c._pe
  const e = c.energy, on = c.overtakeOn && e > 0.02, want = on ? elecBoost(v) : elecNormal(v), k = on ? 1 : e > 0.75 ? 1 : e < 0.03 ? e * 13 : 0.39 + 0.61 * (e / 0.75);
  c._pe = want * k; return (P_ICE + c._pe) * ETA * c._pw;
}
export function energyStep(c, v, dt) {
  let j = -c._pe * c.throttle; if (c.brake > 0.05 && v > 12) j += P_EL * 1.45 * Math.min(1, c.brake * 1.6);
  if (c.throttle < 0.95 && v > 25 && c.brake <= 0.05) j += 120e3 * (1 - c.throttle);
  if (c.throttle > 0.9 && !c.overtakeOn) j += 95e3; // part of the engine's output is always stored
  c.energy = clamp(c.energy + j * dt / E_CAP, 0, 1);
}
export function gearStep(c, v, dt) {
  let g = c.gear; if (g < 1) g = 1; const r = v / GEAR_V[g];
  if (c.throttle > 0.3 ? r > 0.965 : r > 1) { if (g < 8) g++; } else if (g > 1 && v / GEAR_V[g - 1] < (c.brake > 0.1 ? 0.90 : 0.80)) g--;
  if (v < 0.5) g = 1; c.gear = c._rev ? -1 : g;
  let t = Math.max(RPM_IDLE, v / GEAR_V[g] * RPM_MAX); if (v < 12 && c.throttle > 0.1) t = Math.max(t, RPM_IDLE + 5200 * c.throttle);
  c.rpm += (Math.min(t, RPM_MAX) - c.rpm) * Math.min(1, dt * 28);
}
export function massLoads(v, kdf, kv, bank) { return Math.max(0.35, Math.cos(bank) + v * v * (kdf / MASS + kv) / G); }
export { muAt, KDF, KDR, OPEN_DF, OPEN_DR };
