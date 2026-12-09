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
| Fondo glow (negro con brillos de dos tonos, colores de MahzzTerm), en Settings > Look > Glow | defaults | `defaults/icons/promax-glow-*.svg`, opción `glow` de `defaults/layouts/main.json`; ambos los genera `promax/glow/generate.py` |

## Archivos de upstream modificados

Cada archivo de upstream que tocamos va aquí, con el motivo. Cada punto de
enganche en el código lleva un comentario `PROMAX: <motivo>`.
Mientras más corta sea esta lista, más fáciles son los merges.

| Archivo | Motivo | Mejora |
| ------- | ------ | ------ |
| `defaults/layouts/main.json` | Opción `glow` añadida al final de `options` (solo líneas nuevas; JSON no admite comentarios `PROMAX:`). Si un merge choca aquí: quedarse con la versión de upstream y volver a correr `python -I promax/glow/generate.py` | Fondo glow |

Archivos propios del fork (no existen en upstream): `rust-toolchain.toml`, `promax/`, `defaults/icons/promax-glow-*.svg`.
