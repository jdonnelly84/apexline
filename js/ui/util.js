// Small shared helpers for the UI layer.
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

// DOM builder: h('div.card#id', {onclick, style:{}, data}, ...children). Falsy children are skipped.
export function h(sel, props, ...kids) {
  if (props != null && (typeof props !== 'object' || props.nodeType || Array.isArray(props))) { kids.unshift(props); props = null; }
  const m = sel.match(/^([a-z0-9]*)(.*)$/i), el = document.createElement(m[1] || 'div');
  for (const p of m[2].match(/[.#][^.#]+/g) || []) p[0] === '.' ? el.classList.add(p.slice(1)) : (el.id = p.slice(1));
  for (const k in props) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'style' && typeof v === 'object') for (const s in v) s.startsWith('--') ? el.style.setProperty(s, v[s]) : (el.style[s] = v[s]);
    else if (k === 'html') el.innerHTML = v;                       // only ever used with markup built in this codebase
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids); return el;
}
function add(el, kids) { for (const k of kids) if (Array.isArray(k)) add(el, k); else if (k != null && k !== false) el.append(k.nodeType ? k : String(k)); }
export const svg = markup => { const t = document.createElement('template'); t.innerHTML = markup.trim(); return t.content.firstChild; };
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmtTime(t, dp = 3) {
  if (t == null || !isFinite(t) || t <= 0) return '–:––.–––'.slice(0, dp ? 5 + dp : 4);
  const u = Math.round(t * 10 ** dp) / 10 ** dp, hr = Math.floor(u / 3600), m = Math.floor(u % 3600 / 60), s = u % 60;
  const sec = s.toFixed(dp).padStart(dp ? 3 + dp : 2, '0');
  return hr ? `${hr}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
export const fmtGap = (g, dp = 3) => g == null || !isFinite(g) ? '–' : (g < 0 ? '−' : '+') + (Math.abs(g) >= 60 ? fmtTime(Math.abs(g), 1) : Math.abs(g).toFixed(dp));
export function ordinal(n) { const t = n % 100; return n + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtDate = iso => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };

// Ink that reads on a given colour.
export function inkOn(hex) {
  const n = parseInt(hex.slice(1), 16), f = c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
  return .2126 * f(n >> 16 & 255) + .7152 * f(n >> 8 & 255) + .0722 * f(n & 255) > .22 ? '#08201d' : '#f1f6ee';
}
// Deterministic RNG (mulberry32). `state` lives in an object so it can be saved with a career.
export function rngFrom(o) {
  return () => { o.seed = (o.seed + 0x6D2B79F5) | 0; let t = Math.imul(o.seed ^ o.seed >>> 15, 1 | o.seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function hash32(str) { let x = 0x811c9dc5; for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 0x01000193); return x >>> 0; }
