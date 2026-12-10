// /api/football/[...path].js
// Server-side proxy for API-Football, called directly (api-sports.io),
// NOT through the RapidAPI marketplace.
// Solves two problems at once:
//   1. CORS — a same-origin call to our own /api route never hits CORS.
//   2. Key exposure — the key stays in a Vercel env var (API_SPORTS_KEY),
//      never sent to or stored in the browser.
//
// Usage from the frontend:
//   /api/football/status                -> https://v3.football.api-sports.io/status
//   /api/football/fixtures?live=all     -> https://v3.football.api-sports.io/fixtures?live=all
// Any path/query after /api/football/ is forwarded through untouched.

// ---- Minimal GET ----------------------------------------------------------------------------
// API-Football's documentation says the API accepts ONLY the x-apisports-key header and warns that
// Node.js "automatically adds extra headers" that must be removed. Node's fetch() silently adds
// accept, accept-language, sec-fetch-mode, user-agent and accept-encoding. node:https adds nothing
// beyond Host and Connection, so this sends exactly what the documentation asks for.
import https from 'node:https';
import http from 'node:http';
import { rateLimit } from '../../lib/guard.js';
import { takeApiSlot, PUBLIC_MAX } from '../../lib/api-budget.js';
import { pausedError, notePaused, suspensionOf } from '../../lib/api-breaker.js';
import zlib from 'node:zlib';

const API_BASE = process.env.API_SPORTS_BASE || 'https://v3.football.api-sports.io';

function minimalGet(urlStr, key, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, { method: 'GET', headers: { 'x-apisports-key': key } }, (resp) => {
      const chunks = [];
      resp.on('data', (c) => chunks.push(c));
      resp.on('error', reject);
      resp.on('end', () => {
        let buf = Buffer.concat(chunks);
        try {
          const enc = String(resp.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* fall through; JSON parse below will fail and data stays null */ }
        let data = null;
        try { data = JSON.parse(buf.toString('utf8')); } catch (e) { /* not JSON */ }
        resolve({ status: resp.statusCode || 0, data });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('API-Football did not answer within ' + Math.round(timeoutMs / 1000) + 's')));
    req.on('error', reject);
    req.end();
  });
}

export default async function handler(req, res) {
  // CORS: needed now that the Android app (bundled locally, different origin) calls this same
  // endpoint via its absolute URL instead of a same-origin relative path. The comment below
  // predates the app; same-origin calls from the website are still unaffected either way.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Clean up the usual copy-paste accidents in the Vercel variable: spaces, line breaks and
  // wrapping quotes around the key. A key with any of those is rejected as "missing".
  const rawKey = process.env.API_SPORTS_KEY || '';
  const key = rawKey.trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  if (!key) {
    return res.status(500).json({
      error: 'Server is missing API_SPORTS_KEY. Add it in Vercel → Project → Settings → Environment Variables, then redeploy.'
    });
  }

  const target = resolveTarget(req);
  if (!target.path || !/^[A-Za-z0-9_\/-]+$/.test(target.path) || target.path.includes('..')) {
    return res.status(400).json({
      error: 'Could not work out which API-Football endpoint was requested.',
      proxy: { requestedPath: target.path, pathFoundIn: target.pathFoundIn, requestUrl: String(req.url || ''), queryKeysSeen: Object.keys(req.query || {}) }
    });
  }
  // Only the endpoints Creator Booth actually uses, so the proxy is not an open door to your whole API quota.
  const ALLOWED = new Set(['status', 'fixtures', 'fixtures/events', 'fixtures/statistics', 'teams', 'coachs']);
  if (!ALLOWED.has(target.path)) {
    return res.status(400).json({ error: 'That football endpoint is not available on this site.', requestedPath: target.path });
  }
  // Each phone/network may make 90 football requests an hour: plenty for browsing, too few to drain the daily quota.
  const lim = await rateLimit(req, process.env, 'football', 90, 3600e3);
  if (!lim.ok) { res.setHeader('Retry-After', String(lim.retryAfter)); return res.status(429).json({ error: 'Too many football requests from this connection. Try again in a few minutes.' }); }
  const paused = await pausedError(); if (paused) { res.setHeader('Retry-After', '600'); return res.status(503).json({ error: 'Live football data is paused: ' + paused.message }); }
  // the minute budget is shared with the background jobs: visitors only get a slot while jobs keep theirs, and never wait
  const slot = await takeApiSlot({ max: PUBLIC_MAX, waitMs: 0 });
  if (!slot.ok) { res.setHeader('Retry-After', String(slot.retryAfter)); return res.status(429).json({ error: 'The football data service is busy for a moment. Try again in ' + slot.retryAfter + ' s.' }); }
  const qs = target.params.toString();
  const url = `${API_BASE}/${target.path}${qs ? '?' + qs : ''}`;

  try {
    const upstream = await minimalGet(url, key);
    const data = upstream.data || {};

    const sus = suspensionOf(data);
    if (sus) { await notePaused(sus); res.setHeader('Cache-Control', 'no-store'); return res.status(503).json({ error: 'Live football data is paused: ' + sus }); }

    // API-Football reports a rejected key with HTTP 200 and an error inside the body (v3 puts it in
    // errors.token; an older style uses api.error). Passing that through as a "success" hid the real
    // problem, so report it plainly. No part of the key is ever included, only its length.
    if (isKeyRejected(data)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(401).json({
        error: 'API-Football rejected the API key this site is using.',
        upstream: data,
        proxy: {
          keyLength: key.length,
          typicalKeyLength: 32,
          cleanedAutomatically: key !== rawKey,
          requestStyle: 'minimal (only the x-apisports-key header)',
          requestedPath: target.path,
          pathFoundIn: target.pathFoundIn,
          forwardedQueryKeys: [...target.params.keys()],
          fix: 'In Vercel → Settings → Environment Variables, re-enter API_SPORTS_KEY (copy it from the API-Football dashboard, no spaces or quotes), then redeploy. Changing a variable does not affect an existing deployment.'
        }
      });
    }

    // Cache lightweight, fast-changing data briefly at the edge to save on quota.
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    return res.status(upstream.status).json(data);
  } catch (err) {
    return res.status(502).json({ error: 'Could not reach API-Football: ' + (err && err.message) });
  }
}

