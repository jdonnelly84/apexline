// Apexline world builder: turns any SPEC track file into a complete circuit scene.
import { Occ, Geo, rng, hashStr, lin, clamp, mixc } from './util.js';
import { Layout, gridSlot, refine, effectiveWalls } from './layout.js';
import { TrackPath } from '../core/path.js';
import { sharedTextures, releaseTextures } from './textures.js';
import { makeMaterials } from './materials.js';
import { skySetup, buildSky } from './sky.js';
import { Terrain } from './terrain.js';
import { prepRoad, planSteps, buildRibbon, planBarriers, buildBarriers } from './road.js';
import { planStands, buildStands, buildPit, buildGantry, buildBridges, buildTunnels, buildFurniture } from './trackside.js';
import { plantTrees, treeModel, placeBuildings, landmarkSpots, buildLandmarks } from './scenery.js';

const Q = {
  high: { name: 'high', shadow: 2048, shadowR: 95, trees: 5200, near: 66, inst: 300, aniso: 8, msaa: true, chunk: 330 },
  medium: { name: 'medium', shadow: 1024, shadowR: 70, trees: 3600, near: 46, inst: 180, aniso: 4, msaa: true, chunk: 330 },
  low: { name: 'low', shadow: 0, shadowR: 1, trees: 2000, near: 0, inst: 0, aniso: 2, msaa: true, chunk: 400 }
};
const STREETY = new Set(['street', 'night-city', 'marina']);

export { effectiveWalls, releaseTextures };
// Optional: paint the shared textures early (for example behind a menu) so the first race loads faster.
export const preloadWorld = (THREE, quality = 'high') => { const q = Q[quality] || Q.high; sharedTextures(THREE, q.name, q.aniso); };

