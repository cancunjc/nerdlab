//! NerdLab (idea from MahzzTerm): when an agent needs you or finishes
//! while Herdr's window isn't in front, Windows tells you too. The taskbar
//! button flashes until the window comes back, and a Windows notification
//! says where (the space as its title, the terminal's full title under it)
//! with the agent's nerd at its desk on the left, as the Nerds office draws
//! it (`desk_art`). Called from `AppWindow::nerdlab_alert` (app_window.rs).

use super::desk_art::Pose;

/// The picture's size in pixels (square); Windows scales it to fit.
pub const ART_PX: u32 = 256;

/// What the notification says.
pub struct Notice {
    pub pose: Pose,
    /// The agent's name, e.g. "Claude".
    pub who: String,
    pub space: Option<String>,
    /// The tab's name, when it has one.
    pub tab: Option<String>,
    /// The terminal's title, whole.
    pub terminal: Option<String>,
    /// The picture (`desk_art::svg`), if any.
    pub art: Option<String>,
}

/// Flashes the taskbar button and shows the notification; `svg` draws the picture.
#[cfg(windows)]
pub fn alert(notice: Notice, window: &gpui::Window, svg: gpui::SvgRenderer) {
    flash(window);
    // Drawing the picture and starting PowerShell take a moment: off the window's thread.
    std::thread::spawn(move || {
        let image = notice.art.as_deref().and_then(|art| picture(art, &svg));
        toast(&xml(&notice, image.as_deref()));
    });
}

#[cfg(not(windows))]
pub fn alert(_notice: Notice, _window: &gpui::Window, _svg: gpui::SvgRenderer) {}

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

