// lib/day-fixtures.js  The morning check. Once a day (from 05:00 UTC, 06:00 Lagos) it asks API-Football for TODAY's and TOMORROW's
// matches (2 requests) and compares them with our season schedule. A league game that the API lists on a day different from the
// one we stored (a match brought forward or moved) is moved to the real day, with its real kick-off, so the normal result check,
// details and absentee jobs then look at the right day. Matches the bank has no row for are only reported in the log, never invented.
import { leagueForApiFixture } from './bank-core.js';
import { sameTeam } from './sync-due.js';
import { leftToday } from './match-detail.js';

const FROM_HOUR_UTC = 5, KEEP = 20, RETRY_ERR_H = 3;
const iso = ms => new Date(ms).toISOString();
const dayShift = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * 864e5).slice(0, 10);

export async function syncDayFixtures(store, { getFixtures, now = Date.now(), fromHour = FROM_HOUR_UTC } = {}) {
  const today = iso(now).slice(0, 10);
  if (new Date(now).getUTCHours() < fromHour) return { calls: 0, moved: 0, summary: 'morning check starts at ' + String(fromHour).padStart(2, '0') + ':00 UTC' };
  const logs = await store.recentLogs(400).catch(() => []);
  const mine = logs.filter(l => l.kind === 'sync-day' && l.detail && l.detail.day === today);
  if (mine.some(l => l.ok)) return { calls: 0, moved: 0, summary: 'today was already checked' };
  const lastErr = mine.map(l => Date.parse(l.detail.checkedAt || l.at)).filter(n => !Number.isNaN(n)).sort((a, b) => b - a)[0];
  if (lastErr && now - lastErr < RETRY_ERR_H * 3600000) return { calls: 0, moved: 0, summary: 'last morning check failed, waiting before another try' };
  const left = leftToday(logs, now);
  if (left != null && left <= KEEP) return { calls: 0, moved: 0, summary: `morning check waits: ${left} requests left today` };

  const aliasMap = new Map((await store.listAliases().catch(() => [])).map(a => [a.alias, a.canonical]));
  const sched = new Map();       // league -> scheduled matches (loaded once, only for leagues that appear)
  const moved = [], unknown = [], errors = []; let calls = 0, lastLeft = null, seen = 0;
  const writes = new Map();
  for (const day of [today, dayShift(today, 1)]) {
    let json;
    try { json = await getFixtures(day); calls++; if (json && json.__left != null) lastLeft = json.__left; } catch (e) { errors.push(`${day}: ${String(e && e.message || e).slice(0, 100)}`); break; }
    const errs = json && json.errors && !Array.isArray(json.errors) ? Object.values(json.errors) : [];
    if (errs.length) { errors.push(`${day}: ${errs.join('; ').slice(0, 100)}`); break; }
    for (const fx of (json && json.response) || []) {
      const lg = leagueForApiFixture(fx);
      if (!lg || !(fx.teams && fx.teams.home && fx.teams.away) || !(fx.fixture && fx.fixture.date)) continue;
      seen++;
      if (!sched.has(lg)) sched.set(lg, await store.listMatches({ league: lg, status: 'scheduled' }));
      const kick = String(fx.fixture.date), kd = kick.slice(0, 10);
      const cands = sched.get(lg).filter(m => sameTeam(fx.teams.home.name, m.home, aliasMap) && sameTeam(fx.teams.away.name, m.away, aliasMap));
      if (!cands.length) { if (!sched.get(lg).some(m => m.date === kd && m.status === 'scheduled' && sameTeam(fx.teams.home.name, m.home, aliasMap))) unknown.push(`${fx.teams.home.name} v ${fx.teams.away.name} (${lg}, ${kd})`); continue; }
      const m = cands.reduce((a, b) => Math.abs(Date.parse(a.date) - Date.parse(kd)) <= Math.abs(Date.parse(b.date) - Date.parse(kd)) ? a : b);   // the closest stored date
      const sameKick = m.kickoff && Date.parse(m.kickoff) === Date.parse(kick);
      if (m.date === kd && sameKick) continue;
      if (m.date !== kd) moved.push({ id: m.id, from: m.date, to: kd });
      writes.set(m.id, { ...m, date: kd, time: m.date === kd ? m.time : null, kickoff: kick, conflict: null });
    }
  }
  if (writes.size) await store.upsertMatches([...writes.values()]);
  const kicks = writes.size - moved.length;
  const summary = `Morning check: ${seen} league match(es) listed for today/tomorrow, ${moved.length} moved to their real day` + (kicks > 0 ? `, ${kicks} kick-off(s) stamped` : '') + (unknown.length ? `, ${unknown.length} not in the bank (${unknown.slice(0, 4).join('; ')})` : '') + `, ${calls} API request(s)` + (errors.length ? ' — ' + errors.join(' | ') : '');
  await store.addLog({ kind: 'sync-day', ok: !errors.length, summary, detail: { day: today, checkedAt: iso(now), moved, unknown: unknown.slice(0, 20), calls, left: lastLeft } });
  return { calls, moved: moved.length, stamped: Math.max(0, kicks), unknown: unknown.length, summary };
}
