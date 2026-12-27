// Title, menus, quick race, time trial, settings, pause, results and information screens.
import { h, svg, fmtTime, fmtGap, fmtDate, ordinal, clamp } from './util.js';
import { TEAMS, PLAYER_NUM, teamById } from '../core/teams.js';
import { gridEditor } from './grid-screen.js';
import { wordmark, icon, carArt, swatch } from './art.js';
import { getTrack, trackMap, elevation, heightRange, thumb } from './trackmap.js';
import { FACTS, PLACE, poster } from './facts.js';
import { screen, btn, seg, toggle, slider, setRow, paceBar, WEATHER } from './widgets.js';
import { ASSIST_PRESETS, PRESET_NAMES, DIFFICULTY, presetOf, loadTimes } from './settings.js';
import { fullLockDeg } from './input.js';
import { classification, fastest } from './results.js';
import { standalone, isIPhone } from './install.js';
import * as C from './career.js';

const roundOf = (ui, id) => ui.calendar.rounds.find(r => r.id === id);
// Background drawing: a road sweeping through one big corner, the racing line clipping its apex.
const sweep = (cls = 'art') => svg(`<svg class="${cls}" viewBox="0 0 852 393" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><path d="M900 40H700Q470 40 470 250V460" fill="none" stroke="#0b5148" stroke-width="190"/><path d="M900 135H712Q565 135 565 262V460" fill="none" stroke="#eaf3ec" stroke-width="15" stroke-dasharray="26 26"/><path d="M900 135H712Q565 135 565 262V460" fill="none" stroke="#a9405f" stroke-width="15" stroke-dasharray="26 26" stroke-dashoffset="26"/><path d="M900-10Q560 116 552 245Q548 330 400 460" fill="none" stroke="#ff9db0" stroke-width="17"/></svg>`);

function title(ui) {
  let busy = false; const tilt = ui.settings.control === 'tilt';
  const go = () => { if (busy) return; busy = true; try { ui.audio?.unlock?.(); } catch { } ui.sound('confirm'); const next = () => { busy = false; ui.show(ui.settings.seen.welcome ? 'menu' : 'welcome'); }; if (tilt) ui.askTilt(next); else next(); }; // the permission request must stay inside this tap
  return h('section.screen', { style: { padding: 0, display: 'block' } }, h('button.title', { onclick: go }, sweep(), h('div.wm', wordmark(74)), h('div.start', h('div.disp', 'Tap to start'), tilt ? h('p', 'Your iPhone will ask to use motion. Choose Allow to steer by tilting.') : h('p', 'Open-wheel racing at 24 real circuits.'))),
    isIPhone() && !standalone() ? h('div.a2hs', icon('share', 26), h('div', h('b', 'Play full screen'), 'Hold your phone upright to see how to add Apexline to your Home Screen.')) : null);
}
function welcome(ui) {
  const pick = p => { ui.settings.assistPreset = p; ui.settings.assists = { ...ASSIST_PRESETS[p] }; ui.settings.seen.welcome = true; ui.save(); ui.show('menu'); if (ui.settings.control === 'tilt' && ui.input.tiltStatus === 'ok') ui.show('calibrate'); };
  const card = (p, t, d) => h('button.offer.level', { style: { '--c1': 'var(--pink)', textAlign: 'left' }, onclick: () => { ui.sound('confirm'); pick(p); } }, h('h2', t), h('ul', d.map(x => h('li', x))), h('span.btn', { style: { marginTop: 'auto', alignSelf: 'flex-start' } }, `Start with ${t}`));
  return screen(ui, 'How much help would you like?', { back: false, sub: 'Racer and Pro are in Driving help' }, h('div.main', h('div.cards', card('beginner', 'Beginner', ['You steer, the car does the rest', 'Gentle steering help', 'Racing line always shown', 'Best for a first race']), card('improver', 'Improver', ['You choose the line', 'The car brakes later', 'Hold Power to take over', 'Help only near the road edge']), card('club', 'Club', ['You steer and work the pedals', 'Help if you brake far too late', 'Racing line in the corners', 'Slides are kept in check']))));
}
function menu(ui) {
  const last = ui.store.last(), saved = last != null ? ui.store.load(last) : null, cal = ui.calendar; let panel;
  if (saved && saved.stage !== 'offers') { const rd = C.currentRound(saved, cal); panel = h('div.next', rd ? thumb(rd.id, 78, 4) : null, h('div.sm.mute', `${C.driver(saved, 'player').name}, ${saved.season}`), h('h2', { style: { maxWidth: '180px' } }, rd ? `Round ${rd.round}` : 'Season complete'), h('div.sm.ell', { style: { maxWidth: '180px' } }, rd ? rd.event : 'Choose your next move'), btn(ui, 'Continue career', () => { ui.slot = last; ui.career = saved; ui.show('careerHub'); }, 'go')); }
  else { const id = ui.settings.quick.trackId, rd = roundOf(ui, id) || cal.rounds[0]; panel = h('div.next', thumb(rd.id, 78, 4), h('div.sm.mute', 'Straight to the grid'), h('h2', { style: { maxWidth: '180px' } }, PLACE[rd.id]), h('div.sm', `${ui.settings.quick.laps.replace(/^(3|5|10)$/, '$1 laps').replace(/^(25|50|100)%$/, '$1% distance')}, ${teamById(ui.settings.quick.teamId).name}`), btn(ui, 'Race now', () => getTrack(rd.id).catch(() => null).then(t => ui.start(quickCfg(ui, t))), 'go')); }
  const it = (t, s, c) => h('button', { class: c || '', onclick: () => { ui.sound('tap'); ui.show(s); } }, t);
  return h('section.screen.menu', sweep(), h('header.bar', { style: { position: 'relative' } }, wordmark(24)), h('div.body', h('nav', it('Quick race', 'circuits'), it('Career', 'slots'), h('button', { onclick: () => { ui.sound('tap'); ui.show('circuits', { tt: true }); } }, 'Time trial'), h('div.minors', it('Settings', 'settings', 'minor'), it('How to play', 'help', 'minor'), it('Credits', 'credits', 'minor'))), panel));
}

