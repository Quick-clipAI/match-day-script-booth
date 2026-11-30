import test from 'node:test'; import assert from 'node:assert/strict';
import { fetchOneDetail } from '../lib/fetch-one.js';
const NOW = Date.parse('2026-11-30T12:00:00Z');
const mk = () => { const d = new Map(), logs = []; return { logs, d,
  getDetail: async id => d.get(id) || null, addDetailStubs: async r => r.forEach(x => d.set(x.match_id, { ...x, data: null })),
  saveDetail: async (id, data) => d.set(id, { ...(d.get(id) || {}), data }), listAliases: async () => [], addLog: async e => logs.push(e) }; };
const m = { id: 'x1', home: 'Arsenal', away: 'Chelsea', date: '2026-11-29', status: 'finished' };
const fx = { fixture: { id: 77 }, teams: { home: { id: 1, name: 'Arsenal' }, away: { id: 2, name: 'Chelsea' } }, events: [{ time: { elapsed: 5 }, team: { id: 1 }, player: { name: 'A' }, type: 'Goal', detail: 'Normal Goal' }], lineups: [], statistics: [], players: [] };
test('not finished costs nothing', async () => { const r = await fetchOneDetail(mk(), { ...m, status: 'scheduled' }, {}); assert.equal(r.status, 'upcoming'); assert.equal(r.calls, 0); });
test('looks up fixture then fetches: 2 requests', async () => {
  const s = mk(); let n = 0;
  const r = await fetchOneDetail(s, m, { getFixtures: async () => { n++; return { response: [fx], __left: 90 }; }, getDetail: async () => { n++; return { response: [fx], __left: 89 }; }, now: NOW });
  assert.equal(r.calls, 2); assert.equal(n, 2); assert.equal(r.left, 89); assert.ok(['saved', 'nodata'].includes(r.status)); assert.equal(s.logs.length, 1);
});
test('API refusal is shown plainly', async () => {
  const r = await fetchOneDetail(mk(), m, { getFixtures: async () => ({ errors: { plan: 'Free plans do not have access to this date' }, response: [] }), now: NOW });
  assert.equal(r.status, 'refused'); assert.match(r.message, /Free plans/); assert.equal(r.calls, 1);
});
test('no fixture found', async () => {
  const r = await fetchOneDetail(mk(), m, { getFixtures: async () => ({ response: [] }), now: NOW });
  assert.equal(r.status, 'nofixture');
});
test('outside the date window: no request at all', async () => {
  let n = 0; const r = await fetchOneDetail(mk(), { ...m, date: '2026-11-25' }, { getFixtures: async () => { n++; return {}; }, now: NOW });
  assert.equal(r.status, 'outside'); assert.equal(r.calls, 0); assert.equal(n, 0);
});
