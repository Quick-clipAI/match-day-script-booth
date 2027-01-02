// lib/daily-gate.js  The background work runs ONCE a day, however often something knocks on the door.
// Every ping (the GitHub schedule, a browser, a script) first asks this gate; only the first one after 05:00 UTC each day gets through,
// so the day's matches are all over and API-Football's window still holds yesterday. A run that hit an API error may try again after 3 hours.
// Why: the old 10-minute schedule re-read the database about 144 times a day and used ~540 MB of Supabase egress every day.
export const DAILY_FROM_HOUR = 5;
export const RETRY_MS = 90 * 60 * 1000;
const KEY = 'daily:run';

/** -> { run: true } (and the slot is claimed) or { run: false, why }. `store` = guardStore. */
export async function claimDaily(store, { now = Date.now(), force = false } = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (!force) {
    if (new Date(now).getUTCHours() < DAILY_FROM_HOUR) return { run: false, why: `waits for ${String(DAILY_FROM_HOUR).padStart(2, '0')}:00 UTC` };
    let g = null; try { g = await store.get(KEY); } catch (e) { return { run: false, why: 'database not reachable (' + String(e && e.message || e).slice(0, 80) + '): nothing was asked of API-Football' }; }
    if (g && g.day === day && (g.ok || now - Number(g.t || 0) < RETRY_MS)) return { run: false, why: g.ok ? 'already ran today' : 'a run today is not finished: next try 90 minutes after it' };
  }
  try { await store.set(KEY, { day, t: now, ok: false }); } catch (e) { /* best effort */ }
  return { run: true, day };
}

export async function finishDaily(store, { now = Date.now(), ok } = {}) {
  const day = new Date(now).toISOString().slice(0, 10);
  try { await store.set(KEY, { day, t: now, ok: !!ok }); } catch (e) { /* best effort */ }
}
