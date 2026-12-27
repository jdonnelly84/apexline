// Driver career: pure state in, state out. No DOM, no THREE. Everything here is fictional.
import { TEAMS, PLAYER_NUM } from '../core/teams.js';
import { clamp, rngFrom, hash32, ordinal } from './util.js';
import { classification, fastest, quickSession } from './results.js';
import { storage as defaultStorage } from './settings.js';
import { PLACE } from './facts.js';

export const CAREER_VERSION = 2, SAVE_KEY = 'apexline.save.v1', SLOTS = 4, PLAYER_ID = 'player';
export const RACE_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1], SPRINT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1];
export const pointsFor = (pos, sprint) => (sprint ? SPRINT_POINTS : RACE_POINTS)[pos - 1] || 0;
const REP_NEEDED = { 1: 0, 2: 14, 3: 38, 4: 62 }, BASE = Object.fromEntries(TEAMS.map(t => [t.id, t]));
const STAGES = ['practice', 'quali', 'race'], SPRINT_STAGES = ['practice', 'sprintQuali', 'sprint', 'quali', 'race'];
export const STAGE_NAME = { practice: 'Practice', sprintQuali: 'Sprint qualifying', sprint: 'Sprint', quali: 'Qualifying', race: 'Grand Prix' };
const isRace = s => s === 'race' || s === 'sprint', isQ = s => s === 'quali' || s === 'sprintQuali';

// People waiting for a seat. Invented names.
const RESERVES = ['Halden Moxley', 'Priya Vennat', 'Tadeo Urrugal', 'Sunniva Eklof', 'Kofi Abrante', 'Lars Ostermeer', 'Yuna Tachikami', 'Marek Dvorsek', 'Amaia Zubiketa', 'Rowan Pellister', 'Idris Benhaddou', 'Clara Wexcombe'];
const FIRST = ['Aino', 'Bastian', 'Celio', 'Dagny', 'Emre', 'Farah', 'Gethin', 'Hana', 'Ivo', 'Jorun', 'Kiri', 'Luca', 'Maren', 'Nils', 'Oriol', 'Petra', 'Quill', 'Runa', 'Sorin', 'Tove'];
const LAST = ['Aldercott', 'Brennick', 'Castrova', 'Dunmarsh', 'Eskelund', 'Farrowby', 'Grimaudo', 'Holtzer', 'Iwasawa', 'Jernberg', 'Kovalisk', 'Lombrano', 'Mirzani', 'Novotka', 'Ostrander', 'Pereval', 'Rautio', 'Strandell', 'Tavarish', 'Weatherill'];

export const codeFrom = name => { const w = name.normalize('NFD').replace(/[^A-Za-z ]/g, '').trim().split(/\s+/); return ((w[w.length - 1] || 'AAA') + 'XXX').slice(0, 3).toUpperCase(); };
const gauss = r => (r() + r() + r() - 1.5) / 1.5, pick = (r, a) => a[Math.floor(r() * a.length)];

// ---------- lookups ----------
export const teamOf = (c, id) => c.teams.find(t => t.id === id);
export const seatOf = (c, driverId) => c.teams.find(t => t.drivers.includes(driverId));
export const driver = (c, id) => c.drivers[id] || { id, name: 'Former driver', code: '---', num: 0, skill: .8, aggression: .5 };
export const playerTeam = c => seatOf(c, PLAYER_ID);
export const teamMate = c => { const t = playerTeam(c); return t ? t.drivers.find(d => d !== PLAYER_ID) : null; };
export const paceRank = (c, teamId) => [...c.teams].sort((a, b) => b.pace - a.pace).findIndex(t => t.id === teamId) + 1;
export const currentRound = (c, cal) => cal.rounds[c.round] || null;
export const stagesFor = round => round.sprint ? SPRINT_STAGES : STAGES;
export const takenNumbers = c => new Set(Object.values(c?.drivers || {}).filter(d => d.id !== PLAYER_ID && (!c || seatOf(c, d.id))).map(d => d.num));