function isKeyRejected(data) {
  if (!data || typeof data !== 'object') return false;
  const v3 = data.errors && !Array.isArray(data.errors) && typeof data.errors === 'object' ? data.errors : null;
  if (v3 && (v3.token || v3.access)) return true;
  const legacy = data.api && data.api.error;
  return typeof legacy === 'string' && /AUTORIZED|AUTHORI[SZ]ED|API KEY|BLOCKED/i.test(legacy);
}

// Works out WHICH API-Football endpoint was asked for, and with which parameters.
// The URL the visitor actually requested is the most reliable source. Vercel's catch-all value in
// req.query can arrive as an array, a string, or under a different name, and a lost path means the
// call goes to API-Football's bare root address, which answers with a misleading
// "NOT AUTORIZED ..." message even for a perfectly good key.
function resolveTarget(req) {
  const HELPER_KEYS = ['path', '...path', '[...path]'];
  const clean = (v) => String(v || '').replace(/^\/+|\/+$/g, '');
  let pathname = '';
  let urlParams = new URLSearchParams();
  try {
    const u = new URL(String(req.url || ''), 'http://localhost');
    pathname = u.pathname;
    urlParams = u.searchParams;
  } catch (e) { /* fall through to req.query */ }

  let path = '';
  let pathFoundIn = 'none';
  const marker = '/api/football/';
  const at = pathname.indexOf(marker);
  if (at >= 0) {
    let candidate = clean(decodeURIComponent(pathname.slice(at + marker.length)));
    if (candidate && !candidate.includes('[')) { path = candidate; pathFoundIn = 'url'; }
  }
  if (!path) {
    for (const k of HELPER_KEYS) {
      const raw = urlParams.get(k);
      if (raw) { path = clean(raw); pathFoundIn = 'url-query'; break; }
    }
  }
  const q = req.query || {};
  if (!path) {
    for (const k of HELPER_KEYS) {
      if (q[k] != null && q[k] !== '') { path = clean(Array.isArray(q[k]) ? q[k].join('/') : q[k]); pathFoundIn = 'req.query'; break; }
    }
  }

  const params = new URLSearchParams(urlParams);
  if ([...params.keys()].filter((k) => !HELPER_KEYS.includes(k)).length === 0) {
    for (const [k, v] of Object.entries(q)) {
      if (HELPER_KEYS.includes(k)) continue;
      if (Array.isArray(v)) v.forEach((x) => params.append(k, String(x))); else params.append(k, String(v));
    }
  }
  HELPER_KEYS.forEach((k) => params.delete(k));
  return { path, pathFoundIn, params };
}
