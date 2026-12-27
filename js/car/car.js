// Car model: buildCar(THREE, team, num, quality, opts?) -> see docs/SPEC.md. Geometry is shared by every car; each car owns
// one livery texture and one or two materials. Car = 1 opaque draw + blob shadow (+ wheel display at LOD 0).
import { buildShape, DIM, swAxis, swUp, HEAD } from './shape.js';
import { carMaterial, carDepthMaterial, makeCarEnv } from './material.js';
import { paintLivery, FINISH } from './livery.js';
export { makeCarEnv, DIM };
export const COMPOUNDS = { soft: '#ff2f3f', medium: '#ffc81e', hard: '#f2f4f7', intermediate: '#27c24c', inter: '#27c24c', wet: '#2f7bff' };

const shared = { geo: [], env: null, envI: 1, blob: null, blobGeo: null, live: new Set() };
function geometry(THREE, lod) {
  if (shared.geo[lod]) return shared.geo[lod];
  const k = buildShape(lod), g = new THREE.BufferGeometry(), u8 = (a, s) => Uint8Array.from(a, v => Math.max(0, Math.min(255, Math.round(v * s))));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(k.pos), 3));
  const n = new Int8Array(k.n * 4); for (let i = 0; i < k.n; i++) for (let q = 0; q < 3; q++) n[i * 4 + q] = Math.round(k.nor[i * 3 + q] * 127);
  const n16 = new Int16Array(k.n * 4); for (let i = 0; i < k.n; i++) for (let q = 0; q < 3; q++) n16[i * 4 + q] = Math.round(k.nor[i * 3 + q] * 32767);
  g.setAttribute('normal', new THREE.BufferAttribute(lod ? n : n16, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(k.uv), 2));
  // linear colour stored with a square-root curve would need decode; 16-bit keeps the darks clean
  g.setAttribute('aCol', new THREE.BufferAttribute(Uint16Array.from(k.col, v => Math.max(0, Math.min(65535, Math.round(v * 65535)))), 4, true));
  g.setAttribute('aMat', new THREE.BufferAttribute(u8(k.mat, 255), 4, true));
  g.setAttribute('aRig', new THREE.BufferAttribute(u8(k.rig, 1), 4, false));
  g.setIndex(k.n > 65535 ? new THREE.BufferAttribute(new Uint32Array(k.idx), 1) : new THREE.BufferAttribute(new Uint16Array(k.idx), 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .45, 0), 2.85); g.boundingBox = new THREE.Box3(new THREE.Vector3(-.98, 0, -2.65), new THREE.Vector3(.98, 1.05, 2.68));
  return shared.geo[lod] = g;
}
// Build all shared geometry up front (call from a loading screen; about 0.3-0.6 s on a phone).
export function preloadCars(THREE) { for (const l of [2, 1, 0]) geometry(THREE, l); shared.env ??= makeCarEnv(THREE); }

function blob(THREE) {
  if (shared.blob) return shared.blob;
  const W = 128, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'), im = c.createImageData(W, H);
  const box = (x, y, cx, cy, hx, hy, s) => { const d = Math.hypot(Math.max(0, Math.abs(x - cx) - hx), Math.max(0, Math.abs(y - cy) - hy)) / s; return Math.exp(-d * d); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = (i / W - .5) * 2.9, z = (j / H - .5) * 6.4; let a = .8 * box(x, z, 0, .45, .55, 1.15, .22);
    a = 1 - (1 - a) * (1 - .55 * box(x, z, 0, -1.4, .08, 1, .16)) * (1 - .6 * box(x, z, 0, -2.28, .8, .1, .15)) * (1 - .5 * box(x, z, 0, 2.3, .42, .2, .2));
    for (const s of [-1, 1]) a = 1 - (1 - a) * (1 - .92 * box(x, z, s * .8, -1.55, .1, .08, .11)) * (1 - .92 * box(x, z, s * .752, 1.85, .15, .08, .12));
    const e = Math.min(1, (1 - Math.abs(i / W - .5) * 2) * 8) * Math.min(1, (1 - Math.abs(j / H - .5) * 2) * 12); im.data[(j * W + i) * 4 + 3] = 235 * a * e; }
  c.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(cv);
  shared.blob = new THREE.MeshBasicMaterial({ map: t, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false });
  shared.blobGeo = new THREE.PlaneGeometry(2.9, 6.4).rotateX(-Math.PI / 2); return shared.blob;
}

