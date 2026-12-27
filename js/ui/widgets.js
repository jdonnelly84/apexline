// Shared pieces for every menu screen.
import { h, clamp } from './util.js';
import { icon } from './art.js';
export function screen(ui, title, { sub, right, back = true, cls = '', over = false } = {}, ...body) {
  return h('section.screen', { class: cls + (over ? ' over' : '') }, h('header.bar', back ? h('button.ib', { 'aria-label': 'Back', onclick: () => typeof back === 'function' ? back() : ui.back() }, icon('back', 24)) : null, h('h1', title), sub ? h('span.sub', sub) : null, h('div.right', right || [])), ...body);
}
export const btn = (ui, text, run, cls = '', ico) => h('button.btn', { class: cls, onclick: e => { ui.sound(/go/.test(cls) ? 'confirm' : 'tap'); run(e); } }, ico ? icon(ico, 20) : null, text);
// options: [[value, label, icon?]]
export function seg(ui, options, value, onChange) {
  const el = h('div.seg', { role: 'group' }, options.map(([v, l, ic]) => h('button', { 'aria-pressed': String(v === value), onclick: e => { for (const b of el.children) b.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', 'true'); ui.sound('tap'); onChange(v); } }, ic ? icon(ic, 18) : null, l))); return el;
}
export function toggle(ui, on, onChange, label) { return h('button.tog', { role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onclick: e => { const n = e.currentTarget.getAttribute('aria-checked') !== 'true'; e.currentTarget.setAttribute('aria-checked', String(n)); ui.sound('tap'); onChange(n); } }); }
export function slider(value, onChange, label) { const i = h('input', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(value * 100), 'aria-label': label, style: { '--v': value * 100 + '%' } }); i.addEventListener('input', () => { i.style.setProperty('--v', i.value + '%'); onChange(clamp(i.value / 100, 0, 1)); }); return i; }
export const setRow = (title, note, control) => h('div.set', h('div.t', h('b', title), note ? h('small', note) : null), control);
export const paceBar = p => { const n = clamp(Math.round((p - .74) / .27 * 10), 1, 10); return h('span.pace', { 'aria-label': `Car pace ${n} of 10` }, Array.from({ length: 10 }, (_, i) => h('i', { class: i < n ? 'on' : '' }))); };
export const meter = v => h('div.meter', h('i', { style: { width: clamp(v, 0, 100) + '%' } }));
export const WEATHER = { dry: 'Dry', cloudy: 'Cloudy', damp: 'Damp', wet: 'Wet' };