/// The picture as a PNG in the temp folder (named by its content, so each
/// desk and pose is drawn once), as a `file:///` URL for the notification.
#[cfg_attr(not(windows), allow(dead_code))]
fn picture(art: &str, svg: &gpui::SvgRenderer) -> Option<String> {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    art.hash(&mut h);
    let dir = std::env::temp_dir().join("nerdlab-toast");
    let path = dir.join(format!("{:016x}.png", h.finish()));
    if !path.exists() {
        let drawn = (|| -> anyhow::Result<()> {
            let px = gpui::DevicePixels(ART_PX as i32);
            let image = svg.render_parsed(&svg.parse_svg(art.as_bytes())?, gpui::SvgSize::ExactSize(gpui::size(px, px)))?;
            let size = image.size(0);
            let mut rgba = image.as_bytes(0).ok_or_else(|| anyhow::anyhow!("no frame"))?.to_vec();
            // GPUI hands back BGRA.
            for px in rgba.chunks_exact_mut(4) {
                px.swap(0, 2);
            }
            let png = image::RgbaImage::from_raw(size.width.0 as u32, size.height.0 as u32, rgba).ok_or_else(|| anyhow::anyhow!("bad size"))?;
            std::fs::create_dir_all(&dir)?;
            // Written aside and moved in place: a half-written file is never shown.
            let part = path.with_extension("part");
            png.save_with_format(&part, image::ImageFormat::Png)?;
            std::fs::rename(&part, &path)?;
            Ok(())
        })();
        if let Err(e) = drawn {
            tracing::warn!("nerdlab: notification picture: {e}");
            return None;
        }
    }
    let p = path.to_string_lossy().replace('\\', "/").replace(' ', "%20");
    Some(format!("file:///{}", p.trim_start_matches('/')))
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

/// The notification's XML. The space is the title, in bold; under it, what
/// happened and the terminal's whole title (the tab's name too, when it has
/// one). With a picture, it goes on the left and the text beside it.
#[cfg_attr(not(windows), allow(dead_code))]
fn xml(n: &Notice, image: Option<&str>) -> String {
    let (mark, what) = match n.pose {
        Pose::Done => ("🎉", format!("{} finished", n.who)),
        Pose::Blocked => ("✋", format!("{} needs you", n.who)),
    };
    let title = match &n.space {
        Some(space) => format!("{mark} {space}"),
        None => format!("{mark} {what}"),
    };
    let mut lines = Vec::new();
    if n.space.is_some() {
        lines.push(("base", what));
    }
    if let Some(t) = &n.terminal {
        lines.push(("body", t.clone()));
    }
    if let Some(t) = n.tab.as_ref().filter(|t| Some(*t) != n.terminal.as_ref()) {
        lines.push(("captionSubtle", format!("Tab: {t}")));
    }
    let mut x = format!("<toast><visual><binding template=\"ToastGeneric\"><text hint-maxLines=\"2\">{}</text>", esc(&title));
    match image {
        Some(src) => {
            x.push_str(&format!(
                "<group><subgroup hint-weight=\"38\"><image src=\"{}\" hint-removeMargin=\"true\"/></subgroup><subgroup hint-weight=\"62\" hint-textStacking=\"center\">",
                esc(src)
            ));
            for (style, text) in &lines {
                x.push_str(&format!("<text hint-style=\"{style}\" hint-wrap=\"true\" hint-maxLines=\"4\">{}</text>", esc(text)));
            }
            x.push_str("</subgroup></group>");
        }
        // Without a picture: the plain lines (a toast takes at most three texts).
        None => {
            for (_, text) in lines.iter().take(2) {
                x.push_str(&format!("<text>{}</text>", esc(text)));
            }
        }
    }
    x.push_str("</binding></visual></toast>");
    x
}

/// Shows a Windows notification, sent by a hidden PowerShell so the app needs
/// no WinRT bindings. Windows shows notifications only for a registered app
/// id: the script registers "NerdLab" under HKCU (no admin) on first use.
#[cfg(windows)]
fn toast(xml: &str) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // The XML travels in an environment variable: nothing to quote in the script.
    const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$app = 'NerdLab'
$key = "HKCU:\Software\Classes\AppUserModelId\$app"
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null; New-ItemProperty -Path $key -Name DisplayName -Value $app -Force | Out-Null }
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml($env:NERDLAB_TOAST_XML)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
"#;
    let spawned = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT])
        .env("NERDLAB_TOAST_XML", xml)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
    if let Err(e) = spawned {
        tracing::warn!("nerdlab: windows notification: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notice() -> Notice {
        Notice {
            pose: Pose::Done,
            who: "Claude".into(),
            space: Some("R&D".into()),
            tab: Some("fix login".into()),
            terminal: Some("✳ Fix the <login> bug".into()),
            art: None,
        }
    }

    #[test]
    fn the_space_is_the_title_and_the_terminal_is_whole() {
        let x = xml(&notice(), Some("file:///C:/t/a.png"));
        assert!(x.contains("<text hint-maxLines=\"2\">🎉 R&amp;D</text>"), "{x}");
        assert!(x.contains(">Claude finished<"), "{x}");
        assert!(x.contains(">✳ Fix the &lt;login&gt; bug<"), "{x}");
        assert!(x.contains(">Tab: fix login<"), "{x}");
        assert!(x.contains("src=\"file:///C:/t/a.png\""), "{x}");
    }

    #[test]
    fn without_a_picture_it_keeps_to_three_texts() {
        let n = Notice { pose: Pose::Blocked, ..notice() };
        let x = xml(&n, None);
        assert_eq!(x.matches("<text").count(), 3, "{x}");
        assert!(x.contains(">Claude needs you<") && !x.contains("<image"), "{x}");
        let x = xml(&Notice { space: None, ..n }, None);
        assert!(x.contains(">✋ Claude needs you<"), "{x}");
    }

    #[test]
    fn the_picture_is_drawn_to_a_png() {
        let art = crate::nerdlab::desk_art::svg("astro", Pose::Done, "#C8955E", "#D97757", "nerdlab", ART_PX).unwrap();
        let svg = gpui::SvgRenderer::new(std::sync::Arc::new(()));
        let url = picture(&art, &svg).expect("drawn");
        let path = url.trim_start_matches("file:///").replace("%20", " ");
        let png = image::open(&path).unwrap();
        assert_eq!((png.width(), png.height()), (ART_PX, ART_PX));
        if let Ok(out) = std::env::var("NERDLAB_ART_OUT") {
            for (pose, name) in [(Pose::Done, "done"), (Pose::Blocked, "blocked")] {
                for id in ["astro", "einstein", "clara"] {
                    let art = crate::nerdlab::desk_art::svg(id, pose, &crate::nerdlab::desk_art::desk_color(Some("ansi6")), "#D97757", "nerdlab", ART_PX).unwrap();
                    let url = picture(&art, &svg).unwrap();
                    std::fs::copy(url.trim_start_matches("file:///").replace("%20", " "), format!("{out}/{id}-{name}.png")).unwrap();
                }
            }
        }
    }
}
