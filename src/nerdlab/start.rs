//! One start at a time on a home. A window answers (`control::raise_running`) only once it is
//! open, which can take seconds: a second click before that opened a second window, and left its
//! own PID in `nerdlab-version.json`, the one the updater waits for.

use std::fs::{File, TryLockError};
use std::path::Path;
use std::time::{Duration, Instant};

/// As long as `open::ensure_open` waits for a first start.
const PATIENCE: Duration = Duration::from_secs(60);

/// True when this process is the one to open the window. False once the window of another
/// one, open or still opening, came to the front.
pub fn claim() -> bool {
    let dir = crate::mods::app_dir();
    let _ = std::fs::create_dir_all(&dir);
    claim_at(&dir.join("nerdlab.lock"), PATIENCE, crate::control::raise_running)
}

fn claim_at(path: &Path, patience: Duration, raised: impl Fn() -> bool) -> bool {
    // Not append(true): Windows only locks a file open to read or write.
    let lock = File::options().create(true).write(true).truncate(false).open(path);
    let since = Instant::now();
    loop {
        if raised() {
            return false;
        }
        match &lock {
            Ok(file) if matches!(file.try_lock(), Err(TryLockError::WouldBlock)) && since.elapsed() < patience => {
                std::thread::sleep(Duration::from_millis(200));
            }
            // Ours, or the other one never opened, or this disk has no locks.
            _ => break,
        }
    }
    // Held until the process ends, however it ends.
    std::mem::forget(lock);
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn a_second_start_waits_for_the_first_ones_window() {
        let path = std::env::temp_dir().join(format!("nerdlab-start-{}.lock", std::process::id()));
        let first = File::create(&path).unwrap();
        first.lock().unwrap();
        // Its window opens a moment later: that one comes to the front.
        let asked = Cell::new(0);
        assert!(!claim_at(&path, PATIENCE, || asked.replace(asked.get() + 1) == 2));
        assert_eq!(asked.get(), 3);
        // It never opens, or it ended: this one opens.
        assert!(claim_at(&path, Duration::ZERO, || false));
        drop(first);
        assert!(claim_at(&path, PATIENCE, || false));
        let _ = std::fs::remove_file(&path);
    }
}
