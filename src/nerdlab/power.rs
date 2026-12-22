//! Energy saver: animations slow down while the window is behind another or the
//! computer runs on battery, and stop while it can't be seen. Alerts don't wait
//! on any of this: they come from the core's events.

use nerdlab_shell::Pace;

pub fn pace(saver: bool, visible: bool, active: bool, battery: bool) -> Pace {
    if !visible {
        Pace::Off
    } else if saver && (!active || battery) {
        Pace::Slow
    } else {
        Pace::Full
    }
}

/// Only Windows is asked; elsewhere the computer counts as plugged in.
#[cfg(windows)]
pub fn on_battery() -> bool {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    // SAFETY: the call only fills the struct passed to it.
    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    unsafe { GetSystemPowerStatus(&mut status) != 0 && status.ACLineStatus == 0 }
}

#[cfg(not(windows))]
pub fn on_battery() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn animations_slow_behind_or_on_battery_and_stop_unseen() {
        assert_eq!(pace(true, true, true, false), Pace::Full);
        assert_eq!(pace(true, true, false, false), Pace::Slow);
        assert_eq!(pace(true, true, true, true), Pace::Slow);
        assert_eq!(pace(true, false, true, false), Pace::Off);
        // Switched off: only an unseen window stops.
        assert_eq!(pace(false, true, false, true), Pace::Full);
        assert_eq!(pace(false, false, false, false), Pace::Off);
    }
}
