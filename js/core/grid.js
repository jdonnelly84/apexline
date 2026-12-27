// Player's own team names, drivers, numbers and colours. Stored only on this device; the built-in grid is original to Apexline.
import { TEAMS, PLAYER_NUM } from './teams.js';
export const GRID_KEY = 'apexline.grid.v1';
const copy = t => ({ id: t.id, name: t.name, primary: t.primary, secondary: t.secondary, accent: t.accent, drivers: t.drivers.map(d => ({ name: d.name, code: d.code, num: d.num })) });
for (const t of TEAMS) for (const d of t.drivers) d.base = d.num; // stable identity for saved careers
export const BUILT_IN = TEAMS.map(copy);
export const currentGrid = () => TEAMS.map(copy);
const HEX = /^#[0-9a-f]{6}$/i, tidy = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
export function makeCode(name, used) {
  const w = name.normalize('NFD').replace(/[^A-Za-z ]/g, '').trim().toUpperCase().split(/\s+/), l = (w[w.length - 1] || '') + 'XXX', tries = [l.slice(0, 3)];
  for (let i = 3; i < l.length - 3; i++) tries.push(l.slice(0, 2) + l[i]); if (w.length > 1) tries.push(w[0][0] + l.slice(0, 2)); for (let i = 0; i < 26; i++) tries.push(l.slice(0, 2) + String.fromCharCode(65 + i));
  const c = tries.find(x => !used.has(x)) || l.slice(0, 3); used.add(c); return c;
}
// Returns {grid} or {error}. Accepts teams in the built-in order.
export function checkGrid(list) {
  if (!Array.isArray(list) || list.length !== TEAMS.length) return { error: `The list needs ${TEAMS.length} teams, one on each line.` };
  const nums = new Set([PLAYER_NUM]), codes = new Set(['YOU']), out = [];
  for (let i = 0; i < list.length; i++) {
    const g = list[i] || {}, b = BUILT_IN[i], where = `Line ${i + 1}: `, name = tidy(g.name, 26); if (!name) return { error: where + 'the team needs a name.' };
    const t = { id: b.id, name }; for (const k of ['primary', 'secondary', 'accent']) { const v = tidy(g[k], 9).toLowerCase(); if (!HEX.test(v)) return { error: where + 'colours look like #1a2b3c.' }; t[k] = v; }
    t.drivers = []; for (let j = 0; j < 2; j++) { const d = g.drivers?.[j] || {}, dn = tidy(d.name, 28), n = Number(d.num); if (!dn) return { error: where + `driver ${j + 1} needs a name.` }; if (!Number.isInteger(n) || n < 1 || n > 99) return { error: where + `${dn} needs a number from 1 to 99.` }; if (nums.has(n)) return { error: where + (n === PLAYER_NUM ? `${n} is your own number.` : `number ${n} is used twice.`) }; nums.add(n); t.drivers.push({ name: dn, num: n, code: makeCode(dn, codes) }); }
    out.push(t);
  }
  return { grid: out };
}
export function applyGrid(grid) { grid.forEach((g, i) => { const t = TEAMS[i], b = BUILT_IN[i]; Object.assign(t, { name: g.name, primary: g.primary, secondary: g.secondary, accent: g.accent }); g.drivers.forEach((d, j) => { const same = d.name === b.drivers[j].name; Object.assign(t.drivers[j], { name: d.name, num: d.num, code: same ? b.drivers[j].code : d.code }); }); }); }
export function saveGrid(list, st = globalThis.localStorage) { const r = checkGrid(list); if (r.error) return r; applyGrid(r.grid); try { st?.setItem(GRID_KEY, JSON.stringify(r.grid)); } catch { return { grid: r.grid, error: 'Changed for now, but this phone would not store it.' }; } return r; }
export function resetGrid(st = globalThis.localStorage) { applyGrid(BUILT_IN); try { st?.removeItem(GRID_KEY); } catch { } }
export const gridToText = (g = currentGrid()) => g.map(t => [t.name, t.primary, t.secondary, t.accent, ...t.drivers.flatMap(d => [d.name, d.num])].join(', ')).join('\n');
export function gridFromText(text) { return checkGrid(String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => { const p = l.split(/\s*[,;\t]\s*/); return { name: p[0], primary: p[1], secondary: p[2], accent: p[3], drivers: [{ name: p[4], num: p[5] }, { name: p[6], num: p[7] }] }; })); }
// Bring a saved career's drivers in line with the current names.
export function syncCareer(c) { if (!c?.drivers) return; for (const t of TEAMS) for (const d of t.drivers) { const k = c.drivers[`${t.id}-${d.base}`]; if (!k) continue; k.name = d.name; const clash = f => Object.values(c.drivers).some(o => o !== k && o[f] === d[f]); if (!clash('code')) k.code = d.code; if (!clash('num')) k.num = d.num; } }
try { const s = globalThis.localStorage?.getItem(GRID_KEY); if (s) { const r = checkGrid(JSON.parse(s)); if (r.grid) applyGrid(r.grid); } } catch { }
