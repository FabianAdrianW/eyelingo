// Część Serii bez sieci i bez sekretów: opis języków, polecenia dla modelu i kontrola zdań.
// Testy: tests/seria.test.mjs
// ── Języki: nazwa, pismo i to, o czym model najczęściej zapomina ──
export type Lang = { name: string; read?: string; script?: RegExp; note: string }
export const LANGS: Record<string, Lang> = {
  en: { name: "English", note: "Neutral international English." },
  de: { name: "German", note: "Noun flashcards carry an article: put the noun in the gap TOGETHER with its article, inflected for the case the sentence needs. Capitalise nouns." },
  es: { name: "Spanish (Spain)", note: "Noun flashcards carry an article: keep article + noun together in the gap; the contractions del and al belong inside the gap ('cerca {del río}', never 'cerca de {el río}'). Drop subject pronouns unless the Polish sentence needs él/ella/ellos to be unambiguous." },
  fr: { name: "French", note: "Noun flashcards carry an article: keep article + noun together in the gap, with the elision or contraction the sentence needs ('près {du lac}', never 'près de {le lac}')." },
  it: { name: "Italian", note: "Noun flashcards carry an article: keep article + noun together in the gap. Contracted prepositions (al, del, nel, sul) belong inside the gap ('vicino {al fiume}')." },
  pt: { name: "European Portuguese", note: "European, not Brazilian, Portuguese (estar a + infinitive, tu forms, European clitic placement). Keep article + noun together in the gap; contracted prepositions (do, no, ao, pelo) belong inside the gap ('{no frigorífico}', never 'n{o frigorífico}')." },
  nl: { name: "Dutch", note: "Noun flashcards carry an article: keep article + noun together in the gap." },
  no: { name: "Norwegian Bokmål", note: "Bokmål only. Definiteness is a suffix: put the noun in the form the sentence needs." },
  ru: { name: "Russian", script: /[\u0400-\u04FF]/, note: "Cyrillic without stress marks. Inflect the flashcard noun or verb as the sentence requires." },
  uk: { name: "Ukrainian", script: /[\u0400-\u04FF]/, note: "Standard Ukrainian, not Russian or mixed forms. Cyrillic without stress marks. Inflect the flashcard as the sentence requires." },
  jp: { name: "Japanese", read: "Hepburn romaji", script: /[\u3040-\u30FF\u4E00-\u9FFF]/, note: "Polite です/ます style unless the structure demands otherwise. Particles are separate tokens. No sentence-final 。" },
  zh: { name: "Mandarin Chinese (simplified)", read: "pinyin with tone marks", script: /[\u4E00-\u9FFF]/, note: "One token per word, not per character. No sentence-final 。" },
  ko: { name: "Korean", read: "Revised Romanization", script: /[\uAC00-\uD7A3]/, note: "Standard Korean spacing; particles stay attached to their noun inside one token. 해요 style unless the structure demands otherwise." },
  ar: { name: "Modern Standard Arabic", read: "ALA-LC transliteration", script: /[\u0600-\u06FF]/, note: "Unvocalised Arabic script (no harakat). Conjunction wa- and the article al- are written attached to the word." },
}

export type Card = { w: string; t: string }
export type R1 = { s: string; pl: string }
export type R2 = { s: string; pl: string; x?: string[] }
export type R3 = { q: string; c: string; a: string[]; x?: string[] }
export type Item = { r1: R1; r2: R2; r3?: R3 }

export const ckey = (c: Card) => (c.w.trim() + "|" + c.t.trim()).toLowerCase()
// znaki sterujące zapisu zdań nie mogą przyjść z fiszki
export const tidy = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f{}~^|<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n)

export type Spec = { id: string; name: string; text: string; fam: any; cmds: string[]; note: string }

