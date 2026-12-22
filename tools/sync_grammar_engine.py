#!/usr/bin/env python3
"""Regenerates grammar-engine.js (reference copy) from the engine block in index.html.

The engine runs inlined in index.html and app.html; grammar-engine.js is a read-only
reference copy that must match them character for character.

    python3 tools/sync_grammar_engine.py          # rewrite grammar-engine.js from index.html
    python3 tools/sync_grammar_engine.py --check  # exit 1 if any copy has drifted (used in CI)
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MARKER = "/* ═══ EYELINGO — GRAMMAR ENGINE v1.0"
TAIL = "[gram] pobrano z Supabase:"
END = "\n})();"
HOSTS = ["index.html", "app.html"]
REF = ROOT / "grammar-engine.js"


def engine_block(text: str, where: str) -> str:
    if text.count(MARKER) != 1:
        sys.exit(f"{where}: expected exactly one engine marker, found {text.count(MARKER)}")
    start = text.index(MARKER)
    end = text.index(END, text.index(TAIL, start)) + len(END)
    return text[start:end]


def main() -> int:
    blocks = {h: engine_block((ROOT / h).read_text(encoding="utf-8"), h) for h in HOSTS}
    source = blocks[HOSTS[0]]
    drift = [h for h, b in blocks.items() if b != source]
    if drift:
        print(f"Engine copies differ between {HOSTS[0]} and {', '.join(drift)} - fix the HTML first.")
        return 1

    ref_text = REF.read_text(encoding="utf-8")
    header = ref_text[: ref_text.index(MARKER)]
    wanted = header + source + "\n"

    if "--check" in sys.argv:
        if ref_text != wanted:
            print("grammar-engine.js is out of date. Run: python3 tools/sync_grammar_engine.py")
            return 1
        print(f"OK: grammar-engine.js matches {', '.join(HOSTS)} ({len(source)} chars)")
        return 0

    REF.write_text(wanted, encoding="utf-8")
    print(f"Wrote grammar-engine.js from {HOSTS[0]} ({len(source)} chars)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