export function buildWorld(THREE, track0, path0, quality = 'high') {
  const track = refine(track0), path = new TrackPath(track);
  const q = Q[quality] || Q.high, S = track.scene || {}, night = !!S.night, theme = S.theme || 'park', wet = track.weather === 'wet', group = new THREE.Group(), T0 = performance.now(), prof = {}; let tp = T0; const lap = k => { const t = performance.now(); prof[k] = Math.round(t - tp); tp = t; }; group.name = 'world';
  const env = skySetup(THREE, track, q, wet), L = new Layout(track, path); lap('layout');
  // a circuit counts as a street circuit when most of its barriers sit right against the road
  let close = 0; for (let i = 0; i < L.n; i++) for (const r of [track.runoff?.l, track.runoff?.r]) if (r?.length && r[Math.floor(i * r.length / L.n)] === 3) close++; const street = close > L.n * 1.8 || (STREETY.has(theme) && close > L.n * .8);
  const ctx = { track, path, track0, path0, L, q, night, theme, street, wet, R: rng(hashStr(track.id || 'apex')), glows: [], standMarks: [], pave: street || theme === 'street' || theme === 'night-city' || theme === 'marina' ? 1 : 0, mow: theme === 'park' || theme === 'forest', near3d: q.near > 0, wind: .7,
    gravCol: lin({ desert: '#cdb48a', forest: '#a9a08e', hills: '#c9b48e', park: '#c4b290' }[theme] || '#bfb297'), runCol: lin(theme === 'desert' ? '#77736c' : '#6e6f71'), wallCol: lin({ 'night-city': '#d9dbde', marina: '#e6e2d8' }[theme] || '#dedcd6'), lampCol: theme === 'marina' || theme === 'coast' ? '#ffe9c8' : '#e6f0ff' };
  const nc = Math.max(4, Math.round(path.length / q.chunk)), chunks = []; for (let k = 0; k < nc; k++) { const c = { i0: Math.round(k * L.n / nc), i1: Math.round((k + 1) * L.n / nc), last: k === nc - 1, start: k === 0 || k === nc - 1, surf: new Geo({ aS: 4, aX: 4 }, 4096), grd: new Geo(null, 4096), sol: new Geo(null, 8192), cut: new Geo({ aO: 2 }, 4096) }; c.surf.noT = c.grd.noT = true; chunks.push(c); }
  ctx.chunkOf = i => { i = ((i % L.n) + L.n) % L.n; let k = Math.min(nc - 1, Math.floor(i / L.n * nc)); while (i < chunks[k].i0) k--; while (i >= chunks[k].i1) k++; return chunks[k]; };
  planStands(ctx); prepRoad(ctx); planBarriers(ctx); lap('plan');
  const terr = ctx.T = new Terrain(track, L, q); terr.urban = ctx.pave > 0; lap('terrain');
  const b = L.b, occ = ctx.occ = new Occ(b.x0 - 420, b.z0 - 420, b.x1 + 420, b.z1 + 420); for (let i = 0; i < L.n; i++) { const a = L.w[0][i] + L.outer[0][i] + .5, c = L.w[1][i] + L.outer[1][i] + .5, m = (c - a) / 2; occ.mark(L.x[i] + L.rx[i] * m, L.z[i] + L.rz[i] * m, (a + c) / 2, L.step / 2, path.heading[i], 2); }
  const flush = () => { for (const m of ctx.standMarks) occ.mark(m[0], m[1], m[2], m[3], m[4], 1); ctx.standMarks.length = 0; };
  buildStands(ctx); buildPit(ctx); buildBridges(ctx); buildTunnels(ctx); flush(); landmarkSpots(ctx); const gantry = buildGantry(ctx, THREE); buildFurniture(ctx); flush(); lap('structures');
  placeBuildings(ctx); lap('buildings'); plantTrees(ctx); lap('trees');
  for (const c of chunks) { planSteps(ctx, c); buildRibbon(ctx, c); buildBarriers(ctx, c); } lap('ribbon');

  // textures and materials
  const { layers: tex, detail } = sharedTextures(THREE, q.name, q.aniso); lap('textures');
  const pal = ctx.pal, V = c => ({ value: new THREE.Vector3(c[0], c[1], c[2]) }), dry = { desert: '#d2bb8e', hills: '#a89a5c', forest: '#6c7440', coast: '#b7a578' }[theme] || '#8f9150';
  Object.assign(env.U, { uTex: { value: tex }, uAsph: { value: detail.asphalt }, uGrd: { value: detail.ground }, uDry: V(lin(dry)), uKA: V(pal[0]), uKB: V(pal[1]), uKC: V(pal[2]), uPA: V(pal[3]), uPB: V(pal[4]), uPole: { value: track.gridSide === 'L' ? -1 : 1 }, uSL: { value: track.startLineS || 0 }, uNear: { value: q.near } });
  const mats = makeMaterials(THREE, q, env.U), sky = buildSky(THREE, track, L, env, detail, q); group.add(sky.group);
  const add = (geo, mat, name, cast, recv, par = group) => { if (!geo) return null; const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = !!cast && !!q.shadow; m.receiveShadow = !!recv && !!q.shadow; m.matrixAutoUpdate = false; if (m.castShadow && geo.userData.cast) { const all = geo.index.count, nc = geo.userData.cast; m.onBeforeShadow = () => geo.setDrawRange(0, nc); m.onAfterShadow = () => geo.setDrawRange(0, all); } par.add(m); return m; };
  chunks.forEach((c, k) => { add(c.surf.build(THREE), c.start ? mats.surfaceStart : mats.surface, 'road' + k, false, true); add(c.grd.build(THREE), mats.ground, 'verge' + k, false, true); add(c.sol.build(THREE), mats.solid, 'solid' + k, true, true); add(c.cut.build(THREE), mats.cut, 'cut' + k, false, false); });
  for (const g of buildLandmarks(ctx)) add(g.build(THREE), mats.solid, 'landmark', false, false);
  for (const m of terr.build(THREE, mats.ground, night, ctx.pave)) { m.matrixAutoUpdate = false; group.add(m); } const water = terr.buildWater(THREE, mats.water, night); if (water) group.add(water); group.add(gantry.mesh); lap('meshes');

  // near trees
  const near = [], depthMats = []; if (q.near) for (const kind of ctx.trees.kinds) { const g = treeModel(kind).build(THREE), m = new THREE.InstancedMesh(g, mats.tree, q.inst); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(q.inst * 3).fill(1), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); m.count = 0; m.frustumCulled = false; m.castShadow = !!q.shadow; m.receiveShadow = false; m.name = 'trees-' + kind;
    const dm = new THREE.ShaderMaterial({ uniforms: { uTex: env.U.uTex }, side: THREE.DoubleSide, vertexShader: 'attribute vec3 aT; varying vec3 vT; varying vec2 vZ; void main(){ vT = aT; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); vZ = gl_Position.zw; }', fragmentShader: '#include <packing>\nuniform highp sampler2DArray uTex; varying vec3 vT; varying vec2 vZ; void main(){ float l = floor(vT.z + .5); if (l > .5 && texture(uTex, vec3(vT.xy, l)).a < .45) discard; gl_FragColor = packDepthToRGBA(.5 * vZ.x / vZ.y + .5); }' }); depthMats.push(dm); m.customDepthMaterial = dm; group.add(m); near.push({ kind, m }); }

  // lamp glows and start-light bloom
  let glow = null; { const gl = ctx.glows, nG = gl.length + ctx.glowDyn.length; const P = new Float32Array(nG * 12), C = new Float32Array(nG * 16), O = new Float32Array(nG * 12), I = []; const all = gl.concat(ctx.glowDyn.map(p => [p[0], p[1], p[2], 3.4, '#ff2010', -1])); let dyn = 0; all.forEach((g, i) => { const c = lin(g[4]), id = g[5] < 0 ? ++dyn : 0; for (let k = 0; k < 4; k++) { P.set([g[0], g[1], g[2]], (i * 4 + k) * 3); C.set([c[0], c[1], c[2], Math.abs(g[5])], (i * 4 + k) * 4); O.set([k === 1 || k === 2 ? 1 : -1, k > 1 ? 1 : -1, g[3] + id * 1000], (i * 4 + k) * 3); } I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); g.setAttribute('aO', new THREE.BufferAttribute(O, 3)); g.setIndex(I);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uLit: { value: 0 }, uFogDen: env.U.uFogDen }, vertexShader: 'attribute vec4 aC; attribute vec3 aO; varying vec4 vC; varying vec2 vO; uniform float uLit, uFogDen; void main(){ float id = floor(aO.z / 1000.), sz = mod(aO.z, 1000.); vC = aC; if (id > .5 && id > uLit + .5) sz = 0.; vec4 p = modelViewMatrix * vec4(position, 1.); float d = -p.z; p.xy += aO.xy * (sz + d * .006) * .5; p.xyz *= 1. - min(.02, .6 / max(d, 1.)); vC.a *= exp(-uFogDen * uFogDen * d * d * .5) * smoothstep(2., 14., d); vO = aO.xy; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec4 vC; varying vec2 vO; void main(){ float r = length(vO); if (r > 1.) discard; float a = pow(1. - r, 3.2) * .55 + exp(-r * r * 60.) * .8 + exp(-abs(vO.y) * 46. - r * 4.) * .3; gl_FragColor = vec4(vC.rgb * a * vC.a, 1.); }' }); glow = new THREE.Mesh(g, m); glow.renderOrder = 20; glow.frustumCulled = false; glow.name = 'glows'; group.add(glow); }

  // rain
  let rain = null; if (wet && quality !== 'low') { const N = 900, P = new Float32Array(N * 12), O = new Float32Array(N * 8), I = [], R = rng(5); for (let i = 0; i < N; i++) { const x = R(), y = R(), z = R(); for (let k = 0; k < 4; k++) { P.set([x, y, z], (i * 4 + k) * 3); O.set([k === 1 || k === 2 ? 1 : -1, k > 1 ? 1 : 0], (i * 4 + k) * 2); } I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aO', new THREE.BufferAttribute(O, 2)); g.setIndex(I); const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: env.U.uTime, uVel: { value: new THREE.Vector3() } }, vertexShader: 'attribute vec2 aO; uniform float uTime; uniform vec3 uVel; varying float vA; void main(){ vec3 b = vec3(26., 14., 26.); vec3 p = position * b; p.y -= uTime * 17.; p = mod(p - cameraPosition, b) - b * .5 + cameraPosition; vec3 fall = normalize(vec3(.06, -1., .04) * 17. - uVel) * -.62; vec3 q = p + fall * aO.y; vec4 v = viewMatrix * vec4(q, 1.); v.x += aO.x * .0065 * (1. + -v.z * .12); vA = smoothstep(.6, 2.5, -v.z) * (1. - smoothstep(8., 13., -v.z)); gl_Position = projectionMatrix * v; }', fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(.8, .86, .92, vA * .2); }' }); rain = new THREE.Mesh(g, m); rain.frustumCulled = false; rain.renderOrder = 30; rain.name = 'rain'; group.add(rain); }

  const { sun, hemi } = env; group.add(sun, sun.target, hemi); lap('extras');
  const buildMs = Math.round(performance.now() - T0); // free builder memory
  for (const c of chunks) c.surf = c.grd = c.sol = c.cut = null;

  // ---- per frame ----
  const pr = {}, last = new THREE.Vector3(1e9, 0, 0), dir = new THREE.Vector3(0, 0, -1), ctr = new THREE.Vector3(), up = new THREE.Vector3(), rt = new THREE.Vector3(), lx = new THREE.Vector3(1e9, 0, 0), M4 = new THREE.Matrix4(); let hint = null, fogged = null;
  rt.set(0, 1, 0).cross(env.dir).normalize(); up.copy(env.dir).cross(rt).normalize();
  function fillTrees(cam) { const r = q.near + 10, g = ctx.trees.grid, i0 = Math.floor((cam.x - r) / 48), i1 = Math.floor((cam.x + r) / 48), j0 = Math.floor((cam.z - r) / 48), j1 = Math.floor((cam.z + r) / 48); for (const n of near) n.c = 0; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = g.get(i + ',' + j); if (!a) continue; for (let k = 0; k < a.length; k++) { const t = a[k], dx = t[0] - cam.x, dz = t[2] - cam.z; if (dx * dx + dz * dz > r * r) continue; for (let e = 0; e < near.length; e++) if (near[e].kind === t[4]) { const n = near[e]; if (n.c >= q.inst) break; const h = t[3], an = t[8] * 6.283, c = Math.cos(an) * h, s = Math.sin(an) * h, A = n.m.instanceMatrix.array, o = n.c * 16, w = n.kind === 'palm' ? 1.35 : 1.12; A[o] = c * w; A[o + 1] = 0; A[o + 2] = -s * w; A[o + 3] = 0; A[o + 4] = 0; A[o + 5] = h; A[o + 6] = 0; A[o + 7] = 0; A[o + 8] = s * w; A[o + 9] = 0; A[o + 10] = c * w; A[o + 11] = 0; A[o + 12] = t[0]; A[o + 13] = t[1]; A[o + 14] = t[2]; A[o + 15] = 1; const C = n.m.instanceColor.array, b = t[7] * (night ? clamp(.14 + .8 * Math.exp(-Math.max(t[6] - 12, 0) / 30)) : 1); C[n.c * 3] = b; C[n.c * 3 + 1] = b * (.96 + t[8] * .08); C[n.c * 3 + 2] = b * .95; n.c++; break; } } } for (const n of near) { n.m.count = n.c; n.m.visible = n.c > 0; if (n.c) { n.m.instanceMatrix.needsUpdate = true; n.m.instanceColor.needsUpdate = true; } } }
  const world = {
    group, sky: sky.group, sunDir: env.dir, lights: { sun, hemi }, fog: env.fog, envMap: sky.envMap, exposure: env.P.exp, layout: L, night, street, buildMs, profile: prof,
    update(dt, cam, t) {
      env.U.uTime.value = t; const sc = group.parent; if (sc && sc.isScene && sc.fog !== env.fog) { fogged = sc; sc.fog = env.fog; }
      const mvx = cam.x - last.x, mvz = cam.z - last.z, mv = Math.hypot(mvx, mvz); if (mv > 60) { hint = null; lx.x = 1e9; } path.project(cam.x, cam.z, hint, pr); if (Math.abs(pr.d) > 80) path.project(cam.x, cam.z, null, pr); hint = pr.s;
      if (mv > .02 && mv < 60) { dir.x += (mvx / mv - dir.x) * .1; dir.z += (mvz / mv - dir.z) * .1; } else if (mv >= 60) { path.at(pr.s, pr); dir.set(pr.tx, 0, pr.tz); } if (rain) rain.visible = !(L.tunnel[L.idx(pr.s)] && Math.abs(pr.d) < 12); if (rain) rain.material.uniforms.uVel.value.set(dt > 0 && mv < 60 ? mvx / dt : 0, 0, dt > 0 && mv < 60 ? mvz / dt : 0); last.copy(cam);
      if (q.shadow) { const c = sun.shadow.camera, R = c.right, tx = 2 * R / q.shadow; ctr.set(cam.x + dir.x * R * .62, cam.y - 1, cam.z + dir.z * R * .62); const a = Math.round(ctr.dot(rt) / tx) * tx, e = Math.round(ctr.dot(up) / tx) * tx, f = ctr.dot(env.dir); sun.target.position.set(rt.x * a + up.x * e + env.dir.x * f, rt.y * a + up.y * e + env.dir.y * f, rt.z * a + up.z * e + env.dir.z * f); sun.position.copy(sun.target.position).addScaledVector(env.dir, 210); }
      if (near.length && Math.hypot(cam.x - lx.x, cam.z - lx.z) > 6) { fillTrees(cam); lx.copy(cam); }
    },
    wallLimits: s => L.wallLimits(s), pitD: s => L.pitD(s), pitBox: k => L.pitBox(k), gridSlot: k => gridSlot(track, k),
    setStartLights(n) { gantry.set(n); glow.material.uniforms.uLit.value = n === 'go' ? 0 : +n || 0; },
    tunnelAt(s) { return L.tunnel[L.idx(s)] === 1; },
    dispose() { if (fogged && fogged.fog === env.fog) fogged.fog = null; group.traverse(o => { o.geometry?.dispose?.(); if (o.isInstancedMesh) o.dispose(); }); mats.dispose(); depthMats.forEach(m => m.dispose()); gantry.dispose(); sky.dispose(); glow.material.dispose(); if (rain) rain.material.dispose(); sun.shadow?.map?.dispose(); sun.dispose(); group.removeFromParent(); group.clear(); }
  };
  return world;
}
