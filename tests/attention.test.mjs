import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAttention } from '../lib/attention.js';
const now = Date.parse('2026-12-26T06:00:00Z');
test('nothing wrong -> empty list', () => assert.deepEqual(buildAttention({ now }), []));
test('lists everything that needs the owner, API first', () => {
  const l = buildAttention({ now, logs: [{ at: '2026-12-26T05:00:00Z', kind: 'sync-due', ok: true, summary: 'x — Your account is suspended, check on https://dashboard.api-football.com.' }], flags: [{}, {}, {}], report: { closing: 2, missed: 44 }, daily: { day: '2026-12-26', ok: false } });
  assert.deepEqual(l.map(i => i.key), ['api', 'daily', 'closing', 'coach', 'missed']);
  assert.match(l[3].text, /^3 club/); assert.match(l[4].text, /^44 match/);
});
