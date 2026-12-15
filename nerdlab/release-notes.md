Versión con auto-actualización automática desde las releases de GitHub.

### Incluye

- **Auto-update desde GitHub Releases**: la app comprueba al abrir y cada 6 horas si hay una versión nueva, descarga `nerdlab.exe`, verifica su SHA-256 y avisa. En la paleta: **«Check for NerdLab updates…»** → **Restart to update** (las terminales siguen vivas en `herdr-core`).
- **Instalador `NerdLab-setup.exe`**: instala en `%LOCALAPPDATA%\Programs\nerdlab` con `herdr-core` empaquetado en `core\`, accesos directos, «Abrir con NerdLab» y desinstalador (conserva `%APPDATA%\nerdlab`).
- **Privacidad**: sin telemetría ni comprobaciones de actualización de `herdr.dev`.
- **Panel de archivos**: búsqueda en contenidos, buscar/reemplazar y «Ask agent about this file…» en Files y Changes.

### Requisitos

- Windows 10/11 x64. `herdr-core` ya viene incluido en el instalador.
- Sin firma Authenticode por ahora: si SmartScreen avisa, pulsa **Más información → Ejecutar de todas formas**.
