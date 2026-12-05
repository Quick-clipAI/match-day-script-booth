// lib/bank-store.js
// Two interchangeable stores with the same methods:
//   createMemoryStore()  used by tests
//   createSupabaseStore  talks to Supabase's REST interface with the server-only key.
// Only the server (never the browser) touches the bank tables.

import { norm } from './bank-core.js';
import { canonCoachRow, nameMapOf, aliasMapOf } from './coach-canon.js';

const MATCH_COLS = ['id', 'league', 'comp_name', 'season', 'round', 'date', 'time', 'kickoff', 'home', 'away', 'hg', 'ag', 'ht_h', 'ht_a', 'status', 'note', 'source', 'verified', 'conflict'];
export function cleanMatch(m) {
  const o = {};
  MATCH_COLS.forEach(c => { o[c] = m[c] === undefined ? null : m[c]; });
  o.verified = !!o.verified;
  return o;
}

function summarize(rows, todayISO) {
  const g = new Map();
  for (const m of rows) {
    const k = m.league + '|' + m.season;
    if (!g.has(k)) g.set(k, { league: m.league, season: m.season, total: 0, finished: 0, scheduled: 0, gaps: 0, postponed: 0, conflicts: 0, verified: 0, last_result: null, first_date: null, last_date: null });
    const s = g.get(k);
    s.total++;
    if (m.status === 'finished') { s.finished++; if (!s.last_result || m.date > s.last_result) s.last_result = m.date; }
    if (m.status === 'scheduled') { s.scheduled++; if (m.date < todayISO) s.gaps++; }
    if (m.status === 'postponed') s.postponed++;
    if (m.conflict) s.conflicts++;
    if (m.verified) s.verified++;
    if (!s.first_date || m.date < s.first_date) s.first_date = m.date;
    if (!s.last_date || m.date > s.last_date) s.last_date = m.date;
  }
  return [...g.values()].sort((a, b) => a.league.localeCompare(b.league) || b.season - a.season);
}
function clubsOf(rows) {
  const g = new Map();
  for (const m of rows) for (const c of [m.home, m.away]) {
    const k = m.league + '|' + c;
    if (!g.has(k)) g.set(k, { league: m.league, club: c, last_season: m.season, matches: 0 });
    const x = g.get(k); x.matches++; if (m.season > x.last_season) x.last_season = m.season;
  }
  return [...g.values()];
}

// ------------------------------------------------------------------ memory

