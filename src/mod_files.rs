//! Asynchronous text files for mods. Writes reject a stale editor snapshot.
use nerdlab_shell::{HostError, HostValue};
use std::collections::{HashMap, hash_map::Entry};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{LazyLock, Mutex};

pub const LIMIT: u64 = 1024 * 1024;
static WRITES: Mutex<()> = Mutex::new(());
type ReadResult = Result<Option<String>, String>;
type PendingReads = HashMap<(Option<String>, String), Vec<async_channel::Sender<ReadResult>>>;
static READS: LazyLock<Mutex<PendingReads>> = LazyLock::new(Mutex::default);

pub fn read(path: &Path) -> ReadResult {
    let open = || {
        if !std::fs::metadata(path)?.is_file() {
            return Err(std::io::Error::other("Not a regular file"));
        }
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            // The path can be replaced with a pipe between metadata and open.
            options.custom_flags(libc::O_NONBLOCK);
        }
        let file = options.open(path)?;
        if !file.metadata()?.is_file() {
            return Err(std::io::Error::other("Not a regular file"));
        }
        Ok(file)
    };
    let file = match open() {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let mut text = String::new();
    file.take(LIMIT + 1)
        .read_to_string(&mut text)
        .map_err(|e| e.to_string())?;
    if text.len() as u64 > LIMIT {
        return Err("Text file exceeds 1 MiB".into());
    }
    Ok(Some(text))
}

pub(crate) fn write(path: &Path, text: &str, expected: Option<&str>) -> Result<(), String> {
    let _guard = WRITES.lock().map_err(|e| e.to_string())?;
    if text.len() as u64 > LIMIT {
        return Err("Text file exceeds 1 MiB".into());
    }
    if read(path)?.as_deref() != expected {
        return Err(
            "The file changed outside NerdLab. Reload before saving; your draft is still here."
                .into(),
        );
    }
    let parent = path.parent().ok_or("File needs a parent directory")?;
    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    if expected.is_none() {
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map_err(|e| e.to_string())?;
        return f.write_all(text.as_bytes()).map_err(|e| e.to_string());
    }
    // Resolve symlinks so replacing the file does not replace the link itself.
    let target = crate::persist::resolve_target(path).map_err(|e| e.to_string())?;
    let temp = target.with_file_name(format!(
        ".nerdlab-write-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let result = (|| {
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        f.set_permissions(
            std::fs::metadata(&target)
                .map_err(|e| e.to_string())?
                .permissions(),
        )
        .map_err(|e| e.to_string())?;
        f.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        if read(&target)?.as_deref() != expected {
            return Err("The file changed while saving. Reload before saving.".into());
        }
        std::fs::rename(&temp, &target).map_err(|e| e.to_string())
    })();
    let _ = std::fs::remove_file(temp);
    result
}

/// NERDLAB: how much of a file one `read_lines` call goes through, and the
/// longest line it takes (a longer one is skipped).
const CHUNK: usize = 1024 * 1024;
const LINE_LIMIT: usize = 64 * 1024 * 1024;

#[derive(Debug, PartialEq)]
pub struct Lines {
    pub text: String,
    /// Where the next call starts.
    pub next: u64,
    pub size: u64,
}

