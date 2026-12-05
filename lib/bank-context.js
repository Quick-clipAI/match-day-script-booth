// lib/bank-context.js
// Turns a chat question into a short block of verified facts from the data bank (or nothing).
// Deterministic: no AI is used to decide what to look up, so it costs no model quota.

import { LEAGUES, LEAGUE_KEYS, DOMESTIC_KEYS, norm, SEED_ALIASES, computeTable, coverageOf, fmtDate, seasonLabel, currentSeason } from './bank-core.js';
import { hasCompetitionScreen, competitionCard, intentTab, buildStats } from './competition-view.js';
import { buildTable } from './match-view.js';
import { dossier } from './match-dossier.js';
import { aggregatePlayers, clubLeaders } from './player-season.js';
import { buildPlayerIndex, findPlayers, playerBlock, seasonStatsFor } from './player-facts.js';

const lite = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const SKIP_SINGLE = new Set(['nice', 'lens', 'real', 'city', 'united', 'town', 'club', 'sporting']);   // everyday words, not clubs on their own

const RX = {
  table: /\b(table|standings?|position|points|top (two|three|four|five|six|2|3|4|5|6)|relegat\w*|title race|league leaders?|leaders?|who is top|who s top|who s first|who is first|who is leading|who s leading|ranked)\b/,
  champion: /\b(champions?|title winners?|won the (league|title)|who won|winners?|lifted|crowned|trophy)\b/,
  fixtures: /\b(fixtures?|schedule|next (match|game|fixture|opponent)|plays? next|playing next|upcoming|coming up|when (do|does|will|is|are)|who (do|does|are|will) \w+ play)\b/,
  results: /\b(results?|scores?|score|beat|beaten|lost to|last (match|game|result)|latest (match|game|result)|recent|form|how did|won against|drew)\b/,
  h2h: /\b(head to head|h2h|vs|versus|against)\b/,
  matchday: /\b(today|tonight|tomorrow|this week|this weekend|matchday|biggest|big (game|match|games|matches|ties?)|best (game|match|games|matches)|which (game|match)|matches|games|who plays|who is playing)\b/
};
const LAST_SEASON = /\b(last season|previous season|last year s season|last campaign|previous campaign)\b/;

/** Index of clubs and the spellings people use for them. Rebuilt by the caller at most once a minute. */
export function buildClubIndex(clubRows, aliasRows) {
  const byDisplay = new Map();                 // display -> { display, leagues:Set }
  clubRows.forEach(c => {
    if (!byDisplay.has(c.club)) byDisplay.set(c.club, { display: c.club, leagues: new Map() });
    const e = byDisplay.get(c.club);
    e.leagues.set(c.league, Math.max(e.leagues.get(c.league) || 0, c.last_season));
  });
  const phrases = new Map();                   // normalised phrase -> Set(display)
  const add = (p, d) => { if (!p || p.length < 3) return; if (!phrases.has(p)) phrases.set(p, new Set()); phrases.get(p).add(d); };
  for (const d of byDisplay.keys()) add(norm(d), d);
  (aliasRows || []).forEach(a => { if (byDisplay.has(a.canonical)) add(a.alias, a.canonical); });
  for (const [alias, targets] of Object.entries(SEED_ALIASES)) {
    for (const target of [].concat(targets || []).filter(Boolean)) {   // a seed may name one spelling or a list of them
      const tt = target.split(' ');
      for (const d of byDisplay.keys()) {
        const dt = norm(d).split(' ');
        if (tt.every(t => dt.includes(t))) add(alias, d);
      }
    }
  }
  return { byDisplay, phrases };
}

function findClubs(qn, index) {
  const found = [];
  for (const [phrase, set] of index.phrases) {
    if (!phrase.includes(' ') && SKIP_SINGLE.has(phrase)) continue;
    const needle = ' ' + phrase + ' ';
    let at = qn.indexOf(needle);
    while (at !== -1) { found.push({ phrase, start: at, end: at + needle.length, displays: [...set] }); at = qn.indexOf(needle, at + 1); }
  }
  found.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const taken = [], out = [];
  for (const f of found) {
    if (taken.some(t => f.start < t.end - 1 && f.end - 1 > t.start)) continue;
    taken.push(f);
    out.push(f);
  }
  out.sort((a, b) => a.start - b.start);
  const names = [];
  out.forEach(f => f.displays.forEach(d => { if (!names.includes(d)) names.push(d); }));
  return names;
}

function findLeagues(ql) {
  const out = [];
  for (const k of LEAGUE_KEYS) {
    if (LEAGUES[k].words.some(w => ql.includes(' ' + lite(w) + ' '))) out.push(k);
  }
  // "saudi pro league" also contains "pro league"; "premier league" alone must not pull in the Saudi league
  return out;
}

