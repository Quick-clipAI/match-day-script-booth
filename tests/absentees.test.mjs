import test from 'node:test'; import assert from 'node:assert/strict';
import { syncAbsentees, inWindow, absentRows } from '../lib/absentees.js';
const NOW = Date.parse('2026-11-30T20:00:00Z');
const mk = (matches, details) => { const logs = [];
  return { logs, recentLogs: async () => logs, addLog: async e => logs.unshift({ at: new Date(NOW).toISOString(), ...e }),
    listMatches: async () => matches, getDetail: async id => details.get(id) || null, saveDetail: async (id, data) => { details.get(id).data = data; } }; };
const m = (id, date) => ({ id, home: id, away: 'x', date, status: 'finished' });
const det = (fx, data = { v: 1, events: [] }) => ({ api_fixture_id: fx, data });
const inj = { response: [{ player: { name: 'B. Ede', type: 'Missing Fixture', reason: 'Hamstring Injury' }, team: { name: 'Depor' } }] };
test('window: yesterday..tomorrow only', () => { assert.ok(inWindow(m('a', '2026-11-29'), NOW)); assert.ok(!inWindow(m('a', '2026-11-28'), NOW)); assert.ok(!inWindow(m('a', '2026-12-02'), NOW)); });
test('oldest day first, never outside the window, max per run', async () => {
  const d = new Map([['sun', det(1)], ['mon', det(2)], ['old', det(3)]]);
  const asked = []; const s = mk([m('mon', '2026-11-30'), m('old', '2026-11-27'), m('sun', '2026-11-29')], d);
  const r = await syncAbsentees(s, { now: NOW, max: 1, getInjuries: async q => { asked.push(q.fixture); return inj; } });
  assert.deepEqual(asked, [1]); assert.equal(r.saved, 1); assert.equal(d.get('sun').data.absent[0].player, 'B. Ede'); assert.equal(d.get('old').data.absent, undefined);
});
test('asked once: an empty list counts as asked', async () => {
  const d = new Map([['sun', det(1)]]); const s = mk([m('sun', '2026-11-29')], d); let n = 0;
  await syncAbsentees(s, { now: NOW, getInjuries: async () => { n++; return { response: [] }; } });
  await syncAbsentees(s, { now: NOW, getInjuries: async () => { n++; return { response: [] }; } });
  assert.equal(n, 1); assert.deepEqual(d.get('sun').data.absent, []);
});
test('waits when few requests are left, pauses after an API error', async () => {
  const d = new Map([['sun', det(1)]]); const s = mk([m('sun', '2026-11-29')], d); let n = 0;
  s.logs.push({ at: new Date(NOW).toISOString(), kind: 'sync-details', detail: { left: 20 } });
  assert.equal((await syncAbsentees(s, { now: NOW, getInjuries: async () => { n++; return inj; } })).calls, 0);
  const s2 = mk([m('sun', '2026-11-29')], d);
  await syncAbsentees(s2, { now: NOW, getInjuries: async () => ({ errors: { plan: 'refused' } }) });
  assert.equal((await syncAbsentees(s2, { now: NOW + 600000, getInjuries: async () => { n++; return inj; } })).calls, 0); assert.equal(n, 0);
});
test('a match without saved details is skipped', async () => {
  const d = new Map([['sun', det(1, null)]]); const s = mk([m('sun', '2026-11-29')], d);
  assert.equal((await syncAbsentees(s, { now: NOW, getInjuries: async () => inj })).calls, 0);
});
test('absentRows keeps team, player, type, reason', () => assert.deepEqual(absentRows(inj), [{ team: 'Depor', player: 'B. Ede', type: 'Missing Fixture', reason: 'Hamstring Injury' }]));
