// The world's shaders. A handful of materials cover everything: road surfaces, ground, solid scenery, cut-outs, water, glows, sky.
import { LAYER } from './textures.js';

const HEAD = /* glsl */`
#include <common>
uniform vec3 uFogCol, uFogSun, uSunW, uSkyLo, uSkyHi; uniform float uFogDen, uTime, uNight, uWet, uGlow, uShR;
varying vec3 vN, vP, vW;
`;
const VERT = (pars, body, post = '') => /* glsl */`
${HEAD}
#include <shadowmap_pars_vertex>
attribute vec4 aL; varying vec4 vL;
${pars}
void main(){
  vec3 objectNormal = normal; vec3 transformed = position; vL = aL;
  ${body}
  #ifdef USE_INSTANCING
    mat3 im = mat3(instanceMatrix); objectNormal = normalize(im * objectNormal);
    vec4 worldPosition = modelMatrix * instanceMatrix * vec4(transformed, 1.);
  #else
    vec4 worldPosition = modelMatrix * vec4(transformed, 1.);
  #endif
  ${post}
  vec3 transformedNormal = normalMatrix * objectNormal; vN = transformedNormal; vW = worldPosition.xyz;
  vec4 mvPosition = viewMatrix * worldPosition; vP = -mvPosition.xyz; gl_Position = projectionMatrix * mvPosition;
  #define HAS_NORMAL
  #include <shadowmap_vertex>
}`;
const FRAG = (pars, body, o = {}) => /* glsl */`
${HEAD}
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
varying vec4 vL;
${pars}
vec3 skyRef(vec3 r){ float h = clamp(r.y, 0., 1.); return mix(uSkyLo, uSkyHi, pow(h, .5)); }
float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float band(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
void main(){
  vec3 alb = vec3(1.), emi = vec3(0.), refl = vec3(0.); float alpha = 1., gloss = 0., wrapL = 0.; vec3 N = normalize(vN); ${o.double ? 'if (!gl_FrontFacing) N = -N;' : ''}
  float dist = length(vP); vec3 V = vP / dist;
  ${body}
  float sh = 1.;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    ${o.noShadow ? '' : `if (receiveShadow && dist < uShR) { DirectionalLightShadow ds = directionalLightShadows[0];
      sh = getShadow(directionalShadowMap[0], ds.shadowMapSize, ds.shadowIntensity, ds.shadowBias, ds.shadowRadius, vDirectionalShadowCoord[0]); sh = mix(sh, 1., smoothstep(uShR * .72, uShR, dist)); }`}
  #endif
  vec3 L = directionalLights[0].direction; float nl = max((dot(N, L) + wrapL) / (1. + wrapL), 0.);
  vec3 hemi = mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, .5 * dot(N, hemisphereLights[0].direction) + .5);
  vec3 col = alb * RECIPROCAL_PI * (directionalLights[0].color * nl * sh + hemi) * vL.x;
  if (gloss > 0.) { float nh = max(dot(N, normalize(L + V)), 0.); col += directionalLights[0].color * sh * vL.x * gloss * pow(nh, 14. + 220. * uWet) * (.008 + .055 * pow(1. - max(dot(N, V), 0.), 3.)) * (1. + 7. * uWet); }
  ${o.sway ? '' : 'col += alb * vec3(1., .94, .84) * vL.y * 1.05;'} // tunnel lamps: baked per vertex in the spare sway channel
  col += refl + emi;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float f = 1. - exp(-uFogDen * uFogDen * dist * dist); vec3 wd = normalize(vW - cameraPosition);
  float sg = pow(max(dot(wd, uSunW), 0.), 6.) * .75; gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uFogCol, uFogSun, sg), f);
  ${o.post || ''}
}`;

