import test from 'node:test'; import assert from 'node:assert/strict';
import { syncDayFixtures } from '../lib/day-fixtures.js';
const NOW = Date.parse('2026-12-03T06:00:00Z');
const fx = (h, a, date, lg = 'La Liga', country = 'Spain') => ({ league: { name: lg, country }, teams: { home: { name: h }, away: { name: a } }, fixture: { date, id: 1, status: { short: 'NS' } } });
const mk = (matches, logs = []) => ({ logs, matches, recentLogs: async () => logs, addLog: async e => logs.unshift({ at: new Date(NOW).toISOString(), ...e }), listAliases: async () => [],
  listMatches: async f => matches.filter(m => (!f.league || m.league === f.league) && (!f.status || m.status === f.status)), upsertMatches: async rows => rows.forEach(r => { const i = matches.findIndex(m => m.id === r.id); matches[i] = r; }) });
const row = (id, home, away, date, extra = {}) => ({ id, league: 'LALIGA', home, away, date, status: 'scheduled', kickoff: null, ...extra });
test('a match played on another day than the schedule is moved, with its kick-off', async () => {
  const ms = [row('a', 'Barcelona', 'Atletico Madrid', '2027-02-07'), row('b', 'Getafe', 'Valencia', '2026-12-06')];
  const s = mk(ms); const asked = [];
  const r = await syncDayFixtures(s, { now: NOW, getFixtures: async d => { asked.push(d); return { response: d === '2026-12-03' ? [fx('Barcelona', 'Atletico Madrid', '2026-12-03T20:00:00+00:00')] : [] }; } });
  assert.deepEqual(asked, ['2026-12-03', '2026-12-04']); assert.equal(r.moved, 1);
  assert.equal(ms[0].date, '2026-12-03'); assert.equal(Date.parse(ms[0].kickoff), Date.parse('2026-12-03T20:00:00Z')); assert.equal(ms[1].date, '2026-12-06');
});
test('only once a day, only from the morning hour, a failure waits 3 hours', async () => {
  const s = mk([row('a', 'Barcelona', 'Atletico Madrid', '2026-12-03')]); let n = 0; const g = async () => { n++; return { response: [] }; };
  assert.equal((await syncDayFixtures(s, { now: Date.parse('2026-12-03T03:00:00Z'), getFixtures: g })).calls, 0);
  assert.equal((await syncDayFixtures(s, { now: NOW, getFixtures: g })).calls, 2);
  assert.equal((await syncDayFixtures(s, { now: NOW + 3600000, getFixtures: g })).calls, 0); assert.equal(n, 2);
  const s2 = mk([]); await syncDayFixtures(s2, { now: NOW, getFixtures: async () => ({ errors: { plan: 'refused' } }) });
  assert.equal((await syncDayFixtures(s2, { now: NOW + 3600000, getFixtures: g })).calls, 0);
  assert.equal((await syncDayFixtures(s2, { now: NOW + 4 * 3600000, getFixtures: g })).calls, 2);
});
test('a match the bank has no row for is reported, not invented; other leagues are ignored', async () => {
  const ms = [row('a', 'Getafe', 'Valencia', '2026-12-06')]; const s = mk(ms);
  const r = await syncDayFixtures(s, { now: NOW, getFixtures: async d => ({ response: d === '2026-12-03' ? [fx('Girona', 'Elche', '2026-12-03T19:00:00+00:00'), fx('Foo', 'Bar', '2026-12-03T19:00:00+00:00', 'Nowhere League', 'Nowhere')] : [] }) });
  assert.equal(r.unknown, 1); assert.equal(ms.length, 1); assert.match(s.logs[0].summary, /Girona v Elche/);
});
test('same day and same kick-off changes nothing', async () => {
  const ms = [row('a', 'Getafe', 'Valencia', '2026-12-03', { kickoff: '2026-12-03T18:30:00+00:00' })]; const s = mk(ms);
  const r = await syncDayFixtures(s, { now: NOW, getFixtures: async d => ({ response: d === '2026-12-03' ? [fx('Getafe', 'Valencia', '2026-12-03T18:30:00+00:00')] : [] }) });
  assert.equal(r.moved, 0); assert.equal(s.logs[0].detail.moved.length, 0);
});
