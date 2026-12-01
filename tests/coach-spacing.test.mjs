import test from 'node:test'; import assert from 'node:assert/strict';
import { syncCoachWatch } from '../lib/coach-chain.js';
// the slow re-check (every club's coach) must not run back to back: at most one every 2 hours
const NOW = Date.parse('2026-12-01T05:00:00Z'); const asked = [];
const store = (logs) => ({ recentLogs: async () => logs, addLog: async () => { }, listCoachWatch: async () => [], clubIndex: async () => [{ league: 'EPL', club: 'Arsenal', last_season: 2026 }, { league: 'EPL', club: 'Chelsea', last_season: 2026 }],
  listTeamIds: async () => [{ league: 'EPL', club: 'Arsenal', api_team_id: 42 }, { league: 'EPL', club: 'Chelsea', api_team_id: 49 }],
  listCoaches: async () => [{ club: 'Arsenal', name: 'A', api_id: 1, as_of: '2026-10-01', locked: false }, { club: 'Chelsea', name: 'C', api_id: 2, as_of: '2026-10-01', locked: false }], upsertCoaches: async () => { } });
const getCoach = async id => { asked.push(id); return { response: [] }; };
test('a slow re-check 30 minutes ago blocks the next one', async () => {
  const logs = [{ kind: 'coach-watch', at: new Date(NOW - 30 * 60000).toISOString(), detail: { calls: 1, stale: 1 } }];
  const r = await syncCoachWatch(store(logs), { getCoach, now: NOW, room: 1 }); assert.equal(r.calls, 0); assert.equal(asked.length, 0);
});
test('after 2 hours the next one may run', async () => {
  const logs = [{ kind: 'coach-watch', at: new Date(NOW - 3 * 3600000).toISOString(), detail: { calls: 1, stale: 1 } }];
  const r = await syncCoachWatch(store(logs), { getCoach, now: NOW, room: 1 }); assert.equal(r.calls, 1);
});
