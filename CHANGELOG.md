# NerdLab changelog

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
