"""Aplica los cambios de NerdLab al layout principal (defaults/layouts/main.json).

Uso (desde la raíz del repo):  python -I nerdlab/layout/generate.py

Es idempotente: quita lo que puso antes y lo vuelve a poner, así que sirve tanto
para actualizar como para resolver un conflicto de merge (quedarse con el
main.json de upstream y correr esto). upstream escribe el archivo con
json.dumps(indent=2), así que reescribirlo entero no cambia sus líneas.

Qué hace:
1. El bloque `files` usa el mod `nerdlab-files` (panel de archivos NerdLab) y el
   bloque `changes`, `nerdlab-changes` (aceptar/revertir por archivo). La raíz
   declara `link_handlers: ["nerdlab-files"]`: Ctrl+clic en una ruta la abre ahí.
2. Agrega `main-right`: copia de `main` (las terminales) a la derecha del panel,
   oculta. La opción "Files panel: Left" oculta `main` y la muestra, así el panel
   queda a la izquierda sin mover bloques (los layouts no pueden reordenarse).
3. Toda opción que cambie `main` cambia igual `main-right` (pane_gaps, glow...).
4. Opción `glow`: fondo negro con brillos de dos tonos;
   escribe los SVG en defaults/icons/nerdlab-glow-<color>.svg.
5. Opción `files_dock`: Right / Left / Maximized. Maximized oculta las terminales
   y deja el panel siempre visible ocupando la zona de trabajo.
6. Ideas de herdr-powertools:
   - `nerdlab-nav` (flechas Back/Forward) a la izquierda de las pestañas: `tabs`
     queda dentro de una fila nueva `nerdlab-tabs-row`. Opción `back_forward`.
   - `nerdlab-usage-side` (límites de Claude Code) bajo `sidebar-top`. Opción
     `usage_widget`.
   - `git` (mod `nerdlab-git`, grafo de commits) en el stack `panel-body`, junto
     a Files y Changes; sheet-tabs/nerdlab.js le pone su botón.
   - Opción `unfocused_veil`: cuánto se oscurecen los paneles sin foco.
   - Opción `file_icons`: iconos por tipo en el panel de archivos (la lee el mod).
7. Ideas de herdr-agent-usage:
   - `usage` (mod `nerdlab-usage`, props `role: panel`, límites de Claude y Codex)
     en el stack `panel-body`; sheet-tabs/nerdlab.js le pone su botón.
   - `nerdlab-usage-alerts` (mod `nerdlab-usage`, props `role: alerts`), de tamaño
     0 en `nerdlab-tabs-row`: siempre en pantalla, lee los límites y avisa
     aunque el panel nunca se haya abierto (un mod arranca la primera vez que se ve).
8. `svn` (mod `nerdlab-svn`: cambios, commit, update, log y explorador del
   repositorio) en el stack `panel-body`. sheet-tabs/nerdlab.js muestra Git y SVN
   solo donde la carpeta es (o tiene dentro) un repo o una working copy.
9. `nerdlab-watch` (mod `nerdlab-watch`), de tamaño 0 en `nerdlab-tabs-row`:
   resumen de cambios cuando un agente termina, ventana con las preguntas de los
   agentes que te necesitan y reanudar Claude Code tras un reinicio.
10. `nerdlab-sleep` (mod `nerdlab-sleep`), de tamaño 0: dormir/despertar agentes.
11. `nerdlab-updater` (mod `nerdlab-updater`), de tamaño 0: auto-update desde las
    releases de GitHub (comprueba al abrir y cada 10 min).
12. `nerdlab-automations` (mod `nerdlab-automations`), de tamaño 0: prompts
    programados para Claude Code y Codex mientras la app está abierta.
13. `nerdlab-accounts` (mod `nerdlab-accounts`), de tamaño 0: mantiene al día la
    configuración de la cuenta de Claude elegida.
14. `nerdlab-resources-watch` (mod `nerdlab-resources`, props `role: watch`), de
    tamaño 0: mide RAM y CPU de cada agente cada 10 s para el tooltip de la oficina.
Límite de la app: una opción "choice" admite de 2 a 6 valores.
"""
import copy
import json
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[2]
LAYOUT = REPO / "defaults" / "layouts" / "main.json"
ICONS = REPO / "defaults" / "icons"
OURS = ("glow", "files_dock", "unfocused_veil", "back_forward", "usage_widget", "file_icons")  # opciones propias, al final de "options"
ADDED = ("main-right", "nerdlab-nav", "nerdlab-usage-side", "git", "svn", "usage", "nerdlab-usage-alerts", "nerdlab-watch", "nerdlab-sleep", "nerdlab-updater", "nerdlab-automations", "nerdlab-accounts", "nerdlab-resources-watch")  # nodos propios
TABS_ROW = "nerdlab-tabs-row"
TRANSPARENT = "#00000000"

