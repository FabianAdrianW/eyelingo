// Behaviour of the grammar engine that gates what the AI tutor (Lex) may use.
// Runs the real engine code (grammar-engine.js) against the real banks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, bankFile } from './helpers/engine.mjs';

const CODES = ['ar', 'de', 'en', 'es', 'fr', 'it', 'jp', 'ko', 'nl', 'no', 'pt', 'ru', 'uk', 'zh'];
// The engine lives in its own VM realm; copy results out so deepEqual compares plain values.
const validate = (g, data, id) => JSON.parse(JSON.stringify(g.gramValidatePortion(data, id)));
const usable = (e) => {
  const t = String(e).trim();
  return t.length >= (t.indexOf(' ') > 0 ? 5 : 6);
};

test('GRAM-0: nothing is teachable before its prerequisites, in every bank', async () => {
  for (const lang of CODES) {
    const g = await loadEngine({ lang, level: 'A1' });
    const frontier = g.gramFrontier();
    assert.ok(frontier.length > 0, `${lang}: a new A1 learner has something to learn`);
    for (const id of frontier) {
      for (const q of g.gramPoint(id).prereq ?? []) {
        assert.ok(['unlocked', 'stale', 'presumed'].includes(g.gramStatus(q)), `${lang}: ${id} teachable while ${q} is ${g.gramStatus(q)}`);
      }
    }
  }
});

test('teaching a point opens the points that depend only on it', async () => {
  const g = await loadEngine({ lang: 'es', level: 'A1' });
  const bank = bankFile('es').points;
  const first = g.gramFrontier(1)[0];
  const dependants = bank.filter((p) => p.level === 'A1' && p.prereq.length && p.prereq.every((q) => q === first));
  assert.ok(dependants.length > 0, 'fixture: some A1 point depends only on the first one');
  for (const p of dependants) assert.equal(g.gramStatus(p.id), 'locked');
  g.gramMarkTaught(first);
  assert.equal(g.gramStatus(first), 'unlocked');
  for (const p of dependants) assert.equal(g.gramStatus(p.id), 'teachable', p.id);
});

test('a B1 learner is not taught A1 basics: two bands below are presumed known', async () => {
  const g = await loadEngine({ lang: 'en', level: 'B1' });
  const a1 = bankFile('en').points.filter((p) => p.level === 'A1');
  for (const p of a1) assert.equal(g.gramStatus(p.id), 'presumed', p.id);
  assert.notEqual(g.gramTeachLevel(), 'A1');
});

test('the top band of a bank is never presumed, so a learner above it still gets material', async () => {
  const g = await loadEngine({ lang: 'es', level: 'C1' }); // es bank ends at A2
  assert.ok(g.gramFrontier().length > 0);
  for (const p of bankFile('es').points.filter((x) => x.level === 'A2')) assert.notEqual(g.gramStatus(p.id), 'presumed', p.id);
});

test('presumed knowledge is withdrawn only on repeated, dominant evidence', async () => {
  const g = await loadEngine({ lang: 'en', level: 'B1' });
  const id = bankFile('en').points.find((p) => p.level === 'A1').id;
  g.gramGrade(id, 1);
  assert.equal(g.gramStatus(id), 'presumed', 'one slip is not evidence');
  g.gramGrade(id, 5);
  g.gramGrade(id, 1);
  assert.equal(g.gramStatus(id), 'presumed', '2 errors vs 1 success: margin not reached');
  g.gramGrade(id, 1);
  assert.notEqual(g.gramStatus(id), 'presumed', '3 errors vs 1 success: withdrawn');
});

test('SM-2 scheduling of taught grammar: growth on success, reset and ease floor on failure', async () => {
  const g = await loadEngine({ lang: 'es', level: 'A1' });
  const id = g.gramFrontier(1)[0];
  g.gramMarkTaught(id);
  const rec = () => g.gramState()[id];
  assert.equal(rec().interval, 1);
  g.gramGrade(id, 4);
  assert.equal(rec().interval, 3);
  g.gramGrade(id, 4);
  assert.equal(rec().interval, Math.round(3 * rec().ease));
  for (let i = 0; i < 10; i++) g.gramGrade(id, 0);
  assert.equal(rec().interval, 1);
  assert.equal(rec().ease, 1.3);
  assert.equal(g.gramMastered(id), false);
});

