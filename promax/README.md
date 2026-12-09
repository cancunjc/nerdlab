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

## Instalar (menú del Explorador)

```powershell
.\promax\install.ps1             # copia el build de desarrollo a %LOCALAPPDATA%\Programs\herdrpromax
.\promax\install.ps1 -Release    # el build optimizado
.\promax\install.ps1 -Uninstall  # quita el menú y la carpeta instalada
```

Agrega «Abrir con HerdrProMax» al clic derecho en carpetas, en el fondo de una
carpeta y en unidades (solo `HKCU`; en Windows 11, dentro de «Mostrar más
opciones»). No toca la app oficial. HerdrProMax guarda sus datos en
`%APPDATA%\herdrpromax` y usa el mismo herdr-core que la oficial. La copia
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
| Aviso de Windows (parpadeo en la barra de tareas y notificación) cuando un agente termina o te necesita con la ventana en segundo plano | módulo nuevo | `src/promax/notify.rs` |
| Merge worktree (MahzzTerm): commitea lo pendiente, une la rama a la del checkout principal (si choca, aborta y avisa), cierra sus spaces, borra el worktree y la rama. Menú del space y paleta | defaults | `defaults/mods/promax-merge/` |
| Comandos guardados con huecos `{{nombre}}` (MahzzTerm): desde la paleta, se escriben en la terminal sin Enter. Se guardan en el almacenamiento compartido de los mods (`promax.commands`) | defaults | `defaults/mods/promax-commands/` |
| Consumo de Claude Code (MahzzTerm): tokens y costo a precios de la API de las últimas sesiones de las carpetas con agentes Claude, desde la paleta | defaults | `defaults/mods/promax-usage/` |
| Pestañas con la carpeta bajo el nombre y color por pestaña (clic derecho > Color…) | defaults | `defaults/mods/sheet-tabs/promax.js`, `defaults/mods/promax-tab-color/` |
| Mover el panel de archivos a la derecha, a la izquierda o maximizado (botones en su cabecera y Settings > Look > Files panel) | defaults | opción `files_dock` y bloque `main-right` de `defaults/layouts/main.json` (`promax/layout/generate.py`); botones en `defaults/mods/promax-files/` |

## Archivos de upstream modificados

Cada archivo de upstream que tocamos va aquí, con el motivo. Cada punto de
enganche en el código lleva un comentario `PROMAX: <motivo>`.
Mientras más corta sea esta lista, más fáciles son los merges.

| Archivo | Motivo | Mejora |
| ------- | ------ | ------ |
| `defaults/layouts/main.json` | Lo genera `promax/layout/generate.py` a partir del de upstream: el bloque `files` usa el mod `promax-files` y el bloque `changes`, `promax-changes` (las únicas líneas de upstream que cambian; las opciones de layout no pueden cambiar `content.mod`), agrega el bloque `main-right` (copia de `main` tras el panel) y lo refleja en cada opción que cambia `main`, agrega las opciones `glow` y `files_dock` y `link_handlers: ["promax-files"]` en la raíz. JSON no admite comentarios `PROMAX:`. **Si un merge choca aquí: quedarse con la versión de upstream y correr el script.** | Fondo glow, panel de archivos, Changes por archivo, Ctrl+clic en rutas |
| `assets/icons/herdr-app.ico` | Icono propio de HerdrProMax (el exe lo embebe vía `build.rs`). Lo genera `promax/icon/generate.py` desde `promax/icon/herdrpromax.svg`. **Si un merge choca aquí: `git checkout --ours` o correr el script.** | Icono propio |
| `defaults/mods/{pane,sheet-pane,terminals-pane,terminals-bar,tabs,workspace-chrome,spaces,agents}/main.js`, `defaults/frame/{feedback,whatsnew}/main.js` | Tooltips en los botones de solo icono que no tenían: un mapa `PROMAX_TIPS` y líneas `.tooltip(...)` nuevas (solo la «x» de cerrar pestaña de `tabs` cambia una línea existente). En un conflicto, quedarse con upstream y volver a poner los `.tooltip` que falten (`git grep -n "PROMAX: tooltip"`). | Tooltips |
| `src/main.rs` | `mod promax;` y atender `--open <carpeta>` y `mcp` (`promax::run`) antes de que upstream rechace los argumentos desconocidos. | Abrir con HerdrProMax, servidor MCP |
| `src/window.rs` | `Workspace::alert`: una línea que llama a `promax::notify::alert` tras el toast de Herdr. `unseen_link_handlers`: los mods `promax-*` no se inscriben solos en cada layout personal (entran por los layouts que los nombran, como `main`; así además siguen pasando las pruebas de upstream, que asumen que ningún mod incluido trae `link_handlers`). | Aviso de Windows, Ctrl+clic en rutas |
| `defaults/mods/sheet-tabs/main.js` | Importa `promax.js`; el nombre de la pestaña pasa por `promaxName` (carpeta debajo) y el slot suma `promaxColorBar`. | Carpeta y color en pestañas |
| `defaults/mods/menu/main.js` | Ítems «Color…» (pestaña) y «Merge worktree» (space en un worktree) y la rama `promax.overlay` de `choose()`, que abre el diálogo o popup del ítem. | Color de pestaña, Merge worktree |
| `defaults/mods/sheet-side/menus.js` | Ítem «Merge worktree» en el menú del space (layout main) cuando es un worktree. | Merge worktree |
| `src/mods.rs` | `app_dir()`: sin `HERDR_APP_HOME`, usa `promax::home()` antes de `~/.config/herdr-app`. | Carpeta de datos propia |

Archivos propios del fork (no existen en upstream): `rust-toolchain.toml`, `promax/`, `src/promax/`, `defaults/icons/promax-glow-*.svg`, `defaults/mods/promax-*/`, `defaults/mods/sheet-tabs/promax.js`.

## Copias de upstream

Archivos que copian uno de upstream tal cual y hay que volver a copiar tras cada merge
(el skill `sync-upstream` lo recuerda):

| Copia | Original | Notas |
| ----- | -------- | ----- |
| `defaults/mods/promax-files/upstream.js` | `defaults/mods/files/main.js` | Un mod solo puede importar archivos de su propia carpeta, así que `promax-files/main.js` hereda de esta copia. También replica `location`, `under` y `LANG`, y sobrescribe `rows`, `show` y `render`: si upstream los cambia, portar lo nuevo. |
| `defaults/mods/promax-changes/upstream.js` | `defaults/mods/changes/main.js` | `promax-changes/main.js` hereda de esta copia, replica `location`, `key`, `READ`, `rowHeight` y `charWidth` y sobrescribe `init` y `render` (el `render` es una copia del de upstream con los botones por archivo): si upstream lo cambia, portar lo nuevo. |
