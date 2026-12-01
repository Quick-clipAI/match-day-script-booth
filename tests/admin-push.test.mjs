import test from 'node:test'; import assert from 'node:assert/strict'; import crypto from 'node:crypto';
import { makeVapidKeys, vapidHeader, encryptPayload, notifyAdminApp } from '../lib/admin-push.js';
const u = s => Buffer.from(s, 'base64url'), hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest(), hkdf = (s, i, info, n) => hmac(hmac(s, i), Buffer.concat([info, Buffer.from([1])])).subarray(0, n);
// a phone: key pair + auth secret; decrypts like the browser does (RFC 8291)
const phone = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, sub: { endpoint: 'https://push.example/abc', p256dh: e.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }; };
const decrypt = (ph, body) => {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const secret = ph.e.computeSecret(asPub), uaPub = ph.e.getPublicKey();
  const ikm = hkdf(ph.auth, secret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]); return plain.subarray(0, plain.lastIndexOf(2)).toString();
};
test('payload round trip: the phone can read what the server encrypted', () => {
  const ph = phone(), body = encryptPayload(ph.sub, { title: 'Hi', url: '/admin.html?go=log' });
  assert.deepEqual(JSON.parse(decrypt(ph, body)), { title: 'Hi', url: '/admin.html?go=log' });
});
test('VAPID token verifies with the public key', () => {
  const k = makeVapidKeys(), env = { VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey, VAPID_SUBJECT: 'mailto:a@b.c' };
  const h = vapidHeader('https://fcm.googleapis.com/fcm/send/xyz', env), jwt = /t=([^,]+),/.exec(h)[1], [a, b, c] = jwt.split('.');
  const pub = u(k.publicKey), key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(a + '.' + b), { key, dsaEncoding: 'ieee-p1363' }, u(c)));
  assert.equal(JSON.parse(u(b)).aud, 'https://fcm.googleapis.com'); assert.match(h, new RegExp('k=' + k.publicKey));
});
test('notifyAdminApp sends to each subscription and drops a dead one', async () => {
  const k = makeVapidKeys(), a = phone().sub, b = { ...phone().sub, endpoint: 'https://push.example/dead' }; const calls = [];
  const env = { VAPID_PUBLIC_KEY: k.publicKey, VAPID_PRIVATE_KEY: k.privateKey, SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_KEY: 'x' };
  const f = async (url, init = {}) => { calls.push([init.method || 'GET', url]);
    if (url.includes('/admin_push_subs?select')) return { ok: true, json: async () => [a, b] };
    if (url.includes('dead')) return { ok: false, status: 410 }; if (url.startsWith('https://push.example')) return { ok: true, status: 201 };
    return { ok: true, json: async () => [] }; };
  const r = await notifyAdminApp(env, { title: 't' }, f);
  assert.equal(r.sent, 1); assert.ok(calls.some(([m, u2]) => m === 'DELETE' && u2.includes('dead')));
});
test('not configured: nothing is sent and it says so', async () => assert.deepEqual(await notifyAdminApp({}, {}), { sent: 0, skipped: 'not configured' }));
test('notifyAdminApp also reaches the CB Admin app through Firebase, and drops a dead token', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'x@y.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), project_id: 'proj' };
  const env = { FIREBASE_SERVICE_ACCOUNT: JSON.stringify(sa), SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_KEY: 'x' };
  const sent = []; const f = async (url, init = {}) => {
    if (url.includes('oauth2')) return { ok: true, json: async () => ({ access_token: 't', expires_in: 3600 }) };
    if (url.includes('/admin_device_tokens?select')) return { ok: true, json: async () => [{ token: 'good-token-aaaaaaaaaaaaaaaaaaaa' }, { token: 'dead-token-bbbbbbbbbbbbbbbbbbbb' }] };
    if (url.includes('fcm.googleapis.com')) { const b = JSON.parse(init.body).message; sent.push(b); return b.token.startsWith('dead') ? { ok: false, status: 404, json: async () => ({ error: { status: 'UNREGISTERED' } }) } : { ok: true }; }
    return { ok: true, json: async () => [] }; };
  const calls = []; const f2 = async (u, i) => { calls.push([i && i.method, u]); return f(u, i); };
  const r = await notifyAdminApp(env, { title: 'T', body: 'B', url: '/admin.html?go=log', tag: 'api-alert' }, f2);
  assert.equal(r.sent, 1); assert.equal(sent[0].data.open, 'admin'); assert.equal(sent[0].data.go, 'log'); assert.ok(calls.some(([m, u]) => m === 'DELETE' && u.includes('dead-token')));
});