// ---------- creation ----------
export function validateDriver(p) {
  const err = {}, name = (p.name || '').trim();
  if (name.length < 2 || name.length > 24) err.name = 'Use 2 to 24 characters.';
  if (!/^[A-Z]{3}$/.test(p.code || '')) err.code = 'Three letters.';
  else if (TEAMS.some(t => t.drivers.some(d => d.code === p.code))) err.code = `${p.code} is already on the grid.`;
  const n = +p.num; if (!Number.isInteger(n) || n < 1 || n > 99) err.num = 'Pick 1 to 99.';
  else if (TEAMS.some(t => t.drivers.some(d => d.num === n))) err.num = `${n} belongs to another driver.`;
  return Object.keys(err).length ? err : null;
}
export function createCareer({ name, code, num = PLAYER_NUM, nationality = '', helmet, difficulty = .45, raceLength = '5', seed } = {}) {
  const c = { v: CAREER_VERSION, id: 'c' + (seed ?? Date.now()).toString(36), seed: (seed ?? (Math.random() * 2 ** 31)) | 0, created: new Date().toISOString(), season: 2027, seasonNo: 1, round: 0, stage: 'offers', weekend: null,
    player: { rep: 12, peakRep: 12, helmet: { base: '#ff9db0', stripe: '#08302c', visor: '#f1f6ee', ...helmet }, nationality: String(nationality).trim().slice(0, 24) },
    options: { difficulty, raceLength }, drivers: {}, teams: [], pool: [], results: [], offers: [], pendingMove: null, contract: null, news: [], history: [], midDone: false,
    records: { starts: 0, wins: 0, podiums: 0, poles: 0, points: 0, sprintWins: 0, fastestLaps: 0, dnfs: 0, titles: 0, bestFinish: null, bestGrid: null } };
  const r = rngFrom(c);
  for (const t of TEAMS) { c.teams.push({ id: t.id, pace: t.pace, momentum: 0, drivers: t.drivers.map(d => `${t.id}-${d.base ?? d.num}`) });
    for (const d of t.drivers) c.drivers[`${t.id}-${d.base ?? d.num}`] = { id: `${t.id}-${d.base ?? d.num}`, name: d.name, code: d.code, num: d.num, skill: d.skill, aggression: d.aggression, age: 20 + Math.floor(r() * 16) }; }
  c.drivers[PLAYER_ID] = { id: PLAYER_ID, name: name.trim(), code, num: +num, skill: .84, aggression: .6, age: 20 };
  RESERVES.forEach(n => addDriver(c, n, .74 + r() * .07, 19 + Math.floor(r() * 8), r));
  const low = TEAMS.filter(t => t.tier === 1), mid = TEAMS.filter(t => t.tier === 2);
  c.offers = [...low, pick(r, mid)].map(t => makeOffer(c, t.id, 'start'));
  c.kind = 'start'; return c;
}
function addDriver(c, name, skill, age, r) {
  const used = new Set(Object.values(c.drivers).map(d => d.num)), codes = new Set(Object.values(c.drivers).map(d => d.code)); let num = 2; while (used.has(num) || num === PLAYER_NUM) num = 2 + Math.floor(r() * 97);
  let code = codeFrom(name); const l = name.split(' ').pop().toUpperCase().replace(/[^A-Z]/g, ''); for (let i = 3; codes.has(code) && i < l.length; i++) code = l.slice(0, 2) + l[i];
  for (let i = 0; codes.has(code) && i < 26; i++) code = l.slice(0, 2) + String.fromCharCode(65 + i);
  const id = 'r' + num + '-' + hash32(name + c.season).toString(36); c.drivers[id] = { id, name, code, num, skill, aggression: +(.35 + r() * .5).toFixed(2), age }; c.pool.push(id); return id;
}

