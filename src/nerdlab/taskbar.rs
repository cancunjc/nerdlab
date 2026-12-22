//! The badge on NerdLab's taskbar button (how many agents need the person). Windows draws it as a small "overlay"
//! picture over the icon's corner (`ITaskbarList3::SetOverlayIcon`, 16 px at 100 %), so the picture is drawn here.

use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::OnceLock;

use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
use windows::Win32::UI::Shell::{ITaskbarList3, TaskbarList};
use windows::Win32::UI::WindowsAndMessaging::HICON;
use windows::core::HSTRING;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateIcon, DestroyIcon, RegisterWindowMessageW};

thread_local! {
    // What each window shows: the text and the picture's side in pixels.
    static SHOWN: RefCell<HashMap<isize, (Option<String>, i32)>> = RefCell::new(HashMap::new());
}

/// Puts `text` on the window's taskbar button; `None` clears it.
pub fn set(text: Option<&str>, window: &gpui::Window) {
    let Ok(handle) = HasWindowHandle::window_handle(window) else { return };
    let RawWindowHandle::Win32(h) = handle.as_raw() else { return };
    let hwnd = h.hwnd.get();
    let size = (16.0 * window.scale_factor()).round() as i32;
    SHOWN.with_borrow_mut(|shown| shown.insert(hwnd, (text.map(str::to_owned), size)));
    // A restarted Explorer makes new, bare buttons and says so to each window: put the picture back then.
    unsafe { SetWindowSubclass(hwnd as HWND, Some(on_message), 1, 0) };
    apply(hwnd);
}

fn button_created() -> u32 {
    static ID: OnceLock<u32> = OnceLock::new();
    *ID.get_or_init(|| unsafe { RegisterWindowMessageW(windows_sys::core::w!("TaskbarButtonCreated")) })
}

unsafe extern "system" fn on_message(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM, _: usize, _: usize) -> LRESULT {
    if message == button_created() {
        apply(hwnd as isize);
    }
    unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
}

fn apply(hwnd: isize) {
    // Cloned out: the call below talks to Explorer and can let other messages in.
    let Some((text, size)) = SHOWN.with_borrow(|shown| shown.get(&hwnd).cloned()) else { return };
    let icon = text.as_deref().map(|text| {
        let bgra = picture(text, size as usize);
        // The 1-bit mask (rows padded to 16 bits) stays zero: the colors' alpha does its job.
        let mask = vec![0u8; (size as usize).div_ceil(16) * 2 * size as usize];
        unsafe { CreateIcon(std::ptr::null_mut(), size, size, 1, 32, mask.as_ptr(), bgra.as_ptr()) }
    });
    let described = match text.as_deref().map(|t| t.parse::<u32>()) {
        Some(Ok(1)) => "1 agent needs you".to_owned(),
        Some(Ok(n)) => format!("{n} agents need you"),
        Some(Err(_)) => text.clone().unwrap_or_default(),
        None => String::new(),
    };
    let set = || -> windows::core::Result<()> {
        unsafe {
            let taskbar: ITaskbarList3 = CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)?;
            taskbar.HrInit()?;
            let window = windows::Win32::Foundation::HWND(hwnd as *mut _);
            taskbar.SetOverlayIcon(window, HICON(icon.unwrap_or(std::ptr::null_mut())), &HSTRING::from(described))
        }
    };
    if let Err(error) = set() {
        tracing::warn!("taskbar badge: {error}");
    }
    // The taskbar keeps its own copy.
    if let Some(icon) = icon.filter(|i| !i.is_null()) {
        unsafe { DestroyIcon(icon) };
    }
}

/// 5×7 digits and "+", a row per byte, the left pixel in bit 4.
const GLYPHS: [[u8; 7]; 11] = [
    [0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E],
    [0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E],
    [0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F],
    [0x1E, 0x01, 0x01, 0x0E, 0x01, 0x01, 0x1E],
    [0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02],
    [0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E],
    [0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E],
    [0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
    [0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E],
    [0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C],
    [0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00],
];
const PLUS: usize = 10;
const RED: [u8; 3] = [0xD9, 0x2D, 0x3A];

/// A `size`×`size` BGRA picture: a red disc with the count in white ("9+" from 10 up; a mod's own words that are not
/// a number leave the plain disc). Laid out on a 16×16 grid, so at 100 % each font pixel is one pixel.
fn picture(text: &str, size: usize) -> Vec<u8> {
    let glyphs: Vec<usize> = match text.parse::<u32>() {
        Ok(n) if n > 9 => vec![9, PLUS],
        Ok(n) => vec![n as usize],
        Err(_) => Vec::new(),
    };
    let width = (glyphs.len() * 6).saturating_sub(1);
    let (left, top) = ((16 - width) / 2, (16 - 7) / 2);
    let ink = |x: f32, y: f32| {
        let (x, y) = (x - left as f32, y - top as f32);
        if x < 0.0 || y < 0.0 || x >= width as f32 || y >= 7.0 {
            return false;
        }
        let (x, y) = (x as usize, y as usize);
        x % 6 < 5 && GLYPHS[glyphs[x / 6]][y] & (0x10 >> (x % 6)) != 0
    };
    const SAMPLES: usize = 4;
    let mut out = vec![0u8; size * size * 4];
    for (i, pixel) in out.chunks_exact_mut(4).enumerate() {
        let (mut covered, mut white) = (0u32, 0u32);
        for s in 0..SAMPLES * SAMPLES {
            let at = |p: usize, sample: usize| (p as f32 + (sample as f32 + 0.5) / SAMPLES as f32) * 16.0 / size as f32;
            let (x, y) = (at(i % size, s % SAMPLES), at(i / size, s / SAMPLES));
            if (x - 8.0).hypot(y - 8.0) <= 8.0 {
                covered += 1;
                white += u32::from(ink(x, y));
            }
        }
        if covered > 0 {
            let mix = |c: u8| ((u32::from(c) * (covered - white) + 255 * white) / covered) as u8;
            pixel.copy_from_slice(&[mix(RED[2]), mix(RED[1]), mix(RED[0]), (covered * 255 / (SAMPLES * SAMPLES) as u32) as u8]);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::picture;

    #[test]
    fn the_badge_shows_one_digit_or_nine_plus_on_a_red_disc() {
        for size in [16, 20, 24, 32] {
            let one = picture("1", size);
            assert_eq!(one.len(), size * size * 4);
            assert_eq!(one[3], 0, "the corner stays clear");
            assert_ne!(one, picture("9", size));
            assert_eq!(picture("10", size), picture("250", size), "every count past 9 reads 9+");
            assert_ne!(picture("9", size), picture("10", size));
            assert!(picture("new", size).chunks_exact(4).all(|p| p[3] == 0 || p[..3] == [0x3A, 0x2D, 0xD9]));
        }
    }
}
