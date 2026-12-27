// Apexline: joins UI, simulation, world, cars and sound into one game loop.
import * as THREE from 'three';
import { TrackPath, loadTrack, wrapAngle } from './core/path.js';
import { TEAMS, teamById, PLAYER_NUM } from './core/teams.js';
import './core/grid.js'; // applies the player's own team names and colours before anything is drawn
import { UI, loadSettings, registerSW } from './ui/app.js';
import { RaceSim, simulateSession } from './sim/race.js';
import { buildWorld, preloadWorld, releaseTextures } from './world/world.js';
import { buildCar, preloadCars, setCarEnvironment } from './car/car.js';
import { CarFX } from './car/fx.js';
import { GameAudio } from './audio/audio.js';

const canvas = document.getElementById('view'), settings = loadSettings(), audio = new GameAudio();
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, tick = () => new Promise(r => setTimeout(r, 0));
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setClearColor('#041f1c');
const camera = new THREE.PerspectiveCamera(62, 2, .12, 6000);
let S = null, loadId = 0, quality = 'high', ratio = 1, ratioCap = 2;

// ---------- picture quality ----------
function setQuality() {
  const phone = matchMedia('(pointer:coarse)').matches, mem = navigator.deviceMemory || 8;
  quality = settings.quality === 'auto' ? (!phone && mem < 6 ? 'medium' : 'high') : settings.quality;
  ratioCap = Math.min(devicePixelRatio || 1, { high: 2, medium: 1.6, low: 1.2 }[quality]); ratio = ratioCap; resize();
  renderer.shadowMap.enabled = quality !== 'low'; renderer.shadowMap.type = THREE.PCFShadowMap;
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));
// Lower or raise resolution so the frame rate stays smooth as the phone warms up.
const perf = { t: 0, n: 0, good: 0 };
function adapt(raw) {
  perf.t += raw; perf.n++; if (perf.t < 1.5) return; const ms = perf.t / perf.n * 1000; perf.t = perf.n = 0; S.fps = 1000 / ms;
  if (ms > 19.5 && ratio > 1) { ratio = Math.max(1, ratio * .88); perf.good = 0; resize(); }
  else if (ms < 17.4 && ratio < ratioCap && ++perf.good > 8) { ratio = Math.min(ratioCap, ratio * 1.07); perf.good = 0; resize(); }
}

// ---------- UI ----------
const ui = new UI(document.getElementById('ui'), {
  settings, audio, simulateSession,
  onStartSession: cfg => start(cfg), onRestart: cfg => start(cfg), onQuit: () => end(),
  onPause: () => { if (S) S.paused = true; audio.pause(true); },
  onResume: () => { if (S) { S.paused = false; S.last = 0; } audio.pause(false); },
  onCamera: () => { if (S) S.snap = true; }, onReset: () => { S?.sim.resetPlayer(); if (S) S.snap = true; },
  onPit: c => S?.sim.requestPit(c), onSettings: applySettings, onGrid: () => { if (!S) releaseTextures(); },
});
let lastQ = settings.quality;
function applySettings() { audio.setMaster(settings.audio.master); audio.setMusic(settings.audio.music); audio.setRaceMusic(settings.audio.raceMusic); if (settings.quality !== lastQ) { lastQ = settings.quality; if (!S) setQuality(); } liveAssists(); }
// Driving help can be changed from the pause menu; it applies to the session in progress.
function liveAssists() {
  if (!S) return; const a = settings.assists, was = S.sim.assists.racingLine; Object.assign(S.sim.assists, a); S.cfg.assists = S.sim.assists; if (a.racingLine === was) return;
  if (S.guide) { S.scene.remove(S.guide); S.guide.geometry.dispose(); S.guide.material.dispose(); } S.guide = a.racingLine ? buildGuide(S.sim, S.path, a.racingLine) : null; if (S.guide) S.scene.add(S.guide);
}
addEventListener('pointerdown', () => audio.unlock(), { passive: true }); addEventListener('keydown', () => audio.unlock());

