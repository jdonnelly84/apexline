// In-race display. Every write goes through set()/cls() so the DOM is only touched when a value changes.
import { h, fmtTime, fmtGap, clamp } from './util.js';
import { teamById } from '../core/teams.js';
import { icon } from './art.js';
import { fit, pathD } from './trackmap.js';
import { loadTimes } from './settings.js';
const RPM_MAX = 12800, RPM_LOW = 7600, NREV = 15, BIN = 40;
const TY = { soft: 'S', medium: 'M', hard: 'H', inter: 'I', wet: 'W' }, TYN = { soft: 'Soft', medium: 'Medium', hard: 'Hard', inter: 'Inter', wet: 'Wet' };
const set = (n, v) => { if (n._v !== v) { n._v = v; n.textContent = v; } };
const cls = (n, v) => { if (n._c !== v) { n._c = v; n.className = v; } };
const hide = (n, v) => { if (n._h !== v) { n._h = v; n.hidden = v; } };
const sx = (n, v) => { v = Math.round(v * 100) / 100; if (n._s !== v) { n._s = v; n.style.transform = `scaleX(${v})`; } };
const info = car => { const e = car.entry || {}, d = e.driver || {}; return { code: d.code || e.code || String(car.id).slice(0, 3).toUpperCase(), name: d.name || e.name || '', team: e.team?.id || e.team || e.teamId }; };

