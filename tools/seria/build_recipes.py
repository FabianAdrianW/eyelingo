#!/usr/bin/env python3
"""Buduje data/grammar/seria-recipes.json z tools/seria/recipes.txt.

Każdy punkt banku gramatyki musi mieć przepis: jak struktura jest ćwiczona w Serii.
Linia: id rodzina | polecenie; polecenie # uwaga dla generatora zdań

    python3 tools/seria/build_recipes.py          # zapisz JSON
    python3 tools/seria/build_recipes.py --check  # błąd, gdy brakuje przepisu albo JSON jest nieaktualny (CI)
"""
import json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "data/grammar/seria-recipes.json"
PERSON = ["Powiedz to o niej.", "Powiedz to o nich.", "Powiedz to o nas."]
YN = ["Zaprzecz.", "Zapytaj o to."]

# g = co sprawdza luka gramatyczna, h = podpowiedź pod luką, t = domyślne polecenia rundy 3
FAM = {
    "verb": ("the whole verb phrase in the target form", "base form of the verb", YN + PERSON),
    "be": ("the correct form of the verb 'to be' (or its equivalent in this structure)", "base form of the verb", YN + PERSON),
    "have": ("the correct form of the possession structure", "base form of the verb", YN + PERSON),
    "modal": ("the modal form together with the main verb", "base form of the main verb", YN + PERSON),
    "inf": ("the whole verb pattern (first verb + second verb form)", "base forms joined with +", YN + PERSON),
    "refl": ("the reflexive verb form including the pronoun or suffix", "base form of the verb", YN + PERSON),
    "like": ("the whole liking structure in the correct form", "base form", YN + PERSON),
    "exist": ("the existence structure in the correct form", "base form", YN + ["Powiedz to w liczbie mnogiej."]),
    "choice": ("the one form of the two competing forms that this context requires", "base form", YN),
    "pron": ("the pronoun in the correct form", "the Polish pronoun", ["Zastąp dopełnienie zaimkiem.", "Zastąp osobę zaimkiem."]),
    "poss": ("the possessive form", "the owner, in Polish", ["Powiedz, że to należy do niej.", "Powiedz, że to należy do nas."]),
    "dem": ("the demonstrative in the correct form", "Polish: ten / tamten", ["Powiedz to o czymś, co jest dalej.", "Powiedz to w liczbie mnogiej."]),
    "art": ("the flashcard noun with the article or definiteness marker this context requires", "", ["Zmień na liczbę mnogą.", "Powiedz, że chodzi o konkretną rzecz."]),
    "plur": ("the flashcard word in the required number", "", ["Powiedz to w liczbie mnogiej.", "Powiedz to w liczbie pojedynczej."]),
    "case": ("the flashcard noun in the required case, with its article or ending", "", ["Zaprzecz.", "Powiedz to o niej."]),
    "agr": ("the adjective in the form agreeing with its noun", "base form of the adjective", ["Powiedz to w liczbie mnogiej.", "Zaprzecz."]),
    "ques": ("the question word or question operator", "Polish question word", ["Zapytaj o to.", "Zapytaj „gdzie?”.", "Zapytaj „kiedy?”."]),
    "neg": ("the negated form", "base form of the verb", ["Zaprzecz.", "Powiedz, że jednak tak jest."]),
    "order": ("the element whose position this structure governs (verb or adverbial)", "base form", ["Zacznij zdanie od określenia czasu."]),
    "prep": ("the preposition with whatever it forces (contraction, article or case ending)", "Polish preposition", ["Zapytaj „gdzie?”.", "Zaprzecz."]),
    "quant": ("the quantity word in the correct form", "Polish quantity word", YN),
    "comp": ("the comparative form with its linking word", "base form of the adjective", ["Odwróć porównanie.", "Zaprzecz."]),
    "sup": ("the superlative form", "base form of the adjective", ["Powiedz, że to najlepszy przykład w grupie.", "Zapytaj o to."]),
    "join": ("the linking word together with the word whose form or position it changes", "Polish linking word", ["Połącz oba zdania."]),
    "rel": ("the relative word", "Polish: który / gdzie", ["Połącz oba zdania w jedno zdanie względne."]),
    "cond": ("the verb form required in this conditional clause", "base form of the verb", ["Połącz oba zdania w warunek."]),
    "pass": ("the whole passive or impersonal verb phrase", "base form of the verb", ["Zmień na stronę bierną.", "Zaprzecz.", "Zapytaj o to."]),
    "report": ("the reported verb form or linking word", "base form of the verb", ["Przekaż dalej, co powiedziała Anna."]),
    "imp": ("the request or command form", "base form of the verb", ["Zakaż tego.", "Zmień na uprzejmą prośbę."]),
    "adv": ("the adverb together with the neighbouring word, in the correct position", "Polish adverb", YN),
    "num": ("the number with the noun or counter form it requires", "the number, as a digit", ["Zmień liczbę na „dwa”."]),
    "time": ("the time expression", "Polish time expression", ["Zapytaj „kiedy?”."]),
    "part": ("the particle, or the noun with the particle attached", "Polish function: temat / dopełnienie / miejsce", YN),
    "reg": ("the verb form in the required register", "base form of the verb", ["Powiedz to formalnie.", "Powiedz to nieformalnie."]),
    "fixed": ("the whole fixed expression", "Polish meaning", YN),
}


def parse():
    pts, lang = {}, None
    for n, raw in enumerate((ROOT / "tools/seria/recipes.txt").read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line:
            continue
        if line[0] == "@":
            lang = line[1:]
            continue
        line, _, note = line.partition(" # ")
        head, _, cmds = line.partition(" | ")
        pid, fam = head.split()
        assert fam in FAM, f"linia {n}: nieznana rodzina {fam}"
        key = f"{lang}.{pid}"
        assert key not in pts, f"linia {n}: powtórzony {key}"
        r = {"f": fam}
        t = [c.strip() for c in cmds.split("; ") if c.strip()]
        if t:
            assert all(c[-1] in ".?" and c[0].isupper() for c in t), f"linia {n}: polecenie bez kropki albo wielkiej litery: {t}"
            r["t"] = t
        if note.strip():
            r["n"] = note.strip()
        pts[key] = r
    return pts


def main():
    pts = parse()
    ids = [p["id"] for f in sorted((ROOT / "data/grammar").glob("grammar-bank.*.json")) for p in json.loads(f.read_text(encoding="utf-8"))["points"]]
    missing, extra = sorted(set(ids) - set(pts)), sorted(set(pts) - set(ids))
    if missing or extra:
        sys.exit(f"Brak przepisu: {missing}\nPrzepis bez punktu w banku: {extra}")
    doc = {"v": 1, "families": {k: {"g": g, "h": h, "t": t} for k, (g, h, t) in FAM.items()}, "points": pts}
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            sys.exit("seria-recipes.json jest nieaktualny. Uruchom: python3 tools/seria/build_recipes.py")
        print(f"OK: {len(pts)} przepisów")
        return
    OUT.write_text(text, encoding="utf-8")
    print(f"zapisano {len(pts)} przepisów, {len(text)//1024} KB")


main()