export function createMemoryStore() {
  const apiSquads = new Map(), notDupes = new Set(), details = new Map(), profiles = new Map(), flags = new Map(), teamIds = new Map(), clubMoves = new Map();
  const matches = new Map(), aliases = new Map(), facts = new Map(), inbox = new Map(), players = new Map(), career = new Map(), coaches = new Map(), spells = new Map(), trophyMap = new Map(), careerMap = new Map(), watchMap = new Map(), coachNames = new Map();
  let logs = [], seq = 1;
  return {
    kind: 'memory',
    async listPlayers(f = {}) { let out = [...players.values()]; if (f.league) out = out.filter(p => p.league === f.league); if (f.season != null) out = out.filter(p => p.season === Number(f.season)); if (f.club) out = out.filter(p => norm(p.club) === norm(f.club)); return out.sort((a,b) => a.club.localeCompare(b.club) || a.name.localeCompare(b.name)); },
    async upsertPlayers(rows) { rows.forEach(p => players.set(p.id, { ...p })); return rows.length; },
    async listCoaches(f = {}) { let out = [...coaches.values()]; if (f.league) out = out.filter(c => c.league === f.league); if (f.season != null) out = out.filter(c => c.season === Number(f.season)); if (f.club) out = out.filter(c => norm(c.club) === norm(f.club)); return out; },
    async lineupCoaches(sinceISO = '') { const out = []; for (const m of matches.values()) { if (m.status !== 'finished' || m.date < sinceISO) continue; const d = details.get(m.id); const lu = d && d.data && d.data.lineups; if (!lu) continue; if (lu.home && lu.home.coach) out.push({ id: m.id, league: m.league, season: m.season, club: m.home, date: m.date, coach: lu.home.coach }); if (lu.away && lu.away.coach) out.push({ id: m.id, league: m.league, season: m.season, club: m.away, date: m.date, coach: lu.away.coach }); } return out; },
    async listCoachNames() { return [...coachNames.values()].map(x => ({ ...x })); },
    async upsertCoachNames(rows) { rows.forEach(r => coachNames.set(r.alias, { alias: r.alias, canonical: r.canonical })); return rows.length; },
    async deleteCoaches(ids) { ids.forEach(i => coaches.delete(i)); return ids.length; },
    async upsertCoaches(rows) { let n = 0; const am = aliasMapOf([...aliases.values()]), nm = nameMapOf([...coachNames.values()]); rows = rows.map(r => canonCoachRow(r, am, nm)); rows.forEach(c => { const old = coaches.get(c.id); if (old && old.locked && c.locked !== true) return; coaches.set(c.id, { ...c }); n++; }); return n; },   // a locked (hand-checked) coach is never changed by the automatic checks
    async listCoachWatch() { return [...watchMap.values()].map(w => ({ ...w })); },
    async upsertCoachWatch(rows) { rows.forEach(r => watchMap.set(r.team_api_id, { ...(watchMap.get(r.team_api_id) || {}), ...r })); return rows.length; },
    async listClubTrophies() { return [...trophyMap.values()]; },
    async listPlayerCareer(ids) { return ids.map(i => careerMap.get(Number(i))).filter(Boolean); },
    async upsertPlayerCareer(rows) { rows.forEach(r => careerMap.set(Number(r.api_id), { ...r })); return rows.length; },
    async upsertClubTrophies(rows) { rows.forEach(r => trophyMap.set(r.id, { ...r })); return rows.length; },
    async listCoachSpells(f = {}) { return [...spells.values()].filter(s => !f.club || s.club === f.club); },
    async upsertCoachSpells(rows) { rows.forEach(r => spells.set(r.id, { ...r })); return rows.length; },

    async deletePlayers(ids) { ids.forEach(id => players.delete(id)); return ids.length; },
    async listCareer() { return [...career.values()].map(r => ({ ...r, data: JSON.parse(JSON.stringify(r.data)) })).sort((a, b) => a.name.localeCompare(b.name)); },
    async upsertCareer(rows) { rows.forEach(r => career.set(r.id, JSON.parse(JSON.stringify(r)))); return rows.length; },
    async deleteCareer(ids) { ids.forEach(id => career.delete(id)); return ids.length; },
    async listMatches(f = {}) {
      let out = [...matches.values()];
      if (f.league) out = out.filter(m => m.league === f.league);
      if (f.season != null) out = out.filter(m => m.season === Number(f.season));
      if (f.club) { const c = norm(f.club); out = out.filter(m => norm(m.home) === c || norm(m.away) === c); }
      if (f.status) out = out.filter(m => m.status === f.status);
      if (f.fromDate) out = out.filter(m => m.date >= f.fromDate);
      if (f.toDate) out = out.filter(m => m.date <= f.toDate);
      out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : a.id < b.id ? -1 : 1));
      return out.slice(0, f.limit || 100000).map(x => ({ ...x }));
    },
    async upsertMatches(rows) { rows.forEach(r => matches.set(r.id, cleanMatch(r))); return rows.length; },
    async deleteMatches(ids) { ids.forEach(i => matches.delete(i)); return ids.length; },
    async getMatch(id) { const m = matches.get(id); return m ? { ...m } : null; },
    async listDetailsLike(prefix) { return [...details.values()].filter(d => d.data && !d.data.unavailable && String(d.match_id).startsWith(prefix)).map(d => ({ match_id: d.match_id, data: JSON.parse(JSON.stringify(d.data)) })); },
    async listDetailsByIds(ids) { const want = new Set(ids); return [...details.values()].filter(d => d.data && !d.data.unavailable && want.has(d.match_id)).map(d => ({ match_id: d.match_id, data: JSON.parse(JSON.stringify(d.data)) })); },
    async getDetail(id) { const d = details.get(id); return d ? { ...d, data: d.data ? JSON.parse(JSON.stringify(d.data)) : null } : null; },
    async saveManualDetail(id, data) { const o = details.get(id); details.set(id, { match_id: id, api_fixture_id: o ? o.api_fixture_id : null, data: JSON.parse(JSON.stringify(data)), fetched_at: new Date().toISOString(), updated_at: new Date().toISOString() }); },
    async addDetailStubs(rows) { rows.forEach(r => { if (!details.has(r.match_id)) details.set(r.match_id, { match_id: r.match_id, api_fixture_id: r.api_fixture_id, data: null, fetched_at: null, updated_at: new Date().toISOString() }); }); return rows.length; },
    async detailIdsSince(sinceISO) { return [...details.values()].filter(d => d.updated_at >= sinceISO).map(d => d.match_id); },
    async detailStatus(sinceISO = '') { return new Map([...details.values()].filter(d => d.updated_at >= sinceISO).map(d => [d.match_id, { usable: !!(d.data && !d.data.unavailable), hasFixtureId: !!d.api_fixture_id }])); },
    async pendingDetails(limit = 3, sinceISO = '', leagues = null) { return [...details.values()].filter(d => !d.data && d.updated_at >= sinceISO && (!leagues || leagues.some(l => String(d.match_id).startsWith(l + '|')))).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)).slice(0, limit).map(d => ({ match_id: d.match_id, api_fixture_id: d.api_fixture_id })); },
    async saveDetail(id, data) { const d = details.get(id); if (d) details.set(id, { ...d, data: JSON.parse(JSON.stringify(data)), fetched_at: new Date().toISOString(), updated_at: new Date().toISOString() }); },
    async upsertProfiles(rows) { rows.forEach(r => profiles.set(r.id, { ...r, updated_at: new Date().toISOString() })); return rows.length; },
    async profileIndex() { return [...profiles.values()].map(x => ({ id: x.id, norm: x.norm, dob: x.dob, mv: x.data && x.data.mv != null ? x.data.mv : null, tr: x.data && x.data.tr ? x.data.tr : [] })); },
    async listProfiles(fl = {}) { let o = [...profiles.values()]; if (fl.norm) o = o.filter(x => x.norm === fl.norm); if (fl.club) o = o.filter(x => x.club === fl.club); return o.map(x => ({ ...x })); },
    async countProfiles() { return profiles.size; },
    async flagsAdd(items) { let n = 0; items.forEach(f => { if (!flags.has(f.key)) { flags.set(f.key, { at: new Date().toISOString(), status: 'open', resolved_at: null, ...f }); n++; } }); return n; },
    async flagsList(status = 'open') { return [...flags.values()].filter(f => !status || f.status === status).map(f => ({ ...f })); },
    async flagsResolve(key, status) { const f = flags.get(key); if (f) { f.status = status; f.resolved_at = new Date().toISOString(); } return !!f; },
    async upsertTeamIds(rows) { rows.forEach(r => { const o = teamIds.get(r.api_team_id); teamIds.set(r.api_team_id, { ...(o || {}), ...r, club: r.club || (o && o.club) || null, updated_at: new Date().toISOString() }); }); return rows.length; },
    async listTeamIds() { return [...teamIds.values()].map(x => ({ ...x })); },
    async saveApiSquad(row) { apiSquads.set(row.api_team_id, { ...row, fetched_at: row.fetched_at || new Date().toISOString() }); },
    async listApiSquads(withPlayers = true) { return [...apiSquads.values()].map(x => (withPlayers ? { ...x } : { ...x, players: undefined })); },
    async saveClubTransfers(row) { clubMoves.set(row.api_team_id, { ...row, fetched_at: row.fetched_at || new Date().toISOString() }); },
    async listClubTransfers(withMoves = true) { return [...clubMoves.values()].map(x => (withMoves ? { ...x } : { ...x, moves: undefined })); },
    async summary(todayISO) { return summarize([...matches.values()], todayISO); },
    async clubIndex() { return clubsOf([...matches.values()]); },
    async listAliases() { return [...aliases.values()]; },
    async upsertAliases(rows) { rows.forEach(r => aliases.set(r.alias, { alias: r.alias, canonical: r.canonical })); },
    async listNotDupes(league) { return [...notDupes].filter(k => k.startsWith(league + '|')).map(k => { const [l, a, b] = k.split('|'); return { league: l, a, b }; }); },
    async addNotDupe(league, a, b) { notDupes.add(league + '|' + a + '|' + b); },
    async listFacts() { return [...facts.values()]; },
    async upsertFact(f) { const id = f.id || seq++; facts.set(id, { ...f, id }); return id; },
    async deleteFact(id) { facts.delete(id); },
    async saveStriker(r) { (this._st = this._st || []).push({ id: (this._st.length || 0) + 1, created_at: new Date().toISOString(), ...r }); },
    async strikerGames() { return (this._st || []).filter(r => r.tool === 'get_game' && r.ok && r.data).map(r => r.data); },
    async strikerEvents() { return (this._st || []).filter(r => r.tool === 'get_events' && r.ok && r.data).map(r => ({ game_id: r.game_id, events: (r.data.data || r.data).events || [] })); },
    async strikerRowFor(tool, ourId) { const r = (this._st || []).filter(x => x.tool === tool && x.ok && x.data && x.data.ourId === ourId).pop(); return r ? r.data : null; },
    async strikerDoneIds(tool) { return (this._st || []).filter(r => r.tool === tool && r.ok && r.game_id).map(r => r.game_id); },
    async strikerRows(tool) { return (this._st || []).filter(r => r.tool === tool && r.ok && r.data).map(r => r.data); },
    async strikerMeta(tool) { return (this._st || []).filter(r => r.tool === tool).map(r => ({ game_id: r.game_id, ok: r.ok, created_at: r.created_at, credits_left: r.credits_left ?? null, credits_used: r.credits_used ?? null, ourId: r.data && r.data.ourId || null, failed: r.data && r.data.failed ? 'true' : null })); },
    async strikerCountSince(tool, sinceISO) { return (this._st || []).filter(r => r.tool === tool && r.created_at >= sinceISO).length; },
    async strikerLatestList() { const l = (this._st || []).filter(r => r.tool === 'list_games' && r.ok); return l.length ? l[l.length - 1].data : null; },
    async addLog(e) { logs.unshift({ id: seq++, at: new Date().toISOString(), ...e }); logs = logs.slice(0, 200); },
    async recentLogs(n = 30) { return logs.slice(0, n); },
    async pruneLogs(days = 90) { const cut = Date.now() - days * 864e5; const before = logs.length; logs = logs.filter(l => new Date(l.at).getTime() >= cut); return before - logs.length; },
    async inboxList() { return [...inbox.values()].filter(x => !x.resolved); },
    async inboxAdd(items) { items.forEach(i => { if (!inbox.has(i.key)) inbox.set(i.key, { id: seq++, at: new Date().toISOString(), resolved: false, ...i }); }); },
    async inboxResolve(keys) { keys.forEach(k => { const x = inbox.get(k); if (x) x.resolved = true; }); }
  };
}

