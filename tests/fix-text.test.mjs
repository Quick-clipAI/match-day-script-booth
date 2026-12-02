import test from 'node:test'; import assert from 'node:assert/strict';
import { fixMojibake, fixDeep } from '../lib/fix-text.js';
const mangle = (s, enc) => { const b = Buffer.from(s, 'utf8'); return enc === 'latin1' ? b.toString('latin1') : [...b].map(x => x < 0x80 || x > 0x9f ? String.fromCharCode(x) : ({ 0x87: '‡', 0x8d: '\u008d' }[x] || String.fromCharCode(x))).join(''); };
test('repairs the broken accents seen in the data', () => {
  assert.equal(fixMojibake('L. JovanoviÄ‡'), 'L. Jovanović'); assert.equal(fixMojibake('L. JovanoviÄ\u0087'), 'L. Jovanović');
  assert.equal(fixMojibake('O. HÃ¸jlund'), 'O. Højlund'); assert.equal(fixMojibake('Dani MartÃ­nez'), 'Dani Martínez');
  assert.equal(fixMojibake('C. Inao OulaÃ¯'), 'C. Inao Oulaï');
});
test('good text is left alone', () => { for (const s of ['João Mário', 'Víctor Valdepeñas', 'Ø. Højlund', 'Pejčinović', 'Jean-Philippe Mateta', 'Ã']) assert.equal(fixMojibake(s), s); });
test('fixDeep works inside objects and lists', () => assert.deepEqual(fixDeep({ a: ['HÃ¸jlund', 1], b: { n: 'ok' } }), { a: ['Højlund', 1], b: { n: 'ok' } }));
