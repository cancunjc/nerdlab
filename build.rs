//! Embeds the default mods (defaults/mods/**), the program icons
//! (defaults/icons/*) and the frame's mods (defaults/frame/**) so Herdr can
//! install them.
//!
//! Worktrees may share one target dir, and with it this script and its output.
//! So nothing here names this checkout: paths are relative to the package and
//! the generated code includes files through the compiling crate's
//! `CARGO_MANIFEST_DIR`.

use std::path::Path;

/// NERDLAB: the styles' art is most of what ships and compresses to a seventh,
/// so it goes in deflated and is inflated only when written to the app home.
const PACKED: &str = "nerds-styles/styles/";

/// The fingerprint `src/mods.rs` keeps of an installed file (FNV-1a), taken
/// here so a start doesn't inflate what it isn't going to write.
fn fingerprint(bytes: &[u8]) -> String {
    let h = bytes.iter().fold(0xcbf29ce484222325u64, |h, b| (h ^ *b as u64).wrapping_mul(0x100000001b3));
    format!("{h:016x}")
}

fn walk(dir: &Path, base: &Path, root: &Path, out: &mut Vec<String>) {
    let mut entries: Vec<_> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).collect();
    entries.sort();
    for p in entries {
        if p.is_dir() {
            walk(&p, base, root, out);
        } else {
            let path = p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
            println!("cargo:rerun-if-changed={path}");
            let rel = p.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            if rel.starts_with(PACKED) && rel.ends_with(".svg") {
                continue;
            }
            // Left behind by `nerdlab check`; the app writes its own.
            if rel.ends_with("/gpui-kit.d.ts") || rel.ends_with("/jsconfig.json") {
                continue;
            }
            out.push(format!("    ({rel:?}, include_bytes!(concat!(env!(\"CARGO_MANIFEST_DIR\"), \"/{path}\"))),"));
        }
    }
}

fn embed(base: &Path, folder: &str, name: &str, file: &str) {
    println!("cargo:rerun-if-changed={folder}");
    let mut lines = Vec::new();
    let root = base.join(folder);
    walk(&root, base, &root, &mut lines);
    let code = format!("pub const {name}: &[(&str, &[u8])] = &[\n{}\n];\n", lines.join("\n"));
    std::fs::write(Path::new(&std::env::var("OUT_DIR").unwrap()).join(file), code).unwrap();
}

/// The `.svg` under [`PACKED`] as `(path, fingerprint, deflated)`.
fn embed_packed(base: &Path) {
    fn collect(dir: &Path, out: &mut Vec<std::path::PathBuf>) {
        for p in std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()) {
            if p.is_dir() {
                collect(&p, out);
            } else if p.extension().is_some_and(|e| e == "svg") {
                out.push(p);
            }
        }
    }
    let root = base.join("defaults/mods");
    let mut files = Vec::new();
    collect(&root.join(PACKED), &mut files);
    files.sort();
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    std::fs::create_dir_all(out.join("packed")).unwrap();
    let mut lines = Vec::new();
    for (i, file) in files.iter().enumerate() {
        let rel = file.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/");
        let bytes = std::fs::read(file).unwrap();
        let mut deflated = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::best());
        std::io::Write::write_all(&mut deflated, &bytes).unwrap();
        std::fs::write(out.join(format!("packed/{i}")), deflated.finish().unwrap()).unwrap();
        lines.push(format!("    ({rel:?}, {:?}, include_bytes!(concat!(env!(\"OUT_DIR\"), \"/packed/{i}\"))),", fingerprint(&bytes)));
    }
    let code = format!("pub const PACKED_MODS: &[(&str, &str, &[u8])] = &[\n{}\n];\n", lines.join("\n"));
    std::fs::write(out.join("packed_mods.rs"), code).unwrap();
}

fn main() {
    let base = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    embed(&base, "defaults/mods", "DEFAULT_MODS", "default_mods.rs");
    embed_packed(&base);
    embed(&base, "defaults/icons", "DEFAULT_ICONS", "default_icons.rs");
    embed(&base, "defaults/frame", "FRAME_MODS", "frame_mods.rs");

    // Windows takes the window, taskbar and Start menu icon from the program file.
    #[cfg(windows)]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=assets/icons/nerdlab.ico");
        println!("cargo:rerun-if-changed=assets/icons/nerdlab-kawaii.ico");
        // Icon 1 is the app's; icon 2 is the pink one the Kawaii pets layout puts on the window (src/nerdlab/window_icon.rs).
        winresource::WindowsResource::new().set_icon("assets/icons/nerdlab.ico").set_icon_with_id("assets/icons/nerdlab-kawaii.ico", "2").compile().expect("cannot embed the icons");
    }
}
