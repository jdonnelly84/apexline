// Sky dome, distant ridges, lights, fog and the shared lighting uniforms.
import { clamp, lerp, smooth, fbm, hashStr, rng } from './util.js';

const PRE = {
  clear: { zen: '#2a68b4', mid: '#6aa3d6', hor: '#c3d6e2', fogSun: '#e8e2cf', sun: '#fff1dc', sunI: 3.7, sky: '#a9cbee', gnd: '#6f6a52', hemi: 1.55, cloud: .56, lit: '#ffffff', shade: '#a8b8c8', den: .00052, exp: 1 },
  dusk: { zen: '#33457c', mid: '#a8758f', hor: '#eaa77c', fogSun: '#ffcf8a', sun: '#ffb06a', sunI: 3.5, sky: '#b9b6dc', gnd: '#8a6654', hemi: 2.3, cloud: .5, lit: '#ffc9a0', shade: '#7a6484', den: .0006, exp: 1.18 },
  overcast: { zen: '#8794a0', mid: '#a3aeb7', hor: '#c2cacf', fogSun: '#ccd3d6', sun: '#f3f4f2', sunI: 1.35, sky: '#d2dbe2', gnd: '#6b6c5e', hemi: 2.7, cloud: .22, lit: '#d3dade', shade: '#8a949e', den: .00095, exp: 1.16 },
  night: { zen: '#04060d', mid: '#0a1020', hor: '#1a2236', fogSun: '#1a2236', sun: '#eaf1ff', sunI: 3.7, sky: '#a3b2d6', gnd: '#6e685e', hemi: 1.35, cloud: .56, lit: '#232b3e', shade: '#080b14', den: .0007, exp: 1.05 }
};
const sr = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const toLin = c => c.map(v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));

export function skySetup(THREE, track, q, wet) {
  const S = track.scene || {}, twi = S.night && S.sky === 'dusk', kind = S.night ? 'night' : PRE[S.sky] ? S.sky : 'clear', P = { ...PRE[wet && kind === 'clear' ? 'overcast' : kind] }, th = S.theme || 'park';
  const az = (S.sun?.az ?? 150) * Math.PI / 180, el = (S.night ? Math.max(S.sun?.el ?? 62, 62) : clamp(S.sun?.el ?? 40, 5, 80)) * Math.PI / 180, dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  let hor = sr(P.hor), mid = sr(P.mid), zen = sr(P.zen);
  if (kind === 'clear') { if (th === 'desert') { hor = sr('#dccdb2'); mid = sr('#8fb2cf'); P.den = .0007; P.gnd = '#a08258'; } if (th === 'coast' || th === 'marina') { hor = sr('#cfe0ea'); zen = sr('#1f62b8'); } if (th === 'hills') { hor = sr('#d6dbd6'); } if (el < .45) { hor = mix3(hor, sr('#f0d2a4'), .4); P.sun = '#ffdcae'; } }
  if (kind === 'night') { if (th === 'street' || th === 'night-city' || th === 'marina') { hor = sr('#2b2a3c'); P.gnd = '#6a5f52'; } if (th === 'desert') hor = sr('#221f2a'); }
  if (twi) { hor = sr('#7a5a62'); mid = sr('#3c3f66'); zen = sr('#101a3a'); P.lit = '#8a6470'; P.shade = '#262a48'; P.hemi = 1.25; P.sky = '#93a0d8'; }
  if (th === 'forest' && kind !== 'night') P.den *= 1.25; if (wet) { P.den *= 1.7; P.sunI *= kind === 'night' ? 1.15 : .8; if (kind === 'night') P.hemi *= 1.35; }
  const fogSun = sr(P.fogSun), V = c => new THREE.Vector3(c[0], c[1], c[2]);
  const U = { uFogCol: { value: V(hor) }, uFogSun: { value: V(kind === 'night' ? hor : fogSun) }, uSunW: { value: dir.clone() }, uSkyLo: { value: V(toLin(hor).map(v => v * (kind === 'night' ? .8 : 1.05))) }, uSkyHi: { value: V(toLin(zen).map(v => v * 1.15)) }, uFogDen: { value: P.den }, uTime: { value: 0 }, uNight: { value: S.night ? 1 : 0 }, uWet: { value: wet ? 1 : 0 }, uGlow: { value: S.night ? 3.4 : kind === 'dusk' ? 2 : 1.4 }, uShR: { value: q.shadowR } };
  const sun = new THREE.DirectionalLight(P.sun, P.sunI), hemi = new THREE.HemisphereLight(P.sky, P.gnd, P.hemi); hemi.position.set(0, 1, 0);
  sun.position.copy(dir).multiplyScalar(200); if (q.shadow) { sun.castShadow = true; const c = sun.shadow.camera, r = q.shadowR * .78; c.left = c.bottom = -r; c.right = c.top = r; c.near = 1; c.far = 420; sun.shadow.mapSize.set(q.shadow, q.shadow); sun.shadow.bias = -.0006; sun.shadow.normalBias = .06; sun.shadow.radius = 1.6; if (kind === 'night') sun.shadow.intensity = .5; }
  return { kind, P, U, dir, sun, hemi, hor, mid, zen, fogSun, fog: new THREE.FogExp2(new THREE.Color().setRGB(hor[0], hor[1], hor[2], THREE.SRGBColorSpace), P.den) };
}

