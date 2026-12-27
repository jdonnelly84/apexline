// Car surface shader: one program draws paint, carbon, rubber, metal, lights and glass from vertex attributes,
// and poses wheels, flaps, suspension and steering in the vertex stage. That keeps each car to a single opaque draw.
import { DIM, swAxis, HEAD } from './shape.js';
const f = v => { const s = String(+v.toFixed(5)); return /[.e]/.test(s) ? s : s + '.'; }, v3 = a => `vec3(${a.map(f).join(',')})`;

const RIG_V = `
attribute vec4 aCol; attribute vec4 aMat; attribute vec4 aRig;
uniform vec4 uSpin; uniform vec4 uTravel; uniform float uSteer; uniform float uAero; uniform float uSW; uniform float uHead;
mat2 r2(float a){ float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
vec3 rigIt(vec3 p, float k){
  int t=int(aRig.x+.5), w=int(aRig.y+.5); float wt=aRig.z/255.;
  if(t==0) return p;
  if(t<=2){
    vec3 h = w<2 ? vec3(w==0?-${f(DIM.FX)}:${f(DIM.FX)}, ${f(DIM.FR)}, ${f(DIM.FZ)}) : vec3(w==2?-${f(DIM.RX)}:${f(DIM.RX)}, ${f(DIM.RR)}, ${f(DIM.RZ)});
    p -= h*k; if(t==1) p.yz = r2(-uSpin[w])*p.yz; if(w<2) p.xz = r2(uSteer)*p.xz; p += h*k; p.y += uTravel[w]*k; return p; }
  if(t==3){ p.y += uTravel[w]*wt*k; return p; }
  if(t==4||t==5){ vec2 q = t==4 ? vec2(${DIM.FPIV.map(f)}) : vec2(${DIM.RPIV.map(f)}); p.yz = r2(uAero*(t==4?.4:.56))*(p.yz-q*k)+q*k; return p; }
  if(t==6){ vec3 a=${v3(swAxis)}, c=${v3(DIM.SW)}*k; float g=-uSW; vec3 q=p-c; return mix(p, c+q*cos(g)+cross(a,q)*sin(g)+a*dot(a,q)*(1.-cos(g)), wt); }
  if(t==7 && k>.5) return ${v3(HEAD)}+(p-${v3(HEAD)})*uHead;
  return p;
}`;
const FRAG_P = `
varying vec4 vCol; varying vec4 vMat; varying vec3 vObj; varying vec3 vObjN; flat varying float vFx;
uniform vec3 uComp; uniform float uBrake; uniform float uRain; uniform float uRev; uniform float uBlur; uniform vec2 uFinish; uniform float uLed;`;
const FRAG_MAP = `
vec3 tex = vec3(1.); int fx = int(vFx+.5);
#ifdef USE_MAP
  { vec4 smp = texture2D(map, vMapUv); if(vMapUv.x > -.01) tex = smp.rgb; }
#endif
float cRough = vMat.x, cMetal = vMat.y, cCoat = vMat.z;
diffuseColor.rgb = vCol.rgb*tex;
if(fx==3){ float m = mix(tex.r, .16, uBlur); float ring = tex.g; diffuseColor.rgb = mix(vCol.rgb, uComp*.8, clamp(max(m*.9, ring),0.,1.)); }
if(fx==8){ cRough = uFinish.x; cCoat *= uFinish.y; }
#ifdef CAR_HERO
if(vMat.w>.5 && fx==0){
  vec3 an=abs(vObjN); vec2 q = an.y>.62 ? vObj.xz : an.x>.6 ? vObj.zy : vObj.xy; q = mat2(.7071,.7071,-.7071,.7071)*q*190.;
  float fw = max(fwidth(q.x),fwidth(q.y)); vec2 c=floor(q), l=fract(q)-.5; float tw = step(1.5, mod(c.x+c.y+mod(c.y,2.)*0., 4.));
  float s = tw>.5 ? 1.35-2.2*l.x*l.x : .55+.5*(1.-3.*l.y*l.y); float k = 1.-smoothstep(.25,.8,fw);
  diffuseColor.rgb *= mix(1., s, k); cRough = mix(cRough, tw>.5 ? .3 : .46, k); }
#endif
`;