// ---------- offers, contracts, targets ----------
export function seasonTargets(c, teamId, stretch = 0) {
  const rank = paceRank(c, teamId), exp = clamp(rank * 2 - 1 - stretch, 1, 22);
  return { champPos: clamp(Math.round(exp + 1), 1, 20), teamPos: clamp(rank, 1, 11), beatMate: true, finish: clamp(Math.round(exp + 1), 1, 20) };
}
function makeOffer(c, teamId, kind) {
  const t = BASE[teamId], out = teamOf(c, teamId).drivers.find(d => d !== PLAYER_ID && d === replaced(c, teamId));
  return { teamId, kind, seasons: kind === 'mid' ? 1 : t.tier >= 3 ? 2 : 1, targets: seasonTargets(c, teamId, kind === 'renew' ? 1 : 0), replaces: kind === 'renew' ? null : out, rank: paceRank(c, teamId) };
}
// The seat a new signing takes: in the original line-up the second driver, later the weaker one.
function replaced(c, teamId) { const t = teamOf(c, teamId); return c.stage === 'offers' && !c.contract ? t.drivers[1] : [...t.drivers].sort((a, b) => driver(c, a).skill - driver(c, b).skill)[0]; }
function seatPlayer(c, offer) {
  const from = playerTeam(c), to = teamOf(c, offer.teamId); if (from === to) return;
  const out = to.drivers.includes(offer.replaces) ? offer.replaces : replaced(c, offer.teamId), i = to.drivers.indexOf(out);
  if (from) from.drivers[from.drivers.indexOf(PLAYER_ID)] = out; else c.pool.push(out); // a move is a straight swap
  to.drivers[i] = PLAYER_ID;
}
export function acceptOffer(c, teamId, cal) {
  const o = c.offers.find(x => x.teamId === teamId); if (!o) return false; const was = playerTeam(c)?.id, T = BASE[teamId].name, me = driver(c, PLAYER_ID).name;
  if (c.stage === 'seasonEnd') { c.pendingMove = o; c.offers = []; addNews(c, was === teamId ? `${me} stays at ${T}` : `${me} signs for ${T}`, `The deal covers ${o.seasons === 1 ? 'next season' : `the next ${o.seasons} seasons`}.`, 'you'); return true; }
  seatPlayer(c, o); c.contract = { teamId, until: c.season + o.seasons - 1, targets: o.targets, confidence: 55, objective: null }; c.offers = [];
  if (c.stage === 'offers') { c.stage = 'weekend'; addNews(c, `${T} hands ${me} a debut`, `${driver(c, o.replaces).name} makes way for the newcomer, who carries number ${driver(c, PLAYER_ID).num}.`, 'you'); startWeekend(c, cal); }
  else { addNews(c, `${me} switches to ${T} mid-season`, `${driver(c, o.replaces).name} goes the other way with immediate effect.`, 'you'); setObjective(c, cal); }
  return true;
}
export function declineOffers(c) { if (c.stage === 'offers') return false; if (c.stage === 'seasonEnd' && !c.offers.some(o => o.kind === 'renew') && !contractRunning(c)) return false; c.offers = []; return true; }
export const contractRunning = c => !!c.contract && c.contract.until > c.season;
function buildOffers(c, kind) {
  const r = rngFrom(c), mine = playerTeam(c).id, myTier = BASE[mine].tier, myRank = paceRank(c, mine), rep = c.player.rep, out = [];
  for (const t of c.teams) { if (t.id === mine) continue; const tier = BASE[t.id].tier, need = REP_NEEDED[tier] + (kind === 'mid' ? 6 : 0), better = paceRank(c, t.id) < myRank;
    if (rep < need || (kind === 'mid' && !better) || tier < myTier - 1) continue;
    if (r() < clamp(.3 + (rep - need) / 40 + (kind === 'mid' ? -.1 : .1), .1, .9)) out.push(makeOffer(c, t.id, kind)); }
  out.sort((a, b) => a.rank - b.rank); return out.slice(0, 3);
}
export const OBJECTIVES = {
  finish: o => `Finish ${ordinal(o.n)} or better`, points: () => 'Score a point', beatMate: o => `Finish ahead of ${o.mate}`, outqualify: o => `Outqualify ${o.mate}`, gain: o => `Gain ${o.n} places in the race`, clean: () => 'Reach the flag without a penalty', podium: () => 'Finish on the podium',
};
export const objectiveText = o => o ? OBJECTIVES[o.kind](o) : '';
function setObjective(c) {
  const r = rngFrom(c), rank = paceRank(c, playerTeam(c).id), mate = driver(c, teamMate(c)).name, form = c.results.slice(-3).map(x => x.race.rows.find(y => y.id === PLAYER_ID)).filter(x => x && x.status === 'ok').map(x => x.pos), avg = form.length ? form.reduce((a, b) => a + b, 0) / form.length : 99,
    exp = Math.min(c.contract.targets.finish, Math.round((c.contract.targets.finish + avg + 2) / 2) || 99), list = ['finish', 'finish', 'beatMate', 'outqualify', 'clean'];
  if (rank > 5 && exp > 5) list.push('gain'); if (exp > 5 && exp < 14) list.push('points'); if (exp <= 6) list.push('podium');
  const kind = pick(r, list); c.contract.objective = { kind, n: kind === 'gain' ? 2 + Math.floor(r() * 2) : clamp(exp + Math.floor(r() * 3) - 1, 1, 20), mate };
}
export function checkObjective(c, w) {
  const o = c.contract.objective, race = w.race, me = race.rows.find(x => x.id === PLAYER_ID), mate = race.rows.find(x => x.id === teamMate(c)), q = id => w.quali ? w.quali.rows.findIndex(x => x.id === id) + 1 : 99; if (!o || !me) return false;
  const ok = me.status === 'ok';
  return { finish: ok && me.pos <= o.n, podium: ok && me.pos <= 3, points: ok && me.pos <= 10, beatMate: ok && (!mate || me.pos < mate.pos), outqualify: q(PLAYER_ID) < q(teamMate(c)), gain: ok && q(PLAYER_ID) - me.pos >= o.n, clean: ok && !me.penalty }[o.kind];
}

