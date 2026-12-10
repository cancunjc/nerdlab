# NerdLab en Windows: guía para el agente de IA

Este archivo es para el agente de IA (Claude Code, Codex, etc.) de quien
recibe el código de NerdLab para probarlo y revisarlo. Explica qué instalar
y cómo compilar, instalar y ejecutar la app en Windows. Léelo completo antes
de correr cualquier cosa.

## Qué es esto

- NerdLab es el fork personal de la app de escritorio **Herdr**
  ([herdrdev/herdr-app](https://github.com/herdrdev/herdr-app), Rust + GPUI).
  Está basado en la versión `v0.1.21` de upstream.
- Las mejoras del fork y dónde vive cada una están en `nerdlab/README.md`. Los
  cambios hechos a archivos de upstream llevan la marca `NERDLAB:`
  (`git grep -n "NERDLAB:"`, o `rg -n "NERDLAB:"` si no hay git).
- El `AGENTS.md` de la raíz es de upstream. Sirven sus reglas técnicas, pero
  **no** sus secciones "Ask Can" y "Contributing": este fork no contribuye a
  upstream. Nunca abras issues ni PRs en `herdrdev/herdr-app`, ni hagas push
  ahí. Los comentarios y propuestas van al dueño de NerdLab.
- Si el código llegó en un zip, no trae historial de git, y `vendor/ghostty`
  (submódulo) ya viene incluido.

## Reglas de seguridad para el agente

- No detengas, reinicies ni mates procesos `herdr-app`, `nerdlab` o
  `herdr-core`/`hc` que el usuario ya tenga abiertos. Si esta sesión corre dentro
  de una terminal de Herdr, matarlos cierra la propia sesión.
- Para probar, usa siempre `.\nerdlab\run-isolated.ps1` (ver abajo). No
  lances `target\debug\nerdlab.exe` directo sin `HERDR_APP_HOME` apuntando a
  una carpeta temporal.
- `install.ps1` escribe en el registro del usuario (`HKCU`) y en el menú
  Inicio. Pide permiso al usuario antes de correrlo.
- No uses `just install`: instala la app **oficial** de Herdr encima de la
  que el usuario tenga en `%LOCALAPPDATA%\Programs\herdr-app`.

## 1. Requisitos (una sola vez)

Usa PowerShell. Cada herramienta tiene su comando de `winget` por si falta.
Después de instalar, abre una terminal nueva para que tome el `PATH`.

| Herramienta | Versión | Cómo instalar | Cómo comprobar |
| --- | --- | --- | --- |
| Rust (rustup, target msvc) | 1.95.0; `rust-toolchain.toml` la instala sola | `winget install Rustlang.Rustup` | `rustc --version` desde la carpeta del repo |
| VS Build Tools con C++ x64 y Windows SDK | 2019 o 2022 | ver abajo | `build.ps1` imprime "Usando entorno de C++: ..." |
| zig | **0.16.0 exacta** | zip de https://ziglang.org/download/, descomprimido y su carpeta agregada al `PATH` del usuario (o `$env:ZIG` = ruta de `zig.exe`) | `zig version` → `0.16.0` |
| libclang (para `bindgen`) | 18.x probada | `pip install libclang==18.1.1` o `winget install LLVM.LLVM` | `LIBCLANG_PATH` apunta a la carpeta que tiene `libclang.dll` |
| Python | 3.x | `winget install Python.Python.3.12` | `python --version`; solo hace falta para libclang por pip |

**VS Build Tools 2022** con la carga de trabajo de C++:

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

`--includeRecommended` trae el compilador x64 y el Windows SDK (la 10.0.19041
funciona). `build.ps1` busca con `vswhere` la instalación más nueva que tenga
`VC.Tools.x86.x64` y carga su `vcvars64.bat`, así que no hace falta abrir una
"Developer PowerShell". Si el enlazado falla con `LNK1104: libcmt.lib`, a esa
instalación de Visual Studio le faltan las librerías x64: complétala desde el
Visual Studio Installer.

**LIBCLANG_PATH**, si libclang se instaló con pip:

```powershell
$dir = python -c "import clang, os; print(os.path.join(os.path.dirname(clang.__file__), 'native'))"
[Environment]::SetEnvironmentVariable('LIBCLANG_PATH', $dir, 'User')
```

Con LLVM de winget, la carpeta es `C:\Program Files\LLVM\bin`. Sin la variable,
el build falla con "Unable to find libclang".

**Internet:** la primera compilación descarga crates de Rust y dependencias de
zig de ghostty (`deps.files.ghostty.org`, GitHub).

## 2. Preparar la carpeta

1. Descomprime el código en una ruta corta y sin espacios, por ejemplo
   `C:\src\NerdLab`. Las rutas largas de `target\` pueden pasar el límite de
   260 caracteres de Windows.
2. Si vino en un zip descargado, quítale la marca de "descargado de
   internet". Si no, PowerShell bloquea los `.ps1`:

   ```powershell
   Get-ChildItem C:\src\NerdLab -Recurse -File | Unblock-File
   ```

3. Si la política de ejecución no permite scripts locales:

   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   ```

4. Si vino con git y falta `vendor\ghostty\build.zig`:

   ```powershell
   git submodule update --init --recursive
   ```

## 3. Compilar

Desde la raíz del repo:

```powershell
.\nerdlab\build.ps1           # desarrollo, incremental -> target\debug\nerdlab.exe
.\nerdlab\build.ps1 -Release  # optimizado y lento      -> target\release\nerdlab.exe
```

- La primera vez tarda bastante: compila libghostty-vt con zig, GPUI y todo lo
  demás. Las siguientes son incrementales.
- El paquete de Cargo se sigue llamando `herdr-app`, y el script copia el exe
  como `nerdlab.exe`.
- Opcional, para acelerar: excluir la carpeta `target\` de Windows Defender
  (requiere admin; pide permiso al usuario).

Errores típicos:

| Error | Causa |
| --- | --- |
| `Unable to find libclang` | Falta `LIBCLANG_PATH` o la terminal no se reabrió |
| `cannot run "zig"` / `Zig 0.16 required` | zig no está en el `PATH` o no es la 0.16.0 |
| `zig build of libghostty-vt failed` | Versión de zig distinta, o sin internet para sus dependencias |
| `vendor/ghostty missing` | Falta el submódulo (paso 2.4) |
| `LNK1104: libcmt.lib` | Visual Studio sin las librerías C++ x64 |

## 4. Ejecutar (aislado, recomendado para probar)

```powershell
.\nerdlab\run-isolated.ps1            # build de desarrollo
.\nerdlab\run-isolated.ps1 -Release   # build optimizado
.\nerdlab\run-isolated.ps1 -Fresh     # borra antes los datos aislados
```

Abre NerdLab con su propia carpeta de datos, config y estado en
`%TEMP%\nerdlab-home`, su propia sesión de herdr-core (`HC_SESSION=nerdlab-test`)
y sin auto-actualización. No toca ningún Herdr ni NerdLab que el usuario ya tenga.

La app necesita **herdr-core** (`hc`), que es el que corre las terminales. Lo
busca en `%LOCALAPPDATA%\Programs\herdr-core`, `~\.cargo\bin` y el `PATH`. Si
no lo encuentra, la pantalla de inicio ofrece instalarlo, y entonces corre el
instalador oficial (`irm https://releases.herdr.dev/core/install.ps1 | iex`).

## 5. Instalar (opcional, para usarlo a diario)

Pide permiso al usuario antes de correrlo:

```powershell
.\nerdlab\install.ps1             # instala el build de desarrollo
.\nerdlab\install.ps1 -Release    # instala el build optimizado
.\nerdlab\install.ps1 -Uninstall  # quita todo lo que instaló
```

- Copia el exe a `%LOCALAPPDATA%\Programs\nerdlab\nerdlab.exe`.
- Agrega «Abrir con NerdLab» al clic derecho del Explorador (solo `HKCU`; en
  Windows 11 está dentro de «Mostrar más opciones») y un acceso en el menú Inicio.
- Los datos van a `%APPDATA%\nerdlab`, con su propia sesión de herdr-core
  (`nerdlab`). No comparte nada con la app oficial de Herdr y nunca se
  auto-actualiza.
- Si NerdLab está abierta, ciérrala antes de reinstalar: el exe estaría en uso.

Opcional: para que Claude Code controle NerdLab por MCP:

```powershell
claude mcp add --scope user nerdlab -- "$env:LOCALAPPDATA\Programs\nerdlab\nerdlab.exe" mcp
```

## 6. Pruebas

```powershell
cargo test --locked -p herdr-app -p herdr-shell
```

Córrelas en la misma terminal donde ya corrió `build.ps1`, que deja cargado el
entorno de C++ x64, o en una "Developer PowerShell for VS". El CI de upstream
corre en Linux, así que alguna prueba puede comportarse distinto en Windows.

## 7. Qué revisar

Lo que más le interesa al dueño:

- Los mods del fork: `defaults/mods/nerdlab-*` (JavaScript, API de mods en
  `defaults/herdr.d.ts`).
- El código Rust propio: `src/nerdlab/`.
- Los puntos de enganche en archivos de upstream (marca `NERDLAB:`): que sean
  mínimos, porque el fork se actualiza haciendo merge de cada versión nueva de
  upstream.

Deja los comentarios por archivo y línea (`ruta:línea`), separando bugs de
sugerencias.