// ------------------------------------------------------------------ supabase

/** url: https://xxxx.supabase.co   key: the server-only secret key (never the public anon key). */
export function createSupabaseStore({ url, key, fetchImpl }) {
  const f = fetchImpl || fetch;
  const base = String(url || '').replace(/\/+$/, '') + '/rest/v1';
  const jwt = /^eyJ/.test(key || '');
  const headers = (extra) => ({ apikey: key, ...(jwt ? { Authorization: 'Bearer ' + key } : {}), 'Content-Type': 'application/json', ...extra });
  const enc = encodeURIComponent;

  async function req(method, path, { body, prefer, range } = {}) {
    const h = headers({ ...(prefer ? { Prefer: prefer } : {}), ...(range ? { Range: range, 'Range-Unit': 'items' } : {}) });
    let res, text;
    for (let attempt = 0; ; attempt++) {
      res = await f(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      text = await res.text();
      // Supabase sometimes answers 401 "JWT issued at future" for a moment (clock skew between its servers).
      // A 401 means nothing ran, so retrying is safe. Server errors (5xx) are retried for reads only.
      const transient = (res.status === 401 && /issued at future|clock/i.test(text)) || (res.status >= 500 && method === 'GET');
      if (!transient || attempt >= 2) break;
      await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
    }
    let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const msg = (data && (data.message || data.hint || data.error)) || text.slice(0, 200) || ('HTTP ' + res.status);
      const err = new Error('Supabase ' + res.status + ': ' + msg);
      err.status = res.status; err.detail = data;
      throw err;
    }
    return data;
  }
  async function getAll(path) {            // pages of 1000 rows
    const out = [];
    for (let from = 0; from < 100000; from += 1000) {
      const page = await req('GET', path, { range: `${from}-${from + 999}` });
      if (!Array.isArray(page)) break;
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  }
  const chunks = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

  return {
    kind: 'supabase',
    async listMatches(fl = {}) {
      const q = [];
      if (fl.league) q.push('league=eq.' + enc(fl.league));
      if (fl.season != null) q.push('season=eq.' + Number(fl.season));
      if (fl.status) q.push('status=eq.' + enc(fl.status));
      if (fl.fromDate) q.push('date=gte.' + enc(fl.fromDate));
      if (fl.toDate) q.push('date=lte.' + enc(fl.toDate));
      if (fl.club) { const c = String(fl.club).replace(/[(),"]/g, ' '); q.push('or=(' + enc(`home.eq."${c}",away.eq."${c}"`) + ')'); }
      q.push('order=date.asc,time.asc.nullsfirst,id.asc');
      const rows = await getAll('/bank_matches?select=*&' + q.join('&'));
      return fl.limit ? rows.slice(0, fl.limit) : rows;
    },
    async upsertMatches(rows) {
      for (const part of chunks(rows.map(cleanMatch), 400)) {
        await req('POST', '/bank_matches?on_conflict=id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      }
      return rows.length;
    },
    async deleteMatches(ids) {
      for (const part of chunks(ids, 50)) await req('DELETE', '/bank_matches?id=in.(' + part.map(i => enc('"' + i.replace(/"/g, '') + '"')).join(',') + ')', { prefer: 'return=minimal' });
      return ids.length;
    },
    async getMatch(id) { const r = await req('GET', '/bank_matches?select=*&limit=1&id=eq.' + enc(id)); return Array.isArray(r) && r[0] ? r[0] : null; },
    async listDetailsLike(prefix) { const r = await req('GET', '/bank_match_details?select=match_id,data&data=not.is.null&limit=2000&match_id=like.' + enc(prefix.replace(/[%*]/g, '') + '*')); return Array.isArray(r) ? r.filter(x => x.data && !x.data.unavailable) : []; },
    // the details of a few named matches (read in parallel, 40 ids a request): the briefing needs only the last games of a handful of clubs
    async listDetailsByIds(ids) { const out = []; const list = [...new Set(ids)]; const res = await Promise.all(chunks(list, 40).map(part => req('GET', '/bank_match_details?select=match_id,data&data=not.is.null&match_id=in.(' + part.map(i => enc('"' + String(i).replace(/"/g, '') + '"')).join(',') + ')').catch(() => []))); for (const r of res) if (Array.isArray(r)) out.push(...r.filter(x => x.data && !x.data.unavailable)); return out; },
    async getDetail(id) { const r = await req('GET', '/bank_match_details?select=*&limit=1&match_id=eq.' + enc(id)); return Array.isArray(r) && r[0] ? r[0] : null; },
    async saveManualDetail(id, data) { await req('POST', '/bank_match_details?on_conflict=match_id', { body: [{ match_id: id, data, fetched_at: new Date().toISOString(), updated_at: new Date().toISOString() }], prefer: 'resolution=merge-duplicates,return=minimal' }); },
    async addDetailStubs(rows) { if (rows.length) await req('POST', '/bank_match_details?on_conflict=match_id', { body: rows.map(r => ({ match_id: r.match_id, api_fixture_id: r.api_fixture_id })), prefer: 'resolution=ignore-duplicates,return=minimal' }); return rows.length; },
    async detailIdsSince(sinceISO) { return (await getAll('/bank_match_details?select=match_id&updated_at=gte.' + enc(sinceISO))).map(r => r.match_id); },
    // which matches have usable details (any source), without downloading the details themselves: only two small JSON fields are read
    async detailStatus(sinceISO = '') { const r = await getAll('/bank_match_details?select=match_id,api_fixture_id,v:data->>v,un:data->>unavailable&order=match_id.asc' + (sinceISO ? '&updated_at=gte.' + enc(sinceISO) : '')); return new Map(r.map(x => [x.match_id, { usable: x.v != null && x.un == null, hasFixtureId: x.api_fixture_id != null }])); },
    async pendingDetails(limit = 3, sinceISO = '', leagues = null) { const lg = leagues && leagues.length ? '&or=(' + enc(leagues.map(l => 'match_id.like.' + l.replace(/[^A-Z0-9]/g, '') + '|*').join(',')) + ')' : ''; const r = await req('GET', '/bank_match_details?select=match_id,api_fixture_id&data=is.null' + lg + '&order=updated_at.desc&limit=' + Number(limit) + (sinceISO ? '&updated_at=gte.' + enc(sinceISO) : '')); return Array.isArray(r) ? r : []; },
    async saveDetail(id, data) { await req('PATCH', '/bank_match_details?match_id=eq.' + enc(id), { body: { data, fetched_at: new Date().toISOString(), updated_at: new Date().toISOString() }, prefer: 'return=minimal' }); },
    async summary() { return (await getAll('/bank_summary?select=*&order=league.asc,season.desc')); },
    async clubIndex() { return (await getAll('/bank_clubs?select=*')); },
    async listAliases() { return (await getAll('/bank_aliases?select=*')); },
    async upsertAliases(rows) { if (rows.length) await req('POST', '/bank_aliases?on_conflict=alias', { body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }); },
    async listFacts() { return (await getAll('/bank_facts?select=*&order=id.asc')); },
    async upsertFact(fact) {
      const body = { title: fact.title, body: fact.body, tags: fact.tags || [], as_of: fact.as_of || null, source: fact.source || null };
      if (fact.id) { await req('PATCH', '/bank_facts?id=eq.' + Number(fact.id), { body: { ...body, updated_at: new Date().toISOString() }, prefer: 'return=minimal' }); return fact.id; }
      const r = await req('POST', '/bank_facts', { body, prefer: 'return=representation' });
      return r && r[0] && r[0].id;
    },
    async deleteFact(id) { await req('DELETE', '/bank_facts?id=eq.' + Number(id), { prefer: 'return=minimal' }); },
    async saveStriker(r) { await req('POST', '/striker_results', { body: { tool: r.tool, args: r.args || null, game_id: r.game_id || null, ok: !!r.ok, http_status: r.http_status ?? null, credits_used: r.credits_used ?? null, credits_left: r.credits_left ?? null, data: r.data ?? null }, prefer: 'return=minimal' }); },
    async strikerGames() { const rows = await getAll('/striker_results?select=data&ok=is.true&tool=eq.get_game&order=id.asc'); return rows.map(r => r.data).filter(Boolean); },
    async strikerEvents() { const rows = await getAll('/striker_results?select=game_id,data&ok=is.true&tool=eq.get_events&order=id.asc'); return rows.map(r => ({ game_id: r.game_id, events: ((r.data && r.data.data) || r.data || {}).events || [] })); },
    async strikerRowFor(tool, ourId) { const r = await req('GET', '/striker_results?select=data&ok=is.true&tool=eq.' + enc(tool) + '&data->>ourId=eq.' + enc(ourId) + '&order=id.desc&limit=1'); return Array.isArray(r) && r[0] ? r[0].data : null; },
    async strikerDoneIds(tool) { return (await getAll('/striker_results?select=game_id&ok=is.true&game_id=not.is.null&tool=eq.' + enc(tool))).map(x => x.game_id); },
    async strikerRows(tool) { const rows = await getAll('/striker_results?select=data&ok=is.true&tool=eq.' + enc(tool) + '&order=id.asc'); return rows.map(r => r.data).filter(Boolean); },
    async strikerMeta(tool) { return await getAll('/striker_results?select=game_id,ok,created_at,credits_left,credits_used,ourId:data->>ourId,failed:data->>failed&tool=eq.' + enc(tool) + '&order=id.asc'); },
    async strikerCountSince(tool, sinceISO) { const r = await getAll('/striker_results?select=id&tool=eq.' + enc(tool) + '&created_at=gte.' + enc(sinceISO)); return r.length; },
    async strikerLatestList() { const r = await req('GET', '/striker_results?select=data&ok=is.true&tool=eq.list_games&order=id.desc&limit=1'); return Array.isArray(r) && r[0] ? r[0].data : null; },
    async addLog(e) { await req('POST', '/bank_log', { body: { kind: e.kind, ok: e.ok !== false, summary: String(e.summary || '').slice(0, 500), detail: e.detail || null }, prefer: 'return=minimal' }); },
    async recentLogs(n = 30) { return await req('GET', '/bank_log?select=*&order=id.desc&limit=' + Number(n)); },
    async pruneLogs(days = 90) { const cut = new Date(Date.now() - days * 864e5).toISOString(); await req('DELETE', '/bank_log?at=lt.' + enc(cut), { prefer: 'return=minimal' }); return 0; },
    async listPlayers(fl = {}) {
      const q = [];
      if (fl.league) q.push('league=eq.' + enc(fl.league));
      if (fl.season != null) q.push('season=eq.' + Number(fl.season));
      if (fl.club) q.push('club=eq.' + enc(String(fl.club)));
      q.push('order=club.asc,name.asc');
      return await getAll('/bank_players?select=*&' + q.join('&'));
    },
    async upsertPlayers(rows) {
      for (const part of chunks(rows, 400)) await req('POST', '/bank_players?on_conflict=id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async listCoaches(fl = {}) {
      const q = [];
      if (fl.league) q.push('league=eq.' + enc(fl.league));
      if (fl.season != null) q.push('season=eq.' + Number(fl.season));
      if (fl.club) q.push('club=eq.' + enc(String(fl.club)));
      q.push('order=club.asc');
      return await getAll('/bank_coaches?select=*&' + q.join('&'));
    },
    async upsertClubTrophies(rows) {
      for (const part of chunks(rows, 200)) await req('POST', '/bank_club_trophies?on_conflict=id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async listPlayerCareer(ids) { const l = ids.map(Number).filter(Boolean); if (!l.length) return []; return await getAll('/bank_player_career?select=*&api_id=in.(' + l.join(',') + ')'); },
    async upsertPlayerCareer(rows) { await req('POST', '/bank_player_career?on_conflict=api_id', { body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }); return rows.length; },
    async listCoachWatch() { return await getAll('/bank_coach_watch?select=*&order=since.asc'); },
    async upsertCoachWatch(rows) {
      // a row without `club` is a partial update: an upsert would fail the not-null check before it reaches the conflict, so those are PATCHed
      const full = rows.filter(r => r.club != null);
      for (const part of chunks(full, 100)) await req('POST', '/bank_coach_watch?on_conflict=team_api_id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      for (const r of rows.filter(r => r.club == null)) { const { team_api_id, ...rest } = r; await req('PATCH', '/bank_coach_watch?team_api_id=eq.' + Number(team_api_id), { body: rest, prefer: 'return=minimal' }); }
      return rows.length;
    },
    async listClubTrophies() { return await getAll('/bank_club_trophies?select=competition,season,club&order=season.asc'); },
    async listCoachSpells(fl = {}) {
      const q = ['order=ended_on.desc.nullsfirst']; if (fl.club) q.unshift('club=eq.' + enc(String(fl.club)));
      return await getAll('/bank_coach_spells?select=*&' + q.join('&'));
    },
    async upsertCoachSpells(rows) {
      // PostgREST refuses a batch whose rows do not all have the same keys ("All object keys must match"), so rows are posted in groups with the same keys
      const groups = new Map(); for (const r of rows) { const k = Object.keys(r).sort().join(','); (groups.get(k) || groups.set(k, []).get(k)).push(r); }
      for (const g of groups.values()) for (const part of chunks(g, 200)) await req('POST', '/bank_coach_spells?on_conflict=id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async lineupCoaches(sinceISO = '') {   // coach named in each saved line-up (finished matches since the date)
      const ms = await getAll('/bank_matches?select=id,league,season,home,away,date&status=eq.finished' + (sinceISO ? '&date=gte.' + enc(sinceISO) : ''));
      const byId = new Map(ms.map(m => [m.id, m]));
      const ds = await getAll('/bank_match_details?select=match_id,hc:data->lineups->home->>coach,ac:data->lineups->away->>coach&order=match_id.asc');
      const out = [];
      for (const d of ds) { const m = byId.get(d.match_id); if (!m) continue; if (d.hc) out.push({ id: m.id, league: m.league, season: m.season, club: m.home, date: m.date, coach: d.hc }); if (d.ac) out.push({ id: m.id, league: m.league, season: m.season, club: m.away, date: m.date, coach: d.ac }); }
      return out;
    },
    async listCoachNames() { return await getAll('/bank_coach_names?select=*').catch(() => []); },
    async upsertCoachNames(rows) { if (rows.length) await req('POST', '/bank_coach_names?on_conflict=alias', { body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }); return rows.length; },
    async deleteCoaches(ids) {
      for (const part of chunks(ids, 50)) await req('DELETE', '/bank_coaches?id=in.(' + part.map(i => enc('"' + i.replace(/"/g, '') + '"')).join(',') + ')', { prefer: 'return=minimal' });
      return ids.length;
    },
    async upsertCoaches(rows) {
      // every coach row is written under the canonical club and coach spelling (aliases), so a second spelling can never make a second row
      const [al, cn] = await Promise.all([getAll('/bank_aliases?select=*').catch(() => []), getAll('/bank_coach_names?select=*').catch(() => [])]);
      const am = aliasMapOf(al), nm = nameMapOf(cn);
      rows = [...new Map(rows.map(r => canonCoachRow(r, am, nm)).map(r => [r.id, r])).values()];
      // a locked (hand-checked) coach is never changed by the automatic checks; only a row that says locked:true itself may replace it
      const lockedIds = new Set((await getAll('/bank_coaches?select=id&locked=eq.true').catch(() => [])).map(r => r.id));
      if (lockedIds.size) rows = rows.filter(r => !lockedIds.has(r.id) || r.locked === true);
      for (const part of chunks(rows, 400)) await req('POST', '/bank_coaches?on_conflict=id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async deletePlayers(ids) {
      for (const part of chunks(ids, 50)) await req('DELETE', '/bank_players?id=in.(' + part.map(i => enc('"' + i.replace(/"/g, '') + '"')).join(',') + ')', { prefer: 'return=minimal' });
      return ids.length;
    },
    async listCareer() { return await getAll('/bank_career?select=*&order=name.asc'); },
    async upsertCareer(rows) {
      for (const part of chunks(rows, 100)) await req('POST', '/bank_career?on_conflict=id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async deleteCareer(ids) {
      for (const part of chunks(ids, 50)) await req('DELETE', '/bank_career?id=in.(' + part.map(i => enc('"' + i.replace(/"/g, '') + '"')).join(',') + ')', { prefer: 'return=minimal' });
      return ids.length;
    },
    async upsertProfiles(rows) {
      for (const part of chunks(rows, 150)) await req('POST', '/bank_player_profiles?on_conflict=id', { body: part.map(r => ({ ...r, updated_at: new Date().toISOString() })), prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async listProfiles(fl = {}) {
      const q = [];
      if (fl.norm) q.push('norm=eq.' + enc(fl.norm));
      if (fl.club) q.push('club=eq.' + enc(fl.club));
      q.push('order=name.asc');
      return await getAll('/bank_player_profiles?select=*&' + q.join('&'));
    },
    // light version of the profiles (no season stats): enough to match players and see whether transfers / market value exist
    async profileIndex() { return (await getAll('/bank_player_profiles?select=id,norm,dob,mv:data->>mv,tr:data->tr&order=id.asc')).map(x => ({ ...x, mv: x.mv == null ? null : Number(x.mv) })); },
    async countProfiles() { return (await getAll('/bank_player_profiles?select=id')).length; },
    async flagsAdd(items) {
      if (!items.length) return 0;
      const have = new Set((await getAll('/bank_player_flags?select=key')).map(x => x.key));
      const fresh = items.filter(i => !have.has(i.key));
      for (const part of chunks(fresh, 200)) await req('POST', '/bank_player_flags?on_conflict=key', { body: part, prefer: 'resolution=ignore-duplicates,return=minimal' });
      return fresh.length;
    },
    async listNotDupes(league) { return await getAll('/bank_not_dupes?select=league,a,b&league=eq.' + enc(league)); },
    async addNotDupe(league, a, b) { await req('POST', '/bank_not_dupes?on_conflict=league,a,b', { body: [{ league, a, b }], prefer: 'resolution=ignore-duplicates,return=minimal' }); },
    async flagsList(status = 'open') { return await getAll('/bank_player_flags?select=*' + (status ? '&status=eq.' + enc(status) : '') + '&order=at.desc'); },
    async flagsResolve(key, status) { await req('PATCH', '/bank_player_flags?key=eq.' + enc(key), { body: { status, resolved_at: new Date().toISOString() }, prefer: 'return=minimal' }); return true; },
    async upsertTeamIds(rows) {
      if (!rows.length) return 0;
      const have = new Map((await getAll('/bank_team_ids?select=api_team_id,club')).map(x => [x.api_team_id, x.club]));
      const body = rows.map(r => ({ api_team_id: r.api_team_id, league: r.league || null, club: r.club || have.get(r.api_team_id) || null, api_name: r.api_name || null, source: r.source || null, updated_at: new Date().toISOString() }));
      for (const part of chunks(body, 200)) await req('POST', '/bank_team_ids?on_conflict=api_team_id', { body: part, prefer: 'resolution=merge-duplicates,return=minimal' });
      return rows.length;
    },
    async listTeamIds() { return await getAll('/bank_team_ids?select=*&order=api_team_id.asc'); },
    async saveApiSquad(row) { await req('POST', '/bank_api_squads?on_conflict=api_team_id', { body: [{ api_team_id: row.api_team_id, league: row.league, club: row.club, fetched_at: row.fetched_at || new Date().toISOString(), players: row.players || [], applied: !!row.applied }], prefer: 'resolution=merge-duplicates,return=minimal' }); },
    async listApiSquads(withPlayers = true) { return await getAll('/bank_api_squads?select=' + (withPlayers ? '*' : 'api_team_id,league,club,fetched_at,applied') + '&order=api_team_id.asc'); },
    async saveClubTransfers(row) { await req('POST', '/bank_club_transfers?on_conflict=api_team_id', { body: [{ api_team_id: row.api_team_id, league: row.league || null, club: row.club || null, fetched_at: row.fetched_at || new Date().toISOString(), moves: row.moves || [] }], prefer: 'resolution=merge-duplicates,return=minimal' }); },
    async listClubTransfers(withMoves = true) { return await getAll('/bank_club_transfers?select=' + (withMoves ? '*' : 'api_team_id,league,club,fetched_at') + '&order=api_team_id.asc'); },
    async inboxList() { return (await getAll('/bank_inbox?select=*&resolved=eq.false&order=id.asc')); },
    async inboxAdd(items) {
      if (!items.length) return;
      await req('POST', '/bank_inbox?on_conflict=key', { body: items.map(i => ({ key: i.key, league: i.league, season: i.season, team: i.team, row: i.row, reason: i.reason, resolved: false })), prefer: 'resolution=ignore-duplicates,return=minimal' });
    },
    async inboxResolve(keys) {
      for (const part of chunks(keys, 50)) await req('PATCH', '/bank_inbox?key=in.(' + part.map(k => enc('"' + k.replace(/"/g, '') + '"')).join(',') + ')', { body: { resolved: true }, prefer: 'return=minimal' });
    }
  };
}

let sharedMemory = null;
export function storeFromEnv(env = process.env) {
  if (env.BANK_STORE === 'memory') return { store: sharedMemory || (sharedMemory = createMemoryStore()) };   // tests only
  const url = (env.SUPABASE_URL || '').trim();
  const key = (env.SUPABASE_SERVICE_KEY || '').trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!url || !key) return { error: 'The server is missing ' + [!url && 'SUPABASE_URL', !key && 'SUPABASE_SERVICE_KEY'].filter(Boolean).join(' and ') + '. Add it in Vercel → Settings → Environment Variables, then redeploy.' };
  return { store: createSupabaseStore({ url, key }) };
}
