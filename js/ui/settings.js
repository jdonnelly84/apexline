// Player settings, assist presets and personal bests. Works without a DOM (tests) when storage is unavailable.
export const SETTINGS_KEY = 'apexline.settings.v1', TIMES_KEY = 'apexline.times.v1';

// steer: 0 off, .5 light, 1 medium, 2 strong. brake: 0 off, 1 emergencies, 1.5 medium, 2 full. tc and stability: 0 off, 1 low, 2 full.
export const ASSIST_PRESETS = {
  beginner: { autoThrottle: true, brake: 2, cornerPace: 0, override: false, traffic: true, steer: 1, edge: true, counter: true, tc: 2, abs: true, stability: 2, racingLine: 2, autoAero: true, autoOvertake: false },
  improver: { autoThrottle: true, brake: 1.5, cornerPace: 1, override: true, traffic: true, steer: .5, edge: true, counter: true, tc: 2, abs: true, stability: 2, racingLine: 2, autoAero: true, autoOvertake: false },
  club: { autoThrottle: false, brake: 1, cornerPace: 1, override: false, traffic: true, steer: .5, edge: true, counter: true, tc: 2, abs: true, stability: 2, racingLine: 1, autoAero: true, autoOvertake: false },
  racer: { autoThrottle: false, brake: 0, cornerPace: 1, override: false, traffic: false, steer: 0, edge: false, counter: true, tc: 1, abs: true, stability: 1, racingLine: 1, autoAero: true, autoOvertake: false },
  pro: { autoThrottle: false, brake: 0, cornerPace: 1, override: false, traffic: false, steer: 0, edge: false, counter: true, tc: 0, abs: false, stability: 0, racingLine: 0, autoAero: false, autoOvertake: false },
};
export const PRESET_NAMES = { beginner: 'Beginner', improver: 'Improver', club: 'Club', racer: 'Racer', pro: 'Pro' };
// Saves made before the aids were split up: keep the driver's level, or carry a custom mix across.
export function upgradeAssists(g) {
  const a = g?.assists; if (!a || typeof a !== 'object' || g.v >= 2) return g; g.v = 2;
  if (ASSIST_PRESETS[g.assistPreset]) g.assists = { ...ASSIST_PRESETS[g.assistPreset] };
  else if (!('edge' in a)) g.assists = { ...a, tc: a.tc ? 2 : 0, stability: a.stability ? 2 : 0, edge: false, override: false, counter: true, cornerPace: 0, traffic: !!a.brake, autoOvertake: false };
  return g;
}
export const DIFFICULTY = [
  { id: 'rookie', name: 'Rookie', v: .2 }, { id: 'club', name: 'Club', v: .45 }, { id: 'national', name: 'National', v: .65 },
  { id: 'elite', name: 'Elite', v: .85 }, { id: 'ace', name: 'Ace', v: 1 },
];
export const DEFAULTS = {
  v: 2,
  control: 'tilt',                 // tilt | drag | buttons
  tilt: { sensitivity: .5, deadZone: .15, curve: .4, smoothing: .35, invert: false, cal: null },
  pedals: 'normal',                // normal | swapped
  pedalStyle: 'simple',            // simple (on or off) | pressure (higher is more)
  camera: 'chase',                 // chase | far | cockpit | nose
  camShake: true,
  quality: 'auto',                 // auto | high | medium | low
  units: 'kmh',                    // kmh | mph
  hud: { map: true, gaps: true, delta: true, tyres: true, scale: 1 },
  audio: { master: .9, music: .5, raceMusic: false, rivals: true },
  assistPreset: 'beginner',
  assists: { ...ASSIST_PRESETS.beginner },
  damage: 'light',                 // off | light | full
  tyreWear: true,
  quick: { trackId: 'sakhir', teamId: 'helion', laps: '3', difficulty: .45, weather: 'dry', compound: 'medium', grid: '11' },
  seen: {},
};
const isObj = o => o && typeof o === 'object' && !Array.isArray(o);
// Keep only known keys whose type still matches, so an old or damaged save can never break a screen.
export function mergeKnown(def, got) {
  const out = {};
  for (const k in def) {
    const d = def[k], g = isObj(got) ? got[k] : undefined;
    if (isObj(d)) out[k] = Object.keys(d).length ? mergeKnown(d, g) : (isObj(g) ? { ...g } : {});
    else out[k] = g === undefined ? d : d === null ? g : typeof g === typeof d && (typeof g !== 'number' || isFinite(g)) ? g : d;
  }
  return out;
}
export function memoryStorage() { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; }
let mem;
export function storage() { try { const s = globalThis.localStorage; s.getItem('x'); return s; } catch { return mem ||= memoryStorage(); } }

export function loadSettings(st = storage()) { let g = null; try { g = JSON.parse(st.getItem(SETTINGS_KEY)); } catch { } return mergeKnown(DEFAULTS, upgradeAssists(g)); }
export function saveSettings(s, st = storage()) { try { st.setItem(SETTINGS_KEY, JSON.stringify(s)); return true; } catch { return false; } }
export function presetOf(a) { for (const p in ASSIST_PRESETS) if (Object.keys(ASSIST_PRESETS[p]).every(k => ASSIST_PRESETS[p][k] === a[k])) return p; return 'custom'; }

export function loadTimes(st = storage()) { try { const t = JSON.parse(st.getItem(TIMES_KEY)); return isObj(t) ? t : {}; } catch { return {}; } }
// Returns true when `time` is a new personal best.
export function recordTime(trackId, time, extra = {}, st = storage()) {
  if (!(time > 20) || !isFinite(time)) return false;
  const t = loadTimes(st); if (t[trackId] && t[trackId].time <= time) return false;
  t[trackId] = { time, date: new Date().toISOString().slice(0, 10), ...extra };
  try { st.setItem(TIMES_KEY, JSON.stringify(t)); } catch { } return true;
}