/// NERDLAB: whole lines of a growing file (a log, JSON lines) from byte `from`,
/// about 1 MiB of it at a time; with `containing`, only the lines holding one
/// of those. A `from` past the end (the file was replaced) answers `next: 0`.
/// The last line waits for its newline. None when the file is absent.
pub fn read_lines(path: &Path, from: u64, containing: &[String]) -> Result<Option<Lines>, String> {
    use std::io::{Seek, SeekFrom};
    let fail = |e: std::io::Error| e.to_string();
    let meta = match std::fs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(fail(e)),
    };
    if !meta.is_file() {
        return Err("Not a regular file".into());
    }
    let size = meta.len();
    if from > size {
        return Ok(Some(Lines { text: String::new(), next: 0, size }));
    }
    let mut file = std::fs::File::open(path).map_err(fail)?;
    file.seek(SeekFrom::Start(from)).map_err(fail)?;
    let mut bytes = Vec::new();
    let end = loop {
        let had = bytes.len();
        (&mut file).take(CHUNK as u64).read_to_end(&mut bytes).map_err(fail)?;
        if let Some(at) = bytes.iter().rposition(|b| *b == b'\n') {
            break at + 1;
        }
        if bytes.len() == had {
            break 0; // the last line isn't finished yet
        }
        if bytes.len() > LINE_LIMIT {
            // Too long to take: step over what was read of it.
            return Ok(Some(Lines { text: String::new(), next: from + bytes.len() as u64, size }));
        }
    };
    let mut text = String::new();
    for line in bytes[..end].split_inclusive(|b| *b == b'\n') {
        let line = String::from_utf8_lossy(line);
        if containing.is_empty() || containing.iter().any(|c| line.contains(c.as_str())) {
            text.push_str(&line);
        }
    }
    Ok(Some(Lines { text, next: from + end as u64, size }))
}

/// Reads off the UI thread: the text, or null when absent.
pub fn read_with(
    on: Option<String>,
    path: String,
    read: impl FnOnce(Option<&str>, &str) -> ReadResult + Send + 'static,
) -> async_channel::Receiver<ReadResult> {
    let (tx, rx) = async_channel::bounded(1);
    let key = (on, path);
    match READS.lock().unwrap().entry(key.clone()) {
        Entry::Occupied(mut entry) => entry.get_mut().push(tx),
        Entry::Vacant(entry) => {
            entry.insert(vec![tx]);
            std::thread::spawn(move || {
                let result = read(key.0.as_deref(), &key.1);
                let waiting = READS.lock().unwrap().remove(&key).unwrap_or_default();
                for tx in waiting {
                    let _ = tx.try_send(result.clone());
                }
            });
        }
    }
    rx
}

fn write_in_namespace(path: &Path, text: &str, expected: Option<&str>, distro: Option<&str>) -> Result<(), String> {
    if let Some(guest) = distro.and_then(|d| crate::wsl::guest_path(path, d)) {
        let _guard = WRITES.lock().map_err(|e| e.to_string())?;
        if text.len() as u64 > LIMIT || expected.is_some_and(|s| s.len() as u64 > LIMIT) {
            return Err("Text file exceeds 1 MiB".into());
        }
        crate::wsl::write_text(&guest, text, expected)
    } else {
        write(path, text, expected)
    }
}

