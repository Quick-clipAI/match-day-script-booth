// lib/api-budget.js  One shared per-minute budget for EVERY call to API-Football (cron jobs, admin buttons, the public football proxy).
// API-Football's free plan allows 10 requests a minute and its firewall may block the key or the IP, temporarily or for good, after
// repeated bursts. Every call first takes a slot here: at most `max` calls in any rolling 60 seconds, counted across all running
// copies of the server (state lives in the security_state table; memory is the fallback, as in lib/guard.js).
import { guardStore } from './guard.js';

const KEY = 'api-rpm', WINDOW = 60000;
export const CRON_MAX = 6;       // jobs may use up to 6 of the 10 calls a minute
export const MIN_GAP_MS = 7000;  // and never two calls closer than 7 s: requests are spread out, never a burst (about 8 a minute at most)
let deadlineAt = Infinity;       // a run that must end before the function time limit sets this; a slot that would need waiting past it is refused
export const setApiDeadline = ms => { deadlineAt = ms; };
export const PUBLIC_MAX = 4;     // the public proxy only gets a slot while 4 or fewer were used in the last minute: jobs keep their share

/** -> { ok: true, waited } once a slot is taken, or { ok: false, retryAfter } when none frees up within `waitMs`. */
export async function takeApiSlot({ env = process.env, store = guardStore(env), now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)), max = CRON_MAX, waitMs = 25000, gap = waitMs > 0 ? MIN_GAP_MS : 0 } = {}) {
  const start = now();
  for (;;) {
    const t = now();
    let rec = null; try { rec = await store.get(KEY); } catch (e) { rec = null; }
    const live = ((rec && rec.t) || []).filter(x => t - x < WINDOW);
    const gapWait = gap && live.length ? Math.max(0, Math.max(...live) + gap - t) : 0;
    if (gapWait > 0) {
      if (t - start + gapWait > waitMs || t + gapWait > deadlineAt) return { ok: false, retryAfter: Math.max(1, Math.ceil(gapWait / 1000)) };
      await sleep(gapWait + 20); continue;
    }
    if (live.length < max) { live.push(t); try { await store.set(KEY, { t: live }); } catch (e) { /* the budget is best effort */ } return { ok: true, waited: t - start }; }
    const free = live[0] + WINDOW - t;                       // when the oldest call leaves the window
    if (t - start + free > waitMs || t + free > deadlineAt) return { ok: false, retryAfter: Math.max(1, Math.ceil(free / 1000)) };
    await sleep(Math.min(free + 50, 5000));
  }
}