// ---------- circuit picker ----------
const unavailable = () => h('div.miss', 'The map for this circuit has not been downloaded yet. Connect once and try again.');
function circuits(ui, { tt } = {}) {
  const cal = ui.calendar.rounds, q = ui.settings.quick, times = loadTimes(); let id = roundOf(ui, q.trackId) ? q.trackId : cal[0].id, token = 0;
  const info = h('div.info'), box = h('div.mapbox'), strip = h('div.strip.hscroll'), go = btn(ui, tt ? 'Start time trial' : 'Race here', () => tt ? ui.start(ttCfg(ui, id)) : ui.show('setup'), 'go');
  const el = screen(ui, tt ? 'Time trial' : 'Quick race', { cls: 'circuit', right: [tt ? btn(ui, teamById(q.teamId).name, () => ui.show('setup', { tt: true })) : null, go] }, h('div.stage', info, box), strip); const sub = el.querySelector('.bar h1');
  const draw = () => {
    const rd = roundOf(ui, id), F = FACTS[id] || {}, [bg, ln] = poster(id), my = ++token; el.style.setProperty('--poster', bg); el.style.setProperty('--line', ln); sub.textContent = tt ? 'Time trial' : 'Quick race';
    for (const b of strip.children) b.setAttribute('aria-pressed', String(b.dataset.id === id)); const facts = h('div.facts'), ev = h('div.elevbox'), nm = h('h2', PLACE[id] || rd.event); info.replaceChildren(h('div.ev.mute', `Round ${rd.round}, ${fmtDate(rd.date)}${rd.sprint ? ', sprint weekend' : ''}`), nm, facts, h('p.note', F.note || ''), ev);
    if (tt && times[id]) info.insertBefore(h('div.kv', { style: { justifyContent: 'flex-start', marginTop: '6px' } }, icon('trophy', 18), h('b.num', fmtTime(times[id].time)), h('span.sm.mute', 'your record')), info.querySelector('.note'));
    getTrack(id).then(t => { if (my !== token) return; nm.textContent = t.name; if (t.name.length > 19) nm.classList.add('long'); const E = elevation(t, { w: 290, h: 34 }), fact = (v, l) => h('div', h('b', v), l);
      facts.replaceChildren(fact((t.length / 1000).toFixed(3) + ' km', 'lap'), fact(t.turns, 'corners'), fact(t.laps, 'laps'), fact(FACTS[id]?.since ?? '', 'first GP')); ev.replaceChildren(E, h('div.sm.mute', { style: { fontSize: '12px' } }, `${Math.round(E.range)} m of height change, ${t.clockwise ? 'clockwise' : 'anticlockwise'}`)); box.replaceChildren(trackMap(t, { w: 430, h: 232, stroke: 8, pad: 22, align: 'xMidYMid' }));
    }, () => { if (my === token) box.replaceChildren(unavailable()); });
  };
  const choose = (n, centre) => { id = n; q.trackId = n; ui.save(); draw(); if (centre) strip.querySelector(`[data-id=${n}]`).scrollIntoView({ inline: 'center', block: 'nearest', behavior: centre }); };
  strip.append(...cal.map(r => h('button', { 'data-id': r.id, 'aria-label': r.event, onclick: () => { ui.sound('tap'); choose(r.id, 'smooth'); } }, thumb(r.id, 50)))); draw();
  requestAnimationFrame(() => strip.querySelector(`[data-id=${id}]`)?.scrollIntoView({ inline: 'center', block: 'nearest' }));
  let sx = null; box.style.touchAction = 'none'; box.addEventListener('pointerdown', e => { sx = e.clientX; }); box.addEventListener('pointerup', e => { if (sx == null) return; const d = e.clientX - sx; sx = null; if (Math.abs(d) > 45) { const i = cal.findIndex(r => r.id === id), n = cal[(i + (d < 0 ? 1 : -1) + cal.length) % cal.length]; choose(n.id, 'smooth'); } });
  return el;
}