function seasonsAsked(raw, ql) {
  const out = { explicit: [], bare: [], last: LAST_SEASON.test(ql) };
  const re = /\b((?:19|20)\d{2})\s*[\/\-–]\s*(\d{4}|\d{2})\b/g; let m;
  const used = [];
  while ((m = re.exec(raw))) { out.explicit.push(Number(m[1])); used.push([m.index, re.lastIndex]); }
  const re2 = /\b((?:19|20)\d{2})\b/g;
  while ((m = re2.exec(raw))) { if (!used.some(u => m.index >= u[0] && m.index < u[1])) out.bare.push(Number(m[1])); }
  out.explicit = [...new Set(out.explicit)].slice(0, 2); out.bare = [...new Set(out.bare)].slice(0, 2);
  return out;
}

const pad = (s, n) => String(s).length >= n ? String(s) : String(s) + ' '.repeat(n - String(s).length);
function tableLines(t, cfg, limit) {
  return t.rows.slice(0, limit || 99).map(r => `${r.rank}. ${r.team} — P${r.P} W${r.W} D${r.D} L${r.L} GF${r.GF} GA${r.GA} GD${r.GD >= 0 ? '+' : ''}${r.GD} Pts${r.Pts}`);
}
const scoreStr = m => `${m.home} ${m.hg}-${m.ag} ${m.away}`;
/** "Regular Season - 14" / "Matchday 14" -> "Matchday 14"; other labels (Quarter-finals…) stay as they are. */
export const roundLabel = r => { const x = String(r || '').trim(); const n = /^(?:regular season\s*-\s*|matchday\s*|round\s*)(\d+)$/i.exec(x); return n ? 'Matchday ' + n[1] : x; };
/** True when the match has no confirmed date (postponed, or a date taken from the season schedule with no kick-off). Shown as its matchday instead of a date. */
export const dateUnknown = m => !!m && m.status !== 'finished' && (m.status === 'postponed' || (!m.kickoff && /provisional|date unknown/i.test(String(m.note || ''))));
const when = m => dateUnknown(m) ? (roundLabel(m.round) || 'matchday not known') + ' (date not announced yet)' : fmtDate(m.date) + (m.time ? ' ' + m.time : '');

/** Main entry. store needs: clubIndex(), listAliases(), listMatches(), listFacts(). */

// ---- coaches, squads and season form (added in v1.4.2) ----
const CLUB_STOP = new Set(['fc', 'cf', 'sc', 'ac', 'as', 'bc', 'afc', 'cd', 'ud', 'rc', 'rcd', 'sv', 'vfb', 'tsg', 'fsv', 'sk', 'ssc', 'us', 'acf', 'ogc', 'aj', 'losc', 'club', 'calcio', 'saudi']);
const clubKey = s => norm(s).split(' ').filter(t => t && !CLUB_STOP.has(t)).join(' ');
const sameClub = (a, b) => { const x = clubKey(a), y = clubKey(b); return !!x && x === y; };
const POS_ORDER = ['Goalkeeper', 'Defender', 'Midfielder', 'Forward'];
function squadLine(club, players) {
  const by = {}; players.forEach(p => { const k = POS_ORDER.includes(p.position) ? p.position : 'Other'; (by[k] = by[k] || []).push(p); });
  const fmt = p => p.name + (p.shirt != null ? ' #' + p.shirt : '') + (p.on_loan ? ' (on loan' + (p.loan_from ? ' from ' + p.loan_from : '') + ')' : '');
  return [...POS_ORDER, 'Other'].filter(k => by[k]).map(k => `${k}s: ` + by[k].sort((a, b) => (a.shirt == null ? 999 : a.shirt) - (b.shirt == null ? 999 : b.shirt)).slice(0, 14).map(fmt).join(', ')).join('\n');
}
function resultFor(m, club) {      // 'W' | 'D' | 'L' | null for a finished match involving the club
  if (m.hg == null || m.ag == null) return null;
  const home = norm(m.home) === norm(club); const d = home ? m.hg - m.ag : m.ag - m.hg;
  return d > 0 ? 'W' : d < 0 ? 'L' : 'D';
}

/** The one match worth showing as a card under the answer (stored data only), or [].
 *  Two clubs named: their next meeting this season, else the latest one. One club: next fixture (latest result when
 *  results were asked for), else the latest result. */
function pickCards(clubNames, pool, want, todayISO) {
  const toCard = m => ({ id: m.id, league: m._cfg.key, competition: m._cfg.short, season: m.season, round: m.round || '', date: m.date, time: m.time || '', dateUnknown: dateUnknown(m), status: m.status === 'finished' ? 'finished' : 'scheduled', home: m.home, away: m.away, hg: m.status === 'finished' ? m.hg : null, ag: m.status === 'finished' ? m.ag : null });
  const next = ms => ms.filter(m => m.status === 'scheduled' && m.date >= todayISO).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  const last = ms => ms.filter(m => m.status === 'finished').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  let m = null;
  if (clubNames.length >= 2) {
    const a = clubNames[0], b = clubNames[1];
    const both = (pool.get(a) || []).filter(x => (norm(x.home) === norm(a) && norm(x.away) === norm(b)) || (norm(x.home) === norm(b) && norm(x.away) === norm(a)));
    const lb = last(both), rb = lb && lb.date >= new Date(Date.parse(todayISO + 'T00:00:00Z') - 3 * 864e5).toISOString().slice(0, 10);
    m = (want.results && !want.fixtures) || (rb && !want.fixtures) ? (lb || next(both)) : (next(both) || lb);
  } else if (clubNames.length === 1) {
    const ms = pool.get(clubNames[0]) || [];
    const l = last(ms), recent = l && l.date >= new Date(Date.parse(todayISO + 'T00:00:00Z') - 3 * 864e5).toISOString().slice(0, 10);
    m = (want.results && !want.fixtures) || (recent && !want.fixtures) ? (l || next(ms)) : (next(ms) || l);   // a match finished in the last 3 days is the card, unless the question is about fixtures
  }
  return m ? [toCard(m)] : [];
}


