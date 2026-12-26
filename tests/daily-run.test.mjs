import test from 'node:test';
import assert from 'node:assert/strict';
import { claimDaily, finishDaily, RETRY_MS } from '../lib/daily-gate.js';
import { memoryStore } from '../lib/guard.js';
import { syncAbsentees } from '../lib/absentees.js';

const at = (h, d = '2026-12-12') => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00Z`);

test('one run a day, after 05:00 UTC; an error allows one retry 3 hours later; force always runs', async () => {
  const s = memoryStore();
  assert.equal((await claimDaily(s, { now: at(3) })).run, false);          // too early
  assert.equal((await claimDaily(s, { now: at(5) })).run, true);
  assert.equal((await claimDaily(s, { now: at(5) + 60000 })).run, false);   // a second ping while it runs
  await finishDaily(s, { now: at(5), ok: false });
  assert.equal((await claimDaily(s, { now: at(6) })).run, false);          // too soon after an error
  assert.equal((await claimDaily(s, { now: at(5) + RETRY_MS + 1 })).run, true);
  await finishDaily(s, { now: at(9), ok: true });
  assert.equal((await claimDaily(s, { now: at(20) })).run, false);          // done for today
  assert.equal((await claimDaily(s, { now: at(20), force: true })).run, true);
  assert.equal((await claimDaily(s, { now: at(6, '2026-12-13') })).run, true);   // the next day
});

test('absentees: one batch request for several matches, each match gets its own list', async () => {
  const day = '2026-12-12', now = Date.parse(day + 'T06:00:00Z');
  const matches = [1, 2, 3].map(i => ({ id: 'EPL|2026|h' + i + '|a' + i, home: 'H' + i, away: 'A' + i, date: '2026-12-11', status: 'finished' }));
  const details = new Map(matches.map((m, i) => [m.id, { match_id: m.id, api_fixture_id: 100 + i, data: { v: 1 } }]));
  const logs = [];
  const store = {
    async recentLogs() { return []; }, async listMatches() { return matches; },
    async getDetail(id) { return details.get(id) || null; },
    async saveDetail(id, data) { details.get(id).data = data; },
    async addLog(l) { logs.push(l); },
  };
  let calls = 0, asked = null;
  const getInjuriesBatch = async ids => { calls++; asked = ids; return { errors: [], response: [{ team: { name: 'T' }, player: { name: 'P1', type: 'Missing Fixture', reason: 'Knee Injury' }, fixture: { id: 100 } }] }; };
  const r = await syncAbsentees(store, { getInjuriesBatch, now });
  assert.equal(calls, 1); assert.deepEqual(asked, [100, 101, 102]);
  assert.equal(r.saved, 3);
  assert.equal(details.get(matches[0].id).data.absent.length, 1);
  assert.deepEqual(details.get(matches[1].id).data.absent, []);       // asked, nobody listed
});

test('absentees: an API error saves nothing and costs one request', async () => {
  const now = Date.parse('2026-12-12T06:00:00Z');
  const m = { id: 'EPL|2026|h|a', home: 'H', away: 'A', date: '2026-12-11', status: 'finished' };
  const d = { match_id: m.id, api_fixture_id: 5, data: { v: 1 } };
  const store = { async recentLogs() { return []; }, async listMatches() { return [m]; }, async getDetail() { return d; }, async saveDetail() { throw new Error('must not save'); }, async addLog() {} };
  const r = await syncAbsentees(store, { getInjuriesBatch: async () => ({ errors: { plan: 'Free plans cannot use ids' }, response: [] }), now });
  assert.equal(r.saved, 0); assert.equal(r.calls, 1); assert.equal(r.errors.length, 1);
});

test('a database that cannot be read means no run and nothing asked of the API', async () => {
  const bad = { get: async () => { throw new Error('Supabase 402: restricted'); }, set: async () => {} };
  const r = await claimDaily(bad, { now: at(6) });
  assert.equal(r.run, false); assert.match(r.why, /database not reachable/);
});
