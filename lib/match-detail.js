// lib/match-detail.js  — line-ups, statistics, events and player ratings for ONE finished match.
// One API-Football request (fixtures?id=) holds all four, so a match costs exactly 1 credit, fetched once and saved.
// Pure logic + a small fetch loop; no database or network code lives here (the store and getDetail are passed in).

import { fixDeep } from './fix-text.js';
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };

/** Shrinks API-Football's fixtures?id= answer to what the match screen shows. Returns null if the answer is empty/unusable. */
function compactDetailRaw(fx, nowISO = new Date().toISOString()) {
  if (!fx || !fx.teams || !fx.teams.home || !fx.teams.away) return null;
  const hid = fx.teams.home.id, aid = fx.teams.away.id;
  const sideOf = id => (id === hid ? 'home' : id === aid ? 'away' : null);

  // player stats keyed by player id
  const ps = new Map();
  (fx.players || []).forEach(t => (t.players || []).forEach(p => {
    const s = (p.statistics && p.statistics[0]) || {};
    ps.set(p.player && p.player.id, {
      rating: num(s.games && s.games.rating), min: num(s.games && s.games.minutes),
      g: num(s.goals && s.goals.total) || 0, a: num(s.goals && s.goals.assists) || 0,
      yc: num(s.cards && s.cards.yellow) || 0, rc: num(s.cards && s.cards.red) || 0,
      sv: num(s.goals && s.goals.saves) || 0
    });
  }));
  const person = (e) => {
    const p = e.player || {}; const x = ps.get(p.id) || {};
    return { id: p.id || null, n: num(p.number), name: p.name || '', pos: p.pos || '', grid: p.grid || null, ...x };
  };

  const lineups = {};
  (fx.lineups || []).forEach(l => {
    const side = sideOf(l.team && l.team.id); if (!side) return;
    lineups[side] = { formation: l.formation || null, coach: l.coach && l.coach.name ? l.coach.name : null, xi: (l.startXI || []).map(person), subs: (l.substitutes || []).map(person) };
  });

  const stats = [];
  const st = {};
  (fx.statistics || []).forEach(t => { const side = sideOf(t.team && t.team.id); if (side) st[side] = t.statistics || []; });
  if (st.home && st.away) {
    st.home.forEach(h => {
      const a = st.away.find(x => x.type === h.type);
      const v = x => (x == null ? 0 : x);
      stats.push({ label: h.type, home: v(h.value), away: v(a && a.value) });
    });
  }

  const events = (fx.events || []).map(e => {
    const type = String(e.type || '').toLowerCase();
    return { m: num(e.time && e.time.elapsed), x: num(e.time && e.time.extra), side: sideOf(e.team && e.team.id),
      type: type === 'goal' ? 'goal' : type === 'card' ? 'card' : type === 'subst' ? 'subst' : type === 'var' ? 'var' : type,
      detail: e.detail || '', player: (e.player && e.player.name) || '', other: (e.assist && e.assist.name) || '' };
  }).filter(e => e.side);

  let best = null;
  ['home', 'away'].forEach(side => { const l = lineups[side]; if (!l) return; [...l.xi, ...l.subs].forEach(p => { if (p.rating != null && (!best || p.rating > best.rating)) best = { name: p.name, rating: p.rating, side }; }); });

  const has = events.length || Object.keys(lineups).length || stats.length;
  if (!has) return { v: 1, unavailable: true, fetchedAt: nowISO };
  return { v: 1, fetchedAt: nowISO,
    venue: fx.fixture && fx.fixture.venue && fx.fixture.venue.name ? { name: fx.fixture.venue.name, city: fx.fixture.venue.city || null } : null,
    referee: (fx.fixture && fx.fixture.referee) || null, events, lineups, stats, best };
}

/** Fetches details for finished matches whose API fixture id we know but whose details we do not have yet.
 *  At most `max` requests per run (1 credit each). An API error leaves the match to be tried again on the next run. */
/** Leagues whose finished matches get the full statistics (events, line-ups, ratings): 1 request each. DETAIL_LEAGUES=* means all. */
export const detailLeagues = () => { const v = String(process.env.DETAIL_LEAGUES || '*').trim(); return v === '*' ? null : v.split(',').map(x => x.trim().toUpperCase()).filter(Boolean); };
/** Requests the API said were left today, from the newest log of today that knows it (null when unknown). */
export function leftToday(logs, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const l = logs.find(x => x.detail && typeof x.detail.left === 'number' && String(x.at || x.detail.checkedAt || '').slice(0, 10) === day);
  return l ? l.detail.left : null;
}
const KEEP_FOR_RESULTS = 15;

