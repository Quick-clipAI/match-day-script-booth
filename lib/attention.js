// lib/attention.js  One phone message when something needs the owner, not only when API-Football fails.
// Reads only stored data (no API requests). Sends when the list changes, and a reminder once a week while it stays the same.
import { apiProblem } from './api-alert.js';
import { computeCoachFlags } from './coach-flags.js';
import { nameMapOf, aliasMapOf } from './coach-canon.js';
import { notifyUser } from './push.js';
import { notifyAdminApp } from './admin-push.js';
import { guardStore } from './guard.js';

const WEEK = 7 * 864e5;

/** -> [{ key, text }], most important first. Pure: everything it needs is passed in. */
export function buildAttention({ logs = [], flags = [], report = null, daily = null, now = Date.now() }) {
  const out = [];
  const p = apiProblem(logs, now);
  if (p) out.push({ key: 'api', text: `API-Football is failing: ${p.reason}` });
  if (daily && daily.ok === false) out.push({ key: 'daily', text: `The daily update of ${daily.day} did not finish` });
  const closing = report ? report.closing : 0;
  if (closing) out.push({ key: 'closing', text: `${closing} match(es) can still be saved from API-Football for under a day` });
  if (flags.length) out.push({ key: 'coach', text: `${flags.length} club(s) where the line-up coach differs from our table` });
  const missed = report ? report.missed : 0;
  if (missed) out.push({ key: 'missed', text: `${missed} match(es) are past the API window and need a match file` });
  return out;
}

const sigOf = list => list.map(i => i.key + (i.key === 'coach' || i.key === 'missed' || i.key === 'closing' ? ':' + (i.text.match(/^\d+/) || [''])[0] : '')).join('|');

export async function checkAttention(store, env, { report = null, fetchImpl = fetch, now = Date.now() } = {}) {
  try {
    const gs = guardStore(env, fetchImpl);
    const since = new Date(now - 60 * 864e5).toISOString().slice(0, 10);
    const [logs, co, lu, al, cn, sp, daily] = await Promise.all([store.recentLogs(200), store.listCoaches(), store.lineupCoaches(since), store.listAliases(), store.listCoachNames(), store.listCoachSpells().catch(() => []), gs.get('daily:run')]);
    const flags = computeCoachFlags(co, lu, { aliasMap: aliasMapOf(al), nameMap: nameMapOf(cn), spells: sp });
    const list = buildAttention({ logs, flags, report, daily, now });
    if (!list.length) { await gs.set('attention:last', { sig: '', t: now }); return { sent: 0, items: 0 }; }
    const sig = sigOf(list), last = await gs.get('attention:last');
    if (last && last.sig === sig && now - Number(last.t || 0) < WEEK) return { sent: 0, items: list.length, quiet: true };
    await gs.set('attention:last', { sig, t: now });
    const title = list.length === 1 ? 'Creator Booth needs you' : `Creator Booth: ${list.length} things need you`;
    const body = list.slice(0, 3).map(i => i.text).join('. ') + (list.length > 3 ? ` (+${list.length - 3} more)` : '') + '. Open Admin.';
    let sent = (await notifyAdminApp(env, { title, body, url: '/admin.html', tag: 'attention' }, fetchImpl)).sent || 0;
    const uid = String(env.ADMIN_ALERT_USER_ID || '').trim();
    if (!sent && uid) sent = (await notifyUser(env, uid, { title, body, data: { type: 'attention', open: 'admin' } }, fetchImpl)).sent || 0;
    await store.addLog({ kind: 'attention', ok: true, summary: `Attention: ${list.map(i => i.text).join('; ')}. ${sent ? 'Phone notified.' : 'Phone could not be notified.'}`.slice(0, 400), detail: { items: list } });
    return { sent, items: list.length };
  } catch (e) { return { sent: 0, error: String(e && e.message || e).slice(0, 120) }; }
}
