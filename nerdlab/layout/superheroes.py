"""Writes the Superheroes layout (defaults/layouts/superheroes.json) from the Paper Agents one (nerds.json).

Usage (from the repo root):  python -I nerdlab/layout/superheroes.py

Superheroes is the same layout with another title, preview and theme, its panels painted with the theme's hero blue
instead of the Paper Agents' dark gray hex, a gold Searchlight glow instead of Ember, its focused panes framed in the theme's gold
instead of the icon's orange, and its office blocks (nerds-agents) ask for the "heroes" office style instead of "paper". Edit nerds.json, then run this; nerdlab/check-copies.py fails while the two
have drifted apart.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
LAYOUTS = ROOT / "defaults" / "layouts"
ORANGE, GOLD = "#E86A24", "#F2C94C"  # nerds.json's focus color, the nerds-heroes theme's accent
# nerds.json's dark gray hex -> what the nerds-heroes theme calls it (theme names or its steel blue border)
SWAP = {"#11111b": "canvas", "#181825": "chrome", "#1e1e2e": "background", "#313244": "#3A55B0"}


def build():
    doc = json.loads((LAYOUTS / "nerds.json").read_text(encoding="utf-8"))
    doc["title"] = "Superheroes"
    doc["preview"] = "layouts/superheroes.svg"
    doc["theme"] = "nerds-heroes"

    def gold(value):
        if isinstance(value, dict):
            if isinstance(value.get("focus"), dict) and value["focus"].get("color") == ORANGE:
                value["focus"]["color"] = GOLD
            for v in value.values():
                gold(v)
        elif isinstance(value, list):
            for v in value:
                gold(v)

    gold(doc)
    glow = doc["options"]["glow"]
    glow["description"] = "NerdLab: a faint gold searchlight glow around the panels."
    glow["choices"][1]["label"] = "Searchlight"
    glow["set"]["brasa"]["root"]["background"]["image"] = "icons/nerdlab-searchlight.svg"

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
            content["props"]["style"] = "heroes"
        for child in node.get("children", []):
            walk(child)
        for child in node.get("floating", []):
            walk(child)

    walk(doc)
    return json.dumps(doc, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    (LAYOUTS / "superheroes.json").write_text(build(), encoding="utf-8", newline="\n")
    sys.exit(0)