export function buildSky(THREE, track, L, env, detail, q) {
  const { P, U, hor, mid, zen } = env, group = new THREE.Group(), V = c => new THREE.Vector3(...c), night = !!track.scene?.night; group.name = 'sky';
  const g = new THREE.SphereGeometry(100, 32, 24), m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false, uniforms: { ...U, uMid: { value: V(mid) }, uZen: { value: V(zen) }, uCl: { value: V(sr(P.lit)) }, uCs: { value: V(sr(P.shade)) }, uCov: { value: P.cloud }, uGrd: { value: detail.ground }, uSunC: { value: V(sr(P.sun)) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`varying vec3 vD; uniform vec3 uFogCol, uFogSun, uSunW, uMid, uZen, uCl, uCs, uSunC; uniform float uCov, uTime, uNight; uniform sampler2D uGrd;
    float n2(vec2 p){ return texture2D(uGrd, p).b; }
    void main(){ vec3 d = normalize(vD); float h = d.y, mu = max(dot(d, uSunW), 0.); vec3 c = mix(uFogCol, uFogSun, pow(mu, 6.) * .75); c = mix(c, uMid, smoothstep(.0, .2, h)); c = mix(c, uZen, smoothstep(.08, .8, h)); float day = 1. - uNight;
      c += uSunC * (smoothstep(.9994, .9998, mu) * 1.5 + pow(mu, 500.) * .6 + pow(mu, 50.) * .2 + pow(mu, 8.) * .1) * day;
      if (uNight > .5 && h > .02) { vec2 sp = d.xz / (h + .5) * 90.; vec2 id = floor(sp); float r = fract(sin(dot(id, vec2(12.98, 78.23))) * 43758.5); vec2 f = fract(sp) - .5; c += vec3(.7, .78, 1.) * smoothstep(.12, .0, length(f)) * step(.965, r) * smoothstep(.05, .5, h) * (r * 20. - 19.2); }
      if (h > .015) { vec2 p = d.xz / (h + .14) * .055 + uTime * .00022; float a = n2(p) * .56 + n2(p * 2.9 + .3) * .27 + n2(p * 8.3) * .17; vec2 q = p + uSunW.xz * .012; float b = n2(q) * .56 + n2(q * 2.9 + .3) * .27 + n2(p * 19.) * .17; float cv = smoothstep(uCov - .03, uCov + .12, a); float li = clamp(.62 + (a - b) * 5. - (a - uCov) * 1.3, 0., 1.); vec3 cc = mix(uCs, uCl, li) + uSunC * pow(mu, 12.) * .2 * day; cc = mix(cc, c, .25 + .5 * (1. - smoothstep(.02, .3, h))); c = mix(c, cc, cv * smoothstep(.015, .16, h) * .92); }
      gl_FragColor = vec4(c, 1.); }` });
  const dome = new THREE.Mesh(g, m); dome.frustumCulled = false; dome.renderOrder = -1000; group.add(dome);

  // ridgelines painted on far cylinders, in display colours so they melt into the haze exactly
  const th = track.scene?.theme || 'park', amp = { forest: 5.2, hills: 4.6, park: 3.4, desert: 1.5, street: 1.9, coast: 2.2, 'night-city': 1.6, marina: 6.5 }[th] ?? 2, sd = hashStr(track.id || 'x') % 997, seg = 180, pos = [], col = [], idx = [];
  const peaks = (track.scene?.landmarks || []).filter(l => l.type === 'mountains').map(l => { const i = L.idx(l.s), s = l.side === 'L' ? -1 : 1; return { a: Math.atan2(L.rx[i] * s, -L.rz[i] * s), alp: l.dist >= 6000 && /spielberg|monza|lasvegas|suzuka|^dev/.test(track.id) ? 1 : 0 }; });
  const seas = (track.scene?.water || []).filter(w => w.dist < 200).map(w => { let x = 0, z = 0; const s = w.side === 'L' ? -1 : 1; L.each(w.s0, w.s1, i => { x += L.rx[i] * s; z += L.rz[i] * s; }); return Math.atan2(x, -z); });
  const tint = night ? '#0b0f18' : { desert: '#a58a68', forest: '#3f5a46', hills: '#6a7a5a', marina: '#7c8474', coast: '#7a8272' }[th] || '#5f7a5c', wd = a => Math.abs(((a + 9.42478) % 6.28318) - 3.14159);
  for (let k = 0; k < 3; k++) { const base = pos.length / 3, haze = [.74, .56, .36][k], R = 90 - k * 6, c = mix3(sr(tint), hor, night ? haze * .8 : haze);
    for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a); let e = Math.pow(fbm(cx * (2.2 + k) + sd + k * 31, cz * (2.2 + k) + sd, 5), 1.7) * amp * [2.3, 1.7, 1][k]; const head = Math.atan2(cx, -cz); for (const p of peaks) if (k < 2) { const w = 1 - smooth(.35, 1.25, wd(head - p.a)); e += w * (p.alp ? [7, 4.5][k] * (.45 + Math.abs(fbm(cx * 7 + sd, cz * 7 + k * 7, 5) - .5) * 2) : [5, 3.6][k] * (.5 + fbm(cx * 3 + sd, cz * 3 + k * 7, 3))); } for (const p of seas) e *= smooth(.7, 1.35, wd(head - p));
      const y = Math.tan(e * Math.PI / 180) * R; pos.push(cx * R, -3, cz * R, cx * R, y * .55, cz * R, cx * R, y, cz * R); const snow = k === 0 && peaks.some(p => p.alp) ? smooth(6.5, 10, e) * .4 : 0; const top = mix3(c, [.95, .96, 1], night ? 0 : snow); const low = mix3(c, hor, .55); col.push(...hor, ...low, ...top);
      if (i < seg) for (let j = 0; j < 2; j++) { const o = base + i * 3 + j; idx.push(o, o + 1, o + 4, o, o + 4, o + 3); } } }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); rg.setIndex(idx);
  const rm = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { uFogCol: U.uFogCol, uFogSun: U.uFogSun, uSunW: U.uSunW }, vertexShader: 'attribute vec3 color; varying vec3 vC, vD; void main(){ vC = color; vD = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }', fragmentShader: 'varying vec3 vC, vD; uniform vec3 uFogCol, uFogSun, uSunW; void main(){ float mu = max(dot(normalize(vD), uSunW), 0.); gl_FragColor = vec4(vC + (uFogSun - uFogCol) * pow(mu, 6.) * .6, 1.); }' });
  const ridge = new THREE.Mesh(rg, rm); ridge.frustumCulled = false; ridge.renderOrder = -999; group.add(ridge);

  // small HDR panorama for car reflections (optional: scene.environment = world.envMap)
  const W = 128, H = 64, ed = new Uint16Array(W * H * 4), hf = THREE.DataUtils.toHalfFloat, zl = toLin(zen), ml = toLin(mid), hl = toLin(hor), gl = toLin(sr(night ? '#1b1c1f' : '#55564f')), sc = toLin(sr(P.sun));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const la = (y + .5) / H * Math.PI - Math.PI / 2, lo = (x + .5) / W * Math.PI * 2 - Math.PI, dy = Math.sin(la), cx = Math.cos(la) * Math.cos(lo), cz = Math.cos(la) * Math.sin(lo); let c;
    if (dy > 0) { c = mix3(hl, ml, smooth(0, .2, dy)); c = mix3(c, zl, smooth(.08, .8, dy)); if (!night) { const cl = smooth(P.cloud, P.cloud + .14, fbm(cx / (dy + .2) * 2 + 5, cz / (dy + .2) * 2 + 5, 4)); c = mix3(c, [.95, .97, 1], cl * .6); const mu = Math.max(0, cx * env.dir.x + dy * env.dir.y + cz * env.dir.z); c = c.map((v, i) => v + sc[i] * (Math.pow(mu, 300) * 26 + Math.pow(mu, 14) * .5)); } else { const f = smooth(.93, 1, Math.cos(lo * 7)) * smooth(.3, .34, dy) * (1 - smooth(.5, .54, dy)); c = c.map((v, i) => v + f * 16 * [1, .98, .92][i] + .03); } }
    else { c = mix3(hl, gl, smooth(0, -.12, dy)); if (night) c = c.map(v => v + .06); else c = c.map(v => v * .9); }
    const o = (y * W + x) * 4; ed[o] = hf(c[0]); ed[o + 1] = hf(c[1]); ed[o + 2] = hf(c[2]); ed[o + 3] = hf(1); }
  const envMap = new THREE.DataTexture(ed, W, H, THREE.RGBAFormat, THREE.HalfFloatType); envMap.mapping = THREE.EquirectangularReflectionMapping; envMap.colorSpace = THREE.LinearSRGBColorSpace; envMap.minFilter = envMap.magFilter = THREE.LinearFilter; envMap.wrapS = THREE.RepeatWrapping; envMap.needsUpdate = true;
  return { group, envMap, dispose() { g.dispose(); m.dispose(); rg.dispose(); rm.dispose(); envMap.dispose(); } };
}
