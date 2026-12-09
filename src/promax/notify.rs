//! HerdrProMax (idea from MahzzTerm): when an agent needs you or finishes
//! while Herdr's window isn't in front, Windows tells you too. The taskbar
//! button flashes until the window comes back, and a Windows notification
//! shows the same title and place as Herdr's own toast (which you can't see
//! then). Called from `Workspace::alert` in window.rs (`PROMAX:`).

/// `title` and `place` are the toast's; `active` is whether the window is in front.
#[cfg(windows)]
pub fn alert(title: &str, place: Option<&str>, active: bool, window: &gpui::Window) {
    if active {
        return;
    }
    flash(window);
    toast(title, place.unwrap_or(""));
}

#[cfg(not(windows))]
pub fn alert(_title: &str, _place: Option<&str>, _active: bool, _window: &gpui::Window) {}

/// Flashes the taskbar button until the window comes to the front.
#[cfg(windows)]
fn flash(window: &gpui::Window) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{FLASHW_TIMERNOFG, FLASHW_TRAY, FLASHWINFO, FlashWindowEx};

    let Ok(handle) = HasWindowHandle::window_handle(window) else { return };
    let RawWindowHandle::Win32(h) = handle.as_raw() else { return };
    let info = FLASHWINFO {
        cbSize: std::mem::size_of::<FLASHWINFO>() as u32,
        hwnd: h.hwnd.get() as HWND,
        dwFlags: FLASHW_TRAY | FLASHW_TIMERNOFG,
        uCount: 0,
        dwTimeout: 0,
    };
    unsafe {
        FlashWindowEx(&info);
    }
}

/// A Windows notification, sent by a hidden PowerShell so the app needs no
/// WinRT bindings. Windows shows notifications only for a registered app id:
/// the script registers "HerdrProMax" under HKCU (no admin) on first use.
#[cfg(windows)]
fn toast(title: &str, body: &str) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // The text travels in environment variables: nothing to quote in the script.
    const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$app = 'HerdrProMax'
$key = "HKCU:\Software\Classes\AppUserModelId\$app"
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null; New-ItemProperty -Path $key -Name DisplayName -Value $app -Force | Out-Null }
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$e = { param($s) [Security.SecurityElement]::Escape($s) }
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$(& $e $env:PROMAX_TOAST_TITLE)</text><text>$(& $e $env:PROMAX_TOAST_BODY)</text></binding></visual></toast>")
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
"#;
    let spawned = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT])
        .env("PROMAX_TOAST_TITLE", title)
        .env("PROMAX_TOAST_BODY", body)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
    if let Err(e) = spawned {
        tracing::warn!("promax: windows notification: {e}");
    }
}