// Match car reflections to the venue. env: texture (equirect/PMREM) or {sky,az,el,ground}. Applies to live and future cars.
export function setCarEnvironment(THREE, env, intensity = 1) {
  const old = shared.env; shared.env = env?.isTexture ? env : makeCarEnv(THREE, env ?? {}); shared.envI = intensity;
  for (const c of shared.live) c._env(shared.env, intensity); if (old && old !== shared.env && old._own) old.dispose(); if (!env?.isTexture) shared.env._own = true;
}

export function buildCar(THREE, team, num, quality = 'high', opts = {}) {
  shared.env ??= makeCarEnv(THREE);
  const group = new THREE.Group(); group.name = `car-${team.id}-${num}`; group.rotation.order = 'YXZ';
  const fin = FINISH[team.pattern] ?? [.27, 1], U = {
    uSpin: { value: new THREE.Vector4(0, 0, 0, 0) }, uTravel: { value: new THREE.Vector4(0, 0, 0, 0) }, uSteer: { value: 0 }, uAero: { value: 0 }, uSW: { value: 0 }, uHead: { value: 1 },
    uComp: { value: new THREE.Color(COMPOUNDS.medium) }, uBrake: { value: 0 }, uRain: { value: 0 }, uRev: { value: 0 }, uBlur: { value: 0 }, uFinish: { value: new THREE.Vector2(fin[0], fin[1]) }, uLed: { value: 1 } };
  const texSize = hero => hero ? (quality === 'high' ? 2048 : 1024) : quality === 'low' ? 256 : 512, tex = {};
  const texture = hero => { const k = hero ? 1 : 0; if (tex[k]) return tex[k]; const t = new THREE.CanvasTexture(paintLivery(document.createElement('canvas'), team, num, texSize(hero))); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = hero ? 8 : 4; return tex[k] = t; };
  const mats = {}, material = hero => { const k = hero ? 1 : 0; return mats[k] ??= carMaterial(THREE, { hero: hero && quality !== 'low', map: texture(hero), env: shared.env, envIntensity: shared.envI, uniforms: U }); };
  const meshes = [], mesh = l => { if (meshes[l]) return meshes[l]; const m = new THREE.Mesh(geometry(THREE, l), material(l === 0)); m.name = 'lod' + l; if (l === 0) { m.castShadow = m.receiveShadow = opts.shadow !== false; if (m.castShadow) m.customDepthMaterial = carDepthMaterial(THREE, U); } group.add(m); return meshes[l] = m; };
  const shadow = new THREE.Mesh((blob(THREE), shared.blobGeo), shared.blob); shadow.position.y = .012; shadow.renderOrder = 1; group.add(shadow);

  // hub markers: positions follow suspension travel; handy for effects. Rotation is posed in the shader through setSteer/spin.
  const wheels = {}; [['fl', -DIM.FX, DIM.FR, DIM.FZ], ['fr', DIM.FX, DIM.FR, DIM.FZ], ['rl', -DIM.RX, DIM.RR, DIM.RZ], ['rr', DIM.RX, DIM.RR, DIM.RZ]].forEach(([k, x, y, z]) => { const o = new THREE.Object3D(); o.position.set(x, y, z); o.userData.radius = y; o.userData.baseY = y; group.add(o); wheels[k] = o; });

  // steering wheel display
  let dash = null; const ds = { gear: '', speed: -1, energy: -1 };
  function makeDash() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 144; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    const piv = new THREE.Object3D(); piv.position.set(...DIM.SW); const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(...swUp), Z = new THREE.Vector3(...swAxis); piv.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); piv.userData.q = piv.quaternion.clone();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(.122, .0686), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); m.position.set(0, .0145, .0188); piv.add(m); group.add(piv); dash = { cv, c: cv.getContext('2d'), t, piv, m }; drawDash('N', 0, 1);
  }
  function drawDash(gear, speed, energy) {
    const { c, t } = dash; c.fillStyle = '#05070b'; c.fillRect(0, 0, 256, 144); c.fillStyle = '#141a24'; c.fillRect(88, 8, 80, 100);
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffffff'; c.font = '800 92px "Avenir Next","Helvetica Neue",Arial,sans-serif'; c.fillText(gear, 128, 63);
    c.font = '700 40px "Avenir Next","Helvetica Neue",Arial,sans-serif'; c.fillStyle = '#ffd34d'; c.fillText(String(speed), 45, 48); c.fillStyle = '#7d8aa0'; c.font = '600 17px "Avenir Next","Helvetica Neue",Arial,sans-serif'; c.fillText('KM/H', 45, 78); c.fillText('CHARGE', 211, 78);
    c.fillStyle = energy > .25 ? '#37e08a' : '#ff5b4d'; c.font = '700 36px "Avenir Next","Helvetica Neue",Arial,sans-serif'; c.fillText(String(Math.round(energy * 100)), 211, 48); c.fillStyle = '#1b2330'; c.fillRect(10, 120, 236, 14); c.fillStyle = energy > .25 ? '#37e08a' : '#ff5b4d'; c.fillRect(10, 120, 236 * energy, 14); t.needsUpdate = true;
  }

  let lod = -1, dead = false; const spinA = [0, 0, 0, 0], qz = new THREE.Quaternion(), az = new THREE.Vector3(0, 0, 1);
  const car = {
    group, wheels, shadow, uniforms: U, team, num,
    cockpitCam: { x: 0, y: .775, z: .1 },
    // steering at the road wheels, radians, + = right. The steering wheel turns 5x as far, up to 115 degrees.
    setSteer(r) { U.uSteer.value = r; const s = Math.max(-2, Math.min(2, r * 5)); U.uSW.value = s; if (dash && lod === 0) dash.piv.quaternion.copy(dash.piv.userData.q).multiply(qz.setFromAxisAngle(az, -s)); },
    // roll the wheels forward by dA radians (front axle); optional dRear for wheelspin or lock-up
    spin(dA, dRear = dA * DIM.FR / DIM.RR) { spinA[0] = (spinA[0] + dA) % 6.283185307; spinA[2] = (spinA[2] + dRear) % 6.283185307; U.uSpin.value.set(spinA[0], spinA[0], spinA[2], spinA[2]); const b = Math.abs(dA); U.uBlur.value += (Math.min(1, Math.max(0, (b - .25) / .6)) - U.uBlur.value) * .2; },
    setAero(v) { U.uAero.value = v; }, setBrake(v) { U.uBrake.value = v; }, setRain(v) { U.uRain.value = v; },
    setTravel(fl, fr, rl, rr) { U.uTravel.value.set(fl, fr, rl, rr); wheels.fl.position.y = DIM.FR + fl; wheels.fr.position.y = DIM.FR + fr; wheels.rl.position.y = DIM.RR + rl; wheels.rr.position.y = DIM.RR + rr; },
    setCompound(n) { U.uComp.value.set(COMPOUNDS[n] ?? COMPOUNDS.medium); },
    setDash({ gear = 'N', speed = 0, rpm = 0, energy = 1 } = {}) { // speed in m/s, rpm in rev/min
      const f = (rpm - 9000) / 3300; U.uRev.value = Math.max(0, Math.min(1.01, f)); U.uLed.value = f > 1 ? (performance.now() % 110 < 60 ? 1.3 : .1) : 1; if (!dash || lod !== 0) return;
      const g = gear === 0 ? 'N' : gear < 0 ? 'R' : String(gear), k = Math.round(speed * 3.6), e = Math.round(energy * 50) / 50; if (g === ds.gear && k === ds.speed && e === ds.energy) return; const now = performance.now(); if (g === ds.gear && now - (ds.t ?? 0) < 90) return; ds.gear = g; ds.speed = k; ds.energy = e; ds.t = now; drawDash(g, k, Math.max(0, Math.min(1, energy))); },
    setLod(l) { l = Math.max(0, Math.min(2, l | 0)); if (l === lod) return; lod = l; mesh(l); for (let i = 0; i < 3; i++) if (meshes[i]) meshes[i].visible = i === l; shadow.visible = l < 2; if (l === 0 && !dash) makeDash(); if (dash) dash.piv.visible = l === 0; },
    get lod() { return lod; },
    // hide the driver's helmet when the camera sits inside it
    setCockpitView(on) { U.uHead.value = on ? 0 : 1; },
    _env(t, i) { for (const m of Object.values(mats)) { m.envMap = t; m.envMapIntensity = i; } },
    dispose() { if (dead) return; dead = true; shared.live.delete(car); for (const m of Object.values(mats)) m.dispose(); for (const t of Object.values(tex)) t.dispose(); meshes[0]?.customDepthMaterial?.dispose(); if (dash) { dash.t.dispose(); dash.m.material.dispose(); dash.m.geometry.dispose(); } group.removeFromParent(); }
  };
  shared.live.add(car); car.setLod(opts.lod ?? 0); return car;
}