export class Hud {
  constructor(root, { settings, input, onPause, onCamera, onReset, onPit }) {
    this.set = settings; this.input = input; this.cb = { onPause, onCamera, onReset, onPit }; this.msgs = []; this.t = 0; this.fr = 0; const N = this.n = {};
    const el = this.el = h('div.hud',
      N.ctl = h('div.ctl'),
      h('div.pl.h-pos', N.pos = h('div.d', '1'), h('div', N.lapK = h('i', { style: { fontStyle: 'normal' } }, 'Lap'), N.lap = h('span', '1'))),
      N.map = h('div.pl.h-map', N.cv = h('canvas')),
      h('div.pl.h-speed', N.rev = h('div.h-rev', Array.from({ length: NREV }, () => h('i'))), N.v = h('div.v', '0'), N.g = h('div.g', 'N'), h('div.u', N.unit = h('i', { style: { fontStyle: 'normal' } }, 'km/h'), N.wx = h('span', ''))),
      N.time = h('div.pl.h-time', N.lt = h('div.t', '0:00.0'), N.dl = h('div.dl.t'), N.best = h('p', ''), N.sec = h('div.h-sec', h('i'), h('i'), h('i'))),
      h('div.h-btns', h('button', { 'aria-label': 'Change camera', onclick: () => onCamera() }, icon('camera', 24)), h('button', { 'aria-label': 'Pause', onclick: () => onPause() }, icon('pause', 24))),
      N.gaps = h('div.pl.h-gaps', N.ga = this._gap('up'), N.gb = this._gap('down')),
      N.car = h('div.pl.h-car', N.cmp = h('span.cmp', 'M'), h('div', h('label', 'Tyres', N.tw = h('span', '100%')), h('div.h-bar', N.tb = h('i'))), h('div', h('label', 'Energy', N.ew = h('span', '100%')), h('div.h-bar.en', N.eb = h('i')))),
      N.modes = h('div.h-modes', N.ot = h('button', { 'aria-label': 'Overtake' }, 'Overtake', h('small', 'Not yet')), N.ae = h('button', { 'aria-label': 'Straight mode' }, 'Straight', h('small', 'Closed'))),
      N.tilt = h('div.h-tilt', h('i')),
      N.pbtn = h('button.h-pbtn', { hidden: true, onclick: () => this._pitPanel() }, N.pt = h('span', 'Pit')), N.pit = h('div.pl.h-pit', { hidden: true }),
      N.start = h('div.h-start', { hidden: true }, [1, 2, 3, 4, 5].map(() => h('i'))), N.msg = h('div.h-msg'));
    const tap = (b, f) => b.addEventListener('pointerdown', e => { e.preventDefault(); f(); }); tap(N.ot, () => input.toggleOvertake()); tap(N.ae, () => input.toggleAero());
    N.revs = [...N.rev.children]; N.gates = [...N.start.children]; N.secs = [...N.sec.children]; N.aeS = N.ae.lastChild; N.otS = N.ot.lastChild; this.g = N.cv.getContext('2d'); root.append(el);
  }
  _gap(k) { const o = { q: h('span.q', { 'aria-label': k === 'up' ? 'Ahead' : 'Behind' }, icon(k, 15)), i: h('i'), b: h('b', '---'), t: h('span.t', '') }; const d = h('div', o.q, o.i, o.b, o.t); d.o = o; return d; }
  // ctx: {sim, track, path, cfg}. Safe to call again for a new session.
  show(ctx) { if (ctx) this.begin(ctx); this.el.classList.add('on'); this.input.mount(this.n.ctl); this.apply(); return this; }
  hide() { this.el.classList.remove('on'); this.input.unmount(); }
  // Re-read settings (after the pause menu).
  apply() {
    const S = this.set, N = this.n, race = this.mode === 'race'; hide(N.map, !S.hud.map); hide(N.car, !S.hud.tyres); hide(N.gaps, !S.hud.gaps || !race); this.showDelta = S.hud.delta; this.kph = S.units !== 'mph'; set(N.unit, this.kph ? 'km/h' : 'mph');
    this.el.classList.toggle('big', S.hud.scale > 1); hide(N.tilt, this.input.steering !== 'tilt'); if (this.el.classList.contains('on') && this.input.root && this.input.mode !== this.input.steering) this.input.mount(N.ctl); if (this.input.root) { this.input.root.dataset.swap = S.pedals === 'swapped' ? 1 : 0; this.input.root.dataset.auto = this.cfg?.assists?.autoThrottle && !this.cfg.assists.override ? 1 : 0; }
  }
  begin({ sim, track, path, cfg }) {
    this.sim = sim; this.track = track || sim.track; this.path = path || sim.path; this.cfg = cfg || {}; this.mode = this.cfg.mode || sim.mode || 'race'; const N = this.n;
    this.input.reset(); this.trace = []; this.lapNo = -1; this.refTrace = null; this.refTime = null; this.secBest = [1e9, 1e9, 1e9]; this.secAll = [1e9, 1e9, 1e9]; this.sbest = 1e9; this.wrongT = 0; this.wrong = null; this.pitSet = null; this.lastDl = null; this.aeroWas = false; this.pos0 = null;
    this.pb = loadTimes()[this.track.id]?.time || null; this.msgs.length = 0; N.msg.replaceChildren(); hide(N.start, true); this._pitPanel(false); hide(N.pos, this.mode === 'tt' || this.mode === 'practice'); for (const i of N.secs) cls(i, '');
    set(N.lapK, this.mode === 'race' ? 'Lap' : this.mode === 'quali' ? 'Qualifying' : this.mode === 'practice' ? 'Practice' : 'Time trial'); set(N.wx, { wet: 'Wet', damp: 'Damp', cloudy: 'Cloudy' }[this.cfg.weather] || 'Dry');
    this._drawBase();
  }
  _drawBase() {
    const t = this.track, W = 116, H = 108, dpr = Math.min(3, window.devicePixelRatio || 1), c = this.n.cv; c.width = W * dpr; c.height = H * dpr; const f = this.f = fit(t.x, t.z, W, H, 9), b = this.base = document.createElement('canvas'); b.width = c.width; b.height = c.height; const g = b.getContext('2d'); g.scale(dpr, dpr); g.lineJoin = 'round';
    const p = new Path2D(pathD(t.x, t.z, f, 0, t.x.length, 4)); g.strokeStyle = 'rgba(4,31,28,.85)'; g.lineWidth = 7.5; g.stroke(p); g.strokeStyle = '#eaf3ec'; g.lineWidth = 3; g.stroke(p); g.fillStyle = '#ff9db0'; const x = t.x[0] * f.k + f.ox, y = t.z[0] * f.k + f.oy, a = Math.atan2(t.z[4] - t.z[0], t.x[4] - t.x[0]); g.translate(x, y); g.rotate(a); g.fillRect(-1.2, -6, 2.4, 12); this.dpr = dpr;
  }
  _drawMap() {
    const g = this.g, c = this.n.cv, f = this.f, D = this.dpr, me = this.sim.playerCar; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(this.base, 0, 0); g.setTransform(D, 0, 0, D, 0, 0); g.lineWidth = 1.4;
    for (const k of this.sim.cars) { if (k === me || k.retired || this.mode === 'tt') continue; const T = teamById(info(k).team); g.beginPath(); g.arc(k.x * f.k + f.ox, k.z * f.k + f.oy, 3.2, 0, 7); g.fillStyle = T ? T.primary : '#fff'; g.fill(); g.strokeStyle = '#041f1c'; g.stroke(); }
    if (me) { g.beginPath(); g.arc(me.x * f.k + f.ox, me.z * f.k + f.oy, 5.4, 0, 7); g.fillStyle = '#ff5b7d'; g.fill(); g.lineWidth = 2.4; g.strokeStyle = '#fff'; g.stroke(); }
  }
  // kind: info | good | best | warning | penalty | yellow | blue | wrong
  message(text, kind = 'info', secs = 2.6) {
    const old = this.msgs.find(m => m.text === text); if (old) { old.until = this.t + secs; return old; }
    const el = h('div', { class: kind + (text.length > 26 ? ' small' : '') }, text), m = { el, text, until: this.t + secs, kind }; this.msgs.push(m); this.n.msg.append(el); while (this.msgs.length > 2) this._drop(this.msgs[0]); return m;
  }
  _drop(m) { const i = this.msgs.indexOf(m); if (i >= 0) this.msgs.splice(i, 1); m.el.remove(); }
  // Optional: pass drained sim events to turn them into messages.
  event(e) {
    const me = this.sim?.playerCar, mine = me && e.id === me.id, code = () => { const c = this.sim.cars.find(k => k.id === e.id); return c ? info(c).code : ''; };
    if (e.type === 'lights') this.lights(e.n); else if (e.type === 'go') { this.lights('go'); }
    else if (e.type === 'warning' && mine) { if (e.reason !== 'wrong-way') this.message({ 'track-limits': `Track limits, warning ${e.count || ''}`.trim(), 'laptime-deleted': 'Lap time deleted: track limits' }[e.reason] || 'Warning: ' + String(e.reason || '').replace(/[_-]/g, ' '), 'warning', 3); }
    else if (e.type === 'penalty' && mine) this.message(`${e.seconds || 5} s penalty: ${{ jumpstart: 'moved before the start', 'track-limits': 'track limits' }[e.reason] || String(e.reason || 'driving').replace(/[_-]/g, ' ')}`, 'penalty', 4);
    else if (e.type === 'penaltyServed' && mine) this.message('Penalty served', 'good');
    else if (e.type === 'stuck' && mine) this.message('Stuck? Pause and choose Put me back on track', 'warning', 4);
    else if (e.type === 'pit' && mine) { if (e.phase === 'exit' || e.out) { this.pitSet = null; this.message('Pit exit: build tyre heat', 'info'); } else if (e.phase === 'enter') this.message('Pit lane: speed is limited', 'info'); else if (e.phase === 'stop' && e.duration) this.message(`Stop: ${(+e.duration).toFixed(1)} s`, 'info', e.duration); }
    else if (e.type === 'finish' && mine) this.message(this.mode === 'race' ? 'Chequered flag' : 'Session over', 'good', 4);
    else if (e.type === 'lap' && mine && e.best && this.mode !== 'race') this.message(`Best lap ${fmtTime(e.time)}`, 'best', 3);
    else if (e.type === 'retire' || e.type === 'dnf') { if (!mine) this.message(`${code()} is out`, 'info'); else this.message('Car retired', 'penalty', 4); }
    else if (e.type === 'flag') this.flag(e.kind || e.colour || e.color);
  }
  flag(kind) { const T = { yellow: 'Yellow flag: slow down', blue: 'Blue flag: let them by', green: 'Track is clear' }[kind]; if (T) this.message(T, kind === 'green' ? 'good' : kind, 2); }
  lights(n) { const N = this.n; if (n === 'go') { hide(N.start, true); this.message('Go', 'good', 1.2); return; } hide(N.start, false); N.gates.forEach((g, i) => cls(g, i < n ? 'on' : '')); }
  _pitPanel(open = this.n.pit.hidden) {
    const P = this.n.pit; if (!open) return (hide(P, true), this.el.classList.remove('pitting')); const wet = this.cfg.weather === 'wet' || this.cfg.weather === 'damp', L = wet ? ['inter', 'wet', 'medium'] : ['soft', 'medium', 'hard'];
    P.replaceChildren(h('p', this.pitSet ? 'Stop booked. Change tyres or cancel.' : 'Stop at the end of this lap. Which tyres?'), h('div.row', L.map(c => h('button', { onclick: () => this._pit(c) }, h('span.cmp.' + c, TY[c]), TYN[c])), h('button', { onclick: () => this._pit(null) }, icon('close', 20), this.pitSet ? 'Cancel' : 'Close'))); hide(P, false); this.el.classList.add('pitting');
  }
  _pit(c) { this.pitSet = c; this._pitPanel(false); if (this.cb.onPit) this.cb.onPit(c); else if (this.sim.requestPit) this.sim.requestPit(c); if (c) this.message(`Box this lap: ${TYN[c].toLowerCase()} tyres`, 'info'); }

