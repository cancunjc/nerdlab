//! `herdrpromax --open <folder>`: what the Explorer's "Abrir con HerdrProMax"
//! runs (`promax/install.ps1` adds it). Makes a space in that folder in the open
//! window, starting the app first when none is open.

use std::path::PathBuf;
use std::time::{Duration, Instant};

/// The exit code when the arguments are `--open <folder>`; `None` for anything else.
pub fn run(args: &[String]) -> Option<i32> {
    if args.get(1).map(String::as_str) != Some("--open") {
        return None;
    }
    let Some(folder) = args.get(2).and_then(|arg| folder(arg)) else {
        eprintln!("herdrpromax: --open needs an existing folder");
        return Some(2);
    };
    let started = match ensure_open() {
        Ok(started) => started,
        Err(e) => {
            eprintln!("herdrpromax: {e}");
            return Some(1);
        }
    };
    // A window that just opened listens before it reaches the core.
    let deadline = Instant::now() + Duration::from_secs(if started { 30 } else { 0 });
    loop {
        let code = crate::control::client(&["do".into(), "space.new".into(), serde_json::json!({ "folder": folder }).to_string()]);
        if code == 0 || Instant::now() >= deadline {
            return Some(code);
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// Brings the window to the front, starting the app when none is open on this
/// home. True when it had to start it.
pub fn ensure_open() -> Result<bool, String> {
    if crate::control::raise_running() {
        return Ok(false);
    }
    start().map_err(|e| format!("cannot start the app: {e}"))?;
    // A first start can take a while.
    let deadline = Instant::now() + Duration::from_secs(60);
    while !crate::control::raise_running() {
        if Instant::now() > deadline {
            return Err("the app did not open".into());
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    Ok(true)
}

/// The Explorer passes `%V` quoted, so a drive root `C:\` arrives as `C:"`.
pub fn folder(arg: &str) -> Option<PathBuf> {
    let mut text = arg.trim().trim_matches('"').to_string();
    if text.ends_with(':') {
        text.push('\\');
    }
    let path = std::path::absolute(text).ok()?;
    path.is_dir().then_some(path)
}

fn start() -> std::io::Result<()> {
    let mut app = std::process::Command::new(std::env::current_exe()?);
    // Not the Explorer's folder: the window would keep it from being renamed or deleted.
    if let Some(home) = std::env::home_dir() {
        app.current_dir(home);
    }
    use std::process::Stdio;
    app.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|arg| arg.to_string()).collect()
    }

    #[test]
    fn only_open_is_taken() {
        assert_eq!(run(&args(&["exe"])), None);
        assert_eq!(run(&args(&["exe", "--help"])), None);
        assert_eq!(run(&args(&["exe", "--open"])), Some(2));
        assert_eq!(run(&args(&["exe", "--open", "no/such/folder/anywhere"])), Some(2));
    }

    #[test]
    fn folders_from_the_explorer() {
        let tmp = std::env::temp_dir();
        assert_eq!(folder(&format!("\"{}\"", tmp.display())), Some(std::path::absolute(&tmp).unwrap()));
        assert_eq!(folder(&tmp.display().to_string()), Some(std::path::absolute(&tmp).unwrap()));
        let file = tmp.join(format!("herdrpromax-open-test-{}.txt", std::process::id()));
        std::fs::write(&file, "").unwrap();
        assert_eq!(folder(&file.display().to_string()), None);
        std::fs::remove_file(file).unwrap();
        #[cfg(windows)]
        {
            let drive = &tmp.display().to_string()[..2];
            assert_eq!(folder(&format!("{drive}\"")), Some(PathBuf::from(format!("{drive}\\"))));
        }
    }
}
