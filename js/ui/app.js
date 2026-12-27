// UI shell: screen router, dialogs, toasts and session flow. Screens live in screens.js and career-screens.js.
import { h, fmtTime } from './util.js';
import { Hud } from './hud.js';
import { Input, TILT_HELP } from './input.js';
import { loadSettings, saveSettings, DEFAULTS, mergeKnown, recordTime } from './settings.js';
import { SaveStore } from './career.js';
import { classification } from './results.js';
import { icon } from './art.js';
import { SCREENS } from './screens.js';
import { CAREER_SCREENS } from './career-screens.js';
export { loadSettings, saveSettings, DEFAULTS, Input };

export class UI {
  // opts: onStartSession(cfg), onQuit(), onPause(), onResume(), and optionally onRestart(cfg), onCamera(mode), onReset(),
  // onSettings(settings), onPit(compound), settings, audio, input, simulateSession, calendar.
  constructor(root, opts = {}) {
    this.root = root; this.o = opts; this.settings = opts.settings || loadSettings(); this.audio = opts.audio || null; this.stack = []; this.current = null; this.career = null; this.slot = null; this.cfg = null; this.inSession = false;
    this.store = new SaveStore(); this.simulate = opts.simulateSession || null;
    this.input = opts.input || new Input({ settings: this.settings }); this.input.onAction = a => this.action(a);
    this.hud = new Hud(root, { settings: this.settings, input: this.input, onPause: () => this.pause(), onCamera: () => this.action('camera'), onReset: () => this.action('reset'), onPit: opts.onPit });
    this.layer = h('div', { style: { position: 'absolute', inset: '0', pointerEvents: 'none' } }); this.toasts = h('div.toasts');
    root.append(this.layer, this.toasts, h('div.rotate', icon('rotate', 64), h('h1', 'Turn your phone sideways'), h('p', 'Screen not turning? Swipe down from the top right corner and switch off the rotation lock.')));
    this.ready = Promise.all([opts.calendar || fetch('tracks/calendar.json').then(r => r.json()), this.simulate || import('../sim/race.js').then(m => { this.simulate = m.simulateSession || null; }).catch(() => { })]).then(([c]) => { this.calendar = c; return c; });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.inSession && this.current !== 'pause') this.pause(); });
    document.addEventListener('gesturestart', e => e.preventDefault());
  }
  sound(n) { try { this.audio?.ui?.(n); } catch { } }
  setSetting(path, v) { const k = path.split('.'), last = k.pop(); let o = this.settings; for (const p of k) o = o[p]; o[last] = v; this.save(); return v; }
  save() { if (!saveSettings(this.settings) && !this._warned) { this._warned = true; this.toast('Settings cannot be stored. Check that private browsing is off.'); } this.o.onSettings?.(this.settings); }

  // ---------- screens ----------
  show(name, data) { const S = SCREENS[name] || CAREER_SCREENS[name]; if (!S) throw new Error('No screen: ' + name); if (['title', 'menu', 'results', 'careerHub'].includes(name)) this.stack.length = 0; else if (this.current && this.current !== name && !['loading', 'pause'].includes(name)) this.stack.push([this.current, this.data]); return this._render(name, data); }
  _render(name, data) {
    this.leave?.(); this.leave = null; this.current = name; this.data = data; const el = (SCREENS[name] || CAREER_SCREENS[name])(this, data || {}); el.dataset.screen = name; this.layer.replaceChildren(el); el.style.pointerEvents = 'auto'; return el;
  }
  refresh() { const y = this.layer.querySelector('.scroll')?.scrollTop; this._render(this.current, this.data); const s = this.layer.querySelector('.scroll'); if (s && y) s.scrollTop = y; }
  back() { this.sound('back'); const b = this.stack.pop(); if (b) this._render(b[0], b[1]); else if (this.inSession) this._render('pause'); else this._render('menu'); }
  clear() { this.leave?.(); this.leave = null; this.current = null; this.stack.length = 0; this.layer.replaceChildren(); }
  progress(k, text) { const b = this.layer.querySelector('.load .bar2 i'), t = this.layer.querySelector('.load .lt'); if (b) b.style.transform = `scaleX(${k})`; if (t && text) t.textContent = text; }
  toast(text, ms = 3200) { const t = h('div.toast', text); this.toasts.append(t); while (this.toasts.children.length > 2) this.toasts.firstChild.remove(); setTimeout(() => t.remove(), ms); }
  // actions: [{text, kind:'go'|'warn'|'', run}]. Resolves with nothing; `run` may return false to stay open.
  dialog(title, body, actions = [{ text: 'OK', kind: 'go' }]) {
    const close = () => d.remove(), d = h('div.dlg', h('div', h('h2', title), ...[].concat(body).map(b => typeof b === 'string' ? h('p', b) : b), h('div.foot', actions.map(a => h('button.btn', { class: a.kind || '', onclick: () => { this.sound('tap'); if (a.run?.() !== false) close(); } }, a.text))))); d.style.pointerEvents = 'auto'; this.layer.append(d); return close;
  }

  // ---------- tilt ----------
  // Call from inside a tap handler.
  askTilt(then) { const p = this.input.requestTilt(); p.then(ok => { this.hud.apply && this.hud.sim && this.hud.apply(); if (!ok) this.tiltProblem(then); else then?.(true); }); return p; }
  tiltProblem(then) {
    const H = TILT_HELP[this.input.tiltStatus] || TILT_HELP.unavailable, touch = () => { this.setSetting('control', 'drag'); then?.(false); };
    this.dialog(H.title, [H.text, h('ol.steps', H.steps.map(s => h('li', s)))], [{ text: 'Use touch steering', kind: 'go', run: touch }, ...(['denied', 'nosensor'].includes(this.input.tiltStatus) ? [{ text: 'Try again', run: () => { this.askTilt(then); } }] : [])]);
  }

  // ---------- sessions ----------
  start(cfg) { this.cfg = cfg; this.show('loading', { trackId: cfg.trackId, cfg }); this.o.onStartSession?.(cfg); }
  // Called by the game once the world is ready.
  sessionReady(ctx) { this.clear(); this.hud.el.classList.remove('dim'); this.inSession = true; this.hud.show({ cfg: this.cfg, ...ctx }); }
  pause() { if (!this.inSession || this.current === 'pause') return; this.o.onPause?.(); this.input.reset(); this.hud.el.classList.add('dim'); this.show('pause'); }
  resume() { this.clear(); this.hud.el.classList.remove('dim'); this.input.reset(); this.hud.apply(); this.o.onResume?.(); }
  restart() { const c = this.cfg; this._endSession(); this.cfg = c; this.show('loading', { trackId: c.trackId, cfg: c }); this.o.onRestart ? this.o.onRestart(c) : this.o.onStartSession?.(c); }
  quit(to) { const c = this.cfg; this._endSession(); this.o.onQuit?.(); if (to) this.show(to); else if (c?.careerCtx && this.career) this.show('careerHub'); else this.show('menu'); }
  _endSession() { this.inSession = false; this.hud.hide(); }
  // Called by the game when the session is over.
  finish(result, cfg = this.cfg) { this._endSession(); this.show('results', { result, cfg }); }
  action(a) {
    if (a === 'pause') { if (this.current === 'pause') this.resume(); else this.pause(); }
    else if (a === 'camera' && this.inSession && !this.current) { const L = ['chase', 'far', 'cockpit', 'nose'], n = L[(L.indexOf(this.settings.camera) + 1) % L.length]; this.setSetting('camera', n); this.o.onCamera?.(n); this.hud.message({ chase: 'Chase view', far: 'High view', cockpit: 'Cockpit view', nose: 'Nose view' }[n], 'info', 1.1); }
    else if (a === 'reset' && this.inSession && !this.current) this.o.onReset?.();
  }
  noteTimes(result, cfg) { const me = classification(result).find(r => r.id === (cfg.entries?.find(e => e.isPlayer)?.id ?? 'player')); if (!me?.best) return null; return { time: me.best, record: recordTime(cfg.trackId, me.best, { team: cfg.teamId, mode: cfg.mode }), text: fmtTime(me.best) }; }
  saveCareer() { if (this.career == null || this.slot == null) return; if (!this.store.save(this.slot, this.career)) this.toast('The career could not be saved. Storage may be full.', 5000); }
}

// Registers the offline cache. Off on localhost unless ?sw is in the address, so development is never served stale files.
export function registerSW(onUpdate) {
  if (!('serviceWorker' in navigator) || (/^(localhost|127\.)/.test(location.hostname) && !/[?&]sw/.test(location.search))) return;
  const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js').then(r => { r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed' && had) onUpdate?.(); }); }); }).catch(() => { });
  navigator.storage?.persist?.().catch(() => { });
}
