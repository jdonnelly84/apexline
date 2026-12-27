// Teams and drivers editor.
import { TEAMS } from '../core/teams.js';
import { currentGrid, saveGrid, resetGrid, gridToText, gridFromText } from '../core/grid.js';
import { h } from './util.js';
import { carArt, swatch } from './art.js';
import { screen, btn, setRow } from './widgets.js';
export function gridEditor(ui, data) {
  let at = data.at || 0; const list = h('div.teams.scroll'), form = h('div.scroll.grow'), err = h('div.err', { role: 'alert', style: { color: 'var(--bad-ink, #ff9d8a)', minHeight: '18px' } });
  const changed = () => { ui.o.onGrid?.(); drawList(); };
  const edit = fn => { const g = currentGrid(); fn(g[at]); const r = saveGrid(g); err.textContent = r.error ? r.error.replace(/^Line \d+: /, '') : ''; if (r.grid) changed(); };
  const field = (value, label, width, on, extra = {}) => h('input', { value, 'aria-label': label, autocomplete: 'off', spellcheck: 'false', style: { width }, onchange: e => on(e.target.value), ...extra });
  const drawList = () => { const y = list.scrollTop; list.replaceChildren(...TEAMS.map((t, i) => h('button.pick', { 'aria-pressed': String(i === at), onclick: () => { ui.sound('tap'); at = i; ui.data = { at }; err.textContent = ''; drawList(); drawForm(); } }, swatch(t.id, 18), h('b.ell', t.name)))); list.scrollTop = y; };
  const drawForm = () => { const t = TEAMS[at], art = h('div', { style: { height: '66px' } }), paint = () => art.replaceChildren(carArt(t.id, t.drivers[0].num, 180)); paint();
    const colour = (k, l) => h('input', { type: 'color', value: t[k], 'aria-label': l, style: { width: '64px', height: '44px', padding: '3px' }, onchange: e => { edit(g => { g[k] = e.target.value; }); paint(); } });
    const driver = j => setRow(`Driver ${j + 1}`, j ? 'You take this seat when you race for this team.' : null, h('div.row', field(t.drivers[j].name, `Driver ${j + 1} name`, '210px', v => edit(g => { g.drivers[j].name = v; }), { maxlength: 28 }), field(t.drivers[j].num, `Driver ${j + 1} number`, '64px', v => { edit(g => { g.drivers[j].num = v; }); paint(); }, { inputmode: 'numeric', maxlength: 2 })));
    form.replaceChildren(art, err, setRow('Team', null, field(t.name, 'Team name', '284px', v => edit(g => { g.name = v; }), { maxlength: 26 })), setRow('Colours', 'Main, second and detail', h('div.row', colour('primary', 'Main colour'), colour('secondary', 'Second colour'), colour('accent', 'Detail colour'))), driver(0), driver(1)); };
  const pasteList = () => { const ta = h('textarea', { 'aria-label': 'Team list', spellcheck: 'false', style: { width: '100%', height: '130px', fontSize: '13px' } }), e = h('div.err', { style: { color: 'var(--bad-ink, #ff9d8a)' } }); ta.value = gridToText();
    ui.dialog('Edit as a list', ['One team on each line: team, three colours, then each driver with a number, separated by commas.', ta, e], [{ text: 'Use this list', kind: 'go', run: () => { const r = gridFromText(ta.value); if (r.error) { e.textContent = r.error; return false; } saveGrid(r.grid); err.textContent = ''; changed(); drawForm(); ui.toast('Teams and drivers updated'); } }, { text: 'Cancel' }]); };
  const reset = () => ui.dialog('Bring back the original grid?', 'Your own names, numbers and colours will be removed from this phone.', [{ text: 'Bring back', kind: 'warn', run: () => { resetGrid(); err.textContent = ''; changed(); drawForm(); } }, { text: 'Cancel' }]);
  drawList(); drawForm(); return screen(ui, 'Teams and drivers', { right: [btn(ui, 'Edit as a list', pasteList), btn(ui, 'Reset', reset)] }, h('div.main', list, form));
}
