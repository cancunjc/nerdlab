# NerdLab changelog

## [1.2.1] - 2026-12-28

New spaces start in the folder you choose.

### Improved

- **The + in Spaces asks for a folder first.** Pick one and the new space opens there; cancel and nothing is created. On another machine, and with the shortcut, the palette or the menus, a space still opens at once.

### Fixed

- HTML files over 1 MiB show in the Files panel (Windows).

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**.
- Linux x64 with glibc 2.35 or newer (Ubuntu 22.04, Debian 12, Fedora 36) and a Vulkan driver.
- macOS, Apple silicon or Intel. The app isn't notarized by Apple: after the first try to open it, allow it in **System Settings → Privacy & Security → Open Anyway**.
- Nothing here is code signed: compare your file with its `.sha256`.

## [1.2.0] - 2026-12-23

NerdLab now has packages for Linux and macOS, brings your closed spaces back with their conversations, and can put several agents on the same task.

### New

- **Linux and macOS.** A `.deb` and a `.tar.gz` for Linux (x64), and a `.dmg` for Macs with Apple silicon and another for Intel. They are new, so a few things still work on Windows only: see below.
- **Agent Combat.** Give one task to several agents at once. Each works in its own Git worktree; you compare what they did, keep the best one, or ask another agent to combine them.
- **Timeline of a Claude conversation.** See every message of a session and jump to any of them.
- **Fork a Claude conversation** into a new tab or a new worktree, and the original stays as it was.
- **Agent map.** A live picture of which agents are working with which.
- **Recent spaces.** Closed spaces save themselves and come back with their splits and their Claude conversations.
- **The taskbar icon counts the agents that need you** (Windows).
- **Energy saver:** animations slow down on battery or behind another window, and stop when NerdLab is minimized. A **motion setting** chooses how much moves, or follows Windows.
- **A new logo:** the mascot is NerdLab's icon everywhere, with a pink twin for Kawaii pets.

### Improved

- **Even lighter animations.** The office moves at 8 frames a second, and it starts helper programs only when there is something new.
- **The office fills its panel.** Desks grow with the space they have.
- **The files, changes and Git panel slides open**, and it wears the pixel frames in the Nerds, Superheroes and Kawaii layouts.
- **You can put off an update's restart**, and it installs the next time NerdLab starts.

### Fixed

- A space no longer shows another space's name, folder and branch when its only agent goes to sleep.
- Opening NerdLab again while it is still starting brings that window to the front instead of opening a second one.
- File actions, SVN commits and long dialogs keep going if their popup closes.
- Asking the agent about a changed file works again, and so do the arrows and Escape in the file search.
- Superheroes no longer lose the grin and other pieces of their drawings.

### On Linux and macOS

- On the first start, NerdLab offers to download herdr-core, the engine that runs your terminals.
- NerdLab tells you when there is a new version and opens the download page; it doesn't update itself there yet.
- Windows only for now: token usage of Claude and Codex, MusicBox, the PC processes panel, the Files panel's file actions, search and page previews, and the Ctrl+Alt+Space key.

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**.
- Linux x64 with glibc 2.35 or newer (Ubuntu 22.04, Debian 12, Fedora 36) and a Vulkan driver.
- macOS, Apple silicon or Intel. The app isn't notarized by Apple: after the first try to open it, allow it in **System Settings → Privacy & Security → Open Anyway**.
- Nothing here is code signed: compare your file with its `.sha256`.

## [1.1.2] - 2026-12-21

NerdLab uses about half the CPU while your agents work.

### Improved

- **Lighter animations.** The office, the spinners and the music bars now move together at 12 frames a second and only redraw when something really changes. With the Superheroes office, music and five agents open, NerdLab went from about 57% of one processor core to around 30%; with the office hidden, from 43% to 15%. Very fast motions look slightly less smooth.
- **Music costs less.** The status bar no longer redraws for music bars it isn't showing.

### If you have 1.0.1 or 1.1.0

- Those versions can't update on their own. Download `NerdLab-setup.exe` and run it once over your copy: your settings and terminals stay, and from here on NerdLab updates itself.

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**, and compare the file with its `.sha256`.

## [1.1.1] - 2026-12-21

Automatic updates work again.

### Fixed