/** Facts of one finished match from the saved details: scorers (with assists), cards, formations and starting players. Never includes a coach name (the API's line-up coach can be out of date). */
export function matchFactsLine(m, d) {
  if (!m || !d || d.unavailable) return null;
  const ev = Array.isArray(d.events) ? d.events : [];
  const team = side => (side === 'home' ? m.home : m.away);
  const min = e => e.m + (e.x ? '+' + e.x : '');
  const goals = ev.filter(e => e.type === 'goal').map(e => `${e.player} (${team(e.side)}, ${min(e)}'${/own/i.test(e.detail || '') ? ', own goal' : /pen/i.test(e.detail || '') ? ', penalty' : ''}${e.other ? ', assist ' + e.other : ''})`);
  const cards = ev.filter(e => e.type === 'card').map(e => `${e.player} (${team(e.side)}, ${min(e)}', ${/red/i.test(e.detail || '') ? 'red' : 'yellow'})`);
  const lu = d.lineups || {};
  const xi = side => (lu[side] && Array.isArray(lu[side].xi) && lu[side].xi.length) ? `${team(side)}${lu[side].formation ? ' (' + lu[side].formation + ')' : ''}: ${lu[side].xi.map(p => p.name).filter(Boolean).join(', ')}` : null;
  const parts = [`${m.home} ${m.hg}-${m.ag} ${m.away} on ${m.date}, from our saved match details (source: ${d.source || 'API-Football'}).`];
  if (goals.length) parts.push('Goals: ' + goals.join('; ') + '.'); else if (ev.length) parts.push('No goals are listed in the saved events.');
  if (cards.length) parts.push('Cards: ' + cards.join('; ') + '.');
  const x = [xi('home'), xi('away')].filter(Boolean); if (x.length) parts.push('Starting players: ' + x.join(' | ') + '.');
  parts.push('Disallowed goals, VAR decisions, possession and match commentary are NOT in this data: take them only from the web search results, and say so.');
  return parts.length > 2 ? parts.join(' ') : null;
}

