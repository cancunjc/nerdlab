Pick how your office looks: two new styles with animated characters, a calmer app under the hood, and an installer that finally looks like NerdLab.

### New

- **Office styles.** An office's art, characters and colors now come together. Pick one in **Settings → Layouts**, or with "Choose office style" in the palette:
  - **Paper Agents**, the paper-cutout office you already know.
  - **Superheroes**, an original cast of heroes with hero blue panels.
  - **Kawaii pets**, 22 animated pets in light pink, with pastel spaces and a pink logo and window icon.
- **Characters move.** The figures at the desks are animated in every style, while they work, wait for you and celebrate.
- **The version shows under the name** in the sidebar.
- **What's new shows NerdLab's own release notes**, with NerdLab's version, instead of Herdr's.
- **The installer has NerdLab's logo and mascot.**
- **One name.** The program, its socket and the environment variable that points the app to a different data folder are all `nerdlab` now (`NERDLAB_HOME` instead of `HERDR_APP_HOME`).
- **Your own mods keep working.** Mods import their tools from `"nerdlab"` instead of `"herdr"`; the first start rewrites that line in the mods you wrote.

### Fixed

- Settings → Updates no longer shows Herdr's update options, which never applied to NerdLab.
- Sleeping desks no longer applaud when a neighbour finishes.
- Panels no longer flash an error banner while they are still starting.

### Removed

- Herdr's telemetry, its feedback form and its own updater are gone from the code (they were already switched off). NerdLab's updater is unchanged.
- The MCP tools are called `nerdlab_do`, `nerdlab_ls`, `nerdlab_read`, `nerdlab_send` and so on instead of `herdr_*`: if you allowed the old names in Claude Code's permissions, allow the new ones.

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**, and compare the file with its `.sha256`.