- **NerdLab finds new versions again.** GitHub was turning away its update check ("Update server answered 403"), so 1.0.1 and 1.1.0 can't update on their own. If you have one of those, download `NerdLab-setup.exe` and run it once over your copy: your settings and terminals stay, and from here on NerdLab updates itself.

### New in 1.1.0, if you skipped it

- **Office styles** in **Settings → Layouts**: Paper Agents, Superheroes and Kawaii pets, all with animated characters.
- **The installer has NerdLab's logo and mascot.**
- The MCP tools are called `nerdlab_do`, `nerdlab_ls`, `nerdlab_read`, `nerdlab_send` and so on instead of `herdr_*`: if you allowed the old names in Claude Code's permissions, allow the new ones.

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**, and compare the file with its `.sha256`.

## [1.1.0] - 2026-12-21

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

## [1.0.1] - 2026-12-18

A new look with NerdLab's own logo and mascot, agents that sleep when idle, scheduled prompts, and safer, calmer updates.

### New

- **New logo, icon and mascot.** NerdLab has its own icon (a terminal with two people, in orange), and its mascot, the nerd in a beanie with a coffee, greets you with a short splash when the app opens (click or Esc to skip; "Show the NerdLab splash" in the palette brings it back). The mascot also shows on NerdLab's own notices.
- **Orange touches in the Nerds layout.** The focused panel, cursor and tabs use the logo's orange, a faint glow (**Glow → Brasa**) sits around the panels, and working agents breathe in orange in the spaces list and pane headers.
- **MusicBox is on from the start** in the Nerds layout.
- **Sleep and wake agents.** Put a Claude Code or OpenCode agent, a tab or a whole space to sleep to free memory; a "Wake now" panel stays in its place and its desk stays in the office. Optional **auto-sleep** for agents nobody looked at for a while (off by default).
- **Resources.** RAM and CPU for each space and terminal, also as a tooltip on each agent in the office.
- **Automations.** Scheduled prompts for Claude Code or Codex (hourly, daily, weekdays, weekly or cron), with "Run now" and history. They run only while NerdLab is open.
- **Claude accounts.** Choose which Claude account new terminals use.
- **Agent right-click menu** in the office, and desks grouped by space.
- **Buttons for hidden tools:** Resources, Recent sessions, Automations and Claude accounts next to the Spaces heading, and Compose prompt next to `+`.
- **Recent sessions** reopens a recently closed space with its name and folder.
- **Everything in English:** the app, docs and installer.
- **Updates wait for a quiet moment.** A downloaded update no longer restarts NerdLab after 3 seconds: a small window counts down 10 seconds only while no agent is working or waiting on you, and doesn't take your keyboard. **Later** installs it the next time NerdLab starts.
- **Signed updates.** NerdLab only installs a release whose update manifest is signed with NerdLab's key, so nobody can push an update to you just by getting into the GitHub account.
- **The installer updates herdr-core too.** If you installed with `NerdLab-setup.exe`, updates run the installer silently, so the bundled herdr-core stays current. Each core version gets its own folder, so the one keeping your terminals alive is never overwritten.
- **What's new after an update.** The first start of a new version shows its release notes once.
- **Installer in English**, with an optional **Start NerdLab when I sign in** (so Ctrl+Alt+Space works right away).
- **MCP:** `herdr_read` and `herdr_send` let Claude read a terminal and type into it.
- **"Why did it fail?"** answers in your preferred Windows language.

### Fixed

- An update that fails to install is reported once and never retried in a loop.
- Release notes show in the update dialog (they were always empty).
- The Nerds office, spaces and tab animations pause while the window is minimized.
- Codex usage reads no longer start a new PowerShell every time.
- Opening NerdLab when it's already open no longer confuses the updater.

### Requirements

- Windows 10/11 x64. If SmartScreen warns you, choose **More info → Run anyway**, and compare the file with its `.sha256`.

## [1.0.0] - 2026-12-15

### New

- **Fully automatic updates.** NerdLab checks GitHub Releases when it opens and every 10 minutes, downloads a newer `nerdlab.exe`, verifies its SHA-256 and restarts after a short countdown.
- **Installer.** `NerdLab-setup.exe` bundles herdr-core, adds shortcuts and "Open with NerdLab", and has an uninstaller.
