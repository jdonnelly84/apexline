// Game sound. Everything is synthesised: see synth.js (raw loops) and music.js (original score). Works on iOS Safari over plain
// http too, because it uses looped buffers instead of an AudioWorklet (worklets need a secure origin).
import { JOBS, SR, ENGINE_REFS } from './synth.js';
import { Music } from './music.js';
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, sm = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const RAW = {}; let jobAt = 0;

export class GameAudio {
  constructor({ ctx = null } = {}) {
    this.ctx = null; this.ready = false; this.vol = { master: .9, music: .6 }; this.paused = false; this.wantMusic = null; this.raceMusic = false; this._gear = 0; this._thr = 0; this._speed = 0; this._popAt = 0; this._slip = 0; this._given = ctx; this._lastE = -1;
    if (ctx) this._boot(ctx);
  }
  // Render a few raw sounds per call; returns 0..1. Optional: call from a loading screen so unlock() is instant.
  static prepare(ms = 12) { const t = performance.now(); while (jobAt < JOBS.length && performance.now() - t < ms) { const [k, f] = JOBS[jobAt++]; RAW[k] = f(); } return jobAt / JOBS.length; }
  // Call from a tap handler. Safe to call repeatedly.
  unlock() {
    if (!this.ctx) {
      const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return false;
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {} // sound even with the ring switch on silent (iOS 17+)
      this._boot(new C({ latencyHint: 'interactive' })); const wake = () => this._wake();
      for (const e of ['pointerdown', 'touchend', 'keydown']) addEventListener(e, wake, { passive: true }); // iOS only lets a gesture revive an interrupted context
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.ctx.suspend?.().catch(() => {}); else wake(); }); addEventListener('pageshow', wake);
      this.ctx.onstatechange = () => { if (this.ctx.state === 'interrupted') this._broken = true; };
      const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 64, 22050); s.connect(this.ctx.destination); s.start();
    }
    this._wake(); return true;
  }
  _wake() { const c = this.ctx; if (c && c.state !== 'running' && c.state !== 'closed' && !(typeof document !== 'undefined' && document.hidden)) c.resume?.().catch(() => {}); }
  _boot(c) {
    this.ctx = c; const G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }; this._G = G;
    const clip = c.createWaveShaper(), cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; cv[i] = Math.abs(x) < .7 ? x : Math.sign(x) * (.7 + .27 * Math.tanh((Math.abs(x) - .7) / .27)); } clip.curve = cv; clip.connect(c.destination); // never exceeds 0.97
    this.master = G(this.vol.master ** 2, clip); const comp = c.createDynamicsCompressor(); comp.threshold.value = -15; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = .006; comp.release.value = .18; const trim = G(.8, this.master); comp.connect(trim); this.comp = comp;
    this.game = G(1, comp); this.uiBus = G(.8, this.master); this.musicBus = G(this.vol.music ** 2 * 2.4, this.master);
    this.music_ = null; this._build();
  }
  _build() { // finish synthesis in slices so the tap that starts the game does not stall
    if (this.ready) return; const done = GameAudio.prepare(this._given ? 1e9 : 14); if (done < 1) { setTimeout(() => this._build(), 0); return; }
    const c = this.ctx; this.buf = {}; for (const k in RAW) { const b = c.createBuffer(1, RAW[k].length, SR); b.copyToChannel(RAW[k], 0); this.buf[k] = b; }
    const G = this._G, t0 = c.currentTime + .02, F = (type, f, q, to) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
    const loop = (k, to, rate = 1, at = t0) => { const s = c.createBufferSource(); s.buffer = this.buf[k]; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(at); return s; };
    // player engine: 7 rpm points x (load, overrun), all locked to one crank angle
    this.engOut = G(0, this.game); this.cut = G(1, this.engOut); this.tone = F('highshelf', 2600, .7, this.cut); this.tone.gain.value = 0; this.body = F('peaking', 190, .9, this.tone); this.body.gain.value = 3;
    this.layers = ENGINE_REFS.map(r => { const on = G(0, this.body), off = G(0, this.body); return { r: RAW['on' + r].rpm, ro: RAW['off' + r].rpm, on, off, a: loop('on' + r, on, .6), b: loop('off' + r, off, .6), gv: -1, ov: -1 }; });
    // forced induction and hybrid
    this.turboG = G(0, this.game); const tn = F('bandpass', 5000, 7, this.turboG); this.turboN = tn; loop('hiss', tn, 1.2); this.turboO = c.createOscillator(); this.turboO.type = 'sine'; this.turboO.frequency.value = 5000; const tg = G(.022, this.turboG); this.turboO.connect(tg); this.turboO.start(t0);
    this.whineG = G(0, this.game); this.wh = [[1, .5], [1.5, .22], [2.98, .06]].map(([k, a]) => { const o = c.createOscillator(); o.type = k === 1 ? 'triangle' : 'sine'; o.frequency.value = 600 * k; o.connect(G(a, this.whineG)); o.start(t0); return { o, k }; });
    // road
    this.squealG = G(0, this.game); this.squealS = loop('squeal', this.squealG); this.kerbG = G(0, this.game); this.kerbS = loop('kerb', this.kerbG); this.gravelG = G(0, this.game); this.gravelS = loop('gravel', this.gravelG); this.grassG = G(0, this.game); this.grassS = loop('grass', this.grassG);
    this.windG = G(0, this.game); this.windF = F('lowpass', 500, .5, this.windG); loop('wind', this.windF); this.rainG = G(0, this.game); loop('hiss', F('lowpass', 5200, .5, this.rainG), .8);
    this.crowdG = G(0, this.game); loop('crowd', this.crowdG);
    // three rival voices
    this.riv = [0, 1, 2].map(i => { const g = G(0), p = c.createStereoPanner ? c.createStereoPanner() : G(1); g.connect(p); p.connect(this.game); const f = F('lowpass', 3000, .5, g), a = G(0, f), b = G(0, f), d = G(0, f); return { g, p, f, a, b, d, sa: loop('on7000', a, .6, t0 + i * .013), sb: loop('on10200', b, .6, t0 + i * .013), sd: loop('off8600', d, .6, t0 + i * .013), id: null, dist: 0, dop: 1, t: 0 }; });
    this.music_ = new Music(c, this.musicBus, this.buf.hiss); this.ready = true; if (this.wantMusic) this.music(this.wantMusic);
  }
  setMaster(v) { this.vol.master = v = clamp(v); if (this.ctx) this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, .03); }
  setMusic(v) { this.vol.music = v = clamp(v); if (this.ctx) this.musicBus.gain.setTargetAtTime(v * v * 2.4, this.ctx.currentTime, .08); }
  _t(p, v, tc = .025) { p.setTargetAtTime(v, this.ctx.currentTime, tc); }

  // Once per frame. rpm in rev/min, throttle 0..1, gear, speed m/s; optional brake 0..1, boost 0..1, cockpit bool.
  engine({ rpm = 4200, throttle = 0, gear = 1, speed = 0, brake = 0, boost = 0, cockpit = false } = {}) {
    if (!this.ready) return; const c = this.ctx, t = c.currentTime, L = this.layers; this._speed = speed; rpm = clamp(rpm, 3200, 13600); const dt = this._lastE < 0 ? .016 : clamp(t - this._lastE, 0, .1); this._lastE = t;
    if (this._on !== true) { this._on = true; this.engOut.gain.cancelScheduledValues(t); this.engOut.gain.setTargetAtTime(.88, t, .12); }
    if (gear !== this._gear && this._gear > 0 && gear > 0) { if (gear > this._gear) { // ignition cut, then torque returns with a crack
        this.cut.gain.cancelScheduledValues(t); this.cut.gain.setTargetAtTime(.12, t, .005); this.cut.gain.setTargetAtTime(1.12, t + .042, .007); this.cut.gain.setTargetAtTime(1, t + .1, .05); if (throttle > .5) this._pop(.34 + .22 * Math.random(), t + .038); }
      else { this.cut.gain.cancelScheduledValues(t); this.cut.gain.setTargetAtTime(.45, t, .006); this.cut.gain.setTargetAtTime(1.3, t + .035, .015); this.cut.gain.setTargetAtTime(1, t + .12, .06); this._blip = t + .13; if (rpm > 7500) this._pop(.3 + .3 * Math.random(), t + .05); } }
    this._gear = gear; const load = clamp(t < (this._blip || 0) ? Math.max(throttle, .75) : throttle); this._load = (this._load ?? load) + (load - (this._load ?? load)) * Math.min(1, dt * 22); const ld = this._load;
    // correlated layers -> linear crossfade between the two nearest rpm points
    let i = 0; while (i < L.length - 2 && rpm > L[i + 1].r) i++; const k = clamp((rpm - L[i].r) / (L[i + 1].r - L[i].r)), lv = .55 + .45 * clamp((rpm - 4000) / 8000), on = lv * (.12 + .88 * ld), off = lv * .85 * (1 - ld) ** .8;
    for (let j = 0; j < L.length; j++) { const l = L[j], w = j === i ? 1 - k : j === i + 1 ? k : 0; l.a.playbackRate.setTargetAtTime(rpm / l.r, t, .014); l.b.playbackRate.setTargetAtTime(rpm / l.ro, t, .014); const g = on * w, o = off * w; if (Math.abs(g - l.gv) > .002) { l.on.gain.setTargetAtTime(g, t, .018); l.gv = g; } if (Math.abs(o - l.ov) > .002) { l.off.gain.setTargetAtTime(o, t, .018); l.ov = o; } }
    this._t(this.tone.gain, (cockpit ? -2 : 0) + 5 * (ld - .5), .04); this._t(this.body.gain, cockpit ? 6 : 3, .1);
    // turbo spools with exhaust energy and lags the pedal
    const tgt = clamp((rpm - 4500) / 8000) * (.35 + .65 * ld); this._spool = (this._spool ?? 0) + (tgt - (this._spool ?? 0)) * Math.min(1, dt * (tgt > (this._spool ?? 0) ? 3.2 : 2)); const sp = this._spool, tf = 2300 + 5200 * sp; this._t(this.turboN.frequency, tf, .04); this._t(this.turboO.frequency, tf * 1.02, .04); this._t(this.turboG.gain, .2 * sp * sp * (ld < .2 ? 1.35 : 1), .05);
    if (this._thr > .6 && throttle < .2 && sp > .5) this._flutter(t, sp); // throttle lift: compressor sigh
    // motor-generator: harvesting under braking, deploying with boost
    const wf = 260 + speed * 21, wl = clamp(speed / 14) * (.022 + .05 * Math.max(brake, (1 - ld) * .45) + .035 * Math.max(boost, ld * .3)); for (const w of this.wh) this._t(w.o.frequency, wf * w.k, .03); this._t(this.whineG.gain, wl, .05);
    // overrun crackle
    if (throttle < .15 && rpm > 6800 && speed > 8 && t > this._popAt) { this._pop((.16 + .3 * Math.random() ** 2) * clamp((rpm - 5500) / 5000), t + Math.random() * .02); this._popAt = t + .035 + Math.random() ** 2 * .34; } this._thr = throttle;
  }
  _shot(buf, gain, at, rate = 1, to = this.game, pan = 0) { const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = buf; s.playbackRate.value = rate; g.gain.value = gain; s.connect(g); if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(to); } else g.connect(to); s.start(at); return s; }
  _pop(g, at) { this._shot(this.buf['pop' + (Math.random() * 5 | 0)], g, at, .8 + Math.random() * .5); }
  _flutter(t, sp) { if (t < (this._fl || 0)) return; this._fl = t + .8; const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.buf.hiss; f.type = 'bandpass'; f.Q.value = 2.2; f.frequency.setValueAtTime(3800, t); f.frequency.exponentialRampToValueAtTime(1100, t + .32); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.26 * sp, t + .015); g.gain.setTargetAtTime(0, t + .06, .09); s.connect(f); f.connect(g); g.connect(this.game); s.start(t, Math.random()); s.stop(t + .6); }

  // Nearby cars: [{dist (m), rpm, pan -1..1, id?, throttle?}]. The three nearest sound; Doppler comes from the change of distance.
  rivals(list) {
    if (!this.ready) return; const t = this.ctx.currentTime, V = this.riv, near = this._near ??= [null, null, null]; near[0] = near[1] = near[2] = null;
    for (const r of list) { if (!(r.dist < 160)) continue; let x = r; for (let i = 0; i < 3; i++) if (!near[i] || x.dist < near[i].dist) { const q = near[i]; near[i] = x; x = q; if (!x) break; } }
    for (const v of V) v.hit = null; for (let i = 0; i < 3; i++) { const r = near[i]; if (!r) continue; r._k = r.id ?? i; for (const v of V) if (v.id === r._k && !v.hit) { v.hit = r; near[i] = null; break; } }
    for (let i = 0; i < 3; i++) { const r = near[i]; if (!r) continue; for (const v of V) if (!v.hit) { v.hit = r; v.id = r._k; v.dist = r.dist; v.dop = 1; break; } }
    for (const v of V) { const r = v.hit; if (!r) { if (v.id !== null) { v.g.gain.setTargetAtTime(0, t, .08); v.id = null; } continue; } const dt = t - v.t; v.t = t;
      if (dt > .001 && dt < .25) { const vr = clamp((r.dist - v.dist) / dt, -75, 75), d = clamp(343 / (343 + vr), .8, 1.28); v.dop += (d - v.dop) * Math.min(1, dt * 9); } v.dist = r.dist;
      const rpm = clamp(r.rpm || 9000, 3500, 13400) * v.dop, th = r.throttle ?? .85, k = sm(7200, 9900, rpm), g = .62 / (1 + (r.dist / 7) ** 1.25) * (1 - sm(110, 160, r.dist)); v.sa.playbackRate.setTargetAtTime(rpm / 7000, t, .03); v.sb.playbackRate.setTargetAtTime(rpm / 10200, t, .03); v.sd.playbackRate.setTargetAtTime(rpm / 8600, t, .03);
      this._t(v.a.gain, (1 - k) * th, .05); this._t(v.b.gain, k * th, .05); this._t(v.d.gain, 1 - th, .05); this._t(v.g.gain, g, .05); this._t(v.f.frequency, 900 + 9000 / (1 + r.dist / 14), .06); if (v.p.pan) this._t(v.p.pan, clamp(r.pan || 0, -1, 1) * .85, .05); }
  }
  // slip 0..1, surface: 'asphalt'|'runoff'|'pit'|'kerb'|'grass'|'gravel' or runoff code 0 grass 1 gravel 2 asphalt; wet 0..1
  tyre(slip = 0, surface = 'asphalt', wet = this._wet || 0) {
    if (!this.ready) return; const s = surface === 0 ? 'grass' : surface === 1 ? 'gravel' : surface, v = this._speed, hard = s !== 'grass' && s !== 'gravel', mv = clamp(v / 12); this._slip += (slip - this._slip) * .35; const q = this._slip;
    this._t(this.squealG.gain, hard ? sm(.22, .95, q) * .42 * mv * (1 - wet * .85) : 0, .05); this._t(this.squealS.playbackRate, .84 + .22 * q + .1 * clamp(v / 80), .06);
    this._t(this.kerbG.gain, s === 'kerb' ? .8 * clamp(v / 18) : 0, .018); this._t(this.kerbS.playbackRate, clamp(v / 38, .25, 2.1), .03); this._t(this.gravelG.gain, s === 'gravel' ? .9 * clamp(v / 14) : 0, .04); this._t(this.gravelS.playbackRate, .7 + clamp(v / 80) * .6, .05); this._t(this.grassG.gain, s === 'grass' ? .75 * clamp(v / 16) : 0, .04); this._t(this.grassS.playbackRate, .7 + clamp(v / 70) * .6, .05);
    this._t(this.rainG.gain, wet * (.05 + .2 * clamp(v / 70)), .1);
  }
  setWet(w) { this._wet = w; }
  wind(speed = 0) { if (!this.ready) return; const k = clamp(speed / 95); this._t(this.windG.gain, .5 * k * k, .08); this._t(this.windF.frequency, 260 + 2600 * k * k, .08); }
  crowd(level = 0) { if (this.ready) this._t(this.crowdG.gain, clamp(level) * .5, .5); }
  impact(v = 5) { if (!this.ready) return; const t = this.ctx.currentTime; if (t < (this._imp || 0)) return; this._imp = t + .09; const k = clamp(v / 16, .06, 1); this._shot(this.buf.impact, .25 + .85 * k, t, 1.45 - .6 * k + Math.random() * .1); }

  _tone(f, at, dur, g, type = 'sine', f2 = f, to = this.uiBus) { const c = this.ctx, o = c.createOscillator(), e = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, at); if (f2 !== f) o.frequency.exponentialRampToValueAtTime(f2, at + dur * .8); e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(g, at + .004); e.gain.setTargetAtTime(0, at + dur * .35, dur * .22); o.connect(e); e.connect(to); o.start(at); o.stop(at + dur * 1.9); }
  ui(name = 'tap') {
    if (!this.ready) return; const t = this.ctx.currentTime + .002, n = (f, d, l, g = .14, ty, f2) => this._tone(f, t + d, l, g, ty, f2);
    switch (name) {
      case 'back': n(520, 0, .09, .13, 'triangle', 390); break;
      case 'confirm': n(494, 0, .1, .13, 'triangle'); n(740, .06, .2, .14, 'triangle'); break;
      case 'select': case 'toggle': n(880, 0, .05, .09, 'triangle'); break;
      case 'slide': n(1250, 0, .025, .05); break;
      case 'error': n(196, 0, .13, .16, 'square', 180); n(185, .12, .18, .14, 'square', 165); break;
      case 'warning': n(622, 0, .11, .13, 'square'); n(622, .16, .11, .13, 'square'); break;
      case 'penalty': n(415, 0, .16, .15, 'square'); n(311, .17, .3, .15, 'square'); break;
      case 'lap': n(988, 0, .1, .1); n(1319, .08, .2, .1); break;
      case 'best': n(784, 0, .1, .12); n(988, .08, .1, .12); n(1480, .16, .35, .13); break;
      case 'message': n(1109, 0, .06, .07); n(1109, .09, .1, .07); break;
      case 'win': [523, 659, 784, 988, 1319].forEach((f, i) => n(f, i * .09, .5, .11, 'triangle')); break;
      case 'overtake': n(330, 0, .25, .09, 'sawtooth', 990); break;
      default: n(700, 0, .045, .11, 'triangle', 620); this._shot(this.buf.hiss, .05, t, 1.6, this.uiBus).stop(t + .012);
    }
  }
  // n = 1..5 as each red light comes on, or 'go'
  lights(n) {
    if (!this.ready) return; const t = this.ctx.currentTime + .002; if (n === 'go') { this._tone(1046, t, .55, .2, 'triangle'); this._tone(1568, t, .55, .12); this._tone(98, t, .4, .3, 'sine', 49); this._shot(this.buf.hiss, .16, t, 1, this.uiBus).stop(t + .05); return; }
    const f = 392 * 2 ** ((clamp(n, 1, 5) - 1) / 12); this._tone(f, t, .2, .2, 'triangle'); this._tone(f * 2, t, .12, .06); this._tone(140, t, .09, .22, 'sine', 70); // relay thunk + tone, a semitone higher each time
  }
  // 'menu' | 'results' | 'race' | null. 'race' stays silent unless setRaceMusic(true).
  music(name) { this.wantMusic = name; if (!this.ready) return; const n = name === 'race' && !this.raceMusic ? null : name; if (n) this.music_.play(n); else this.music_.stop(); }
  setRaceMusic(on) { this.raceMusic = on; if (this.wantMusic === 'race') this.music('race'); }
  // Fade all in-game sound (menus and music keep playing).
  pause(b) { this.paused = b; if (this.ctx) this.game.gain.setTargetAtTime(b ? 0 : 1, this.ctx.currentTime, b ? .04 : .12); }
  // Silence the car, rivals and crowd when leaving a session.
  stopAll() { if (!this.ready) return; const t = this.ctx.currentTime; this._on = false; this._gear = 0; this._lastE = -1; this._slip = 0; for (const g of [this.engOut, this.turboG, this.whineG, this.squealG, this.kerbG, this.gravelG, this.grassG, this.windG, this.rainG, this.crowdG, ...this.riv.map(v => v.g)]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .08); } for (const v of this.riv) v.id = null; }
}
