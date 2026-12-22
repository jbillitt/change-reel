// Stamps the renderer with a hash of its own source, so set-up can tell a stale binary from a current one.
use std::{fs, path::Path};

fn files(dir: &Path, out: &mut Vec<String>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        // The people are read at run time.
        if path.ends_with("people") {
            continue;
        }
        if path.is_dir() {
            files(&path, out);
        } else {
            out.push(path.to_string_lossy().replace('\\', "/"));
        }
    }
}

fn main() {
    let mut names = vec!["Cargo.lock".to_string(), "Cargo.toml".to_string()];
    files(Path::new("src"), &mut names);
    files(Path::new("assets"), &mut names);
    names.sort();
    // FNV-1a over names and bytes. Carriage returns are skipped: Git may add them on checkout.
    let mut hash: u32 = 2166136261;
    for name in &names {
        for byte in name.bytes().chain(fs::read(name).unwrap()) {
            if byte != b'\r' {
                hash = (hash ^ byte as u32).wrapping_mul(16777619);
            }
        }
    }
    println!("cargo:rustc-env=REEL_SOURCE={hash:08x}");
    for path in ["src", "Cargo.lock", "Cargo.toml"] {
        println!("cargo:rerun-if-changed={path}");
    }
}
