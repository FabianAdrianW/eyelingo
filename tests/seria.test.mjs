// Seria: ocena odpowiedzi w 14 językach, zadania bez AI dla każdej struktury, kontrola zdań od modelu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { ROOT, bankFile, loadEngine } from './helpers/engine.mjs';

const mod = { exports: {} };
new Function('module', 'globalThis', readFileSync(ROOT + 'eyl-seria.js', 'utf8'))(mod, {});
const C = mod.exports, CODES = Object.keys(C.LANGS);
const recipes = JSON.parse(readFileSync(ROOT + 'data/grammar/seria-recipes.json', 'utf8'));
const dir = mkdtempSync(tmpdir() + '/seria-');
writeFileSync(dir + '/lib.mjs', stripTypeScriptTypes(readFileSync(ROOT + 'supabase/functions/seria/lib.ts', 'utf8')));
const lib = await import('file://' + dir + '/lib.mjs');
const ok = (lang, user, answers, o) => C.grade(user, [].concat(answers), lang, o).ok;

test('te same języki w aplikacji, w funkcji i w bankach', () => {
  assert.equal(CODES.length, 14);
  assert.deepEqual([...CODES].sort(), Object.keys(lib.LANGS).sort());
});

test('ocena: poprawne odpowiedzi, które kod musi przyjąć', () => {
  const yes = [
    ['en', "He'd finished", 'He had finished'], ['en', "I'd like it", 'I would like it'], ['en', "she's left", 'She has left.'], ['en', "she's here", 'She is here.'],
    ['en', "they don't know", 'They do not know.'], ['en', 'can not', "can't"], ['en', 'I’ve seen it', 'I have seen it.'], ['en', "Anna's boss", "Anna's boss"],
    ['de', 'Koennen Sie', 'Können Sie'], ['de', 'heisst', 'heißt'], ['de', 'Hast du Urlaub gehabt', 'Hast du Urlaub gehabt?'],
    ['es', '¿Cuántos años tienes?', 'Cuántos años tienes'], ['es', 'el nino', 'el niño'], ['fr', "l’équipe", "l'équipe"], ['fr', 'la soeur', 'la sœur'],
    ['it', 'perche no', 'perché no'], ['pt', 'a reuniao', 'a reunião'], ['nl', 'de collega', 'De collega.'], ['no', 'a jobbe', 'å jobbe'], ['no', 'moete', 'møte'],
    ['ru', 'ещё', 'еще'], ['ru', 'ya rabotayu', 'я работаю'], ['uk', 'я працюю', 'Я працюю.'], ['uk', 'ya pratsyuyu', 'я працюю'],
    ['jp', '会議に出たくないです', '会議^kaigi に^ni 出たくない^detakunai です^desu'], ['jp', 'kaigi ni detakunai desu', '会議^kaigi に^ni 出たくない^detakunai です^desu'],
    ['zh', '我想去办公室', '我^wǒ 想^xiǎng 去^qù 办公室^bàngōngshì'], ['zh', 'wo xiang qu bangongshi', '我^wǒ 想^xiǎng 去^qù 办公室^bàngōngshì'],
    ['ko', '회의를 시작해요', '회의를^hoeuireul 시작해요^sijakhaeyo'], ['ko', 'hoeuireul sijakhaeyo', '회의를^hoeuireul 시작해요^sijakhaeyo'],
    ['ar', 'المكتب', 'المَكْتَب^al-maktab'], ['ar', 'اجتماع', 'إجتماع^ijtimāʿ'], ['ar', 'al-maktab', 'المكتب^al-maktab'],
  ];
  for (const [l, u, a] of yes) assert.ok(ok(l, u, a), `${l}: „${u}" powinno pasować do „${a}"`);
});