// ---------- weekend ----------
function startWeekend(c, cal) { const rd = currentRound(c, cal); c.weekend = { round: rd.round, stageNo: 0, stages: stagesFor(rd), weather: rollWeather(c, rd), practised: false }; c.stage = 'weekend'; setObjective(c); }
const WET = { spa: .35, silverstone: .28, interlagos: .32, suzuka: .25, shanghai: .2, montreal: .25, singapore: .22, spielberg: .22, hungaroring: .12, monaco: .12, melbourne: .15, monza: .12, miami: .15, austin: .1, madrid: .08, istanbul: .2, portimao: .1, mexico: .08 };
function rollWeather(c, rd) { const r = rngFrom(c), p = WET[rd.id] || .01, one = () => { const x = r(); return x < p * .6 ? 'wet' : x < p ? 'damp' : x < .4 ? 'cloudy' : 'dry'; }; return Object.fromEntries(stagesFor(rd).map(s => [s, one()])); }
export const currentStage = c => c.stage === 'weekend' ? c.weekend.stages[c.weekend.stageNo] : null;
export function entries(c) {
  const out = [];
  for (const t of c.teams) for (const id of t.drivers) { const d = driver(c, id), me = id === PLAYER_ID; out.push({ id, team: t.id, driver: { name: d.name, code: d.code, num: d.num }, num: d.num, name: d.name, code: d.code, isPlayer: me, skill: me ? simSkill(c) : d.skill, aggression: d.aggression, pace: t.pace }); }
  return out;
}
export const simSkill = c => clamp(.8 + c.player.rep * .0017, .8, .97);
function gridFor(c, stage) {
  const list = entries(c), q = stage === 'race' ? c.weekend.quali : stage === 'sprint' ? c.weekend.sprintQuali : null;
  if (q) { const at = new Map(q.rows.map((r, i) => [r.id, i])); list.sort((a, b) => (at.get(a.id) ?? 99) - (at.get(b.id) ?? 99)); } else list.sort((a, b) => b.pace + b.skill * .3 - a.pace - a.skill * .3);
  list.forEach((e, i) => (e.gridPos = i + 1)); return list;
}
export function lapsFor(stage, full, raceLength) {
  if (stage === 'practice') return 5; if (isQ(stage)) return 3;
  const n = raceLength === '3' || raceLength === '5' || raceLength === '10' ? +raceLength : Math.round(full * parseFloat(raceLength) / 100); return stage === 'sprint' ? Math.max(3, Math.round(n / 3)) : Math.max(3, Math.min(full, n));
}
// cfg for UI -> onStartSession. fullLaps comes from the track file.
export function sessionConfig(c, cal, fullLaps = 55, assists) {
  const stage = currentStage(c), rd = currentRound(c, cal); if (!stage) return null; const list = gridFor(c, stage), weather = c.weekend.weather[stage];
  return { trackId: rd.id, mode: isRace(stage) ? 'race' : isQ(stage) ? 'quali' : 'practice', laps: lapsFor(stage, fullLaps, c.options.raceLength), difficulty: c.options.difficulty, teamId: playerTeam(c).id, gridPos: isRace(stage) ? list.findIndex(e => e.isPlayer) + 1 : null, weather, compound: weather === 'wet' ? 'wet' : weather === 'damp' ? 'inter' : isQ(stage) ? 'soft' : 'medium', assists, entries: list, careerCtx: { stage, round: rd.round, event: rd.event, season: c.season, sprint: stage === 'sprint' } };
}
export function skipPractice(c) { if (currentStage(c) !== 'practice') return false; c.weekend.stageNo++; return true; }
// Store the outcome of the current stage and move on. Returns {points, moved, finished}.
export function applySession(c, cal, result) {
  const stage = currentStage(c); if (!stage) return null; c.offers = []; const w = c.weekend, team = id => seatOf(c, id)?.id;
  const live = new Set(c.teams.flatMap(t => t.drivers)), rows = classification(result).filter(r => live.has(r.id));
  if (stage !== 'practice') { for (const e of gridFor(c, stage)) if (!rows.some(r => r.id === e.id)) rows.push({ id: e.id, pos: 0, time: null, gap: null, best: null, laps: 0, status: isRace(stage) ? 'dnf' : 'ok', penalty: 0 }); rows.forEach((r, i) => (r.pos = i + 1)); }
  const me = rows.find(r => r.id === PLAYER_ID), fl = fastest(rows); let points = 0;
  const pack = { rows: rows.map(r => ({ id: r.id, team: team(r.id), pos: r.pos, status: r.status, penalty: r.penalty || 0, gap: r.gap == null ? null : +r.gap.toFixed(3), best: r.best == null ? null : +r.best.toFixed(3), laps: r.laps, pts: isRace(stage) && r.status === 'ok' ? pointsFor(r.pos, stage === 'sprint') : 0 })), fl: fl ? fl.id : null };
  const R = c.records;
  if (stage === 'practice') { w.practised = true; const t = playerTeam(c); t.pace = clamp(t.pace + .0015, .72, 1.03); }
  else { w[stage] = pack; if (me) points = pack.rows[me.pos - 1].pts; R.points += points; }
  if (stage === 'quali') { R.bestGrid = Math.min(R.bestGrid ?? 99, me.pos); if (me.pos === 1) R.poles++; }
  if (stage === 'sprint' && me.status === 'ok' && me.pos === 1) R.sprintWins++;
  w.stageNo++; if (stage !== 'race') return { stage, points, finished: false, rows: pack.rows };
  R.starts++; if (me.status !== 'ok') R.dnfs++; else { if (me.pos === 1) R.wins++; if (me.pos <= 3) R.podiums++; R.bestFinish = Math.min(R.bestFinish ?? 99, me.pos); } if (fl && fl.id === PLAYER_ID) R.fastestLaps++;
  return { stage, points, finished: true, rows: pack.rows, ...finishRound(c, cal, me) };
}
function finishRound(c, cal, me) {
  const w = c.weekend, rd = currentRound(c, cal), K = c.contract, before = c.player.rep, mate = w.race.rows.find(r => r.id === teamMate(c)), met = !!checkObjective(c, w), ok = me.status === 'ok';
  const exp = K.targets.finish, delta = ok ? clamp((exp - me.pos) * .35, -2, 3.2) : -.6;
  let rep = delta + (met ? .7 : -.3) + (mate && ok && me.pos < mate.pos ? .4 : -.2) + (ok && me.pos === 1 ? 1.5 : ok && me.pos <= 3 ? .7 : 0); if (rep > 0) rep *= 1 - c.player.rep / 140;
  c.player.rep = clamp(+(c.player.rep + rep).toFixed(2), 0, 100); c.player.peakRep = Math.max(c.player.peakRep, c.player.rep); K.confidence = clamp(Math.round(K.confidence + (60 - K.confidence) * .06 + delta * 1.8 + (met ? 3 : -4)), 0, 100);
  c.results.push({ round: rd.round, id: rd.id, event: rd.event, race: w.race, sprint: w.sprint || null, quali: w.quali ? w.quali.rows.map(r => r.id) : null, objective: { text: objectiveText(K.objective), met } });
  raceNews(c, rd, w, me, met); develop(c); c.round++; w.done = true;
  if (c.round >= cal.rounds.length) endSeason(c, cal); else { startWeekend(c, cal); if (!c.midDone && c.round >= Math.floor(cal.rounds.length / 2)) { c.midDone = true; c.offers = buildOffers(c, 'mid'); if (c.offers.length) addNews(c, 'A bigger team has been in touch', `${BASE[c.offers[0].teamId].name} would like an answer before the next race.`, 'you'); } }
  return { objective: { text: c.results.at(-1).objective.text, met }, repBefore: before, repAfter: c.player.rep, confidence: K.confidence };
}
// `simulate` is simulateSession from js/sim/race.js; anything missing or broken falls back to the quick model.
export function simulateStage(c, cal, simulate, fullLaps = 55, track = null) {
  const cfg = sessionConfig(c, cal, fullLaps); if (!cfg) return null; const r = rngFrom(c); let res = null;
  if (cfg.mode === 'practice') return applySession(c, cal, []);
  try { if (simulate) res = simulate({ ...cfg, track, seed: Math.floor(r() * 2 ** 31) }); } catch (e) { console.warn('simulateSession failed, using quick model', e); }
  if (classification(res).length < cfg.entries.length) res = quickSession({ entries: cfg.entries, mode: cfg.mode, laps: cfg.laps, rng: r });
  return applySession(c, cal, res);
}

