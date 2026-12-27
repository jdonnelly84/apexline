// Original generative music for menus and results. A seeded sequencer over WebAudio nodes; every 32 bars the figure is redrawn.
const hz = m => 440 * 2 ** ((m - 69) / 12);
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// chords: [bass, voicing...] as midi notes; scale used by the plucked figure
const TUNES = {
  menu: { bpm: 88, bars: [[38, 57, 60, 64, 65], [38, 57, 60, 64, 65], [34, 53, 57, 60, 62], [34, 53, 57, 60, 65], [41, 55, 57, 60, 64], [41, 55, 57, 60, 64], [36, 52, 55, 59, 62], [33, 52, 55, 57, 62]], scale: [62, 64, 65, 69, 72, 74, 76, 77], drums: .8, pad: 1, seed: 11 },
  results: { bpm: 102, bars: [[43, 55, 59, 62, 66], [45, 57, 61, 64, 66], [40, 55, 59, 62, 64], [42, 57, 61, 64, 69], [36, 55, 59, 64, 66], [38, 54, 57, 62, 66], [43, 55, 59, 62, 69], [38, 54, 57, 61, 64]], scale: [67, 69, 71, 74, 76, 78, 81, 83], drums: 1, pad: .8, seed: 29 },
  race: { bpm: 124, bars: [[38, 57, 62, 65], [38, 57, 62, 65], [36, 55, 60, 64], [34, 53, 58, 62]], scale: [62, 65, 67, 69, 72, 74, 77, 79], drums: 1.2, pad: .5, seed: 47 }
};
export class Music {
  constructor(ctx, out, noiseBuf) { this.c = ctx; this.out = out; this.nb = noiseBuf; this.name = null; this.timer = 0; }
  play(name) {
    if (name === this.name) return; this.stop(); const T = TUNES[name]; if (!T) return; const c = this.c; this.name = name; this.T = T; this.step = 0; this.next = c.currentTime + .08;
    const g = this.g = c.createGain(); g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(1, c.currentTime + 1.2); g.connect(this.out);
    // dotted-eighth echo, one tap each side
    const s8 = 60 / T.bpm / 2, d = this.d = c.createDelay(1.5), f = c.createGain(), lp = c.createBiquadFilter(), w = c.createGain(); d.delayTime.value = s8 * 1.5; f.gain.value = .38; lp.type = 'lowpass'; lp.frequency.value = 2200; w.gain.value = .42; d.connect(lp); lp.connect(f); f.connect(d); lp.connect(w); w.connect(g); this.send = d;
    this.duck = c.createGain(); this.duck.connect(g); this._figure(0); this.timer = setInterval(() => this.pump(), 90); this.pump();
  }
  stop(fade = .7) { if (!this.name) return; clearInterval(this.timer); const g = this.g, t = this.c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, fade / 3); setTimeout(() => g.disconnect(), fade * 1000 + 2500); this.name = null; }
  _figure(k) { // an A A B A plucked line, 16 steps each
    const r = rng(this.T.seed + k * 13), mk = () => { let p = 2 + (r() * 3 | 0); return Array.from({ length: 16 }, (_, i) => { const on = i % 4 === 0 ? .8 : i % 2 === 0 ? .55 : .3; if (r() > on) return -1; p = Math.max(0, Math.min(7, p + [-2, -1, -1, 1, 1, 2, 3][r() * 7 | 0])); return p; }); }; const a = mk(), b = mk(); this.fig = [a, a, b, a]; }
  pump(until = this.c.currentTime + .45) { // schedule sixteenths a little ahead of the clock
    const s16 = 60 / this.T.bpm / 4; if (this.next < this.c.currentTime - .5) this.next = this.c.currentTime + .05; // resumed after an interruption
    while (this.next < until) { this._step(this.step, this.next + (this.step % 2 ? s16 * .1 : 0), s16); this.step++; this.next += s16; } }
  _env(t, a, peak, d, out) { const g = this.c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setTargetAtTime(0, t + a, d); g.connect(out); return g; }
  _osc(type, f, t, end, to, det = 0) { const o = this.c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = det; o.connect(to); o.start(t); o.stop(end); return o; }
  _noise(t, dur, f, q, peak, type = 'highpass') { const s = this.c.createBufferSource(), b = this.c.createBiquadFilter(); s.buffer = this.nb; b.type = type; b.frequency.value = f; b.Q.value = q; s.connect(b); b.connect(this._env(t, .001, peak, dur, this.g)); s.start(t, (t * 7.3) % 1); s.stop(t + dur * 6); }
  _step(n, t, s) {
    const T = this.T, c = this.c, bar = Math.floor(n / 16), q = n % 16, ch = T.bars[bar % T.bars.length], sec = Math.floor(bar / 8), full = sec > 0, brk = sec % 4 === 3; if (n && n % (16 * 32) === 0) this._figure(bar / 32);
    if (q === 0) { // pad
      const L = s * 16, f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .6; f.frequency.setValueAtTime(420, t); f.frequency.linearRampToValueAtTime(1250 + 350 * Math.sin(bar * .7), t + L * .55); f.frequency.linearRampToValueAtTime(500, t + L * 1.1); const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.034 * T.pad, t + .5); g.gain.setValueAtTime(.034 * T.pad, t + L * .85); g.gain.linearRampToValueAtTime(0, t + L + .55); f.connect(g); g.connect(this.duck); for (const m of ch.slice(1)) { this._osc('sawtooth', hz(m), t, t + L + .6, f, -6); this._osc('triangle', hz(m), t, t + L + .6, f, 7); } }
    if (full && (q === 0 || q === 6 || q === 10 || (q === 14 && bar % 2))) { const m = ch[0] + (q === 14 ? 7 : 0), e = this._env(t, .008, .17, s * 1.6, this.g), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; lp.connect(e); this._osc('triangle', hz(m), t, t + s * 9, lp); this._osc('sine', hz(m), t, t + s * 9, e); }
    const k = this.fig[bar % 4][q]; if (k >= 0) { const m = T.scale[k], e = this._env(t, .003, .06, .13, this.g); e.connect(this.send); const mod = c.createGain(); mod.gain.setValueAtTime(hz(m) * 1.4, t); mod.gain.setTargetAtTime(0, t, .05); const o = this._osc('sine', hz(m), t, t + .9, e); mod.connect(o.frequency); this._osc('sine', hz(m) * 2.001, t, t + .9, mod); }
    if (full && !brk) { const D = T.drums; if (q === 0 || q === 8 || (q === 11 && bar % 4 === 3)) { const e = this._env(t, .002, .3 * D, .085, this.g), o = this._osc('sine', 118, t, t + .5, e); o.frequency.setTargetAtTime(44, t, .028); this.duck.gain.setTargetAtTime(.62, t, .01); this.duck.gain.setTargetAtTime(1, t + .09, .09); }
      if (q === 4 || q === 12) { this._noise(t, .045, 1700, .8, .075 * D, 'bandpass'); const e = this._env(t, .001, .05 * D, .03, this.g); this._osc('triangle', 410, t, t + .2, e); } if (q % 2 === 0) this._noise(t, q % 4 === 2 ? .03 : .013, 8200, .7, (q % 4 === 2 ? .035 : .02) * D); }
  }
}
