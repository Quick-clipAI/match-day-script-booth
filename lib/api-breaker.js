// lib/api-breaker.js  Stops asking API-Football while its answer says the account is suspended.
// Every job used to keep knocking on a suspended key (many calls an hour); that cannot help and may make a block last longer.
// After one "suspended" answer nothing is sent for PAUSE_MS; then the next call goes through as the test. The Admin button
// "Run the daily update now" clears the pause at once, for when the account was fixed on the dashboard.
import { guardStore } from './guard.js';

const KEY = 'api-suspended';
export const PAUSE_MS = 3 * 3600 * 1000;

/** The suspension text in an API-Football answer, or ''. */
export function suspensionOf(data) {
  if (!data || typeof data !== 'object') return '';
  const parts = [];
  const e = data.errors;
  if (e && typeof e === 'object') for (const v of (Array.isArray(e) ? e : Object.values(e))) parts.push(String(v));
  if (typeof data.message === 'string') parts.push(data.message);
  if (data.api && typeof data.api.error === 'string') parts.push(data.api.error);
  const hit = parts.find(p => /suspend/i.test(p));
  return hit ? hit.slice(0, 160) : '';
}

const hhmm = ms => new Date(ms).toISOString().slice(11, 16) + ' UTC';

/** -> null when calls may go ahead, else the Error to throw (its text still carries "Your account is suspended"). */
export async function pausedError({ env = process.env, store = guardStore(env), now = () => Date.now() } = {}) {
  let rec = null; try { rec = await store.get(KEY); } catch (e) { rec = null; }
  if (!rec || !(rec.until > now())) return null;
  return new Error(`${rec.reason || 'Your account is suspended, check on https://dashboard.api-football.com.'} (paused, not asking again until ${hhmm(rec.until)})`);
}

export async function notePaused(reason, { env = process.env, store = guardStore(env), now = () => Date.now() } = {}) {
  const until = now() + PAUSE_MS;
  try { await store.set(KEY, { until, reason, at: now() }); } catch (e) { /* best effort */ }
  return until;
}

export async function clearPause({ env = process.env, store = guardStore(env) } = {}) {
  try { await store.set(KEY, { until: 0 }); } catch (e) { /* best effort */ }
}
