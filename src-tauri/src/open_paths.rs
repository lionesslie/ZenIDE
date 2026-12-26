use std::{path::Path, sync::Mutex};
use tauri::{Emitter, Manager};

#[derive(Default)]
pub struct OpenPaths(pub Mutex<Vec<OpenTarget>>);

#[derive(serde::Serialize)]
pub struct OpenTarget {
    path: String,
    is_dir: bool,
}

use crate::open_paths_core::paths_from_args;

pub fn enqueue(app: &tauri::AppHandle, args: impl IntoIterator<Item = String>, cwd: &Path) {
    let paths = paths_from_args(args, cwd);
    if paths.is_empty() {
        return;
    }
    let state = app.state::<OpenPaths>();
    let mut pending = state.0.lock().unwrap();
    for path in paths {
        if !pending.iter().any(|target| target.path == path) {
            pending.push(OpenTarget {
                is_dir: Path::new(&path).is_dir(),
                path,
            });
        }
    }
    drop(pending);
    // Events only wake the frontend. The queue retains paths until it is ready.
    let _ = app.emit("open-paths", ());
}

#[tauri::command]
pub fn take_open_paths(state: tauri::State<'_, OpenPaths>) -> Vec<OpenTarget> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn launch_paths_keep_spaces_and_ignore_flags() {
        let dir = std::env::temp_dir().join(format!("zenide-open-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("hello world.rs"), "fn main() {}").unwrap();
        let paths = paths_from_args(
            vec![
                "--new-window".into(),
                "hello world.rs".into(),
                "missing.txt".into(),
            ],
            &dir,
        );
        assert_eq!(paths.len(), 1);
        assert!(paths[0].ends_with("hello world.rs"));
        std::fs::remove_file(dir.join("hello world.rs")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}

// open_paths_core: kept in its original namespace.
pub(crate) mod open_paths_core {
    use std::path::Path;

    pub fn display_path(path: &Path) -> String {
        let value = path.to_string_lossy();
        // Windows canonical paths have a verbatim prefix that Monaco and Explorer
        // should not receive as a URI or a user-facing filename.
        #[cfg(windows)]
        {
            if let Some(rest) = value.strip_prefix(r"\\?\UNC\") {
                return format!(r"\\{rest}");
            }
            if let Some(rest) = value.strip_prefix(r"\\?\") {
                return rest.into();
            }
        }
        value.into_owned()
    }

    pub fn paths_from_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
        let mut literal = false;
        args.into_iter()
            .filter_map(|arg| {
                if arg == "--" && !literal {
                    literal = true;
                    return None;
                }
                if !literal && arg.starts_with('-') {
                    return None;
                }
                let path = Path::new(&arg);
                let path = if path.is_absolute() {
                    path.to_path_buf()
                } else {
                    cwd.join(path)
                };
                path.canonicalize()
                    .ok()
                    .filter(|p| p.is_file() || p.is_dir())
                    .map(|p| display_path(&p))
            })
            .collect()
    }
}