test('ocena: błędy, których kod nie może przepuścić', () => {
  const no = [
    ['en', 'He has finish', 'He has finished'], ['en', 'have went', 'have gone'], ['en', 'works', 'work'], ['de', 'gearbeiten', 'gearbeitet'], ['de', 'die Kollege', 'der Kollege'],
    ['es', 'hablo', 'habló'], ['fr', 'parle', 'parlé'], ['pt', 'esta', 'está'], ['it', 'parlo', 'parlò'], ['nl', 'werk', 'werkt'], ['no', 'jobber', 'jobbet'],
    ['ru', 'работаю', 'работает'], ['uk', 'колега', 'колегу'], ['jp', '出たい^detai', '出たくない^detakunai'], ['zh', '办公室', '我^wǒ 去^qù 办公室^bàngōngshì'], ['ko', '회의가', '회의를^hoeuireul'], ['ar', 'كتبت', 'كتبوا^katabū'], ['en', '', 'work'],
  ];
  for (const [l, u, a] of no) assert.ok(!ok(l, u, a, { gram: true }), `${l}: „${u}" nie może uchodzić za „${a}"`);
});

test('literówka przechodzi tylko w fiszce i tylko w długim słowie', () => {
  assert.ok(ok('en', 'the coleague', 'the colleague', { typo: true }));
  assert.ok(!ok('en', 'the coleague', 'the colleague', { gram: true }));
  assert.ok(!ok('en', 'the bos', 'the boss', { typo: true }));
  assert.ok(!ok('de', 'dem Kollege', 'der Kollegen', { typo: true }));
});

test('części zestawu: bez resztek i najwyżej 15 słów', () => {
  for (let n = 1; n <= 400; n++) {
    const p = C.parts(n), s = p.map(([a, b]) => b - a);
    assert.equal(p.at(-1)[1], n); assert.ok(Math.max(...s) <= 15); assert.ok(Math.max(...s) - Math.min(...s) <= 1);
  }
});

test('ocena słowa i struktury do powtórek', () => {
  const q = (x) => C.wordQ({ n1: 0, e1: 0, n2: 0, e2: 0, soft: 0, ...x });
  assert.deepEqual([q({}), q({ n1: 1 }), q({ n1: 1, e1: 1 }), q({ n2: 1 }), q({ n2: 1, soft: 1 }), q({ n1: 1, e1: 1, n2: 1 }), q({ n2: 1, e2: 1 })], [null, 3, 1, 4, 3, 3, 1]);
  assert.deepEqual([C.gramQ(1, 1), C.gramQ(10, 10), C.gramQ(7, 10), C.gramQ(5, 10), C.gramQ(1, 10)], [null, 5, 4, 3, 2]);
});

test('dziwne fiszki nie psują zadań ze słowa', () => {
  for (const lang of CODES) for (const w of ['a/b', 'to meet (met)', 'x{y}~z^|', '  wielo   słowna  fraza ', 'the boss / the manager', '<b>q</b>', '100%', 'a; b, c']) {
    const it = C.wordItem({ word: w, translation: 'coś <i>', romaji: 'ro ma ji' }, lang), g = C.parse(it.r2.s).filter((p) => p.ans);
    assert.equal(g.length, 1, w); assert.ok(g[0].ans[0].trim(), w);
    assert.ok(ok(lang, C.nat(g[0].ans[0]), g[0].ans), `${lang} ${w}`);
    assert.equal(C.parse(it.r1.s).filter((p) => p.ans).length, 1);
  }
});

