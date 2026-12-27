// Player input: tilt, touch, keyboard and gamepad, merged into one {steer,throttle,brake,aero,overtake}.
// The tilt maths is pure and exported so it can be tested in node.
import { clamp, smooth } from './util.js';
const D = Math.PI / 180;

// ---------- tilt maths ----------
// "Up" (opposite of gravity) in device axes, from DeviceOrientation angles in degrees.
export function upFromOrientation(beta, gamma, o = {}) {
  const b = beta * D, g = gamma * D, cb = Math.cos(b);
  o.x = -cb * Math.sin(g); o.y = Math.sin(b); o.z = cb * Math.cos(g); return o;
}
// From accelerationIncludingGravity. The spec reports +g on z when face up; iOS reports the opposite sign.
export function upFromAcceleration(ax, ay, az, iosSign, o = {}) {
  const l = Math.hypot(ax, ay, az) || 1, k = (iosSign ? -1 : 1) / l; o.x = ax * k; o.y = ay * k; o.z = az * k; return o;
}
// Device axes -> screen axes. angle = how far the device is turned anticlockwise (90: top edge points left).
export function toScreen(up, angle, o = {}) {
  const c = Math.cos(angle * D), s = Math.sin(angle * D);
  o.r = up.x * c - up.y * s; o.u = up.x * s + up.y * c; o.n = up.z; return o;
}
// Angle between the screen plane and horizontal: 0 = flat on a table, 90 = upright.
export const pitchOf = v => Math.acos(clamp(Math.abs(v.n), 0, 1)) / D;
// 1 when the phone is held flat (roll about the screen normal is invisible to gravity, so use how far
// the right edge dips instead); 0 from 30 degrees up, where the true roll about the normal is exact.
export const flatness = pitch => 1 - smooth(10, 30, pitch);
// Steering roll in degrees, + = clockwise = right.
export function rollOf(v, flat) {
  if (flat <= 0) return Math.atan2(-v.r, v.u) / D;
  const k = flat * v.n; return Math.atan2(-v.r, Math.hypot(v.u, k)) / D;
}
export const wrapDeg = a => { a = (a + 180) % 360; return a < 0 ? a + 180 : a - 180; };
// Roll angle -> -1..1. sensitivity/deadZone/curve are the 0..1 sliders.
export const fullLockDeg = sens => 46 - 30 * clamp(sens, 0, 1);
export function shape(deg, { sensitivity = .5, deadZone = .15, curve = .4, invert = false } = {}) {
  const x = Math.abs(deg), dz = deadZone * 6, lock = fullLockDeg(sensitivity);
  const k = clamp((x - dz) / (lock - dz), 0, 1);
  return Math.sign(deg) * Math.pow(k, 1 + curve) * (invert ? -1 : 1) || 0;
}
// One Euro filter: heavy smoothing while still, almost none while moving, so no added lag in quick corrections.
export class OneEuro {
  constructor() { this.reset(); }
  reset() { this.x = null; this.dx = 0; }
  step(x, dt, smoothing = .35) {
    if (this.x == null || !(dt > 0)) { this.x ??= x; return this.x; }
    const a = f => { const r = 2 * Math.PI * f * dt; return r / (r + 1); };
    this.dx += a(3) * ((x - this.x) / dt - this.dx);
    const fc = 9 - 7.5 * clamp(smoothing, 0, 1) + .12 * Math.abs(this.dx);
    return this.x += a(fc) * (x - this.x);
  }
}

