// Shared physical constants and force laws. The racing-line speed profile, the rivals and the player's car
// all use these same functions, so nobody has hidden performance.
export const G = 9.81;
export const MASS = 800, WB = 3.4, CGF = 1.85, CGR = 1.55, IZ = 1350, HCG = 0.28, TRACKW = 1.6;
export const CAR_L = 5.3, CAR_W = 1.9;
export const MU0 = 1.87;             // peak friction at static load, medium tyre, dry
export const LOAD_SENS = 0.045;      // friction lost per extra 1x static load
export const KDF = 3.05;             // downforce N/(m/s)^2, corner mode
export const KDR = 0.80;             // drag N/(m/s)^2, corner mode
export const OPEN_DF = 0.52, OPEN_DR = 0.655; // straight-mode multipliers
export const ROLL = 0.014;           // rolling resistance coefficient
export const BRAKE_G = 4.25;         // peak pedal force in g (aero drag comes on top)
export const F_DRIVE_MAX = 15500;    // first-gear thrust limit N
export const P_ICE = 400e3, P_EL = 350e3, ETA = 0.94;
export const E_CAP = 4.0e6;          // usable battery J
export const PIT_SPEED = 80 / 3.6;
// speed (m/s) at the rev limit in each gear
export const GEAR_V = new Float64Array([0, 95, 132, 168, 205, 243, 281, 319, 362].map(k => k / 3.6));
export const RPM_MAX = 12800, RPM_IDLE = 4200;

export function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
export function rng(seed) { // mulberry32
  let a = (seed >>> 0) || 1;
  return function () { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Friction coefficient at n times static load
export function muAt(n) { return MU0 * (1 - LOAD_SENS * (n - 1)); }
// Normal deployment of the electric motor: full out of slow corners, tapering with speed.
export function elecNormal(v) { return v < 56 ? P_EL : v < 84 ? P_EL - (v - 56) * 7300 : Math.max(45e3, 145600 - (v - 84) * 8000); }
// Overtake boost: full power held to a much higher speed.
export function elecBoost(v) { return v < 93 ? P_EL : Math.max(60e3, P_EL - (v - 93) * 40e3); }
export function wingDrag(w) { return 0.62 + 0.38 * w; }

export const TYRES = {
  soft: { grip: 1.018, wet: 0.56, life: 0.36, topt: 95, warm: 1.25 },
  medium: { grip: 1.0, wet: 0.55, life: 0.56, topt: 100, warm: 1.0 },
  hard: { grip: 0.984, wet: 0.53, life: 0.80, topt: 105, warm: 0.8 },
  inter: { grip: 0.915, wet: 0.72, life: 0.60, topt: 80, warm: 1.1 },
  wet: { grip: 0.865, wet: 0.765, life: 0.75, topt: 70, warm: 1.1 }
};
// Grip multiplier of a compound at a track wetness 0..1. Slicks fall away quickly once it is damp.
export function compoundGrip(name, wetness) {
  const t = TYRES[name] || TYRES.medium, slick = t.wet < 0.6;
  const w = slick ? Math.min(1, wetness * 1.7) : name === 'inter' ? Math.pow(wetness, 1.4) : wetness;
  return t.grip + (t.wet - t.grip) * w;
}
export function bestCompound(wetness) { return wetness < 0.18 ? 'medium' : wetness < 0.72 ? 'inter' : 'wet'; }
export function wearGrip(w) { return 1 - 0.035 * w - (w > 0.75 ? (w - 0.75) * (w - 0.75) * 2.2 : 0); }
