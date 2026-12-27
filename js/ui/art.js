// Original vector art: wordmark, icons, car and helmet drawings.
import { TEAMS } from '../core/teams.js';
import { svg, inkOn } from './util.js';
// Wordmark: every letter is one thick line with a single swept corner, like a road through an apex.
const G = { A: ['M0 100V38Q0 0 38 0H72V100M0 62H72', 72], P: ['M0 100V0H38Q72 0 72 32Q72 64 38 64H0', 72], E: ['M68 0H34Q0 0 0 34V66Q0 100 34 100H68M0 50H58', 68], X: ['M0 0L76 100M76 0L0 100', 76], L: ['M0 0V66Q0 100 34 100H64', 64], I: ['M0 0V100', 0], N: ['M0 100V0H36Q72 0 72 36V100', 72] };
export function wordmark(h = 40, color = 'currentColor') {
  let x = 11, s = ''; const K = [40, 38, 28, 26, 32, 42, 40, 0]; [...'APEXLINE'].forEach((c, i) => { const [d, w] = G[c]; s += `<path transform="translate(${x} 11)" d="${d}"/>`; x += w + K[i]; });
  const W = x + 11; return svg(`<svg class="wordmark" viewBox="0 0 ${W} 122" height="${h}" width="${h * W / 122}" role="img" aria-label="Apexline" fill="none" stroke="${color}" stroke-width="22" stroke-linejoin="round">${s}</svg>`);
}
const I = {
  back: 'M15 4 7 12l8 8', next: 'M9 4l8 8-8 8', play: 'M7 4l13 8-13 8Z', pause: 'M8 4v16M16 4v16', check: 'M4 13l5 5L20 6', close: 'M5 5l14 14M19 5 5 19',
  dry: 'M12 7a5 5 0 1 0 .01 0M12 1.5v2.5M12 20v2.5M1.5 12H4M20 12h2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M19.4 4.6l-1.8 1.8M6.4 17.6l-1.8 1.8', cloudy: 'M7 19a4.5 4.5 0 0 1 0-9 6 6 0 0 1 11.5 1.5A3.8 3.8 0 0 1 18 19Z', damp: 'M7 15a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 17 15ZM9 19v2M15 19v2', wet: 'M7 13a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 17 13ZM8 17l-1.5 4M12.5 17 11 21M17 17l-1.5 4',
  camera: 'M3 7h4l2-3h6l2 3h4v12H3ZM12 9.5a3.5 3.5 0 1 0 .01 0', reset: 'M5 5v5h5M5.5 10A7.5 7.5 0 1 1 5 14.5', share: 'M12 15V3M8 6.5 12 3l4 3.5M6 11H4v10h16V11h-2', phone: 'M3 7h18v10H3ZM6 7v10', trophy: 'M7 4h10v5a5 5 0 0 1-10 0ZM7 5H3v1a4 4 0 0 0 4 4M17 5h4v1a4 4 0 0 1-4 4M12 14v4M8 20.5h8', warn: 'M12 3 22 20H2ZM12 10v4M12 17v.5', flag: 'M5 22V3h13l-3 4.5 3 4.5H5', trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15', lock: 'M5 11h14v10H5ZM8 11V7a4 4 0 0 1 8 0v4', plus: 'M12 4v16M4 12h16', up: 'M5 15l7-8 7 8', down: 'M5 9l7 8 7-8', flat: 'M5 12h14', rotate: 'M4 13a8 8 0 0 1 14-5.5V4M20 11a8 8 0 0 1-14 5.5V20',
};
export const icon = (n, size = 22) => svg(`<svg class="ico" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${I[n] || ''}"/></svg>`);

