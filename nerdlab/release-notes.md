Safer, calmer updates, and a lighter NerdLab while it's minimized.

### New

- **Updates wait for a quiet moment.** A downloaded update no longer restarts NerdLab after 3 seconds: a small window counts down 10 seconds only while no agent is working or waiting on you, and doesn't take your keyboard. **Later** installs it the next time NerdLab starts.
- **Signed updates.** NerdLab only installs a release whose update manifest is signed with NerdLab's key, so nobody can push an update to you just by getting into the GitHub account.
- **The installer updates herdr-core too.** If you installed with `NerdLab-setup.exe`, updates run the installer silently, so the bundled herdr-core stays current. Each core version gets its own folder, so the one keeping your terminals alive is never overwritten.
- **What's new after an update.** The first start of a new version shows its release notes once.
- **Installer in English or Spanish**, following Windows, with an optional **Start NerdLab when I sign in** (so Ctrl+Alt+Space works right away).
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