pub fn write_text(
    path: String,
    text: String,
    expected: Option<String>,
) -> impl std::future::Future<Output = Result<HostValue, HostError>> + Send {
    let (tx, rx) = async_channel::bounded(1);
    std::thread::spawn(move || {
        // Guest writes must retain POSIX permissions; do not save through UNC.
        let _ = tx.send_blocking(write_in_namespace(Path::new(&path), &text, expected.as_deref(), crate::wsl::active()));
    });
    async move {
        rx.recv()
            .await
            .map_err(|e| HostError::new(e.to_string()))?
            .map_err(HostError::new)?;
        Ok(HostValue::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn guest_write_paths_preserve_linux_names_and_leave_host_files_native() {
        let host = Path::new(r"C:\Herdr\settings.json");
        let literal = Path::new(r"/home/alice/back\slash.txt");
        assert_eq!(crate::wsl::guest_path(host, "Ubuntu"), None);
        assert_eq!(crate::wsl::guest_path(literal, "Ubuntu").as_deref(), literal.to_str());
    }

    #[test]
    fn creates_updates_and_rejects_stale_text() {
        let root = crate::test_tmp().join(format!(
            "nerdlab-files-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = root.join(".brain/todo.md");
        assert_eq!(read(&path).unwrap(), None);
        write(&path, "- [ ] Task\n", None).unwrap();
        assert!(write(&path, "overwrite", None).is_err());
        write(&path, "- [x] Task\n", Some("- [ ] Task\n")).unwrap();
        assert!(write(&path, "stale", Some("- [ ] Task\n")).is_err());
        assert_eq!(read(&path).unwrap().unwrap(), "- [x] Task\n");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_to_a_fifo_is_rejected_without_waiting_for_a_writer() {
        use std::{ffi::CString, os::unix::{ffi::OsStrExt, fs::symlink}, time::Duration};
        let root = crate::test_tmp().join(format!("nerdlab-preview-fifo-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let fifo = root.join("pipe");
        let path = CString::new(fifo.as_os_str().as_bytes()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(path.as_ptr(), 0o600) }, 0);
        let link = root.join("preview");
        symlink(fifo, &link).unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || { let _ = tx.send(read(&link)); });
        let result = rx.recv_timeout(Duration::from_secs(2));
        std::fs::remove_dir_all(root).unwrap();
        assert_eq!(result.unwrap().unwrap_err(), "Not a regular file");
    }

    #[test]
    fn same_file_reads_share_outstanding_work_only_on_the_same_machine() {
        let (release, blocked) = std::sync::mpsc::channel();
        let path = "duplicate-preview-test".to_string();
        let first = read_with(None, path.clone(), move |_, _| {
            blocked.recv().unwrap();
            Ok(Some("first".into()))
        });
        let second = read_with(None, path.clone(), |_, _| Ok(Some("duplicate".into())));
        let remote = read_with(Some("remote".into()), path.clone(), |_, _| Ok(Some("remote".into())));
        release.send(()).unwrap();
        assert_eq!(first.recv_blocking().unwrap().unwrap().as_deref(), Some("first"));
        assert_eq!(second.recv_blocking().unwrap().unwrap().as_deref(), Some("first"));
        assert_eq!(remote.recv_blocking().unwrap().unwrap().as_deref(), Some("remote"));
        let again = read_with(None, path, |_, _| Ok(Some("new".into())));
        assert_eq!(again.recv_blocking().unwrap().unwrap().as_deref(), Some("new"));
    }
}

#[cfg(test)]
mod lines_tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("nerdlab-lines-{}-{name}", std::process::id()));
        let _ = std::fs::remove_file(&path);
        path
    }

    #[test]
    fn reads_whole_lines_from_where_it_left_off() {
        let path = scratch("log.jsonl");
        assert_eq!(read_lines(&path, 0, &[]).unwrap(), None);
        std::fs::write(&path, "one\ntwo\nhalf").unwrap();
        let first = read_lines(&path, 0, &[]).unwrap().unwrap();
        assert_eq!((first.text.as_str(), first.next, first.size), ("one\ntwo\n", 8, 12));
        // The unfinished line waits for its newline.
        assert_eq!(read_lines(&path, 8, &[]).unwrap().unwrap().next, 8);
        std::fs::write(&path, "one\ntwo\nhalf done\nskip\n").unwrap();
        let only = read_lines(&path, 8, &["done".into()]).unwrap().unwrap();
        assert_eq!((only.text.as_str(), only.next), ("half done\n", 23));
        // Replaced by a shorter file: start over.
        std::fs::write(&path, "new\n").unwrap();
        assert_eq!(read_lines(&path, 23, &[]).unwrap().unwrap().next, 0);
    }

    #[test]
    fn a_line_longer_than_a_chunk_comes_whole() {
        let path = scratch("big");
        let long = "x".repeat(CHUNK * 2 + 10);
        std::fs::write(&path, format!("{long}\nend\n")).unwrap();
        let first = read_lines(&path, 0, &[]).unwrap().unwrap();
        assert!(first.text.starts_with(&long) && first.next >= long.len() as u64 + 1);
    }
}