// ── Guardrail on model output: gramValidatePortion ────────────────────────
// The tutor's lesson portion comes from an LLM. Each exercise must declare the grammar it
// uses (`uses_grammar`); the validator cuts exercises that use structures the learner has
// not been taught — declared or caught by the exponent sieve.

test('validator: keeps an exercise that uses only the structure being taught', async () => {
  const g = await loadEngine({ lang: 'es', level: 'A1' });
  const id = g.gramFrontier(1)[0];
  const out = validate(g, { exercises: [{ type: 'produce', prompt: 'Powiedz skąd jesteś.', uses_grammar: [id] }] }, id);
  assert.deepEqual(out.bad, []);
});

test('validator: cuts an exercise that declares a locked structure', async () => {
  const g = await loadEngine({ lang: 'es', level: 'A1' });
  const teach = g.gramFrontier(1)[0];
  const locked = bankFile('es').points.find((p) => g.gramStatus(p.id) === 'locked');
  const out = validate(g, { exercises: [{ type: 'produce', prompt: 'x', uses_grammar: [locked.id] }] }, teach);
  assert.deepEqual(out.bad, [0]);
  assert.ok(out.reasons.includes(locked.name_pl));
});

test('validator: a productive exercise must declare its grammar', async () => {
  const g = await loadEngine({ lang: 'es', level: 'A1' });
  const out = validate(g, { exercises: [{ type: 'translate', prompt: 'Przetłumacz zdanie.' }] }, g.gramFrontier(1)[0]);
  assert.deepEqual(out.bad, [0]);
});

test('validator sieve: catches an undeclared locked structure, in every bank that has one', async () => {
  let checked = 0;
  for (const lang of CODES) {
    const g = await loadEngine({ lang, level: 'A1' });
    const teach = g.gramFrontier(1)[0];
    const target = bankFile(lang).points.find((p) => p.sieve && g.gramStatus(p.id) === 'locked' && (p.exponents ?? []).some(usable));
    if (!target) continue;
    const exp = target.exponents.find(usable).trim();
    const out = validate(g, { exercises: [{ type: 'recognize', prompt: `… ${exp} …`, uses_grammar: [teach] }] }, teach);
    assert.deepEqual(out.bad, [0], `${lang}: "${exp}" (${target.id}) should be caught`);
    checked++;
  }
  assert.ok(checked >= 5, `sieve exercised in ${checked} banks`);
});

test('validator sieve: matches whole words only (no "dass" for ", das", no "thank" for "than")', async () => {
  const g = await loadEngine({ lang: 'de', level: 'A1' });
  const teach = g.gramFrontier(1)[0];
  const relative = bankFile('de').points.find((p) => p.sieve && (p.exponents ?? []).some((e) => e.trim() === ', das'));
  if (relative) {
    const out = validate(g, { exercises: [{ type: 'recognize', prompt: 'Ich weiß, dass er kommt.', uses_grammar: [teach] }] }, teach);
    assert.deepEqual(out.bad, [], '", dass" must not trigger the ", das" relative-clause sieve');
  }
  // generic property over every bank: an exponent embedded inside a longer word never triggers
  for (const lang of CODES) {
    const g2 = await loadEngine({ lang, level: 'A1' });
    const t2 = g2.gramFrontier(1)[0];
    for (const p of bankFile(lang).points.filter((x) => x.sieve && g2.gramStatus(x.id) === 'locked')) {
      for (const e of (p.exponents ?? []).map((x) => x.trim()).filter(usable)) {
        if (!/^[\p{L}\p{N}].*[\p{L}\p{N}]$/u.test(e) || /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(e)) continue;
        const out = validate(g2, { exercises: [{ type: 'recognize', prompt: `zz${e}zz`, uses_grammar: [t2] }] }, t2);
        // other locked points may legitimately match a word inside a multi-word exponent,
        // so check only that THIS point was not the reason
        assert.ok(!out.reasons.includes(p.name_pl), `${lang}: "${e}" inside a word must not trigger ${p.id}`);
      }
    }
  }
});

test('validator is neutral when no bank is loaded (app keeps working)', async () => {
  const g = await loadEngine({ lang: 'xx', level: 'A1' });
  assert.equal(g.gramBankReady(), false);
  assert.deepEqual(validate(g, { exercises: [{ type: 'produce' }] }).bad, []);
});
