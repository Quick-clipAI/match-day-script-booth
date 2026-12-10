import test from 'node:test';
import assert from 'node:assert/strict';
import { suspensionOf, pausedError, notePaused, clearPause, PAUSE_MS } from '../lib/api-breaker.js';
import { memoryStore } from '../lib/guard.js';

test('finds the suspension text in every answer shape', () => {
  assert.match(suspensionOf({ errors: { access: 'Your account is suspended, check on https://dashboard.api-football.com.' } }), /suspended/);
  assert.match(suspensionOf({ errors: ['Your account is suspended'] }), /suspended/);
  assert.equal(suspensionOf({ errors: [], response: [] }), '');
  assert.equal(suspensionOf({ errors: { rateLimit: 'Too many requests' } }), '');
  assert.equal(suspensionOf(null), '');
});

test('pauses after a suspension, resumes after the pause, and can be cleared', async () => {
  const store = memoryStore(); let t = 1_000_000;
  const o = { env: {}, store, now: () => t };
  assert.equal(await pausedError(o), null);
  await notePaused('Your account is suspended, check on https://dashboard.api-football.com.', o);
  const e = await pausedError(o);
  assert.ok(e); assert.match(e.message, /Your account is suspended/); assert.match(e.message, /not asking again until/);
  t += PAUSE_MS + 1; assert.equal(await pausedError(o), null);
  t = 1_000_000; await notePaused('x suspended', o); assert.ok(await pausedError(o));
  await clearPause(o); assert.equal(await pausedError(o), null);
});
