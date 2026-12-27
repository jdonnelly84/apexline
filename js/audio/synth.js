// Offline synthesis of every raw sound used by the game. Pure maths, no WebAudio, so it can run before the first tap.
export const SR = 44100;
const TAU = Math.PI * 2;
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
// RBJ biquads, processed in place
export function biquad(x, type, f, q = .7, dB = 0, passes = 1) {
  const w = TAU * Math.min(f, SR * .45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (dB / 40); let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; } else if (type === 'hp') { b1 = -1 - c; b0 = b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; } else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  // two laps round the buffer: the second starts in steady state, so loops join without a click
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const n = x.length, y = new Float32Array(n);
  for (let p = 0; p <= passes; p++) for (let i = 0; i < n; i++) { const v = x[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
  x.set(y); return x;
}
export const rms = x => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / x.length); };
const level = (x, target, peak = .95) => { const r = rms(x) || 1; let g = target / r, m = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; } if (m * g > peak) g = peak / m; for (let i = 0; i < x.length; i++) x[i] *= g; return x; };
const add = (a, b, k) => { for (let i = 0; i < a.length; i++) a[i] += b[i] * k; return a; };
export const noise = (n, seed) => { const r = rng(seed), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = r() * 2 - 1; return x; };

// One steady-state engine loop: turbocharged 90-degree V6, uneven 90/150 firing, two exhaust banks merging at the turbine.
// load 1 = full throttle, 0 = overrun. The loop holds a whole number of engine cycles, so layers stay phase-locked when
// their playback rates share one rpm.
const FIRE = [0, 90, 240, 330, 480, 570], CYL = [1, .93, 1.05, .9, 1.02, .96];
export function engineLoop(rpm, load, seconds = .95) {
  const cps = rpm / 120, N = Math.max(4, Math.round(seconds * cps)), n = Math.round(N / cps * SR), R = rng(rpm * 3 + load * 77 + 1), A = new Float32Array(n), B = new Float32Array(n), hiss = noise(n, rpm + 9), P = SR * 20 / rpm; // P = mean firing period in samples
  const rise = Math.max(2.2, P * .035), fall = SR * (load ? .00062 : .0009) + P * .1, span = Math.ceil(fall * 7 + rise * 4), env = new Float32Array(n);
  const SUB = 32, tab = new Float32Array(span * SUB); for (let j = 0; j < span; j++) for (let q = 0; q < SUB; q++) { const t = j + q / SUB; tab[j * SUB + q] = (1 - Math.exp(-t / rise)) ** 2 * Math.exp(-t / fall); } // pulse at sub-sample offsets
  for (let c = 0; c < N; c++) for (let k = 0; k < 6; k++) {
    const jit = (R() - .5) * (load ? .004 : .016), t0 = ((c + FIRE[k] / 720 + jit / 6) / N) * n, a = CYL[k] * (load ? 1 + (R() - .5) * .11 : .45 + (R() < .16 ? -.35 : 0) + (R() - .5) * .35), D = k % 2 ? B : A, i0 = Math.ceil(t0);
    const q = (i0 - t0) * SUB | 0; let i = (i0 % n + n) % n; for (let j = 0; j < span; j++) { const p = a * tab[j * SUB + q]; D[i] += p; env[i] += p; if (++i === n) i = 0; } }
  // blow-down hiss rides on the pulses
  const hz = biquad(hiss.slice(), 'bp', 2600, .6); for (let i = 0; i < n; i++) { const h = hz[i] * env[i] * (load ? .26 : .5); A[i] += h; B[i] += h * .8; }
  const pipe = (x, ms, fb, damp) => { const d = SR * ms / 1000, di = Math.floor(d), fr = d - di, y = new Float32Array(n); let lp = 0; for (let p = 0; p < 3; p++) for (let i = 0; i < n; i++) { const e = i - di, a = y[e < 0 ? e + n : e], b = y[e < 1 ? e - 1 + n : e - 1], v = a + (b - a) * fr; lp += (v - lp) * damp; y[i] = x[i] - lp * fb; } return y; };
  const x = pipe(A, 2.35, .5, .5); add(x, pipe(B, 2.78, .5, .5), .9);
  biquad(x, 'hp', 85, .7); const f0 = rpm / 20;
  biquad(x, 'pk', f0 * .5, 1.6, load ? 4 : 5); biquad(x, 'pk', f0, 1.4, 3); // half-order growl and firing order
  biquad(x, 'pk', 430, 1.1, 5); biquad(x, 'pk', 1050, 1.3, load ? 5 : 1); biquad(x, 'pk', 2350, 1.5, load ? 5 : -2); biquad(x, 'pk', 4200, 1.2, load ? 2 : -5); biquad(x, 'lp', load ? 8200 : 3600, .6);
  level(x, .3, 3); const dr = load ? 2.6 : 1.7; for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * dr + .12) - Math.tanh(.12); biquad(x, 'hp', 60, .7); biquad(x, 'pk', 1300, .6, load ? 7 : 3); biquad(x, 'pk', 2900, .8, load ? 6 : 1); biquad(x, 'lp', load ? 9500 : 5000, .6); // presence, so it carries on phone speakers
  level(x, load ? .24 : .17); x.rpm = N * 120 * SR / n; return x;
}
// Overrun bang: pressure thump, tearing noise, short pipe ring.
export function pop(i) {
  const r = rng(i * 91 + 3), n = SR * (.09 + r() * .07) | 0, x = noise(n, i + 40), f = 170 + r() * 160; for (let k = 0; k < n; k++) { const t = k / SR; x[k] = x[k] * Math.exp(-t * (70 + r.length + i * 9)) * .8 + Math.sin(TAU * f * t * (1 - t * 1.4)) * Math.exp(-t * 48) * .9; }
  one(x, 'pk', 700 + 260 * i, 1.4, 9); one(x, 'lp', 5200, .7); fade(x); return level(x, .3, .9);
}
const one = (x, ...a) => biquad(x, a[0], a[1], a[2], a[3] ?? 0, 0), fade = (x, a = 24, b = 400) => { for (let i = 0; i < a; i++) x[i] *= i / a; for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b; return x; };