export class TiltSteer {
  constructor(opts) { this.opts = opts; this.filter = new OneEuro(); this.v = { r: 0, u: 1, n: 0 }; this.up = {}; this.pitch = null; this.flip = 0; this.upside = 0; this.has = false; this.deg = 0; this.raw = 0; this.out = 0; }
  // Feed one sensor reading.
  feed(up, angle, dt = 1 / 60) {
    const v = toScreen(up, angle + this.flip, this.v);
    // If the reported screen angle is wrong by half a turn the image "up" points at the floor. Correct it.
    if (v.u < -.5) { if ((this.upside += dt) > 1) { this.flip = this.flip ? 0 : 180; this.upside = 0; this.filter.reset(); toScreen(up, angle + this.flip, v); } } else this.upside = 0;
    const p = pitchOf(v);
    this.pitch = this.pitch == null ? p : this.pitch + (p - this.pitch) * Math.min(1, dt / 2.5); // follows a slow change of hold
    this.raw = rollOf(v, flatness(this.pitch)); this.has = true;
  }
  // Make the current hold "straight ahead".
  calibrate() { if (!this.has) return false; this.pitch = pitchOf(this.v); this.raw = rollOf(this.v, flatness(this.pitch)); this.opts.cal = Math.abs(this.raw) < 60 ? +this.raw.toFixed(2) : 0; this.filter.reset(); return true; }
  steer(dt) {
    if (!this.has) return 0;
    this.deg = this.filter.step(wrapDeg(this.raw - (this.opts.cal || 0)), dt, this.opts.smoothing);
    return this.out = shape(this.deg, this.opts);
  }
}

// ---------- device ----------
export const TILT_HELP = {
  denied: { title: 'Motion access is off', text: 'Your iPhone was told not to share motion with Apexline, so tilt steering cannot work yet.',
    steps: ['Close Apexline fully: swipe up and hold, then flick it away.', 'Open it again, tap to start and choose Allow.', 'Still blocked? In iPhone Settings, open Apps, Safari, Advanced, Website Data, and remove this site. Your career is stored there, so export it first.'] },
  insecure: { title: 'Tilt needs a secure address', text: 'iPhone only shares motion with pages that start with https.', steps: ['Open the game from its https address and add that one to your Home Screen.'] },
  unavailable: { title: 'No tilt sensor here', text: 'This device or browser does not offer motion data.', steps: ['Use touch steering, a keyboard or a gamepad instead.'] },
  nosensor: { title: 'No motion data yet', text: 'Access was allowed but the sensor is silent.', steps: ['Move the phone a little and try again.', 'If it stays silent, close Apexline fully and open it again.'] },
};
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function screenAngle() {
  if (typeof window.orientation === 'number') return window.orientation; // 90 = top edge left, -90 = top edge right
  return screen.orientation ? screen.orientation.angle : 90;
}

export class Input {
  constructor({ settings, onAction } = {}) {
    this.settings = settings || { control: 'tilt', tilt: {} }; this.onAction = onAction || (() => { });
    this.tilt = new TiltSteer(this.settings.tilt); this.tiltStatus = 'idle'; // idle | ok | denied | insecure | unavailable | nosensor
    this.state = { steer: 0, throttle: 0, brake: 0, aero: false, overtake: false, source: 'none' };
    this.keys = new Set(); this.keySteer = 0; this.keyThr = 0; this.keyBrk = 0;
    this.touch = { throttle: 0, brake: 0, steer: 0, left: false, right: false }; this.btnSteer = 0;
    this.aero = false; this.overtake = false; this.pads = {}; this.enabled = true; this.touched = false;
    this._bindKeys();
  }
  // Must be called straight from a tap: iOS refuses to show the prompt otherwise, so nothing may be awaited first.
  requestTilt() {
    if (this.tiltStatus === 'ok') return Promise.resolve(true);
    const O = window.DeviceOrientationEvent, M = window.DeviceMotionEvent, set = s => (this.tiltStatus = s, s === 'ok');
    if (!window.isSecureContext) return Promise.resolve(set('insecure'));
    if (!O && !M) return Promise.resolve(set('unavailable'));
    const asks = [];
    for (const E of [O, M]) if (E && typeof E.requestPermission === 'function') { try { asks.push(E.requestPermission()); } catch { asks.push(Promise.resolve('denied')); } }
    return Promise.allSettled(asks).then(r => {
      if (r.length && !r.some(x => x.value === 'granted')) return set('denied');
      this._listen();
      return new Promise(done => { const t0 = performance.now(); const poll = () => this.tilt.has ? done(set('ok')) : performance.now() - t0 > 1500 ? done(set(asks.length ? 'nosensor' : 'unavailable')) : setTimeout(poll, 50); poll(); });
    });
  }
  _listen() {
    if (this._on) return; this._on = true; const ios = isIOS(), up = {}; let last = 0, oriented = false;
    const feed = () => { const t = performance.now(), dt = last ? clamp((t - last) / 1000, .001, .1) : 1 / 60; last = t; this.tilt.feed(up, screenAngle(), dt); if (this.tiltStatus === 'nosensor') this.tiltStatus = 'ok'; };
    window.addEventListener('deviceorientation', e => { if (e.beta == null || e.gamma == null) return; oriented = true; upFromOrientation(e.beta, e.gamma, up); feed(); });
    window.addEventListener('devicemotion', e => { const a = e.accelerationIncludingGravity; if (oriented || !a || a.x == null) return; upFromAcceleration(a.x, a.y, a.z, ios, up); feed(); });
  }
  calibrate() { return this.tilt.calibrate(); }
  get steering() { return this.settings.control === 'tilt' && this.tiltStatus !== 'ok' ? 'drag' : this.settings.control; }
  reset() { this.aero = this.overtake = false; this.touch.throttle = this.touch.brake = this.touch.steer = 0; this.touch.left = this.touch.right = false; this.keySteer = this.btnSteer = this.keyThr = this.keyBrk = 0; this.keys.clear(); this.tilt.filter.reset(); this._paint(); }

