//! HerdrProMax (idea from Warp's `prevent_sleep`): Windows doesn't go to sleep
//! while an agent works. The screen can still turn off. `set` is called on
//! every tick (`AppWindow::promax_tick`); only changes reach Windows.

#[cfg(windows)]
mod imp {
    use std::sync::Mutex;
    use std::sync::mpsc::{Sender, channel};

    const ES_CONTINUOUS: u32 = 0x8000_0000;
    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetThreadExecutionState(flags: u32) -> u32;
    }

    /// The thread that holds the request (Windows ties it to a thread), and the last state sent.
    static STATE: Mutex<Option<(Sender<bool>, bool)>> = Mutex::new(None);

    pub fn set(working: bool) {
        let mut state = STATE.lock().unwrap();
        match state.as_mut() {
            Some((_, last)) if *last == working => {}
            Some((tx, last)) => {
                *last = working;
                let _ = tx.send(working);
            }
            None if !working => {}
            None => {
                let (tx, rx) = channel::<bool>();
                let spawned = std::thread::Builder::new().name("promax-awake".into()).spawn(move || {
                    for awake in rx {
                        let flags = if awake { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS };
                        unsafe { SetThreadExecutionState(flags) };
                    }
                });
                if let Err(e) = spawned {
                    tracing::warn!("promax: keep awake: {e}");
                    return;
                }
                let _ = tx.send(true);
                *state = Some((tx, true));
            }
        }
    }
}

#[cfg(windows)]
pub use imp::set;

#[cfg(not(windows))]
pub fn set(_working: bool) {}
