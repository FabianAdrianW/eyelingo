// Loads the real grammar engine (grammar-engine.js, kept identical to the copy inlined in
// index.html/app.html — see tools/sync_grammar_engine.py) into an isolated sandbox.
// No browser, no Supabase: fetch reads grammar banks from disk, localStorage is in memory.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ENGINE = readFileSync(ROOT + 'grammar-engine.js', 'utf8');

export async function loadEngine({ lang = 'es', level = 'A1', state = null } = {}) {
  const store = new Map();
  if (state) store.set('lex_gram_state_' + lang, JSON.stringify(state));
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    addEventListener() {},
    fetch: async (url) => {
      try {
        const body = readFileSync(ROOT + String(url).split('?')[0], 'utf8');
        return { ok: true, status: 200, json: async () => JSON.parse(body) };
      } catch {
        return { ok: false, status: 404, json: async () => ({}) };
      }
    },
    Promise, JSON, Date, Math, RegExp, String, Array, Object, Number, Error, setTimeout,
  };
  sandbox.window = sandbox;
  sandbox._lexLang = lang;
  sandbox._gramLevel = level;
  vm.createContext(sandbox);
  vm.runInContext(ENGINE, sandbox, { filename: 'grammar-engine.js' });
  await sandbox.gramBankLoad(lang);
  return sandbox;
}

export function bankFile(code) {
  return JSON.parse(readFileSync(`${ROOT}data/grammar/grammar-bank.${code}.json`, 'utf8'));
}
