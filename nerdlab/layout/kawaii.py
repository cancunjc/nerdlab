"""Writes the Kawaii pets layout (defaults/layouts/kawaii.json) from the Paper Agents one (nerds.json).

Usage (from the repo root):  python -I nerdlab/layout/kawaii.py

Kawaii pets is the same layout with another title, preview and theme, its focused panes framed in the theme's pink
instead of the icon's orange, and its office blocks (nerds-agents) ask for the "kawaii" office style instead of "paper".
Edit nerds.json, then run this; nerdlab/check-copies.py fails while the two have drifted apart.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
LAYOUTS = ROOT / "defaults" / "layouts"
ORANGE, PINK = "#E86A24", "#FF9DBE"  # nerds.json's focus color, the nerds-kawaii theme's accent


def build():
    doc = json.loads((LAYOUTS / "nerds.json").read_text(encoding="utf-8"))
    doc["title"] = "Kawaii pets"
    doc["preview"] = "layouts/kawaii.svg"
    doc["theme"] = "nerds-kawaii"

    def pink(value):
        if isinstance(value, dict):
            if isinstance(value.get("focus"), dict) and value["focus"].get("color") == ORANGE:
                value["focus"]["color"] = PINK
            for v in value.values():
                pink(v)
        elif isinstance(value, list):
            for v in value:
                pink(v)

    pink(doc)

    def walk(node):
        content = node.get("content")
        if isinstance(content, dict) and content.get("mod") == "nerds-agents" and "style" in content.get("props", {}):
            content["props"]["style"] = "kawaii"
        for child in node.get("children", []):
            walk(child)
        for child in node.get("floating", []):
            walk(child)

    walk(doc)
    return json.dumps(doc, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (LAYOUTS / "kawaii.json").write_text(build(), encoding="utf-8", newline="\n")
    sys.exit(0)
