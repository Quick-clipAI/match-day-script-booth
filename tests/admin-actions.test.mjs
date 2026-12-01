import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
// every action the admin page calls must exist in api/admin.js (an edit once deleted the "injuries" action and nothing noticed)
test('every api(\'action\') used by admin.html has a case in api/admin.js', () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8'), js = fs.readFileSync(new URL('../api/admin.js', import.meta.url), 'utf8');
  const used = [...new Set([...html.matchAll(/\bapi\('([\w-]+)'/g)].map(m => m[1]))];
  const have = new Set([...js.matchAll(/(?:case '|action === ')([\w-]+)'/g)].map(m => m[1]));
  const missing = used.filter(a => !have.has(a));
  assert.deepEqual(missing, [], 'admin.html calls actions that api/admin.js does not have: ' + missing.join(', '));
});
