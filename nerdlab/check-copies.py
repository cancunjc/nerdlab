"""Checks that the files NerdLab keeps as copies stay identical.

A mod can only import files from its own folder, so some files live in several
mods and must stay identical (line endings aside). This script fails (exit 1)
when a group in SAME has drifted apart: edit one copy, then copy it over the
others.

Run from anywhere: python -I nerdlab/check-copies.py
"""

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODS = ROOT / "defaults" / "mods"

# Files that must be byte-for-byte the same in every mod that has them.
SAME = [
    ["nerds-agents/cutout.js", "nerdlab-compose/cutout.js", "nerdlab-watch/cutout.js",
     "nerds-pane/cutout.js", "nerds-spaces/cutout.js", "nerds-toast/cutout.js"],
    ["nerds-toast/desk.js", "nerdlab-compose/desk.js", "nerdlab-watch/desk.js"],
    ["nerdlab-worktree/worktree-setup.js", "nerdlab-merge/worktree-setup.js", "nerds-agents/worktree-setup.js"],
    ["nerdlab-git/sh.js", "sheet-tabs/sh.js"],
    ["nerds-agents/agy-quota.py", "nerdlab-usage/agy-quota.py"],
    ["nerdlab-accounts/argv.js", "nerdlab-sleep/argv.js"],
]


def text(rel):
    return (MODS / rel).read_bytes().replace(b"\r\n", b"\n")


def main():
    problems = []
    for group in SAME:
        first = text(group[0])
        for other in group[1:]:
            if text(other) != first:
                problems.append(f"{other} differs from {group[0]}: keep the copies identical")
    # The Superheroes layout is generated from the Paper Agents one (nerds.json).
    sys.dont_write_bytecode = True  # no __pycache__ beside the generator
    spec = importlib.util.spec_from_file_location("superheroes", ROOT / "nerdlab" / "layout" / "superheroes.py")
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    shipped = (ROOT / "defaults" / "layouts" / "superheroes.json").read_bytes().replace(b"\r\n", b"\n")
    if shipped != gen.build().encode("utf-8"):
        problems.append("defaults/layouts/superheroes.json is out of date: run python -I nerdlab/layout/superheroes.py")
    for p in problems:
        print(f"copies: {p}")
    if not problems:
        print("copies: all in sync")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
