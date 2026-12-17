use crate::config::LspConfig;
use std::env;
use std::path::{Path, PathBuf};

fn executable(path: &Path) -> bool {
    path.is_file()
}

fn find_program(name: &str, roots: &[PathBuf]) -> Option<String> {
    let path = Path::new(name);
    if (path.is_absolute() || name.contains('/') || name.contains('\\')) && executable(path) {
        return Some(path.to_string_lossy().to_string());
    }
    let mut dirs = roots.to_vec();
    if let Some(paths) = env::var_os("PATH") {
        dirs.extend(env::split_paths(&paths));
    }
    #[cfg(windows)]
    let extensions = ["", ".exe", ".cmd", ".bat"];
    #[cfg(not(windows))]
    let extensions = [""];
    for dir in dirs {
        for extension in extensions {
            let candidate = dir.join(format!("{name}{extension}"));
            if executable(&candidate) {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }
    None
}

#[tauri::command]
pub fn discover_language_server(language: String, root: String, config: LspConfig) -> Option<String> {
    let workspace = Path::new(&root);
    let mut roots = Vec::new();
    #[cfg(windows)]
    {
        roots.push(workspace.join(".venv/Scripts"));
        roots.push(workspace.join("venv/Scripts"));
        roots.push(workspace.join("node_modules/.bin"));
        if let Some(appdata) = env::var_os("APPDATA") {
            roots.push(PathBuf::from(appdata).join("npm"));
        }
        roots.push(PathBuf::from(r"C:\Program Files\LLVM\bin"));
        roots.push(PathBuf::from(r"C:\Program Files (x86)\LLVM\bin"));
    }
    #[cfg(not(windows))]
    {
        roots.push(workspace.join(".venv/bin"));
        roots.push(workspace.join("venv/bin"));
        roots.push(workspace.join("node_modules/.bin"));
    }
    let candidates: Vec<&str> = match language.as_str() {
        "rust" => vec![config.rust_analyzer_path.as_str(), "rust-analyzer"],
        "cpp" => vec![config.clangd_path.as_str(), "clangd"],
        "python" if config.python_lsp == "pyright" => vec![
            config.pyright_path.as_str(), "pyright-langserver",
            config.pylsp_path.as_str(), "pylsp",
        ],
        "python" => vec![
            config.pylsp_path.as_str(), "pylsp",
            config.pyright_path.as_str(), "pyright-langserver",
        ],
        _ => return None,
    };
    candidates.into_iter().filter(|candidate| !candidate.trim().is_empty())
        .find_map(|candidate| find_program(candidate.trim(), &roots))
}
