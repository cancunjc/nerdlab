# NerdLab

Versión propia de la app de escritorio [Herdr](https://github.com/herdrdev/herdr-app)
con mejoras personales, que se mantiene compatible con las versiones nuevas de
upstream.

Antes se llamaba **HerdrProMax** (`herdrpromax.exe`, `%APPDATA%\herdrpromax`, sesión de
herdr-core `herdrpromax`, `src/promax/`, mods `promax-*`, marcas `PROMAX:`, rama `promax`). En su primer
arranque NerdLab copia `%APPDATA%\herdrpromax` a `%APPDATA%\nerdlab` con los nombres nuevos
(`src/nerdlab/migrate.rs`); la carpeta vieja se queda. Las terminales que seguían vivas en la sesión
`herdrpromax` no pasan a la nueva: `$env:HC_SESSION='herdrpromax'; hc ls` las muestra.

- Última versión de upstream integrada: `v0.1.21`
- Rama de trabajo: `nerdlab` · Espejo de upstream: `master`
- Para actualizar desde upstream: skill `sync-upstream` (configuración local del fork, fuera del repo)

## Compilar

```powershell
.\nerdlab\build.ps1           # desarrollo, incremental -> target\debug\nerdlab.exe
.\nerdlab\build.ps1 -Release  # optimizado, lento       -> target\release\nerdlab.exe
```

Requiere Rust 1.95.0 (fijado en `rust-toolchain.toml`), zig 0.16.0 y el
submódulo `vendor/ghostty`, y libclang (`LIBCLANG_PATH`) para `bindgen`.

Entorno en Windows (lo que hay que instalar una vez):

- **Rust** con [rustup](https://rustup.rs) (target msvc). La versión 1.95.0 se
  instala sola al compilar, por `rust-toolchain.toml`.
- **VS Build Tools** con «Desarrollo para el escritorio con C++» (herramientas
  x64 y Windows SDK). `build.ps1` carga solo el entorno x64 de la instalación
  que lo tenga completo; si `link.exe` falla con LNK1104 `libcmt.lib`, a esa
  instalación le faltan las librerías x64.
- **zig 0.16.0** en el `PATH` (o la ruta del exe en `$env:ZIG`).
- **libclang** (18.x funciona; p. ej. `pip install libclang` trae
  `clang\native\libclang.dll`) y la variable de usuario `LIBCLANG_PATH`
  apuntando a la carpeta del dll. Sin ella falla con «Unable to find libclang».
- `vendor/ghostty`: con git, `git submodule update --init --recursive`.

La primera compilación tarda bastante (compila libghostty-vt con zig y GPUI).
Guía paso a paso para el agente de IA de quien recibe el código:
[`SETUP-WINDOWS.md`](SETUP-WINDOWS.md).

Para probar sin tocar tu Herdr real (carpeta de datos, config, estado y sesión
de herdr-core propios, en `%TEMP%\nerdlab-home`):

```powershell
.\nerdlab\run-isolated.ps1           # build de desarrollo
.\nerdlab\run-isolated.ps1 -Fresh    # empezando de cero
```

## Instalar (menú Inicio y menú del Explorador)

```powershell
.\nerdlab\install.ps1             # copia el build de desarrollo a %LOCALAPPDATA%\Programs\nerdlab
.\nerdlab\install.ps1 -Release    # el build optimizado
.\nerdlab\install.ps1 -Uninstall  # quita los menús y la carpeta instalada
```

Agrega «Abrir con NerdLab» al clic derecho en carpetas, en el fondo de una
carpeta y en unidades (solo `HKCU`; en Windows 11, dentro de «Mostrar más
opciones») y un acceso «NerdLab» al menú Inicio. No toca la app oficial. NerdLab guarda sus datos en
`%APPDATA%\nerdlab` y su propia sesión de herdr-core (`HC_SESSION=nerdlab`), así que no comparte terminales con la oficial. El
updater de Herdr nunca corre; el de NerdLab (`nerdlab-updater`) sí actualiza esta copia, pero solo
`nerdlab.exe`: el instalador (`NerdLab-setup.exe`) es el que además trae y actualiza herdr-core.

Para que Claude Code controle NerdLab por MCP:

```powershell
claude mcp add --scope user nerdlab -- "$env:LOCALAPPDATA\Programs\nerdlab\nerdlab.exe" mcp
```

## Mejoras

| Mejora | Tipo (personalización / defaults / módulo nuevo / cambio a upstream) | Ubicación |
| ------ | -------------------------------------------------------------------- | --------- |
| Fondo glow (negro con brillos de dos tonos), en Settings > Look > Glow | defaults | `defaults/icons/nerdlab-glow-*.svg` y la opción `glow` de `defaults/layouts/main.json`, generados por `nerdlab/layout/generate.py` |
| Panel de archivos NerdLab: menú de clic derecho, nuevo archivo/carpeta, renombrar (F2), papelera (Supr), cortar/copiar/pegar archivos (Ctrl+X/C/V), navegar con teclado, editar y guardar (Ctrl+S), vista de Markdown e imágenes | defaults | `defaults/mods/nerdlab-files/` |
| Vista de PDF (páginas, con el renderizador de PDF de Windows) y de HTML (Code/Preview como el Markdown: Edge imprime el texto del editor al ancho del panel; botón para abrirlo en el navegador) | defaults | `defaults/mods/nerdlab-files/` (`pages.ps1`) |
| Layout Nerds (fork de pixel-hq: oficina de recortes con los agentes en sus escritorios) incluido y **layout de primer arranque** (si no hay layout guardado, abre `nerds` en vez de `main`). Opción `claude_subagents` (Settings > Look): agrega o quita los hooks de Claude Code (`SubagentStart/Stop`, Bash) en `~/.claude/settings.json` para que los subagentes salgan como monitos junto al padre; el script ya corre en Windows. Botón **TEAM** en la barra de pestañas: pasa la oficina (barra de spaces, Find staff y la oficina) de debajo de los spaces a su propio panel `team`, ajustable, al lado del panel izquierdo; solo trabaja la copia visible (`dock` en `nerds-agents`) | defaults | `defaults/layouts/nerds.json` (+`.svg`), `defaults/themes/nerds.json`, `defaults/mods/nerds-*/` |
| Tooltips en todos los botones de solo icono (los de NerdLab y los de los mods de Herdr que no tenían) | cambio a upstream | ver «Archivos de upstream modificados» |
| Icono propio (Gus, el de los goggles del layout Nerds, en su escritorio en una oficina minimalista) en el exe, la ventana, la barra de tareas y el menú del Explorador | cambio a upstream | `nerdlab/icon/` → `assets/icons/herdr-app.ico` |
| Servidor MCP para que Claude u otra IA controle NerdLab: `nerdlab mcp` (herramientas `herdr_commands`, `herdr_do`, `herdr_ls`, `herdr_status`, `herdr_screenshot`, `herdr_read` y `herdr_send` (leer una terminal y escribirle con Enter, vía `hc read`/`hc send` en la sesión de NerdLab; `herdr_send` nunca contesta diálogos), `herdr_open_folder`; el manual de `--skill` va como instrucciones) | módulo nuevo | `src/nerdlab/mcp.rs` |
| Carpeta de datos propia (`%APPDATA%\nerdlab`; `HERDR_APP_HOME` sigue mandando) y «Abrir con NerdLab» en el clic derecho del Explorador (`nerdlab --open <carpeta>` crea un space ahí, abriendo la app si hace falta) | módulo nuevo | `src/nerdlab/`, `nerdlab/install.ps1` |
| Changes por archivo: aceptar (`git add`) o revertir cada archivo (revertir pregunta antes; un archivo nuevo va a la Papelera), «Accept all», ✓ en los aceptados | defaults | `defaults/mods/nerdlab-changes/` |
| Ctrl+clic en una ruta de la terminal la abre en el panel de archivos, en su línea (solo muestra, nunca ejecuta) | defaults | `defaults/mods/nerdlab-files/link.js`, `link_handlers` de `defaults/layouts/main.json` |
| Visor: Word y PowerPoint como páginas (vía PDF, con Office o LibreOffice), Excel/ODS como tabla, CSV/TSV como tabla (Code/Preview) | defaults | `defaults/mods/nerdlab-files/` (`office.ps1`, `sheets.ps1`, `pages.ps1 -Office`) |
| Pegar imágenes (idea de Warp): Ctrl+V con una imagen sola en el portapapeles (una captura) la guarda en `%TEMP%\herdr-paste-*.png` y pega su ruta, que Claude Code y Codex adjuntan como imagen. Con texto en el portapapeles, Ctrl+V pega el texto como siempre | cambio a upstream | `src/terminal.rs` |
| Aviso de Windows (parpadeo en la barra de tareas y notificación) cuando un agente termina o te necesita con la ventana en segundo plano. La notificación lleva el space como título, el título completo de la terminal y, a la izquierda, el monito de ese panel en su escritorio como en la oficina Nerds (celebrando si terminó, con la mano alzada si te necesita) | módulo nuevo | `src/nerdlab/notify.rs`, `src/nerdlab/desk_art.rs` (copia la geometría de `nerds-agents/cutout.js`), `nerdlab_alert` en `src/nerdlab/app_window.rs` |
| Merge worktree: commitea lo pendiente, une la rama a la del checkout principal (si choca, aborta y avisa), cierra sus spaces, borra el worktree y la rama. Menú del space y paleta | defaults | `defaults/mods/nerdlab-merge/` |
| Comandos guardados con huecos `{{nombre}}`: desde la paleta, se escriben en la terminal sin Enter. Se guardan en el almacenamiento compartido de los mods (`nerdlab.commands`) | defaults | `defaults/mods/nerdlab-commands/` |
| Consumo de Claude Code: tokens y costo a precios de la API de las últimas sesiones de las carpetas con agentes Claude, desde la paleta | defaults | `defaults/mods/nerdlab-usage/` |
| Pestañas con la carpeta bajo el nombre y color por pestaña (clic derecho > Color…) | defaults | `defaults/mods/sheet-tabs/nerdlab.js`, `defaults/mods/nerdlab-tab-color/` |
| No suspender Windows mientras un agente trabaja (idea de Warp; la pantalla sí puede apagarse) | módulo nuevo | `src/nerdlab/awake.rs`, llamado en cada tick desde `src/nerdlab/app_window.rs` |
| Deshacer cierre (idea de Warp): cerrar paneles, pestañas o spaces deja sus terminales «estacionadas» un minuto (etiqueta `nerdlab.closed`); Ctrl+Shift+R (`nerdlab.reopen`) las devuelve a su pestaña, o juntas en una nueva. Pasado el minuto se terminan, también tras reiniciar la app | módulo nuevo | `src/nerdlab/app_window.rs`, `src/nerdlab/commands.rs`, `src/nerdlab/keys.rs` |
| Compositor de prompts (idea de Warp): Ctrl+Shift+G o la paleta (Compose prompt), varias líneas, `@` para elegir archivos, pegar imagen inserta su ruta; Ctrl+Enter envía (`hc send`) | defaults | `defaults/mods/nerdlab-compose/` |
| Cola de prompts (idea de Warp): si el agente trabaja, el prompt se encola en una ventana flotante que los envía en orden cuando el agente queda libre; sobrevive a un reinicio | defaults | `defaults/mods/nerdlab-compose/` (props `{queue: true}`) |
| Changes: diff lado a lado, Push (pone el upstream la primera vez), PR (empuja y abre la página de nuevo PR de GitHub/GitLab/Bitbucket/Azure) y ✨ mensaje de commit con Claude Code (`claude -p --model haiku`) | defaults | `defaults/mods/nerdlab-changes/main.js` |
| Tecla global Ctrl+Alt+Espacio (idea del modo Quake de Warp): trae NerdLab al frente desde cualquier app, o lo minimiza si ya está al frente | módulo nuevo | `src/nerdlab/hotkey.rs` (arranca en `nerdlab::run`) |
| Diagramas Mermaid en la vista previa de Markdown (idea de Warp): mermaid.js en Edge headless → PDF → PNG; mermaid.js se descarga una vez a `%LOCALAPPDATA%\nerdlab\mermaid` | defaults | `defaults/mods/nerdlab-files/mermaid.ps1`, `markdownText` en `main.js` |
| Saltar al agente N con Ctrl+Alt+1…9 (`agent.select:N`, en el orden de la barra lateral; idea de herdr-powertools) | módulo nuevo | `src/nerdlab/keys.rs` |
| Back/Forward como en un navegador (herdr-powertools, adaptado de PostHog, MIT): flechas a la izquierda de las pestañas, Alt+Shift+←/→ o la paleta; vuelve a la pestaña, el panel y el panel lateral que dejaste; clic derecho = spaces recientes. Settings > Look > Back/Forward | defaults | `defaults/mods/nerdlab-nav/`, bloque `nerdlab-nav` (fila `nerdlab-tabs-row`) de `main.json` |
| Panel de archivos (herdr-powertools): iconos por tipo de archivo (Material Icon Theme, MIT; Settings > Look > File icons: By type / Plain), punto en las carpetas con cambios dentro y arrastrar un archivo a una terminal para pegar su ruta | defaults | `defaults/mods/nerdlab-files/` (`icons.js`, `icons/` generado por `nerdlab/icons/subset.py`) |
| Marcas de cambios en el editor del panel de archivos (herdr-powertools): franja con lo agregado (verde), cambiado (azul) y borrado (rojo) desde el último commit, con lo no guardado; clic en una marca o «±N» va al cambio | defaults | `defaults/mods/nerdlab-files/` (`diff.js`, copia de herdr-powertools) |
| Límites de Claude Code (herdr-powertools): semana y 5 horas con marca de ritmo parejo y pronóstico (si alcanza hasta el reinicio, cuándo se acaba, % por día que queda, aviso si el ritmo de la última hora lo agota), «Burning now» (lo gastado por proyecto en la última hora) y un widget arriba de Spaces. Lee `~/.claude/statusline/.usage-cache.json` (lo escribe un statusline) o, solo 5 h, la etiqueta `claude.quota` de las terminales. Settings > Look > Usage widget | defaults | `defaults/mods/nerdlab-usage/` (`limits.js`, `usage.ps1 -Since`), bloque `nerdlab-usage-side` de `main.json` |
| Panel Usage (herdr-agent-usage, MIT, reescrito): límites de Claude (del mismo caché) y de Codex (de sus sesiones en `~/.codex/sessions`, con `codex.ps1`), con barras verde/amarilla/roja según lo que queda, cuándo se reinicia y aviso si el ritmo lo agota antes. Botón «Usage» junto a Files/Changes/Git, Ctrl+Shift+U o la paleta (Agent usage panel); R refresca. Avisos al bajar de 50/20/10/5 % libre (una vez por umbral y ventana; clic abre el panel). Se lee cada 15 s con el panel a la vista, cada 60 s si no, y 3 s después de que cambien sus archivos. En Windows `codex.ps1` queda corriendo (`-Serve`, pedidos por archivo en `<home>/data/nerdlab-usage`) mientras lleguen lecturas, así no se abre un PowerShell por lectura ni se relee un rollout sin cambios; termina solo 3 min después del último pedido | defaults | `defaults/mods/nerdlab-usage/` (`providers.js`, `panel.js`, `codex.ps1`), hijo `usage` del stack `panel-body` y bloque `nerdlab-usage-alerts` (tamaño 0, siempre a la vista) de `main.json`, Ctrl+Shift+U en `src/nerdlab/keys.rs` |
| Contexto usado por cada agente en la lista de Agents (`⛁ 42%`; herdr-agent-usage): de la etiqueta `agent.context`/`claude.context` que pone el statusline, o para Codex, de su sesión en la carpeta del panel (si hay dos Codex en la misma carpeta no se muestra) | defaults | `defaults/mods/sheet-side/nerdlab.js`; `nerdlab-usage` publica lo de Codex en el compartido `nerdlab.context` |
| Panel de Git (herdr-powertools, Apache-2.0): grafo de commits con ramas, tags, remotos y stashes, stage/commit/fetch/pull/push, mensaje con Claude, revisar una rama con notas, y su visor de diffs lado a lado con palabras cambiadas y stage por bloque. Botón «Git» junto a Files y Changes | defaults | `defaults/mods/nerdlab-git/`, `defaults/mods/nerdlab-git-diff/`, hijo `git` del stack `panel-body` |
| Velo de los paneles sin foco configurable: Settings > Look > Unfocused panes (Off / Light = el de Herdr / Medium / Strong) | defaults | opción `unfocused_veil` de `main.json` |
| Mover el panel de archivos a la derecha, a la izquierda o maximizado (botones en su cabecera y Settings > Look > Files panel) | defaults | opción `files_dock` y bloque `main-right` de `defaults/layouts/main.json` (`nerdlab/layout/generate.py`); botones en `defaults/mods/nerdlab-files/` |
| Panel de archivos (herdr-mIDE): nombre en el color de su estado en git, ignorados por git atenuados, borrados tachados con «Restore» en su menú, soltar archivos del Explorador en una carpeta (se copian; una fila del árbol se mueve), «Open in VS Code / Cursor / Windsurf / Zed» y «Open in new tab» en el clic derecho, y botón de vista: ocultar ignorados, solo archivos cambiados, ajuste de línea, Markdown abre en Preview. Se guardan en `nerdlab-files.prefs` | defaults | `defaults/mods/nerdlab-files/main.js`, `view.svg` |
| Ir a archivo (herdr-mIDE): Ctrl+Alt+P, Ctrl+P en el árbol o la paleta; busca por letras en orden y lo abre en el panel de archivos | defaults + módulo nuevo | `defaults/mods/nerdlab-goto/`; la tecla en `src/nerdlab/keys.rs` |
| Git (herdr-mIDE): «Revert Commit…» en el menú de un commit (deshace y deja en stage, con el mensaje escrito para editarlo) y colores de Markdown en el visor de diffs | defaults | `defaults/mods/nerdlab-git/`, `defaults/mods/nerdlab-git-diff/` (ver «Copias de herdr-powertools») |
| Panel SVN: cambios con casillas y diff por archivo, revertir (pregunta antes), commit (agrega los nuevos `?` y borra los `!` marcados; mensaje en UTF-8 por archivo), update, log con las rutas y el diff de cada revisión, y explorador del repositorio (`svn list` / `svn cat`). Todo con `svn --non-interactive`. Paleta: SVN: Update / Refresh / Log; R refresca | defaults | `defaults/mods/nerdlab-svn/`, hijo `svn` del stack `panel-body` |
| Botones Git y SVN solo donde aplican: la barra de pestañas los muestra si la carpeta de la terminal enfocada es (o tiene dentro, hasta 6 niveles) un repo git o una working copy SVN; si el panel abierto deja de aplicar, pasa a Files. Publica `nerdlab.vcs` en el almacenamiento compartido | defaults | `defaults/mods/sheet-tabs/vcs.js` (y `sh.js`, copia de la de `nerdlab-git`), `nerdlabPanels` en `sheet-tabs/nerdlab.js` |
| Ancho del panel lateral (Files, Changes, Git…) por space, como ya lo era abrirlo o cerrarlo: al cambiar de space vuelve el ancho de ese space; arrastrar el divisor lo guarda (`nerdlab.panelSizes` en el almacenamiento del mod). Un space sin ancho guardado se queda con el que encuentra. Con Files panel en Maximized no se toca | defaults | `nerdlabPanelSize` en `sheet-tabs/nerdlab.js` y `nerds-tabs/nerdlab.js` (iguales) |
| Resumen al terminar (idea de Warp): cuando un agente que no estabas viendo termina, un aviso dice qué archivos cambió su turno en el repo (+/− líneas, comparando `git diff HEAD --numstat` y los archivos nuevos al empezar y al acabar); Review lo enfoca y abre Changes | defaults | `defaults/mods/nerdlab-watch/` (bloque `nerdlab-watch` de tamaño 0 en `main` y `nerds`; `nerdlab/layout/generate.py`) |
| Responder sin ir al agente: si un agente que no estás viendo te necesita, una ventana flotante muestra su monito en su escritorio (como la oficina Nerds, con la mano alzada), el space, el nombre de la terminal, su pregunta y sus opciones numeradas (Claude Code, Codex); un clic pulsa ese número en su terminal (`hc keys`) y la ventana relee la pantalla (también cada 3 s), así sigue un formulario de varias preguntas: casillas en las de opción múltiple, «Next»/«Submit» baja con ↓ hasta esa línea y pulsa Enter, «Type something» abre un campo en la ventana cuyo texto se manda con `hc send --force` (forzado: es la respuesta a esa misma pregunta). ✕ la oculta hasta la siguiente pregunta; «Agent requests» en la paleta | defaults | `defaults/mods/nerdlab-watch/` (`logic.js` lee la pantalla; `cutout.js` es copia idéntica del de `nerds-agents`, como en `nerds-pane`, `nerds-spaces`, `nerdlab-compose` y `nerds-toast`; el monito lo dibuja `desk.js`) |
| Monito en todos los popups de NerdLab: cada aviso (toast) del layout Nerds lleva un monito en su escritorio: el del agente si el aviso es de uno (Herdr «needs you»/«finished» y el resumen al terminar; con la mano alzada si te necesita, celebrando si terminó) y si no, Gus con el ánimo del nivel (error, aviso, éxito, info); «Claude Code was cut off» muestra el monito de cada terminal dormido; la cola de prompts, el de cada agente (tecleando si trabaja). El aviso de Windows y «Agents waiting» ya lo tenían | defaults | `desk.js` (`deskNerd`, `agentAt`), copia idéntica en `nerdlab-watch`, `nerdlab-compose` y `nerds-toast`; `nerds-toast/main.js`; el resumen al terminar pasa su terminal en `action.args` |
| Reanudar Claude tras un reinicio: mientras Claude Code corre, su sesión (de `~/.claude/sessions/<pid>.json`) queda en la etiqueta `nerdlab.claude` de la terminal; si el core la trae de vuelta sin Claude (otro proceso), una ventana ofrece escribir `claude --resume <sesión>`. Solo terminales locales; «Resume Claude sessions» en la paleta | defaults | `defaults/mods/nerdlab-watch/` |
| ¿Por qué falló?: Ctrl+Shift+Y o la paleta; las últimas 200 líneas de la terminal enfocada van a `claude -p --model sonnet` (en su carpeta) y la explicación sale en un diálogo, en el primer idioma preferido de Windows (Configuración > Idioma; si no, el de la interfaz) | defaults + módulo nuevo | `defaults/mods/nerdlab-explain/`; la tecla en `src/nerdlab/keys.rs` |
| Buscar en los archivos: lupa en la cabecera del panel Files, Ctrl+F / Ctrl+Shift+F en el árbol o «Search in files…» en el menú de vista; usa `rg` si está instalado, si no `git grep` en repos y si no PowerShell; resultados agrupados por archivo con la coincidencia resaltada (hasta 80 archivos, 25 por archivo, 300 en total), «Aa» para distinguir mayúsculas, ↑/↓ y Enter o clic para abrir el archivo en esa línea; ← vuelve a los resultados | defaults | `defaults/mods/nerdlab-files/main.js` |
| Buscar y reemplazar en el editor (Ctrl+F / Ctrl+H o la lupa de la cabecera con un archivo abierto): anterior/siguiente (Enter/Shift+Enter), «Aa» mayúsculas, contador, Replace y All; reemplazar solo en archivos editables | defaults | `defaults/mods/nerdlab-files/main.js` |
| Preguntar al agente por un archivo: «Ask agent about this file…» en el menú de un archivo del panel Files, botón de chat en el visor y botón de chat en cada archivo de Changes (al pasar el ratón); abre el compositor de prompts con `@ruta` (relativa a la carpeta de la terminal enfocada, entre comillas si tiene espacios) para escribir la pregunta y enviarla | defaults | `defaults/mods/nerdlab-files/main.js`, `defaults/mods/nerdlab-changes/main.js`, prop `text` en `defaults/mods/nerdlab-compose/main.js` |
| Instalador Windows `NerdLab-setup.exe` (Inno Setup, en inglés o español según Windows): instala en `%LOCALAPPDATA%\Programs\nerdlab`, **empaqueta herdr-core** (el fijado en `nerdlab/installer/core.json`; `-UpdateCore` lo pasa al más nuevo) en `<app>\core\<versión>` (cada versión en su carpeta: un core que corre nunca se sobrescribe, y el instalador solo cierra `nerdlab.exe`), accesos directos, «Abrir NerdLab al iniciar sesión» opcional (para Ctrl+Alt+Espacio), menú contextual «Abrir con NerdLab» y desinstalador; al arrancar, NerdLab pone la carpeta de core más nueva primero en el PATH (los primeros instaladores usaban `<app>\core`) | defaults + módulo nuevo | `nerdlab/installer/NerdLab.iss`, `nerdlab/installer/build-installer.ps1`, `nerdlab/installer/core.json`, `use_bundled_core` en `src/nerdlab/mod.rs`, `bundled_core` en `src/nerdlab/selfupdate.rs` |
| Auto-update propio desde **GitHub Releases**, firmado: bloque `nerdlab-updater` (tamaño 0 en `main` y `nerds`) que comprueba al abrir y cada 10 min la release más nueva (tag `vX.Y.Z`). Solo instala si su manifiesto `nerdlab-update.txt` (versión y SHA-256 de `nerdlab.exe` y `NerdLab-setup.exe`) trae una firma ECDSA P-256 válida (`nerdlab-update.txt.sig`, comprobada por `verify.ps1` con la clave pública de `PUBLIC_KEY`; se firma con `nerdlab/sign-update.ps1` y la clave de `nerdlab/update-key.ps1`). Una copia instalada con `NerdLab-setup.exe` se actualiza con el instalador en silencio (app y herdr-core); otra copia (p. ej. `install.ps1`) solo cambia `nerdlab.exe`. Con la actualización descargada y verificada, cuando ningún agente trabaja ni espera, una ventanita (no toma el teclado) cuenta 10 s y reinicia; «Later» la deja preparada y se instala al siguiente arranque (`src/nerdlab/selfupdate.rs`, antes de abrir la ventana). `apply.ps1` espera a que cierre la ventana, instala, y si falla deja `update/failed.json`, que el updater muestra una vez (nunca reintenta en bucle). La versión nueva muestra sus notas una vez. La paleta «Check for NerdLab updates…» muestra notas y **Restart to update**; **Auto-check** apaga las comprobaciones automáticas. Endpoint configurable en `%APPDATA%\nerdlab\updater.json` (`api`); la versión NerdLab vive en `src/nerdlab/mod.rs` (`VERSION`) | defaults + módulo nuevo | `defaults/mods/nerdlab-updater/` (`main.js`, `verify.ps1`, `apply.ps1`), `nerdlab/sign-update.ps1`, `nerdlab/update-key.ps1`, `src/nerdlab/selfupdate.rs`, `src/nerdlab/mod.rs`, `nerdlab/layout/generate.py` |
| Privacidad: NerdLab nunca envía telemetría a `telemetry.herdr.dev` ni comprueba/descarga actualizaciones de `releases.herdr.dev` (ni core) ni las imágenes de las notas de versión de `media.herdr.dev`; el updater y la telemetría de upstream quedan desactivados con hooks `NERDLAB:` | cambio a upstream | `src/nerdlab/privacy.rs`, hooks en `src/telemetry.rs`, `src/update.rs` y `src/update_notes.rs` |
| Interruptores de privacidad (requisito de SignPath: lo que se conecta solo debe poder apagarse y la política se muestra al instalar): «Auto-check: On/Off» en el diálogo «Check for NerdLab updates…» (apagado, GitHub solo se consulta al abrir el diálogo o con Check now, y nada se reinicia solo) y «Antigravity: On/Off» en el pie del panel Usage (apagado, ni Usage ni la oficina Nerds leen la cuota de Google). Guardados en el compartido `nerdlab.privacy` (`autoUpdates`, `antigravity`; `false` = apagado). El instalador muestra `nerdlab/installer/PRIVACY.txt` antes de instalar; política completa en https://cancunjc.github.io/nerdlab/privacy.html (rama `gh-pages`) | defaults | `defaults/mods/nerdlab-updater/main.js`, `defaults/mods/nerdlab-usage/{main.js,panel.js}`, `agyQuota` en `defaults/mods/nerds-agents/main.js`, `nerdlab/installer/{NerdLab.iss,PRIVACY.txt}` |
| Release y firma: workflow `.github/workflows/nerdlab-release.yml` (Windows: build release, firma opcional con SignPath de `nerdlab.exe` y del instalador, SHA-256 finales, manifiesto de actualización firmado con el secret `NERDLAB_UPDATE_KEY` (obligatorio), release de GitHub y copia opcional en GitLab con `GITLAB_TOKEN`); configuración y guía en `.signpath/` y `nerdlab/SIGNPATH.md`. Se llama `nerdlab-release.yml` para que un cambio de upstream a su `release.yml` (borrado aquí) sea un conflicto modify/delete trivial | defaults | `.github/workflows/nerdlab-release.yml`, `.signpath/*.xml`, `nerdlab/SIGNPATH.md`, `nerdlab/release-notes.md` |
| Pruebas en cada push (CI): `.github/workflows/nerdlab-ci.yml` en Windows: copias en sync (`nerdlab/check-copies.py`), sintaxis de todos los mods (`node --check`), `cargo test` (`nerdlab\build.ps1 -Test`) y `herdr-app check` de cada mod `nerdlab-*`/`nerds-*`. `publish-version.ps1` corre lo mismo antes de publicar (`-SkipTests` para saltar `cargo test`). El `ci.yml` de upstream (Linux) queda borrado | defaults | `.github/workflows/nerdlab-ci.yml`, `nerdlab/build.ps1`, `nerdlab/check-copies.py`, `nerdlab/publish-version.ps1` |
| Menos trabajo con la ventana minimizada: en el layout Nerds, los timers repetidos de la oficina (escaneos de git, sesiones, animaciones), de `nerds-spaces` (git, máquinas) y las animaciones de `nerds-tabs` y `nerds-pane` se pausan mientras la ventana está minimizada u oculta (`window().visible`); los estados de cada escritorio se siguen anotando al dibujar, así no se pierde nada | defaults | `tracked()` en `defaults/mods/nerds-agents/main.js`, `defaults/mods/nerds-spaces/main.js`, `defaults/mods/nerds-tabs/main.js`, `defaults/mods/nerds-pane/main.js` |
| All sessions en Windows (idea de Main + Conversas / Herdr Sessions): el historial de sesiones Claude, Codex y Gemini del proyecto funciona en Windows y Linux, no solo en macOS; búsqueda, filtros por agente y clic para reanudar (`claude --resume`, `codex resume`, etc.) en una pestaña del space | defaults | `defaults/mods/nerds-agents/linked-sessions.js` (Python según plataforma, rutas normalizadas) y `session-history.py` (sin `os.getpgid`/`lsof` en Windows) |
| Worktree setup/teardown: por repositorio, `.herdr/worktree-setup.json` y `.herdr/worktree-copy.list` en el checkout principal; al crear un worktree copia los archivos ignorados indicados y ejecuta `on_created` (progreso en el diálogo; si falla, Enter reintenta); al quitarlo ejecuta `before_remove` antes y `after_remove` en el principal; al mergear también. Diálogo "Worktree scripts…" (`Ctrl+S` guarda), también al contratar staff en Nerds | defaults + cambio a upstream | `defaults/mods/nerdlab-worktree/` (copia de `worktree`), `worktree-setup.js` (misma copia en `nerdlab-merge` y `nerds-agents`), `nerdlab-merge/main.js`, `nerds-agents/{crew.js,main.js}`; `menu/main.js`, `sheet-side/menus.js`, `new-menu/main.js` |
| Referencia de atajos buscable y completa (idea de Mirko/TUI mode): `nerds-hotkeys` filtra por nombre, descripción, acción o tecla; añade la categoría NerdLab (Undo close, compose, back/forward, Usage, Go to file, Why did it fail?, agentes 1-9) y lista cualquier otra tecla global de `keys.json` | defaults | `defaults/mods/nerds-hotkeys/main.js` |
| Usage con Antigravity (idea de herdr-agent-usage/Relevo): el panel Agent Usage muestra también la cuota de Antigravity (la misma que lee `agy-quota.py` de Nerds), con barra, aviso y umbrales | defaults | `defaults/mods/nerdlab-usage/{main.js,providers.js,panel.js,agy-quota.py}` |
| Dormir/despertar agentes Claude Code (ideas de Suspender y Kanso): la paleta ofrece Sleep: agent / tab / space; cierra el pane, guarda sesión, carpeta, título y memoria liberada (pide confirmación si trabaja o espera) y "Sleeping agents…" los despierta con `claude --resume` en su space (o uno nuevo en esa carpeta) | defaults + módulo nuevo | `defaults/mods/nerdlab-sleep/` (bloque de tamaño 0 en `main` y `nerds`), `nerdlab/layout/generate.py`, `defaults/layouts/nerds.json` |
| Iconos de space con selector (ideas de Space icons y Space tree): clic en el avatar de un space (o "Space icon…" en su menú) abre un selector con Lucide, Simple Icons y Material Symbols (descarga única desde npm verificada con SHA-512), forma, color, tamaño global y "aplicar a todos"; los spaces sin icono siguen con su letra | defaults + cambio a upstream | `defaults/mods/nerdlab-space-icons/` (datos en `<home>/data/nerdlab-space-icons/`, estado compartido `nerdlab.spaceIcons`), hook en `sheet-side/spaces.js`, `nerds-spaces/main.js`, `sheet-side/menus.js`, `menu/main.js` |
| Panel de MusicBox en el sidebar (layout Nerds): cuando el panel Team está visible y MusicBox está activo, aparece arriba de Settings; con cualquier sesión multimedia de Windows activa (SMTC vía `powershell` + WinRT, sin instalar nada; Spotify en verde y otras apps como VLC/navegadores en azul) muestra portada, título, artista, progreso arrastrable con vista previa y tiempo restante al pasar el ratón, controles anterior / play-pausa / siguiente, shuffle y repetir; clic en portada o título abre Spotify (lo trae al frente) y doble clic pausa/reanuda; botón de volumen que abre una barra vertical para la sesión de Spotify en Windows (Core Audio, con mute); si no hay sesión activa muestra solo las barras del espectro. Altura dinámica y modo configurable en Settings > Look (`musicbox_mode`: Full / Cover and controls / Equalizer only; `musicbox_autohide`: apagar tras 5 min sin audio) y aviso discreto si SMTC falla | defaults | `defaults/mods/nerds-music-panel/` (`main.js`, `smtc.ps1`, iconos), bloques `musicbox-watch` y `musicbox` en `defaults/layouts/nerds.json` (opciones `musicbox_mode`, `musicbox_autohide`) |
| MusicBox en la barra de estado (layout Nerds, también con Team cerrado): el botón muestra la canción y artista cuando hay sesión activa (o las barras si no), con tooltip completo; clic izquierdo abre un mini-popover con portada, info, progreso interactivo, controles, shuffle/repetir y volumen de Spotify, o botón para encender/apagar MusicBox; clic derecho abre menú para encender/apagar, activar avisos de cambio de canción (`nerds.musicbox.notifyTrack`, toast de `nerds-toast`) u ocultar el botón (vuelve con Ctrl+Shift+M); estado de carga (`MUSICBOX…`) y error discreto; el helper SMTC queda activo mientras MusicBox está encendido aunque Team esté cerrado; al pasar el ratón por el radio de Pixel HQ aparece una tarjeta con portada, título, app y controles | defaults | `defaults/mods/nerds-status/main.js`, `defaults/mods/nerds-music-panel/main.js` (roles `watch`, `popover`, `context`, `volume`), `defaults/mods/nerds-agents/main.js` (tarjeta del radio), `defaults/mods/nerds-music/main.js`, `defaults/mods/nerds-hotkeys/main.js` |
| Recursos por space (idea de Orca, stablyai/orca, MIT; reescrito): la paleta abre «Resources»: RAM (working set) y CPU de cada space y terminal, sumando el árbol de procesos de cada una; se actualiza cada 5 s mientras está abierta (R actualiza), con «Go» y, en agentes Claude, «Sleep». Solo Windows y terminales de este equipo | defaults | `defaults/mods/nerdlab-resources/` (`procs.ps1` toma la foto de procesos) |
| Auto-sleep de agentes inactivos (idea de Orca, MIT; reescrito), **apagado por defecto**: en «Sleeping agents…» se enciende y se elige el tiempo (1 min a 24 h, 30 min por defecto). Un agente Claude que terminó, no está fijado, no tiene subagentes vivos y cuya pestaña nadie vio en ese tiempo se duerme en su sitio: queda un panel «Wake now» y al abrir la pestaña vuelve con `claude --resume`. Solo duerme sesiones con transcripción guardada. Codex no: no hay forma segura de saber qué sesión es de qué terminal | defaults | `defaults/mods/nerdlab-sleep/` |

## Archivos de upstream modificados

Cada archivo de upstream que tocamos va aquí, con el motivo. Cada punto de
enganche en el código lleva un comentario `NERDLAB: <motivo>`.
Mientras más corta sea esta lista, más fáciles son los merges.

| Archivo | Motivo | Mejora |
| ------- | ------ | ------ |
| `defaults/layouts/main.json` | Lo genera `nerdlab/layout/generate.py` a partir del de upstream: el bloque `files` usa el mod `nerdlab-files` y el bloque `changes`, `nerdlab-changes` (las únicas líneas de upstream que cambian; las opciones de layout no pueden cambiar `content.mod`), agrega el bloque `main-right` (copia de `main` tras el panel) y lo refleja en cada opción que cambia `main`, agrega las opciones `glow`, `unfocused_veil`, `files_dock`, `back_forward`, `usage_widget` y `file_icons`, los bloques `nerdlab-nav` (mete `tabs` en la fila `nerdlab-tabs-row`), `nerdlab-usage-side`, `git`, `svn`, `usage` y `nerdlab-usage-alerts`, y `link_handlers: ["nerdlab-files"]` en la raíz. JSON no admite comentarios `NERDLAB:`. **Si un merge choca aquí: quedarse con la versión de upstream y correr el script.** | Fondo glow, panel de archivos, Changes por archivo, Ctrl+clic en rutas, ideas de herdr-powertools y herdr-agent-usage, panel SVN |
| `assets/icons/herdr-app.ico` | Icono propio de NerdLab (el exe lo embebe vía `build.rs`). Lo genera `nerdlab/icon/generate.py` desde `nerdlab/icon/nerdlab.svg` (64 px o más) y `nerdlab/icon/nerdlab-small.svg` (48 px o menos, un acercamiento que sí se lee en la barra de tareas). **Si un merge choca aquí: `git checkout --ours` o correr el script.** | Icono propio |
| `defaults/mods/{pane,sheet-pane,terminals-pane,terminals-bar,tabs,workspace-chrome,spaces,agents}/main.js`, `defaults/frame/{feedback,whatsnew}/main.js` | Tooltips en los botones de solo icono que no tenían: un mapa `NERDLAB_TIPS` y líneas `.tooltip(...)` nuevas (solo la «x» de cerrar pestaña de `tabs` cambia una línea existente). En un conflicto, quedarse con upstream y volver a poner los `.tooltip` que falten (`git grep -n "NERDLAB: tooltip"`). | Tooltips |
| `src/main.rs` | `mod nerdlab;` y atender `--open <carpeta>` y `mcp` (`nerdlab::run`) antes de que upstream rechace los argumentos desconocidos. | Abrir con NerdLab, servidor MCP |
| `src/window.rs` | `Workspace::alert`: una línea que llama a `nerdlab_alert` (app_window.rs) tras el toast de Herdr. `unseen_link_handlers`: los mods `nerdlab-*` no se inscriben solos en cada layout personal (entran por los layouts que los nombran, como `main`; así además siguen pasando las pruebas de upstream, que asumen que ningún mod incluido trae `link_handlers`). | Aviso de Windows, Ctrl+clic en rutas |
| `defaults/mods/sheet-tabs/main.js` | Importa `nerdlab.js`; el nombre de la pestaña pasa por `nerdlabName` (carpeta debajo) y el slot suma `nerdlabColorBar`. `enabled` pasa por `nerdlabPanels` (suma `git`, `svn` y `usage` si el layout los tiene; Git y SVN solo en repos, ver `vcs.js`) y una línea por botón agrega «Git», «SVN» y «Usage». Tras `syncPanel`, una línea llama a `nerdlabPanelSize`. | Carpeta y color en pestañas, paneles de Git, SVN y Usage, ancho del panel por space |
| `defaults/mods/menu/main.js` | Items Color (pestaña), Merge worktree, Worktree scripts y Space icon; abre `nerdlab-worktree` y la rama `nerdlab.overlay` de `choose()` que abre diálogos/popups de NerdLab. | Color de pestaña, Merge worktree, worktree scripts, iconos de space |
| `defaults/mods/sheet-side/menus.js` | Items Merge worktree, Worktree scripts y Space icon en el menu del space (layout main); abre `nerdlab-worktree` y `nerdlab-space-icons`. | Merge worktree, worktree scripts, iconos de space |
| `defaults/mods/sheet-side/spaces.js` | Hook `spaceAvatar` con comentario `NERDLAB`: dibuja el icono del space (`nerdlab.spaceIcons`) y abre el selector al clic en el avatar; en lista y rail. | Iconos de space |
| `defaults/mods/new-menu/main.js` | Abre `nerdlab-worktree` en New worktree / Open worktree. | Worktree setup/teardown |
| `defaults/mods/sheet-side/agents.js` | Importa `nerdlabContext` de `nerdlab.js` y una línea lo agrega a cada fila de agente. | Contexto en Agents |
| `src/commands.rs` | `find()`: si no es de Herdr, busca en `nerdlab::commands` (así keys.json, `herdr-app do` y la paleta aceptan `nerdlab.*`). | Deshacer cierre |
| `src/keys.rs` | `load()` y `listing()` pasan el texto de keys.json por `nerdlab::keys::add`, que agrega las teclas de NerdLab (Ctrl+Shift+R, Ctrl+Shift+G, Ctrl+Alt+1…9, Alt+Shift+←/→) solo si esa tecla está libre en su sección. keys.json sigue siendo de Herdr (se actualiza igual si no lo editaste). | Deshacer cierre, compositor |
| `src/window.rs` (más) | Declara `src/nerdlab/app_window.rs` como submódulo con `#[path]` (para usar el estado privado de la ventana sin tocar más código), y tres llamadas: `nerdlab_stash` en `close_terminals`, `nerdlab_tick` al inicio de `tend_terminals` y `nerdlab_run` al inicio de `run_as`. | Deshacer cierre, no suspender |
| `src/window.rs`, `src/settings.rs` | Registran el layout y el tema `nerds` en `LAYOUTS`, `LAYOUT_PREVIEWS`, `THEMES` y `SHIPPED_THEMES`, `load_initial_layout` abre `nerds` en el primer arranque (sin layout guardado) y `layout_names` no ofrece `win98` (sigue en el build; para volver a mostrarlo, quitar ese filtro). | Layout Nerds |
| `src/main.rs`, `src/setup.rs`, `src/window.rs` (título) | El título de la ventana dice NerdLab en vez de Herdr (y la prueba de `setWindowTitle` lo espera). | Nombre NerdLab |
| `src/mods.rs` | `app_dir()`: sin `HERDR_APP_HOME`, usa `nerdlab::home()` antes de `~/.config/herdr-app`. | Carpeta de datos propia |
| `src/terminal.rs` | `paste_image()` (Ctrl+V): en Windows, una imagen sola en el portapapeles se guarda como archivo (`image_file`, el de upstream) y se pega su ruta (`dropped`). Tres líneas. | Pegar imágenes |
| `src/telemetry.rs` | `read_env_off()`: `NERDLAB:` si `nerdlab::privacy::telemetry_off()`, la telemetría queda apagada siempre (motivo "NerdLab"). | Privacidad: sin telemetría a Herdr |
| `src/update.rs` | `NERDLAB:` `checks_app()`, `checks_core()`, `update_core()` y `after_update()` salen antes de tocar `releases.herdr.dev`; las actualizaciones de NerdLab las hace el mod `nerdlab-updater` desde GitHub. | Privacidad y auto-update propio |
| `src/update_notes.rs` | `NERDLAB:` `fetch_media()` sale antes de descargar las imágenes de las notas de versión de `media.herdr.dev` (una línea). | Privacidad |
| defaults/frame/welcome/main.js, defaults/frame/welcome/nerdlab.png, defaults/frame/whatsnew/{main.js,release-notes.js}, defaults/frame/settings/main.js, defaults/frame/palette/main.js, defaults/frame/feedback/main.js | NERDLAB: textos visibles de la app con el nombre NerdLab y su logo (bienvenida, novedades, ajustes, paleta, feedback); el logo propio es defaults/frame/welcome/nerdlab.png (copia de mods/nerds-brand/nerdlab-logo.png). En un conflicto, quedarse con upstream y volver a aplicar el cambio de nombre/logo. | Nombre e icono NerdLab |
| src/{main,commands,control,feedback,keys,macos,mod_files,setup,window}.rs, defaults/mods/{menu,machine-add,nerds-agents/editor.js,nerds-agents/linked-sessions.js} | NERDLAB: textos visibles con el nombre NerdLab (menús de macOS, diálogos de setup WSL, descripciones de comandos, errores y notificaciones); en `src/setup.rs` solo cambia «Herdr» por «NerdLab» (herdr-core sigue llamándose así) y el layout win98, que no se ofrece, queda como upstream. Se mantienen los identificadores técnicos (herdr-core, HERDR_*, herdr-app.sock, módulo herdr, .herdr/). | Nombre NerdLab en toda la interfaz |
| `src/mods/render_tests.rs` | `shipped_initial_descriptions` salta los mods `nerds-*` y `nerdlab-*` (leen archivos y corren sh/python/git al arrancar, que el fixture no simula: según llegue la respuesta a tiempo, la prueba fallaba al azar en un mod u otro). Los valida el CI con `herdr-app check`. Una línea `NERDLAB:`. | Layout Nerds, panel de archivos |

Archivos propios del fork (no existen en upstream): `rust-toolchain.toml`, `nerdlab/`, `src/nerdlab/`, `defaults/icons/nerdlab-glow-*.svg`, `defaults/mods/nerdlab-*/`, `defaults/mods/sheet-tabs/nerdlab.js`, `defaults/mods/sheet-tabs/vcs.js`, `defaults/mods/sheet-tabs/sh.js` (copia de `nerdlab-git/sh.js`: mantenerlas iguales), `defaults/mods/sheet-side/nerdlab.js`.

## Pruebas de upstream que se saltan

`nerdlab\build.ps1 -Test` (y por tanto el CI y `publish-version.ps1`) corre `cargo test`
saltando estas pruebas de upstream, que fallan en el fork por razones conocidas. Cualquier
otra falla cuenta. Si se arregla la causa, quitarla de la lista `$known` de `build.ps1`.

| Prueba | Por qué falla |
| ------ | ------------- |
| `mods::render_tests::local_state_and_overlay_initial_descriptions` | Espera el texto de la bienvenida de Herdr («Herdr runs your terminals…»); la del fork dice NerdLab |
| `mods::render_tests::settings_can_check_again_when_both_updates_are_available` | Espera el botón «Update herdr-core»; los ajustes del fork dicen «Update NerdLab core» |
| `window::tests::layout_round_trips_match_set_free_layouts` | En Windows falla al azar o se queda colgada (ver abajo), también sin los cambios del fork a la ventana |
| `window::tests::hidden_tabs_follow_the_window` | En Windows falla en 3 de cada 4 ejecuciones («hidden tab: … before the window grew, … once it settled»), también sin los cambios del fork a la ventana |
| `kitchen_sink_mod_loads_renders_and_handles_events` (`tests/kitchen_sink.rs`) | En Windows, `inflateSync(deflateSync("hello"))` del motor JS da «incomplete deflate stream»; el fork no toca ni la prueba ni las dependencias |

Otras pruebas de upstream fallan al azar en Windows (el CI de upstream solo corre en Linux):
las de ventana (`window::tests`) con «Detected activity on thread … Your test is not
deterministic», porque `mod_files::read_with` lee en un hilo propio y despierta al ejecutor
de pruebas desde fuera, y `shipped_initial_descriptions` con «interrupted» cuando la
máquina va cargada y un mod pasa del tiempo que el motor JS le da. Por eso `build.ps1 -Test`
repite una vez, solas, las pruebas que fallan y solo cuenta si fallan otra vez.

## Copias de upstream

Archivos que copian uno de upstream tal cual y hay que volver a copiar tras cada merge
(el skill `sync-upstream` lo recuerda). `python -I nerdlab/check-copies.py` comprueba todas
las copias de esta sección (también las propias que deben ser idénticas): falla si una copia
tal cual difiere de su original, si un grupo de copias idénticas se separó, o si el original
de upstream de una copia adaptada (`nerdlab-worktree/main.js`) cambió desde que se portó
(su SHA-256 está en `nerdlab/copies.json`; tras portar, `--record`). Lo corren el CI y
`publish-version.ps1`.

| Copia | Original | Notas |
| ----- | -------- | ----- |
| `defaults/mods/nerdlab-files/upstream.js` | `defaults/mods/files/main.js` | Un mod solo puede importar archivos de su propia carpeta, así que `nerdlab-files/main.js` hereda de esta copia. También replica `location`, `under` y `LANG`, y sobrescribe `rows`, `show` y `render`: si upstream los cambia, portar lo nuevo. |
| `defaults/mods/nerdlab-changes/upstream.js` | `defaults/mods/changes/main.js` | `nerdlab-changes/main.js` hereda de esta copia, replica `location`, `key`, `READ`, `rowHeight` y `charWidth` y sobrescribe `init` y `render` (el `render` es una copia del de upstream con los botones por archivo): si upstream lo cambia, portar lo nuevo. |
| `defaults/mods/nerdlab-worktree/main.js` | `defaults/mods/worktree/main.js` | Con el bootstrap/teardown de NerdLab; si upstream cambia `worktree`, portar lo nuevo (los cambios NerdLab están marcados con `// NerdLab:`). |
| `defaults/mods/nerdlab-usage/agy-quota.py` | `defaults/mods/nerds-agents/agy-quota.py` | Copia exacta del lector de cuota de Antigravity; mantenerlas iguales. |
| `defaults/mods/nerdlab-worktree/worktree-setup.js` | (propio) | Copia igual en `defaults/mods/nerdlab-merge/worktree-setup.js` y `defaults/mods/nerds-agents/worktree-setup.js` (un mod no puede importar de otro); mantener las tres iguales. |

## Copias de herdr-powertools

Código tomado de [herdr-powertools](https://github.com/stefanoginella/herdr-powertools)
(Apache-2.0; Back/Forward e iconos, MIT). Cada carpeta trae su `LICENSE`. Base: commit `25cb4bc`
(2026-12-08, hecho para Herdr 0.1.21). Para actualizar, clonar el repo y repetir:

| Copia | Original | Cómo se adaptó |
| ----- | -------- | -------------- |
| `defaults/mods/nerdlab-git/` | `packages/git-panel/mods/git-panel/` | Sin los `*.test.mjs`; `git-panel` → `nerdlab-git` y `git-diff` → `nerdlab-git-diff` en todo (`sed`); `edit()` abre el archivo en el panel de archivos (`nerdlab-files.open`). Además «Revert Commit…» (herdr-mIDE): `menu.js`, el caso `revert` de `ops.js` y una línea en `act()` de `main.js`, marcados `NerdLab`: volver a ponerlos tras actualizar. |
| `defaults/mods/nerdlab-git-diff/` | `packages/git-diff/mods/git-diff/` | Igual que el anterior; `edit()` usa `nerdlab-files.open`. Además colores de Markdown (herdr-mIDE): `markdownSpans` en `syntax.js` y los tonos de Markdown en `toneColor` y `text()` de `main.js`, marcados `NerdLab`. |
| `defaults/mods/nerdlab-nav/history.js` | `packages/back-and-forward/mods/back-and-forward/history.js` | Tal cual. `main.js` es el suyo sin Hide Names. |
| `defaults/mods/nerdlab-files/diff.js` | `packages/file-editor/mods/file-editor/diff.js` | Tal cual (más un encabezado). |
| `defaults/mods/nerdlab-files/icons/` | `packages/file-explorer/mods/file-explorer/icons/` | Solo una parte: `python -I nerdlab/icons/subset.py <esa carpeta>`. `icons.js` es el suyo con otra ruta. |

