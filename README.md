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
- [`herdr-core`](https://github.com/herdrdev/herdr-core) instalado (la app lo busca en el
  `PATH` y en las ubicaciones habituales). NerdLab no reemplaza ni modifica la app oficial
  de Herdr: usa su propia carpeta de datos (`%APPDATA%\nerdlab`) y su propia sesión de
  `herdr-core` (`HC_SESSION=nerdlab`).

## Instalar desde un release

1. Descarga `nerdlab.exe` de la página de [Releases](../../releases).
2. Colócalo en una carpeta propia, por ejemplo `%LOCALAPPDATA%\Programs\nerdlab\nerdlab.exe`.
3. Ejecútalo. Opcionalmente crea un acceso directo en el menú Inicio.

Si compilas desde el código, `nerdlab\install.ps1` copia el binario a esa carpeta y agrega
«Abrir con NerdLab» al menú contextual del Explorador y el acceso al menú Inicio.

NerdLab no se auto-actualiza. Para actualizar, descarga el release nuevo y reemplaza el
`nerdlab.exe` con la app cerrada.

## Compilar desde el código

Requisitos de compilación:

- Rust 1.95.0 (fijado en `rust-toolchain.toml`) con target MSVC.
- Visual Studio Build Tools con herramientas C++ x64 y Windows SDK.
- Zig 0.16.0 en el `PATH` (o variable `ZIG`).
- `libclang` y la variable `LIBCLANG_PATH` apuntando a la carpeta que contiene `libclang.dll`.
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

`herdr-core` es un proyecto separado de herdrdev y no está incluido en este repositorio.
