//! HerdrProMax's own app commands: found by `commands::find` (`PROMAX:`), so
//! keys.json, `herdr-app do` and mod palettes accept them, and run by
//! `AppWindow::promax_run` (src/promax/app_window.rs) before Herdr's.

use crate::commands::Command;

pub const COMMANDS: &[Command] = &[
    Command { name: "promax.reopen", args: &[], about: "Reopen the terminals closed last, within a minute of closing them." },
];

pub fn find(name: &str) -> Option<&'static Command> {
    COMMANDS.iter().find(|c| c.name == name)
}