# Paletas: tono principal y segundo tono.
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
  <!-- NerdLab glow "{name}": negro con brillos de dos tonos.
       Generado por nerdlab/layout/generate.py; no editar a mano. -->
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
        "description": "NerdLab: black background with glows in two tones. Best with a dark theme.",
        "default": "off",
        "choices": [{"value": "off", "label": "Off"}] + [{"value": v, "label": label} for v, label, _, _ in GLOW],
        "set": {
            v: {
                "root": {
                    "background": {"image": f"icons/nerdlab-glow-{v}.svg", "fit": "cover"},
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
        "description": "NerdLab: where the Files and Changes panel sits. Maximized fills the work area until you pick a side again.",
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


def veil_option():
    """Upstream deja 0.15 en `main`; Light es ese mismo valor (sin parche)."""
    values = {"off": 0.0, "medium": 0.3, "strong": 0.5}
    return {
        "kind": "choice",
        "label": "Unfocused panes",
        "description": "NerdLab: how much the panes you're not in fade.",
        "default": "light",
        "choices": [
            {"value": "off", "label": "Off"},
            {"value": "light", "label": "Light"},
            {"value": "medium", "label": "Medium"},
            {"value": "strong", "label": "Strong"},
        ],
        "set": {v: {"main": {"content": {"pane": {"veil": x}}}} for v, x in values.items()},
    }


def switch_option(label, description, node_id):
    return {
        "kind": "switch",
        "label": label,
        "description": description,
        "default": True,
        "set": {"off": {node_id: {"hidden": True}}},
    }


def icons_option():
    return {
        "kind": "choice",
        "label": "File icons",
        "description": "NerdLab: icons by file type in the Files panel, or NerdLab's plain ones.",
        "default": "material",
        "choices": [{"value": "material", "label": "By type"}, {"value": "plain", "label": "Plain"}],
    }


def write_glow_svgs():
    for old in ICONS.glob("nerdlab-glow-*.svg"):
        old.unlink()
    for value, _label, c1, c2 in GLOW:
        svg = SVG.format(w=W, h=H, name=value, c1=c1, c2=c2, base=BASE,
                         rx1=int(W * 0.95), ry1=int(H * 1.10), rx2=int(W * 0.70), ry2=int(H * 0.85))
        (ICONS / f"nerdlab-glow-{value}.svg").write_text(svg, encoding="utf-8", newline="\n")


def main():
    layout = json.loads(LAYOUT.read_text(encoding="utf-8"))
    options = layout["options"]

    # Quita lo que pusimos antes.
    for key in OURS:
        options.pop(key, None)
    for node, parent in list(nodes(layout)):
        if node.get("id") in ADDED:
            parent["children"].remove(node)
    for node, parent in list(nodes(layout)):
        if node.get("id") == TABS_ROW:
            # Vuelve a dejar `tabs` donde estaba, con su tamaño.
            tabs_node = next(c for c in node["children"] if c.get("id") == "tabs")
            tabs_node["size"] = node["size"]
            parent["children"][parent["children"].index(node)] = tabs_node
    for option in options.values():
        for patches in option.get("set", {}).values():
            patches.pop("main-right", None)

    # 1. Panel de archivos NerdLab.
    files, _ = find(layout, "files")
    files["content"]["mod"] = "nerdlab-files"
    changes, _ = find(layout, "changes")
    changes["content"]["mod"] = "nerdlab-changes"
    layout["link_handlers"] = ["nerdlab-files"]

    # 2. main-right, oculto, justo después del panel.
    main_node, sheet = find(layout, "main")
    panel, panel_parent = find(layout, "panel")
    if panel_parent is not sheet:
        sys.exit("`main` y `panel` ya no son hermanos: revisa este script")
    right = copy.deepcopy(main_node)
    right["id"] = "main-right"
    right["hidden"] = True
    sheet["children"].insert(sheet["children"].index(panel) + 1, right)

    # 6. Ideas de herdr-powertools.
    tabs_node, work = find(layout, "tabs")
    row = {"id": TABS_ROW, "type": "row", "size": tabs_node["size"], "children": [
        {"id": "nerdlab-nav", "type": "block", "size": {"px": 76}, "window_drag": True, "content": {"mod": "nerdlab-nav"}},
        tabs_node,
    ]}
    work["children"][work["children"].index(tabs_node)] = row
    tabs_node["size"] = {"weight": 1}
    top, sidebar = find(layout, "sidebar-top")
    sidebar["children"].insert(sidebar["children"].index(top) + 1, {
        "id": "nerdlab-usage-side", "type": "block", "size": {"px": 80},
        "content": {"mod": "nerdlab-usage", "props": {"role": "side"}},
    })
    body, _ = find(layout, "panel-body")
    body["children"].append({"id": "git", "type": "block", "content": {"mod": "nerdlab-git", "props": {"bare": True}}})
    # 8. Panel SVN (mod `nerdlab-svn`), junto a Git.
    body["children"].append({"id": "svn", "type": "block", "content": {"mod": "nerdlab-svn", "props": {"bare": True}}})

    # 7. Ideas de herdr-agent-usage.
    body["children"].append({"id": "usage", "type": "block", "content": {"mod": "nerdlab-usage", "props": {"role": "panel", "bare": True}}})
    row["children"].append({"id": "nerdlab-usage-alerts", "type": "block", "size": {"px": 0},
                            "content": {"mod": "nerdlab-usage", "props": {"role": "alerts"}}})
    # 9. nerdlab-watch (sin tamaño): resumen al terminar, preguntas de los agentes, reanudar Claude.
    row["children"].append({"id": "nerdlab-watch", "type": "block", "size": {"px": 0}, "content": {"mod": "nerdlab-watch"}})
    # 10. nerdlab-sleep (sin tamaño): dormir y despertar agentes Claude Code (claude --resume).
    row["children"].append({"id": "nerdlab-sleep", "type": "block", "size": {"px": 0}, "content": {"mod": "nerdlab-sleep"}})
    # 11. nerdlab-updater (sin tamaño): auto-update desde GitHub.
    row["children"].append({"id": "nerdlab-updater", "type": "block", "size": {"px": 0}, "content": {"mod": "nerdlab-updater"}})
    # 12. nerdlab-automations (sin tamaño): corre los prompts programados.
    row["children"].append({"id": "nerdlab-automations", "type": "block", "size": {"px": 0}, "content": {"mod": "nerdlab-automations"}})
    # 13. nerdlab-accounts (sin tamaño): la configuración de la cuenta de Claude elegida.
    row["children"].append({"id": "nerdlab-accounts", "type": "block", "size": {"px": 0}, "content": {"mod": "nerdlab-accounts"}})
    # 14. nerdlab-resources-watch (sin tamaño): RAM y CPU por agente para el tooltip de la oficina.
    row["children"].append({"id": "nerdlab-resources-watch", "type": "block", "size": {"px": 0},
                            "content": {"mod": "nerdlab-resources", "props": {"role": "watch"}}})

    # 4. Glow (antes de reflejar, para que también cubra main-right).
    options["glow"] = glow_option()
    options["unfocused_veil"] = veil_option()

    # 3. Lo que una opción le hace a main, también a main-right.
    for option in options.values():
        for patches in option.get("set", {}).values():
            if "main" in patches:
                patches["main-right"] = copy.deepcopy(patches["main"])

    # 5. Lado del panel (no se refleja: decide cuál de los dos se ve).
    options["files_dock"] = dock_option()
    options["back_forward"] = switch_option("Back/Forward", "NerdLab: arrows left of the tabs to go back to the tab you left (Alt+Shift+Left/Right).", "nerdlab-nav")
    options["usage_widget"] = switch_option("Usage widget", "NerdLab: Claude Code's limits above the spaces, with a forecast for the week.", "nerdlab-usage-side")
    options["file_icons"] = icons_option()

    LAYOUT.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    write_glow_svgs()
    print("main.json: opciones", list(options))


main()
