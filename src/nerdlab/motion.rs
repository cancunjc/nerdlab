//! How much of the app moves: the person's `motion` setting, else the system's
//! reduced-motion switch (Windows' "Animation effects").
//!
//! `full`: everything. `calm`: only what changes state (transitions run; loops,
//! sequences and spinners hold still). `still`: nothing moves. It is a taste of
//! the person, not a saving: whatever else slows or stops the drawing, the
//! quieter of the two wins.

use gpui_base::{ReduceMotionPreference, set_reduce_motion_preference};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Motion {
    #[default]
    Full,
    Calm,
    Still,
}

/// Puts the level that holds now in force and returns it. With no choice the
/// system is read again, so flipping its switch shows at the next call.
pub fn apply(choice: Option<Motion>, cx: &mut gpui::App) -> Motion {
    let preference = match choice {
        None => ReduceMotionPreference::System,
        Some(Motion::Still) => ReduceMotionPreference::Reduce,
        Some(_) => ReduceMotionPreference::Allow,
    };
    set_reduce_motion_preference(preference, cx);
    let level = choice.unwrap_or(if cx.reduce_motion() { Motion::Still } else { Motion::Full });
    nerdlab_shell::set_resting(level != Motion::Full, level == Motion::Still);
    level
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The test scheduler never asks the platform: the flag stands for what
    /// Windows would say.
    #[gpui::test]
    fn the_system_decides_until_the_person_picks_a_level(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            assert_eq!(apply(None, cx), Motion::Full);
            cx.set_reduce_motion(true);
            assert_eq!(apply(None, cx), Motion::Still);
            cx.set_reduce_motion(false);
            assert_eq!(apply(None, cx), Motion::Full);
            // A choice wins over the system, and calm still lets changes move.
            assert_eq!(apply(Some(Motion::Calm), cx), Motion::Calm);
            assert!(!cx.reduce_motion());
            assert_eq!(apply(Some(Motion::Still), cx), Motion::Still);
            assert!(cx.reduce_motion());
            assert_eq!(apply(Some(Motion::Full), cx), Motion::Full);
            assert!(!cx.reduce_motion());
        });
    }
}
