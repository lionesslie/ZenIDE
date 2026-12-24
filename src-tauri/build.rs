use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::SystemTime;

fn newer_than(path: &Path, built_at: SystemTime) -> bool {
    if path.is_dir() {
        return std::fs::read_dir(path)
            .map(|entries| {
                entries
                    .flatten()
                    .any(|entry| newer_than(&entry.path(), built_at))
            })
            .unwrap_or(false);
    }
    path.metadata()
        .and_then(|metadata| metadata.modified())
        .map(|modified| modified > built_at)
        .unwrap_or(false)
}

fn run_npm(root: &Path, args: &[&str]) {
    let mut candidates = Vec::<PathBuf>::new();
    if let Some(path) = std::env::var_os("ZENIDE_NPM") {
        candidates.push(path.into());
    }
    candidates.push(if cfg!(windows) { "npm.cmd" } else { "npm" }.into());

    if cfg!(windows) {
        if let Some(node_home) = std::env::var_os("NODE_HOME") {
            candidates.push(PathBuf::from(node_home).join("npm.cmd"));
        }
        if let Some(program_files) = std::env::var_os("ProgramFiles") {
            candidates.push(PathBuf::from(program_files).join("nodejs/npm.cmd"));
        }
    }

    for candidate in candidates {
        match Command::new(&candidate)
            .args(args)
            .current_dir(root)
            .status()
        {
            Ok(status) if status.success() => return,
            Ok(status) => panic!("npm {} failed with {status}", args.join(" ")),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => panic!("could not run {}: {error}", candidate.display()),
        }
    }
    panic!("npm was not found. Add Node.js to PATH or set ZENIDE_NPM to the full path of npm.cmd");
}

fn main() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
    let root = std::path::Path::new(&manifest_dir).join("..");
    let frontend_dist = root.join("dist/index.html");
    println!("cargo:rerun-if-changed=../dist/index.html");
    println!("cargo:rerun-if-changed=../src");
    println!("cargo:rerun-if-changed=../index.html");
    println!("cargo:rerun-if-changed=../vite.config.ts");
    println!("cargo:rerun-if-changed=../package.json");
    println!("cargo:rerun-if-changed=../package-lock.json");
    println!("cargo:rerun-if-changed=../languages.json");
    println!("cargo:rerun-if-changed=../servers.json");
    let frontend_stale = frontend_dist
        .metadata()
        .and_then(|metadata| metadata.modified())
        .map(|built_at| {
            [
                "src",
                "index.html",
                "vite.config.ts",
                "package.json",
                "package-lock.json",
                "languages.json",
                "servers.json",
            ]
            .iter()
            .any(|source| newer_than(&root.join(source), built_at))
        })
        .unwrap_or(true);
    if frontend_stale {
        if !root.join("node_modules").exists() {
            run_npm(&root, &["ci"]);
        }
        run_npm(&root, &["run", "build"]);
    }
    tauri_build::build()
}