// ---------- standings ----------
// Ties are split by most wins, then most seconds, and so on (Grand Prix results only).
export function rankTable(rows) { return rows.sort((a, b) => { if (b.points !== a.points) return b.points - a.points; for (let i = 0; i < 22; i++) { const d = (b.places[i] || 0) - (a.places[i] || 0); if (d) return d; } return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; }).map((r, i) => (r.pos = i + 1, r)); }
export function standings(c, upTo = Infinity) {
  const D = new Map(), T = new Map(c.teams.map(t => [t.id, { id: t.id, name: BASE[t.id].name, points: 0, places: [], wins: 0, podiums: 0 }]));
  const row = (id, team) => { let r = D.get(id); if (!r) { const d = driver(c, id); D.set(id, r = { id, name: d.name, code: d.code, num: d.num, points: 0, places: [], wins: 0, podiums: 0 }); } if (team) r.team = team; return r; };
  for (const x of c.results) { if (x.round > upTo) break; for (const kind of ['sprint', 'race']) if (x[kind]) for (const r of x[kind].rows) { const d = row(r.id, r.team), t = T.get(r.team); d.points += r.pts; if (t) t.points += r.pts; if (kind === 'race' && r.status === 'ok') for (const o of [d, t]) if (o) { o.places[r.pos - 1] = (o.places[r.pos - 1] || 0) + 1; if (r.pos === 1) o.wins++; if (r.pos <= 3) o.podiums++; } } }
  for (const t of c.teams) for (const id of t.drivers) row(id, t.id);
  return { drivers: rankTable([...D.values()]), teams: rankTable([...T.values()]) };
}
// Season head-to-head with everyone who shared the player's team.
export function mateBattle(c) {
  const out = { race: [0, 0], quali: [0, 0], points: [0, 0], mate: teamMate(c) };
  for (const x of c.results) { const me = x.race.rows.find(r => r.id === PLAYER_ID); if (!me) continue; const m = x.race.rows.find(r => r.team === me.team && r.id !== PLAYER_ID); if (!m) continue;
    if (me.status === 'ok' || m.status === 'ok') out.race[me.pos < m.pos ? 0 : 1]++; if (x.quali) out.quali[x.quali.indexOf(PLAYER_ID) < x.quali.indexOf(m.id) ? 0 : 1]++;
    for (const k of ['race', 'sprint']) if (x[k]) { out.points[0] += x[k].rows.find(r => r.id === PLAYER_ID)?.pts || 0; out.points[1] += x[k].rows.find(r => r.id === m.id)?.pts || 0; } }
  return out;
}

