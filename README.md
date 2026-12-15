# NerdLab

NerdLab es un fork propio de [Herdr](https://github.com/herdrdev/herdr-app) (Rust + GPUI),
la app de escritorio para terminales y agentes de IA (Claude Code, Codex, OpenCode, Gemini…),
con mejoras enfocadas en Windows y en el trabajo diario con agentes.

Está basado en **Herdr `v0.1.21`**. Sigue usando el mismo `herdr-core` y es compatible con los
datos, layouts, mods y atajos de Herdr.

## Qué incluye

- **Panel de archivos propio**: edición y guardado (`Ctrl+S`), menú contextual, papelera,
  cortar/copiar/pegar, Markdown, imágenes, PDF, Word/PowerPoint, Excel/ODS, CSV y HTML;
  iconos por tipo de archivo, marcas de cambios desde el último commit, búsqueda en el
  contenido de los archivos y buscar/reemplazar en el editor.
- **Changes por archivo**: aceptar (`git add`) o revertir cada archivo, diff lado a lado,
  Push, PR y mensaje de commit con Claude Code.
- **Paneles de Git y SVN**: grafo de commits, ramas, tags, remotos, stashes, stage/commit,
  revisión de ramas, diffs y working copies de Subversion.
- **Agentes**: compositor y cola de prompts (`Ctrl+Shift+G`), "¿Por qué falló?"
  (`Ctrl+Shift+Y`), avisos de Windows con el monito del agente, ventana para responder
  preguntas sin cambiar de terminal, resumen de archivos al terminar, dormir/despertar
  agentes y reanudar sesiones de Claude Code tras un reinicio.
- **Uso y límites**: panel y widget con límites de Claude, Codex y Antigravity, consumo por
  proyecto y avisos por umbral.
- **Layout Nerds**: oficina de recortes pixel-art con un escritorio por agente, visitantes,
  clima, estaciones y MusicBox (Spotify y sesiones multimedia de Windows).
- **Atajos y utilidades**: Back/Forward entre pestañas/paneles, ir a archivo (`Ctrl+Alt+P`),
  deshacer cierre (`Ctrl+Shift+R`), tecla global `Ctrl+Alt+Espacio`, worktrees con scripts
  de preparación/limpieza, iconos de space, comandos guardados con huecos, teclas de
  agente `Ctrl+Alt+1…9` y servidor MCP (`nerdlab mcp`).

La lista completa de mejoras y notas de desarrollo está en [`nerdlab/README.md`](nerdlab/README.md).

## Requisitos

- Windows 10/11 x64.
- `herdr-core`: **el instalador ya lo empaqueta** (herdr-core.exe, hc.exe y conpty en
  `<instalación>\core`). Si usas el `nerdlab.exe` suelto, necesitas
  [`herdr-core`](https://github.com/herdrdev/herdr-core) instalado en el sistema (la app lo
  busca en el `PATH` y en las ubicaciones habituales) o copiar la carpeta `core` al lado
  del exe.
- NerdLab no reemplaza ni modifica la app oficial de Herdr: usa su propia carpeta de datos
  (`%APPDATA%\nerdlab`) y su propia sesión de `herdr-core` (`HC_SESSION=nerdlab`).

## Instalar desde un release

1. Descarga **`NerdLab-setup.exe`** de la página de [Releases](../../releases) y ejecútalo.
   Instala en `%LOCALAPPDATA%\Programs\nerdlab` todo lo necesario (incluido `herdr-core`),
   crea el acceso directo del menú Inicio y «Abrir con NerdLab» en el menú contextual.
   Se desinstala desde Aplicaciones instaladas y conserva tus datos de `%APPDATA%\nerdlab`.
2. Alternativa sin instalador: descarga `nerdlab.exe`, ponlo en una carpeta con `core\` al
   lado (o ten `herdr-core` en el `PATH`) y ejecútalo.
3. Al abrir por primera vez eliges/abres tus espacios como en Herdr.

### Actualizaciones

NerdLab se actualiza solo desde sus releases de **GitLab** (no usa el updater ni la
telemetría de Herdr):

- Comprueba al abrir (unos segundos después) y cada 6 horas, descarga `nerdlab.exe`,
  verifica su SHA-256 y avisa cuando está listo.
- En la paleta de comandos: **«Check for NerdLab updates…»** muestra la versión, las notas
  y el botón **Restart to update** (reinicia la ventana; las terminales siguen vivas en
  `herdr-core`).
- Por defecto consulta `https://gitlab.com/api/v4/projects/cancunjc%2Fnerdlab/releases`
  (proyecto GitLab público `cancunjc/nerdlab`). El endpoint se puede cambiar en
  `%APPDATA%\nerdlab\updater.json`:
  `{ "api": "https://gitlab.example/api/v4/projects/<id>/releases" }`.
- Requiere que la release esté publicada en el proyecto GitLab (el workflow de GitHub
  Actions la publica allí si está el secret `GITLAB_TOKEN`; el host/proyecto se ajustan
  con las variables `GITLAB_URL` y `GITLAB_PROJECT`).

### Firma de código

El workflow de release está preparado para firmar `nerdlab.exe` y `NerdLab-setup.exe`
con **SignPath** (Authenticode). Mientras no estén configurados los secrets de SignPath,
Windows puede mostrar el aviso de SmartScreen («Más información → Ejecutar de todas
formas»). Instrucciones en [`nerdlab/SIGNPATH.md`](nerdlab/SIGNPATH.md).

## Compilar desde el código

Requisitos de compilación:

- Rust 1.95.0 (fijado en `rust-toolchain.toml`) con target MSVC.
- Visual Studio Build Tools con herramientas C++ x64 y Windows SDK.
- Zig 0.16.0 en el `PATH` (o variable `ZIG`).
- `libclang` y la variable `LIBCLANG_PATH` apuntando a la carpeta que contiene `libclang.dll`.
- Inno Setup 6 (`ISCC.exe`) solo para armar el instalador `NerdLab-setup.exe`.
- El submódulo `vendor/ghostty`:

```powershell
git clone --recursive https://github.com/cancunjc/nerdlab.git
# o, si ya lo clonaste:
git submodule update --init --recursive
```

Compilar:

```powershell
.\nerdlab\build.ps1            # desarrollo -> target\debug\nerdlab.exe
.\nerdlab\build.ps1 -Release   # optimizado -> target\release\nerdlab.exe
.\nerdlab\installer\build-installer.ps1 -Version 0.1.1   # -> dist\NerdLab-setup.exe (con herdr-core)
```

Para probar sin tocar tu instalación real:

```powershell
.\nerdlab\run-isolated.ps1           # build de desarrollo
.\nerdlab\run-isolated.ps1 -Release  # build optimizado
.\nerdlab\run-isolated.ps1 -Fresh    # empezando de cero
```

Guía paso a paso para Windows: [`nerdlab/SETUP-WINDOWS.md`](nerdlab/SETUP-WINDOWS.md).

## Créditos y licencia

NerdLab se distribuye bajo **Apache License 2.0** (ver [`LICENSE`](LICENSE)) y es un fork de
[herdrdev/herdr-app](https://github.com/herdrdev/herdr-app), también Apache-2.0. Los derechos
de autor y avisos del proyecto original se conservan.

Incluye código o ideas de terceros con sus propias licencias, que se conservan en sus
carpetas y en [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES) / [`licenses/`](licenses):

- [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) (Apache-2.0; Back/Forward
  e iconos bajo MIT), de donde vienen los paneles de Git, el diff lado a lado, Back/Forward y
  parte del panel de archivos y del uso de agentes.
- Material Icon Theme (MIT) para los iconos de archivos.
- Las librerías de Rust y vendorizadas listadas en `THIRD-PARTY-NOTICES` y `licenses/`
  (GPUI, Ghostty/libghostty-vt, QuickJS, iconos Lucide/Simple Icons/Material Symbols, etc.).

`herdr-core` es un proyecto separado de herdrdev (Apache-2.0); su binario se empaqueta en
el instalador y su licencia viaja en `core\LICENSE-herdr-core.txt`. Su código no está en
este repositorio.
