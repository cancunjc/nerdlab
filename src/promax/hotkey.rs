//! HerdrProMax (idea from Warp's quake mode): Ctrl+Alt+Space, from any app,
//! brings HerdrProMax to the front, or minimizes it when it already is.
//! Started by `promax::run` on a plain launch; a second launch (which only
//! raises the running window) can't take the key, which is fine.

#[cfg(windows)]
pub fn start() {
    let spawned = std::thread::Builder::new().name("promax-hotkey".into()).spawn(|| unsafe { imp::listen() });
    if let Err(e) = spawned {
        tracing::warn!("promax: global key: {e}");
    }
}

#[cfg(not(windows))]
pub fn start() {}

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, RegisterHotKey, VK_SPACE};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GW_OWNER, GetForegroundWindow, GetMessageW, GetWindow, GetWindowThreadProcessId, IsIconic, IsWindowVisible, MSG,
        SW_MINIMIZE, SW_RESTORE, SW_SHOW, SetForegroundWindow, ShowWindow, WM_HOTKEY,
    };

    pub unsafe fn listen() {
        unsafe {
            if RegisterHotKey(std::ptr::null_mut(), 1, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_SPACE as u32) == 0 {
                tracing::warn!("promax: Ctrl+Alt+Space is taken by another app");
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY {
                    toggle();
                }
            }
        }
    }

    unsafe fn toggle() {
        unsafe {
            let window = main_window();
            if window.is_null() {
                return;
            }
            if GetForegroundWindow() == window && IsIconic(window) == 0 {
                ShowWindow(window, SW_MINIMIZE);
            } else {
                ShowWindow(window, if IsIconic(window) != 0 { SW_RESTORE } else { SW_SHOW });
                SetForegroundWindow(window);
            }
        }
    }

    /// This process's first shown top-level window: the Herdr window.
    unsafe fn main_window() -> HWND {
        unsafe extern "system" fn each(window: HWND, found: LPARAM) -> i32 {
            unsafe {
                let mut pid = 0;
                GetWindowThreadProcessId(window, &mut pid);
                if pid == std::process::id() && GetWindow(window, GW_OWNER).is_null() && IsWindowVisible(window) != 0 {
                    *(found as *mut HWND) = window;
                    return 0;
                }
                1
            }
        }
        let mut found: HWND = std::ptr::null_mut();
        unsafe { EnumWindows(Some(each), &mut found as *mut HWND as LPARAM) };
        found
    }
}