// ---------- the world between races ----------
function develop(c) {
  const r = rngFrom(c);
  for (const t of c.teams) { t.momentum = clamp(t.momentum * .8 + gauss(r) * .0016, -.004, .004); t.pace = clamp(t.pace + t.momentum + (BASE[t.id].pace - t.pace) * .012, .72, 1.03);
    if (r() < .13) { const g = r() < .82 ? .004 + r() * .009 : -.003 - r() * .004; t.pace = clamp(t.pace + g, .72, 1.03); const n = BASE[t.id].name;
      addNews(c, g > 0 ? pick(r, [`${n} finds speed with new floor`, `Fresh bodywork pays off for ${n}`, `${n} brings its biggest update yet`]) : pick(r, [`${n} upgrade misses the mark`, `Back to the old parts at ${n}`]), g > 0 ? pick(r, ['Rivals were seen taking a long look in parc ferme.', 'The gain should show at the next round.', 'Drivers report a calmer rear end in fast corners.']) : 'Engineers will study the numbers before trying again.', 'tech'); } }
}
function raceNews(c, rd, w, me, met) {
  const r = rngFrom(c), rows = w.race.rows, win = driver(c, rows[0].id), wt = BASE[rows[0].team].name, place = PLACE[rd.id] || rd.event, mine = driver(c, PLAYER_ID).name;
  if (rows[0].id !== PLAYER_ID) addNews(c, pick(r, [`${win.name} wins in ${place}`, `${win.name} masters the ${rd.event}`, `${wt} on top as ${win.name} wins`]), `${driver(c, rows[1].id).name} and ${driver(c, rows[2].id).name} completed the podium.`, 'race');
  addNews(c, me.status !== 'ok' ? `${mine} fails to finish` : me.pos === 1 ? `${mine} wins the ${rd.event}` : me.pos <= 3 ? `${mine} takes ${ordinal(me.pos)} at the ${rd.event}` : me.pos <= 10 ? `${mine} in the points: ${ordinal(me.pos)}` : `${mine} comes home ${ordinal(me.pos)}`, met ? pick(r, ['The team got exactly what it asked for.', 'Target met, and the garage knows it.']) : pick(r, ['The team wanted more from the weekend.', 'The debrief ran long.']), 'you');
  if (r() < .3 && c.round > 5) { const s = standings(c).drivers; if (s[1]) addNews(c, `${s[0].name} leads by ${s[0].points - s[1].points}`, `${s[1].name} is the nearest challenger in the drivers' table.`, 'title'); }
}
export function addNews(c, title, text, kind = 'grid') { c.news.unshift({ id: (c.news[0]?.id || 0) + 1, season: c.season, round: c.round + 1, title, text, kind }); if (c.news.length > 60) c.news.length = 60; }

