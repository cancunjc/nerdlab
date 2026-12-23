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
