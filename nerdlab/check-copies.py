"""Checks the files NerdLab keeps as copies (nerdlab/README.md, «Copias»).

A mod can only import files from its own folder, so some files live in several
mods and must stay identical, and some mods start from a copy of an upstream
mod. This script fails (exit 1) when:

- a group of copies is no longer identical (line endings aside);
- a verbatim copy of an upstream file differs from its original (after a merge:
  copy the original again and port what NerdLab overrides);
- the upstream original of an adapted copy changed since it was last ported
  (its SHA-256 is kept in nerdlab/copies.json): port the change, then run
  `python -I nerdlab/check-copies.py --record` to take the new hash.

Run from anywhere: python -I nerdlab/check-copies.py
"""

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODS = ROOT / "defaults" / "mods"
RECORD = ROOT / "nerdlab" / "copies.json"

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

# Verbatim copies of an upstream mod file: copy -> original.
VERBATIM = {
    "nerdlab-files/upstream.js": "files/main.js",
    "nerdlab-changes/upstream.js": "changes/main.js",
}

# Adapted copies: copy -> upstream original it was ported from.
ADAPTED = {
    "nerdlab-worktree/main.js": "worktree/main.js",
}


def text(rel):
    return (MODS / rel).read_bytes().replace(b"\r\n", b"\n")


def digest(rel):
    return hashlib.sha256(text(rel)).hexdigest()


def main():
    record = "--record" in sys.argv[1:]
    problems = []
    for group in SAME:
        first = text(group[0])
        for other in group[1:]:
            if text(other) != first:
                problems.append(f"{other} differs from {group[0]}: keep the copies identical")
    for copy, original in VERBATIM.items():
        if text(copy) != text(original):
            problems.append(f"{copy} differs from {original}: copy the original again and port NerdLab's overrides")
    saved = json.loads(RECORD.read_text(encoding="utf-8")) if RECORD.exists() else {}
    if record:
        saved = {copy: {"original": original, "sha256": digest(original)} for copy, original in ADAPTED.items()}
        RECORD.write_text(json.dumps(saved, indent=2) + "\n", encoding="utf-8")
        print(f"Recorded {len(saved)} upstream original(s) in {RECORD.relative_to(ROOT)}")
    for copy, original in ADAPTED.items():
        known = saved.get(copy, {}).get("sha256")
        if known != digest(original):
            problems.append(f"{original} changed since {copy} was ported: port the change, then run with --record")
    for p in problems:
        print(f"copies: {p}")
    if not problems:
        print("copies: all in sync")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
