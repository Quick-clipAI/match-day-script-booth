import assert from 'node:assert/strict';
import { findGaps, coverageOf, guessedDate } from '../lib/bank-core.js';
const M = (id, extra = {}) => ({ id, status: 'scheduled', date: '2026-11-26', hg: null, ag: null, ...extra });
const ms = [M('a'), M('b', { note: 'date provisional (round date)' }), M('c', { note: 'date provisional (round date)', kickoff: '2026-11-26T18:00:00Z' }), M('d', { date: '2026-12-10' }), M('e', { status: 'finished', hg: 1, ag: 0 })];
assert.deepEqual(findGaps(ms, '2026-11-29').map(m => m.id), ['a', 'c'], 'a guessed date is no gap; a provisional one with a known kick-off still is');
assert.equal(coverageOf(ms, null, '2026-11-29').gaps, 2);
assert.ok(guessedDate(ms[1]) && !guessedDate(ms[0]));
console.log('gaps tests ok');