export function makeMaterials(THREE, q, U) {
  const made = [], mat = (vs, fs, o = {}) => { const m = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, lights: true, uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.lights), U, o.u || {}), side: o.side ?? THREE.FrontSide, transparent: !!o.transparent, depthWrite: o.depthWrite ?? true, defines: o.defines || {} }); if (o.a2c) m.alphaToCoverage = true; if (o.poly) { m.polygonOffset = true; m.polygonOffsetFactor = o.poly; m.polygonOffsetUnits = o.poly; } made.push(m); return m; };

  // ---- tarmac family: road, kerbs, run-off, pit lane, concrete. aS = (d, s, kind, p)  aX = (wl, wr, rubber centre, rubber amount) or per-kind extras
  const surfV = VERT('attribute vec4 aC, aS, aX; varying vec4 vC, vS, vX;', 'vC = aC; vS = aS; vX = aX;');
  const surfF = FRAG(/* glsl */`uniform sampler2D uAsph; uniform vec3 uKA, uKB, uKC, uPA, uPB; uniform float uPole, uSL; varying vec4 vC, vS, vX;`, /* glsl */`
    float d = vS.x, s = vS.y, kind = floor(vS.z + .5), p = vS.w; vec2 uv = vec2(d, s); float fw = fwidth(d) * .7 + .004, fs = fwidth(s) * .7 + .004;
    vec4 t1 = texture2D(uAsph, uv / 2.7), t2 = texture2D(uAsph, uv / vec2(23., 61.)); float st = texture2D(uAsph, uv / vec2(9., 230.)).b;
    float g = t1.r * 2.12, near = 1. - smoothstep(18., 70., dist); alb = vC.rgb; gloss = 1.;
    float tone = (.62 + .38 * g) * (.78 + .44 * t2.g) * (.86 + .28 * st);
    if (kind < .5) {
      tone *= mix(1., .8 + .2 * texture2D(uAsph, uv / 13.).a, .6 * near);
      float cell = floor(s / 47.), h = h11(cell + 3.), h2 = h11(cell + 71.);
      if (h > .56) { float c0 = mix(-vX.x, vX.y * .4, h2), s0 = cell * 47. + 4. + h2 * 9.; float m = band(d, c0, c0 + 3.4, fw) * band(s, s0, s0 + 12. + h * 18., fs); float e = band(d, c0 - .06, c0 + 3.46, fw) * band(s, s0 - .06, s0 + 12.06 + h * 18., fs) - m; tone *= 1. - m * (h > .8 ? .2 : -.16) - e * .4; }
      tone *= 1. - .22 * (1. - smoothstep(0., .03 + fw, abs(d - .35))) * near * smoothstep(.35, .6, t2.r + st * .3);
      float dl = d - vX.z, wide = exp(-dl * dl / 6.5), tr = exp(-pow((abs(dl) - .8) / .42, 2.));
      float rub = vX.w * (wide * .5 + tr * .3) * (.72 + .56 * st);
      float sk = smoothstep(.6, .72, texture2D(uAsph, uv / vec2(3.1, 57.)).b) * smoothstep(.55, .95, vX.w) * wide; rub += sk * .3;
      tone *= 1. - min(rub, .74); gloss = 1. + rub * 1.6;
      float edge = min(d + vX.x, vX.y - d); tone *= 1. + .16 * (1. - smoothstep(.2, 1.6, edge)) * t2.r;
      alb *= tone; float wl = band(edge, .1, .27, fw) * (.72 + .28 * g) * (.86 + .2 * t2.g); alb = mix(alb, vec3(.72, .72, .7), clamp(wl, 0., 1.) * .95);
      #ifdef START
        if (s > -230. && s < uSL + 2.) {
          float ck = band(s, -.6, .6, fs); if (ck > .001) { float c = mod(floor((d + 40.) / .4) + floor((s + 4.6) / .4), 2.); alb = mix(alb, mix(vec3(.02), vec3(.8), c), ck); }
          if (uSL > 3.) alb = mix(alb, vec3(.76), band(s, uSL - .1, uSL + .1, fs)); float q0 = uSL - s - 7., k = floor((q0 + 1.) / 8.); if (k >= 0. && k < 22.) { float u = q0 - k * 8., cx = (mod(k, 2.) < .5 ? uPole : -uPole) * min(3.4, min(vX.x, vX.y) * .5), a = abs(d - cx); float m = band(u, -.16, 0., fs) * (1. - smoothstep(1.32 - fw, 1.32 + fw, a)) + band(a, 1.2, 1.34, fw) * band(u, -.16, 1.1, fs); alb = mix(alb, vec3(.78), clamp(m, 0., 1.) * (.75 + .25 * g)); alb *= 1. - .35 * exp(-pow((a - .8) / .28, 2.)) * band(u, 1.5, 6.5, .8); }
        }
      #endif
    } else if (kind < 1.5) { // run-off tarmac, with painted bands where vX.x > 0
      alb *= tone * (1. + .25 * t2.r); float pm = vX.x; if (pm > .01) { float k = (s + p * 1.1) / 9., f = fract(k), w = fwidth(k) + .002, a = smoothstep(0., w, f) - smoothstep(.5, .5 + w, f); float inb = band(p, 1.7, 1.7 + vX.y, fw); vec3 pc = mix(uPA, uPB, a); alb = mix(alb, pc * (.7 + .3 * g), inb * pm * .86); float ln = band(p, 1.5, 1.7, fw) + band(p, 1.7 + vX.y, 1.9 + vX.y, fw); alb = mix(alb, vec3(.68), clamp(ln, 0., 1.) * pm); }
      float sc = smoothstep(.66, .78, texture2D(uAsph, vec2(d + s * .06, s) / vec2(6., 83.)).b); tone = 1. - sc * .22; alb *= tone;
    } else if (kind < 2.5) { // kerb: p across 0..1
      float k = s / 2.2, f = fract(k), w = fwidth(k) + .001, a = clamp(min(f, .5 - f) / w + .5, 0., 1.); a = f < .5 ? a : 1. - clamp(min(f - .5, 1. - f) / w + .5, 0., 1.);
      vec3 kc = mix(uKB, uKA, a); kc = mix(kc, uKC, smoothstep(.8 - .01, .81, p)); float rf = 1. - smoothstep(6., 30., dist); float saw = fract(s / .44); kc *= mix(1., .7 + .5 * saw, rf * .75 * step(p, .8));
      alb = kc * (.66 + .34 * g) * (.8 + .36 * t2.g); float dirt = (1. - smoothstep(0., .75, p)) * (.35 + .4 * st); alb = mix(alb, vec3(.035), dirt * .62);
    } else if (kind < 3.5) { // pit lane: p metres from inner edge, vX.x lane width, vX.y box zone, vX.z box coordinate (one unit per team box)
      alb *= tone * .95; float w0 = vX.x, m = band(p, .12, .3, fw); float bx = vX.y; m += band(p, 4.5, 4.64, fw) * bx + band(p, w0 - .3, w0 - .12, fw) * (1. - bx);
      if (bx > .5) { float q = fract(vX.z), a = abs(q - .5), fq = fwidth(vX.z) + .0005; float inn = band(p, 4.7, 7.8, fw), bo = band(a, .24, .247, fq) * inn + (band(p, 4.7, 4.84, fw) + band(p, 7.66, 7.8, fw)) * (1. - smoothstep(.243 - fq, .243 + fq, a)); m += bo; alb = mix(alb, vec3(.33, .34, .35) * (.8 + .2 * g), smoothstep(8.4, 8.42, p)); alb *= 1. - .4 * inn * exp(-pow((abs(p - 6.2) - .8) / .3, 2.)) * (1. - smoothstep(.1, .3, a)); }
      alb = mix(alb, vec3(.72), clamp(m, 0., 1.) * .9);
    } else { // pavement and concrete aprons
      float j = band(fract(s / 4.), 0., .012, fwidth(s / 4.)) + band(fract(p / 4.), 0., .012, fwidth(p / 4.)); alb *= (.76 + .24 * g) * (.72 + .5 * t2.g) * (1. - .35 * clamp(j, 0., 1.) * near);
    }
    N = normalize(N + (t1.g - .5) * .1 * near * vec3(1., 0., 1.));
    if (uWet > 0.) { float pud = smoothstep(.42, .6, t2.g + t2.b * .25 - .08) * (kind < .5 ? 1. : .7); float wt = uWet * (.55 + .45 * pud); alb *= mix(1., mix(.48, .74, uNight), wt); vec3 R = inverseTransformDirection(reflect(-V, N), viewMatrix); float fr = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.); refl = skyRef(R) * fr * wt * vL.x * mix(.35, .95, pud) * (1. + 1.6 * uNight); gloss *= 1. + 3. * pud; }
  `, {});
  const surface = mat(surfV, surfF, {}), surfaceStart = mat(surfV, surfF, { defines: { START: 1 } });

  // ---- grass, gravel, sand, paving: colour from vertices, detail from world-space maps. aL.z gravel, aL.w paving
  const ground = mat(VERT('attribute vec4 aC; varying vec4 vC;', 'vC = aC;'), FRAG('uniform sampler2D uGrd; uniform vec3 uDry; varying vec4 vC;', /* glsl */`
    vec2 w = vW.xz; vec4 a = texture2D(uGrd, w / 2.3), b = texture2D(uGrd, (w.yx + w * .3) / 8.9), m = texture2D(uGrd, (w + w.yx * vec2(-.31, .27)) / 53.), m2 = texture2D(uGrd, (w.yx + w * vec2(.37, -.21)) / 391.); float gv = vL.z, pv = vL.w, gr = max(1. - gv - pv, 0.);
    float dg = (a.r + b.r) * 1.14, dv = (a.g * .75 + b.g * .25) * 1.95, dp = mix(a.a, b.a, .3) * 1.68, mac = m.b * .6 + m2.b * .4; float det = dg * gr + dv * gv + dp * pv;
    alb = vC.rgb; alb = mix(alb, uDry, gr * smoothstep(.45, .72, mac + (a.r - .4) * .25) * .55); alb *= (.3 + .7 * det) * (.66 + .68 * mac); float lg = dot(alb, vec3(.3, .59, .11)); alb = mix(alb, vec3(lg) * vec3(1.08, 1., .84), gr * .3) * mix(1., .84, gr); wrapL = .25 * gr;
    if (uWet > 0.) { alb *= mix(1., .62, uWet); }
  `), {});

  // ---- solid scenery. aT = (u, v, layer); aC.a = emissive strength
  const isF = `layer > ${LAYER.glass}.0 - .5 && layer < ${LAYER.stone}.0 + .5`;
  const solidF = FRAG('uniform highp sampler2DArray uTex; varying vec4 vC; varying vec3 vT;', /* glsl */`
    float layer = floor(vT.z + .5); vec4 tx = texture(uTex, vec3(vT.xy, layer)); alb = tx.rgb * vC.rgb;
    if (${isF}) { vec2 c = floor(vT.xy * 8.); float h = h11(c.x * 7.1 + c.y * 31.7 + layer); float h3 = h11(c.y * 3.3 + c.x); vec2 f = fract(vT.xy * 8.); emi = tx.a * vC.a * uGlow * mix(vec3(1., .7, .42), vec3(.78, .88, 1.), step(.7, h) * .7) * (.06 + .3 * h3 * h3) * (.55 + .7 * f.y); 
      if (layer < ${LAYER.glass}.0 + .5) { vec3 R = inverseTransformDirection(reflect(-V, N), viewMatrix); float fr = .1 + .9 * pow(1. - max(dot(N, V), 0.), 4.); refl = skyRef(abs(R)) * fr * .75 * (1. - .5 * uNight); } }
    else emi = tx.rgb * vC.rgb * tx.a * vC.a * uGlow;
  `);
  const solid = mat(VERT('attribute vec4 aC; attribute vec3 aT; varying vec4 vC; varying vec3 vT;', 'vC = aC; vT = aT;'), solidF, {});

  // ---- cut-outs: fences, crowds, flags, billboard trees. aO = (billboard half offset, mode) mode 1 = tree card hidden inside the near-tree radius
  const cutF = FRAG('uniform highp sampler2DArray uTex; varying vec4 vC; varying vec3 vT;', /* glsl */`
    float layer = floor(vT.z + .5); vec4 tx = texture(uTex, vec3(vT.xy, layer)); vec2 px = max(abs(dFdx(vT.xy)), abs(dFdy(vT.xy))) * 512.; float mip = max(0., .5 * log2(max(dot(px, px), 1e-6)));
    alpha = tx.a; alb = tx.rgb * vC.rgb; wrapL = .35; emi = alb * vC.a * uGlow; if (layer > 19.5 && layer < 22.5) alb *= 1.3;
    if (layer > ${LAYER.fence}.0 + .5) { alpha *= 1. + mip * .28; alpha = clamp((alpha - .42) / max(fwidth(alpha), .0001) + .5, 0., 1.); } else { alpha = min(alpha * (1.15 + mip * .1), 1.); alpha *= 1. - smoothstep(180., 420., dist); }
    if (alpha < .07) discard;
  `, { double: true, noShadow: true, sway: true });
  const cutV = VERT('attribute vec4 aC; attribute vec3 aT; attribute vec2 aO; varying vec4 vC; varying vec3 vT; uniform float uNear;', /* glsl */`
    vC = aC; vT = aT; float ph = dot(position.xz, vec2(.13, .17)); 
    if (aO.y > .5) { vec2 to = cameraPosition.xz - position.xz; float l = length(to); to /= max(l, .001); transformed.xz += vec2(to.y, -to.x) * aO.x; if (aO.y < 1.5 && l < uNear) transformed = vec3(0., -9999., 0.); objectNormal = normalize(vec3(vec2(to.y, -to.x) * sign(aO.x) * .45 + to * .3, .75).xzy); }
    transformed.x += aL.y * sin(uTime * 2.2 + ph * 6. + position.y * .8) * .35; transformed.y += step(3.5, aO.y) * abs(sin(uTime * 5. + ph * 40.)) * .07;`);
  const cut = mat(cutV, cutF, { side: THREE.DoubleSide, a2c: q.msaa });

  // ---- near 3D trees (instanced); colour multiplies a grey leaf-clump texture
  const treeV = VERT('attribute vec4 aC; attribute vec3 aT; varying vec4 vC; varying vec3 vT; uniform float uNear;', /* glsl */`vC = aC; vT = aT; #ifdef USE_INSTANCING_COLOR
    if (aC.a < .5) vC.rgb *= instanceColor; vL.x *= 1.;
  #endif`.replace('vC = aC; vT = aT; #ifdef', 'vC = aC; vT = aT;\n#ifdef'), /* glsl */`
    #ifdef USE_INSTANCING
      vec3 ctr = (modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.)).xyz; if (distance(ctr.xz, cameraPosition.xz) >= uNear) worldPosition.y = -9999.;
      worldPosition.xz += aL.y * sin(uTime * vec2(1.7, 1.3) + ctr.xz * .3 + position.y) * .16;
    #endif`);
  const treeF = FRAG('uniform highp sampler2DArray uTex; varying vec4 vC; varying vec3 vT;', /* glsl */`
    float layer = floor(vT.z + .5); vec4 tx = texture(uTex, vec3(vT.xy, layer)); alpha = layer < .5 ? 1. : tx.a; alb = tx.rgb * vC.rgb * 1.25; wrapL = .4;
    if (layer > .5) { vec2 px = max(abs(dFdx(vT.xy)), abs(dFdy(vT.xy))) * 512.; float mip = max(0., .5 * log2(max(dot(px, px), 1e-6))); alpha *= 1. + mip * .3; alpha = clamp((alpha - .4) / max(fwidth(alpha), .0001) + .5, 0., 1.); }
    if (alpha < .1) discard;`);
  const tree = mat(treeV, treeF, { side: THREE.DoubleSide, a2c: q.msaa });

  // ---- water
  const water = mat(VERT('attribute vec4 aC; varying vec4 vC;', 'vC = aC;'), FRAG('uniform sampler2D uGrd; varying vec4 vC;', /* glsl */`
    vec2 w = vW.xz; vec3 n1 = texture2D(uGrd, w / 19. + uTime * vec2(.011, .017)).rgb, n2 = texture2D(uGrd, w.yx / 7.3 - uTime * vec2(.03, .021)).rgb, n3 = texture2D(uGrd, w / 83. + uTime * .004).rgb; float k = 1. / (1. + dist * .012);
    vec3 nw = normalize(vec3((n1.b + n2.b - n3.b - .5) * .5 * k + (n1.b - .5) * .06, 1., (n1.r * .4 + n2.b * .8 - .6) * .5 * k)); vec3 vw = normalize(cameraPosition - vW); vec3 R = reflect(-vw, nw); R.y = abs(R.y);
    float fr = .03 + .97 * pow(1. - max(dot(nw, vw), 0.), 5.); alb = vC.rgb * (.8 + .4 * n3.b) * (1. - fr); refl = skyRef(R) * fr * .9; float sp = pow(max(dot(R, uSunW), 0.), 240.) * (1. - uNight); refl += directionalLights[0].color * sp * 2.; N = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
    if (uNight > .5) { float gl = smoothstep(.62, .8, texture2D(uGrd, vec2(w.x / 31., w.y / 31.) + nw.xz * .3).b) * (.4 + .6 * n2.b); refl += vec3(1., .78, .5) * smoothstep(.68, .86, n2.b) * (.3 + gl) * .02 * uGlow * exp(-dist * .004); }
  `, { noShadow: true }), {});
  return { surface, surfaceStart, ground, solid, cut, tree, water, made, dispose() { made.forEach(m => m.dispose()); } };
}
