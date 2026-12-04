#!/usr/bin/env python3
"""Creates a folder with 500 Markdown files in subfolders.

Usage: large-folder.py TARGET
The target lies outside the repository (not under /tmp, which is a RAM disk).
"""
import random
import sys
from pathlib import Path

COUNT = 500
WORDS = ("rose lilac lavender violet peony wisteria tulip poppy mallow "
         "pastel leaf bud scent bed garden rain dew morning meadow hedge").split()


def paragraph(rng, n):
    return " ".join(rng.choice(WORDS) for _ in range(n)) + "."


def main():
    if len(sys.argv) != 2:
        sys.exit("Usage: large-folder.py TARGET")
    target = Path(sys.argv[1]).resolve()
    if target.exists() and any(target.iterdir()):
        sys.exit(f"{target} is not empty")
    repo = Path(__file__).resolve().parent.parent
    if repo in target.parents or target == repo:
        sys.exit("the target must not be inside the repository")
    rng = random.Random(42)
    folders = [target] + [target / f"group-{g:02d}" / f"sub-{s}"
                          for g in range(10) for s in range(5)]
    for f in folders:
        f.mkdir(parents=True, exist_ok=True)
    for i in range(COUNT):
        d = folders[i % len(folders)]
        name = f"note-{i:03d}-{rng.choice(WORDS)}.md"
        parts = [f"# Note {i}: {rng.choice(WORDS)}", "", paragraph(rng, 40), ""]
        if i % 3 == 0:
            parts += ["## List", ""] + [f"- {paragraph(rng, 4)}" for _ in range(4)] + [""]
        if i % 5 == 0:
            parts += ["| a | b |", "|---|---|", f"| {i} | {rng.randint(0, 99)} |", ""]
        if i % 7 == 0:
            parts += ["```js", f"console.log({i});", "```", ""]
        if i % 11 == 0 and i > 0:
            parts += [f"See [another note](../../../note-{(i * 7) % COUNT:03d}.md).", ""]
        (d / name).write_text("\n".join(parts), encoding="utf-8")
    print(f"{COUNT} files in {len(folders)} folders under {target}")


if __name__ == "__main__":
    main()