// ---------- session ----------
const ghostKey = id => 'apexline.ghost.v1.' + id;
function readGhost(id) { try { return JSON.parse(localStorage.getItem(ghostKey(id))); } catch { return null; } }
function defaultEntries(cfg) {
  const out = []; for (const t of TEAMS) t.drivers.forEach((d, i) => { const me = t.id === cfg.teamId && i === 1; out.push({ id: me ? 'player' : d.code, team: t.id, driver: me ? { name: 'You', code: 'YOU', num: PLAYER_NUM } : d, isPlayer: me, skill: d.skill, aggression: d.aggression, pace: t.pace }); });
  const me = out.splice(out.findIndex(e => e.isPlayer), 1)[0]; out.sort((a, b) => b.pace + b.skill * .3 - a.pace - a.skill * .3); out.splice(clamp((cfg.gridPos || 12) - 1, 0, 21), 0, me); return out;
}
async function start(cfg) {
  end(); const id = ++loadId, stale = () => id !== loadId;
  try {
    setQuality(); ui.progress(.05, 'Loading circuit'); const data = await loadTrack(cfg.trackId); if (stale()) return;
    const wet = cfg.weather === 'wet', track = { ...data, weather: wet ? 'wet' : cfg.weather === 'damp' ? 'damp' : 'dry', scene: { ...data.scene, sky: !data.scene.night && ['cloudy', 'damp', 'wet'].includes(cfg.weather) ? 'overcast' : data.scene.sky } }, path = new TrackPath(track);
    ui.progress(.15, 'Working out the racing line'); await tick(); if (stale()) return;
    const entries = [...(cfg.entries?.length ? cfg.entries : defaultEntries(cfg))]; if (entries.every(e => e.gridPos)) entries.sort((a, b) => a.gridPos - b.gridPos);
    const player = entries.find(e => e.isPlayer), free = cfg.mode === 'tt' || cfg.mode === 'practice';
    const sim = new RaceSim({ path, track, entries: cfg.mode === 'tt' ? [player] : entries, playerId: player.id, laps: free ? 0 : cfg.laps, mode: cfg.mode, difficulty: cfg.difficulty ?? .5, assists: cfg.assists || settings.assists, weather: cfg.weather, compound: cfg.compound, seed: (Math.random() * 1e9) | 0, damage: settings.damage, tyreWear: settings.tyreWear });
    if (cfg.mode === 'tt') { const g = readGhost(cfg.trackId); if (g) sim.setGhost(g); }
    ui.progress(.3, 'Building the circuit'); await tick(); if (stale()) return;
    const scene = new THREE.Scene(), world = buildWorld(THREE, track, path, quality); scene.add(world.group); if (world.fog) scene.fog = world.fog;
    renderer.toneMappingExposure = world.exposure || 1; ui.progress(.65, 'Preparing the cars'); await tick(); if (stale()) { world.dispose(); return; }
    preloadCars(THREE); if (world.envMap) setCarEnvironment(THREE, world.envMap, world.night ? .8 : 1);
    const cars = []; for (let i = 0; i < sim.cars.length; i++) {
      const c = sim.cars[i], e = c.entry, me = c === sim.playerCar, v = buildCar(THREE, teamById(e.team), e.num ?? e.driver?.num ?? (me ? PLAYER_NUM : i + 1), quality, { lod: me ? 0 : 2 });
      v.setCompound(c.tyre.compound); v.setRain(wet ? 1 : 0); v.cmp = c.tyre.compound; v.group.visible = false; scene.add(v.group); cars.push(v); if (i % 4 === 3) { ui.progress(.65 + .22 * i / sim.cars.length); await tick(); if (stale()) { cars.forEach(k => k.dispose()); world.dispose(); return; } }
    }
    let ghost = null; if (cfg.mode === 'tt') { ghost = buildCar(THREE, teamById(player.team), PLAYER_NUM, 'low', { lod: 1, shadow: false }); ghost.group.traverse(o => { if (o.material) { o.material.transparent = true; o.material.opacity = .38; o.material.depthWrite = false; } o.castShadow = false; }); ghost.shadow.visible = false; ghost.group.visible = false; scene.add(ghost.group); }
    const fx = new CarFX(THREE, scene, quality); fx.setWet(wet ? 1 : cfg.weather === 'damp' ? .45 : 0); fx.setLight(world.night ? '#c9d6f0' : '#ffffff', world.night ? .55 : 1);
    const a = { ...sim.assists }, guide = a.racingLine ? buildGuide(sim, path, a.racingLine) : null; if (guide) scene.add(guide);
    S = { id, cfg, sim, track, path, scene, world, cars, ghost, fx, guide, t: 0, last: 0, paused: false, snap: true, endT: 0, shake: 0, camH: 0, yawLag: 0, fps: 60, near: [], pose: { x: 0, y: 0, z: 0 }, bestSaved: 0 };
    ui.progress(.92, 'Warming up'); while (GameAudio.prepare(20) < 1) { await tick(); if (stale()) return; } await tick(); if (stale()) return; draw(0); await renderer.compileAsync(scene, camera).catch(() => { }); if (stale()) return; renderer.render(scene, camera);
    audio.setWet(wet ? 1 : 0); audio.music('race'); audio.pause(false); wakeLock(); ui.progress(1); ui.sessionReady({ sim, track, path, cfg });
  } catch (err) { if (stale()) return; console.error(err); end(); ui.show('menu'); ui.toast('That session could not start. Please try again.', 5000); }
}
function end() {
  loadId++; if (!S) return; const s = S; S = null; audio.stopAll(); s.cars.forEach(c => c.dispose()); s.ghost?.dispose(); s.fx.dispose(); if (s.guide) { s.guide.geometry.dispose(); s.guide.material.dispose(); }
  s.world.dispose(); renderer.renderLists.dispose(); renderer.clear(); lock?.release?.().catch(() => { }); lock = null;
}
let lock = null; async function wakeLock() { try { lock = await navigator.wakeLock?.request('screen'); } catch { } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && S) wakeLock(); });