// ---------- season end and rollover ----------
function endSeason(c) {
  const s = standings(c), me = s.drivers.find(d => d.id === PLAYER_ID), t = playerTeam(c), tp = s.teams.find(x => x.id === t.id).pos, mb = mateBattle(c), K = c.contract, champ = s.drivers[0];
  const checks = [{ text: `Championship: ${ordinal(K.targets.champPos)} or better`, met: me.pos <= K.targets.champPos }, { text: `Team standings: ${ordinal(K.targets.teamPos)} or better`, met: tp <= K.targets.teamPos }, { text: 'Beat your team-mate on points', met: mb.points[0] > mb.points[1] || (mb.points[0] === mb.points[1] && mb.race[0] > mb.race[1]) }];
  const hit = checks.filter(x => x.met).length; c.player.rep = clamp(+(c.player.rep + hit * 2 - 2 + (me.pos === 1 ? 8 : 0)).toFixed(2), 0, 100); c.player.peakRep = Math.max(c.player.peakRep, c.player.rep); K.confidence = clamp(K.confidence + hit * 8 - 10, 0, 100);
  if (me.pos === 1) c.records.titles++;
  const mineRows = c.results.map(x => x.race.rows.find(r => r.id === PLAYER_ID)).filter(Boolean);
  c.history.push({ season: c.season, team: t.id, pos: me.pos, points: me.points, wins: me.wins, podiums: me.podiums, teamPos: tp, champion: { name: champ.name, team: champ.team }, teamChampion: s.teams[0].id, finishes: mineRows.map(r => r.status === 'ok' ? r.pos : 0), checks });
  addNews(c, `${champ.name} is champion of ${c.season}`, `${BASE[s.teams[0].id].name} takes the teams' title.`, 'title'); c.stage = 'seasonEnd'; c.weekend = null;
  c.offers = buildOffers(c, 'end'); if (!contractRunning(c) && (K.confidence >= 35 || !c.offers.length)) { c.offers.length = Math.min(c.offers.length, 2); c.offers.push(makeOffer(c, t.id, 'renew')); }
}
export const needsDecision = c => c.stage === 'offers' || (c.stage === 'seasonEnd' && !c.pendingMove && !contractRunning(c));
export function startNextSeason(c, cal) {
  if (c.stage !== 'seasonEnd' || needsDecision(c)) return false; const r = rngFrom(c), move = c.pendingMove, final = standings(c), at = Object.fromEntries(final.drivers.map(d => [d.id, d.pos]));
  if (move) seatPlayer(c, move);
  c.season++; c.seasonNo++; c.round = 0; c.results = []; c.offers = []; c.pendingMove = null; c.midDone = false;
  // Cars: some regression to type, plus a fresh roll of the dice.
  for (const t of c.teams) { t.pace = clamp(+(t.pace * .55 + BASE[t.id].pace * .3 + .15 * .89 + gauss(r) * .03).toFixed(4), .75, 1.01); t.momentum = 0; }
  // Drivers: the young improve, veterans fade, a few stop.
  for (const d of Object.values(c.drivers)) { d.age++; if (d.id !== PLAYER_ID) d.skill = clamp(+(d.skill + (d.age < 26 ? .008 : d.age > 34 ? -.009 : 0) + gauss(r) * .006).toFixed(4), .72, .99); }
  for (const t of c.teams) t.drivers.forEach((id, i) => { const d = c.drivers[id]; if (id !== PLAYER_ID && d.age > 36 && r() < .25 + (d.age - 36) * .15) { const n = bestFree(c, r); if (!n) return; t.drivers[i] = n; delete c.drivers[id]; addNews(c, `${d.name} calls time on racing`, `${driver(c, n).name} takes over the seat at ${BASE[t.id].name}.`, 'move'); } });
  // Market: strong drivers in slow cars and weak ones in fast cars change places.
  const swaps = 2 + Math.floor(r() * 2); for (let k = 0; k < swaps; k++) { const seats = c.teams.flatMap(t => t.drivers.filter(d => d !== PLAYER_ID).map(id => ({ t, id, v: driver(c, id).skill - t.pace * .5 + r() * .05 + (22 - (at[id] || 22)) * .0008 }))).sort((a, b) => b.v - a.v), up = seats[0], down = [...seats].reverse().find(x => x.t.pace > up.t.pace + .02 && driver(c, x.id).skill < driver(c, up.id).skill + .01); if (!down) break;
    up.t.drivers[up.t.drivers.indexOf(up.id)] = down.id; down.t.drivers[down.t.drivers.indexOf(down.id)] = up.id; addNews(c, `${driver(c, up.id).name} moves up to ${BASE[down.t.id].name}`, `${driver(c, down.id).name} heads to ${BASE[up.t.id].name} in exchange.`, 'move'); }
  if (r() < .7) { const weak = c.teams.flatMap(t => t.drivers.filter(d => d !== PLAYER_ID).map(id => ({ t, id, s: driver(c, id).skill }))).sort((a, b) => a.s - b.s)[0], n = bestFree(c, r); if (n && driver(c, n).skill > weak.s - .02) { weak.t.drivers[weak.t.drivers.indexOf(weak.id)] = n; c.pool.push(weak.id); addNews(c, `${driver(c, n).name} earns a race seat`, `${BASE[weak.t.id].name} gives the reserve a full season; ${driver(c, weak.id).name} loses out.`, 'move'); } }
  for (let i = 0; i < 2; i++) { let n, g = 0; do n = `${pick(r, FIRST)} ${pick(r, LAST)}`; while (Object.values(c.drivers).some(d => d.name === n) && g++ < 40); addDriver(c, n, .75 + r() * .09, 18 + Math.floor(r() * 4), r); }
  while (c.pool.length > 14) { const w = [...c.pool].sort((a, b) => driver(c, a).skill - driver(c, b).skill)[0]; c.pool.splice(c.pool.indexOf(w), 1); delete c.drivers[w]; }
  const tid = playerTeam(c).id; c.contract = { teamId: tid, until: move ? c.season + move.seasons - 1 : c.contract.until, targets: seasonTargets(c, tid, move && move.kind === 'renew' ? 1 : 0), confidence: move && move.kind !== 'renew' ? 55 : clamp(c.contract.confidence, 40, 80), objective: null };
  addNews(c, `The ${c.season} season is here`, `${cal.rounds.length} rounds, starting with the ${cal.rounds[0].event}.`, 'grid'); startWeekend(c, cal); return true;
}
function bestFree(c, r) { if (!c.pool.length) return null; const id = [...c.pool].sort((a, b) => driver(c, b).skill + r() * .02 - driver(c, a).skill - r() * .02)[0]; c.pool.splice(c.pool.indexOf(id), 1); return id; }