export function carMaterial(THREE, { hero, map, env, uniforms, envIntensity }) {
  const P = { map, envMap: env, envMapIntensity: envIntensity, roughness: 1, metalness: 1, color: 0xffffff };
  const m = hero ? new THREE.MeshPhysicalMaterial({ ...P, clearcoat: 1, clearcoatRoughness: .05, specularIntensity: .5 }) : new THREE.MeshStandardMaterial(P);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + RIG_V + '\nvarying vec4 vCol; varying vec4 vMat; varying vec3 vObj; varying vec3 vObjN; flat varying float vFx;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = rigIt(normal, 0.);')
      .replace('#include <begin_vertex>', 'vec3 transformed = rigIt(position, 1.); vCol=aCol; vMat=aMat; vObj=position; vObjN=normal; vFx=aRig.w;');
    const ao = THREE.ShaderChunk.aomap_fragment.replace('#ifdef USE_AOMAP', '{').replace(/float ambientOcclusion = [^;]+;/, 'float ambientOcclusion = vCol.a;').replace(/#endif\s*$/, 'reflectedLight.directDiffuse *= mix(1., ambientOcclusion, .35); }');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + (hero ? '\n#define CAR_HERO\n' : '') + FRAG_P)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', hero ? 'float roughnessFactor = cRough;' : 'float roughnessFactor = fx==8 || vMapUv.x > -.01 ? mix(cRough, .16, cCoat*.55) : cRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal;')
      .replace('#include <emissivemap_fragment>', `
        if(fx==1) totalEmissiveRadiance += vec3(1.25,.004,.004)*uRain;
        if(fx==2) totalEmissiveRadiance += vec3(2.4,.3,.02)*uBrake*uBrake;
        if(fx==5) totalEmissiveRadiance += vCol.rgb*(uRev>vMat.w ? 1.1*uLed : .015);`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= cCoat;\n#endif')
      .replace('#include <aomap_fragment>', ao);
  };
  m.customProgramCacheKey = () => 'apexcar' + (hero ? 1 : 0);
  return m;
}
export function carDepthMaterial(THREE, uniforms) {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = sh => { Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + RIG_V).replace('#include <begin_vertex>', 'vec3 transformed = rigIt(position, 1.);'); };
  m.customProgramCacheKey = () => 'apexcardepth'; return m;
}

// Procedural HDR surroundings for reflections. sky: clear|dusk|night|overcast; sun az/el in degrees (az clockwise from north).
export function makeCarEnv(THREE, { sky = 'clear', az = 210, el = 42, ground = '#6a6c62' } = {}) {
  const W = 512, H = 256, d = new Uint16Array(W * H * 4), h = THREE.DataUtils.toHalfFloat;
  const S = { clear: { z: [.07, .18, .52], h: [.82, .98, 1.15], sun: [70, 62, 48], cl: 1.1, g: .26 }, dusk: { z: [.1, .13, .34], h: [1.35, .66, .36], sun: [46, 22, 9], cl: .4, g: .16 },
    night: { z: [.008, .011, .022], h: [.05, .055, .08], sun: [0, 0, 0], cl: .02, g: .05 }, overcast: { z: [.62, .66, .72], h: [.85, .88, .92], sun: [1.2, 1.2, 1.2], cl: .35, g: .28 } }[sky] ?? {};
  const G = new THREE.Color(ground), a = az * Math.PI / 180, e = el * Math.PI / 180, sx = Math.sin(a) * Math.cos(e), sy = Math.sin(e), sz = -Math.cos(a) * Math.cos(e);
  const n = (x, y) => Math.sin(x * 3.1 + Math.sin(y * 5.3 + x)) * .5 + Math.sin(x * 7.3 + y * 11.1 + 1.7) * .3 + Math.sin(x * 17 - y * 9.7) * .2;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = ((j + .5) / H - .5) * Math.PI, u = ((i + .5) / W - .5) * 2 * Math.PI, y = Math.sin(v), c = Math.cos(v), x = Math.cos(u) * c, z = Math.sin(u) * c; let r, g, b;
    const tree = .03 + .028 * (n(u * 2, .3) * .5 + .5);
    if (y > tree) { const t = Math.pow(y, .42); r = S.h[0] + (S.z[0] - S.h[0]) * t; g = S.h[1] + (S.z[1] - S.h[1]) * t; b = S.h[2] + (S.z[2] - S.h[2]) * t;
      const q = Math.max(0, n(x / (y + .25) * 1.3, z / (y + .25) * 1.3) - .12) * S.cl * Math.min(1, y * 5); r += q; g += q; b += q * .96;
      if (sky === 'night') { // rows of soft floodlights
        const p = Math.abs(((u / (2 * Math.PI) * 14) % 1 + 1) % 1 - .5), q2 = Math.exp(-((y - .3) ** 2) / .0012) * Math.exp(-p * p * 160); r += 34 * q2; g += 36 * q2; b += 40 * q2; }
      const s = x * sx + y * sy + z * sz; const k = s > .9985 ? 1 : Math.max(0, (s - .97) / .0285) ** 3 * .05 + Math.max(0, s) ** 24 * .008; r += S.sun[0] * k; g += S.sun[1] * k; b += S.sun[2] * k;
    } else if (y > -.012) { r = .055 * (1 + S.g); g = .075 * (1 + S.g); b = .05 * (1 + S.g); if (sky === 'night') { r *= .3; g *= .3; b *= .4; } }
    else { const t = Math.min(1, -y * 2.2), as = .24 * S.g * 2; r = (G.r * (1 - t) * 1.1 + t * as * .9) * S.g * 2.6; g = (G.g * (1 - t) * 1.1 + t * as * .92) * S.g * 2.6; b = (G.b * (1 - t) * 1.1 + t * as) * S.g * 2.6; }
    const o = (j * W + i) * 4; d[o] = h(Math.min(r, 90)); d[o + 1] = h(Math.min(g, 90)); d[o + 2] = h(Math.min(b, 90)); d[o + 3] = h(1);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.LinearSRGBColorSpace; t.needsUpdate = true; return t;
}