const PATTERN = { // drawn over the body and clipped to it; body spans 20..3 x 28..92
  sunburst: (s, a) => [0, 1, 2, 3, 4, 5].map(i => `<path d="M60 60L${330} ${-60 + i * 48}l0 20Z" fill="${s}"/>`).join(''), aurora: s => `<path d="M20 78Q90 40 160 70T310 46V100H20Z" fill="${s}"/>`,
  feather: s => [0, 1, 2, 3, 4, 5, 6].map(i => `<path d="M${70 + i * 24} 20q-26 40 0 80h9q-26-40 0-80Z" fill="${s}"/>`).join(''), split: s => `<path d="M20 60H310V110H20Z" fill="${s}"/>`, chevron: s => [0, 1, 2].map(i => `<path d="M${80 + i * 46} 20l34 40-34 40h20l34-40-34-40Z" fill="${s}"/>`).join(''),
  cells: s => [0, 1, 2, 3, 4, 5, 6, 7].map(i => `<circle cx="${50 + i * 24}" cy="${i % 2 ? 48 : 74}" r="${9 + i % 3 * 3}" fill="${s}"/>`).join(''), pinstripe: s => `<path d="M20 57H310M20 63H310M20 44H200M20 76H200" stroke="${s}" stroke-width="2.5"/>`, waves: s => [0, 1, 2].map(i => `<path d="M20 ${40 + i * 18}q24-14 48 0t48 0 48 0 48 0 48 0 48 0" stroke="${s}" stroke-width="5" fill="none"/>`).join(''),
  facets: s => `<path d="M20 30l70 60 40-60 50 60 40-50 60 40v30H20ZM150 20l30 24 30-24Z" fill="${s}"/>`, diagonal: s => [0, 1, 2, 3].map(i => `<path d="M${60 + i * 50} 100l50-80h20l-50 80Z" fill="${s}"/>`).join(''), topo: s => [0, 1, 2, 3].map(i => `<ellipse cx="110" cy="58" rx="${16 + i * 22}" ry="${7 + i * 9}" fill="none" stroke="${s}" stroke-width="2.5"/>`).join(''),
};
let uid = 0;
// Plan view, nose to the right.
export function carArt(teamId, num, w = 240) {
  const t = TEAMS.find(x => x.id === teamId) || TEAMS[0], id = 'cb' + ++uid, body = 'M22 50H60Q76 34 112 33L160 38Q182 42 204 51L286 55Q296 57 296 60Q296 63 286 65L204 69Q182 78 160 82L112 87Q76 86 60 70H22Z';
  const wheel = (x, y, l, d) => `<rect x="${x}" y="${y}" width="${l}" height="${d}" rx="4" fill="#0c1514"/><path d="M${x + l * .3} ${y + 2}V${y + d - 2}M${x + l * .7} ${y + 2}V${y + d - 2}" stroke="#33423f" stroke-width="2"/>`;
  return svg(`<svg class="carart" viewBox="0 0 320 120" width="${w}" height="${w * .375}" aria-hidden="true"><defs><clipPath id="${id}"><path d="${body}"/></clipPath></defs>
  <path d="M58 24 84 48M58 96 84 72M214 22 232 52M214 98 232 68M236 24 246 55M236 96 246 65" stroke="#0c1514" stroke-width="3"/>${wheel(36, 8, 42, 20)}${wheel(36, 92, 42, 20)}${wheel(206, 10, 38, 17)}${wheel(206, 93, 38, 17)}
  <path d="M8 30H26V90H8Z" fill="${t.secondary}"/><path d="M8 28H28V33H8ZM8 87H28V92H8Z" fill="${t.accent}"/><path d="M282 22Q312 32 314 60Q312 88 282 98L276 92Q292 78 292 60Q292 42 276 28Z" fill="${t.secondary}"/><path d="M276 20H302V25H276ZM276 95H302V100H276Z" fill="${t.accent}"/>
  <path d="${body}" fill="${t.primary}"/><g clip-path="url(#${id})">${PATTERN[t.pattern](t.secondary, t.accent)}</g><path d="${body}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>
  <path d="M138 50Q150 46 172 49L186 60 172 71Q150 74 138 70Z" fill="#0c1514"/><circle cx="151" cy="60" r="8.5" fill="${t.accent}"/><path d="M136 49Q160 42 178 56L200 60M136 71Q160 78 178 64L200 60" fill="none" stroke="#0c1514" stroke-width="4" stroke-linecap="round"/>
  ${num != null ? `<circle cx="232" cy="60" r="0"/><text x="106" y="69" text-anchor="middle" font-size="25" font-weight="800" fill="${inkOn(t.primary)}" stroke="${t.primary}" stroke-width="5" paint-order="stroke">${num}</text>` : ''}</svg>`);
}
export function helmetArt({ base, stripe, visor }, size = 120) {
  return svg(`<svg class="helmet" viewBox="0 0 120 110" width="${size}" height="${size * .917}" aria-hidden="true"><path d="M14 66Q8 12 62 8Q110 8 112 56L108 70 104 92Q102 100 92 100H44Q18 98 14 66Z" fill="${base}"/><path d="M15 50Q22 14 62 8Q78 8 88 13Q46 18 34 58L30 92Q17 84 14 66Z" fill="${stripe}"/><path d="M50 100Q60 84 84 84L106 82 104 92Q102 100 92 100Z" fill="${stripe}"/>
  <path d="M112 44Q88 36 62 42Q52 44 52 54V60Q52 69 62 70L108 74 112 58Z" fill="#0b1615"/><path d="M110 49Q88 42 66 47Q58 49 58 55Q58 63 66 64L107 67Z" fill="${visor}"/><circle cx="50" cy="57" r="5" fill="#0b1615"/></svg>`);
}
export const swatch = (teamId, size = 12) => { const t = TEAMS.find(x => x.id === teamId) || TEAMS[0]; return svg(`<svg class="swatch" width="${size * .7}" height="${size * 1.5}" viewBox="0 0 7 15" aria-hidden="true"><path d="M0 0H7V10Q7 15 2 15H0Z" fill="${t.primary}"/><path d="M0 8H7V10Q7 15 2 15H0Z" fill="${t.secondary}"/></svg>`); };
