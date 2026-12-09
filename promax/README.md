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

## Mejoras

| Mejora | Tipo (personalización / defaults / módulo nuevo / cambio a upstream) | Ubicación |
| ------ | -------------------------------------------------------------------- | --------- |
| Fondo glow (negro con brillos de dos tonos, colores de MahzzTerm), en Settings > Look > Glow | defaults | `defaults/icons/promax-glow-*.svg` y la opción `glow` de `defaults/layouts/main.json`, generados por `promax/layout/generate.py` |
| Panel de archivos ProMax (ideas de MahzzTerm): menú de clic derecho, nuevo archivo/carpeta, renombrar (F2), papelera (Supr), cortar/copiar/pegar archivos (Ctrl+X/C/V), navegar con teclado, editar y guardar (Ctrl+S), vista de Markdown e imágenes | defaults | `defaults/mods/promax-files/` |
| Mover el panel de archivos a la derecha, a la izquierda o maximizado (botones en su cabecera y Settings > Look > Files panel) | defaults | opción `files_dock` y bloque `main-right` de `defaults/layouts/main.json` (`promax/layout/generate.py`); botones en `defaults/mods/promax-files/` |

## Archivos de upstream modificados

Cada archivo de upstream que tocamos va aquí, con el motivo. Cada punto de
enganche en el código lleva un comentario `PROMAX: <motivo>`.
Mientras más corta sea esta lista, más fáciles son los merges.

| Archivo | Motivo | Mejora |
| ------- | ------ | ------ |
| `defaults/layouts/main.json` | Lo genera `promax/layout/generate.py` a partir del de upstream: el bloque `files` usa el mod `promax-files` (la única línea de upstream que cambia; las opciones de layout no pueden cambiar `content.mod`), agrega el bloque `main-right` (copia de `main` tras el panel) y lo refleja en cada opción que cambia `main`, y agrega las opciones `glow` y `files_dock`. JSON no admite comentarios `PROMAX:`. **Si un merge choca aquí: quedarse con la versión de upstream y correr el script.** | Fondo glow, panel de archivos |

Archivos propios del fork (no existen en upstream): `rust-toolchain.toml`, `promax/`, `defaults/icons/promax-glow-*.svg`, `defaults/mods/promax-files/`.

## Copias de upstream

Archivos que copian uno de upstream tal cual y hay que volver a copiar tras cada merge
(el skill `sync-upstream` lo recuerda):

| Copia | Original | Notas |
| ----- | -------- | ----- |
| `defaults/mods/promax-files/upstream.js` | `defaults/mods/files/main.js` | Un mod solo puede importar archivos de su propia carpeta, así que `promax-files/main.js` hereda de esta copia. También replica `location`, `under` y `LANG`, y sobrescribe `rows`, `show` y `render`: si upstream los cambia, portar lo nuevo. |
