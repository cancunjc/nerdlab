<div align="center">
  <img src="nerdlab/icon/mascot.png" width="160" alt="La mascota de NerdLab">
  <h1>NerdLab</h1>
  <p><strong>Terminales y agentes de IA en Windows, con estilo.</strong></p>
  <p>Fork propio de <a href="https://github.com/herdrdev/herdr-app">Herdr</a> (Rust + GPUI) con mejoras enfocadas en Windows y en el trabajo diario con Claude Code, Codex, OpenCode, Gemini y compañía.</p>
  <p>
    <a href="https://cancunjc.github.io/nerdlab/download.html"><strong>Descargar</strong></a> ·
    <a href="nerdlab/SETUP-WINDOWS.md">Guía paso a paso</a> ·
    <a href="nerdlab/README.md">Lista completa de mejoras</a> ·
    <a href="https://cancunjc.github.io/nerdlab/privacy.html">Privacidad</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-0078D4?logo=windows&logoColor=white" alt="Windows 10/11 x64">
    <img src="https://img.shields.io/badge/base-Herdr%20v0.1.21-8b5cf6" alt="Basado en Herdr v0.1.21">
    <img src="https://img.shields.io/badge/license-Apache%202.0-blue.svg" alt="Apache 2.0">
  </p>
</div>

<p align="center">
  <img src="nerdlab/screenshots/main.png" alt="NerdLab: spaces, terminal y panel de archivos" width="100%">
</p>

NerdLab está basado en **Herdr `v0.1.21`**. Sigue usando el mismo `herdr-core`, habla su
protocolo y es compatible con los datos, layouts, mods y atajos de Herdr. Usa su propia
carpeta de datos (`%APPDATA%\nerdlab`) y su propia sesión de `herdr-core`
(`HC_SESSION=nerdlab`), así que puedes volver a la app oficial cuando quieras sin perder nada.

## Qué incluye

- **Panel de archivos y editor**: edición y guardado (`Ctrl+S`), menú contextual, papelera,
  cortar/copiar/pegar, vista previa de Markdown (con diagramas Mermaid), imágenes, PDF,
  Word/PowerPoint, Excel/ODS, CSV y HTML; iconos por tipo de archivo, marcas de cambios
  desde el último commit, búsqueda en el contenido de los archivos y buscar/reemplazar
  en el editor.
- **Changes por archivo**: aceptar (`git add`) o revertir cada archivo, diff lado a lado,
  Push, PR y mensaje de commit con Claude Code.
- **Git y SVN**: grafo de commits, ramas, tags, remotos, stashes, stage/commit, revisión
  de ramas, diffs y working copies de Subversion.
- **Agentes**: compositor y cola de prompts (`Ctrl+Shift+G`), «¿Por qué falló?»
  (`Ctrl+Shift+Y`), avisos de Windows con el monito del agente, ventana para responder
  preguntas sin cambiar de terminal, resumen de archivos al terminar, dormir/despertar
  agentes y reanudar sesiones de Claude Code tras un reinicio.
- **Automatizaciones**: prompts programados para Claude Code o Codex (cada hora, diario,
  entre semana, semanal o cron), con historial y comprobación previa opcional. Se crean
  apagadas y corren mientras NerdLab está abierto.
- **Resources**: consumo de RAM y CPU de cada space y agente, sumando su árbol de
  procesos, con opción para dormir agentes desde el panel.
- **Uso y límites**: panel y widget con límites de Claude, Codex y Antigravity, consumo
  por proyecto, previsión y avisos por umbral. **Varias cuentas de Claude Code** con su
  propio `CLAUDE_CONFIG_DIR` y login.
- **Spaces y sesiones**: **Recent sessions** abre un popup con los spaces cerrados
  recientes (nombre y carpeta) para reabrirlos con un clic; iconos y colores de space,
  worktrees con scripts de preparación/limpieza, comandos guardados con huecos,
  Back/Forward entre pestañas/paneles, colores de pestaña y deshacer cierre
  (`Ctrl+Shift+R`).
- **Layout Nerds**: oficina de recortes pixel-art con un escritorio por agente,
  visitantes, clima, estaciones y **MusicBox** (Spotify y sesiones multimedia de
  Windows), con barra de estado propia.
- **Atajos y productividad**: ir a archivo (`Ctrl+Alt+P`), tecla global
  `Ctrl+Alt+Espacio`, teclas de agente `Ctrl+Alt+1…9` y servidor MCP (`nerdlab mcp`).
- **Privacidad**: sin cuentas, telemetría, analítica ni anuncios. NerdLab solo se conecta
  por su cuenta para comprobar sus propias actualizaciones en GitHub (se puede apagar) y
  para la cuota de Antigravity si la usas; todo lo demás ocurre solo cuando lo pides.

La lista completa de mejoras, decisiones de diseño y notas de desarrollo está en
[`nerdlab/README.md`](nerdlab/README.md).

## Capturas

| Changes por archivo | Layout Nerds |
| --- | --- |
| ![Changes por archivo](nerdlab/screenshots/changes.png) | ![Layout Nerds](nerdlab/screenshots/nerds.png) |

