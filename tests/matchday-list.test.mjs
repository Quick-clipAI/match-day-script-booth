import test from 'node:test'; import assert from 'node:assert/strict';
import { createMemoryStore } from '../lib/bank-store.js';
import { matchdayBriefing } from '../lib/bank-context.js';
const mk = (i, date, kick) => ({ id: 'EPL|2026|t' + i + '|u' + i, league: 'EPL', comp_name: 'Premier League', season: 2026, round: 'Matchday 14', date, time: null, kickoff: kick || null, home: 'Team' + i, away: 'Opp' + i, hg: null, ag: null, status: 'scheduled' });
test('the briefing lists EVERY fixture of the match day (not only the ten detailed ones), reads details only by id', async () => {
  const s = createMemoryStore();
  await s.upsertMatches([...Array.from({ length: 12 }, (_, i) => mk(i, '2026-12-05', '2026-12-05T15:00:00+00:00')), mk(20, '2026-12-06')]);
  let byId = 0, like = 0; const lb = s.listDetailsByIds, ll = s.listDetailsLike;
  s.listDetailsByIds = async x => { byId++; return lb(x); }; s.listDetailsLike = async x => { like++; return ll(x); };
  const r = await matchdayBriefing('2026-12-05', s, null);
  assert.match(r.text, /ALL 12 FIXTURES ON 2026-12-05 \(TODAY\)/); assert.match(r.text, /Team11 v Opp11 15:00 UTC/); assert.match(r.text, /ALL 1 FIXTURES ON 2026-12-06/);
  assert.match(r.text, /10 of 13 shown in detail/); assert.equal(byId, 1); assert.equal(like, 0);
});
test('when nothing is stored for today it says the list is the next match day', async () => {
  const s = createMemoryStore(); await s.upsertMatches([mk(1, '2026-12-07')]);
  assert.match((await matchdayBriefing('2026-12-05', s, ['EPL'])).text, /no fixtures are stored for today/);
});
