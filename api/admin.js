// POST /api/admin   header: x-admin-key = ADMIN_KEY   body: { action, ... }
// Everything the admin page does goes through here. Nothing is public: no key, no access.
import { clearPause } from '../lib/api-breaker.js';
import { coverageWatch } from '../lib/coverage-watch.js';
import { computeCoachFlags, computeCoachVariants, compareCoachList, sameCoach, variantCoach } from '../lib/coach-flags.js';
import { healPreview, healApply } from '../lib/heal-names.js';
import { nameMapOf, fullestName, canonName } from '../lib/coach-canon.js';
import { personNorm } from '../lib/bank-profiles.js';
import { missingReport } from '../lib/missing-report.js';
import { storeFromEnv } from '../lib/bank-store.js';
import { checkAdminKey } from '../lib/guard.js';
import { LEAGUES, LEAGUE_KEYS, guessedDate, norm, makeRow, matchId, isIsoDate, currentSeason, coverageOf, computeTable } from '../lib/bank-core.js';
import { applyRows, importText, syncOpenfootball, mergeTeams, resolveInbox } from '../lib/bank-sync.js';
import { runSync, safeEq } from '../lib/sync-run.js';
import { strikerSaved, strikerBulk } from '../lib/striker.js';
import { importStriker } from '../lib/striker-import.js';
import { spellId, noteCoachChange } from '../lib/coach-history.js';
import { parseCsv, importOpenMatchday } from '../lib/openmatchday-import.js';
import { backfillIds, backfillByDates } from '../lib/backfill-ids.js';
import { detailLeagues } from '../lib/match-detail.js';
import { highlightlyProbe, openLigaProbe, footballDataProbe } from '../lib/probes.js';
import { fdRefresh, FD_CODES, fdLatest } from '../lib/fd-scorers.js';
import { fdSquadsFill, SQUAD_LEAGUES } from '../lib/fd-squads.js';
import { importOpenLiga, OPENLIGA_URL } from '../lib/openliga-import.js';
import { hlList, hlFetch, hlRefetchLineups, HL_LEAGUES } from '../lib/highlightly.js';
import { hlStatus } from '../lib/highlightly-status.js';
import { detailGetter, fixturesGetter, seasonFixturesGetter, fetchText, teamsGetter, transfersGetter, squadGetter, coachGetter, searchTeamsGetter, statusGetter, quotaOf, injuriesGetter } from '../lib/apisports.js';
import { clubSuspects, pairKey } from '../lib/club-suspects.js';
import { normalizeDetail, DETAIL_PROMPT } from '../lib/manual-detail.js';
import { checkDetail } from '../lib/detail-check.js';
import { fetchOneDetail } from '../lib/fetch-one.js';
import { inWindow, absentRows, saveAbsent } from '../lib/absentees.js';
import { notifyUser } from '../lib/push.js';
import { notifyAdminApp, saveAdminSub, removeAdminSub, countAdminSubs, pushConfigured, saveAdminToken, removeAdminToken, countAdminTokens, fcmConfigured } from '../lib/admin-push.js';
import { findMatch } from '../lib/match-view.js';
import { linkClubs, readExtraLists } from '../lib/link-clubs.js';
import { syncSquads, squadStatus, squadPicker, syncSquadClubs } from '../lib/sync-squads.js';
import { syncTransfers, transferStatus } from '../lib/sync-transfers.js';
import { normalizeSquad, staleVariants } from '../lib/bank-squad.js';
import { normalizeProfiles, computeFlags, yearOf, strictSameClub } from '../lib/bank-profiles.js';
import { normalizeProfile, mergeProfile, findStored, careerId, describe as describeCareer } from '../lib/bank-career.js';

