// Turns whatever RaceSim.result() / simulateSession() return into one simple classification.
// Row: {id,pos,time,gap,best,laps,status:'ok'|'dnf'|'dsq',penalty,stops}
export function classification(result) {
  const src = !result ? [] : Array.isArray(result) ? result : result.classification || result.order || result.results || result.cars || [];
  const rows = src.map((r, i) => {
    if (typeof r === 'string' || typeof r === 'number') return { id: r, pos: i + 1, time: null, gap: null, best: null, laps: null, status: 'ok', penalty: 0, stops: null };
    const num = (...k) => { for (const x of k) if (typeof r[x] === 'number' && isFinite(r[x])) return r[x]; return null; };
    const st = String(r.status || '').toLowerCase(), pos0 = v => v > 0 ? v : null;
    return { id: r.id ?? r.driverId ?? r.entry?.id ?? r.entryId, pos: num('pos', 'position') ?? i + 1, time: pos0(num('time', 'finishTime', 'totalTime')), gap: num('gap', 'gapToLeader'), best: pos0(num('best', 'bestLap', 'fastestLap')), laps: num('laps', 'lap'),
      status: r.dsq || st === 'dsq' ? 'dsq' : r.dnf || r.retired || st === 'dnf' || st === 'retired' ? 'dnf' : 'ok', penalty: num('penalty', 'penaltySeconds') || 0, stops: num('stops', 'pits', 'pitStops') };
  }).filter(r => r.id != null).sort((a, b) => a.pos - b.pos);
  const seen = new Set(), out = rows.filter(r => !seen.has(r.id) && seen.add(r.id)); out.forEach((r, i) => (r.pos = i + 1));
  const lead = out[0];
  if (lead) for (const r of out) if (r.gap == null && r.time != null && lead.time != null && (r.laps == null || r.laps === lead.laps)) r.gap = r.time - lead.time;
  return out;
}
export function fastest(rows) { let b = null; for (const r of rows) if (r.best > 0 && (!b || r.best < b.best)) b = r; return b; }

// Statistical session used when the full simulator is not available (and by the tests).
export function quickSession({ entries, mode = 'race', laps = 50, lapTime = 90, rng = Math.random }) {
  const g = () => (rng() + rng() + rng() - 1.5) / 1.5, race = mode === 'race' || mode === 'sprint', n = race ? laps : 1;
  const rows = entries.map((e, i) => {
    const form = .62 * (1 - e.pace) * .16 + .38 * (1 - e.skill) * .12, lap = lapTime * (1 + form + g() * (race ? .0035 : .005));
    return { id: e.id, dnf: race && rng() < .035 + .02 * (e.aggression || .5), laps: n, best: lap * (race ? .985 : 1), time: lap * n + (race ? i * .45 + rng() * 6 : 0) };
  });
  for (const r of rows) if (r.dnf) { r.laps = Math.floor(rng() * n); r.time = null; }
  rows.sort((a, b) => a.dnf - b.dnf || (a.dnf ? b.laps - a.laps : a.time - b.time)); rows.forEach((r, i) => (r.pos = i + 1));
  return { classification: rows };
}