export function sysMake(lang: string, sp: Spec, level: string): string {
  const L = LANGS[lang]
  const rd = L.read
    ? `\nSCRIPT: every token in every ${L.name} string is written as word^reading (reading = ${L.read}; if a reading contains a space use _). Tokens are separated by single spaces. Hints are written the same way (word^reading) unless they are in Polish. No punctuation tokens except a final question mark attached to nothing. Example of the format: ${lang === "jp" ? "この^kono 会社^kaisha で^de {働きたい^hatarakitai} です^desu" : lang === "zh" ? "我^wǒ 想^xiǎng 去^qù {办公室^bàngōngshì}" : lang === "ko" ? "저는^jeoneun {회의를^hoeuireul} 시작해요^sijakhaeyo" : "فتحنا^fataḥnā {المكتب^al-maktab}"}`
    : ""
  return `You write exercise sentences for Polish adults learning ${L.name}. Every sentence practises ONE grammar structure and ONE flashcard.
LANGUAGE NOTES: ${L.note}${rd}

STRUCTURE
${sp.text}
${sp.note ? "Constraint (Polish): " + sp.note + "\n" : ""}
For each flashcard return three rounds. All three sentences must be different, use the structure, and use the flashcard word in exactly the meaning given in Polish (inflect it as the sentence requires).

r1 = {"s","pl"}: a sentence with exactly one gap, written {answer}, that holds the flashcard word in the form this sentence needs. No hint in r1. Always write the real answer between the braces, never dots.
r2 = {"s","pl","x"}: a sentence with two gaps: one gap holds ${sp.fam.g}, written {answer~hint} where hint = ${sp.fam.h || "a short Polish cue"}; the other gap, written {answer}, holds the flashcard word and has NO hint. If the structure is practised on the flashcard word itself (or the flashcard is a verb and the structure is a verb form), use one single gap for it, without a hint. When the target form is split in the sentence (German/Dutch/Norwegian verb brackets, separable prefixes, questions, inserted adverbs or pronouns), put ONLY its decisive part in the gap and leave the rest visible in the sentence, in correct word order; never write "..." or a phrase that breaks word order. If several answers are equally correct, list them: {answer/variant~hint}. "x" = 1 or 2 typical WRONG forms for the grammar gap, only the form itself, never a whole sentence (forms a Polish learner would produce; clearly incorrect here; same script format as the sentence).
r3 = {"q","c","a","x"} (the result must look different from q in writing, not only in pronunciation): "q" = a short correct sentence containing the flashcard (or two short sentences if the command joins sentences), no gaps; "c" = one command in Polish chosen from the list below and copied exactly (you may only replace a word inside „…” or in brackets when the sentence requires it); "a" = array with the correct result sentence first, followed by any other fully correct results; "x" = 1 or 2 single wrong words that a learner might insert. If no command fits the flashcard, omit r3.
COMMANDS: ${sp.cmds.map((c) => "• " + c).join(" ")}

QUALITY RULES
- Level ${level} vocabulary around the flashcard; 4 to 9 words; natural, true-to-life adult situations (work, home, travel, friends). Never absurd or textbook-odd combinations.
- "pl" is a natural Polish translation of the full sentence (without gaps or brackets) and must determine the answers unambiguously: person, number, tense, definiteness. Avoid Polish forms that reveal a speaker's gender (prefer my, wy, oni, on, ona).
- If the flashcard cannot appear naturally with this structure, still write correct natural sentences using the structure and use the flashcard elsewhere in the sentence.
- A gap starts and ends at a word boundary and contains only the final inflected form (never the dictionary form next to it, never the character |).
- Inside Polish texts use the quotation marks „ and ”, never a plain ".
- Round 1 and round 2 must be clearly different sentences.
- Never put the gap answer elsewhere in the same sentence. Do not use the characters { } ~ ^ / except as described.
Return JSON {"items":[{"i":<index>,"r1":{…},"r2":{…},"r3":{…}}]} with one entry per flashcard.`
}

export function sysCritic(lang: string, sp: Spec): string {
  return `You are a strict native-level ${LANGS[lang].name} proofreader fluent in Polish. You get exercise items for the structure "${sp.name}".
Format: {…} marks a gap with its answer, "/" separates accepted variants, "~" introduces a hint${LANGS[lang].read ? ", ^ introduces the transliteration of a token" : ""}. x lists forms that must be WRONG. r3: applying command c to q must give a.
STRUCTURE
${sp.text}
Report ONLY real problems: ungrammatical or clearly unnatural sentence; flashcard used in another meaning than given; structure missing or wrong; Polish translation does not match or leaves the gap answer ambiguous; an entry of x would also be correct; r3 answer is wrong or does not follow the command${LANGS[lang].read ? "; wrong transliteration" : ""}. Do not report matters of taste.
Return JSON {"bad":[{"i":<index>,"r":"r1"|"r2"|"r3","why":"<max 12 words, English>"}]}; empty array if everything is fine.`
}