export function squealLoop() { // rubber stick-slip: several unsteady reeds plus scrub
  const n = SR * 1.6 | 0, x = new Float32Array(n), T = n / SR, r = rng(5);
  for (const [f, a] of [[640, .8], [853, 1], [1047, .7], [1290, .45], [1705, .3]]) { const c = Math.round(f * T), m1 = 2 + (r() * 5 | 0), m2 = 7 + (r() * 9 | 0), p = r() * 6, d = .9 + r() * .9; for (let i = 0; i < n; i++) { const u = i / n, ph = TAU * (c * u) + d * Math.sin(TAU * m1 * u + p) * 4 + .8 * Math.sin(TAU * m2 * u) + .35 * Math.sin(TAU * 31 * u); const s = Math.sin(ph); x[i] += a * (s + .45 * Math.sin(2 * ph + .4) + .22 * Math.sin(3 * ph)) * (.62 + .38 * Math.sin(TAU * (m1 + 1) * u + p * 2)); } }
  const z = biquad(noise(n, 77), 'bp', 1350, .8); add(x, z, 2.6); biquad(x, 'hp', 420, .7); biquad(x, 'lp', 4200, .7); for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * .5); return level(x, .2);
}
export function kerbLoop() { // 12 ribs; playback rate follows speed
  const n = SR * .5 | 0, x = new Float32Array(n), z = noise(n, 12), r = rng(3); for (let k = 0; k < 12; k++) { const t0 = k / 12 * n, a = .85 + r() * .3; for (let j = 0; j < n / 4; j++) { const t = j / SR, i = (t0 + j | 0) % n; x[i] += a * (Math.sin(TAU * 74 * t) * Math.exp(-t * 34) + .5 * Math.sin(TAU * 168 * t) * Math.exp(-t * 55) + z[j] * .5 * Math.exp(-t * 130)); } }
  biquad(x, 'lp', 1500, .7); biquad(x, 'hp', 38, .7); return level(x, .26);
}
export function gravelLoop() { const n = SR * 1.7 | 0, x = new Float32Array(n), r = rng(8); for (let g = 0; g < 1900; g++) { const i0 = r() * n | 0, f = 500 + r() ** 2 * 3800, a = r() ** 3, d = 260 + r() * 900; for (let j = 0; j < 420; j++) { const t = j / SR; x[(i0 + j) % n] += a * Math.sin(TAU * f * t) * Math.exp(-t * d); } } const z = biquad(noise(n, 4), 'lp', 420, .6); add(x, z, .9); biquad(x, 'hp', 70, .7); return level(x, .22); }
export function grassLoop() { const n = SR * 1.5 | 0, x = biquad(noise(n, 21), 'bp', 900, .45), z = biquad(noise(n, 22), 'lp', 130, .8); for (let i = 0; i < n; i++) x[i] = x[i] * (.7 + .3 * Math.sin(TAU * 9 * i / n)) + z[i] * 1.6; return level(x, .2); }
export function windLoop() { const n = SR * 2.7 | 0, w = noise(n, 31), x = new Float32Array(n); let a = 0, b = 0, c = 0; for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { a = .997 * a + w[i] * .06; b = .96 * b + w[i] * .15; c = .6 * c + w[i] * .3; x[i] = (a + b + c * .5) * (.86 + .14 * Math.sin(TAU * 3 * i / n) * Math.sin(TAU * 5 * i / n + 1)); } biquad(x, 'hp', 90, .7); return level(x, .2); }
export function hissLoop() { const n = SR * 1.3 | 0; return level(biquad(noise(n, 51), 'hp', 1200, .7), .2); }
export function crowdLoop() { // distant murmur: many filtered voices swelling at different rates
  const n = SR * 5.2 | 0, x = new Float32Array(n), r = rng(61); for (let v = 0; v < 9; v++) { const z = biquad(noise(n, 200 + v), 'bp', 330 + v * 170 + r() * 80, 2.4 - v * .1), m = 1 + (r() * 4 | 0), q = 6 + (r() * 13 | 0), p = r() * 6; let g = 0; for (let i = 0; i < n; i++) { if (i % 64 === 0) { const u = i / n; g = (.6 + .28 * Math.sin(TAU * m * u + p) + .22 * Math.sin(TAU * q * u + p * 2)) / (1 + v * .22); } x[i] += z[i] * g; } }
  for (let k = 0; k < 7; k++) { const i0 = r() * n | 0, f = 1150 + r() * 700, L = SR * (.25 + r() * .3) | 0; for (let j = 0; j < L; j++) { const t = j / L; x[(i0 + j) % n] += .012 * Math.sin(TAU * f * (j / SR) * (1 + .1 * t)) * Math.sin(Math.PI * t) ** 2; } } // far-off whistles
  biquad(x, 'lp', 2600, .6); return level(x, .16);
}
export function impactBuf() { const n = SR * .75 | 0, x = noise(n, 71), y = noise(n, 72); biquad(x, 'bp', 1900, .5, 0, 0); biquad(y, 'lp', 210, .8, 0, 0); for (let i = 0; i < n; i++) { const t = i / SR; x[i] = x[i] * 1.5 * (Math.exp(-t * 17) + .5 * Math.exp(-Math.max(0, t - .07) * 24) * (t > .07 ? 1 : 0)) + y[i] * 3.4 * Math.exp(-t * 11) + Math.sin(TAU * (92 - 50 * t) * t) * Math.exp(-t * 14) * 1.1 + .22 * Math.sin(TAU * 1370 * t) * Math.exp(-t * 22) + .16 * Math.sin(TAU * 2210 * t) * Math.exp(-t * 30); } fade(x); return level(x, .24, .95); }
export const ENGINE_REFS = [4000, 5400, 7000, 8600, 10200, 11800, 13200];
// All jobs, as small steps so a loading screen can spread them over frames.
export const JOBS = [...ENGINE_REFS.flatMap(r => [[`on${r}`, () => engineLoop(r, 1)], [`off${r}`, () => engineLoop(r, 0)]]), ...[0, 1, 2, 3, 4].map(i => [`pop${i}`, () => pop(i)]),
  ['squeal', squealLoop], ['kerb', kerbLoop], ['gravel', gravelLoop], ['grass', grassLoop], ['wind', windLoop], ['hiss', hissLoop], ['crowd', crowdLoop], ['impact', impactBuf]];