const today = () => new Date().toISOString().slice(0, 10);
const fail = (res, code, msg) => res.status(code).json({ error: msg });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return fail(res, 405, 'POST only');

  const gate = await checkAdminKey(req, process.env);
  if (!gate.ok) { if (gate.retryAfter) res.setHeader('Retry-After', String(gate.retryAfter)); return res.status(gate.status).json({ error: gate.error, retryAfter: gate.retryAfter || 0 }); }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { return fail(res, 400, 'Body is not JSON'); } }
  body = body || {};
  const action = String(body.action || '');

  if (action === 'ping') {
    return res.status(200).json({
      ok: true,
      env: { SUPABASE_URL: !!process.env.SUPABASE_URL, SUPABASE_SERVICE_KEY: !!process.env.SUPABASE_SERVICE_KEY, API_SPORTS_KEY: !!process.env.API_SPORTS_KEY, CRON_SECRET: !!process.env.CRON_SECRET, GEMINI_API_KEY: !!(process.env.GEMINI_API_KEY || process.env.GEMINI_KEY), GROQ_API_KEY: !!process.env.GROQ_API_KEY }
    });
  }

  const { store, error } = storeFromEnv();
  if (error) return fail(res, 500, error);
  const t = String(body.today || '');
  const now = isIsoDate(t) ? t : today();

  try {
    switch (action) {
      case 'overview': {
        const [summary, logs, inbox] = await Promise.all([store.summary(now), store.recentLogs(15), store.inboxList()]);
        const lastSync = (await store.recentLogs(60)).find(l => l.kind === 'sync-api');
        let watch = null; try { watch = await coverageWatch(store); } catch (e) { watch = { error: String(e && e.message || e).slice(0, 120) }; }
        return res.status(200).json({ today: now, summary, logs, inboxCount: inbox.length, lastSync: lastSync || null, watch, leagues: LEAGUE_KEYS.map(k => ({ key: k, name: LEAGUES[k].name, short: LEAGUES[k].short, type: LEAGUES[k].type, teams: LEAGUES[k].teams || null, hasOf: !!LEAGUES[k].of, currentSeason: currentSeason(null, now) })) });
      }
      case 'exportMissing': {               // players with any missing data, one row each (for a spreadsheet)
        const [pl, prof] = await Promise.all([store.listPlayers(), store.profileIndex()]);
        const rows = missingReport(pl, prof);
        return res.status(200).json({ total: rows.length, players: pl.length, rows });
      }
      case 'exportPeople': {                // every player and head coach: name, role, club (+ league, season), for a spreadsheet
        const [pl, co] = await Promise.all([store.listPlayers(), store.listCoaches().catch(() => [])]);
        const rows = [...co.map(c => ({ name: c.name, role: 'Coach', club: c.club, league: c.league, season: c.season })),
          ...pl.map(p => ({ name: p.name, role: 'Player', club: p.club, league: p.league, season: p.season }))]
          .sort((x, y) => String(x.league).localeCompare(y.league) || String(x.club).localeCompare(y.club) || (x.role === y.role ? 0 : x.role === 'Coach' ? -1 : 1) || String(x.name).localeCompare(y.name));
        return res.status(200).json({ total: rows.length, players: pl.length, coaches: co.length, rows });
      }
      case 'players': {
        const f = { league: body.league || undefined, season: body.season !== undefined && body.season !== '' ? Number(body.season) : undefined, club: body.club || undefined };
        const [all, coaches] = await Promise.all([store.listPlayers(f), store.listCoaches(f).catch(() => [])]);
        const byClub = new Map();
        for (const x of all) {
          const k = x.league + '|' + x.season + '|' + x.club;
          if (!byClub.has(k)) byClub.set(k, { league: x.league, season: x.season, club: x.club, players: 0, retired: 0, noBirth: 0, coach: null });
          const c = byClub.get(k); c.players++; if (x.club_status === 'retired') c.retired++; if (!x.dob && x.age == null) c.noBirth++;
        }
        for (const c of coaches) { const k = c.league + '|' + c.season + '|' + c.club; if (!byClub.has(k)) byClub.set(k, { league: c.league, season: c.season, club: c.club, players: 0, retired: 0, noBirth: 0, coach: null }); byClub.get(k).coach = c.name; }
        const q = String(body.q || '').trim().toLowerCase();
        const rows = (q || f.club) ? all.filter(x => !q || x.name.toLowerCase().includes(q)).slice(0, Number(body.limit) || 200) : [];
        return res.status(200).json({ total: all.length, clubs: [...byClub.values()].sort((a, b) => a.league.localeCompare(b.league) || b.season - a.season || a.club.localeCompare(b.club)), rows, coachTotal: coaches.length });
      }
      case 'importPlayers': {
        let parsed; try { parsed = typeof body.text === 'string' ? JSON.parse(body.text) : body.data; } catch (e) { return fail(res, 400, 'Invalid JSON. Check commas and quotation marks.'); }
        const packs = Array.isArray(parsed) ? parsed : [parsed];
        const problems = [], warnings = [], notes = [], incoming = [], coachRows = [];
        // club names the bank already knows, per league (so a spelling variant joins the existing club)
        const clubRows = await store.clubIndex(); const aliasRows = await store.listAliases();
        const known = new Map(); clubRows.forEach(c => { if (!known.has(c.league)) known.set(c.league, new Map()); known.get(c.league).set(norm(c.club), c.club); });
        const aliasMap = new Map(aliasRows.map(a => [a.alias, a.canonical]));
        const ctx = { today: now, known, aliasMap, league: body.league, season: body.season };
        let noBirthInfo = 0;
        for (let pi = 0; pi < packs.length; pi++) {
          const r = normalizeSquad(packs[pi], pi, ctx);
          problems.push(...r.problems); warnings.push(...r.warnings); notes.push(...r.notes);
          incoming.push(...r.rows); if (r.coach) coachRows.push(r.coach); noBirthInfo += r.noBirthInfo || 0;
        }
        const existing = await store.listPlayers(); const stale = staleVariants(existing, incoming); const staleIds = new Set(stale.map(x => x.id));
        const merged = new Map(existing.filter(p => !staleIds.has(p.id)).map(p => [p.id, p])); incoming.forEach(p => merged.set(p.id, p));
        const seenShirts = new Map(), seenPlayer = new Map(), shirtDupes = [], multiClub = [];
        for (const p of merged.values()) {
          if (p.club_status === 'retired') continue;
          if (p.shirt != null) { const k = `${p.league}|${p.season}|${p.club.toLowerCase()}|${p.shirt}`; if (seenShirts.has(k)) shirtDupes.push(`${p.club}: shirt ${p.shirt} is used by ${seenShirts.get(k)} and ${p.name} in ${p.season}/${String(p.season + 1).slice(-2)}.`); else seenShirts.set(k, p.name); }
          const k = `${p.season}|${p.name.toLowerCase()}|${p.dob || ''}`; if (seenPlayer.has(k) && seenPlayer.get(k).club.toLowerCase() !== p.club.toLowerCase()) multiClub.push(`${p.name}: listed for both ${seenPlayer.get(k).club} and ${p.club} in ${p.season}/${String(p.season + 1).slice(-2)}.`); else seenPlayer.set(k, p);
        }
        const mine = new Set(incoming.map(p => p.id));
        const mineWarn = x => incoming.some(p => x.includes(p.name) || x.includes(p.club));   // only report clashes that involve this import
        const report = { ok: problems.length === 0, preview: body.dryRun !== false, received: incoming.length, coaches: coachRows.length, noBirthInfo, problems, warnings: [...new Set([...warnings, ...shirtDupes.filter(mineWarn), ...multiClub.filter(mineWarn)])], notes: [...new Set(notes)], duplicates: incoming.length - mine.size, created: incoming.filter(p => !existing.some(e => e.id === p.id)).length };
        report.replaced = stale.length;
        report.updated = incoming.length - report.created - report.duplicates;
        if (problems.length) return res.status(400).json(report);
        if (body.dryRun === false) {
          const uniq = [...new Map(incoming.map(p => [p.id, p])).values()];
          if (stale.length) await store.deletePlayers(stale.map(x => x.id));   // older copies spelled differently (accents)
          for (const u of uniq) if (!u.joined) { const old = merged.get(u.id) && existing.find(e => e.id === u.id); if (old && old.joined) { u.joined = old.joined; u.joined_from = u.joined_from || old.joined_from || null; } }   // a re-import without join dates must not erase them
          await store.upsertPlayers(uniq);
          if (coachRows.length) await store.upsertCoaches([...new Map(coachRows.map(c => [c.id, c])).values()]);
          await store.addLog({ kind: 'players-import', ok: true, summary: `Imported ${uniq.length} players and ${coachRows.length} coaches across ${new Set(uniq.map(p => p.club)).size} club(s).` });
          report.saved = uniq.length;
        }
        return res.status(200).json(report);
      }
      case 'importProfiles': {               // Transfermarkt profiles: save, then compare with our squads
        const list = Array.isArray(body.data) ? body.data : [];
        const r = normalizeProfiles(list, body.source || 'Transfermarkt dataset');
        const out = { ok: r.problems.length === 0, preview: body.dryRun !== false, received: r.rows.length, problems: r.problems, warnings: r.warnings };
        if (r.problems.length) return res.status(400).json(out);
        if (body.dryRun === false) { await store.upsertProfiles(r.rows); out.saved = r.rows.length; }
        return res.status(200).json(out);
      }
      case 'profileStats': return res.status(200).json({ profiles: await store.countProfiles(), open: (await store.flagsList('open')).length });
      case 'checkFlags': {                   // compares our squads with the stored profiles; adds new flags only
        const [bank, profs, aliasRows] = [await store.listPlayers(), await store.listProfiles(), await store.listAliases()];
        const apiMoves = (await store.listClubTransfers(true).catch(() => [])).flatMap(c => c.moves || []);
        const flags = computeFlags(bank, profs, new Map(aliasRows.map(a => [a.alias, a.canonical])), apiMoves.length ? apiMoves : null);
        const added = await store.flagsAdd(flags);
        await store.addLog({ kind: 'player-flags', ok: true, summary: `Squad check: ${bank.length} players in our data, ${profs.length} profiles, ${flags.length} difference(s), ${added} new flag(s).` });
        return res.status(200).json({ players: bank.length, profiles: profs.length, found: flags.length, added });
      }
      case 'pushKey': return res.status(200).json({ ok: pushConfigured(process.env), key: process.env.VAPID_PUBLIC_KEY || '', fcm: fcmConfigured(process.env), subs: pushConfigured(process.env) ? await countAdminSubs(process.env).catch(() => 0) : 0, tokens: fcmConfigured(process.env) ? await countAdminTokens(process.env).catch(() => 0) : 0 });
      case 'pushToken': return res.status(200).json(await saveAdminToken(process.env, body.token, String(req.headers['user-agent'] || '')));   // the CB Admin Android app registers its Firebase token
      case 'pushTokenOff': return res.status(200).json(await removeAdminToken(process.env, String(body.token || '')));
      case 'pushSubscribe': {                // the installed admin app asks to receive alerts
        const r = await saveAdminSub(process.env, body.sub, String(req.headers['user-agent'] || ''));
        return res.status(200).json(r);
      }
      case 'pushUnsubscribe': return res.status(200).json(await removeAdminSub(process.env, String(body.endpoint || '')));
      case 'testPush': {                     // Overview: send a test alert (to the admin app; the main app is the fallback)
        const delay = Math.min(20, Math.max(0, Number(body.delay) || 0)); if (delay) await new Promise(r => setTimeout(r, delay * 1000));   // lets you leave the app first: an open app shows the alert inside the page, not in the phone's tray
        const payload = { title: 'Creator Booth admin', body: 'Test alert: your phone is connected.', url: '/admin.html?go=log', tag: 'test' };
        const a = await notifyAdminApp(process.env, payload);
        let message, ok = !!a.sent;
        if (a.sent) message = `Sent to CB Admin on ${a.sent} device(s). Check your phone.`;
        else {
          const uid = String(process.env.ADMIN_ALERT_USER_ID || '').trim();
          const f = uid ? await notifyUser(process.env, uid, { ...payload, data: { type: 'test', open: 'admin', go: 'log' } }) : { sent: 0 };
          ok = !!f.sent;
          message = (a.skipped ? 'Admin alerts are not set up on the server. ' : a.error ? 'The admin app could not be reached: ' + a.error + '. ' : 'No phone has turned on admin alerts yet: open CB Admin, Overview, tap "Turn on alerts on this phone". ') + (f.sent ? 'Sent through the main Creator Booth app instead (it opens Admin in the browser).' : 'Nothing was sent.');
        }
        await store.addLog({ kind: 'alert', ok, summary: 'Test notification: ' + message });
        return res.status(200).json({ ok, message });
      }
      case 'injuries': {                     // match card: who API-Football lists as absent for this match (1 request); saved into the match's detail
        const m = await findMatch(store, { id: String(body.id || '') });
        if (!m) return fail(res, 404, 'That match is not in the data bank.');
        if (!inWindow(m) && body.force !== true) return res.status(200).json({ ok: false, outside: true, message: "This match's day is outside the free plan's date window, so API-Football may refuse it. No request was sent." });   // force = you chose to try it anyway (1 request)
        const d = await store.getDetail(m.id).catch(() => null);
        if (!d || !d.api_fixture_id) return res.status(200).json({ ok: false, message: 'This match has no API-Football fixture id yet. Tap "Fetch details now" first.' });
        const j = await injuriesGetter((process.env.API_SPORTS_KEY || '').trim())({ fixture: d.api_fixture_id });
        const err = j && j.errors && !Array.isArray(j.errors) ? Object.values(j.errors).join('; ') : '';
        if (err) return res.status(200).json({ ok: false, message: 'API-Football refused: ' + err, left: j.__left ?? null });
        const rows = absentRows(j); const saved = await saveAbsent(store, m.id, rows);
        return res.status(200).json({ ok: true, count: rows.length, rows, saved, left: j.__left ?? null, sample: (j && j.response && j.response[0]) || null });
      }
      case 'fetchOne': {                     // match card: fetch the details of ONE finished match now (1-2 API-Football requests)
        const m = await findMatch(store, { id: String(body.id || '') });
        if (!m) return fail(res, 404, 'That match is not in the data bank.');
        const key = (process.env.API_SPORTS_KEY || '').trim();
        const r = await fetchOneDetail(store, m, { getFixtures: fixturesGetter(key), getDetail: detailGetter(key), now: Date.now() });
        return res.status(200).json(r);
      }
      case 'detailPrompt': return res.status(200).json({ prompt: DETAIL_PROMPT });
      case 'importDetails': {                // scorers, cards, stats, line-ups for matches the API does not cover
        let obj; try { obj = typeof body.text === 'string' ? JSON.parse(body.text.replace(/^\uFEFF/, '').trim()) : body.data; } catch (e) { return fail(res, 400, 'That is not valid JSON: ' + String(e.message).slice(0, 120)); }
        const list = obj && Array.isArray(obj.matches) ? obj.matches : (obj ? [obj] : []);
        if (!list.length || list.length > 40) return fail(res, 400, 'Give one match, or {"matches": [...]} with up to 40.');
        const dry = body.dryRun !== false, overwrite = body.overwrite === true;
        const aliasMap = new Map((await store.listAliases()).map(a => [a.alias, a.canonical]));
        const same = (a, b) => { const x = norm(a), y = norm(b); return x === y || (aliasMap.get(x) && norm(aliasMap.get(x)) === y) || (aliasMap.get(y) && norm(aliasMap.get(y)) === x); };
        const cache = new Map(), results = [];
        // for the "what could go wrong" check: our squads, coach table and coach spellings, read once (stored data only, no API requests)
        let ref = null;
        const refData = async () => {
          if (ref) return ref;
          const [pl, co, cn] = await Promise.all([store.listPlayers().catch(() => []), store.listCoaches().catch(() => []), store.listCoachNames().catch(() => [])]);
          const top = new Map(); for (const p of pl) if (!top.has(p.league) || p.season > top.get(p.league)) top.set(p.league, p.season);
          const cur = pl.filter(p => p.season === top.get(p.league)), pool = [...new Set(cur.map(p => p.club))];
          const ctop = new Map(); for (const c of co) if (!ctop.has(c.league) || c.season > ctop.get(c.league)) ctop.set(c.league, c.season);
          const coaches = co.filter(c => c.season === ctop.get(c.league));
          ref = { pool, cur, coaches, nameMap: nameMapOf(cn) }; return ref;
        };
        const clubSquad = (rf, club) => { const clubs = rf.pool.filter(c => strictSameClub(c, club, rf.pool, aliasMap)); return clubs.length === 1 ? rf.cur.filter(p => p.club === clubs[0]).map(p => p.name) : null; };
        const clubCoach = (rf, club) => { const c = rf.coaches.filter(x => strictSameClub(x.club, club, rf.pool, aliasMap)); return c.length === 1 ? c[0].name : null; };
        for (const it of list) {
          const r = { label: `${it && it.home || '?'} v ${it && it.away || '?'}${it && it.date ? ' (' + it.date + ')' : ''}`, ok: false, problems: [], warnings: [] };
          results.push(r);
          const lg = String(it && it.league || body.league || ''), season = Number(it && it.season || body.season);
          if (!LEAGUES[lg]) { r.problems.push('"league" is missing or unknown'); continue; }
          if (!Number.isInteger(season)) { r.problems.push('"season" is missing'); continue; }
          if (!it.home || !it.away) { r.problems.push('"home" and "away" are needed'); continue; }
          const k = lg + '|' + season; if (!cache.has(k)) cache.set(k, await store.listMatches({ league: lg, season }));
          const cands = cache.get(k).filter(m => same(m.home, it.home) && same(m.away, it.away) && (!it.date || Math.abs(Date.parse(m.date) - Date.parse(it.date)) <= 3 * 864e5 || LEAGUES[lg].type === 'league'));
          if (!cands.length) { r.problems.push('that match is not in the data bank (check the league, season and club names)'); continue; }
          const match = it.date ? cands.sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(it.date)) - Math.abs(Date.parse(b.date) - Date.parse(it.date)))[0] : cands[0];
          const n = normalizeDetail(it, match); r.problems.push(...n.problems); r.warnings.push(...n.warnings);
          try { const rf = await refData(); const notes = checkDetail(it, match, { squads: { home: clubSquad(rf, match.home), away: clubSquad(rf, match.away) }, coaches: { home: clubCoach(rf, match.home), away: clubCoach(rf, match.away) }, nameMap: rf.nameMap }); r.warnings.push(...notes.filter(x => x.level === 'warn').map(x => x.text)); r.notes = notes.filter(x => x.level === 'info').map(x => x.text); } catch (e) { r.warnings.push('The extra check could not run: ' + String(e && e.message || e).slice(0, 80)); }
          r.matchId = match.id; r.counts = { events: n.data.events.length, stats: n.data.stats.length, lineups: Object.keys(n.data.lineups).length, score: !!n.score };
          const have = await store.getDetail(match.id).catch(() => null);
          if (have && have.data && !have.data.unavailable && have.data.source !== 'manual' && !overwrite) { r.warnings.push('this match already has API-Football details; they are kept. Tick "replace API details" to overwrite.'); r.skip = true; }
          if (r.problems.length) continue;
          r.ok = true;
          if (!dry && !r.skip) {
            await store.saveManualDetail(match.id, n.data);
            if (n.score) await store.upsertMatches([{ ...match, status: 'finished', hg: n.score.hg, ag: n.score.ag, ht_h: n.score.ht_h ?? match.ht_h, ht_a: n.score.ht_a ?? match.ht_a, verified: true, conflict: null, source: 'manual' }]);
            r.saved = true;
          }
        }
        if (!dry) await store.addLog({ kind: 'manual', ok: true, summary: `Match details saved by hand: ${results.filter(r => r.saved).length} of ${results.length}` });
        return res.status(200).json({ preview: dry, results });
      }
      case 'squadStatus': return res.status(200).json(await squadStatus(store));
      case 'runSquads': {                    // "Fetch now": ignores quiet hours and busy-day limits, still 3 requests at most
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(400).json({ error: 'API_SPORTS_KEY is not set' });
        const bulk = !!body.bulk;      // bulk: only clubs with no squad, at most 5 per call, stops when the day's quota gets low
        const r = await syncSquads(store, { getSquad: squadGetter(key), force: true, maxRun: bulk ? Math.min(5, Number(body.count) || 5) : 3, emptyOnly: bulk, reserve: Math.max(0, Number(body.reserve) || 30) });
        return res.status(200).json({ ok: true, summary: r.summary, calls: r.calls, remaining: r.remaining, left: r.left, stopped: !!r.stopped, status: await squadStatus(store) });
      }
      case 'injuries-probe': {               // 1 request: who is unavailable for a club (to see what our plan returns)
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(200).json({ ok: false, error: 'no key' });
        const q = { team: String(body.team || '').replace(/\D/g, ''), season: String(body.season || '').replace(/\D/g, ''), date: /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : '', fixture: String(body.fixture || '').replace(/\D/g, '') };
        if (!q.team && !q.fixture) return fail(res, 400, 'Give a team id or a fixture id');
        try { const j = await injuriesGetter(key)(q); return res.status(200).json({ ok: true, asked: q, errors: j.errors, results: j.results, response: (j.response || []).slice(0, 40) }); }
        catch (e) { return res.status(200).json({ ok: false, error: String(e && e.message || e).slice(0, 120) }); }
      }
      case 'apiQuota': {                     // free: the status call does not use a request
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(200).json({ ok: false, error: 'no key' });
        try { const q = quotaOf(await statusGetter(key)()); return res.status(200).json(q ? { ok: true, ...q, resetUtc: '00:00' } : { ok: false, error: 'unexpected answer' }); }
        catch (e) { return res.status(200).json({ ok: false, error: String(e && e.message || e).slice(0, 100) }); }
      }
      case 'linkClubs': {                    // up to 5 requests per call; the page repeats it
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(400).json({ error: 'API_SPORTS_KEY is not set' });
        const r = await linkClubs(store, { getTeams: teamsGetter(key), searchTeams: searchTeamsGetter(key), search: !!body.search, maxCalls: 5, reserve: Math.max(0, Number(body.reserve) || 30), tried: Array.isArray(body.tried) ? body.tried.map(String) : [], only: Array.isArray(body.only) ? body.only.map(String) : null });
        return res.status(200).json({ ok: true, ...r });
      }
      case 'readExtraLists': {               // 1 request per ticked league
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(400).json({ error: 'API_SPORTS_KEY is not set' });
        return res.status(200).json({ ok: true, ...(await readExtraLists(store, { getTeams: teamsGetter(key), leagues: (Array.isArray(body.leagues) ? body.leagues : []).map(Number).slice(0, 6), reserve: Math.max(0, Number(body.reserve) || 30) })) });
      }
      case 'searchClub': {                   // 1 request: candidates for the person to pick from, nothing is linked here
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(400).json({ error: 'API_SPORTS_KEY is not set' });
        const name = String(body.name || '').trim(); if (name.length < 3) return fail(res, 400, 'Type at least 3 letters.');
        const j = await searchTeamsGetter(key)(name);
        const e = j && j.errors && !Array.isArray(j.errors) ? Object.values(j.errors) : [];
        if (e.length) return fail(res, 502, String(e[0]).slice(0, 160));
        return res.status(200).json({ ok: true, left: j.__left == null ? null : j.__left, found: (j.response || []).filter(r => r.team && r.team.id).slice(0, 12).map(r => ({ api_team_id: r.team.id, api_name: r.team.name, country: r.team.country || '', national: !!r.team.national })) });
      }
      case 'linkManual': {                   // free: the person picked the API club for one of ours
        const id = Number(body.api_team_id), league = String(body.league || ''), club = String(body.club || '').trim();
        if (!id || !LEAGUES[league] || !club) return fail(res, 400, 'Pick a club and an API club.');
        const known = (await store.listTeamIds()).find(i => i.api_team_id === id);
        if (known && known.club && known.club !== club) {       // allowed only when that name is not one of this season's clubs (an orphan from a fixture)
          const idx = await store.clubIndex(); const live = idx.some(c => c.league === known.league && c.club === known.club && c.last_season >= Math.max(0, ...idx.map(x => x.last_season || 0)));
          if (live) return fail(res, 409, `That API club is already linked to ${known.club}.`);
        }
        await store.upsertTeamIds([{ api_team_id: id, league, club, api_name: (known && known.api_name) || String(body.api_name || '').slice(0, 120) || null, source: 'manual' }]);
        await store.addLog({ kind: 'link-clubs', ok: true, summary: `Linked by hand: ${club} (${league}) = API team ${id}${known && known.api_name ? ' "' + known.api_name + '"' : ''}.` });
        return res.status(200).json({ ok: true });
      }
      case 'squadPicker': return res.status(200).json(await squadPicker(store));
      case 'runSquadClubs': {                // the clubs the person ticked (the page sends a few at a time)
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(400).json({ error: 'API_SPORTS_KEY is not set' });
        const withCoach = !!body.coach, per = withCoach ? 2 : 1;
        const teamIds = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter(Boolean).slice(0, Math.floor(8 / per));
        const r = await syncSquadClubs(store, { getSquad: squadGetter(key), getCoach: coachGetter(key), teamIds, withCoach, reserve: Math.max(0, Number(body.reserve) || 30) });
        return res.status(200).json({ ok: true, ...r, taken: teamIds.length });
      }
      case 'transferStatus': return res.status(200).json(await transferStatus(store));
      case 'runTransfers': {                 // "Fetch now": ignores quiet hours and busy-day limits, still 3 requests at most
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(400).json({ error: 'API_SPORTS_KEY is not set' });
        const r = await syncTransfers(store, { getTeams: teamsGetter(key), getTransfers: transfersGetter(key), force: true, maxRun: 3 });
        return res.status(200).json({ ok: true, summary: r.summary, calls: r.calls, fetched: r.fetched || 0, remaining: r.remaining || 0, status: await transferStatus(store) });
      }
      case 'coachFlags': {                   // line-up coach differs from our club table (no API requests: stored data only)
        const since = new Date(Date.parse(now + 'T00:00:00Z') - 60 * 864e5).toISOString().slice(0, 10);
        const [co, lu, al, cn, sp] = await Promise.all([store.listCoaches(), store.lineupCoaches(since), store.listAliases(), store.listCoachNames(), store.listCoachSpells().catch(() => [])]);
        const opts = { aliasMap: new Map(al.map(a => [a.alias, a.canonical])), nameMap: nameMapOf(cn) };
        const flags = computeCoachFlags(co, lu, { ...opts, spells: sp });
        const variants = computeCoachVariants(co, lu, opts);
        const heal = await healPreview(store).catch(() => ({ splits: [], coachJoins: [], coachRenames: [] }));
        return res.status(200).json({ flags, variants, heal, coaches: co.length, lineups: lu.length });
      }
      case 'healApply': {                    // club names that still have an alias, in every league + duplicate coach rows
        const r = await healApply(store);
        return res.status(200).json({ ok: true, ...r });
      }
      case 'coachMerge': {                   // { items: [{ id, names: [spellings], canonical }] }: one person, many spellings. Every spelling is remembered, every source is written with the canonical one.
        const items = (Array.isArray(body.items) ? body.items : []).filter(i => i && i.id && Array.isArray(i.names) && i.names.length > 1).slice(0, 200);
        if (!items.length) return fail(res, 400, 'Nothing to merge.');
        const byId = new Map((await store.listCoaches()).map(c => [c.id, c]));
        const aliasRows = [], rows = [];
        for (const i of items) {
          const row = byId.get(i.id); if (!row) continue;
          const names = [...new Set(i.names.map(n => String(n || '').trim()).filter(Boolean))];
          const canonical = String(i.canonical || '').trim() || fullestName(names);
          names.concat(canonical).forEach(n => aliasRows.push({ alias: personNorm(n), canonical }));
          if (row.name !== canonical) rows.push({ ...row, name: canonical, updated_at: new Date().toISOString() });   // api_id and lock stay as they were: it is the same person
        }
        await store.upsertCoachNames([...new Map(aliasRows.map(a => [a.alias, a])).values()]);
        if (rows.length) await store.upsertCoaches(rows);
        await store.addLog({ kind: 'coach-check', ok: true, summary: `Coach names merged: ${items.length} coach(es) now use one spelling each.`, detail: { items: items.map(i => ({ id: i.id, names: i.names, canonical: i.canonical })) } });
        return res.status(200).json({ ok: true, merged: items.length });
      }
      case 'coachCompare': {                 // our coaches against a list from another source: { list: [{ club, coach, league? }] }
        const list = Array.isArray(body.list) ? body.list : (() => { try { return JSON.parse(body.text); } catch (e) { return null; } })();
        if (!Array.isArray(list)) return fail(res, 400, 'The file must be a JSON list like [{"club":"Arsenal","coach":"Mikel Arteta"}].');
        const [co, al, lu, cn] = await Promise.all([store.listCoaches(), store.listAliases(), store.lineupCoaches(new Date(Date.parse(now + 'T00:00:00Z') - 60 * 864e5).toISOString().slice(0, 10)), store.listCoachNames()]);
        return res.status(200).json(compareCoachList(co, list, { aliasMap: new Map(al.map(a => [a.alias, a.canonical])), nameMap: nameMapOf(cn), lineups: lu }));
      }
      case 'coachResolveMany': {             // many at once: { items: [{ id, name }] } -> each takes that name and is locked
        const items = (Array.isArray(body.items) ? body.items : []).filter(i => i && i.id && String(i.name || '').trim()).slice(0, 200);
        if (!items.length) return fail(res, 400, 'Nothing to change.');
        const byId = new Map((await store.listCoaches()).map(c => [c.id, c]));
        const rows = items.filter(i => byId.has(i.id)).map(i => ({ ...byId.get(i.id), name: String(i.name).trim(), api_id: 0, as_of: now, updated_at: new Date().toISOString(), locked: true, lineup_ack: String(i.name).trim() }));
        const nm1 = nameMapOf(await store.listCoachNames());
        let kept = 0; for (const i of items) { const r = byId.get(i.id); if (r && await closeReplaced(store, r, String(i.name).trim(), now, nm1)) kept++; }
        if (rows.length) await store.upsertCoaches(rows);
        await store.addLog({ kind: 'coach-check', ok: true, summary: `Coach check: ${rows.length} coach(es) changed from a coach list and locked; ${kept} earlier coach(es) kept in the coach history.` });
        return res.status(200).json({ ok: true, changed: rows.length, skipped: items.length - rows.length });
      }
      case 'coachResolve': {                 // choice 'use' (take this name, lock it) or 'keep' (our coach is right: remember the line-up name as reviewed)
        const id = String(body.id || ''); const choice = String(body.choice || ''); const name = String(body.name || '').trim();
        if (!id || !['use', 'keep'].includes(choice)) return fail(res, 400, 'id and choice (use or keep) are needed.');
        const row = (await store.listCoaches()).find(c => c.id === id);
        if (!row) return fail(res, 404, 'That coach row does not exist.');
        if (!name) return fail(res, 400, 'The line-up or list name is needed.');
        if (choice === 'use') await closeReplaced(store, row, name, now, nameMapOf(await store.listCoachNames()));
        if (choice === 'use') await store.upsertCoaches([{ ...row, name, api_id: 0, as_of: now, updated_at: new Date().toISOString(), locked: true, lineup_ack: name }]);
        else await store.upsertCoaches([{ ...row, locked: true, lineup_ack: name, updated_at: new Date().toISOString() }]);
        await store.addLog({ kind: 'coach-check', ok: true, summary: choice === 'use' ? `Coach check: ${row.club} coach changed from ${row.name} to ${name} (locked).` : `Coach check: ${row.club} stays ${row.name}; line-up name ${name} marked as reviewed.` });
        return res.status(200).json({ ok: true, club: row.club, name: choice === 'use' ? name : row.name });
      }
      case 'flags': return res.status(200).json({ flags: await store.flagsList(body.status === 'all' ? '' : (body.status || 'open')) });
      case 'resolveFlags': {                 // many answers at once: [{ key, decision: 'left' | 'stay' }]
        const ds = (Array.isArray(body.decisions) ? body.decisions : []).filter(d => d && (d.decision === 'left' || d.decision === 'stay'));
        const open = new Map((await store.flagsList('open')).map(f => [f.key, f]));
        const todo = ds.filter(d => open.has(d.key)); const byLeague = new Map(); let left = 0, stay = 0;
        for (const d of todo) if (d.decision === 'left') { const f = open.get(d.key); if (!byLeague.has(f.league)) byLeague.set(f.league, await store.listPlayers({ league: f.league })); }
        const edits = [];
        for (const d of todo) {
          const f = open.get(d.key);
          if (d.decision === 'left') { const p = (byLeague.get(f.league) || []).find(x => x.id === f.player_id); if (p) edits.push({ ...p, club_status: 'retired', club_retired_year: yearOf(f.detail && f.detail.move_date) || Number(today().slice(0, 4)), on_loan: null, loan_from: null }); left++; } else stay++;
        }
        if (edits.length) await store.upsertPlayers(edits);
        for (const d of todo) await store.flagsResolve(d.key, d.decision === 'left' ? 'confirmed' : 'dismissed');
        await store.addLog({ kind: 'player-flags', ok: true, summary: `Flags answered: ${left} left, ${stay} our data is right.` });
        return res.status(200).json({ ok: true, left, stay, skipped: ds.length - todo.length });
      }
      case 'resolveFlag': {                  // decision: 'left' (take him out of the squad) or 'stay' (our data is right)
        const key = String(body.key || ''); const flag = (await store.flagsList('open')).find(f => f.key === key);
        if (!flag) return fail(res, 404, 'That flag is already handled or does not exist.');
        if (body.decision === 'left') {
          const p = (await store.listPlayers({ league: flag.league })).find(x => x.id === flag.player_id);
          if (p) await store.upsertPlayers([{ ...p, club_status: 'retired', club_retired_year: yearOf(flag.detail && flag.detail.move_date) || Number(today().slice(0, 4)), on_loan: null, loan_from: null }]);
          await store.flagsResolve(key, 'confirmed');
        } else if (body.decision === 'stay') await store.flagsResolve(key, 'dismissed');
        else return fail(res, 400, 'decision must be left or stay.');
        return res.status(200).json({ ok: true });
      }
      case 'deleteClubSquad': {              // remove one club's squad (e.g. imported under the wrong club name)
        const rows = await store.listPlayers({ league: body.league, season: Number(body.season), club: body.club });
        await store.deletePlayers(rows.map(r => r.id));
        return res.status(200).json({ ok: true, deleted: rows.length });
      }
      case 'career': {
        const rows = await store.listCareer();
        return res.status(200).json({ total: rows.length, rows: rows.slice(0, Number(body.limit) || 500).map(r => ({ id: r.id, name: r.name, dob: r.dob, as_of: r.as_of, summary: describeCareer({ ...r.data, as_of: r.as_of }), source: r.data && r.data.source || null })) });
      }
      case 'deleteCareer': {
        const ids = (Array.isArray(body.ids) ? body.ids : [body.id]).filter(i => typeof i === 'string' && i);
        if (!ids.length) return fail(res, 400, 'Nothing to delete.');
        await store.deleteCareer(ids); await store.addLog({ kind: 'career-delete', ok: true, summary: `Deleted ${ids.length} career profile(s).` });
        return res.status(200).json({ deleted: ids.length });
      }
      case 'importCareer': {
        let parsed; try { parsed = typeof body.text === 'string' ? JSON.parse(body.text) : body.data; } catch (e) { return fail(res, 400, 'Invalid JSON. Check commas and quotation marks.'); }
        const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.profiles) ? parsed.profiles : [parsed]);
        const problems = [], warnings = [], changes = [], notes = [];
        const stored = await store.listCareer();
        const work = new Map(stored.map(r => [r.id, { ...r.data, name: r.name, dob: r.dob, as_of: r.as_of }]));
        const touched = new Map(), dropIds = new Set(); let created = 0, updated = 0;
        for (let i = 0; i < list.length; i++) {
          const r = normalizeProfile(list[i], { today: today() });
          problems.push(...r.problems.map(x => `Profile ${i + 1}: ${x}`)); warnings.push(...r.warnings);
          if (!r.profile) continue;
          const rows = [...work.entries()].map(([id, p]) => ({ id, name: p.name, dob: p.dob }));
          const f = findStored(rows, r.profile);
          if (f.ambiguous) { problems.push(`Profile ${i + 1}: ${r.profile.name} matches more than one stored player. Add dob to say which.`); continue; }
          const old = f.match ? work.get(f.match.id) : null;
          const { merged, changes: ch, notes: nt } = mergeProfile(old, r.profile);
          const newId = careerId(merged.name, merged.dob);
          if (f.match && f.match.id !== newId) { work.delete(f.match.id); touched.delete(f.match.id); dropIds.add(f.match.id); }
          dropIds.delete(newId); work.set(newId, merged); touched.set(newId, merged);
          changes.push(...ch); notes.push(...nt); if (old) updated++; else created++;
        }
        const report = { ok: problems.length === 0, preview: body.dryRun !== false, received: list.length, created, updated, problems, warnings: [...new Set([...warnings, ...notes])], changes: changes.slice(0, 200), changesTotal: changes.length };
        if (problems.length) return res.status(400).json(report);
        if (body.dryRun === false) {
          const rows = [...touched.entries()].map(([id, p]) => { const { name, dob, as_of, ...data } = p; return { id, name, dob: dob || null, as_of: as_of || null, data, updated_at: new Date().toISOString() }; });
          if (dropIds.size) await store.deleteCareer([...dropIds]);
          await store.upsertCareer(rows);
          await store.addLog({ kind: 'career-import', ok: true, summary: `Career profiles: ${created} new, ${updated} updated${changes.length ? `, ${changes.length} existing value(s) changed` : ''}.` });
          report.saved = rows.length;
        }
        return res.status(200).json(report);
      }
      case 'matches': {
        const f = { league: body.league || undefined, season: body.season != null && body.season !== '' ? Number(body.season) : undefined, club: body.club || undefined, fromDate: /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') ? body.from : undefined, toDate: /^\d{4}-\d{2}-\d{2}$/.test(body.to || '') ? body.to : undefined };
        let rows = await store.listMatches(f);
        const mode = body.mode || 'all';
        if (mode === 'gaps') { const open = rows.filter(m => m.status === 'scheduled' && m.date < now); rows = open.filter(m => !guessedDate(m)); }   // a guessed date is not shown to have been played: not listed here
        else if (mode === 'conflicts') rows = rows.filter(m => m.conflict);
        else if (mode === 'unverified') rows = rows.filter(m => m.status === 'finished' && !m.verified);
        if (body.order === 'desc') rows = [...rows].reverse();
        const total = rows.length;
        const byLeague = {}; for (const m of rows) byLeague[m.league] = (byLeague[m.league] || 0) + 1;
        return res.status(200).json({ total, guessed: rows.filter(m => m.guessed).length, byLeague, rows: rows.slice(0, Number(body.limit) || 300) });
      }
      case 'saveMatch': {
        const m = body.match || {};
        const cfg = LEAGUES[m.league];
        if (!cfg) return fail(res, 400, 'Pick a league.');
        const made = makeRow(cfg, { ...m, source: 'manual', verified: true });
        if (made.error) return fail(res, 400, made.error);
        const row = made.row;
        row.id = matchId(cfg, row.season, row.date, row.home, row.away);
        row.conflict = null;
        if (m.id && m.id !== row.id) await store.deleteMatches([m.id]);      // team or date edited: the id changes
        await store.upsertMatches([row]);
        await store.addLog({ kind: 'manual', ok: true, summary: `Saved ${cfg.short}: ${row.home} ${row.hg ?? '–'}-${row.ag ?? '–'} ${row.away} (${row.date})` });
        return res.status(200).json({ ok: true, row });
      }
      case 'setStatus': {                    // postponed / cancelled / back to scheduled, without touching anything else
        const rows = (await store.listMatches({ league: body.league, season: Number(body.season) })).filter(x => x.id === body.id);
        if (!rows.length) return fail(res, 404, 'Match not found.');
        if (!['scheduled', 'postponed', 'cancelled'].includes(body.status)) return fail(res, 400, 'Bad status.');
        const r = { ...rows[0], status: body.status, hg: null, ag: null, verified: true, conflict: null, source: 'manual' };
        await store.upsertMatches([r]);
        return res.status(200).json({ ok: true, row: r });
      }
      case 'setDate': {                      // moved fixture: new date (and optional time), stays scheduled, no score
        const rows = (await store.listMatches({ league: body.league, season: Number(body.season) })).filter(x => x.id === body.id);
        if (!rows.length) return fail(res, 404, 'Match not found.');
        if (!isIsoDate(body.date)) return fail(res, 400, 'Date must be YYYY-MM-DD.');
        const time = body.time ? String(body.time).trim() : null;
        if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail(res, 400, 'Time must be HH:MM (24-hour, UTC).');
        const old = rows[0], cfg = LEAGUES[old.league];
        const r = { ...old, date: body.date, time, kickoff: null, status: 'scheduled', hg: null, ag: null, ht_h: null, ht_a: null, verified: true, conflict: null, source: 'manual' };
        r.id = matchId(cfg, r.season, r.date, r.home, r.away);
        if (r.id !== old.id) await store.deleteMatches([old.id]);
        await store.upsertMatches([r]);
        await store.addLog({ kind: 'manual', ok: true, summary: `Moved ${cfg.short}: ${r.home} v ${r.away} from ${old.date} to ${r.date}${time ? ' ' + time : ''}` });
        return res.status(200).json({ ok: true, row: r });
      }
      case 'resolveConflict': {              // keep the stored score (clear the flag) or take the other source's
        const rows = (await store.listMatches({ league: body.league, season: Number(body.season) })).filter(x => x.id === body.id);
        if (!rows.length || !rows[0].conflict) return fail(res, 404, 'No conflict on that match.');
        const r = { ...rows[0] };
        if (body.take === 'other') { r.hg = r.conflict.hg; r.ag = r.conflict.ag; r.source = r.conflict.source || r.source; }
        r.conflict = null; r.verified = true;
        await store.upsertMatches([r]);
        return res.status(200).json({ ok: true, row: r });
      }
      case 'deleteMatch': {
        await store.deleteMatches([].concat(body.ids || []).slice(0, 200));
        return res.status(200).json({ ok: true });
      }
      case 'import': {
        const rep = await importText(store, { text: body.text, league: body.league || undefined, season: body.season || undefined, dryRun: body.dryRun !== false, applyConflicts: body.applyConflicts || false, mappings: body.mappings || {}, today: now });
        return res.status(rep.error ? 400 : 200).json(rep);
      }
      case 'importOpenfootball': {
        const season = Number(body.season);
        if (!Number.isInteger(season)) return fail(res, 400, 'Pick a season.');
        const out = await syncOpenfootball(store, { fetchText, season, leagues: body.leagues && body.leagues.length ? body.leagues : undefined, today: now, dryRun: body.dryRun !== false, interactive: true, applyConflicts: body.applyConflicts || false });
        return res.status(200).json(out);
      }
      case 'striker': {
        const r = await strikerSaved(store, String(body.tool || ''), body.args);
        return res.status(r.status).json(r.body);
      }
      case 'trophies-seed': {               // loads the domestic league winners (lib/data/domestic-trophies.js) into bank_club_trophies; safe to repeat
        const { ROWS, SOURCES } = await import('../lib/data/domestic-trophies.js');
        const rows = ROWS.map(([competition, season, club, runner_up]) => ({ id: `${competition}|${season}|${club}`, competition, season, club, runner_up: runner_up || null, source: SOURCES[competition] }));
        await store.upsertClubTrophies(rows);
        return res.status(200).json({ ok: true, loaded: rows.length });
      }
      case 'coach-spell': {                 // record when a coach started / left and why (club, name, league required; dates YYYY-MM-DD or empty)
        const club = String(body.club || '').trim().slice(0, 80), name = String(body.name || '').trim().slice(0, 120), league = String(body.league || '').toUpperCase().slice(0, 12);
        const day = v => (v == null || v === '') ? null : (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : undefined);
        const sd = day(body.started_on), ed = day(body.ended_on);
        if (!club || !name || !league) return fail(res, 400, 'club, name and league are needed');
        if (sd === undefined || ed === undefined) return fail(res, 400, 'dates must look like 2026-11-12');
        const id = spellId(league, club, name);
        const prev = (await store.listCoachSpells({ club })).find(x => x.id === id) || {};
        await store.upsertCoachSpells([{ ...prev, id, league, club, name, nationality: body.nationality ? String(body.nationality).slice(0, 80) : (prev.nationality || null), role: prev.role || 'head',
          started_on: body.started_on === undefined ? (prev.started_on || null) : sd, ended_on: body.ended_on === undefined ? (prev.ended_on || null) : ed,
          end_reason: body.end_reason === undefined ? (prev.end_reason || null) : String(body.end_reason || '').slice(0, 200) || null, source: 'admin' }]);
        return res.status(200).json({ ok: true, id });
      }
      case 'striker-import': {
        const out = await importStriker(store, { league: String(body.league || 'UCL').toUpperCase(), season: Number(body.season) || 2026 });
        return res.status(200).json(out);
      }
      case 'openmatchday-import': {         // the recovered CSV pasted from a file; saved as team stats (no players)
        const rows = parseCsv(String(body.csv || '').slice(0, 2000000));
        if (!rows.length || !rows[0].match_id) return fail(res, 400, 'That does not look like the recovered-matches CSV (no match_id column)');
        return res.status(200).json(await importOpenMatchday(store, rows));
      }
      case 'striker-bulk': {
        const out = await strikerBulk(store, { step: body.step, season: body.season, max: body.max, reserve: body.reserve, dryRun: !!body.dryRun, status: body.status, save: body.save === true });
        return res.status(200).json(out);
      }
      case 'highlightly-probe': {           // 3 requests: matches of one date, events and lineups of the first finished match
        const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date || '') ? body.date : '2026-10-01';
        return res.status(200).json(await highlightlyProbe({ key: (process.env.HIGHLIGHTLY_API_KEY || '').trim(), date, league: String(body.league || 'Premier League').slice(0, 60), country: String(body.country || '').slice(0, 40) }));
      }
      case 'highlightly-status': return res.status(200).json(await hlStatus(store, {}));
      case 'highlightly-sync': {            // step 'list': all matches of a league season; step 'fetch': events + line-ups, 2 requests per match
        const key = (process.env.HIGHLIGHTLY_API_KEY || '').trim();
        if (body.step === 'lineups') return res.status(200).json(await hlRefetchLineups(store, { key, max: Math.min(12, Number(body.max) || 5) }));
        if (body.step === 'list') { const out = []; for (const lg of Object.keys(HL_LEAGUES)) out.push(await hlList(store, { key, league: lg, season: 2026 })); return res.status(200).json({ ok: out.every(x => x.ok), lists: out, summary: out.map(x => x.ok ? `${x.league}: ${x.matches} matches (${x.finished} finished)` : `${x.error}`).join(' | ') }); }
        return res.status(200).json(await hlFetch(store, { key, reapply: body.reapply === true, max: Math.min(25, Number(body.max) || 15), dailyCap: Math.min(48, Number(body.dailyCap) || 48), league: HL_LEAGUES[String(body.league || '').toUpperCase()] ? String(body.league).toUpperCase() : '' }));
      }
      case 'openliga-import': {             // Bundesliga goals for every played matchday (free, no key)
        const season = Number(body.season) || 2026, raw = [];
        for (let g = 1; g <= 34; g++) {
          let list = [];
          try { const r = await fetch(OPENLIGA_URL(season, g), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); list = r.ok ? await r.json() : []; } catch (e) { list = []; }
          if (!Array.isArray(list) || !list.length) break;
          raw.push(...list); if (!list.some(x => x.matchIsFinished)) break;
        }
        return res.status(200).json(await importOpenLiga(store, raw, { league: 'BUNDESLIGA', season }));
      }
      case 'fd-sync': {                     // fetch the season top scorers now (one request per league; 6.5 s apart)
        const only = FD_CODES[String(body.league || '').toUpperCase()] ? [String(body.league).toUpperCase()] : Object.keys(FD_CODES);
        const out = await fdRefresh(store, { key: (process.env.FOOTBALL_DATA_API_KEY || '').trim(), force: true, leagues: only, pauseMs: 6200 });
        out.saved = {}; for (const l of Object.keys(FD_CODES)) { const d = await fdLatest(store, l, null); out.saved[l] = d ? { season: d.season, count: d.scorers.length, fetchedAt: d.fetchedAt, top: d.scorers[0] && (d.scorers[0].name + ' ' + d.scorers[0].goals) } : null; }
        return res.status(200).json(out);
      }
      case 'fd-squads': {                   // fill empty birth date / nationality / position from football-data.org squads (1 request per league)
        const pick = String(body.league || '').toUpperCase();
        const only = SQUAD_LEAGUES.includes(pick) ? [pick] : SQUAD_LEAGUES;
        return res.status(200).json(await fdSquadsFill(store, { key: (process.env.FOOTBALL_DATA_API_KEY || '').trim(), leagues: only, mode: ['fill', 'overwrite', 'preview'].includes(body.mode) ? body.mode : 'fill' }));
      }
      case 'fd-probe': {                    // football-data.org: season top scorers of one league (2 requests, nothing saved)
        const code = ['PL', 'PD', 'SA', 'FL1', 'BL1', 'CL'].includes(String(body.code || '').toUpperCase()) ? String(body.code).toUpperCase() : 'PD';
        return res.status(200).json(await footballDataProbe({ key: (process.env.FOOTBALL_DATA_API_KEY || '').trim(), code }));
      }
      case 'openliga-probe': {              // free, no key
        return res.status(200).json(await openLigaProbe({ season: Number(body.season) || 2026, group: Number(body.group) || 1 }));
      }
      case 'missing-csv': {                 // finished matches of the current season that have no full stats yet, as CSV text
        const rows = [];
        for (const lg of Object.keys(LEAGUES)) {
          const season = currentSeason(LEAGUES[lg], now);
          const fin = (await store.listMatches({ league: lg, season }).catch(() => [])).filter(m => m.status === 'finished');
          const have = new Set((await store.listDetailsLike(lg + '|' + season + '|').catch(() => [])).map(d => d.match_id));
          const queued = new Map((await store.pendingDetails(5000, '', [lg]).catch(() => [])).map(d => [d.match_id, d.api_fixture_id]));
          for (const m of fin) if (!have.has(m.id)) rows.push([m.id, lg, season, m.date, m.home, m.away, m.hg, m.ag, queued.has(m.id) ? 'waiting (fixture id ' + queued.get(m.id) + ')' : 'no fixture id']);
        }
        rows.sort((x, y) => (x[1] + x[3] < y[1] + y[3] ? -1 : 1));
        const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const csv = ['match_id,league,season,date,home,away,home_goals,away_goals,status'].concat(rows.map(r => r.map(q).join(','))).join('\n');
        return res.status(200).json({ ok: true, count: rows.length, csv });
      }
      case 'backfill-dates': {              // 1 request per day, newest first: queues full stats for older finished matches
        const key = (process.env.API_SPORTS_KEY || '').trim();
        if (!key) return res.status(200).json({ ok: false, error: 'no key' });
        const r = await backfillByDates(store, { getFixtures: fixturesGetter(key), leagues: detailLeagues() || undefined, todayISO: String(now).slice(0, 10), maxDates: Math.min(20, Number(body.max) || 10), reserve: Math.max(0, Number(body.reserve) || 30), now: Date.parse(now) || Date.now() });
        return res.status(200).json({ ok: !r.error, ...r });
      }
      case 'backfill-details': {
        const league = String(body.league || 'UCL').toUpperCase(), season = Number(body.season) || currentSeason(null, now);
        const r = await backfillIds(store, { getSeasonFixtures: seasonFixturesGetter((process.env.API_SPORTS_KEY || '').trim()), league, season, now: Date.parse(now) || Date.now() });
        return res.status(200).json({ ok: !r.error, ...r });
      }
      case 'sync': {
        await clearPause();      // the owner pressed the button: ask again now (it pauses again if the account is still suspended)
        const out = await runSync(store, process.env, now);
        return res.status(200).json({ api: out.api.summary, openfootball: out.openfootball.summary, ok: !!(out.api.ok || out.openfootball.ok) });
      }
      case 'teams': {
        const rows = await store.clubIndex();
        const aliases = await store.listAliases();
        const clubs = rows.filter(r => !body.league || r.league === body.league).sort((a, b) => a.club.localeCompare(b.club));
        let suspects = [];
        if (body.league && LEAGUES[body.league]) {
          const dismissed = new Set((await store.listNotDupes(body.league).catch(() => [])).map(d => pairKey(d.a, d.b)));
          suspects = clubSuspects(clubs, await store.listMatches({ league: body.league }), dismissed);
        }
        return res.status(200).json({ clubs, aliases, suspects });
      }
      case 'notDuplicate': {
        if (!LEAGUES[body.league] || !body.a || !body.b) return fail(res, 400, 'Give league, a and b.');
        await store.addNotDupe(body.league, String(body.a), String(body.b)); await store.addNotDupe(body.league, String(body.b), String(body.a));
        return res.status(200).json({ ok: true });
      }
      case 'mergeTeams': {
        const out = await mergeTeams(store, { league: body.league, from: body.from, to: body.to });
        return res.status(out.error ? 400 : 200).json(out);
      }
      case 'inbox': return res.status(200).json({ items: await store.inboxList() });
      case 'resolveInbox': {
        const out = await resolveInbox(store, { team: body.team, mapTo: body.mapTo, today: now });
        return res.status(out.error ? 400 : 200).json(out);
      }
      case 'table': {
        const cfg = LEAGUES[body.league];
        if (!cfg) return fail(res, 400, 'Pick a league.');
        const rows = await store.listMatches({ league: body.league, season: Number(body.season) });
        return res.status(200).json({ table: computeTable(rows, cfg), coverage: (({ gapList, ...c }) => c)(coverageOf(rows, cfg, now)) });
      }
      case 'facts': return res.status(200).json({ facts: await store.listFacts() });
      case 'saveFact': {
        const f = body.fact || {};
        if (!String(f.title || '').trim() || !String(f.body || '').trim()) return fail(res, 400, 'A fact needs a title and text.');
        const tags = (Array.isArray(f.tags) ? f.tags : String(f.tags || '').split(',')).map(x => String(x).trim()).filter(Boolean).slice(0, 20);
        const id = await store.upsertFact({ id: f.id, title: String(f.title).trim().slice(0, 200), body: String(f.body).trim().slice(0, 3000), tags, as_of: isIsoDate(f.as_of) ? f.as_of : null, source: f.source ? String(f.source).slice(0, 300) : null });
        return res.status(200).json({ ok: true, id });
      }
      case 'deleteFact': await store.deleteFact(body.id); return res.status(200).json({ ok: true });
      case 'log': return res.status(200).json({ logs: await store.recentLogs(Number(body.n) || 60) });
      default: return fail(res, 400, 'Unknown action: ' + action);
    }
  } catch (e) {
    return fail(res, 500, String(e && e.message || e).slice(0, 400));
  }
}

// A coach replaced in the Coach check is never erased: the old coach's spell is closed (shown as a previous coach) and the new one opened.
// The reason (sacked, resigned, ...) is not known to us, so it says "not recorded yet" until the admin sets it.
async function closeReplaced(store, row, newName, today, nameMap) {
  if (!row || !row.name || sameCoach(row.name, newName, nameMap) || variantCoach(row.name, newName, nameMap)) return null;
  return noteCoachChange(store, { league: row.league, club: row.club, oldName: canonName(row.name, nameMap), newName: canonName(newName, nameMap), today, origin: 'Coach check' }).catch(() => null);
}
