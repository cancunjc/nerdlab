Primera versión con instalador y actualizaciones propias.

### Incluye

- **Instalador `NerdLab-setup.exe`**: instala NerdLab en `%LOCALAPPDATA%\Programs\nerdlab`, empaqueta su propio `herdr-core`, crea los accesos directos y el menú contextual «Abrir con NerdLab», y se desinstala desde Aplicaciones instaladas (conserva `%APPDATA%\nerdlab`).
- **Auto-update propio desde GitLab**: comprueba las releases cada 6 horas, descarga `nerdlab.exe`, verifica su SHA-256 y ofrece «Restart to update» en la paleta («Check for NerdLab updates…»). No usa ni el updater ni la telemetría de Herdr.
- **Privacidad**: sin reportes a `telemetry.herdr.dev` ni comprobaciones a `releases.herdr.dev`.
- **Búsqueda en archivos, buscar/reemplazar y «Ask agent about this file…»** en el panel de archivos y en Changes.
- **Firma opcional con SignPath** preparada en el workflow de release.

### Requisitos

- Windows 10/11 x64. `herdr-core` ya viene incluido en el instalador.
- El `nerdlab.exe` suelto sigue disponible para quien prefiera actualizar a mano o usar el auto-update.