  // ---------- touch controls ----------
  // Builds the on-screen controls inside `el`. Zones are far larger than the drawn pedals.
  mount(el) {
    this.unmount(); this.root = el; const mk = (c, html = '') => { const n = document.createElement('div'); n.className = c; n.innerHTML = html; el.append(n); return n; };
    const mode = this.mode = this.steering, side = mode !== 'tilt'; el.dataset.steer = mode; el.dataset.swap = this.settings.pedals === 'swapped' ? 1 : 0;
    const pedal = (k, label) => { const z = mk(`zone zone-${k}`, `<div class="pedal pedal-${k}"><i></i><b>${label}</b></div>`); const p = z.firstChild; this.pads[k] = p;
      this._track(z, (e, down) => { if (!down) return this._pedal(k, 0); const r = p.getBoundingClientRect(); this._pedal(k, this.simple ? 1 : clamp(1.12 - (e.clientY - r.top) / r.height, .12, 1)); }); };
    pedal('brake', 'Brake'); pedal('throttle', 'Power');
    if (mode === 'drag') { const z = mk('zone zone-steer', '<div class="slide"><i></i></div>'), dot = z.querySelector('i'); let x0 = null;
      this._track(z, (e, down, first) => { if (first) x0 = e.clientX; const w = 92; this.touch.steer = down ? clamp((e.clientX - x0) / w, -1, 1) : 0; if (down && Math.abs(e.clientX - x0) > w) x0 = e.clientX - Math.sign(e.clientX - x0) * w; dot.style.transform = `translateX(${this.touch.steer * 62}px)`; }); }
    if (mode === 'buttons') for (const k of ['left', 'right']) { const z = mk(`zone turn turn-${k}`, `<svg viewBox="0 0 40 40"><path d="${k === 'left' ? 'M26 8 13 20l13 12' : 'M14 8l13 12-13 12'}"/></svg>`); this._track(z, (e, down) => { this.touch[k] = down; z.classList.toggle('on', down); }); }
    el.classList.toggle('side', side); this._paint(); return this;
  }
  unmount() { if (this.root) this.root.replaceChildren(); this.root = null; this.pads = {}; }
  _track(z, fn) {
    let id = null; const end = e => { if (e.pointerId !== id) return; id = null; fn(e, false); };
    z.addEventListener('pointerdown', e => { e.preventDefault(); if (id != null) return; id = e.pointerId; this.touched = true; try { z.setPointerCapture(id); } catch { } fn(e, true, true); });
    z.addEventListener('pointermove', e => { if (e.pointerId === id) fn(e, true); }); z.addEventListener('pointerup', end); z.addEventListener('pointercancel', end); z.addEventListener('lostpointercapture', end);
  }
  // Simple pedals are only ever on or off; the car works out how much power or braking it can use.
  get simple() { return this.settings.pedalStyle !== 'pressure'; }
  _pedal(k, v) { this.touch[k] = v; if (k === 'brake' && v > .2) this.aero = this.overtake = false; this._paint(); }
  _paint() { for (const k of ['throttle', 'brake']) { const p = this.pads[k]; if (p) { const v = Math.round(this.touch[k] * 20) / 20; if (p._v !== v) { p._v = v; p.firstChild.style.transform = `scaleY(${v})`; p.classList.toggle('on', v > 0); } } } }
  toggleAero() { this.aero = !this.aero; } toggleOvertake() { this.overtake = !this.overtake; }