<p align="center">
  <img src="nerdlab/screenshots/recent-sessions.png" alt="Popup de sesiones recientes con nombre y carpeta" width="78%">
</p>

## Requisitos

- Windows 10/11 x64.
- `herdr-core`: **el instalador ya lo empaqueta** (`herdr-core.exe`, `hc.exe` y `conpty` en
  `<instalación>\core\<versión>`); no hace falta instalarlo aparte.
- NerdLab no reemplaza ni modifica la app oficial de Herdr: usa su propia carpeta de datos
  (`%APPDATA%\nerdlab`) y su propia sesión de `herdr-core` (`HC_SESSION=nerdlab`).

## Instalar desde un release

1. Entra en la [página de descarga](https://cancunjc.github.io/nerdlab/download.html) y
   ejecuta **`NerdLab-setup.exe`**. Instala en `%LOCALAPPDATA%\Programs\nerdlab` todo lo
   necesario (incluido `herdr-core`), crea el acceso directo del menú Inicio, añade
   «Abrir con NerdLab» al menú contextual y permite arrancar con Windows para que
   funcione la tecla global `Ctrl+Alt+Espacio`.
2. Se desinstala desde Aplicaciones instaladas y conserva tus datos de `%APPDATA%\nerdlab`.
3. Al abrir por primera vez, la pantalla de bienvenida te deja elegir aspecto, tamaño y
   paneles; después abres tus espacios como en Herdr.

### Actualizaciones

NerdLab se actualiza solo desde sus releases de **GitHub** (no usa el updater ni la
telemetría de Herdr):

- Comprueba al abrir (unos segundos después) y cada 10 minutos las releases públicas de
  `github.com/cancunjc/nerdlab`.
- Solo instala una release cuyo manifiesto de actualización (`nerdlab-update.txt`) tenga
  una firma válida de NerdLab; el manifiesto incluye la versión y el SHA-256 de
  `nerdlab.exe` y `NerdLab-setup.exe`.
- Si instalaste con `NerdLab-setup.exe`, la actualización ejecuta el instalador en
  silencio y actualiza también `herdr-core` (cada versión va en su propia carpeta, así que
  nunca se sobrescribe un core en uso). Otra copia solo reemplaza `nerdlab.exe`.
- Cuando descarga una actualización, una ventanita cuenta atrás **10 segundos** solo
  mientras ningún agente trabaja o espera y no te quita el teclado; al terminar instala y
  reinicia NerdLab (las terminales siguen vivas en `herdr-core`). **Later** la deja
  preparada para el siguiente arranque.
- La primera vez que abres una versión nueva muestra sus notas de versión.
- En la paleta de comandos, **«Check for NerdLab updates…»** muestra la versión, las notas
  y permite reiniciar a mano; el interruptor **Auto-check** apaga las comprobaciones
  automáticas (entonces GitHub solo se consulta al abrir el diálogo o pulsar **Check now**).
- El endpoint se puede cambiar en `%APPDATA%\nerdlab\updater.json`, por ejemplo para usar
  releases de GitLab: `{ "api": "https://gitlab.example/api/v4/projects/<id>/releases" }`.

### Firma de código

Las builds actuales **no están firmadas con código** (NerdLab no está afiliado ni aceptado
en SignPath). Windows puede mostrar el aviso de SmartScreen («Más información → Ejecutar
de todas formas»); antes de ejecutar, compara el archivo con su `.sha256` publicado en la
release. Las notas sobre la firma opcional con SignPath están en
[`nerdlab/SIGNPATH.md`](nerdlab/SIGNPATH.md).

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
.\nerdlab\installer\build-installer.ps1 -Version 1.0.1 -Build   # -> dist\NerdLab-setup.exe (con herdr-core)
```

Instalar el build de desarrollo en `%LOCALAPPDATA%\Programs\nerdlab` (sin tocar la app
oficial de Herdr):

```powershell
.\nerdlab\install.ps1           # o .\nerdlab\install.ps1 -Release
```

Para probar sin tocar tu instalación real (datos y sesión propios en `%TEMP%`):

```powershell
.\nerdlab\run-isolated.ps1           # build de desarrollo
.\nerdlab\run-isolated.ps1 -Release  # build optimizado
.\nerdlab\run-isolated.ps1 -Fresh    # empezando de cero
```

Guía paso a paso para Windows: [`nerdlab/SETUP-WINDOWS.md`](nerdlab/SETUP-WINDOWS.md).

## Estructura del repositorio

- `src/nerdlab/`: los añadidos de NerdLab en Rust (cuentas, actualizador, atajo global,
  migración, MCP y los hooks marcados con `NERDLAB:` en el código de upstream).
- `defaults/`: layouts, temas, iconos, atajos y mods que se instalan con la app; los mods
  propios llevan el prefijo `nerdlab-` o `nerds-`.
- `nerdlab/`: scripts de compilación, instalador, firma, documentación, capturas y el
  [README de desarrollo](nerdlab/README.md).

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
