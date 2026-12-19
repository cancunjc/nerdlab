NerdLab is now fully its own app: no Herdr services, one name everywhere and a cleaner inside.

### New

- **What's new shows NerdLab's own release notes**, with NerdLab's version, instead of Herdr's.
- **One name.** The program, its settings folder, the socket and the environment variable that points the app to a different data folder are all `nerdlab` now (`NERDLAB_HOME` instead of `HERDR_APP_HOME`).
- **Your own mods keep working.** Mods import their tools from `"nerdlab"` instead of `"herdr"`; the first start rewrites that line in the mods you wrote.

### Fixed

- Settings → Updates no longer shows Herdr's update options, which never applied to NerdLab.

### Removed

- Herdr's telemetry, its feedback form and its own updater are gone from the code (they were already switched off). NerdLab's updater is unchanged.
- The MCP tools are called `nerdlab_do`, `nerdlab_ls`, `nerdlab_read`, `nerdlab_send` and so on instead of `herdr_*`: if you allowed the old names in Claude Code's permissions, allow the new ones.

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**, and compare the file with its `.sha256`.
