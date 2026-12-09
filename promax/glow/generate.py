"""Genera el fondo glow de HerdrProMax.

Escribe un SVG por color en defaults/icons/promax-glow-<color>.svg (la app
instala esa carpeta en <home>/icons; defaults/mods/ no sirve porque cada
carpeta ahí debe ser un mod con main.js) y pone (o reemplaza) la
opción "glow" al final de "options" en defaults/layouts/main.json. Settings >
Look la muestra sola, como cualquier opción de layout.

Uso (desde la raíz del repo):  python -I promax/glow/generate.py
Volver a correrlo después de cada merge de upstream es seguro: si la opción ya
existe la reemplaza, y deja intacto el resto de main.json.

Límite de la app: una opción "choice" admite de 2 a 6 valores (Off + 5 colores).
"""
import json
import pathlib
import re
import sys

# Paletas de MahzzTerm (src/temas.ts): tono principal y segundo tono.
# Hielo (#5b8fd6 / #cfe6ff) quedó fuera por el límite de 6 valores.
PRESETS = [
    ("morado", "Morado", "#8b45ff", "#c9a6ff"),
    ("azul", "Azul", "#1a8fe3", "#7fe3f5"),
    ("oceano", "Océano", "#2f6fe8", "#6fe0c8"),
    ("esmeralda", "Esmeralda", "#17b885", "#8bf0cf"),
    ("aurora", "Aurora", "#25b4c4", "#b7a4ff"),
]
BASE = "#050507"
W, H = 1600, 1000
TRANSPARENT = "#00000000"

SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
  <!-- HerdrProMax glow "{name}": negro con brillos de dos tonos, al estilo MahzzTerm.
       Generado por promax/glow/generate.py; no editar a mano. -->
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


def glow_option() -> dict:
    """La opción de layout: cada color pone su imagen de fondo en la raíz y
    vuelve transparentes las capas que la tapan (zona de trabajo, marco de los
    paneles, fondo de la terminal)."""
    return {
        "kind": "choice",
        "label": "Glow",
        "description": "HerdrProMax: black background with glows in two tones, like MahzzTerm. Best with a dark theme.",
        "default": "off",
        "choices": [{"value": "off", "label": "Off"}]
        + [{"value": v, "label": label} for v, label, _, _ in PRESETS],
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
            for v, _, _, _ in PRESETS
        },
    }


def write_svgs(repo: pathlib.Path) -> None:
    out = repo / "defaults" / "icons"
    for old in out.glob("promax-glow-*.svg"):
        old.unlink()
    for value, _label, c1, c2 in PRESETS:
        svg = SVG.format(w=W, h=H, name=value, c1=c1, c2=c2, base=BASE,
                         rx1=int(W * 0.95), ry1=int(H * 1.10),
                         rx2=int(W * 0.70), ry2=int(H * 0.85))
        (out / f"promax-glow-{value}.svg").write_text(svg, encoding="utf-8", newline="\n")


def upsert_option(layout: pathlib.Path) -> None:
    raw = layout.read_bytes().decode("utf-8")
    newline = "\r\n" if "\r\n" in raw else "\n"
    text = raw.replace("\r\n", "\n")

    # Quita una opción glow anterior: va del '"glow": {' de 4 espacios hasta el
    # cierre de "options" ('\n  },'), siempre al final del bloque.
    text = re.sub(r',\n    "glow": \{\n.*?\n    \}(?=\n  \},\n  "preview")', "", text, flags=re.S)

    block = json.dumps({"glow": glow_option()}, indent=2, ensure_ascii=False)
    inner = "\n".join("  " + line for line in block.splitlines()[1:-1])
    anchor = '    }\n  },\n  "preview"'
    if text.count(anchor) != 1:
        sys.exit(f"main.json cambió de forma: el ancla aparece {text.count(anchor)} veces (se esperaba 1)")
    text = text.replace(anchor, "    },\n" + inner + '\n  },\n  "preview"')

    options = list(json.loads(text)["options"])
    if options.count("glow") != 1 or options[-1] != "glow":
        sys.exit(f"resultado inesperado en options: {options}")
    layout.write_bytes(text.replace("\n", newline).encode("utf-8"))
    print("main.json: opciones", options)


def main() -> None:
    repo = pathlib.Path(__file__).resolve().parents[2]
    write_svgs(repo)
    upsert_option(repo / "defaults" / "layouts" / "main.json")
    print("SVG:", sorted(p.name for p in (repo / "defaults/icons").glob("promax-glow-*.svg")))


main()
