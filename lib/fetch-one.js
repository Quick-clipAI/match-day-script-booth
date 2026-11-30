// lib/fetch-one.js — "Fetch details now" for ONE finished match (the Matches tab), instead of waiting for the 20-minute job.
// Costs 1 API-Football request when the match already has its fixture id, 2 when the id must be looked up first (that request lists the day's fixtures).
// The free plan only answers for days close to today: an older day comes back as the API's own refusal, shown as it is.
import { compactDetail } from './match-detail.js';
import { findFixture, apiDate } from './sync-due.js';
import { inWindow } from './absentees.js';

const apiErrors = j => (j && j.errors && !Array.isArray(j.errors) ? Object.values(j.errors) : []).join('; ').slice(0, 200);

/** Returns { status, calls, left, message }.  status: 'have' | 'upcoming' | 'saved' | 'nodata' | 'nofixture' | 'refused' */
export async function fetchOneDetail(store, match, { getFixtures, getDetail, now = Date.now(), force = false } = {}) {
  if (match.status !== 'finished') return { status: 'upcoming', calls: 0, message: 'Details are fetched after full time. This match is not marked finished yet.' };
  if (!inWindow(match, now)) return { status: 'outside', calls: 0, message: `This match's day (${apiDate(match)}) is outside the free plan's date window, so API-Football would refuse it. No request was sent. Use the file import for it.` };
  const have = await store.getDetail(match.id).catch(() => null);
  if (have && have.data && !have.data.unavailable && !force) return { status: 'have', calls: 0, message: 'This match already has details.' };
  let calls = 0, left = null, fixtureId = have && have.api_fixture_id ? Number(have.api_fixture_id) : null;
  const done = async (r, ok = true) => { await store.addLog({ kind: 'detail-one', ok, summary: `${match.home} v ${match.away} (${match.date}): ${r.message} (${calls} request${calls === 1 ? '' : 's'})`, detail: { id: match.id, calls, left } }); return { ...r, calls, left }; };
  try {
    if (!fixtureId) {
      calls++; const j = await getFixtures(apiDate(match)); if (j && j.__left != null) left = j.__left;
      const e = apiErrors(j); if (e) return done({ status: 'refused', message: 'API-Football refused: ' + e }, false);
      const aliasMap = new Map((await store.listAliases().catch(() => [])).map(a => [a.alias, a.canonical]));
      const fx = findFixture((j && j.response) || [], match, aliasMap);
      if (!fx || !fx.fixture || !fx.fixture.id) return done({ status: 'nofixture', message: `API-Football has no fixture for this match on ${match.date}. The date may be wrong, or the competition is not covered.` }, false);
      fixtureId = Number(fx.fixture.id); await store.addDetailStubs([{ match_id: match.id, api_fixture_id: fixtureId }]);
    }
    calls++; const j = await getDetail(fixtureId); if (j && j.__left != null) left = j.__left;
    const e = apiErrors(j); if (e) return done({ status: 'refused', message: 'API-Football refused: ' + e }, false);
    const fx = j && j.response && j.response[0];
    const data = fx ? compactDetail(fx, new Date(now).toISOString()) : null;
    if (!data) return done({ status: 'nodata', message: 'API-Football sent no usable answer for this match.' }, false);
    if (have && have.data && have.data.absent) { data.absent = have.data.absent; data.absentAt = have.data.absentAt; }   // a re-fetch must not lose the absentees list
    await store.saveDetail(match.id, data);
    if (data.unavailable) return done({ status: 'nodata', message: 'API-Football has no events, line-ups or statistics for this match.' }, false);
    return done({ status: 'saved', message: `Saved: ${data.events.length} events, ${Object.keys(data.lineups).length} line-up(s), ${data.stats.length} statistics.` });
  } catch (err) { return done({ status: 'refused', message: String(err && err.message || err).slice(0, 160) }, false); }
}
