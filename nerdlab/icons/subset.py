"""Copia a defaults/mods/nerdlab-files/icons/ una parte de los iconos de
Material Icon Theme (MIT) que trae herdr-powertools, con su tabla.

Uso (desde la raíz del repo):
    python -I nerdlab/icons/subset.py <herdr-powertools>/packages/file-explorer/mods/file-explorer/icons

El tema completo son ~1,260 SVG (3.5 MB). Herdr reescribe los mods incluidos
en cada arranque, así que solo van los iconos de WANT (lenguajes y carpetas de
uso común); la tabla (map.js) se queda con las entradas que apuntan a ellos y lo
demás cae al icono genérico de archivo o carpeta. Para agregar uno, súmalo a
WANT y vuelve a correr esto.
"""
import json
import pathlib
import re
import shutil
import sys

REPO = pathlib.Path(__file__).resolve().parents[2]
OUT = REPO / "defaults" / "mods" / "nerdlab-files" / "icons"

WANT = set("""
file folder
typescript javascript react react_ts typescript-def csharp python markdown json database powershell
visualstudio razor html css sass less table word powerpoint pdf zip tune yaml docker lock document
log image svg exe dll settings console rust go java php xml toml vue svelte nodejs tsconfig git
readme license claude agent makefile editorconfig yarn nuget kotlin swift dart lua r c cpp h hpp
ruby font audio video certificate key npm pnpm bun vite eslint prettier tailwindcss angular jest
vitest test-ts test-js test-jsx changelog http graphql prisma terraform xaml vscode gemini-ai
cursor copilot command webpack babel nginx apache jupyter latex batch groovy gradle maven
folder-src folder-lib folder-test folder-docs folder-node folder-git folder-github folder-vscode
folder-public folder-images folder-scripts folder-config folder-dist folder-components folder-api
folder-utils folder-css folder-resource folder-temp folder-views folder-controller folder-routes
folder-database folder-claude folder-client folder-server folder-app folder-hook folder-layout
folder-include folder-target folder-environment folder-log folder-mock folder-plugin folder-secure
folder-shared folder-tools folder-typescript folder-javascript folder-font folder-i18n
folder-interface folder-middleware folder-packages folder-helper folder-core folder-ci
folder-docker folder-debug folder-python folder-dotnet folder-csharp folder-rust folder-powershell
folder-prisma folder-react-components folder-svg folder-json folder-markdown folder-pdf
folder-video folder-audio folder-sass folder-cursor folder-gemini-ai folder-update folder-other
folder-content folder-examples folder-benchmark folder-coverage folder-cypress folder-playwright
folder-azure-pipelines folder-gitlab folder-github-workflows folder-gitea-workflows folder-home
folder-admin folder-template folder-job folder-queue folder-messages folder-mail folder-event
folder-class folder-constant folder-context folder-store folder-container folder-decorators
folder-directive folder-dump folder-export folder-functions folder-generator folder-global
folder-gradle folder-graphql folder-guard folder-import folder-intellij folder-jinja folder-kubernetes
folder-lottie folder-meta folder-migrations folder-mobile folder-models folder-nginx folder-pipe
folder-private folder-project folder-proto folder-redux-reducer folder-review folder-rules
folder-sandbox folder-scala folder-serverless folder-stack folder-stories folder-sync folder-tasks
folder-terraform folder-theme folder-upload folder-vm folder-vue folder-webpack folder-wordpress
folder-yarn folder-zip
""".split())


def main():
    src = pathlib.Path(sys.argv[1])
    text = (src / "map.js").read_text(encoding="utf-8")
    tables = {m.group(1): json.loads(m.group(2)) for m in re.finditer(r"^export const (\w+) = (.*);\s*$", text, re.M)}
    have = {p.stem for p in src.glob("*.svg")}
    missing = sorted(w for w in WANT if w not in have)
    if missing:
        print("No existen en el tema (se ignoran):", " ".join(missing))
    base = {w for w in WANT if w in have}

    def keep(icon):
        root = icon.removesuffix("_light").removesuffix("-open")
        return root in base or icon.removesuffix("_light").replace("-open", "") in base

    def filt(table):
        return {k: v for k, v in table.items() if keep(v)}

    light = {k: filt(v) for k, v in tables["LIGHT"].items()}
    open_ = {k: v for k, v in tables["OPEN"].items() if keep(k)}
    out = {
        "VERSION": tables["VERSION"], "FILE": tables["FILE"], "FOLDER": tables["FOLDER"],
        "NAMES": filt(tables["NAMES"]), "EXTS": filt(tables["EXTS"]), "FOLDERS": filt(tables["FOLDERS"]),
        "LIGHT": light, "OPEN": open_,
    }
    used = set(out["NAMES"].values()) | set(out["EXTS"].values()) | set(out["FOLDERS"].values()) | {out["FILE"], out["FOLDER"]}
    for t in light.values():
        used |= set(t.values())
    used |= set(open_.values())
    # Las carpetas abiertas: "<icono>-open" (o la tabla OPEN).
    used |= {f"{u}-open" for u in list(used) if u.startswith("folder") and f"{u}-open" in have}
    used = {u for u in used if u in have}

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for name in sorted(used):
        shutil.copyfile(src / f"{name}.svg", OUT / f"{name}.svg")
    shutil.copyfile(src / "LICENSE", OUT / "LICENSE")
    lines = [
        f"// Generado por nerdlab/icons/subset.py desde Material Icon Theme {out['VERSION']} (MIT, ver LICENSE),",
        "// tal como lo trae herdr-powertools. No editar a mano.",
        "// Keys are lower case. A name or a folder with a slash is matched with its parent folder.",
    ]
    lines += [f"export const {k} = {json.dumps(v, ensure_ascii=False, separators=(',', ':'), sort_keys=isinstance(v, dict))};" for k, v in out.items()]
    (OUT / "map.js").write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    size = sum(p.stat().st_size for p in OUT.iterdir())
    print(f"{len(used)} iconos, {size // 1024} KB en {OUT.relative_to(REPO)}")


main()
