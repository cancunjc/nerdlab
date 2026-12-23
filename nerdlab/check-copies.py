"""Checks that the files NerdLab keeps as copies stay identical.

A mod can only import files from its own folder, so some files live in several
mods and must stay identical (line endings aside). This script fails (exit 1)
when a group in SAME has drifted apart: edit one copy, then copy it over the
others.

It also looks for two mistakes nothing else reports: a drawing that doesn't
parse (never shown, and tried again on every frame) and `process.env` in a mod
(mods have none, so the line throws).

Run from anywhere: python -I nerdlab/check-copies.py
"""

import importlib.util
import re
import sys
import xml.parsers.expat
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODS = ROOT / "defaults" / "mods"

# Files that must be byte-for-byte the same in every mod that has them.
SAME = [
    ["nerds-agents/cutout.js", "nerdlab-compose/cutout.js", "nerdlab-watch/cutout.js",
     "nerds-pane/cutout.js", "nerds-spaces/cutout.js", "nerds-toast/cutout.js"],
    ["nerds-toast/desk.js", "nerdlab-compose/desk.js", "nerdlab-watch/desk.js"],
    ["nerdlab-worktree/worktree-setup.js", "nerdlab-merge/worktree-setup.js", "nerds-agents/worktree-setup.js", "nerdlab-combat/worktree-setup.js"],
    ["nerdlab-git/sh.js", "sheet-tabs/sh.js"],
    ["nerdlab-fork/session.js", "nerdlab-timeline/session.js", "nerdlab-flow/session.js"],
    ["nerdlab-timeline/follow.js", "nerdlab-flow/follow.js"],
    ["nerdlab-timeline/transcript.js", "nerdlab-flow/transcript.js"],
    ["nerds-agents/agy-quota.py", "nerdlab-usage/agy-quota.py"],
    ["nerdlab-accounts/argv.js", "nerdlab-sleep/argv.js", "nerdlab-fork/argv.js"],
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
    # The Superheroes and Kawaii pets layouts are generated from the Paper Agents one (nerds.json).
    sys.dont_write_bytecode = True  # no __pycache__ beside the generators
    for name in ("superheroes", "kawaii"):
        spec = importlib.util.spec_from_file_location(name, ROOT / "nerdlab" / "layout" / f"{name}.py")
        gen = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(gen)
        shipped = (ROOT / "defaults" / "layouts" / f"{name}.json").read_bytes().replace(b"\r\n", b"\n")
        if shipped != gen.build().encode("utf-8"):
            problems.append(f"defaults/layouts/{name}.json is out of date: run python -I nerdlab/layout/{name}.py")
    for path in sorted((ROOT / "defaults").rglob("*.svg")):
        try:
            xml.parsers.expat.ParserCreate().Parse(path.read_bytes(), True)
        except xml.parsers.expat.ExpatError as e:
            problems.append(f"{path.relative_to(ROOT)} doesn't parse: {e}")
        svg = path.read_text(encoding="utf-8")
        lost = set(re.findall(r"url\(#([^)]+)\)", svg)) - set(re.findall(r'\bid="([^"]+)"', svg))
        if lost:
            problems.append(f"{path.relative_to(ROOT)} uses shapes it doesn't have: {', '.join(sorted(lost))}")
    for path in sorted((ROOT / "defaults").rglob("*.js")):
        # opencode-status.js runs in OpenCode, not here.
        if path.name != "opencode-status.js" and b"process.env" in path.read_bytes():
            problems.append(f"{path.relative_to(ROOT)} uses process.env, which mods don't have")
    for p in problems:
        print(f"copies: {p}")
    if not problems:
        print("copies: all in sync")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
