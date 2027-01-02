// lib/absentees.js — who API-Football lists as absent (injured, suspended, doubtful) for a finished match. It is a separate request
// (injuries?fixture=): 1 request per match, on top of the 1 for the match details. The answer has a type ("Missing Fixture" / "Questionable") and a
// reason ("Knee Injury", "Red Card") but no return date. Stored inside the match's detail as `absent` (an empty list = asked, nobody listed).
// Only matches whose day is still inside the free plan's date window are asked, oldest day first (it is the closest to leaving the window), and
// only when no match details are waiting and plenty of requests are left, so it never takes requests from results or details.
import { apiDate, windowDays } from './sync-due.js';
import { leftToday } from './match-detail.js';

export const ABSENT_KEEP = 30;
const iso = ms => new Date(ms).toISOString();
const shift = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * 864e5).slice(0, 10);

/** Is the match's day still one the free plan answers? */
export const inWindow = (m, now = Date.now(), w = windowDays()) => { const t = iso(now).slice(0, 10), d = apiDate(m); return d >= shift(t, -w) && d <= shift(t, w); };

/** API answer -> small list for storage. */
export const absentRows = j => ((j && j.response) || []).map(x => ({ team: x.team && x.team.name || null, player: x.player && x.player.name || null, type: x.player && x.player.type || null, reason: x.player && x.player.reason || null })).filter(r => r.player);

/** Stores the list inside the match's detail (never touches a match that has no saved detail). */
export async function saveAbsent(store, matchId, rows, now = Date.now()) {
  const d = await store.getDetail(matchId).catch(() => null);
  if (!d || !d.data || d.data.unavailable) return false;
  await store.saveDetail(matchId, { ...d.data, absent: rows, absentAt: iso(now) });
  return true;
}

export async function syncAbsentees(store, { getInjuries, getInjuriesBatch, now = Date.now(), max = 2, w = windowDays() } = {}) {
  const none = summary => ({ calls: 0, saved: 0, errors: [], summary });
  const logs = await store.recentLogs(60).catch(() => []);
  const left = leftToday(logs, now);
  if (left != null && left <= ABSENT_KEEP) return none(`absentees wait: only ${left} requests left today`);
  const bad = logs.find(l => l.kind === 'sync-absent' && l.detail && l.detail.errored && now - Date.parse(l.detail.checkedAt || l.at) < 60 * 60000);
  if (bad) return none('absentees paused for an hour after an API error');
  const today = iso(now).slice(0, 10);
  const list = (await store.listMatches({ status: 'finished', fromDate: shift(today, -w - 1), toDate: shift(today, w) })).filter(m => inWindow(m, now, w))
    .sort((a, b) => (apiDate(a) < apiDate(b) ? -1 : apiDate(a) > apiDate(b) ? 1 : a.id < b.id ? -1 : 1));
  let calls = 0, saved = 0, lastLeft = null; const errors = [];
  if (getInjuriesBatch) {      // ONE request for up to 20 matches (injuries?ids=a-b-c); a match the answer does not mention = nobody listed
    const todo = [];
    for (const m of list) {
      if (todo.length >= 20) break;
      const d = await store.getDetail(m.id).catch(() => null);
      if (!d || !d.api_fixture_id || !d.data || d.data.unavailable || d.data.absent !== undefined) continue;
      todo.push({ m, fid: Number(d.api_fixture_id) });
    }
    if (todo.length) {
      let j = null; try { j = await getInjuriesBatch(todo.map(x => x.fid)); calls++; if (j && j.__left != null) lastLeft = j.__left; } catch (e) { errors.push(String(e && e.message || e).slice(0, 100)); }
      const errs = j && j.errors && !Array.isArray(j.errors) ? Object.values(j.errors) : [];
      if (errs.length) errors.push(errs.join('; ').slice(0, 100));
      if (j && !errors.length) {
        const by = new Map();
        for (const x of ((j.response) || [])) { const f = x.fixture && Number(x.fixture.id); if (f) { if (!by.has(f)) by.set(f, []); by.get(f).push(x); } }
        for (const { m, fid } of todo) if (await saveAbsent(store, m.id, absentRows({ response: by.get(fid) || [] }), now)) saved++;
      }
    }
    const summary = `Absentees: ${saved} match(es) saved, ${calls} API request(s)` + (errors.length ? ' — ' + errors.join(' | ') : '');
    if (calls || errors.length) await store.addLog({ kind: 'sync-absent', ok: !errors.length, summary, detail: { saved, calls, left: lastLeft, errored: errors.length > 0, checkedAt: iso(now), batch: todo.length } });
    return { calls, saved, errors, summary };
  }
  let more = false;
  for (const m of list) {
    if (calls >= max) { more = true; break; }
    const d = await store.getDetail(m.id).catch(() => null);
    if (!d || !d.api_fixture_id || !d.data || d.data.unavailable || d.data.absent !== undefined) continue;
    let j; try { j = await getInjuries({ fixture: d.api_fixture_id }); calls++; if (j && j.__left != null) lastLeft = j.__left; } catch (e) { errors.push(`${m.home} v ${m.away}: ${String(e && e.message || e).slice(0, 100)}`); break; }
    const errs = j && j.errors && !Array.isArray(j.errors) ? Object.values(j.errors) : [];
    if (errs.length) { errors.push(`${m.home} v ${m.away}: ${errs.join('; ').slice(0, 100)}`); break; }
    if (await saveAbsent(store, m.id, absentRows(j), now)) saved++;
  }
  const summary = `Absentees: ${saved} match(es) saved, ${calls} API request(s)` + (errors.length ? ' — ' + errors.join(' | ') : '');
  if (calls || errors.length) await store.addLog({ kind: 'sync-absent', ok: !errors.length || calls > 0, summary, detail: { saved, calls, left: lastLeft, errored: errors.length > 0, checkedAt: iso(now) } });
  return { calls, saved, errors, summary, more };
}
