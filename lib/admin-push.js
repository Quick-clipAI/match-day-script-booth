// lib/admin-push.js — Web Push (RFC 8030 + RFC 8291 aes128gcm + RFC 8292 VAPID) to the installed CB Admin app, with no dependencies.
// Why: a notification sent to the main Creator Booth app (Firebase) opens that app. A Web Push subscription made INSIDE the installed admin app
// is delivered to the admin app itself, and tapping it opens the admin app on the page named in the notification.
// The CB Admin Android app (a shell around admin.html) cannot use Web Push, so it registers its own Firebase token (table admin_device_tokens) and is
// sent a normal Firebase notification; tapping it opens CB Admin. Both ways are sent to; the main Creator Booth app is only the fallback (see callers).
// Env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (base64url, made once), VAPID_SUBJECT (mailto: or https: address). Table: admin_push_subs.
import crypto from 'node:crypto';
import { parseServiceAccount, sendPush } from './push.js';

const b64u = b => Buffer.from(b).toString('base64url');
const unb64u = s => Buffer.from(String(s), 'base64url');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const hkdf = (salt, ikm, info, len) => { const prk = hmac(salt, ikm); return hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, len); };

/** One-time key pair for the server (base64url). */
export function makeVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }), prv = privateKey.export({ format: 'jwk' });
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(pub.x), unb64u(pub.y)])), privateKey: prv.d };
}

/** VAPID Authorization header for a push service endpoint. */
export function vapidHeader(endpoint, env, now = Date.now()) {
  const pub = unb64u(env.VAPID_PUBLIC_KEY), d = String(env.VAPID_PRIVATE_KEY);
  const key = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'mailto:admin@creator-booth.vercel.app' }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

/** Encrypts a payload for one subscription (RFC 8291). `rnd` is injectable for tests. */
export function encryptPayload(sub, payload, rnd = {}) {
  const uaPub = unb64u(sub.p256dh), auth = unb64u(sub.auth);
  const ecdh = rnd.ecdh || crypto.createECDH('prime256v1'); if (!rnd.ecdh) ecdh.generateKeys();
  const asPub = ecdh.getPublicKey(), salt = rnd.salt || crypto.randomBytes(16);
  const secret = ecdh.computeSecret(uaPub);
  const ikm = hkdf(auth, secret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plain = Buffer.concat([Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload)), Buffer.from([2])]);   // 0x02 = last record
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), enc = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, enc]);
}

/** Sends one push. -> { ok, gone, status } (gone = the subscription is dead and should be deleted). */
export async function sendWebPush(sub, payload, env, fetchImpl = fetch) {
  const r = await fetchImpl(sub.endpoint, { method: 'POST', headers: { Authorization: vapidHeader(sub.endpoint, env), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' }, body: encryptPayload(sub, payload) });
  return { ok: r.ok, gone: r.status === 404 || r.status === 410, status: r.status };
}

const rest = (env, path, init = {}, fetchImpl = fetch) => fetchImpl(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1' + path, { ...init, headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'Content-Type': 'application/json', ...(init.headers || {}) } });
export const pushConfigured = env => !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);

export async function saveAdminSub(env, sub, ua = '', fetchImpl = fetch) {
  if (!sub || !/^https:\/\//.test(String(sub.endpoint || '')) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return { ok: false, error: 'That subscription is not valid.' };
  const r = await rest(env, '/admin_push_subs?on_conflict=endpoint', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ endpoint: String(sub.endpoint).slice(0, 1000), p256dh: sub.keys.p256dh, auth: sub.keys.auth, ua: String(ua).slice(0, 200) }) }, fetchImpl);
  return r.ok ? { ok: true } : { ok: false, error: 'Could not save: ' + (await r.text().catch(() => '')).slice(0, 140) };
}
export async function removeAdminSub(env, endpoint, fetchImpl = fetch) {
  const r = await rest(env, '/admin_push_subs?endpoint=eq.' + encodeURIComponent(endpoint), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }, fetchImpl); return { ok: r.ok };
}
export async function countAdminSubs(env, fetchImpl = fetch) {
  if (!env.SUPABASE_URL) return 0; const r = await rest(env, '/admin_push_subs?select=endpoint', {}, fetchImpl); const j = r.ok ? await r.json().catch(() => []) : []; return Array.isArray(j) ? j.length : 0;
}

export async function saveAdminToken(env, token, ua = '', fetchImpl = fetch) {
  if (!/^[\w:.\-]{20,4096}$/.test(String(token || ''))) return { ok: false, error: 'Bad device token.' };
  const r = await rest(env, '/admin_device_tokens?on_conflict=token', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ token, ua: String(ua).slice(0, 200) }) }, fetchImpl);
  return r.ok ? { ok: true } : { ok: false, error: 'Could not save: ' + (await r.text().catch(() => '')).slice(0, 140) };
}
export async function removeAdminToken(env, token, fetchImpl = fetch) {
  const r = await rest(env, '/admin_device_tokens?token=eq.' + encodeURIComponent(token), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }, fetchImpl); return { ok: r.ok };
}
export const fcmConfigured = env => !!(parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT) && env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
export async function countAdminTokens(env, fetchImpl = fetch) {
  if (!env.SUPABASE_URL) return 0; const r = await rest(env, '/admin_device_tokens?select=token', {}, fetchImpl); const j = r.ok ? await r.json().catch(() => []) : []; return Array.isArray(j) ? j.length : 0;
}

/** Sends to the CB Admin app (Firebase token) and to any installed admin web app (Web Push). Never throws. -> { sent, skipped?, error? } */
export async function notifyAdminApp(env, payload, fetchImpl = fetch) {
  try {
    const web = pushConfigured(env), fcm = fcmConfigured(env);
    if (!web && !fcm) return { sent: 0, skipped: 'not configured' };
    let sent = 0, last = null, any = false;
    if (fcm) {
      const sa = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
      const r = await rest(env, '/admin_device_tokens?select=token&limit=10', {}, fetchImpl);
      const rows = r.ok ? await r.json().catch(() => []) : [];
      for (const row of Array.isArray(rows) ? rows : []) {
        any = true;
        const res = await sendPush(sa, row.token, { title: payload.title, body: payload.body || '', data: { type: payload.tag || 'admin', open: 'admin', go: (/[?&]go=([\w-]+)/.exec(payload.url || '') || [])[1] || 'log' } }, fetchImpl).catch(e => ({ ok: false, error: String(e && e.message || e) }));
        if (res.ok) sent++; else { last = res.error || 'Firebase refused it'; if (res.gone) await removeAdminToken(env, row.token, fetchImpl).catch(() => { }); }
      }
    }
    if (web) {
      const r = await rest(env, '/admin_push_subs?select=endpoint,p256dh,auth&limit=10', {}, fetchImpl);
      const rows = r.ok ? await r.json().catch(() => []) : [];
      for (const row of Array.isArray(rows) ? rows : []) {
        any = true;
        const res = await sendWebPush(row, payload, env, fetchImpl).catch(e => ({ ok: false, error: String(e && e.message || e) }));
        if (res.ok) sent++; else { last = res.error || ('HTTP ' + res.status); if (res.gone) await removeAdminSub(env, row.endpoint, fetchImpl).catch(() => { }); }
      }
    }
    return sent ? { sent } : { sent: 0, ...(any ? { error: last || 'the push service refused it' } : {}) };
  } catch (e) { return { sent: 0, error: String(e && e.message || e) }; }
}