test('każda struktura: jest przepis, karta reguły i zadania, które działają bez AI', async () => {
  let n = 0;
  for (const lang of CODES) {
    const pts = bankFile(lang).points, e = await loadEngine({ lang, level: 'A2' });
    for (const p of pts) {
      n++;
      const r = recipes.points[p.id]; assert.ok(r && recipes.families[r.f], 'brak przepisu ' + p.id);
      const cmds = r.t || recipes.families[r.f].t; assert.ok(cmds.length && cmds.every((c) => typeof c === 'string' && c.length < 120), p.id);
      const t = C.bankTasks(p, pts, lang); assert.ok(t.length >= 2, 'za mało zadań bez AI: ' + p.id);
      for (const x of t) {
        assert.ok(x.tiles.length && x.x.length && x.pl, p.id);
        assert.ok(ok(lang, x.tiles.join(' '), [x.tiles.join(' '), x.full]), `${p.id}: kafelki nie dają zdania „${x.full}"`);
        for (const d of x.x) assert.ok(!x.tiles.map(C.base).includes(C.base(d)), `${p.id}: rozpraszacz ${d}`);
      }
      assert.ok(['locked', 'teachable', 'unlocked', 'stale', 'presumed'].includes(e.gramStatus(p.id)), p.id);
    }
  }
  assert.equal(n, 578);
});

test('kontrola zdań: dobre przechodzą, zepsute nie', () => {
  const v = (l, r1, r2, r3) => lib.validate(l, { r1: { s: r1, pl: 'a' }, r2: { s: r2, pl: 'b', x: r3?.x2 }, r3 }, ['Zaprzecz.', 'Zapytaj „gdzie?”.']);
  assert.ok(v('en', 'I met the {boss}.', 'We {have met~meet} the {boss} today.').item);
  assert.equal(v('en', 'I {met~meet/see} him.', 'We {met} her.').item.r1.s, 'I {met} him.');
  for (const [a, b] of [['I met him.', '{x} b'], ['{a} b', 'no gap here'], ['{} b', '{a} c'], ['{a} b', '{x}~[y] c'], ['{a}', '{b} c'], ['Im {a} b.', 'Im {a} b']]) assert.ok(!v('en', a, b).item, a + ' | ' + b);
  assert.ok(!v('jp', '会議 {に}', '{会議^kaigi} に^ni').item, 'brak wymowy');
  assert.ok(!v('ar', '{abc^abc} d^d', '{x^x} y^y').item, 'złe pismo');
  const i = v('en', 'I met the {boss}.', 'We {have met~meet} him.', { q: 'We met.', c: 'Zapytaj „kiedy?”.', a: ['When did we meet?', 'We met.'], x: ['do', 'two words'], x2: ['have met', 'have meet', 'We have meet him today again'] }).item;
  assert.deepEqual(i.r2.x, ['have meet']); assert.deepEqual(i.r3.a, ['When did we meet?']); assert.deepEqual(i.r3.x, ['do']);
  assert.ok(!v('en', 'I met the {boss}.', 'We {met} him.', { q: 'We met.', c: 'Wymyślone polecenie.', a: ['Did we meet?'] }).item.r3);
});

test('kontrola zdań: zapis poprawiany bez pytania modelu i luki, których nie wolno puścić', () => {
  const v = (l, r2, r1 = 'x {y} z') => lib.validate(l, { r1: { s: r1, pl: 'a' }, r2: { s: r2, pl: 'b' } });
  assert.equal(v('uk', 'Цьому {худий|худому} чоловікові {можна~могти} їсти.', 'Це {ніс} тут.').item.r2.s, 'Цьому {худому} чоловікові {можна~могти} їсти.');
  assert.equal(v('ar', '{عمل^ ʿamal} في^ fī البيت^al-bayt', '{بيت^bayt} كبير^ kabīr').item.r2.s, '{عمل^ʿamal} في^fī البيت^al-bayt');
  for (const [l, s] of [['es', 'Está cerca de {el río} hoy.'], ['pt', 'O que tens n{o frigorífico}?'], ['pt', 'Vou a {o mercado} hoje.'], ['it', 'Vado a {il mare} oggi.'], ['fr', 'Je parle de {le film} ici.']]) assert.ok(!v(l, s).item, s);
  for (const [l, s] of [['es', 'Está cerca {del río} hoy.'], ['fr', "C'est l'{idée} de Paul."], ['it', 'Parlo con {il capo} oggi.'], ['de', 'Er wohnt in {dem Haus} dort.']]) assert.ok(v(l, s).item, s + ' ' + v(l, s).why);
});