// Odpowiedź modelu bywa prawie-JSON-em: najpierw całość, potem po naprawie cudzysłowów i przecinków, na końcu pozycja po pozycji.
export function loose(txt: string): any {
  const s = txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)
  const fix = (x: string) => x.replace(/„([^"”„\n]{1,60})"/g, "„$1”").replace(/,\s*([}\]])/g, "$1")
  for (const t of [s, fix(s)]) { try { return JSON.parse(t) } catch (_e) { /* dalej */ } }
  const items: any[] = []
  for (const m of fix(s).matchAll(/\{\s*"i"\s*:/g)) {
    const t = fix(s)
    let d = 0, str = false
    for (let k = m.index!; k < t.length; k++) {
      const c = t[k]
      if (str) { if (c === "\\") k++; else if (c === '"') str = false; continue }
      if (c === '"') str = true
      else if (c === "{") d++
      else if (c === "}" && --d === 0) { try { items.push(JSON.parse(t.slice(m.index!, k + 1))) } catch (_e) { /* ta pozycja przepada */ } break }
    }
  }
  if (!items.length) throw new Error("zły JSON")
  return { items }
}
// drobne odstępstwa zapisu, które da się poprawić bez pytania modelu
const neat = (s: unknown) => typeof s !== "string" ? s : s.normalize("NFC").replace(/\u00a0/g, " ").replace(/\s*\^\s*/g, "^").replace(/\{[^{}~|]*\|([^{}|]+)/g, "{$1").replace(/ {2,}/g, " ").trim()
const neatAll = (r: any) => { if (r && typeof r === "object") for (const k of ["s", "q", "a", "x"]) r[k] = Array.isArray(r[k]) ? r[k].map(neat) : neat(r[k]) }
// przyimek przed luką, który musiał się zlać z rodzajnikiem w luce
// litery dwóch pism w jednym słowie (łacińskie „a" w cyrylicy) wyglądają dobrze, ale nie da się ich wpisać
const MIX = /[a-z][\u0400-\u04FF]|[\u0400-\u04FF][a-z]/i
const SPLIT: Record<string, RegExp> = { es: /(^|\s)(de|a) \{el\s/i, pt: /(^|\s)(de|em|a|por) \{(o|a|os|as)\s/i, it: /(^|\s)(di|a|da|in|su) \{((il|lo|la|i|gli|le)\s|l['’])/i, fr: /(^|\s)(de|à) \{(le|les)\s/i }

// ── Kontrola w kodzie: format, luki, pismo ──
export const gaps = (s: string) => [...s.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1])
function badText(lang: string, s: unknown, wantGaps: [number, number]): string | null {
  if (typeof s !== "string" || !s.trim()) return "pusty tekst"
  if (s.length > 260) return "za długie"
  if ((s.match(/\{/g) || []).length !== (s.match(/\}/g) || []).length || /\{\s*\}|_{2,}|\.\.\./.test(s) || /[~[\]]/.test(s.replace(/\{[^{}]+\}/g, "")) || /\{[^{}]*~[^{}]*~/.test(s)) return "zepsute luki"
  if (/\p{L}\{|\}\p{L}|\|/u.test(s)) return "luka w środku słowa"
  if (gaps(s).some((x) => x.split("~")[0].split("/").some((a) => !/[\p{L}\p{N}]/u.test(a.split("^")[0])))) return "luka bez odpowiedzi"
  if (SPLIT[lang]?.test(s)) return "przyimek bez ściągnięcia"
  const g = gaps(s)
  if (g.length < wantGaps[0] || g.length > wantGaps[1]) return `luki: ${g.length}`
  if (!s.replace(/\{[^{}]+\}/g, "").replace(/[\s.,?!]/g, "")) return "brak kontekstu"
  const L = LANGS[lang], core = s.replace(/~[^{}]*\}/g, "}")
  if (L.script && (!L.script.test(core) || MIX.test(core))) return "złe pismo"
  if (L.read) {
    for (const t of core.replace(/[{}]/g, " ").split(/[\s/]+/).filter(Boolean)) {
      if (/^[.,?!;:،؛؟。？！、，；：…]+$/.test(t)) continue
      if (!/^[^^]+\^[^^]+$/.test(t)) return "brak wymowy: " + t
    }
  } else if (core.includes("^")) return "zbędny znak ^"
  return null
}
const bareText = (s: string) => s.split(/\s+/).map((t) => t.replace(/~[^{}]*\}/g, "}").replace(/[{}]/g, "").split("^")[0]).join(" ").replace(/[.,?!;:¿¡،؛؟。？！、，；：…\s]/g, "").toLowerCase()
const shape = (c: string) => c.replace(/„[^”]*”/g, "„”").replace(/\([^)]*\)/g, "()").replace(/[.\s]+$/, "").toLowerCase()
// Fiszka musi być w luce, nie obok niej: „den {schönsten} Garten" dla fiszki „der Garten" to nie to ćwiczenie.
const plainText = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u065f]/g, "")
function outside(s: string, w: string): boolean {
  const core = plainText(w).replace(/\([^)]*\)/g, " ").split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || ""
  if (core.length < 3) return false
  const stem = /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7A3]/.test(core) ? core : core.slice(0, Math.max(4, core.length - 2))
  const nat = plainText(s.replace(/\^[^\s{}~/]+/g, "").replace(/~[^{}]*\}/g, "}"))
  return !gaps(nat).some((g) => g.includes(stem)) && nat.replace(/\{[^{}]*\}/g, " ").split(/[^\p{L}\p{N}]+/u).some((t) => t.startsWith(stem))
}
export function validate(lang: string, it: any, cmds: string[] = [], word = ""): { item?: Item; why?: string } {
  if (!it || typeof it !== "object") return { why: "brak pozycji" }
  const read = !!LANGS[lang].read
  neatAll(it.r1); neatAll(it.r2); neatAll(it.r3)
  const e1 = badText(lang, it.r1?.s, [1, 1]) || (it.r1?.pl && !/[{}^~]/.test(it.r1.pl) ? null : "r1.pl")
  if (e1) return { why: "r1 " + e1 }
  const e2 = badText(lang, it.r2?.s, [1, 2]) || (it.r2?.pl && !/[{}^~]/.test(it.r2.pl) ? null : "r2.pl")
  if (e2) return { why: "r2 " + e2 }
  // runda 1 to wybór gotowej formy: jedna odpowiedź, bez podpowiedzi
  const s1 = it.r1.s.trim().replace(/\{([^{}]+)\}/, (_m: string, g: string) => `{${g.split("~")[0].split("/")[0].trim()}}`)
  const wrong = [].concat(it.r2.x ?? []).map((x) => bareText(String(x)))
  const s2 = it.r2.s.trim().replace(/\{([^{}]+)\}/g, (_m: string, g: string) => {
    const [a, h] = g.split("~").map((x) => x.trim())
    // podpowiedź równa błędnej formie wprowadza w błąd
    return `{${a}${h && !wrong.includes(bareText(h)) ? "~" + h : ""}}`
  })
  if (word && outside(s1, word)) return { why: "r1 fiszka poza luką" }
  if (bareText(s1) === bareText(s2.replace(/\/[^{}~]+/g, ""))) return { why: "r1 i r2 takie same" }
  const str = (a: unknown, n: number) => [...new Set((Array.isArray(a) ? a : typeof a === "string" ? [a] : []).map((x) => String(x).trim()).filter((x) => x && x.length < 200 && !/[{}~/]|\.\.\./.test(x) && !MIX.test(x)))].slice(0, n)
  const g2 = gaps(s2).flatMap((g) => g.split("~")[0].split("/")).map((x) => x.trim())
  const longest = Math.max(...g2.map((x) => x.split(/\s+/).length))
  const ok = (x: string) => !read || x.split(/\s+/).every((t) => /^[^^]+\^[^^]+$/.test(t))
  const out: Item = {
    r1: { s: s1, pl: String(it.r1.pl).trim().slice(0, 240) },
    r2: { s: s2, pl: String(it.r2.pl).trim().slice(0, 240), x: str(it.r2.x, 4).filter((x) => ok(x) && x.split(/\s+/).length <= longest + 1 && !g2.some((g) => bareText(g) === bareText(x))).slice(0, 2) },
  }
  const r3 = it.r3
  if (r3 && !badText(lang, r3.q, [0, 0])) {
    const a = str(r3.a, 8).filter((x) => !badText(lang, x, [0, 0]) && bareText(x) !== bareText(r3.q))
    const c = String(r3.c || "").trim()
    if (a.length && c && c.length < 120 && (!cmds.length || cmds.some((k) => shape(k) === shape(c)))) {
      const inA = new Set(a[0].split(/\s+/).map(bareText))
      out.r3 = { q: r3.q.trim(), c, a, x: str(r3.x, 4).filter((x) => ok(x) && !/\s/.test(x) && !inA.has(bareText(x))).slice(0, 2) }
    }
  }
  return { item: out }
}