export async function syncDetails(store, { getDetail, getDetailBatch, now = Date.now(), max = 3, leagues = detailLeagues() } = {}) {
  const early = await store.recentLogs(40).catch(() => []);
  const left = leftToday(early, now);
  if (left != null && left <= KEEP_FOR_RESULTS) return { calls: 0, saved: 0, unavailable: 0, errors: [], summary: `match details wait: only ${left} requests left today, kept for results` };
  // only matches the free plan can still answer for (today +/- the window): older ones are left for a match file, they cost no request
  const w = (() => { const v = Number(process.env.API_DATE_WINDOW_DAYS); return Number.isFinite(v) && v >= 0 ? v : 1; })();
  const day = new Date(now).toISOString().slice(0, 10), shiftDay = n => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  let raw = await store.pendingDetails(200, new Date(now - 3 * 864e5).toISOString(), leagues);
  if (raw.length) { const ms = await store.listMatches({ status: 'finished', fromDate: shiftDay(-w), toDate: shiftDay(w) }).catch(() => null); if (ms) { const okIds = new Set(ms.map(m => m.id)); raw = raw.filter(p => okIds.has(p.match_id)); } }
  const pending = raw.slice(0, max), more = raw.length > max;
  if (!pending.length) return { calls: 0, saved: 0, unavailable: 0, errors: [], summary: 'no match details waiting' };
  // an API error (daily limit, plan restriction...) must not be repeated every 20 minutes: wait an hour after one
  const recent = await store.recentLogs(25).catch(() => []);
  const bad = recent.find(l => l.kind === 'sync-details' && l.detail && l.detail.errored && now - Date.parse(l.detail.checkedAt || l.at) < 60 * 60000);
  if (bad) return { calls: 0, saved: 0, unavailable: 0, errors: [], summary: 'match details paused for an hour after an API error' };
  let calls = 0, saved = 0, unavailable = 0, lastLeft = null; const errors = [];
  let todo = pending.slice(0, getDetailBatch ? 3 : pending.length), batchNote = '';
  if (getDetailBatch && pending.length > 1) {
    // one request for up to 20 matches (API-Football's `ids`), instead of one request each
    const group = pending.slice(0, 20); todo = [];
    let bj = null;
    try { bj = await getDetailBatch(group.map(p => p.api_fixture_id)); calls++; if (bj && bj.__left != null) lastLeft = bj.__left; } catch (e) { errors.push(`batch: ${String(e && e.message || e).slice(0, 100)}`); }
    const berrs = bj && bj.errors && !Array.isArray(bj.errors) ? Object.values(bj.errors) : [];
    if (!errors.length && !berrs.length && bj && Array.isArray(bj.response) && bj.response.length) {
      const byId = new Map(bj.response.map(fx => [Number(fx && fx.fixture && fx.fixture.id), fx]));
      for (const p of group) {
        const fx = byId.get(Number(p.api_fixture_id)); const data = fx ? compactDetail(fx, new Date(now).toISOString()) : null;
        if (!data) { todo.push(p); continue; }                 // not in the answer: asked on its own below
        await store.saveDetail(p.match_id, data); if (data.unavailable) unavailable++; else saved++;
      }
      todo = todo.slice(0, 3);
    } else if (!errors.length) { todo = group.slice(0, 3); batchNote = berrs.length ? ` (batch refused: ${berrs.join('; ').slice(0, 80)})` : ' (batch answered nothing)'; }
  }
  for (const p of todo) {
    let json;
    try { json = await getDetail(p.api_fixture_id); calls++; if (json && json.__left != null) lastLeft = json.__left; } catch (e) { errors.push(`${p.api_fixture_id}: ${String(e && e.message || e).slice(0, 100)}`); break; }
    const errs = json && json.errors && !Array.isArray(json.errors) ? Object.values(json.errors) : [];
    if (errs.length) { errors.push(`${p.api_fixture_id}: ${errs.join('; ').slice(0, 100)}`); break; }   // stop at the first API error
    const fx = json && json.response && json.response[0];
    const data = fx ? compactDetail(fx, new Date(now).toISOString()) : { v: 1, unavailable: true, fetchedAt: new Date(now).toISOString() };
    if (!data) { errors.push(`${p.api_fixture_id}: unusable answer`); break; }
    await store.saveDetail(p.match_id, data);
    if (data.unavailable) unavailable++; else saved++;
  }
  const summary = `Match details: ${saved} saved, ${unavailable} without data, ${calls} API request(s)` + batchNote + (errors.length ? ' — ' + errors.join(' | ') : '');
  if (calls || errors.length) await store.addLog({ kind: 'sync-details', ok: !errors.length || calls > 0, summary, detail: { saved, unavailable, calls, left: lastLeft, errored: errors.length > 0, checkedAt: new Date(now).toISOString() } });
  return { calls, saved, unavailable, errors, summary, more };
}

/** Compact detail of one API fixture, with the broken accents the API sometimes sends repaired (see lib/fix-text.js). */
export function compactDetail(fx, nowISO) { const d = compactDetailRaw(fx, nowISO); return d ? fixDeep(d) : d; }
