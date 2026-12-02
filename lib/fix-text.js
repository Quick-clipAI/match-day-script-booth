// lib/fix-text.js — API-Football sometimes sends a name whose UTF-8 bytes were read as Windows-1252/Latin-1 ("JovanoviÄ‡" for "Jovanović",
// "HÃ¸jlund" for "Højlund"). This turns such text back. Only two-byte sequences (lead Â..ß + a continuation byte) are touched, and only when the
// result is valid UTF-8, so real text is left alone.
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
const byteOf = ch => { const c = ch.charCodeAt(0); return c <= 0xff ? c : CP1252[c]; };
const PAIR = /([Â-ß])([\u0080-¿ŒœŠšŸŽžƒˆ˜–—‘-‚“-„†-•…‰‹›€™])/g;
export function fixMojibake(s) {
  if (typeof s !== 'string' || !PAIR.test(s)) { PAIR.lastIndex = 0; return s; }
  PAIR.lastIndex = 0;
  return s.replace(PAIR, (m, a, b) => {
    const x = byteOf(a), y = byteOf(b); if (x == null || y == null) return m;
    const out = Buffer.from([x, y]).toString('utf8'); return out.includes('�') ? m : out;
  });
}
/** Fixes every string inside a value (objects and lists are copied). */
export function fixDeep(v) {
  if (typeof v === 'string') return fixMojibake(v);
  if (Array.isArray(v)) return v.map(fixDeep);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = fixDeep(v[k]); return o; }
  return v;
}
