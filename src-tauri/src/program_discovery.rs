use std::path::{Path, PathBuf};

fn executable(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(windows)]
    {
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| ["exe", "cmd", "bat", "com"].contains(&e.to_ascii_lowercase().as_str()))
            .unwrap_or(false)
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .map(|m| m.permissions().mode() & 0o111 != 0)
            .unwrap_or(false)
    }
    #[cfg(not(any(windows, unix)))]
    {
        true
    }
}

pub fn find_program(name: &str, roots: &[PathBuf]) -> Option<String> {
    let path = Path::new(name);
    if path.is_absolute() || name.contains('/') || name.contains('\\') {
        return executable(path).then(|| path.to_string_lossy().into_owned());
    }
    // On Windows the npm .cmd wrapper must precede its POSIX shell script.
    #[cfg(windows)]
    let extensions = [".exe", ".cmd", ".bat", ".com", ""];
    #[cfg(not(windows))]
    let extensions = [""];
    for dir in roots {
        for ext in extensions {
            let candidate = dir.join(format!("{name}{ext}"));
            if executable(&candidate) {
                return Some(candidate.to_string_lossy().into_owned());
            }
        }
    }
    None
}
