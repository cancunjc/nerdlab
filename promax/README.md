# HerdrProMax

Versión propia de la app de escritorio [Herdr](https://github.com/herdrdev/herdr-app)
con mejoras personales, que se mantiene compatible con las versiones nuevas de
upstream.

- Última versión de upstream integrada: `v0.1.21`
- Rama de trabajo: `promax` · Espejo de upstream: `master`
- Para actualizar desde upstream: skill `sync-upstream` (en `../.claude/skills/sync-upstream/`, fuera del repo)

## Compilar

```powershell
.\promax\build.ps1           # desarrollo, incremental -> target\debug\herdrpromax.exe
.\promax\build.ps1 -Release  # optimizado, lento       -> target\release\herdrpromax.exe
```

Requiere Rust 1.95.0 (fijado en `rust-toolchain.toml`), zig 0.16.0 y el
submódulo `vendor/ghostty`, y libclang (`LIBCLANG_PATH`) para `bindgen`.

Para probar sin tocar tu Herdr real (carpeta de datos, config, estado y sesión
de herdr-core propios, en `%TEMP%\herdrpromax-home`):

```powershell
.\promax\run-isolated.ps1           # build de desarrollo
.\promax\run-isolated.ps1 -Fresh    # empezando de cero
```

## Instalar (menú Inicio y menú del Explorador)

```powershell
.\promax\install.ps1             # copia el build de desarrollo a %LOCALAPPDATA%\Programs\herdrpromax
.\promax\install.ps1 -Release    # el build optimizado
.\promax\install.ps1 -Uninstall  # quita los menús y la carpeta instalada
```

Agrega «Abrir con HerdrProMax» al clic derecho en carpetas, en el fondo de una
carpeta y en unidades (solo `HKCU`; en Windows 11, dentro de «Mostrar más
opciones») y un acceso «HerdrProMax» al menú Inicio. No toca la app oficial. HerdrProMax guarda sus datos en
`%APPDATA%\herdrpromax` y su propia sesión de herdr-core (`HC_SESSION=herdrpromax`), así que no comparte terminales con la oficial. La copia
instalada nunca se auto-actualiza (no lleva `herdr-app.svg` junto al exe).

Para que Claude Code controle HerdrProMax por MCP:

```powershell
claude mcp add --scope user herdrpromax -- "$env:LOCALAPPDATA\Programs\herdrpromax\herdrpromax.exe" mcp
```

## Mejoras

| Mejora | Tipo (personalización / defaults / módulo nuevo / cambio a upstream) | Ubicación |
| ------ | -------------------------------------------------------------------- | --------- |
| Fondo glow (negro con brillos de dos tonos, colores de MahzzTerm), en Settings > Look > Glow | defaults | `defaults/icons/promax-glow-*.svg` y la opción `glow` de `defaults/layouts/main.json`, generados por `promax/layout/generate.py` |
| Panel de archivos ProMax (ideas de MahzzTerm): menú de clic derecho, nuevo archivo/carpeta, renombrar (F2), papelera (Supr), cortar/copiar/pegar archivos (Ctrl+X/C/V), navegar con teclado, editar y guardar (Ctrl+S), vista de Markdown e imágenes | defaults | `defaults/mods/promax-files/` |
| Vista de PDF (páginas, con el renderizador de PDF de Windows) y de HTML (Code/Preview como el Markdown: Edge imprime el texto del editor al ancho del panel; botón para abrirlo en el navegador) | defaults | `defaults/mods/promax-files/` (`pages.ps1`) |
| Tooltips en todos los botones de solo icono (los de ProMax y los de los mods de Herdr que no tenían) | cambio a upstream | ver «Archivos de upstream modificados» |
| Icono propio (el carnero de Herdr sobre el glow morado/azul) en el exe, la ventana, la barra de tareas y el menú del Explorador | cambio a upstream | `promax/icon/` → `assets/icons/herdr-app.ico` |
| Servidor MCP para que Claude u otra IA controle HerdrProMax: `herdrpromax mcp` (herramientas `herdr_commands`, `herdr_do`, `herdr_ls`, `herdr_status`, `herdr_screenshot`, `herdr_open_folder`; el manual de `--skill` va como instrucciones) | módulo nuevo | `src/promax/mcp.rs` |
| Carpeta de datos propia (`%APPDATA%\herdrpromax`; `HERDR_APP_HOME` sigue mandando) y «Abrir con HerdrProMax» en el clic derecho del Explorador (`herdrpromax --open <carpeta>` crea un space ahí, abriendo la app si hace falta) | módulo nuevo | `src/promax/`, `promax/install.ps1` |
| Changes por archivo (MahzzTerm): aceptar (`git add`) o revertir cada archivo (revertir pregunta antes; un archivo nuevo va a la Papelera), «Accept all», ✓ en los aceptados | defaults | `defaults/mods/promax-changes/` |
| Ctrl+clic en una ruta de la terminal la abre en el panel de archivos, en su línea (solo muestra, nunca ejecuta) | defaults | `defaults/mods/promax-files/link.js`, `link_handlers` de `defaults/layouts/main.json` |
| Visor: Word y PowerPoint como páginas (vía PDF, con Office o LibreOffice), Excel/ODS como tabla, CSV/TSV como tabla (Code/Preview) | defaults | `defaults/mods/promax-files/` (`office.ps1`, `sheets.ps1`, `pages.ps1 -Office`) |
| Pegar imágenes (idea de Warp): Ctrl+V con una imagen sola en el portapapeles (una captura) la guarda en `%TEMP%\herdr-paste-*.png` y pega su ruta, que Claude Code y Codex adjuntan como imagen. Con texto en el portapapeles, Ctrl+V pega el texto como siempre | cambio a upstream | `src/terminal.rs` |
| Aviso de Windows (parpadeo en la barra de tareas y notificación) cuando un agente termina o te necesita con la ventana en segundo plano | módulo nuevo | `src/promax/notify.rs` |
| Merge worktree (MahzzTerm): commitea lo pendiente, une la rama a la del checkout principal (si choca, aborta y avisa), cierra sus spaces, borra el worktree y la rama. Menú del space y paleta | defaults | `defaults/mods/promax-merge/` |
| Comandos guardados con huecos `{{nombre}}` (MahzzTerm): desde la paleta, se escriben en la terminal sin Enter. Se guardan en el almacenamiento compartido de los mods (`promax.commands`) | defaults | `defaults/mods/promax-commands/` |
| Consumo de Claude Code (MahzzTerm): tokens y costo a precios de la API de las últimas sesiones de las carpetas con agentes Claude, desde la paleta | defaults | `defaults/mods/promax-usage/` |
| Pestañas con la carpeta bajo el nombre y color por pestaña (clic derecho > Color…) | defaults | `defaults/mods/sheet-tabs/promax.js`, `defaults/mods/promax-tab-color/` |
| No suspender Windows mientras un agente trabaja (idea de Warp; la pantalla sí puede apagarse) | módulo nuevo | `src/promax/awake.rs`, llamado en cada tick desde `src/promax/app_window.rs` |
| Deshacer cierre (idea de Warp): cerrar paneles, pestañas o spaces deja sus terminales «estacionadas» un minuto (etiqueta `promax.closed`); Ctrl+Shift+R (`promax.reopen`) las devuelve a su pestaña, o juntas en una nueva. Pasado el minuto se terminan, también tras reiniciar la app | módulo nuevo | `src/promax/app_window.rs`, `src/promax/commands.rs`, `src/promax/keys.rs` |
| Compositor de prompts (idea de Warp): Ctrl+Shift+G o la paleta (Compose prompt), varias líneas, `@` para elegir archivos, pegar imagen inserta su ruta; Ctrl+Enter envía (`hc send`) | defaults | `defaults/mods/promax-compose/` |
| Cola de prompts (idea de Warp): si el agente trabaja, el prompt se encola en una ventana flotante que los envía en orden cuando el agente queda libre; sobrevive a un reinicio | defaults | `defaults/mods/promax-compose/` (props `{queue: true}`) |
| Changes: diff lado a lado, Push (pone el upstream la primera vez), PR (empuja y abre la página de nuevo PR de GitHub/GitLab/Bitbucket/Azure) y ✨ mensaje de commit con Claude Code (`claude -p --model haiku`) | defaults | `defaults/mods/promax-changes/main.js` |
| Tecla global Ctrl+Alt+Espacio (idea del modo Quake de Warp): trae HerdrProMax al frente desde cualquier app, o lo minimiza si ya está al frente | módulo nuevo | `src/promax/hotkey.rs` (arranca en `promax::run`) |
| Diagramas Mermaid en la vista previa de Markdown (idea de Warp): mermaid.js en Edge headless → PDF → PNG; mermaid.js se descarga una vez a `%LOCALAPPDATA%\herdrpromax\mermaid` | defaults | `defaults/mods/promax-files/mermaid.ps1`, `markdownText` en `main.js` |
| Saltar al agente N con Ctrl+Alt+1…9 (`agent.select:N`, en el orden de la barra lateral; idea de herdr-powertools) | módulo nuevo | `src/promax/keys.rs` |
| Back/Forward como en un navegador (herdr-powertools, adaptado de PostHog, MIT): flechas a la izquierda de las pestañas, Alt+Shift+←/→ o la paleta; vuelve a la pestaña, el panel y el panel lateral que dejaste; clic derecho = spaces recientes. Settings > Look > Back/Forward | defaults | `defaults/mods/promax-nav/`, bloque `promax-nav` (fila `promax-tabs-row`) de `main.json` |
| Panel de archivos (herdr-powertools): iconos por tipo de archivo (Material Icon Theme, MIT; Settings > Look > File icons: By type / Plain), punto en las carpetas con cambios dentro y arrastrar un archivo a una terminal para pegar su ruta | defaults | `defaults/mods/promax-files/` (`icons.js`, `icons/` generado por `promax/icons/subset.py`) |
| Marcas de cambios en el editor del panel de archivos (herdr-powertools): franja con lo agregado (verde), cambiado (azul) y borrado (rojo) desde el último commit, con lo no guardado; clic en una marca o «±N» va al cambio | defaults | `defaults/mods/promax-files/` (`diff.js`, copia de herdr-powertools) |
| Límites de Claude Code (herdr-powertools): semana y 5 horas con marca de ritmo parejo y pronóstico (si alcanza hasta el reinicio, cuándo se acaba, % por día que queda, aviso si el ritmo de la última hora lo agota), «Burning now» (lo gastado por proyecto en la última hora) y un widget arriba de Spaces. Lee `~/.claude/statusline/.usage-cache.json` (lo escribe un statusline) o, solo 5 h, la etiqueta `claude.quota` de las terminales. Settings > Look > Usage widget | defaults | `defaults/mods/promax-usage/` (`limits.js`, `usage.ps1 -Since`), bloque `promax-usage-side` de `main.json` |
| Panel Usage (herdr-agent-usage, MIT, reescrito): límites de Claude (del mismo caché) y de Codex (de sus sesiones en `~/.codex/sessions`, con `codex.ps1`), con barras verde/amarilla/roja según lo que queda, cuándo se reinicia y aviso si el ritmo lo agota antes. Botón «Usage» junto a Files/Changes/Git, Ctrl+Shift+U o la paleta (Agent usage panel); R refresca. Avisos al bajar de 50/20/10/5 % libre (una vez por umbral y ventana; clic abre el panel). Se lee cada 15 s con el panel a la vista, cada 60 s si no, y 3 s después de que cambien sus archivos | defaults | `defaults/mods/promax-usage/` (`providers.js`, `panel.js`, `codex.ps1`), hijo `usage` del stack `panel-body` y bloque `promax-usage-alerts` (tamaño 0, siempre a la vista) de `main.json`, Ctrl+Shift+U en `src/promax/keys.rs` |
| Contexto usado por cada agente en la lista de Agents (`⛁ 42%`; herdr-agent-usage): de la etiqueta `agent.context`/`claude.context` que pone el statusline, o para Codex, de su sesión en la carpeta del panel (si hay dos Codex en la misma carpeta no se muestra) | defaults | `defaults/mods/sheet-side/promax.js`; `promax-usage` publica lo de Codex en el compartido `promax.context` |
| Panel de Git (herdr-powertools, Apache-2.0): grafo de commits con ramas, tags, remotos y stashes, stage/commit/fetch/pull/push, mensaje con Claude, revisar una rama con notas, y su visor de diffs lado a lado con palabras cambiadas y stage por bloque. Botón «Git» junto a Files y Changes | defaults | `defaults/mods/promax-git/`, `defaults/mods/promax-git-diff/`, hijo `git` del stack `panel-body` |
| Velo de los paneles sin foco configurable: Settings > Look > Unfocused panes (Off / Light = el de Herdr / Medium / Strong) | defaults | opción `unfocused_veil` de `main.json` |
| Mover el panel de archivos a la derecha, a la izquierda o maximizado (botones en su cabecera y Settings > Look > Files panel) | defaults | opción `files_dock` y bloque `main-right` de `defaults/layouts/main.json` (`promax/layout/generate.py`); botones en `defaults/mods/promax-files/` |
| Panel de archivos (herdr-mIDE): nombre en el color de su estado en git, ignorados por git atenuados, borrados tachados con «Restore» en su menú, soltar archivos del Explorador en una carpeta (se copian; una fila del árbol se mueve), «Open in VS Code / Cursor / Windsurf / Zed» y «Open in new tab» en el clic derecho, y botón de vista: ocultar ignorados, solo archivos cambiados, ajuste de línea, Markdown abre en Preview. Se guardan en `promax-files.prefs` | defaults | `defaults/mods/promax-files/main.js`, `view.svg` |
| Ir a archivo (herdr-mIDE): Ctrl+Alt+P, Ctrl+P en el árbol o la paleta; busca por letras en orden y lo abre en el panel de archivos | defaults + módulo nuevo | `defaults/mods/promax-goto/`; la tecla en `src/promax/keys.rs` |
| Git (herdr-mIDE): «Revert Commit…» en el menú de un commit (deshace y deja en stage, con el mensaje escrito para editarlo) y colores de Markdown en el visor de diffs | defaults | `defaults/mods/promax-git/`, `defaults/mods/promax-git-diff/` (ver «Copias de herdr-powertools») |

## Archivos de upstream modificados

Cada archivo de upstream que tocamos va aquí, con el motivo. Cada punto de
enganche en el código lleva un comentario `PROMAX: <motivo>`.
Mientras más corta sea esta lista, más fáciles son los merges.

| Archivo | Motivo | Mejora |
| ------- | ------ | ------ |
| `defaults/layouts/main.json` | Lo genera `promax/layout/generate.py` a partir del de upstream: el bloque `files` usa el mod `promax-files` y el bloque `changes`, `promax-changes` (las únicas líneas de upstream que cambian; las opciones de layout no pueden cambiar `content.mod`), agrega el bloque `main-right` (copia de `main` tras el panel) y lo refleja en cada opción que cambia `main`, agrega las opciones `glow`, `unfocused_veil`, `files_dock`, `back_forward`, `usage_widget` y `file_icons`, los bloques `promax-nav` (mete `tabs` en la fila `promax-tabs-row`), `promax-usage-side`, `git`, `usage` y `promax-usage-alerts`, y `link_handlers: ["promax-files"]` en la raíz. JSON no admite comentarios `PROMAX:`. **Si un merge choca aquí: quedarse con la versión de upstream y correr el script.** | Fondo glow, panel de archivos, Changes por archivo, Ctrl+clic en rutas, ideas de herdr-powertools y herdr-agent-usage |
| `assets/icons/herdr-app.ico` | Icono propio de HerdrProMax (el exe lo embebe vía `build.rs`). Lo genera `promax/icon/generate.py` desde `promax/icon/herdrpromax.svg`. **Si un merge choca aquí: `git checkout --ours` o correr el script.** | Icono propio |
| `defaults/mods/{pane,sheet-pane,terminals-pane,terminals-bar,tabs,workspace-chrome,spaces,agents}/main.js`, `defaults/frame/{feedback,whatsnew}/main.js` | Tooltips en los botones de solo icono que no tenían: un mapa `PROMAX_TIPS` y líneas `.tooltip(...)` nuevas (solo la «x» de cerrar pestaña de `tabs` cambia una línea existente). En un conflicto, quedarse con upstream y volver a poner los `.tooltip` que falten (`git grep -n "PROMAX: tooltip"`). | Tooltips |
| `src/main.rs` | `mod promax;` y atender `--open <carpeta>` y `mcp` (`promax::run`) antes de que upstream rechace los argumentos desconocidos. | Abrir con HerdrProMax, servidor MCP |
| `src/window.rs` | `Workspace::alert`: una línea que llama a `promax::notify::alert` tras el toast de Herdr. `unseen_link_handlers`: los mods `promax-*` no se inscriben solos en cada layout personal (entran por los layouts que los nombran, como `main`; así además siguen pasando las pruebas de upstream, que asumen que ningún mod incluido trae `link_handlers`). | Aviso de Windows, Ctrl+clic en rutas |
| `defaults/mods/sheet-tabs/main.js` | Importa `promax.js`; el nombre de la pestaña pasa por `promaxName` (carpeta debajo) y el slot suma `promaxColorBar`. `enabled` pasa por `promaxPanels` (suma `git` y `usage` si el layout los tiene) y una línea por botón agrega «Git» y «Usage». | Carpeta y color en pestañas, paneles de Git y Usage |
| `defaults/mods/menu/main.js` | Ítems «Color…» (pestaña) y «Merge worktree» (space en un worktree) y la rama `promax.overlay` de `choose()`, que abre el diálogo o popup del ítem. | Color de pestaña, Merge worktree |
| `defaults/mods/sheet-side/menus.js` | Ítem «Merge worktree» en el menú del space (layout main) cuando es un worktree. | Merge worktree |
| `defaults/mods/sheet-side/agents.js` | Importa `promaxContext` de `promax.js` y una línea lo agrega a cada fila de agente. | Contexto en Agents |
| `src/commands.rs` | `find()`: si no es de Herdr, busca en `promax::commands` (así keys.json, `herdr-app do` y la paleta aceptan `promax.*`). | Deshacer cierre |
| `src/keys.rs` | `load()` y `listing()` pasan el texto de keys.json por `promax::keys::add`, que agrega las teclas de ProMax (Ctrl+Shift+R, Ctrl+Shift+G, Ctrl+Alt+1…9, Alt+Shift+←/→) solo si esa tecla está libre en su sección. keys.json sigue siendo de Herdr (se actualiza igual si no lo editaste). | Deshacer cierre, compositor |
| `src/window.rs` (más) | Declara `src/promax/app_window.rs` como submódulo con `#[path]` (para usar el estado privado de la ventana sin tocar más código), y tres llamadas: `promax_stash` en `close_terminals`, `promax_tick` al inicio de `tend_terminals` y `promax_run` al inicio de `run_as`. | Deshacer cierre, no suspender |
| `src/mods.rs` | `app_dir()`: sin `HERDR_APP_HOME`, usa `promax::home()` antes de `~/.config/herdr-app`. | Carpeta de datos propia |
| `src/terminal.rs` | `paste_image()` (Ctrl+V): en Windows, una imagen sola en el portapapeles se guarda como archivo (`image_file`, el de upstream) y se pega su ruta (`dropped`). Tres líneas. | Pegar imágenes |

Archivos propios del fork (no existen en upstream): `rust-toolchain.toml`, `promax/`, `src/promax/`, `defaults/icons/promax-glow-*.svg`, `defaults/mods/promax-*/`, `defaults/mods/sheet-tabs/promax.js`, `defaults/mods/sheet-side/promax.js`.

## Copias de upstream

Archivos que copian uno de upstream tal cual y hay que volver a copiar tras cada merge
(el skill `sync-upstream` lo recuerda):

| Copia | Original | Notas |
| ----- | -------- | ----- |
| `defaults/mods/promax-files/upstream.js` | `defaults/mods/files/main.js` | Un mod solo puede importar archivos de su propia carpeta, así que `promax-files/main.js` hereda de esta copia. También replica `location`, `under` y `LANG`, y sobrescribe `rows`, `show` y `render`: si upstream los cambia, portar lo nuevo. |
| `defaults/mods/promax-changes/upstream.js` | `defaults/mods/changes/main.js` | `promax-changes/main.js` hereda de esta copia, replica `location`, `key`, `READ`, `rowHeight` y `charWidth` y sobrescribe `init` y `render` (el `render` es una copia del de upstream con los botones por archivo): si upstream lo cambia, portar lo nuevo. |

## Copias de herdr-powertools

Código tomado de [herdr-powertools](https://github.com/stefanoginella/herdr-powertools)
(Apache-2.0; Back/Forward e iconos, MIT). Cada carpeta trae su `LICENSE`. Base: commit `25cb4bc`
(2026-12-08, hecho para Herdr 0.1.21). Para actualizar, clonar el repo y repetir:

| Copia | Original | Cómo se adaptó |
| ----- | -------- | -------------- |
| `defaults/mods/promax-git/` | `packages/git-panel/mods/git-panel/` | Sin los `*.test.mjs`; `git-panel` → `promax-git` y `git-diff` → `promax-git-diff` en todo (`sed`); `edit()` abre el archivo en el panel de archivos (`promax-files.open`). Además «Revert Commit…» (herdr-mIDE): `menu.js`, el caso `revert` de `ops.js` y una línea en `act()` de `main.js`, marcados `HerdrProMax`: volver a ponerlos tras actualizar. |
| `defaults/mods/promax-git-diff/` | `packages/git-diff/mods/git-diff/` | Igual que el anterior; `edit()` usa `promax-files.open`. Además colores de Markdown (herdr-mIDE): `markdownSpans` en `syntax.js` y los tonos de Markdown en `toneColor` y `text()` de `main.js`, marcados `HerdrProMax`. |
| `defaults/mods/promax-nav/history.js` | `packages/back-and-forward/mods/back-and-forward/history.js` | Tal cual. `main.js` es el suyo sin Hide Names. |
| `defaults/mods/promax-files/diff.js` | `packages/file-editor/mods/file-editor/diff.js` | Tal cual (más un encabezado). |
| `defaults/mods/promax-files/icons/` | `packages/file-explorer/mods/file-explorer/icons/` | Solo una parte: `python -I promax/icons/subset.py <esa carpeta>`. `icons.js` es el suyo con otra ruta. |
