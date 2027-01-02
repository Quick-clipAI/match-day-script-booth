// Runs daily from Vercel Cron (vercel.json) and on demand from the admin page ("Run sync now").
// Auth: Vercel sends  Authorization: Bearer <CRON_SECRET>  when that env var exists.
import { storeFromEnv } from '../lib/bank-store.js';
import { runSync, safeEq } from '../lib/sync-run.js';
import { checkAdminKey, guardStore } from '../lib/guard.js';
import { syncDue, queueMissingStubs } from '../lib/sync-due.js';
import { syncDayFixtures } from '../lib/day-fixtures.js';
import { claimDaily, finishDaily } from '../lib/daily-gate.js';
import { setApiDeadline } from '../lib/api-budget.js';
import { injuriesGetter, injuriesBatchGetter, fixturesGetter, detailGetter, detailBatchGetter, seasonFixturesGetter } from '../lib/apisports.js';
import { syncDetails } from '../lib/match-detail.js';
import { fdRefresh } from '../lib/fd-scorers.js';
import { fdFillResults } from '../lib/fd-results.js';
import { checkApiAlert, API_FAIL } from '../lib/api-alert.js';
import { checkAttention } from '../lib/attention.js';
import { syncAbsentees } from '../lib/absentees.js';
import { backfillIds } from '../lib/backfill-ids.js';
import { coverageWatch, logWatch } from '../lib/coverage-watch.js';