  update(sim, dt) {
    if (sim && sim !== this.sim) this.begin({ sim, cfg: this.cfg, track: sim.track, path: sim.path }); sim = this.sim; const c = sim?.playerCar, N = this.n; if (!c) return; this.t += dt; const fr = this.fr++;
    for (let i = this.msgs.length - 1; i >= 0; i--) if (this.t > this.msgs[i].until) this._drop(this.msgs[i]);
    if (sim.state === 'grid' || sim.state === 'lights') { if (sim.mode === 'race' || this.mode === 'race') { hide(N.start, false); const n = sim.lightsOn || 0; for (let i = 0; i < 5; i++) cls(N.gates[i], i < n ? 'on' : ''); } } else hide(N.start, true);
    // speed, gear and revs: every second frame
    if (fr % 2 === 0) {
      set(N.v, String(Math.round(c.speed * (this.kph ? 3.6 : 2.23694)))); set(N.g, c.gear < 0 || c._rev ? 'R' : c.gear === 0 ? 'N' : String(c.gear));
      const r = clamp((c.rpm - RPM_LOW) / (RPM_MAX - RPM_LOW), 0, 1), on = Math.round(r * NREV); if (on !== this.revOn) { this.revOn = on; for (let i = 0; i < NREV; i++) cls(N.revs[i], i < on ? (i < 8 ? 'a' : i < 12 ? 'b' : 'c') : ''); cls(N.rev, on >= NREV ? 'h-rev lim' : 'h-rev'); }
      if (!N.tilt.hidden) { const x = Math.round(this.input.state.steer * 57); if (x !== this.tx) { this.tx = x; N.tilt.firstChild.style.transform = `translateX(${x}px)`; } }
      this._modes(c);
    }
    this._lapTrace(c, dt);
    if (fr % 4 === 1 && !N.map.hidden) this._drawMap();
    if (fr % 6 === 2) this._slow(sim, c);
    if (fr % 6 === 4) this._watch(sim, c, dt * 6);
  }
  _modes(c) {
    const N = this.n, A = c.aeroAvailable, on = c.aero > .5; if (this.aeroWas && !A) this.input.aero = false; this.aeroWas = A;
    cls(N.ae, on ? 'act' : A ? 'rdy' : ''); set(N.aeS, on ? 'Open' : A ? (this.cfg.assists?.autoAero ? 'Opening' : 'Tap now') : this.input.aero ? 'Armed' : 'Closed');
    const act = c.overtakeOn ?? (this.input.overtake && c.overtakeReady); cls(N.ot, act ? 'act' : c.overtakeReady ? 'rdy' : ''); set(N.otS, act ? 'In use' : c.overtakeReady ? 'Tap now' : 'Within 1 s'); hide(N.ot, this.mode !== 'race');
  }
  // Records time against distance so the gap to the best lap is live, not only at the line.
  _lapTrace(c) {
    if (this.sim.state !== 'racing' && this.sim.state !== 'finished') return; const i = Math.floor(c.s / BIN), lap = c.lap;
    if (lap !== this.lapNo) { if (this.trace.length > this.track.length / BIN * .9 && c.lastLap > 0 && c.bestLap > 0 && c.lastLap <= c.bestLap + .001 && (this.refTime == null || c.lastLap < this.refTime)) { this.refTime = c.lastLap; this.refTrace = this.trace; } this.trace = []; this.lapNo = lap; this.dlNow = null; }
    if (this.trace[i] == null) { this.trace[i] = c.lapTime; if (this.refTrace && this.refTrace[i] != null && i > 1) this.dlNow = c.lapTime - this.refTrace[i]; }
  }
  _slow(sim, c) {
    const N = this.n, total = this.cfg.laps ?? sim.laps, race = this.mode === 'race'; set(N.pos, String(c.pos || 1)); const lapN = Math.max(1, c.lap || 1); set(N.lap, c.lap === 0 && !race ? 'Out lap' : isFinite(total) && total > 0 && race ? `${Math.min(lapN, total)} / ${total}` : this.mode === 'tt' || !isFinite(total) || !total ? `Lap ${lapN}` : `Lap ${Math.min(lapN, total)} / ${total}`);
    set(N.lt, fmtTime(Math.max(c.lapTime || 0, .001), 1)); const best = c.bestLap > 0 && isFinite(c.bestLap) ? c.bestLap : null; set(N.best, c.lapInvalid && !race && c.lap > 0 ? 'Lap will not count' : best ? `Best ${fmtTime(best)}` : this.pb && !race ? `Record ${fmtTime(this.pb)}` : 'No lap set');
    const d = this.showDelta && this.dlNow != null ? this.dlNow : null; set(N.dl, d == null ? '' : fmtGap(d, 2)); cls(N.dl, 'dl t ' + (d < 0 ? 'up' : 'dn')); this._sectors(sim, c);
    const w = clamp(1 - (c.tyre?.wear || 0), 0, 1); set(N.tw, Math.round(w * 100) + '%'); sx(N.tb, w); cls(N.tb, w < .28 ? 'low' : w < .5 ? 'mid' : ''); const k = c.tyre?.compound || 'medium'; if (this.ck !== k) { this.ck = k; cls(N.cmp, 'cmp ' + k); set(N.cmp, TY[k] || '?'); } set(N.ew, Math.round((c.energy ?? 1) * 100) + '%'); sx(N.eb, c.energy ?? 1);
    if (!N.gaps.hidden) { const order = sim.order || [], i = order.findIndex(o => o === c || o === c.id || o?.id === c.id), car = o => o == null ? null : typeof o === 'object' ? o : sim.cars.find(q => q.id === o); this._gapRow(N.ga, i > 0 ? car(order[i - 1]) : null, c, -1); this._gapRow(N.gb, i >= 0 ? car(order[i + 1]) : null, c, 1); }
    const canPit = race && (total >= 8 || w < .35) && !c.finished && sim.state === 'racing', L = this.track.length, P = this.track.pit, toPit = P ? ((P.s0 - c.s) % L + L) % L : L; hide(N.pbtn, !canPit && !this.pitSet); cls(N.pbtn, 'h-pbtn' + (this.pitSet ? ' set' : w < .35 ? ' want' : '')); set(N.pt, c.inPit ? 'In the pit lane' : this.pitSet ? (toPit < 900 ? `Pit entry in ${Math.round(toPit / 50) * 50} m` : `Box: ${TYN[this.pitSet].toLowerCase()}`) : w < .35 ? 'Tyres worn: pit' : 'Pit stop');
  }
  _gapRow(row, o, me, dir) {
    const R = row.o; if (!o) { set(R.b, dir < 0 ? 'Lead' : 'Last'); set(R.t, ''); R.i.style.background = 'transparent'; R.id = null; cls(row, ''); return; }
    if (R.id !== o.id) { R.id = o.id; const f = info(o), T = teamById(f.team); set(R.b, f.code); R.i.style.background = T ? T.primary : '#fff'; R.g = null; }
    const dist = Math.abs(o.progress - me.progress), v = Math.max(dir < 0 ? me.speed : o.speed, 18), g = dist / v; R.g = R.g == null ? g : R.g + (g - R.g) * .3; set(R.t, dist > this.track.length ? Math.floor(dist / this.track.length) + ' lap' : R.g.toFixed(1)); cls(row, R.g < 1 ? 'near' : '');
  }
  // sectorTimes fills up during the lap; once the next lap starts the finished lap stays on show until sector one is done.
  _sectors(sim, c) {
    const live = c.sectorTimes || [], st = live.some(t => t > 0) ? live : c.lastSectors || live, key = (st[0] || 0) + (st[1] || 0) * 7 + (st[2] || 0) * 31; if (key === this.secKey) return; this.secKey = key;
    for (const k of sim.cars) if (k !== c) for (const A of [k.sectorTimes, k.lastSectors]) if (A) for (let i = 0; i < 3; i++) if (A[i] > 0 && A[i] < this.secAll[i]) this.secAll[i] = A[i];
    for (let i = 0; i < 3; i++) { const t = st[i]; if (!(t > 0)) { cls(this.n.secs[i], ''); continue; } const p = t <= this.secBest[i] + 1e-6, f = p && t <= this.secAll[i] + 1e-6; cls(this.n.secs[i], f ? 'f' : p ? 'p' : 's'); if (p) this.secBest[i] = t; }
  }
  _watch(sim, c, dt) {
    if (sim.state !== 'racing') { if (this.wrong) this._drop(this.wrong), this.wrong = null; return; }
    const i = Math.floor(c.s / this.track.length * this.path.n) % this.path.n, dot = Math.cos((c.heading || 0) - this.path.heading[i]); this.wrongT = c.wrongWay || (dot < -.35 && c.speed > 4 && !c._rev) ? this.wrongT + dt : 0;
    if (this.wrongT > .7) { this.wrong = this.message('Wrong way: turn around', 'wrong', .8); } else if (this.wrong && this.wrongT === 0) { this._drop(this.wrong); this.wrong = null; }
    if (this.mode !== 'race' || this.t < (this.blueT || 0)) return; const L = this.track.length;
    for (const k of sim.cars) { if (k === c || k.retired) continue; const behind = ((c.s - k.s) % L + L) % L; if (behind < 60 && k.progress - c.progress > L * .5) { this.blueT = this.t + 6; this.flag('blue'); break; } }
  }
}
