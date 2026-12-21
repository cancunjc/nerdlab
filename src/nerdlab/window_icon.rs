//! The window's icon (and so the taskbar button's) follows the layout: Kawaii pets shows the pink twin of NerdLab's
//! icon, any other layout the exe's own. The exe carries both (`build.rs`: id 1 is the app icon, id 2 the pink one).
//! The Start menu shortcut and a pinned taskbar button keep showing the exe's own: Windows reads those from the file.

/// Shows the icon the shown layout asks for on this window; cheap when it hasn't changed.
#[cfg(windows)]
pub fn sync(window: &gpui::Window) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use std::cell::RefCell;
    use std::collections::HashMap;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_SHARED, LoadImageW, SM_CXICON, SM_CXSMICON, SendMessageW, WM_SETICON,
    };

    // kernel32 is linked already; declaring this one function keeps windows-sys's feature list (and the notices check) as it is.
    unsafe extern "system" {
        fn GetModuleHandleW(name: *const u16) -> *mut std::ffi::c_void;
    }
    thread_local! {
        static SHOWN: RefCell<HashMap<isize, bool>> = RefCell::new(HashMap::new());
    }
    let kawaii = crate::mods::shared("layout").and_then(|v| v.as_str().map(|s| s == "kawaii")).unwrap_or(false);
    let Ok(handle) = HasWindowHandle::window_handle(window) else { return };
    let RawWindowHandle::Win32(h) = handle.as_raw() else { return };
    let hwnd = h.hwnd.get();
    if SHOWN.with(|s| s.borrow().get(&hwnd).copied().unwrap_or(false)) == kawaii {
        return;
    }
    SHOWN.with(|s| s.borrow_mut().insert(hwnd, kawaii));
    let id: usize = if kawaii { 2 } else { 1 };
    unsafe {
        let module = GetModuleHandleW(std::ptr::null());
        for (kind, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetrics(metric);
            // A resource id passed as the name, as MAKEINTRESOURCE does.
            let icon = LoadImageW(module, id as *const u16, IMAGE_ICON, size, size, LR_SHARED);
            if !icon.is_null() {
                SendMessageW(hwnd as HWND, WM_SETICON, kind as WPARAM, icon as LPARAM);
            }
        }
    }
}

#[cfg(not(windows))]
pub fn sync(_window: &gpui::Window) {}