// ---------- saving ----------
const migrations = {
  // v1 -> v2: records and options were added
  1: c => { c.options ||= { difficulty: .45, raceLength: '5' }; c.records = { starts: 0, wins: 0, podiums: 0, poles: 0, points: 0, sprintWins: 0, fastestLaps: 0, dnfs: 0, titles: 0, bestFinish: null, bestGrid: null, ...c.records }; c.player.peakRep ??= c.player.rep; c.v = 2; },
};
export function migrate(c) { while (c.v < CAREER_VERSION) { const m = migrations[c.v]; if (!m) throw new Error('No upgrade path from save version ' + c.v); m(c); } if (c.v > CAREER_VERSION) throw new Error('This save is from a newer version of Apexline.'); return c; }
export function validate(c) {
  const bad = m => { throw new Error('Save is damaged: ' + m); };
  if (!c || typeof c !== 'object') bad('empty'); if (!Number.isInteger(c.season) || !Number.isInteger(c.round)) bad('season'); if (!c.drivers?.[PLAYER_ID]?.name) bad('driver'); if (typeof c.player?.rep !== 'number') bad('reputation');
  if (!Array.isArray(c.teams) || c.teams.length !== TEAMS.length || c.teams.some(t => !BASE[t.id] || !(t.pace > 0) || t.drivers?.length !== 2 || t.drivers.some(d => !c.drivers[d]))) bad('grid');
  if (!['offers', 'weekend', 'seasonEnd'].includes(c.stage)) bad('stage'); if (c.stage !== 'offers' && (!c.contract || !playerTeam(c))) bad('contract'); if (c.stage === 'weekend' && !c.weekend?.stages?.[c.weekend.stageNo]) bad('weekend');
  for (const k of ['results', 'news', 'history', 'offers', 'pool']) if (!Array.isArray(c[k])) bad(k); return c;
}
const wrap = c => { const body = JSON.stringify(c); return JSON.stringify({ app: 'apexline', kind: 'career', sum: hash32(body), body }); };
function unwrap(text) { let o; try { o = JSON.parse(text); } catch { throw new Error('This is not an Apexline save.'); } if (o?.app !== 'apexline' || typeof o.body !== 'string') throw new Error('This is not an Apexline save.'); if (hash32(o.body) !== o.sum) throw new Error('Save is damaged: it was cut short or edited.'); return validate(migrate(JSON.parse(o.body))); }
export class SaveStore {
  constructor(st = defaultStorage()) { this.st = st; }
  key(i) { return `${SAVE_KEY}.slot${i}`; }
  // Each slot keeps the previous good copy, so an interrupted write never loses a career.
  save(i, c) { c.updated = new Date().toISOString(); const k = this.key(i), txt = wrap(c); try { const old = this.st.getItem(k); if (old) { try { unwrap(old); this.st.setItem(k + '.bak', old); } catch { } } this.st.setItem(k, txt); this.st.setItem(SAVE_KEY, JSON.stringify({ v: 1, last: i })); return true; } catch (e) {
    try { this.st.removeItem(k + '.bak'); this.st.setItem(k, txt); return true; } catch { return false; } } }
  read(i) {
    const k = this.key(i), main = this.st.getItem(k), bak = this.st.getItem(k + '.bak'); if (!main && !bak) return { state: 'empty' };
    try { return { state: 'ok', career: unwrap(main) }; } catch (e) { try { return { state: 'restored', career: unwrap(bak), error: e.message }; } catch { return { state: 'corrupt', error: e.message }; } }
  }
  load(i) { return this.read(i).career || null; }
  list() { return Array.from({ length: SLOTS }, (_, i) => ({ slot: i, ...this.read(i) })); }
  last() { try { const o = JSON.parse(this.st.getItem(SAVE_KEY)); return Number.isInteger(o?.last) ? o.last : null; } catch { return null; } }
  remove(i) { this.st.removeItem(this.key(i)); this.st.removeItem(this.key(i) + '.bak'); }
  exportText(i) { const c = this.load(i); return c ? wrap(c) : null; }
  importText(i, text) { const c = unwrap(String(text).trim()); if (!this.save(i, c)) throw new Error('There is no room to store this save.'); return c; }
}