// Racing guide: a ribbon coloured by how your speed compares with the speed the corner allows.
function buildGuide(sim, path, level) {
  const n = path.n, D = sim.line.d, V = sim.line.v, P = new Float32Array(n * 6 + 6), A = new Float32Array(n * 6 + 6), I = [], o = {};
  for (let i = 0; i <= n; i++) { const k = i % n, s = k * path.step; let slow = 0; for (let q = 0; q < 14; q++) slow = Math.max(slow, V[k] - V[(k + q) % n]); for (let e = 0; e < 2; e++) { path.pos(s, D[k] + (e ? .55 : -.55), o); const j = (i * 2 + e) * 3; P[j] = o.x; P[j + 1] = o.y + .05; P[j + 2] = o.z; A[j] = V[k]; A[j + 1] = i * path.step; A[j + 2] = slow; } if (i < n) { const b = i * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aG', new THREE.BufferAttribute(A, 3)); g.setIndex(I);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { uV: { value: 0 }, uFull: { value: level > 1 ? 1 : 0 } },
    vertexShader: 'attribute vec3 aG; varying vec3 vG; varying float vD; void main(){ vG=aG; vec4 p=modelViewMatrix*vec4(position,1.); vD=-p.z; gl_Position=projectionMatrix*p; }',
    fragmentShader: 'uniform float uV,uFull; varying vec3 vG; varying float vD; void main(){ float room=sqrt(max(0.,vG.x*vG.x+2.*34.*max(vD-6.,0.))); float k=clamp((uV-room)/7.+.35,0.,1.); vec3 c=k<.5?mix(vec3(.08,.85,.6),vec3(1.,.72,.1),k*2.):mix(vec3(1.,.72,.1),vec3(1.,.12,.2),k*2.-1.); float dash=step(.38,fract(vG.y/5.)); float a=dash*.62*smoothstep(5.,12.,vD)*(1.-smoothstep(130.,210.,vD)); a*=max(uFull,smoothstep(.15,.4,k)*step(1.5,vG.z)); if(a<.01) discard; gl_FragColor=vec4(c,a); }' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; return mesh;
}

// ---------- drawing ----------
const eye = new THREE.Vector3(), look = new THREE.Vector3(), vv = new THREE.Vector3(), rivals = [{ id: '', dist: 0, rpm: 0, pan: 0, throttle: 0 }, { id: '', dist: 0, rpm: 0, pan: 0, throttle: 0 }, { id: '', dist: 0, rpm: 0, pan: 0, throttle: 0 }, { id: '', dist: 0, rpm: 0, pan: 0, throttle: 0 }], heard = [];
function poseCar(v, c, dt, lod) {
  const g = v.group; g.visible = !c.hidden && !(c.retired && c.speed < .5 && c !== S.sim.playerCar && c.inPit); if (!g.visible) return;
  g.position.set(c.x, c.y, c.z); g.rotation.set(c.pitch, -c.heading, c.roll); v.setLod(lod); if (lod === 2) return;
  v.setSteer(c.steer); v.spin(c.speed * dt / .36); v.setAero(c.aero); v.setBrake(c.brake * clamp(c.speed / 30, 0, 1)); if (v.cmp !== c.tyre.compound) v.setCompound(v.cmp = c.tyre.compound);
}
function placeCamera(dt) {
  const s = S, c = s.sim.playerCar, v = s.cars[s.sim.cars.indexOf(c)], mode = settings.camera, h = c.heading; if (s.snap) { s.camH = h; s.camY = c.y; }
  const moving = c.speed > 4 ? Math.atan2(c.vx, -c.vz) : h, aim = h + clamp(wrapAngle(moving - h), -.35, .35) * .5; s.camH += wrapAngle(aim - s.camH) * (1 - Math.exp(-dt * 8.5)); s.camY += (c.y - s.camY) * (1 - Math.exp(-dt * 16)); s.snap = false;
  const k = clamp(c.speed / 95, 0, 1), rough = c.surface === 'gravel' || c.surface === 'grass' ? 1 : c.surface === 'kerb' ? .55 : .07 * k; s.shake = Math.max(s.shake * Math.exp(-dt * 7), settings.camShake ? rough * k * .05 : 0); const j = () => (Math.random() - .5) * s.shake; let fov = 60;
  v?.setCockpitView?.(mode === 'cockpit');
  if (mode === 'cockpit' || mode === 'nose') {
    const p = mode === 'cockpit' ? v.cockpitCam : { x: 0, y: .62, z: -1.75 }; v.group.updateMatrixWorld(); eye.set(p.x, p.y, p.z).applyMatrix4(v.group.matrixWorld); look.set(p.x + clamp(c.steer, -.3, .3) * 9, p.y - .35, p.z - 12).applyMatrix4(v.group.matrixWorld); fov = mode === 'cockpit' ? 66 + 6 * k : 68 + 9 * k; camera.near = .06;
  } else {
    const far = mode === 'far', back = (far ? 8.6 : 5.7) + k * .7, up = far ? 3.1 : 1.72, sx = Math.sin(s.camH), cz = -Math.cos(s.camH); const g = s.path.at(c.s, s.pose).grade; eye.set(c.x - sx * back, s.camY + up - g * back * .85, c.z - cz * back); look.set(c.x + sx * 9, s.camY + (far ? .4 : .75) + g * 9 * .85, c.z + cz * 9); fov = (far ? 54 : 58) + 13 * k; camera.near = .3;
  }
  eye.x += j(); eye.y += j(); camera.position.copy(eye); camera.up.set(0, 1, 0); camera.lookAt(look); if (Math.abs(camera.fov - fov) > .05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 5 + (dt ? 0 : 1)); } camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}
function draw(dt) {
  const s = S, { sim } = s, P = sim.playerCar, cockpit = settings.camera === 'cockpit'; let mid = 0;
  for (let i = 0; i < sim.cars.length; i++) { const c = sim.cars[i], d = (c.x - P.x) ** 2 + (c.z - P.z) ** 2; const lod = c === P ? 0 : d < 2700 && mid < 7 ? 1 : 2; if (lod === 1) mid++; poseCar(s.cars[i], c, dt, lod); if (c === P) s.cars[i].setDash(c); }
  if (s.ghost) { const g = sim.ghost; s.ghost.group.visible = g.visible && (g.x - P.x) ** 2 + (g.z - P.z) ** 2 > 20; if (g.visible) { s.ghost.group.position.set(g.x, g.y, g.z); s.ghost.group.rotation.set(0, -g.heading, 0); } }
  placeCamera(dt); if (s.guide) { s.guide.material.uniforms.uV.value = P.speed; s.guide.visible = !P.inPit; }
  s.world.update(dt, camera.position, s.t); s.fx.setWet(sim.wetness || 0); s.fx.update(dt, sim.cars, camera);
  if (dt > 0) sound(P, cockpit);
}
function sound(P, cockpit) {
  audio.engine({ rpm: P.rpm, throttle: P.throttle, gear: P.gear, speed: P.speed, brake: P.brake, boost: P.overtakeOn ? 1 : 0, cockpit }); audio.tyre(P.wheelSlip, P.surface, S.sim.wetness || 0); audio.wind(P.speed);
  let n = 0; heard.length = 0; if (settings.audio.rivals) for (const c of S.sim.cars) { if (c === P || c.hidden || n > 3) continue; const dx = c.x - camera.position.x, dz = c.z - camera.position.z, d = Math.hypot(dx, dz); if (d > 90) continue; const r = rivals[n++]; r.id = c.id; r.dist = d; r.rpm = c.rpm; r.throttle = c.throttle; r.pan = clamp((dx * Math.cos(S.camH) + dz * Math.sin(S.camH)) / Math.max(d, 6), -1, 1); heard.push(r); }
  audio.rivals(heard); const st = S.track.scene?.stands || []; let near = 0; for (const q of st) { const m = Math.abs(((q.s - P.s + S.path.length * 1.5) % S.path.length) - S.path.length / 2); if (m < 160) near = Math.max(near, 1 - m / 160); } audio.crowd(near * (1 - .6 * clamp(P.speed / 80, 0, 1)));
}
function events() {
  const s = S, P = s.sim.playerCar, E = s.sim.events;
  for (let i = 0; i < E.length; i++) {
    const e = E[i]; ui.hud.event(e); const mine = e.id === P.id;
    if (e.type === 'lights') { s.world.setStartLights(e.n); audio.lights(e.n); } else if (e.type === 'go') { s.world.setStartLights(0); audio.lights('go'); }
    else if (e.type === 'contact' && (mine || e.other === P.id)) { audio.impact(e.v); s.shake = Math.min(.35, .04 + (e.v || 3) * .02); if (e.v > 4) s.fx.burst(P.x, P.y + .3, P.z, e.v); }
    else if (e.type === 'lap' && mine && s.cfg.mode === 'tt') { const g = s.sim.getGhost(); if (g && g.lapTime !== s.bestSaved) { const old = readGhost(s.cfg.trackId); s.bestSaved = g.lapTime; if (!old || g.lapTime < old.lapTime) { try { localStorage.setItem(ghostKey(s.cfg.trackId), JSON.stringify(g)); } catch { } s.sim.setGhost(g); } } }
    else if (e.type === 'finish' && mine) s.endT = .001;
  }
  E.length = 0;
}
const idle = { steer: 0, throttle: 0, brake: 0, aero: false, overtake: false };
function frame(now) {
  requestAnimationFrame(frame); const s = S; if (!s || !ui.inSession || s.paused) return;
  if (!s.last) { s.last = now; return; } const raw = (now - s.last) / 1000; s.last = now; const dt = Math.min(raw, .05); if (raw < .25) adapt(raw); s.t += dt;
  const input = s.bot ? s.bot(s.sim, dt) : ui.input.sample(dt); s.sim.step(dt, s.endT ? idle : input); events(); draw(dt); ui.hud.update(s.sim, dt); renderer.render(s.scene, camera);
  if (s.sim.playerCar.retired && !s.endT) s.endT = .001; if (!s.endT && s.sim.state === 'finished') s.endT = .001;
  if (s.endT && (s.endT += dt) > 4.5) { const r = s.sim.result(); end(); audio.music('results'); ui.finish(r, s.cfg); }
}
requestAnimationFrame(frame);

setQuality(); applySettings(); registerSW(() => ui.toast('An update is ready. Close and reopen Apexline to use it.', 6000));
ui.ready.then(() => { ui.show('title'); audio.music('menu'); setTimeout(() => { if (!S) try { preloadWorld(THREE, quality); } catch { } }, 400); }).catch(e => { console.error(e); ui.toast('Apexline could not load its calendar. Check your connection and reopen.', 9000); });
window.__apex = { get session() { return S; }, ui, renderer, camera, start }; // used by the automated tests