export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // ?mode=due : check matches that should be over by now. Safe to leave open: it only ever reads the matches we already
  // store, makes at most 2 API requests per run, and will not ask for the same date again within 25 minutes.
  // ?mode=health : is the database answering? One tiny read. 200 = yes, 503 = no (the schedule in .github/workflows/health.yml turns a 503 into a red run).
  if (req.query && req.query.mode === 'health') {
    try { const g = await guardStore(process.env).get('daily:run'); return res.status(200).json({ ok: true, db: 'ok', lastDailyRun: g && g.day || null, lastDailyOk: g ? !!g.ok : null }); }
    catch (e) { return res.status(503).json({ ok: false, db: 'down', error: String(e && e.message || e).slice(0, 200) }); }
  }
  if (req.query && req.query.mode === 'due') {
    const { store, error } = storeFromEnv();
    if (error) return res.status(500).json({ error });
    // Open to everyone, so the gate lets only ONE run through per day (after 05:00 UTC); a call with the cron secret and force=1 may run again.
    const dueSecret = (process.env.CRON_SECRET || '').trim(), dueBearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const forced = !!(dueSecret && dueBearer && safeEq(dueBearer, dueSecret) && req.query.force === '1');
    const gate = await claimDaily(guardStore(process.env), { force: forced });
    if (!gate.run) return res.status(200).json({ ok: true, skipped: gate.why });
    let dailyOk = false;
    try {
      const key = (process.env.API_SPORTS_KEY || '').trim();
      setApiDeadline(Date.now() + 46000);      // a pass ends before Vercel's 60 s limit
      const sums = [];
      const step = async (name, fn) => { try { const r = await fn(); sums.push(String(r && r.summary || '')); return r || {}; } catch (e) { const m = name + ' failed: ' + String(e && e.message || e).slice(0, 120); sums.push(m); return { summary: m, calls: 0 }; } };
      // 1) the open matches and today's/tomorrow's list (moved days and kick-offs), 2) results of matches that are over,
      // 3) their line-ups, events and stats (up to 20 per request), 4) who is absent (up to 20 per request). Nothing else asks API-Football.
      const dy = await step('morning check', () => syncDayFixtures(store, { getFixtures: fixturesGetter(key) }));
      const r = await step('results', () => syncDue(store, { getFixtures: fixturesGetter(key) }));
      const qd = await step('queueing', () => queueMissingStubs(store, { getFixtures: fixturesGetter(key) }));
      // The free plan refuses `ids` ("Free plans do not have access to the Ids parameter"), so one request = one match. Requests are spread
      // at least 7 s apart and the pass stops before the 60 s limit; what is left is continued by the next ping (every 2 hours, see due-sync.yml).
      const batch = process.env.API_IDS_BATCH === '1';
      const d = await step('details', () => syncDetails(store, { getDetail: detailGetter(key), getDetailBatch: batch ? detailBatchGetter(key) : undefined, max: 8 }));
      const ab = await step('absentees', () => syncAbsentees(store, { getInjuries: injuriesGetter(key), getInjuriesBatch: batch ? injuriesBatchGetter(key) : undefined, max: 6 }));
      let fd = { summary: 'off' };      // other free providers, each with its own quota: once a day too
      try { const fk = (process.env.FOOTBALL_DATA_API_KEY || '').trim(); if (fk) fd = await fdRefresh(store, { key: fk, max: 1, pauseMs: 0 }); } catch (e) { fd = { summary: 'football-data failed: ' + String(e && e.message || e).slice(0, 120) }; }
      let fr = { summary: 'off' };
      try { const fk = (process.env.FOOTBALL_DATA_API_KEY || '').trim(); if (fk) fr = await fdFillResults(store, { key: fk, today: new Date().toISOString().slice(0, 10) }); } catch (e) { fr = { summary: 'football-data results failed: ' + String(e && e.message || e).slice(0, 120) }; }
      let cv = { summary: 'skipped' };      // no API requests, only reads what is stored
      try { const rep = await coverageWatch(store); await logWatch(store, rep); cv = { summary: `${rep.closing} closing, ${rep.missed} past the window, ${rep.open} open` }; } catch (e) { cv = { summary: 'coverage watch failed: ' + String(e && e.message || e).slice(0, 120) }; }
      let al = { alerted: false };
      try { al = await checkApiAlert(store, process.env); } catch (e) { /* alerts never break the sync */ }
      let rep = null; try { rep = await coverageWatch(store); } catch (e) { /* the attention check works without it */ }
      dailyOk = !sums.some(x => API_FAIL.test(x) || /supabase|\b402\b|restricted|fetch failed|database|minute budget|paused/i.test(x));
      if (d.more || ab.more) dailyOk = false;      // more matches are waiting than this pass could ask for: the next ping continues
      await finishDaily(guardStore(process.env), { ok: dailyOk });
      let at = { sent: 0 }; try { at = await checkAttention(store, process.env, { report: rep }); } catch (e) { /* never breaks the sync */ }
      return res.status(200).json({ ok: true, daily: dailyOk, morning: dy.summary, results: r.summary, queued: qd.summary, details: d.summary, absentees: ab.summary, scorers: fd.summary, fdResults: fr.summary, coverage: cv.summary, alert: al.alerted ? 'sent' : 'none', attention: at.items || 0, attentionSent: at.sent || 0 });
    } catch (e) { await finishDaily(guardStore(process.env), { ok: false }); return res.status(500).json({ error: String(e && e.message || e).slice(0, 200) }); }
  }
  const secret = (process.env.CRON_SECRET || '').trim();
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let ok = !!(secret && bearer && safeEq(bearer, secret));
  if (!ok && req.headers['x-admin-key']) {       // the admin key goes through the same wrong-key time-outs as /api/admin
    const gate = await checkAdminKey(req, process.env);
    if (!gate.ok) { if (gate.retryAfter) res.setHeader('Retry-After', String(gate.retryAfter)); return res.status(gate.status === 500 ? 500 : gate.status).json({ error: gate.error }); }
    ok = true;
  }
  if (!ok) return res.status(401).json({ error: 'Not allowed' });
  const { store, error } = storeFromEnv();
  if (error) return res.status(500).json({ error });
  // ?mode=backfill&league=UCL&season=2026 : ONE request that queues every finished match of that season for details
  if (req.query && req.query.mode === 'backfill') {
    try { const r = await backfillIds(store, { getSeasonFixtures: seasonFixturesGetter((process.env.API_SPORTS_KEY || '').trim()), league: String(req.query.league || 'UCL').toUpperCase(), season: Number(req.query.season) }); return res.status(200).json({ ok: !r.error, ...r }); }
    catch (e) { return res.status(500).json({ error: String(e && e.message || e).slice(0, 200) }); }
  }
  try {
    const out = await runSync(store);
    return res.status(200).json({ ok: !!(out.api.ok || (out.openfootball && out.openfootball.ok)), api: out.api.summary, openfootball: out.openfootball.summary });
  } catch (e) {
    try { await store.addLog({ kind: 'sync', ok: false, summary: 'Daily sync crashed: ' + String(e && e.message || e).slice(0, 300) }); } catch (_) { /* nothing more to do */ }
    return res.status(500).json({ error: String(e && e.message || e) });
  }
}
