//! NerdLab's own app commands: found by `commands::find` (`NERDLAB:`), so
//! keys.json, `nerdlab do` and mod palettes accept them, and run by
//! `AppWindow::nerdlab_run` (src/nerdlab/app_window.rs) before Herdr's.

use crate::commands::{Arg, Command};

pub const COMMANDS: &[Command] = &[
    Command { name: "nerdlab.reopen", args: &[], about: "Reopen the terminals closed last, within a minute of closing them." },
    Command { name: "nerdlab.restore_space", args: &[Arg { name: "id", required: true }], about: "Bring back a closed space from Recent spaces (recent-spaces.json): its tabs, splits, folders and Claude Code conversations." },
];

pub fn find(name: &str) -> Option<&'static Command> {
    COMMANDS.iter().find(|c| c.name == name)
}