  // ---------- keyboard and gamepad ----------
  _bindKeys() {
    if (typeof window === 'undefined') return;
    const act = { KeyP: 'pause', Escape: 'pause', KeyC: 'camera', KeyR: 'reset' };
    window.addEventListener('keydown', e => { if (!this.enabled || /INPUT|TEXTAREA/.test(e.target.tagName)) return; if (e.repeat) return; if (act[e.code]) this.onAction(act[e.code]); if (e.code === 'Space') this.toggleAero(); if (e.code.startsWith('Shift')) this.toggleOvertake(); this.keys.add(e.code); if (/Arrow|Space/.test(e.code)) e.preventDefault(); });
    window.addEventListener('keyup', e => this.keys.delete(e.code)); window.addEventListener('blur', () => this.keys.clear());
  }
  _pad(o) {
    const p = navigator.getGamepads && [...navigator.getGamepads()].find(g => g && g.connected); if (!p) return false;
    const x = p.axes[0] || 0, b = i => p.buttons[i] ? p.buttons[i].value || +p.buttons[i].pressed : 0, prev = this._pb || (this._pb = []);
    const hit = i => { const n = b(i) > .5, r = n && !prev[i]; prev[i] = n; return r; };
    if (hit(0)) this.toggleAero(); if (hit(2)) this.toggleOvertake(); if (hit(3)) this.onAction('camera'); if (hit(9)) this.onAction('pause'); if (hit(8)) this.onAction('reset');
    const k = clamp((Math.abs(x) - .08) / .92, 0, 1), steer = Math.sign(x) * k ** 1.5; if (!k && b(7) < .03 && b(6) < .03) return false;
    if (k) o.steer = steer; o.throttle = Math.max(o.throttle, b(7)); o.brake = Math.max(o.brake, b(6)); o.source = 'gamepad'; return true;
  }
  // One frame of input. The returned object is reused.
  sample(dt) {
    const o = this.state, K = this.keys, T = this.touch, any = (...c) => c.some(k => K.has(k)); o.steer = 0; o.source = this.steering;
    if (o.source === 'tilt') o.steer = this.tilt.steer(dt);
    else if (o.source === 'drag') o.steer = Math.sign(T.steer) * Math.abs(T.steer) ** 1.4;
    const ramp = (v, to, up, down) => { const r = (Math.abs(to) > Math.abs(v) || to * v < 0 ? up : down) * dt; return v + clamp(to - v, -r, r); };
    if (o.source === 'buttons') o.steer = this.btnSteer = ramp(this.btnSteer, (T.right ? 1 : 0) - (T.left ? 1 : 0), 3, 6);
    const kd = (any('ArrowRight', 'KeyD') ? 1 : 0) - (any('ArrowLeft', 'KeyA') ? 1 : 0);
    this.keySteer = ramp(this.keySteer, kd, 3, 6); if (kd || Math.abs(this.keySteer) > .01) { o.steer = this.keySteer; o.source = 'keys'; }
    this.keyThr = ramp(this.keyThr, any('ArrowUp', 'KeyW') ? 1 : 0, 6, 10); this.keyBrk = ramp(this.keyBrk, any('ArrowDown', 'KeyS') ? 1 : 0, 5, 10);
    o.throttle = Math.max(T.throttle > .9 ? 1 : T.throttle, this.keyThr); o.brake = Math.max(T.brake, this.keyBrk); this._pad(o); o.simple = this.simple && o.source !== 'gamepad';
    if (o.brake > .2) this.aero = this.overtake = false; // both modes end as soon as you brake
    o.steer = clamp(o.steer, -1, 1); o.aero = this.aero; o.overtake = this.overtake; return o;
  }
}
