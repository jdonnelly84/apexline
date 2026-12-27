// Car effects: tyre smoke, dust, spray, sparks and skid marks. Three draw calls in total, fixed pools, no per-frame allocation.
// new CarFX(THREE, scene, quality) ; update(dt, simCars, camera) ; setWet(0..1) ; setLight(colour, level) ; clear() ; dispose()
import { DIM } from './shape.js';
const CAP = { high: [520, 160, 1600], medium: [320, 100, 1000], low: [160, 60, 500] };
const WX = [-DIM.FX, DIM.FX, -DIM.RX, DIM.RX], WZ = [DIM.FZ, DIM.FZ, DIM.RZ, DIM.RZ], WW = [.125, .125, .175, .175];
// partial upload without allocating: three clears updateRanges after each upload, so push our own reused record
const span = (at, start, count) => { const r = at._r ??= { start: 0, count: 0 }; r.start = start; r.count = count; at.updateRanges.length = 0; at.updateRanges.push(r); at.needsUpdate = true; };
const rnd = (a, b) => a + (b - a) * Math.random();
const code = s => typeof s === 'number' ? (s === 0 ? 1 : s === 1 ? 2 : 0) : s === 'grass' ? 1 : s === 'gravel' ? 2 : 0; // 0 hard, 1 grass, 2 gravel

