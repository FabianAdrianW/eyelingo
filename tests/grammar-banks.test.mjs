// Integrity of the static grammar banks (data/grammar/grammar-bank.<lang>.json).
// The engine trusts these files at runtime (a missing prerequisite is treated as met,
// see preOk() in grammar-engine.js), so graph errors must be caught here, before deploy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { ROOT, bankFile } from './helpers/engine.mjs';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const codes = readdirSync(ROOT + 'data/grammar')
  .map((f) => f.match(/^grammar-bank\.([a-z]+)\.json$/)?.[1])
  .filter(Boolean)
  .sort();

test('all 14 language banks are present', () => {
  assert.deepEqual(codes, ['ar', 'de', 'en', 'es', 'fr', 'it', 'jp', 'ko', 'nl', 'no', 'pt', 'ru', 'uk', 'zh']);
});

for (const code of codes) {
  test(`bank ${code}: schema, ids and prerequisite graph`, () => {
    const bank = bankFile(code);
    assert.equal(bank.lang, code, 'lang field matches file name');
    const points = bank.points;
    assert.ok(Array.isArray(points) && points.length > 0, 'has points');

    const byId = new Map();
    for (const p of points) {
      assert.ok(p.id.startsWith(code + '.'), `${p.id}: id is prefixed with "${code}."`);
      assert.ok(!byId.has(p.id), `${p.id}: duplicate id`);
      byId.set(p.id, p);
      assert.ok(LEVELS.includes(p.level), `${p.id}: CEFR level "${p.level}"`);
      assert.equal(typeof p.order, 'number', `${p.id}: numeric order`);
      assert.ok(p.name_pl?.trim(), `${p.id}: Polish name`);
      assert.ok(p.teach?.rule_pl?.trim(), `${p.id}: teaching rule`);
      assert.ok(Array.isArray(p.teach?.examples) && p.teach.examples.length > 0, `${p.id}: at least one example`);
      for (const ex of p.teach.examples) assert.ok(ex.target?.trim() && ex.pl?.trim(), `${p.id}: example has target and translation`);
      const ease = p.srs?.initial_ease;
      assert.ok(ease === undefined || (ease >= 1.3 && ease <= 2.8), `${p.id}: initial_ease ${ease} within SM-2 bounds`);
    }

    for (const p of points) {
      for (const q of p.prereq ?? []) {
        const pre = byId.get(q);
        assert.ok(pre, `${p.id}: prerequisite ${q} exists`);
        assert.ok(LEVELS.indexOf(pre.level) <= LEVELS.indexOf(p.level), `${p.id}: prerequisite ${q} is not above its level`);
        // order strictly increasing along every edge => the graph has no cycles
        assert.ok(pre.order < p.order, `${p.id}: prerequisite ${q} comes earlier in the syllabus`);
      }
    }
  });
}
