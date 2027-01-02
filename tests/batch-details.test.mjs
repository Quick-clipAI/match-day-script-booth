// node tests/batch-details.test.mjs
import assert from 'node:assert/strict';
import { createMemoryStore } from '../lib/bank-store.js';
import { syncDetails } from '../lib/match-detail.js';
import { takeApiSlot } from '../lib/api-budget.js';
let n = 0; const t = async (name, fn) => { try { await fn(); n++; } catch (e) { console.log('FAIL', name, e.stack); process.exitCode = 1; } };
const NOW = Date.parse('2026-12-05T12:00:00Z');
const fxOf = id => ({ fixture: { id, date: '2026-12-05T15:00:00+00:00', status: { short: 'FT' } }, teams: { home: { id: 1, name: 'A' }, away: { id: 2, name: 'B' } }, goals: { home: 1, away: 0 }, events: [], lineups: [], statistics: [], players: [] });
const inWindow = (s, ids) => { s.listMatches = async () => ids.map(i => ({ id: 'EPL|2026|t' + i + '|u' + i })); return s; };   // the matches the API window still covers
const stubs = ids => ids.map(i => ({ match_id: 'EPL|2026|t' + i + '|u' + i, api_fixture_id: i }));
await t('six matches are read with ONE request (ids), each saved under its own match', async () => {
  const s = inWindow(createMemoryStore(), [1, 2, 3, 4, 5, 6]); await s.addDetailStubs(stubs([1, 2, 3, 4, 5, 6]));
  const asked = []; const r = await syncDetails(s, { leagues: null, now: NOW, max: 20, getDetail: async () => assert.fail('single'), getDetailBatch: async ids => { asked.push(ids); return { response: ids.map(fxOf) }; } });
  assert.equal(r.calls, 1); assert.equal(r.saved + r.unavailable, 6); assert.equal(asked.length, 1); assert.equal(asked[0].length, 6);
  assert.ok(await s.getDetail('EPL|2026|t4|u4'));
});
await t('a match missing from the batch answer is asked on its own; a refused batch falls back to single requests', async () => {
  const s = inWindow(createMemoryStore(), [1, 2, 5, 6]); await s.addDetailStubs(stubs([1, 2]));
  const single = []; const r = await syncDetails(s, { leagues: null, now: NOW, max: 20, getDetailBatch: async () => ({ response: [fxOf(1)] }), getDetail: async id => { single.push(id); return { response: [fxOf(id)] }; } });
  assert.deepEqual(single, [2]); assert.equal(r.calls, 2);
  const s2 = inWindow(createMemoryStore(), [5, 6]); await s2.addDetailStubs(stubs([5, 6])); const single2 = [];
  const r2 = await syncDetails(s2, { leagues: null, now: NOW, max: 20, getDetailBatch: async () => ({ errors: { plan: 'ids is not available on your plan' }, response: [] }), getDetail: async id => { single2.push(id); return { response: [fxOf(id)] }; } });
  assert.equal(single2.length, 2); assert.match(r2.summary, /batch refused/);
});
await t('the minute budget: 8 calls pass, the 9th waits until the oldest leaves the window, public calls never wait', async () => {
  let clock = 1000; const mem = new Map(); const store = { get: async k => mem.get(k) || null, set: async (k, v) => { mem.set(k, v); } };
  const opts = (o = {}) => ({ store, now: () => clock, sleep: async ms => { clock += ms; }, max: 8, gap: 0, ...o });
  for (let i = 0; i < 8; i++) assert.equal((await takeApiSlot(opts())).ok, true);
  const no = await takeApiSlot(opts()); assert.equal(no.ok, false, 'a job does not wait longer than 25 s'); assert.ok(no.retryAfter > 25);
  const w = await takeApiSlot(opts({ waitMs: 90000 })); assert.equal(w.ok, true); assert.ok(clock >= 1000 + 60000, 'waited for the window');
  clock = 1000000; mem.clear(); for (let i = 0; i < 4; i++) await takeApiSlot(opts());
  const p = await takeApiSlot(opts({ max: 4, waitMs: 0 })); assert.equal(p.ok, false); assert.ok(p.retryAfter >= 1);
  const far = await takeApiSlot(opts({ waitMs: 1000, max: 4 })); assert.equal(far.ok, false);
});
console.log(n + ' batch-details tests passed');

await t('calls are spread out: two job calls are at least 7 s apart, the public proxy is never delayed by that', async () => {
  let clock = 5000000; const mem = new Map(); const store = { get: async k => mem.get(k) || null, set: async (k, v) => { mem.set(k, v); } };
  const o = (x = {}) => ({ store, now: () => clock, sleep: async ms => { clock += ms; }, ...x });
  const t0 = clock; assert.equal((await takeApiSlot(o())).ok, true);
  assert.equal((await takeApiSlot(o())).ok, true); assert.ok(clock - t0 >= 7000, 'the second waited for the gap');
  const quick = await takeApiSlot(o({ max: 4, waitMs: 0 })); assert.equal(quick.ok, true);
  const { setApiDeadline } = await import('../lib/api-budget.js'); setApiDeadline(clock + 3000);
  assert.equal((await takeApiSlot(o())).ok, false, 'a call that would wait past the deadline is refused'); setApiDeadline(Infinity);
});
await t('details only ask for matches inside the API window', async () => {
  const s = createMemoryStore(); await s.addDetailStubs(stubs([1, 2, 3]));
  s.listMatches = async () => [{ id: 'EPL|2026|t2|u2' }];          // only match 2 is today +/- 1 day
  const asked = []; const r = await syncDetails(s, { leagues: null, now: NOW, max: 20, getDetail: async id => { asked.push(id); return { response: [fxOf(id)] }; } });
  assert.deepEqual(asked, [2]); assert.equal(r.more, false);
  const s2 = createMemoryStore(); await s2.addDetailStubs(stubs([1, 2, 3])); s2.listMatches = async () => [1, 2, 3].map(i => ({ id: 'EPL|2026|t' + i + '|u' + i }));
  const r2 = await syncDetails(s2, { leagues: null, now: NOW, max: 2, getDetail: async id => ({ response: [fxOf(id)] }) });
  assert.equal(r2.calls, 2); assert.equal(r2.more, true);      // one more waits for the next pass
});