test('odpowiedź modelu, która jest prawie JSON-em', () => {
  assert.deepEqual(lib.loose('```json\n{"bad":[],}\n```'), { bad: [] });
  assert.deepEqual(lib.loose('{"items":[{"i":0,"c":"Zapytaj „gdzie?"."}]}').items[0].c, 'Zapytaj „gdzie?”.');
  assert.deepEqual(lib.loose('{"items":[{"i":0,"r1":{"s":"a"}},{"i":1,"r1":{"s":"b" "x"}},{"i":2,"r1":{"s":"c"}}]}').items.map((x) => x.i), [0, 2]);
  assert.throws(() => lib.loose('nic'));
});

test('pytanie różniące się tylko znakiem zapytania nie jest zadaniem', () => {
  const r3 = { q: 'El volcán está lejos.', c: 'Zapytaj „gdzie?”.', a: ['¿El volcán está lejos?', '¿Está lejos el volcán?'] };
  assert.deepEqual(lib.validate('es', { r1: { s: 'Veo {el volcán}.', pl: 'a' }, r2: { s: '{Está~estar} lejos.', pl: 'b' }, r3 }).item.r3.a, ['¿Está lejos el volcán?']);
  assert.deepEqual(C.sane({ r3: { ...r3 } }).r3.a, ['¿Está lejos el volcán?']);
  assert.equal(C.sane({ r3: { q: 'È qui.', c: 'x', a: ['È qui?'] } }).r3, undefined);
});

test('kontrola zdań: fiszka w luce, uczciwa podpowiedź, jedno pismo', () => {
  const v = (l, w, r1, r2 = 'a {b} c', x) => lib.validate(l, { r1: { s: r1, pl: 'a' }, r2: { s: r2, pl: 'b', x } }, [], w);
  for (const [l, w, s] of [['de', 'der Garten', 'Er hat {den schönsten} Garten hier.'], ['de', 'umziehen', 'Wir wollen {bald} umziehen.'], ['en', 'the boss', 'My {new} boss is here.']]) assert.equal(v(l, w, s).why, 'r1 fiszka poza luką', s);
  for (const [l, w, s] of [['de', 'der Garten', 'Er hat {den Garten} hier.'], ['de', 'gehen', 'Er ist nach Hause {gegangen}.'], ['en', 'to go', 'We {went} to the good shop.'], ['es', 'ser', '{Soy} de aquí.'], ['it', 'una scala', 'Uso {le scale} mobili.']]) assert.ok(v(l, w, s).item, s + v(l, w, s).why);
  assert.equal(v('en', 'x', 'I {go} home.', 'He {goes~go} there.', ['go']).item.r2.s, 'He {goes} there.');
  assert.equal(v('uk', 'театр', 'Ми {в теatрі} зараз.', 'Ми {тут} є.').why, 'r1 złe pismo');
});

test('luka bez odpowiedzi nie trafia na ekran', () => {
  const it = (r1, r2) => ({ r1: { s: r1, pl: 'a' }, r2: { s: r2, pl: 'b' } });
  for (const [a, b] of [['A {simple} rule.', 'This is {a~jakaś} {…} rule.'], ['A {…} rule.', 'A {simple} rule here.'], ['A {simple} rule.', 'This {is/…} it.']]) {
    assert.ok(!lib.validate('en', it(a, b)).item, a + b); assert.equal(C.sane(it(a, b)), null, a + b);
  }
  assert.ok(lib.validate('en', it('I am {30} today.', 'She {is~be} {30} now.')).item);
  assert.ok(lib.validate('jp', it('{会議^kaigi} です^desu', '{会議^kaigi} に^ni {出ます^demasu~出る^deru}')).item);
  assert.ok(C.sane(it('A {simple} rule.', 'This {is~be} it.')));
});