// ---------- quick race ----------
export function quickEntries(teamId, gridPos, rnd = Math.random) {
  const list = TEAMS.flatMap(t => t.drivers.map((d, i) => ({ id: t.id === teamId && i === 1 ? 'player' : `${t.id}-${d.base ?? d.num}`, team: t.id, driver: t.id === teamId && i === 1 ? { name: 'You', code: 'YOU', num: PLAYER_NUM } : { name: d.name, code: d.code, num: d.num }, num: t.id === teamId && i === 1 ? PLAYER_NUM : d.num, isPlayer: t.id === teamId && i === 1, skill: d.skill, aggression: d.aggression, pace: t.pace })));
  const me = list.find(e => e.isPlayer), rest = list.filter(e => e !== me).map(e => [e, e.pace * .6 + e.skill * .4 + rnd() * .035]).sort((a, b) => b[1] - a[1]).map(x => x[0]); rest.splice(clamp((gridPos || 22) - 1, 0, 21), 0, me); rest.forEach((e, i) => (e.gridPos = i + 1)); return rest;
}
const lapsOf = (v, full) => v.endsWith('%') ? Math.max(3, Math.round(full * parseInt(v) / 100)) : Math.min(+v, full);
export function quickCfg(ui, track) {
  const q = ui.settings.quick, S = ui.settings, wet = q.weather === 'wet' || q.weather === 'damp', slick = ['soft', 'medium', 'hard'].includes(q.compound), full = track?.laps || C_LAPS[q.trackId] || 55, comp = q.weather === 'wet' && slick ? 'wet' : q.weather === 'damp' && slick ? 'inter' : !wet && !slick ? 'medium' : q.compound;
  const race = { trackId: q.trackId, mode: 'race', laps: lapsOf(q.laps, full), difficulty: q.difficulty, teamId: q.teamId, gridPos: q.grid === 'quali' ? null : +q.grid, weather: q.weather, compound: comp, assists: { ...S.assists }, damage: S.damage, tyreWear: S.tyreWear }; race.entries = quickEntries(q.teamId, race.gridPos);
  return q.grid === 'quali' ? { ...race, mode: 'quali', laps: 3, compound: wet ? comp : 'soft', next: race } : race;
}
const C_LAPS = { spa: 44, monaco: 78 };
const ttCfg = (ui, id) => ({ trackId: id, mode: 'tt', laps: Infinity, difficulty: ui.settings.quick.difficulty, teamId: ui.settings.quick.teamId, gridPos: null, weather: 'dry', compound: 'soft', assists: { ...ui.settings.assists }, damage: 'off', tyreWear: false, entries: quickEntries(ui.settings.quick.teamId, 1).filter(e => e.isPlayer) });
function setup(ui, { tt } = {}) {
  const q = ui.settings.quick, rd = roundOf(ui, q.trackId), put = (k, v) => { q[k] = v; ui.save(); }, car = h('div'), nm = h('div.grow'), F = (l, c) => h('div.field', h('label', l), c), tyre = h('div'); let track = null; getTrack(q.trackId).then(t => (track = t), () => { });
  const drawCar = () => { const t = teamById(q.teamId); car.replaceChildren(carArt(t.id, PLAYER_NUM, 196)); nm.replaceChildren(h('div.disp', { style: { fontSize: '24px' } }, t.name), h('div.sm.mute', `Team-mate: ${t.drivers[0].name}`)); };
  const drawTyre = () => { const wet = q.weather === 'wet' || q.weather === 'damp', L = wet ? [['inter', 'Inter'], ['wet', 'Full wet']] : [['soft', 'Soft'], ['medium', 'Medium'], ['hard', 'Hard']]; if (!L.some(x => x[0] === q.compound)) put('compound', wet ? (q.weather === 'wet' ? 'wet' : 'inter') : 'medium'); tyre.replaceChildren(seg(ui, L, q.compound, v => put('compound', v))); };
  const teams = h('div.teams.scroll', TEAMS.map(t => h('button.pick', { 'aria-pressed': String(t.id === q.teamId), onclick: e => { ui.sound('tap'); put('teamId', t.id); for (const b of teams.children) b.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', 'true'); drawCar(); } }, swatch(t.id, 18), h('div.grow', h('b', t.name)), paceBar(t.pace)))); drawCar(); drawTyre();
  const pb = h('button.btn', { onclick: () => { ui.sound('tap'); ui.show('assists'); } }, `Help: ${PRESET_NAMES[presetOf(ui.settings.assists)] || 'Custom'}`);
  requestAnimationFrame(() => teams.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }));
  return screen(ui, tt ? 'Choose your car' : rd.event, { right: [pb, btn(ui, tt ? 'Use this car' : 'Go racing', () => tt ? ui.back() : ui.start(quickCfg(ui, track)), 'go')] }, h('div.main', teams, h('div.col.grow', { style: { gap: 0 } }, h('div.carhead', car, nm), tt ? h('p.mute', 'Every car runs on fresh soft tyres in the dry, alone on track.') : h('div.scroll.fields', F('Distance', seg(ui, [['3', '3 laps'], ['5', '5'], ['10', '10'], ['25%', '25%'], ['50%', '50%'], ['100%', 'Full']], q.laps, v => put('laps', v))), F('Rivals', seg(ui, DIFFICULTY.map(d => [d.v, d.name]), q.difficulty, v => put('difficulty', v))), F('Weather', seg(ui, Object.entries(WEATHER).map(([k, v]) => [k, v, k]), q.weather, v => { put('weather', v); drawTyre(); })), F('Tyres', tyre), F('Start', seg(ui, [['1', 'Pole'], ['6', '6th'], ['11', '11th'], ['22', 'Last'], ['quali', 'Qualify']], q.grid, v => put('grid', v)))))));
}

// ---------- assists ----------
function assists(ui) {
  const S = ui.settings, A = S.assists, set = (k, v) => { A[k] = v; S.assistPreset = presetOf(A); ui.save(); bar.replaceChildren(presets()); };
  const presets = () => seg(ui, [...Object.entries(PRESET_NAMES), ...(presetOf(A) === 'custom' ? [['custom', 'Custom']] : [])], presetOf(A), p => { if (p === 'custom') return; Object.assign(A, ASSIST_PRESETS[p]); S.assistPreset = p; ui.save(); ui.refresh(); }), bar = h('div', { style: { width: '470px' } }, presets());
  const T = (k, t, n) => setRow(t, n, toggle(ui, A[k], v => set(k, v), t)), L = (k, t, n, o) => setRow(t, n, seg(ui, o, A[k], v => set(k, v))), G = t => h('h3.group', t);
  return screen(ui, 'Driving help', { right: [bar] }, h('div.main', h('div.scroll.grow',
    G('Steering'),
    L('steer', 'Steering help', 'Light only nudges. Strong follows the racing line for you.', [[0, 'Off'], [.5, 'Light'], [1, 'Medium'], [2, 'Strong']]),
    T('edge', 'Keep me on the road', 'Steps in only when you are about to run off. Medium and Strong already do this.'),
    T('counter', 'Catch slides', 'Steers against a slide when the back steps out.'),
    G('Power and brakes'),
    T('autoThrottle', 'Automatic power', 'The car accelerates; you steer and brake.'),
    L('brake', 'Braking help', 'Late only steps in when you are far too fast.', [[0, 'Off'], [1, 'Late'], [1.5, 'Medium'], [2, 'Full']]),
    L('cornerPace', 'Automatic corner speed', 'How fast Medium and Full braking help take corners.', [[0, 'Careful'], [1, 'Brisk'], [2, 'Fast']]),
    T('override', 'Power pedal takes over', 'With automatic power on, hold Power to stop the car braking for you.'),
    T('traffic', 'Brake for cars ahead', 'Slows down before you hit the car in front.'),
    G('Grip'),
    L('tc', 'Traction control', 'Stops the rear wheels spinning.', [[0, 'Off'], [1, 'Low'], [2, 'Full']]),
    L('stability', 'Stability control', 'Stops slides becoming spins. Low lets the car move more.', [[0, 'Off'], [1, 'Low'], [2, 'Full']]),
    T('abs', 'Anti-lock brakes', 'Lets you steer while braking hard.'),
    G('Guide and buttons'),
    L('racingLine', 'Racing line', 'Painted on the road, changing colour where to brake.', [[0, 'Off'], [1, 'Corners'], [2, 'Always']]),
    T('autoAero', 'Automatic straight mode', 'Opens the wings on straights and closes them for you.'),
    T('autoOvertake', 'Automatic overtake', 'Uses the extra power as soon as it is ready on a straight.'))));
}

// ---------- settings ----------
function settings(ui, data) {
  const S = ui.settings, tab = data.tab || 'steer', put = (k, v) => ui.setSetting(k, v), sl = (t, n, k, f) => { const o = k.split('.').reduce((a, p) => a[p], S); return setRow(t, n, slider(o, v => { put(k, +v.toFixed(2)); f?.(v); }, t)); }, tg = (t, n, k) => setRow(t, n, toggle(ui, k.split('.').reduce((a, p) => a[p], S), v => put(k, v), t)), sg = (t, n, k, o, f) => setRow(t, n, seg(ui, o, k.split('.').reduce((a, p) => a[p], S), v => { put(k, v); f?.(v); }));
  const P = {
    steer: () => [sg('Steer with', 'A keyboard or gamepad works at any time.', 'control', [['tilt', 'Tilt'], ['drag', 'Slide'], ['buttons', 'Buttons']], v => { if (v === 'tilt') ui.askTilt(() => ui.refresh()); else ui.refresh(); }), S.control === 'tilt' ? setRow('Centre and test', 'Set your straight ahead and watch the wheel react.', btn(ui, 'Open', () => ui.show('calibrate'), 'paper')) : null, ...(S.control === 'tilt' ? [sl('Sensitivity', 'Higher needs less tilt for full lock.', 'tilt.sensitivity'), sl('Dead zone', 'Ignores tiny movements around the centre.', 'tilt.deadZone'), sl('Gentle centre', 'Higher makes small tilts softer.', 'tilt.curve'), sl('Smoothing', 'Higher is calmer, lower is sharper.', 'tilt.smoothing'), tg('Reverse steering', 'Swap left and right.', 'tilt.invert')] : []), sg('Pedals', 'Power on the right is standard.', 'pedals', [['normal', 'Standard'], ['swapped', 'Swapped']])],
    drive: () => [setRow('Teams and drivers', 'Set your own names, numbers and car colours.', btn(ui, 'Open', () => ui.show('grid'), 'paper')), setRow('Driving help', 'Braking, steering, racing line and more.', btn(ui, 'Change', () => ui.show('assists'), 'paper')), sg('Camera', 'Also changes with the camera button while driving.', 'camera', [['chase', 'Chase'], ['far', 'High'], ['cockpit', 'Cockpit'], ['nose', 'Nose']]), tg('Camera shake', 'Movement from kerbs and speed.', 'camShake'), sg('Damage', 'Contact can hurt the car.', 'damage', [['off', 'Off'], ['light', 'Light'], ['full', 'Full']]), tg('Tyre wear', 'Tyres lose grip over a long race.', 'tyreWear')],
    display: () => [sg('Graphics', 'Auto picks what your phone can hold at 60 frames a second.', 'quality', [['auto', 'Auto'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]), sg('Speed in', null, 'units', [['kmh', 'km/h'], ['mph', 'mph']]), sg('Display size', null, 'hud.scale', [[1, 'Standard'], [1.14, 'Large']]), tg('Circuit map', null, 'hud.map'), tg('Gaps to rivals', null, 'hud.gaps'), tg('Live lap comparison', 'Ahead or behind your best lap, all the way round.', 'hud.delta'), tg('Tyres and energy', null, 'hud.tyres')],
    sound: () => [sl('Overall volume', null, 'audio.master', v => ui.audio?.setMaster?.(v)), sl('Music', null, 'audio.music', v => ui.audio?.setMusic?.(v)), tg('Music while racing', 'Off leaves only the cars.', 'audio.raceMusic'), tg('Rival engines', 'Hear cars around you, left and right.', 'audio.rivals'), h('p.sm.mute', { style: { paddingTop: '10px' } }, 'No sound? Check the silent switch or Action button on the side of your iPhone.')],
  };
  const tabs = h('div', { style: { width: '430px' } }, seg(ui, [['steer', 'Steering'], ['drive', 'Driving'], ['display', 'Display'], ['sound', 'Sound']], tab, t => { ui.data = { tab: t }; ui._render('settings', ui.data); }));
  return screen(ui, 'Settings', { right: [tabs] }, h('div.main', h('div.scroll.grow', P[tab]())));
}
function calibrate(ui) {
  const I = ui.input, T = ui.settings.tilt, g = svg('<svg class="gauge" viewBox="0 0 300 172" aria-hidden="true"><path class="tr" fill="none" stroke="#052f2b" stroke-width="16" d="M30 150A120 120 0 0 1 270 150"/><path class="ar" fill="none" stroke="#ff9db0" stroke-width="16"/><g class="ph"><path d="M92 114H208V170H92Z" fill="#eaf3ec"/><path d="M97 119H203V165H97Z" fill="#0b5148"/><path d="M200 135v14" stroke="#041f1c" stroke-width="5"/></g></svg>'), arc = g.querySelector('.ar'), ph = g.querySelector('.ph'), pct = h('div.disp', { style: { fontSize: '30px' } }, 'Straight'), note = h('p.sm.mute'); let raf, last = 0;
  const loop = t => { raf = requestAnimationFrame(loop); const dt = Math.min(.05, (t - last) / 1000 || .016); last = t; const s = I.tiltStatus === 'ok' ? I.tilt.steer(dt) : I.sample(dt).steer, d = I.tilt.deg || s * 30, a = s * Math.PI / 2; ph.setAttribute('transform', `rotate(${(I.tiltStatus === 'ok' ? d : s * 30).toFixed(1)} 150 142)`);
    arc.setAttribute('d', Math.abs(s) < .004 ? '' : `M150 30A120 120 0 0 ${s > 0 ? 1 : 0} ${150 + 120 * Math.sin(a)} ${150 - 120 * Math.cos(a)}`); pct.textContent = Math.abs(s) < .01 ? 'Straight' : `${s < 0 ? 'Left' : 'Right'} ${Math.round(Math.abs(s) * 100)}%`; note.textContent = I.tiltStatus === 'ok' ? `Full lock at ${Math.round(fullLockDeg(T.sensitivity))} degrees` : 'Tilt is not active'; };
  raf = requestAnimationFrame(loop); ui.leave = () => cancelAnimationFrame(raf);
  return screen(ui, 'Centre your steering', {}, h('div.main', h('div.wheelbox', g, h('div', { style: { textAlign: 'center' } }, pct, note)), h('div.col.grow.scroll', h('p', 'Hold the phone the way you like to drive. Any angle works, from flat on your lap to upright. Then set it as straight ahead.'),
    h('div.row', { style: { margin: '6px 0', flexWrap: 'wrap' } }, btn(ui, 'Set as straight ahead', () => { if (I.tiltStatus !== 'ok') return ui.askTilt(() => { }); if (I.calibrate()) { ui.save(); ui.toast('Centre saved'); } }, 'go big'), T.cal ? btn(ui, 'Clear', () => { T.cal = null; ui.save(); ui.toast('Centre is level again'); }) : null), setRow('Sensitivity', null, slider(T.sensitivity, v => { T.sensitivity = v; ui.save(); }, 'Sensitivity')), setRow('Smoothing', null, slider(T.smoothing, v => { T.smoothing = v; ui.save(); }, 'Smoothing')))));
}

// ---------- session screens ----------
function loading(ui, { trackId, cfg }) {
  const [bg, ln] = poster(trackId), rd = roundOf(ui, trackId), box = h('div', { style: { width: '430px', height: '190px' } }), F = FACTS[trackId] || {}; getTrack(trackId).then(t => box.append(trackMap(t, { w: 430, h: 190, corners: false, zones: false, stroke: 8, pad: 12 })), () => { });
  return h('section.screen.load', { style: { background: bg, '--line': ln, '--field-3': 'rgba(4,24,22,.4)' } }, box, h('h1', { style: { fontSize: '34px' } }, rd ? rd.event : ''), h('p', { style: { maxWidth: '460px', textAlign: 'center' } }, F.tip || ''), h('div.bar2', h('i')), h('div.sm.lt', cfg?.careerCtx ? C.STAGE_NAME[cfg.careerCtx.stage] : 'Preparing the circuit'));
}
function pause(ui) {
  const cfg = ui.cfg || {}, S = ui.settings, rd = roundOf(ui, cfg.trackId), cc = cfg.careerCtx, what = cc ? C.STAGE_NAME[cc.stage] : { race: 'Race', quali: 'Qualifying', practice: 'Practice', tt: 'Time trial' }[cfg.mode] || '';
  const finishNow = () => { const r = ui.hud.sim?.result?.(); ui.o.onQuit?.(); r ? ui.finish(r) : ui.quit(); };
  const ask = (t, b, y, f) => ui.dialog(t, b, [{ text: y, kind: 'warn', run: f }, { text: 'Keep driving' }]);
  return screen(ui, 'Paused', { back: false, over: true, sub: `${what}, ${rd ? rd.event : ''}` }, h('div.main', h('div.col', { style: { width: '250px' } }, btn(ui, 'Resume', () => ui.resume(), 'go big wide', 'play'), btn(ui, 'Restart', () => ask('Restart the session?', 'You will go back to the start.', 'Restart', () => ui.restart()), 'wide'), ui.o.onReset ? btn(ui, 'Put me back on track', () => { ui.resume(); ui.o.onReset(); }, 'wide') : null, S.control === 'tilt' && ui.input.tiltStatus === 'ok' ? btn(ui, 'Centre steering here', () => { if (ui.input.calibrate()) { ui.save(); ui.toast('Centre saved'); } }, 'wide') : null, btn(ui, cfg.mode === 'race' || cfg.mode === 'quali' ? 'Leave session' : 'Finish', () => cfg.mode === 'tt' || cfg.mode === 'practice' ? finishNow() : ask('Leave this session?', cc ? 'It will not count. You can drive or simulate it later.' : 'The result will not be kept.', 'Leave', () => ui.quit()), 'warn wide')),
    h('div.scroll.grow', setRow('Camera', null, seg(ui, [['chase', 'Chase'], ['far', 'High'], ['cockpit', 'Cockpit'], ['nose', 'Nose']], S.camera, v => { ui.setSetting('camera', v); ui.o.onCamera?.(v); })), setRow('Tilt sensitivity', null, slider(S.tilt.sensitivity, v => ui.setSetting('tilt.sensitivity', v), 'Tilt sensitivity')), setRow('Volume', null, slider(S.audio.master, v => { ui.setSetting('audio.master', v); ui.audio?.setMaster?.(v); }, 'Volume')), setRow('Driving help', 'Changes work straight away', btn(ui, PRESET_NAMES[presetOf(S.assists)] || 'Custom', () => ui.show('assists'), 'paper')), setRow('All settings', 'Steering, display and sound', btn(ui, 'Open', () => ui.show('settings'), 'paper')))));
}
export function who(ui, cfg, id) { const e = cfg.entries?.find(x => x.id === id); return e ? { name: e.driver?.name || e.name, code: e.driver?.code || e.code, team: e.team } : { name: id, code: '', team: 'helion' }; }
export function resultTable(ui, rows, cfg, { race = true, sprint, pts, tight } = {}) {
  const fl = fastest(rows), me = cfg.entries?.find(e => e.isPlayer)?.id || 'player', lead = rows[0]; return h('table.tbl', h('thead', h('tr', h('th', ''), h('th', 'Driver'), tight ? null : h('th', 'Team'), h('th.r', race ? 'Gap' : 'Best lap'), h('th.r', race ? 'Best lap' : 'Gap'), race ? h('th.r', 'Points') : null)), h('tbody', rows.map(r => { const w = who(ui, cfg, r.id), T = teamById(w.team), gap = r.status === 'dnf' ? 'Out' : r.status === 'dsq' ? 'Excluded' : r === lead ? (r.time ? fmtTime(r.time) : 'Winner') : lead.laps && r.laps != null && r.laps < lead.laps ? `+${lead.laps - r.laps} lap${lead.laps - r.laps > 1 ? 's' : ''}` : fmtGap(r.gap), best = h('td.r.num', { style: r === fl ? { color: r.id === me ? '' : 'var(--pink)', fontWeight: 700 } : {} }, r.best ? fmtTime(r.best) : 'No time');
    return h('tr', { class: r.id === me ? 'me' : '' }, h('td.p', r.status === 'ok' ? r.pos : '–'), tight ? h('td', h('div.row', { style: { gap: '8px', fontWeight: 600 } }, swatch(w.team, 11), w.name)) : h('td.nm', w.name), tight ? null : h('td', h('div.row', { style: { gap: '7px' } }, swatch(w.team, 11), h('span.mute', T.name))), race ? h('td.r.num', gap) : best, race ? best : h('td.r.num', r === lead || !r.best ? '' : fmtGap(r.best - lead.best)), race ? h('td.r.num', { style: { fontWeight: 700 } }, r.status === 'ok' && pts !== false ? C.pointsFor(r.pos, sprint) || '' : '') : null); })));
}
function results(ui, data) {
  const { result, cfg } = data, rows = classification(result), cc = cfg.careerCtx, race = cfg.mode === 'race', me = rows.find(r => r.id === (cfg.entries?.find(e => e.isPlayer)?.id || 'player')) || rows[0] || {}; let out = data.out; const time = data.time ??= ui.noteTimes(result, cfg);
  if (cc && ui.career && !data.done) { data.done = true; out = data.out = C.applySession(ui.career, ui.calendar, result); ui.saveCareer(); } const again = () => ui.start(cfg.mode === 'quali' && cfg.next ? { ...cfg } : { ...cfg });
  const next = cc ? btn(ui, 'Continue', () => out?.finished ? ui.show('debrief', { out, cfg, rows }) : ui.show('careerHub'), 'go big') : cfg.next ? btn(ui, 'To the grid', () => { const at = new Map(rows.map((r, i) => [r.id, i])), entries = [...cfg.next.entries].sort((a, b) => (at.get(a.id) ?? 99) - (at.get(b.id) ?? 99)); entries.forEach((e, i) => (e.gridPos = i + 1)); ui.start({ ...cfg.next, entries, gridPos: entries.findIndex(e => e.isPlayer) + 1 }); }, 'go big') : btn(ui, 'Race again', again, 'go big');
  const start = cfg.gridPos, gain = race && start && me.status === 'ok' ? start - me.pos : 0, ttl = cc ? C.STAGE_NAME[cc.stage] : race ? 'Race result' : cfg.mode === 'tt' ? 'Time trial' : 'Qualifying result';
  const side = h('div.col', { style: { width: '196px', flex: 'none' } }, cfg.mode === 'tt' || cfg.mode === 'practice' ? h('div', h('div.mute', 'Best lap'), h('div.disp', { style: { fontSize: '44px' } }, fmtTime(me.best))) : h('div.bigpos', me.status === 'ok' ? me.pos : 'Out', me.status === 'ok' ? h('small', ordinal(me.pos).replace(/\d+/, '')) : null), race && me.status === 'ok' && start ? h('div', { style: { fontWeight: 600 } }, gain > 0 ? `Up ${gain} from ${ordinal(start)}` : gain < 0 ? `Down ${-gain} from ${ordinal(start)}` : `Held ${ordinal(start)}`) : null, me.penalty ? h('div.tag.b', { style: { alignSelf: 'flex-start' } }, `${me.penalty} s penalty added`) : null, time?.record ? h('div.tag', { style: { alignSelf: 'flex-start' } }, `Personal best ${time.text}`) : null, h('div.foot', { style: { flexDirection: 'column', alignItems: 'stretch' } }, next, cc ? null : btn(ui, 'Main menu', () => { ui.o.onQuit?.(); ui.show('menu'); }, 'wide')));
  requestAnimationFrame(() => { const m = side.parentNode?.querySelector('tr.me'), s = m?.closest('.scroll'); if (m && m.offsetTop > s.clientHeight - 40) s.scrollTop = m.offsetTop - s.clientHeight / 2; });
  return screen(ui, ttl, { back: false, sub: roundOf(ui, cfg.trackId)?.event }, h('div.main', side, h('div.scroll.grow', rows.length ? resultTable(ui, rows, cfg, { race, sprint: cc?.sprint, tight: innerWidth < 790 }) : h('div.miss', 'No times were set.'))));
}

// ---------- information ----------
function help(ui) {
  const S = (t, ...p) => h('section', h('h3', t), p.map(x => h('p', x)));
  return screen(ui, 'How to play', { right: [ui.settings.control === 'tilt' ? btn(ui, 'Centre steering', () => ui.show('calibrate')) : null] }, h('div.main', h('div.scroll.grow', h('div.help', S('Steer', 'Turn the phone like a steering wheel. A small movement is enough. Set your own straight ahead from the pause menu whenever you change position.'), S('Power and brakes', 'Right thumb for power, left for brakes. Press higher on the pedal for more. With automatic power on, keep your left thumb ready and just steer.', 'If the car does too much for you, open Driving help and try Improver, or change each kind of help on its own.'), S('Straight mode', 'On marked straights the wings open to cut drag. Tap Straight when it lights up, or let the car do it. It closes when you brake.'), S('Overtake', 'Be within one second of the car ahead at the detection point and Overtake lights up. Tap it for extra electric power. It drains the energy bar; braking fills it again.'), S('Racing line', 'Follow it to learn a circuit. When it turns warm, slow down. Brake in a straight line, touch the inside at the slowest point, then let the car run wide.'), S('Tyres', 'Soft is quickest and wears fastest, hard is the opposite. In rain use Inter on a damp road and Wet when it is soaked. In longer races press Pit stop to book new tyres.'), S('Penalties', 'All four wheels over the white line is a warning. Too many warnings add five seconds to your race time, and so does moving before the start.'), S('Your best lap', 'The three marks under the lap clock show each part of the lap: pink is the fastest of anyone, green is your best, amber is slower.')))));
}
const MIT = who => `${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
function credits(ui) {
  return screen(ui, 'Credits and licences', {}, h('div.main', h('div.scroll.grow', h('div.prose', h('p', 'Apexline is an independent, unofficial game. It is not connected with, or endorsed by, any racing series, team, driver, circuit or event organiser. Every team, driver, car, sponsor and sound in it is invented.'), h('p', 'Circuits are drawn from factual geography: layout, height and corner names.'),
    h('h3', '3D engine: three.js'), h('pre', MIT('The MIT License\n\nCopyright © 2010-2026 three.js authors')), h('h3', 'Circuit centre lines'), h('pre', MIT('MIT License\n\nCopyright (c) 2019-2025 Tomislav Bacinger')), h('h3', 'Map data'), h('p', 'Contains information from OpenStreetMap (openstreetmap.org/copyright), made available under the Open Database License (ODbL) 1.0: opendatacommons.org/licenses/odbl/1-0. © OpenStreetMap contributors. The circuit data in this game is adapted from it and stays available under the same licence.\n\nCircuit heights use terrain data from: USGS 3DEP (public domain); Geospatial Information Authority of Japan; IGN France, RGE ALTI (Licence Ouverte); Service public de Wallonie; IGN Spain and CNIG, MDT05 CC BY 4.0 scne.es; Regione Lombardia; and Terrain Tiles on AWS (Mapzen and Tilezen contributors). All of it has been smoothed and adjusted.')))));
}
export const SCREENS = { grid: gridEditor, title, welcome, menu, circuits, setup, assists, settings, calibrate, loading, pause, results, help, credits };
