"""Aplica los cambios de HerdrProMax al layout principal (defaults/layouts/main.json).

Uso (desde la raíz del repo):  python -I promax/layout/generate.py

Es idempotente: quita lo que puso antes y lo vuelve a poner, así que sirve tanto
para actualizar como para resolver un conflicto de merge (quedarse con el
main.json de upstream y correr esto). upstream escribe el archivo con
json.dumps(indent=2), así que reescribirlo entero no cambia sus líneas.

Qué hace:
1. El bloque `files` usa el mod `promax-files` (panel de archivos ProMax) y el
   bloque `changes`, `promax-changes` (aceptar/revertir por archivo). La raíz
   declara `link_handlers: ["promax-files"]`: Ctrl+clic en una ruta la abre ahí.
2. Agrega `main-right`: copia de `main` (las terminales) a la derecha del panel,
   oculta. La opción "Files panel: Left" oculta `main` y la muestra, así el panel
   queda a la izquierda sin mover bloques (los layouts no pueden reordenarse).
3. Toda opción que cambie `main` cambia igual `main-right` (pane_gaps, glow...).
4. Opción `glow`: fondo negro con brillos de dos tonos (colores de MahzzTerm);
   escribe los SVG en defaults/icons/promax-glow-<color>.svg.
5. Opción `files_dock`: Right / Left / Maximized. Maximized oculta las terminales
   y deja el panel siempre visible ocupando la zona de trabajo.
Límite de la app: una opción "choice" admite de 2 a 6 valores.
"""
import copy
import json
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[2]
LAYOUT = REPO / "defaults" / "layouts" / "main.json"
ICONS = REPO / "defaults" / "icons"
OURS = ("glow", "files_dock")  # opciones propias, al final de "options"
TRANSPARENT = "#00000000"

# Paletas de MahzzTerm (src/temas.ts): tono principal y segundo tono.
# Hielo (#5b8fd6 / #cfe6ff) quedó fuera por el límite de 6 valores.
GLOW = [
    ("morado", "Morado", "#8b45ff", "#c9a6ff"),
    ("azul", "Azul", "#1a8fe3", "#7fe3f5"),
    ("oceano", "Océano", "#2f6fe8", "#6fe0c8"),
    ("esmeralda", "Esmeralda", "#17b885", "#8bf0cf"),
    ("aurora", "Aurora", "#25b4c4", "#b7a4ff"),
]
BASE = "#050507"
W, H = 1600, 1000

SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
  <!-- HerdrProMax glow "{name}": negro con brillos de dos tonos, al estilo MahzzTerm.
       Generado por promax/layout/generate.py; no editar a mano. -->
  <defs>
    <radialGradient id="primary" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="scale({rx1} {ry1})">
      <stop offset="0" stop-color="{c1}" stop-opacity="0.34"/>
      <stop offset="0.45" stop-color="{c1}" stop-opacity="0.12"/>
      <stop offset="1" stop-color="{c1}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="secondary" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate({w} {h}) scale({rx2} {ry2})">
      <stop offset="0" stop-color="{c2}" stop-opacity="0.20"/>
      <stop offset="0.5" stop-color="{c2}" stop-opacity="0.06"/>
      <stop offset="1" stop-color="{c2}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="{w}" height="{h}" fill="{base}"/>
  <rect width="{w}" height="{h}" fill="url(#primary)"/>
  <rect width="{w}" height="{h}" fill="url(#secondary)"/>
</svg>
"""


def nodes(node, parent=None):
    yield node, parent
    for child in node.get("children", []):
        yield from nodes(child, node)


def find(root, node_id):
    for node, parent in nodes(root):
        if node.get("id") == node_id:
            return node, parent
    sys.exit(f"main.json no tiene el nodo {node_id!r}: upstream cambió la estructura, revisa este script")


def glow_option():
    """Cada color pone su imagen de fondo en la raíz y vuelve transparentes las
    capas que la tapan (zona de trabajo, marco de los paneles, terminal)."""
    return {
        "kind": "choice",
        "label": "Glow",
        "description": "HerdrProMax: black background with glows in two tones, like MahzzTerm. Best with a dark theme.",
        "default": "off",
        "choices": [{"value": "off", "label": "Off"}] + [{"value": v, "label": label} for v, label, _, _ in GLOW],
        "set": {
            v: {
                "root": {
                    "background": {"image": f"icons/promax-glow-{v}.svg", "fit": "cover"},
                    "terminal_opacity": 0.0,
                },
                "sheet": {"background": TRANSPARENT},
                "main": {
                    "background": TRANSPARENT,
                    "content": {
                        "pane": {
                            "background": TRANSPARENT,
                            "border": {"width": 1, "color": TRANSPARENT},
                            "header": {"program_background": False},
                        }
                    },
                },
            }
            for v, _, _, _ in GLOW
        },
    }


def dock_option():
    return {
        "kind": "choice",
        "label": "Files panel",
        "description": "HerdrProMax: where the Files and Changes panel sits. Maximized fills the work area until you pick a side again.",
        "default": "right",
        "choices": [
            {"value": "right", "label": "Right"},
            {"value": "left", "label": "Left"},
            {"value": "max", "label": "Maximized"},
        ],
        "set": {
            "left": {"main": {"hidden": True}, "main-right": {"hidden": False}},
            "max": {
                "main": {"hidden": True},
                "panel": {"hidden": False, "size": {"weight": 1}, "max": 100000},
            },
        },
    }


def write_glow_svgs():
    for old in ICONS.glob("promax-glow-*.svg"):
        old.unlink()
    for value, _label, c1, c2 in GLOW:
        svg = SVG.format(w=W, h=H, name=value, c1=c1, c2=c2, base=BASE,
                         rx1=int(W * 0.95), ry1=int(H * 1.10), rx2=int(W * 0.70), ry2=int(H * 0.85))
        (ICONS / f"promax-glow-{value}.svg").write_text(svg, encoding="utf-8", newline="\n")


def main():
    layout = json.loads(LAYOUT.read_text(encoding="utf-8"))
    options = layout["options"]

    # Quita lo que pusimos antes.
    for key in OURS:
        options.pop(key, None)
    for node, parent in list(nodes(layout)):
        if node.get("id") == "main-right":
            parent["children"].remove(node)
    for option in options.values():
        for patches in option.get("set", {}).values():
            patches.pop("main-right", None)

    # 1. Panel de archivos ProMax.
    files, _ = find(layout, "files")
    files["content"]["mod"] = "promax-files"
    changes, _ = find(layout, "changes")
    changes["content"]["mod"] = "promax-changes"
    layout["link_handlers"] = ["promax-files"]

    # 2. main-right, oculto, justo después del panel.
    main_node, sheet = find(layout, "main")
    panel, panel_parent = find(layout, "panel")
    if panel_parent is not sheet:
        sys.exit("`main` y `panel` ya no son hermanos: revisa este script")
    right = copy.deepcopy(main_node)
    right["id"] = "main-right"
    right["hidden"] = True
    sheet["children"].insert(sheet["children"].index(panel) + 1, right)

    # 4. Glow (antes de reflejar, para que también cubra main-right).
    options["glow"] = glow_option()

    # 3. Lo que una opción le hace a main, también a main-right.
    for option in options.values():
        for patches in option.get("set", {}).values():
            if "main" in patches:
                patches["main-right"] = copy.deepcopy(patches["main"])

    # 5. Lado del panel (no se refleja: decide cuál de los dos se ve).
    options["files_dock"] = dock_option()

    LAYOUT.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    write_glow_svgs()
    print("main.json: opciones", list(options))


main()