/** Briefing for the next match day (today, else the next day with fixtures, plus the day after). Stored data only. */
const BRIEF_CACHE = new Map();      // warm-instance cache of finished briefings (90 s)
const hhmm = k => { const t = Date.parse(k); return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(11, 16) + ' UTC'; };
export async function matchdayBriefing(todayISO, store, onlyLeagues) {
  const keys = (onlyLeagues && onlyLeagues.length ? onlyLeagues : LEAGUE_KEYS);
  const ck = todayISO + '|' + keys.join(',');
  const hit = BRIEF_CACHE.get(ck); if (hit && Date.now() - hit.at < 90000) return hit.v;
  const stored = await store.summary(todayISO).catch(() => []);
  const all = [], byLg = new Map(), jobs = [];
  for (const lg of keys) {
    const cfg = LEAGUES[lg], cur = currentSeason(cfg, todayISO);
    for (const sn of [cur, cur - 1, cur - 2].filter(sn => stored.some(x => x.league === lg && x.season === sn)))
      jobs.push(store.listMatches({ league: lg, season: sn }).catch(() => []).then(ms => ({ lg, sn, cur, cfg, ms: ms.map(m => ({ ...m, league: lg, season: sn, _short: cfg.short })) })));
  }
  for (const r of await Promise.all(jobs)) { all.push(...r.ms); if (r.sn === r.cur) byLg.set(r.lg, r.ms); }   // all reads at once, not one after the other
  const upcoming = all.filter(m => m.status === 'scheduled' && m.date >= todayISO && LEAGUES[m.league] && currentSeason(LEAGUES[m.league], todayISO) === m.season);
  if (!upcoming.length) return null;
  const first = upcoming.map(m => m.date).sort()[0];
  const lastDay = new Date(Date.parse(first + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  const day = upcoming.filter(m => m.date <= lastDay);
  const tables = new Map(); for (const [lg, ms] of byLg) { const m0 = ms[0]; if (m0) { try { tables.set(lg, buildTable(ms, m0)); } catch { tables.set(lg, null); } } }
  const domestic = new Map();
  for (const [lg, t] of tables) if (t && LEAGUES[lg].type === 'league') t.rows.forEach(r => domestic.set(r.team, { league: LEAGUES[lg].short, rank: r.rank, P: r.P, Pts: r.Pts }));
  const rankOf = m => { const t = tables.get(m.league); const h = t && t.rows.find(r => norm(r.team) === norm(m.home)), a = t && t.rows.find(r => norm(r.team) === norm(m.away)); return h && a ? h.rank + a.rank : 999; };
  const picked = day.slice().sort((a, b) => rankOf(a) - rankOf(b) || (a.date < b.date ? -1 : 1)).slice(0, 10);
  // match details (ratings) are big: read them only for the last matches of the clubs that are in the briefing, not for whole leagues
  const clubs = new Set(picked.flatMap(m => [norm(m.home), norm(m.away)]));
  const recentIds = [];
  for (const c of clubs) recentIds.push(...all.filter(m => m.status === 'finished' && (norm(m.home) === c || norm(m.away) === c)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8).map(m => m.id));
  let dets = []; try { dets = store.listDetailsByIds ? await store.listDetailsByIds(recentIds) : []; } catch (e) { /* details are optional */ }
  const players = aggregatePlayers(all, dets);
  const docs = picked.map(m => dossier({ match: m, short: LEAGUES[m.league].short, table: tables.get(m.league) || null, domestic, lists: [all], leaders: club => clubLeaders(players, club) }));
  const dateTxt = first === lastDay ? first : `${first} and ${lastDay}`;
  // the complete list of the match day(s): one short line per match, so "today's games" is answered in full, not only the 10 biggest
  const lines = [];
  for (const d of [first, lastDay]) {
    const ms = day.filter(m => m.date === d); if (!ms.length) continue;
    const bl = new Map(); for (const m of ms) { const k = LEAGUES[m.league].short; if (!bl.has(k)) bl.set(k, []); bl.get(k).push(m); }
    lines.push(`ALL ${ms.length} FIXTURES ON ${d}${d === todayISO ? ' (TODAY)' : d === first && first > todayISO ? ' (no fixtures are stored for today; this is the next match day)' : ''}:`);
    for (const [k, l] of bl) lines.push(`  ${k}: ` + l.slice().sort((a, b) => String(a.kickoff || '').localeCompare(String(b.kickoff || ''))).map(m => `${m.home} v ${m.away}${m.kickoff ? ' ' + hhmm(m.kickoff) : ''}`).join('; '));
  }
  const body = `UPCOMING MATCHES (${dateTxt}), ${picked.length} of ${day.length} shown in detail, ordered by combined table position (best-placed clubs first):\n\n` + docs.join('\n\n') + '\n\n' + lines.join('\n');
  const text = `=== VERIFIED DATA BANK (our own stored football results, checked ${todayISO}) ===\n${body}\n` +
    `How to use this block: for "today's games" or "who plays" list EVERY fixture from the ALL FIXTURES list of the right day (kick-off times are UTC; mention that), not only the detailed ones. The detailed briefings are built only from stored results: judge which matches are biggest from the table positions, points gaps, recent form and head-to-head shown, and say why in plain tactical language (who is flying, who is slumping, what is at stake). Do not rank clubs by reputation or history. ` +
    `This data has NO injuries, suspensions, line-ups, transfers or news for these upcoming matches: for those, use web search and only state what a source says, otherwise say it is not confirmed. ` +
    `A competition with no table line here is a knockout tie or has no stored table; do not invent a position.\n=== END DATA BANK ===`;
  const v = { text, labels: ['Next match day briefing'] };
  BRIEF_CACHE.set(ck, { at: Date.now(), v });
  return v;
}

export async function planContext(question, todayISO, store, opts = {}) {
  const raw = String(question || '').slice(0, 600);
  if (raw.trim().length < 3) return { text: '', labels: [], clubs: [], used: [] };
  const ql = ' ' + lite(raw) + ' ';
  const qn = ' ' + norm(raw) + ' ';

  let index = opts.cache && opts.cache.index && Date.now() - opts.cache.at < 60000 ? opts.cache.index : null;
  if (!index) {
    const [clubRows, aliasRows] = await Promise.all([store.clubIndex(), store.listAliases()]);
    index = buildClubIndex(clubRows, aliasRows);
    if (opts.cache) { opts.cache.index = index; opts.cache.at = Date.now(); }
  }

  const leaguesNamed = findLeagues(ql);
  const clubNames = findClubs(qn, index).slice(0, 3);
  const factsAll = await store.listFacts().catch(() => []);
  const facts = factsAll.filter(f => (f.tags || []).some(t => t && ql.includes(' ' + lite(t) + ' '))).slice(0, 4);

  // "which matches are biggest / who plays tonight": a short briefing per match (table, form, head-to-head), not just a fixture list
  if (RX.matchday.test(ql) && !clubNames.length) {
    const md = await matchdayBriefing(todayISO, store, leaguesNamed.length ? leaguesNamed : (opts.focus && LEAGUES[opts.focus] ? [opts.focus] : null));
    if (md) return { text: md.text, labels: md.labels, clubs: [], used: ['matchday'], coaches: [], coachMissing: [], cards: [], competition: null };
  }
  // players named in the question (one stored player per name; the roster is kept for 10 minutes per warm instance)
  let playerHits = [];
  try {
    if (!opts.cache || !opts.cache.players || Date.now() - opts.cache.playersAt > 600000) {
      const idx = buildPlayerIndex(await store.listPlayers({}));
      if (opts.cache) { opts.cache.players = idx; opts.cache.playersAt = Date.now(); } else opts._players = idx;
    }
    playerHits = findPlayers(qn.trim(), (opts.cache && opts.cache.players) || opts._players);
  } catch (e) { playerHits = []; }
  if (!leaguesNamed.length && !clubNames.length && !facts.length && !playerHits.length) return { text: '', labels: [], clubs: [], used: [] };
  // a question about a competition (no club named) gets a competition card that opens on the tab that fits the question
  const compKey = !clubNames.length ? leaguesNamed.find(hasCompetitionScreen) : null;
  const competition = compKey ? competitionCard(compKey, currentSeason(LEAGUES[compKey], todayISO), intentTab(ql)) : null;

  // ---- what kind of question
  const want = {
    table: RX.table.test(ql), champion: RX.champion.test(ql), fixtures: RX.fixtures.test(ql),
    results: RX.results.test(ql), h2h: RX.h2h.test(ql) && clubNames.length >= 2
  };
  const anyIntent = want.table || want.champion || want.fixtures || want.results || want.h2h;
  if (!anyIntent) { if (clubNames.length) want.snapshot = true; else if (leaguesNamed.length) want.table = true; }

  // ---- which leagues
  const clubLeagues = new Set();
  clubNames.forEach(c => { const e = index.byDisplay.get(c); if (e) e.leagues.forEach((_, lg) => clubLeagues.add(lg)); });
  let leagues = leaguesNamed.length ? [...leaguesNamed] : [...clubLeagues];
  if (leaguesNamed.length && clubLeagues.size && (want.snapshot || want.results || want.fixtures || want.h2h)) clubLeagues.forEach(l => { if (!leagues.includes(l)) leagues.push(l); });
  // a club question without a named competition: its domestic league first, European/other competitions for results & fixtures
  if (!leaguesNamed.length && clubNames.length && !(want.results || want.fixtures || want.snapshot || want.h2h)) leagues = leagues.filter(l => LEAGUES[l].type === 'league');
  leagues = leagues.slice(0, 4);

  const blocks = [], labels = [], used = [], quick = [];     // quick: the clean lines for the in-app search box (no instructions to the AI)
  const coaches = [], coachMissing = [], coachCache = new Map(), squadCache = new Map(), cardPool = new Map();
  const cacheM = new Map();
  const load = async (lg, season) => { const k = lg + '|' + season; if (!cacheM.has(k)) cacheM.set(k, await store.listMatches({ league: lg, season })); return cacheM.get(k); };
  const stored = await store.summary(todayISO).catch(() => []);
  const seasonsStored = lg => stored.filter(s => s.league === lg).map(s => s.season).sort((a, b) => b - a);

  for (const lg of leagues) {
    const cfg = LEAGUES[lg];
    const have = seasonsStored(lg);
    const cur = currentSeason(cfg, todayISO);
    const sa = seasonsAsked(raw, ql);
    let seasons = [], note = '';
    if (sa.explicit.length) seasons = sa.explicit;
    else if (sa.last) seasons = [cur - 1];
    else if (sa.bare.length && (want.champion || want.table)) {
      const y = sa.bare[0]; seasons = [y - 1, y].filter(s => s <= cur);
      note = `You wrote ${y}: that can mean the season that ended in ${y} (${seasonLabel(cfg, y - 1)}) or the one that started in it (${seasonLabel(cfg, y)}).`;
    } else seasons = [cur];
    seasons = [...new Set(seasons)].slice(0, 2);

    for (let si = 0; si < seasons.length; si++) {
      const season = seasons[si];
      const label = `${cfg.short} ${seasonLabel(cfg, season)}`;
      if (!have.includes(season)) { blocks.push(`NOT IN DATA BANK: ${label} is not stored. Do not guess it from memory; use web search or say you cannot confirm it.`); used.push(label + ' (missing)'); continue; }
      const ms = await load(lg, season);
      const cov = coverageOf(ms, cfg, todayISO);
      const covLine = cfg.teams
        ? (cov.complete ? `${label}: COMPLETE, all ${cov.expected} matches stored, last result ${fmtDate(cov.lastResult)}.`
          : `${label}: ${cov.finished} of ${cov.expected} matches have a stored result (last result ${cov.lastResult ? fmtDate(cov.lastResult) : 'none yet'}).`
            + (cov.gaps ? ` ${cov.gaps} matches that should already have been played have NO result stored yet (for example ${cov.gapList.slice(0, 2).map(m => `${m.home} v ${m.away} on ${fmtDate(m.date)}`).join('; ')}), so anything below is out of date by those matches.` : ''))
        : `${label}: ${cov.finished} results and ${cov.total - cov.finished} upcoming/other matches stored, last result ${cov.lastResult ? fmtDate(cov.lastResult) : 'none yet'}.` + (cov.gaps ? ` ${cov.gaps} matches already due have no stored result.` : '');
      const parts = [];
      if (note && si === 0) parts.push(note);
      parts.push(covLine);

      if (cfg.type === 'league') {
        const t = computeTable(ms, cfg);
        const fullTable = (want.table || want.snapshot === undefined && false) && si === 0;
        if (want.table && si === 0) {
          parts.push(`Table${cov.complete ? ' (final)' : ` (after ${t.playedMatches} of ${t.expected} matches)`}, computed from the stored results — order: points, then ${cfg.tiebreak === 'h2h' ? 'results between the level clubs, then goal difference, goals scored' : 'goal difference, then goals scored'}${cfg.tiebreakSure ? '' : ' (tie-break order not verified against the official rule)'}:`);
          parts.push(...tableLines(t, cfg));
          labels.push(`${label} table`); used.push(`${label} table`);
        }
        if (want.champion) {
          if (cov.complete) {
            const top = t.rows[0], bottom = t.rows.slice(-3).map(r => `${r.team} (${r.Pts})`).join(', ');
            parts.push(`${label} champions: ${top.team} with ${top.Pts} points. Runners-up: ${t.rows[1].team} (${t.rows[1].Pts}); third: ${t.rows[2].team} (${t.rows[2].Pts}). Bottom three: ${bottom}.${t.tieUndecided ? ' Note: two clubs are level on every tie-break we store; check the order with a search.' : ''}`);
          } else {
            const top = t.rows[0];
            parts.push(`${label} is NOT finished: ${top.team} lead with ${top.Pts} points after ${top.P} matches (${t.playedMatches} of ${t.expected} matches stored). There is no champion yet.`);
          }
          labels.push(`${label} champions`); used.push(`${label} champions`);
        }
        if (want.table || want.champion) { /* club lines below add the club's own row when a club was named */ }
      } else if (want.champion) {
        const fin = ms.filter(m => /\bfinal\b/i.test(m.round || '') && !/semi|quarter|1\/|round of|qualif/i.test(m.round || ''));
        if (fin.length) { parts.push(`${label} final: ${fin.map(m => `${scoreStr(m)}${m.status === 'finished' ? '' : ' (not played yet)'}${m.note ? ' (' + m.note + ')' : ''} on ${fmtDate(m.date)}`).join('; ')}`); labels.push(`${label} final`); used.push(`${label} final`); }
        else parts.push(`No final is stored for ${label}.`);
      }

      if (si === 0 && !want.table && !want.champion && !clubNames.length && (want.fixtures || want.results)) {
        const fin = ms.filter(m => m.status === 'finished').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8);
        const up = ms.filter(m => m.status === 'scheduled' && m.date >= todayISO).slice(0, 8);
        if (want.results && fin.length) { parts.push('Latest stored results: ' + fin.map(m => `${fmtDate(m.date)} ${scoreStr(m)}`).join('; ')); labels.push(`${label} results`); used.push(`${label} results`); }
        if (want.fixtures && up.length) { parts.push('Next fixtures: ' + up.map(m => `${when(m)} ${m.home} v ${m.away}`).join('; ')); labels.push(`${label} fixtures`); used.push(`${label} fixtures`); }
      }
      blocks.push(parts.join('\n'));
    }
  }

  // ---- club views (all leagues the club appears in, for the season in play)
  for (const club of clubNames) {
    const e = index.byDisplay.get(club); if (!e) continue;
    const lgs = [...e.leagues.keys()].filter(l => leagues.includes(l) || LEAGUES[l].type === 'league' || want.results || want.fixtures || want.snapshot);
    const sa = seasonsAsked(raw, ql);
    const lines = [];
    let all = [];
    for (const lg of lgs) {
      const cfg = LEAGUES[lg]; const cur = currentSeason(cfg, todayISO);
      const season = sa.explicit.length ? sa.explicit[0] : (sa.last ? cur - 1 : cur);
      const have = seasonsStored(lg);
      if (!have.includes(season)) { if (sa.explicit.length || sa.last) lines.push(`${cfg.short} ${seasonLabel(cfg, season)} is not stored in the data bank.`); continue; }
      const ms = (await load(lg, season)).filter(m => norm(m.home) === norm(club) || norm(m.away) === norm(club));
      all.push(...ms.map(m => ({ ...m, _cfg: cfg })));
      if (cfg.type === 'league' && (want.snapshot || want.table || want.results)) {
        const t = computeTable(await load(lg, season), cfg);
        const row = t.rows.find(r => norm(r.team) === norm(club));
        if (row) lines.push(`${club} in the ${cfg.short} ${seasonLabel(cfg, season)} table: ${row.rank}${['th', 'st', 'nd', 'rd'][(row.rank % 100 > 10 && row.rank % 100 < 14) ? 0 : Math.min(row.rank % 10, 4) % 4] || 'th'} of ${t.teamCount} — P${row.P} W${row.W} D${row.D} L${row.L} GF${row.GF} GA${row.GA} Pts${row.Pts}${t.complete ? ' (final)' : ` (after ${t.playedMatches} of ${t.expected} matches in the league)`}.`);
      }
    }
    cardPool.set(club, all);
    const fin = all.filter(m => m.status === 'finished').sort((a, b) => (a.date < b.date ? 1 : -1));
    const up = all.filter(m => m.status === 'scheduled' && m.date >= todayISO).sort((a, b) => (a.date < b.date ? -1 : 1));
    const pending = all.filter(m => m.status === 'scheduled' && m.date < todayISO).sort((a, b) => (a.date < b.date ? -1 : 1));
    if ((want.results || want.snapshot) && fin.length) lines.push(`${club} latest results (newest first): ` + fin.slice(0, 5).map(m => `${fmtDate(m.date)} ${scoreStr(m)} (${m._cfg.short})`).join('; '));
    if ((want.fixtures || want.snapshot) && up.length) lines.push(`${club} next fixtures: ` + up.slice(0, 4).map(m => `${when(m)} ${m.home} v ${m.away} (${m._cfg.short})`).join('; '));
    // a match finished in the last 3 days: its saved goals, cards and starting players are given to the AI (so it does not rely on web search alone)
    const recentCut = new Date(Date.parse(todayISO + 'T00:00:00Z') - 3 * 864e5).toISOString().slice(0, 10);
    const justPlayed = fin[0] && fin[0].date >= recentCut ? fin[0] : null;
    if (justPlayed && (want.snapshot || want.results || want.h2h)) {
      try { const dd = await store.getDetail(justPlayed.id); const f = matchFactsLine(justPlayed, dd && dd.data); if (f) { lines.push(`LAST MATCH (${club}): ${f}`); labels.push(`${club} last match details`); } } catch (e) { /* details are optional */ }
    }
    const postponed = all.filter(m => m.status === 'postponed' && LEAGUES[m.league] && currentSeason(LEAGUES[m.league], todayISO) === m.season);
    if (postponed.length && (want.snapshot || want.fixtures)) lines.push(`${club} postponed, no new date announced yet: ` + postponed.slice(0, 4).map(m => `${m.home} v ${m.away} (${roundLabel(m.round) || 'matchday not known'})`).join('; ') + '. Give the matchday, not a date.');
    if (pending.length && (want.results || want.snapshot || want.fixtures || want.table)) lines.push(`Result NOT stored yet for: ` + pending.slice(0, 4).map(m => `${m.home} v ${m.away} (${fmtDate(m.date)})`).join('; ') + '. Do not guess these scores; say they are not in the data bank and check with search.');
    if (want.h2h && clubNames.length >= 2 && club === clubNames[0]) {
      const other = clubNames[1]; const h = [];
      for (const lg of [...e.leagues.keys()]) {
        for (const season of seasonsStored(lg).slice(0, 12)) {
          (await load(lg, season)).forEach(m => { if (m.status === 'finished' && ((norm(m.home) === norm(club) && norm(m.away) === norm(other)) || (norm(m.home) === norm(other) && norm(m.away) === norm(club)))) h.push({ ...m, _cfg: LEAGUES[lg] }); });
        }
      }
      h.sort((a, b) => (a.date < b.date ? 1 : -1));
      if (h.length) {
        let w1 = 0, w2 = 0, d = 0; h.forEach(m => { const cw = (norm(m.home) === norm(club) ? m.hg - m.ag : m.ag - m.hg); if (cw > 0) w1++; else if (cw < 0) w2++; else d++; });
        lines.push(`${club} v ${other} in the stored seasons (${h.length} matches): ${club} ${w1} wins, ${other} ${w2} wins, ${d} draws. Most recent: ` + h.slice(0, 5).map(m => `${fmtDate(m.date)} ${scoreStr(m)} (${m._cfg.short})`).join('; '));
      } else lines.push(`No ${club} v ${other} match is stored.`);
    }
    // ---- current run and season record (from the stored results, all stored competitions together)
    if (fin.length && (want.snapshot || want.results || want.h2h)) {
      const rs = fin.map(m => resultFor(m, club)).filter(Boolean);
      if (rs.length) {
        let w = 0; while (w < rs.length && rs[w] === 'W') w++;
        let u = 0; while (u < rs.length && rs[u] !== 'L') u++;
        const rec = { W: 0, D: 0, L: 0 }; rs.forEach(r => rec[r]++);
        lines.push(`${club} form in the stored matches this season (all competitions): ${rec.W} wins, ${rec.D} draws, ${rec.L} defeats from ${rs.length} matches. Current run: ${w >= 2 ? 'won the last ' + w + ' in a row' : u >= 3 ? 'unbeaten in the last ' + u : 'no winning or unbeaten run of note'}. Only matches stored in the bank are counted.`);
      }
    }
    // ---- league titles in the stored seasons (e.g. back-to-back champions)
    if (want.snapshot || want.h2h || want.champion) {
      for (const lg of lgs) {
        const cfg = LEAGUES[lg]; if (cfg.type !== 'league' || !cfg.teams) continue;
        const cur = currentSeason(cfg, todayISO); const won = [], finishes = [];
        for (const season of seasonsStored(lg).filter(x => x < cur).slice(0, 4)) {
          const msx = await load(lg, season); if (!coverageOf(msx, cfg, todayISO).complete) continue;
          const t = computeTable(msx, cfg); const row = t.rows.find(r => norm(r.team) === norm(club)); if (!row) continue;
          finishes.push(`${seasonLabel(cfg, season)}: ${row.rank}`); if (row.rank === 1) won.push(seasonLabel(cfg, season));
        }
        if (finishes.length) lines.push(`${club} ${cfg.short} finishes in completed stored seasons (newest first): ${finishes.join(', ')}.${won.length ? ` Champions in: ${won.join(', ')}.` : ' Not champions in those seasons.'}`);
      }
    }
    // ---- head coach and squad from the data bank
    {
      const lgKeys = [...e.leagues.keys()]; let coach = null, squad = [], squadSeason = null;
      for (const lg of lgKeys) {
        if (!coachCache.has(lg)) coachCache.set(lg, await store.listCoaches({ league: lg }).catch(() => []));
        const c = coachCache.get(lg).filter(x => sameClub(x.club, club)).sort((a, b) => b.season - a.season)[0];
        if (c && (!coach || c.season > coach.season)) coach = c;
        if (!squadCache.has(lg)) squadCache.set(lg, await store.listPlayers({ league: lg }).catch(() => []));
        const ps = squadCache.get(lg).filter(x => sameClub(x.club, club));
        if (ps.length) { const top = Math.max(...ps.map(x => x.season)); const cand = ps.filter(x => x.season === top && x.club_status !== 'retired'); if (!squadSeason || top > squadSeason) { squad = cand; squadSeason = top; } }
      }
      if (coach) { coaches.push({ club, name: coach.name }); lines.push(`${club} head coach (data bank, as of ${coach.as_of || 'date not given'}): ${coach.name}${coach.nationality ? ' (' + coach.nationality + ')' : ''}. Do not name any other head coach for ${club}.`); labels.push(`${club} head coach`); }
      else { coachMissing.push(club); lines.push(`${club} head coach: NOT IN THE DATA BANK. Do not name a head coach from memory (it may be out of date); check by web search or leave the coach out.`); }
      if (squad.length && (want.snapshot || want.h2h)) {
        lines.push(`${club} registered squad (data bank, season ${squadSeason}/${String(squadSeason + 1).slice(-2)}, ${squad.length} player(s) listed; a list of registered players, not a team sheet, and injuries/transfers after the date are not reflected):\n` + squadLine(club, squad));
        labels.push(`${club} squad`);
      }
    }
    {
      const keep = /table: |latest results \(newest first\)|next fixtures: |head coach \(data bank|form in the stored matches|finishes in completed|postponed, no new date/;
      const items = lines.filter(l => keep.test(l)).map(l => l.replace(/ Do not name any other head coach.*$/, '').replace(/ \(data bank, as of [^)]*\)/, '').replace(/ Only matches stored in the bank are counted\.$/, '').replace(/ Give the matchday, not a date\.$/, ''));
      if (items.length) quick.push({ club, items });
    }
    if (lines.length) { blocks.push(lines.join('\n')); labels.push(`${club} fixtures & results`); used.push(`${club} view`); }
  }

  if (playerHits.length) {
    const pl = [];
    for (const p of playerHits) pl.push(playerBlock(p, todayISO, await seasonStatsFor(store, p, todayISO)));
    pl.push('Nothing else about these players is in the data bank (no height, preferred foot, playing style, transfer fees or career history): do not state those as verified facts; describe style only in general terms and say it is not from our data.');
    blocks.push(pl.join('\n')); playerHits.forEach(p => labels.push(p.name)); used.push('player');
  }
  if (facts.length) {
    blocks.push(facts.map(f => `FACT: ${f.title} — ${f.body}${f.as_of ? ` (as of ${f.as_of}${f.source ? ', ' + f.source : ''})` : ''}`).join('\n'));
    labels.push('Checked facts'); used.push('facts');
  }

  const cards = pickCards(clubNames, cardPool, want, todayISO);
  if (!blocks.length) return { text: '', labels: [], clubs: clubNames, used: [], coaches, coachMissing, cards, competition, quick };
  let body = blocks.join('\n\n');
  if (body.length > 9000) body = body.slice(0, 9000).replace(/\n[^\n]*$/, '') + '\n(…shortened)';
  const text = `=== VERIFIED DATA BANK (our own stored football results, checked ${todayISO}) ===\n${body}\n` +
    `How to use this block: treat these numbers as ground truth for exactly what each part covers. Every part says how complete it is. ` +
    `Where it says results are missing, or a season is not finished or not stored, say that plainly and use web search for the rest; never present an incomplete table as the final or current one. ` +
    `Kick-off times, where shown, are the listed local times. Head coach, squad and form lines come from our own stored data and override your memory. This data has no transfers or news, and goal scorers only where a LAST MATCH line gives them.\n=== END DATA BANK ===`;
  return { text, labels: [...new Set(labels)], clubs: clubNames, used, coaches, coachMissing, cards, competition, quick };
}
