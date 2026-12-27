// Whole-session results without driving, from the same lap-time solver as the rivals. A few milliseconds per race.
import { TrackPath } from '../core/path.js';
import { buildRacingLine, soloLap } from './line.js';
import { rng, clamp, compoundGrip, bestCompound, wearGrip, TYRES } from './phys.js';
import { paceFactor, carGrip, carPower } from './rivals.js';

// mode: 'race' | 'sprint' | 'quali' | 'practice'. entries are in grid order for races. Optional: laps, difficulty, weather ('dry'|'wet'|0..1), path.
export function simulateSession({ track, entries, mode = 'race', seed = 1, laps, difficulty = 0.8, weather = 'dry', path = null }) {
  const r = rng((seed >>> 0) * 104729 + 31), L = track.length, race = mode === 'race' || mode === 'sprint'; path = path || new TrackPath(track);
  const wet = typeof weather === 'number' ? clamp(weather, 0, 1) : weather === 'wet' || weather === 'rain' ? 0.75 : weather === 'damp' || weather === 'light' ? 0.35 : 0, cmp = bestCompound(wet), line = buildRacingLine(path, track, { grip: compoundGrip(cmp, wet) });
  const N = race ? Math.max(1, Math.round(laps || (mode === 'sprint' ? 100000 / L : track.laps || 300000 / L))) : 3, gauss = () => (r() + r() + r() - 1.5) * 1.15;
  const cars = entries.map((e, k) => ({ e, k, id: e.id, grid: k + 1, skill: e.skill ?? 0.9, base: soloLap(line, paceFactor(e, difficulty) * (race ? 1 : 1.015), carPower(e, difficulty), carGrip(e) * (wet < 0.18 && !race ? TYRES.soft.grip : 1)), best: 0, t: 0, laps: 0, dnf: null, pits: 0, cmp: [], wear: 0, pen: 0 }));
  if (!race) {
    for (const c of cars) for (let a = 0; a < 2; a++) { const t = c.base * (1.001 + 0.004 * r() + (1 - c.skill) * 0.016 * r() + (r() < 0.05 ? 0.015 : 0) + (mode === 'practice' ? 0.012 * r() : 0)); if (!c.best || t < c.best) c.best = t; }
    cars.sort((a, b) => a.best - b.best); return pack(cars, mode, track, 0, weather, cars[0].id, cars[0].best, c => c.best);
  }
  let hard = 0, st = 0; for (let i = 0; i < path.n; i++) if (Math.abs(path.curv[i]) < 0.0016) { st += path.step; hard = Math.max(hard, st); } else st = 0; const stick = clamp(1.9 - hard / 650, 0.35, 1.7); // short straights make passing hard
  const stops = N >= 14 && wet < 0.18 ? 1 : 0; let fl = 0, fid = null;
  for (const c of cars) { c.c = wet < 0.18 ? (stops ? (r() < 0.3 ? 'soft' : 'medium') : r() < 0.6 ? 'soft' : 'medium') : cmp; c.cmp.push(c.c); c.t = c.k * 0.22 + 0.4 * r(); c.pitLap = stops ? Math.round(N * (TYRES[c.c].life * (0.72 + 0.2 * r()))) : -1; c.form = 1 + 0.0025 * gauss(); const pd = 0.012 + 0.035 * Math.min(1, N / 30) + (wet > 0.3 ? 0.02 : 0); if (r() < pd) c.dnfLap = 1 + Math.floor(r() * N); }
  let run = cars.slice(); const wearN = Math.max(N, 22);
  for (let l = 1; l <= N; l++) {
    for (const c of run) {
      if (c.dnfLap === l) { c.dnf = ['power unit', 'gearbox', 'accident', 'hydraulics'][Math.floor(r() * 4)]; continue; }
      c.wear += 1 / (wearN * TYRES[c.c].life); let lt = c.base * c.form * (1 + 0.0022 * gauss() + (1 - c.skill) * 0.006 * r()) * Math.pow(TYRES[c.c].wet < 0.6 && wet < 0.18 ? TYRES[c.c].grip * wearGrip(Math.min(1, c.wear)) : 1, -0.5);
      if (l === 1) lt += 3.2 + 0.9 * r(); if (r() < 0.02 * (1 - c.skill) * 6 + 0.004) lt += 0.6 + 2 * r(); if (r() < 0.002) lt += 9 + 8 * r();
      if (l === c.pitLap && l < N) { lt += 19.5 + 1.8 * r() + (r() < 0.06 ? 3 : 0); c.pits++; c.wear = 0; c.c = (N - l) / N > 0.5 ? 'hard' : (N - l) / N > 0.33 ? 'medium' : 'soft'; if (c.cmp.includes(c.c)) c.c = c.c === 'medium' ? 'hard' : 'medium'; c.cmp.push(c.c); }
      c.lt = lt;
    }
    run = run.filter(c => !c.dnf); let ahead = -1e9; // held up behind the car in front unless clearly quicker
    for (const c of run) { let t = c.t + c.lt; if (t < ahead + 0.35 && ahead > 0) { const adv = ahead + 0.35 - t; if (adv < stick * (0.5 + r()) || l === 1 && r() < 0.6) t = ahead + 0.35 + 0.25 * r(); } c.lt = t - c.t; c.t = t; c.laps = l; if (l > 1 && (!c.best || c.lt < c.best)) c.best = c.lt; if (l > 1 && (!fl || c.lt < fl)) { fl = c.lt; fid = c.id; } if (l === 1) c.best = c.best || c.lt; ahead = Math.max(ahead, t); }
    run.sort((a, b) => a.t - b.t);
  }
  const win = run.length ? run[0].t : 0; for (const c of run) if (r() < 0.03) c.pen = 5;
  for (const c of run) { c.t += c.pen; const per = c.t / N; while (c.laps > 1 && c.t - c.pen > win + per * 1.0) { c.t -= per; c.laps--; } }
  run.sort((a, b) => b.laps - a.laps || a.t - b.t); const out = cars.filter(c => c.dnf).sort((a, b) => b.laps - a.laps); if (!fid && run[0]) { fid = run[0].id; fl = run[0].best; }
  return pack(run.concat(out), mode, track, N, weather, fid, fl, c => c.dnf ? 0 : c.t);
}
function pack(cars, mode, track, N, weather, fid, ft, tf) {
  const f = cars[0], order = cars.map((c, k) => ({ pos: k + 1, id: c.id, entry: c.e, team: c.e.team, driver: c.e.driver, isPlayer: !!c.e.isPlayer, grid: c.grid, laps: c.laps, time: tf(c), gap: tf(c) ? tf(c) - tf(f) : 0, lapsDown: f.laps - c.laps, bestLap: c.best, status: c.dnf ? 'dnf' : 'finished', dnfReason: c.dnf, penalty: c.pen, pits: c.pits, compounds: c.cmp, fastestLap: c.id === fid })), me = order.find(o => o.isPlayer);
  return { mode, trackId: track.id, laps: N, weather, order, fastestLap: { id: fid, time: ft }, playerPos: me ? me.pos : null, simulated: true };
}
