"""Writes the Kawaii pets layout (defaults/layouts/kawaii.json) from the Paper Agents one (nerds.json).

Usage (from the repo root):  python -I nerdlab/layout/kawaii.py

Kawaii pets is the same layout with another title, preview and theme (a light pink one), its panels painted with the
theme's colors, no Ember glow by default instead of the Paper Agents' dark Catppuccin hex, its focused panes framed in the theme's pink
instead of the icon's orange, and its office blocks (nerds-agents) ask for the "kawaii" office style instead of "paper".
Edit nerds.json, then run this; nerdlab/check-copies.py fails while the two have drifted apart.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
LAYOUTS = ROOT / "defaults" / "layouts"
ORANGE, PINK = "#E86A24", "#E8588F"  # nerds.json's focus color, the nerds-kawaii theme's accent
# nerds.json's dark Catppuccin hex -> what the light pink nerds-kawaii theme calls it (theme names or its pink border)
SWAP = {"#11111b": "canvas", "#181825": "chrome", "#1e1e2e": "background", "#313244": "#E9B3CC"}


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
    doc["options"]["glow"]["default"] = "off"  # the Ember glow is a dark orange image: pink canvas instead

    def paint(value):
        if isinstance(value, dict):
            for k, v in value.items():
                if isinstance(v, str) and v in SWAP:
                    value[k] = SWAP[v]
                else:
                    paint(v)
        elif isinstance(value, list):
            for v in value:
                paint(v)

    paint(doc)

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
