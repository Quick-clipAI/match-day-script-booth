// lib/apisports.js  — GET to API-Football with exactly one header (see api/football/[...path].js for why).
import https from 'node:https';
import zlib from 'node:zlib';
import { takeApiSlot } from './api-budget.js';
import { pausedError, notePaused, suspensionOf } from './api-breaker.js';

const API_BASE = process.env.API_SPORTS_BASE || 'https://v3.football.api-sports.io';

export function minimalGet(urlStr, key, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(u, { method: 'GET', headers: { 'x-apisports-key': key } }, (resp) => {
      const chunks = [];
      resp.on('data', c => chunks.push(c));
      resp.on('error', reject);
      resp.on('end', () => {
        let buf = Buffer.concat(chunks);
        try {
          const enc = String(resp.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* JSON parse below fails and data stays null */ }
        let data = null; try { data = JSON.parse(buf.toString('utf8')); } catch (e) { /* not JSON */ }
        resolve({ status: resp.statusCode || 0, data, headers: resp.headers || {} });
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('API-Football did not answer within ' + Math.round(timeoutMs / 1000) + 's')));
    req.on('error', reject);
    req.end();
  });
}

export function fixturesGetter(key) {
  return async (date) => {
    if (!key) throw new Error('API_SPORTS_KEY is not set on the server');
    return getJson(key, `fixtures?date=${encodeURIComponent(date)}`);      // also carries __left (requests left today)
  };
}

/** One finished match in full: events + line-ups + statistics + player ratings, 1 credit. */
export function detailGetter(key) {
  return async (id) => {
    if (!key) throw new Error('API_SPORTS_KEY is not set on the server');
    return getJson(key, `fixtures?id=${encodeURIComponent(id)}`);
  };
}

/** Up to 20 finished matches in ONE request (events + line-ups + statistics + player ratings of each), 1 credit. */
export function detailBatchGetter(key) {
  return async (ids) => {
    if (!key) throw new Error('API_SPORTS_KEY is not set on the server');
    return getJson(key, `fixtures?ids=${ids.slice(0, 20).map(i => encodeURIComponent(i)).join('-')}`);
  };
}

export async function fetchText(url, timeoutMs = 20000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' from ' + new URL(url).host);
    return await r.text();
  } finally { clearTimeout(t); }
}

// Every getter below returns API-Football's JSON, plus `__left` = requests left today (from its own response header), when given.
async function getJson(key, path) {
  if (!key) throw new Error('API_SPORTS_KEY is not set on the server');
  const paused = await pausedError(); if (paused) throw paused;     // account suspended a moment ago: do not knock again
  const slot = await takeApiSlot();     // never more than 8 calls in any minute, across every job and button
  if (!slot.ok) throw new Error('API-Football minute budget is used up, try again in about ' + slot.retryAfter + ' s');
  const r = await minimalGet(`${API_BASE}/${path}`, key);
  if (!r.data) throw new Error('API-Football answered HTTP ' + r.status + ' with something that is not JSON');
  const sus = suspensionOf(r.data);
  if (sus) { const until = await notePaused(sus); throw new Error(`${sus} (paused, not asking again until ${new Date(until).toISOString().slice(11, 16)} UTC)`); }
  const left = r.headers && r.headers['x-ratelimit-requests-remaining'];
  if (left != null) Object.defineProperty(r.data, '__left', { value: Number(left), enumerable: false });
  return r.data;
}
/** All clubs of a league and season (free plan: seasons 2022-2024 only). 1 credit. */
export function teamsGetter(key) { return (league, season) => getJson(key, `teams?league=${encodeURIComponent(league)}&season=${encodeURIComponent(season)}`); }
/** Every transfer to or from one club, with dates and type (loan / free / fee). 1 credit. */
export function transfersGetter(key) { return (team) => getJson(key, `transfers?team=${encodeURIComponent(team)}`); }

/** One player's whole transfer history (dates, clubs, loans). 1 credit. Only asked when somebody opens that player. */
export function playerTransfersGetter(key) { return (id) => getJson(key, `transfers?player=${encodeURIComponent(id)}`); }

/** The current squad of one club (abbreviated names, shirt numbers, positions, ages). 1 credit. */
export function squadGetter(key) { return (team) => getJson(key, `players/squads?team=${encodeURIComponent(team)}`); }

/** The coach(es) of one club, with career entries (the current one has no end date). 1 credit. */
export function coachGetter(key) { return (team) => getJson(key, `coachs?team=${encodeURIComponent(team)}`); }

/** Clubs whose name matches a text (min 3 letters, letters and digits only). 1 credit. */
export function searchTeamsGetter(key) { return (name) => getJson(key, `teams?search=${encodeURIComponent(String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim())}`); }

/** Injury / suspension list for one club (+ optional date, season or fixture). 1 credit. Only used by the admin probe. */
export function injuriesGetter(key) { return (q) => getJson(key, 'injuries?' + Object.entries(q).filter(([, v]) => v).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')); }
/** Injury / suspension lists for up to 20 matches in ONE request (injuries?ids=a-b-c). 1 credit. */
export function injuriesBatchGetter(key) { return (ids) => getJson(key, `injuries?ids=${ids.slice(0, 20).map(i => encodeURIComponent(i)).join('-')}`); }
/** Your plan's usage today. Per API-Football's documentation this call does not use up a request. */
export function statusGetter(key) { return () => getJson(key, 'status'); }
/** -> { used, limit, left } or null when the answer has an unexpected shape */
export function quotaOf(j) {
  const r = j && j.response && j.response.requests; if (!r) return null;
  const used = Number(r.current), limit = Number(r.limit_day);
  return Number.isFinite(used) && Number.isFinite(limit) ? { used, limit, left: Math.max(0, limit - used) } : null;
}

/** Every fixture of one league and season in ONE request (1 credit). The free plan may refuse some seasons; the answer's `errors` says so. */
export function seasonFixturesGetter(key) { return (league, season) => getJson(key, `fixtures?league=${encodeURIComponent(league)}&season=${encodeURIComponent(season)}`); }