export class CarFX {
  constructor(THREE, scene, quality = 'high') {
    this.scene = scene; const [NP, NS, NK] = CAP[quality] ?? CAP.high; this.NP = NP; this.NS = NS; this.NK = NK; this.wet = 0; this.state = new WeakMap(); this.pi = 0; this.si = 0; this.ki = 0; this.t = 0; this.kick = 0;
    const DU = THREE.DynamicDrawUsage, quad = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), inst = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); a.setUsage(DU); return a; };
    this.light = { value: new THREE.Color(1, 1, 1) };
    // soft particles
    const g = this.pg = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(quad, 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iPos', this.aPos = inst(NP, 4)); g.setAttribute('iCol', this.aCol = inst(NP, 4)); g.setAttribute('iRot', this.aRot = inst(NP, 2)); g.instanceCount = 0;
    this.puff = new THREE.CanvasTexture(puffs()); this.puff.generateMipmaps = true;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]); uniforms.map = { value: this.puff }; uniforms.uLight = this.light;
    const pm = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, fog: true, vertexShader: `
      attribute vec4 iPos; attribute vec4 iCol; attribute vec2 iRot; varying vec2 vU; varying vec4 vC;
      #include <fog_pars_vertex>
      void main(){ vec4 mvPosition = viewMatrix*vec4(iPos.xyz,1.); float c=cos(iRot.x), s=sin(iRot.x); mvPosition.xy += mat2(c,s,-s,c)*position.xy*iPos.w;
        gl_Position = projectionMatrix*mvPosition; vU = (position.xy*.5+.5)*.5 + vec2(mod(iRot.y,2.), floor(iRot.y/2.))*.5; vC = iCol; vC.a *= smoothstep(.6, 3.5, -mvPosition.z);
        #include <fog_vertex>
      }`, fragmentShader: `
      uniform sampler2D map; uniform vec3 uLight; varying vec2 vU; varying vec4 vC;
      #include <common>
      #include <fog_pars_fragment>
      void main(){ vec4 t = texture2D(map, vU); float a = t.a*vC.a; if(a<.004) discard; gl_FragColor = vec4(vC.rgb*(.72+.42*t.r)*uLight, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }` });
    this.pm = new THREE.Mesh(g, pm); this.pm.frustumCulled = false; this.pm.renderOrder = 20; scene.add(this.pm);
    this.P = { x: new Float32Array(NP), y: new Float32Array(NP), z: new Float32Array(NP), vx: new Float32Array(NP), vy: new Float32Array(NP), vz: new Float32Array(NP), life: new Float32Array(NP), max: new Float32Array(NP), size: new Float32Array(NP), grow: new Float32Array(NP), r: new Float32Array(NP), g: new Float32Array(NP), b: new Float32Array(NP), a: new Float32Array(NP), rot: new Float32Array(NP), vr: new Float32Array(NP), drag: new Float32Array(NP), grav: new Float32Array(NP), tile: new Float32Array(NP) };
    // sparks: camera-facing streaks between previous and current position
    const h = this.sg = new THREE.InstancedBufferGeometry(); h.setAttribute('position', new THREE.BufferAttribute(quad, 3)); h.setIndex([0, 1, 2, 0, 2, 3]); h.setAttribute('iA', this.sA = inst(NS, 4)); h.setAttribute('iB', this.sB = inst(NS, 3)); h.instanceCount = 0;
    this.sm = new THREE.Mesh(h, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: `
      attribute vec4 iA; attribute vec3 iB; varying float vL; varying vec2 vU;
      void main(){ vec4 a=viewMatrix*vec4(iA.xyz,1.), b=viewMatrix*vec4(iB,1.); vec2 d=b.xy-a.xy; float l=length(d); d = l>1e-5 ? d/l : vec2(1.,0.); vec4 p = position.x<0. ? a : b; p.xy += (d*position.x + vec2(-d.y,d.x)*position.y)*(.006+.0011*-p.z); vL=iA.w; vU=position.xy; gl_Position=projectionMatrix*p; }`, fragmentShader: `
      varying float vL; varying vec2 vU; void main(){ float k = (1.-abs(vU.y))*(.35+.65*(vU.x*.5+.5)); vec3 c = mix(vec3(1.,.22,.03), vec3(1.,.86,.55), vL); gl_FragColor = vec4(c*2.2*k*min(1.,vL*2.5), 1.);
      #include <colorspace_fragment>
      }` })); this.sm.frustumCulled = false; this.sm.renderOrder = 21; scene.add(this.sm);
    this.S = { x: new Float32Array(NS), y: new Float32Array(NS), z: new Float32Array(NS), vx: new Float32Array(NS), vy: new Float32Array(NS), vz: new Float32Array(NS), life: new Float32Array(NS), max: new Float32Array(NS), fl: new Float32Array(NS) };
    // skid marks: ring buffer of quads lying on the road
    const k = this.kg = new THREE.BufferGeometry(), ix = new Uint16Array(NK * 6); for (let i = 0; i < NK; i++) ix.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    k.setAttribute('position', this.kP = new THREE.BufferAttribute(new Float32Array(NK * 12), 3).setUsage(DU)); k.setAttribute('aA', this.kA = new THREE.BufferAttribute(new Float32Array(NK * 8), 2).setUsage(DU)); k.setIndex(new THREE.BufferAttribute(ix, 1));
    const ku = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]);
    this.km = new THREE.Mesh(k, new THREE.ShaderMaterial({ uniforms: ku, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, vertexShader: `
      attribute vec2 aA; varying vec2 vA;
      #include <fog_pars_vertex>
      void main(){ vA=aA; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`, fragmentShader: `
      varying vec2 vA;
      #include <common>
      #include <fog_pars_fragment>
      void main(){ float e=1.-pow(abs(vA.y),6.); gl_FragColor=vec4(vec3(.012), clamp(vA.x,0.,1.)*e*(.86+.14*cos(vA.y*14.)));
      #include <colorspace_fragment>
      #include <fog_fragment>
      }` })); this.km.frustumCulled = false; this.km.renderOrder = 2; this.km.visible = false; scene.add(this.km);
    this._w = [0, 0, 0];
  }
  setWet(w) { this.wet = w; }
  setLight(color, level = 1) { this.light.value.set(color).multiplyScalar(level); } // tint particles for dusk/night
  clear() { this.P.life.fill(0); this.S.life.fill(0); this.kA.array.fill(0); this.kA.updateRanges.length = 0; this.kA.needsUpdate = true; this.state = new WeakMap(); }
  _emit(x, y, z, vx, vy, vz, max, size, grow, r, g, b, a, drag, grav) {
    const P = this.P, i = this.pi; this.pi = (i + 1) % this.NP; P.x[i] = x; P.y[i] = y; P.z[i] = z; P.vx[i] = vx; P.vy[i] = vy; P.vz[i] = vz; P.life[i] = P.max[i] = max; P.size[i] = size; P.grow[i] = grow; P.r[i] = r; P.g[i] = g; P.b[i] = b; P.a[i] = a; P.rot[i] = rnd(0, 6.28); P.vr[i] = rnd(-1.4, 1.4); P.drag[i] = drag; P.grav[i] = grav; P.tile[i] = Math.random() * 4 | 0;
  }
  _spark(x, y, z, vx, vy, vz, max, fl) { const S = this.S, i = this.si; this.si = (i + 1) % this.NS; S.x[i] = x; S.y[i] = y; S.z[i] = z; S.vx[i] = vx; S.vy[i] = vy; S.vz[i] = vz; S.life[i] = S.max[i] = max; S.fl[i] = fl; }
  // local car point -> world, following heading, pitch and roll (rotation order YXZ)
  _pt(c, x, y, z) { const cr = Math.cos(c.roll || 0), sr = Math.sin(c.roll || 0), cp = Math.cos(c.pitch || 0), sp = Math.sin(c.pitch || 0), h = -c.heading, ch = Math.cos(h), sh = Math.sin(h);
    const x1 = x * cr - y * sr, y1 = x * sr + y * cr, y2 = y1 * cp - z * sp, z2 = y1 * sp + z * cp, w = this._w; w[0] = c.x + x1 * ch + z2 * sh; w[1] = c.y + y2; w[2] = c.z - x1 * sh + z2 * ch; return w; }
  burst(x, y, z, v = 10) { const n = Math.min(26, 6 + v | 0); for (let i = 0; i < n; i++) this._spark(x, y + rnd(.1, .5), z, rnd(-v, v) * .5, rnd(1, 5), rnd(-v, v) * .5, rnd(.25, .7), y); for (let i = 0; i < 5; i++) this._emit(x, y + .3, z, rnd(-2, 2), rnd(.5, 1.5), rnd(-2, 2), rnd(.6, 1.1), .3, 1.6, .5, .5, .52, .3, 2, 0); }
  _car(c, dt, camera) {
    const dx = c.x - camera.position.x, dz = c.z - camera.position.z, d2 = dx * dx + dz * dz; if (d2 > 130 * 130) return;
    let s = this.state.get(c); if (!s) this.state.set(c, s = { acc: [0, 0, 0, 0], sp: 0, on: [0, 0, 0, 0], lx: [0, 0, 0, 0], ly: [0, 0, 0, 0], lz: [0, 0, 0, 0], px: [0, 0, 0, 0], pz: [0, 0, 0, 0], py: [0, 0, 0, 0], qx: [0, 0, 0, 0], qz: [0, 0, 0, 0], qy: [0, 0, 0, 0], op: [0, 0, 0, 0], y: c.y, vy: 0 });
    const lod = d2 < 900 ? 1 : d2 < 3600 ? .55 : .28, v = c.speed || 0, vx = c.vx || 0, vz = c.vz || 0, slip = c.wheelSlip || 0, sf = code(c.surface), hard = sf === 0, wet = this.wet, braking = (c.brake || 0) > .25 && (c.brake || 0) > (c.throttle || 0);
    const smoke = hard && wet < .3 && v > 2 ? Math.max(0, slip - .34) / .66 : 0, dust = !hard ? Math.min(1, v / 26) : 0, spray = hard && wet > .15 ? wet * Math.min(1, Math.max(0, v - 9) / 45) : 0;
    const fx = Math.sin(c.heading), fz = -Math.cos(c.heading), rx = -fz, rz = fx;
    for (let w = 0; w < 4; w++) {
      const rear = w > 1, k = smoke * (braking ? (rear ? .55 : 1) : (rear ? 1 : .25));
      const rate = (k > 0 ? 16 + 46 * k : 0) + dust * (rear ? 52 : 26) + spray * (rear ? 58 : 20); s.acc[w] = Math.min(4, s.acc[w] + rate * lod * dt);
      if (s.acc[w] >= 1) { const o = this._pt(c, WX[w], .03, WZ[w] + .22), X = o[0], Y = o[1], Z = o[2], big = lod < 1 ? 1.35 : 1;
        while (s.acc[w] >= 1) { s.acc[w]--; const q = Math.random() * dt, jx = X - vx * q, jz = Z - vz * q;
          if (k > 0) this._emit(jx, Y + .06, jz, vx * .62 + rnd(-.9, .9), rnd(.4, 1.3), vz * .62 + rnd(-.9, .9), rnd(.7, 1.5), .26 * big, rnd(1.6, 2.7), .86, .87, .9, .2 + .34 * k, 1.5, -.25);
          else if (sf === 2) this._emit(jx, Y + .05, jz, vx * .35 + rnd(-1.6, 1.6), rnd(.8, 3.2), vz * .35 + rnd(-1.6, 1.6), rnd(.6, 1.25), .26 * big, rnd(1.4, 2.6), .66, .57, .44, .5 * dust, 1.7, 1.2);
          else if (sf === 1) this._emit(jx, Y + .04, jz, vx * .3 + rnd(-1.1, 1.1), rnd(.5, 2), vz * .3 + rnd(-1.1, 1.1), rnd(.45, .9), .2 * big, rnd(1, 1.8), .4, .4, .26, .36 * dust, 2, 1.5);
          else this._emit(jx, Y + .12, jz, vx * .66 + rx * rnd(-1.5, 1.5) * (rear ? 1 : 1.6), rnd(.9, 2.6) * (.5 + v / 90), vz * .66 + rz * rnd(-1.5, 1.5), rnd(.55, 1.2), .3 * big, rnd(1.8, 3.3), .74, .78, .83, (rear ? .42 : .26) * spray, 1.1, .7); } }
      if (dust && sf === 2 && lod === 1 && rear && Math.random() < dt * 26) { const o = this._pt(c, WX[w], .05, WZ[w]); this._emit(o[0], o[1], o[2], vx * .55 + rnd(-3, 3), rnd(2, 5.5), vz * .55 + rnd(-3, 3), rnd(.4, .8), rnd(.02, .045), 0, .5, .43, .33, 1, .2, 9.8); } // thrown stones
      this._skid(c, s, w, hard && wet < .5 && v > 1.5 ? Math.max(0, slip - .26) * (braking ? (rear ? .6 : 1.1) : (rear ? 1.1 : .3)) : 0, rx, rz);
    }
    // floor strikes: compression over a crest or dip, or the consumer sets car.bottoming (0..1)
    const nvy = dt > 0 ? (c.y - s.y) / dt : 0, acc = dt > 0 ? (nvy - s.vy) / dt : 0; s.y = c.y; s.vy = nvy; let b = c.bottoming ?? 0; if (hard && wet < .3 && v > 48 && Math.abs(acc) < 80) { if (acc > 7) b = Math.max(b, Math.min(1, (acc - 7) / 14)); if (v > 74 && Math.random() < dt * .5) s.sp = .1; } s.sp = Math.max(s.sp - dt, b > .05 ? .12 : 0);
    if (s.sp > 0 && lod > .5) { const n = (b > 0 ? 2.4 * b + .6 : .7) * dt * 60, m = Math.floor(n + Math.random()); for (let i = 0; i < m; i++) { const o = this._pt(c, rnd(-.14, .14), .035, rnd(.8, 1.4)), sd = rnd(-2.6, 2.6); this._spark(o[0], o[1], o[2], vx * rnd(.45, .8) + rx * sd, rnd(.6, 4.2), vz * rnd(.45, .8) + rz * sd, rnd(.22, .62), o[1]); } }
  }
  _skid(c, s, w, op, rx, rz) {
    if (op <= .02) { s.on[w] = 0; return; } const o = this._pt(c, WX[w], .014, WZ[w]), X = o[0], Y = o[1], Z = o[2], hw = WW[w], r2 = this._pt(c, WX[w] + hw, .014, WZ[w]), ax = r2[0] - X, ay = r2[1] - Y, az = r2[2] - Z;
    op = Math.min(.62, op * .95); if (!s.on[w]) { s.on[w] = 1; s.lx[w] = X; s.lz[w] = Z; s.px[w] = X - ax; s.py[w] = Y - ay; s.pz[w] = Z - az; s.qx[w] = X + ax; s.qy[w] = Y + ay; s.qz[w] = Z + az; s.op[w] = 0; return; }
    const dx = X - s.lx[w], dz = Z - s.lz[w], d = dx * dx + dz * dz; if (d < .2) return; if (d > 64) { s.on[w] = 0; return; }
    const i = this.ki, p = this.kP.array, a = this.kA.array, q = i * 12, e = i * 8; this.ki = (i + 1) % this.NK; p[q] = s.px[w]; p[q + 1] = s.py[w]; p[q + 2] = s.pz[w]; p[q + 3] = s.qx[w]; p[q + 4] = s.qy[w]; p[q + 5] = s.qz[w]; p[q + 6] = X - ax; p[q + 7] = Y - ay; p[q + 8] = Z - az; p[q + 9] = X + ax; p[q + 10] = Y + ay; p[q + 11] = Z + az;
    a[e] = s.op[w]; a[e + 1] = -1; a[e + 2] = s.op[w]; a[e + 3] = 1; a[e + 4] = op; a[e + 5] = -1; a[e + 6] = op; a[e + 7] = 1; s.op[w] = op; s.lx[w] = X; s.lz[w] = Z; s.px[w] = X - ax; s.py[w] = Y - ay; s.pz[w] = Z - az; s.qx[w] = X + ax; s.qy[w] = Y + ay; s.qz[w] = Z + az; if (this.k0 < 0) this.k0 = i; this.kn++;
  }
  update(dt, cars, camera) {
    if (dt <= 0) return; dt = Math.min(dt, .1); this.t += dt; this.k0 = -1; this.kn = 0; for (let i = 0; i < cars.length; i++) this._car(cars[i], dt, camera);
    if (this.kn) { this.km.visible = true; const P = this.kP, A = this.kA; const whole = this.k0 + this.kn > this.NK; span(P, whole ? 0 : this.k0 * 12, whole ? this.NK * 12 : this.kn * 12); span(A, whole ? 0 : this.k0 * 8, whole ? this.NK * 8 : this.kn * 8); }
    const P = this.P, a = this.aPos.array, c = this.aCol.array, r = this.aRot.array; let n = 0;
    for (let i = 0; i < this.NP; i++) { if (P.life[i] <= 0) continue; P.life[i] -= dt; if (P.life[i] <= 0) continue; const k = Math.max(0, 1 - P.drag[i] * dt); P.vx[i] *= k; P.vz[i] *= k; P.vy[i] = P.vy[i] * k - P.grav[i] * dt; P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt; P.size[i] += P.grow[i] * dt; P.rot[i] += P.vr[i] * dt;
      const t = P.life[i] / P.max[i], q = n * 4; a[q] = P.x[i]; a[q + 1] = P.y[i] + P.size[i] * .62; a[q + 2] = P.z[i]; a[q + 3] = P.size[i]; c[q] = P.r[i]; c[q + 1] = P.g[i]; c[q + 2] = P.b[i]; c[q + 3] = P.a[i] * Math.min(1, (1 - t) * 22) * t * (2 - t); r[n * 2] = P.rot[i]; r[n * 2 + 1] = P.tile[i]; n++; }
    this.pg.instanceCount = n; this.pm.visible = n > 0; if (n) { span(this.aPos, 0, n * 4); span(this.aCol, 0, n * 4); span(this.aRot, 0, n * 2); }
    const S = this.S, sa = this.sA.array, sb = this.sB.array; let m = 0;
    for (let i = 0; i < this.NS; i++) { if (S.life[i] <= 0) continue; S.life[i] -= dt; if (S.life[i] <= 0) continue; S.vy[i] -= 9.8 * dt; const h = .03; S.x[i] += S.vx[i] * dt; S.y[i] += S.vy[i] * dt; S.z[i] += S.vz[i] * dt; if (S.y[i] < S.fl[i] && S.vy[i] < 0) { S.y[i] = S.fl[i]; S.vy[i] *= -.42; S.vx[i] *= .8; S.vz[i] *= .8; }
      const q = m * 4, e = m * 3; sa[q] = S.x[i] - S.vx[i] * h * .5; sa[q + 1] = S.y[i] - S.vy[i] * h; sa[q + 2] = S.z[i] - S.vz[i] * h * .5; sa[q + 3] = S.life[i] / S.max[i]; sb[e] = S.x[i]; sb[e + 1] = S.y[i]; sb[e + 2] = S.z[i]; m++; }
    this.sg.instanceCount = m; this.sm.visible = m > 0; if (m) { span(this.sA, 0, m * 4); span(this.sB, 0, m * 3); }
  }
  dispose() { for (const m of [this.pm, this.sm, this.km]) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } this.puff.dispose(); }
}
// 2x2 sheet of soft billows; red channel holds fake top light
function puffs() {
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const c = cv.getContext('2d'), h = N / 2;
  for (let q = 0; q < 4; q++) { const ox = (q % 2) * h, oy = (q >> 1) * h; c.save(); c.beginPath(); c.rect(ox, oy, h, h); c.clip();
    for (let i = 0; i < 24; i++) { const a = i * 2.4 + q, d = Math.sqrt(i / 24) * h * .27, x = ox + h / 2 + Math.cos(a) * d, y = oy + h / 2 + Math.sin(a) * d, r = h * (.13 + .11 * Math.abs(Math.sin(i * 7.7 + q * 3))), l = Math.round(150 + 105 * (.5 - (y - oy - h / 2) / h)), g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${l},${l},${l},.34)`); g.addColorStop(1, `rgba(${l},${l},${l},0)`); c.fillStyle = g; c.fillRect(ox, oy, h, h); }
    c.restore(); }
  return cv;
}
