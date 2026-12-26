use crate::config::LspConfig;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    env,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

#[derive(Clone, Deserialize, Serialize)]
pub struct ServerSpec {
    pub id: String,
    pub label: String,
    pub commands: Vec<String>,
    pub args: Vec<String>,
    pub installer: Option<String>,
    pub package: String,
    pub requirement: String,
    pub homepage: String,
}
#[derive(Clone, Serialize)]
pub struct ServerLaunch {
    pub command: String,
    pub args: Vec<String>,
}
#[derive(Serialize)]
pub struct ServerStatus {
    pub id: String,
    pub command: Option<String>,
}

pub fn specs() -> &'static Vec<ServerSpec> {
    static SPECS: OnceLock<Vec<ServerSpec>> = OnceLock::new();
    SPECS.get_or_init(|| {
        serde_json::from_str(include_str!("../../servers.json")).expect("server catalog")
    })
}
fn managed_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(env::temp_dir)
        .join("ZenIDE/language-servers")
}
fn search_roots(root: &str) -> Vec<PathBuf> {
    let workspace = Path::new(root);
    let mut roots = vec![
        managed_dir().join("node_modules/.bin"),
        managed_dir().join("bin"),
    ];
    #[cfg(windows)]
    {
        roots.extend([
            workspace.join(".venv/Scripts"),
            workspace.join("venv/Scripts"),
            workspace.join("node_modules/.bin"),
        ]);
        if let Some(appdata) = env::var_os("APPDATA") {
            roots.push(PathBuf::from(appdata).join("npm"));
        }
        if let Some(local) = env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local);
            roots.push(local.join("Microsoft/WinGet/Links"));
            for base in [
                local.join("Programs/Python"),
                dirs::config_dir().unwrap_or_default().join("Python"),
            ] {
                if let Ok(entries) = std::fs::read_dir(base) {
                    for entry in entries.flatten() {
                        roots.push(entry.path().join("Scripts"));
                    }
                }
            }
        }
        for key in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(dir) = env::var_os(key) {
                roots.push(PathBuf::from(dir).join("LLVM/bin"));
            }
        }
    }
    #[cfg(not(windows))]
    roots.extend([
        workspace.join(".venv/bin"),
        workspace.join("venv/bin"),
        workspace.join("node_modules/.bin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/opt/homebrew/bin"),
    ]);
    if let Some(home) = dirs::home_dir() {
        roots.extend([
            home.join(".cargo/bin"),
            home.join("go/bin"),
            home.join(".local/bin"),
            home.join(".dotnet/tools"),
        ]);
    }
    if let Some(paths) = env::var_os("PATH") {
        roots.extend(env::split_paths(&paths));
    }
    roots
}
pub fn locate(name: &str) -> Option<String> {
    find_program(name, &search_roots(""))
}

#[tauri::command]
pub fn open_server_guide(id: String) -> Result<(), String> {
    let spec = specs()
        .iter()
        .find(|spec| spec.id == id)
        .ok_or("Unknown server")?;
    #[cfg(windows)]
    let (program, args) = (
        "rundll32.exe",
        vec!["url.dll,FileProtocolHandler".into(), spec.homepage.clone()],
    );
    #[cfg(target_os = "macos")]
    let (program, args) = ("open", vec![spec.homepage.clone()]);
    #[cfg(not(any(windows, target_os = "macos")))]
    let (program, args) = ("xdg-open", vec![spec.homepage.clone()]);
    crate::process::command(program, &args)
        .spawn()
        .map_err(|error| error.to_string())?;
    Ok(())
}
pub use crate::program_discovery::find_program;
type Cache = HashMap<String, (Instant, Option<ServerLaunch>)>;
fn cache() -> &'static Mutex<Cache> {
    static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}
pub fn resolve(language: &str, root: &str, config: &LspConfig) -> Option<ServerLaunch> {
    let key = format!(
        "{language}|{root}|{}",
        serde_json::to_string(config).unwrap_or_default()
    );
    if let Some((when, result)) = cache().lock().unwrap().get(&key) {
        let ttl = if result.is_some() { 30 } else { 3 };
        if when.elapsed() < Duration::from_secs(ttl)
            && result
                .as_ref()
                .map(|s| Path::new(&s.command).is_file())
                .unwrap_or(true)
        {
            return result.clone();
        }
    }
    let result = resolve_uncached(language, root, config);
    let mut cache = cache().lock().unwrap();
    if cache.len() > 512 {
        cache.clear();
    }
    cache.insert(key, (Instant::now(), result.clone()));
    result
}
fn resolve_uncached(language: &str, root: &str, config: &LspConfig) -> Option<ServerLaunch> {
    let profile = crate::languages::catalog()
        .iter()
        .find(|item| item.id == language);
    let custom = config.servers.get(language);
    if profile.and_then(|item| item.server.as_ref()).is_none()
        && custom
            .map(|item| item.command.trim().is_empty())
            .unwrap_or(true)
    {
        return None;
    }
    let roots = search_roots(root);
    let find = |name: &str| {
        if !Path::new(name).is_absolute() && (name.contains('/') || name.contains('\\')) {
            find_program(&Path::new(root).join(name).to_string_lossy(), &roots)
        } else {
            find_program(name, &roots)
        }
    };
    if let Some(custom) = config
        .servers
        .get(language)
        .filter(|custom| !custom.command.trim().is_empty())
    {
        return find(custom.command.trim()).map(|command| ServerLaunch {
            command,
            args: custom.args.clone(),
        });
    }
    let id = crate::languages::catalog()
        .iter()
        .find(|l| l.id == language)?
        .server
        .as_ref()?;
    let spec = specs().iter().find(|spec| &spec.id == id)?;
    let mut candidates: Vec<&str> = Vec::new();
    let mut args = spec.args.clone();
    match id.as_str() {
        "rust" => {
            candidates.push(&config.rust_analyzer_path);
            args = config.rust_analyzer_args.clone();
        }
        "clangd" => {
            candidates.push(&config.clangd_path);
            args.extend(config.clangd_args.clone());
        }
        "python" => {
            if config.python_lsp == "pyright" {
                candidates.extend([
                    config.pyright_path.as_str(),
                    "pyright-langserver",
                    config.pylsp_path.as_str(),
                    "pylsp",
                ]);
            } else {
                candidates.extend([
                    config.pylsp_path.as_str(),
                    "pylsp",
                    config.pyright_path.as_str(),
                    "pyright-langserver",
                ]);
            }
        }
        _ => {}
    }
    candidates.extend(spec.commands.iter().map(String::as_str));
    let command = candidates
        .into_iter()
        .filter(|name| !name.trim().is_empty())
        .find_map(|name| find(name.trim()))?;
    if id == "python" && command.to_lowercase().contains("pyright") {
        args = vec!["--stdio".into()];
    }
    if let Some(custom) = custom {
        args = custom.args.clone();
    }
    Some(ServerLaunch { command, args })
}
#[tauri::command]
pub async fn resolve_language_server(
    language: String,
    root: String,
    config: LspConfig,
) -> Result<Option<ServerLaunch>, String> {
    tauri::async_runtime::spawn_blocking(move || resolve(&language, &root, &config))
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn scan_language_servers(
    root: String,
    config: LspConfig,
) -> Result<Vec<ServerStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        cache().lock().unwrap().clear();
        specs()
            .iter()
            .map(|spec| {
                let language = crate::languages::catalog()
                    .iter()
                    .find(|l| l.server.as_ref() == Some(&spec.id));
                ServerStatus {
                    id: spec.id.clone(),
                    command: language
                        .and_then(|l| resolve(&l.id, &root, &config))
                        .map(|s| s.command),
                }
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn install_language_server(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::process::ProcState>,
    id: String,
    task_id: u32,
) -> Result<u32, String> {
    let spec = specs()
        .iter()
        .find(|s| s.id == id)
        .ok_or("Unknown server")?;
    let installer = spec
        .installer
        .as_deref()
        .ok_or("Use the server installation instructions, then set its command in Settings.")?;
    let dir = managed_dir();
    std::fs::create_dir_all(dir.join("bin")).map_err(|e| e.to_string())?;
    let bin = dir.join("bin").to_string_lossy().to_string();
    let (program, mut args): (&str, Vec<String>) = match installer {
        "npm" => (
            if cfg!(windows) { "npm.cmd" } else { "npm" },
            vec![
                "install".into(),
                "--prefix".into(),
                dir.to_string_lossy().into_owned(),
                "--no-audit".into(),
                "--no-fund".into(),
            ],
        ),
        "rustup" => ("rustup", vec!["component".into(), "add".into()]),
        "go" => ("go", vec!["install".into()]),
        "cargo" => (
            "cargo",
            vec![
                "install".into(),
                "--locked".into(),
                "--root".into(),
                dir.to_string_lossy().into_owned(),
            ],
        ),
        "dotnet" => (
            "dotnet",
            vec![
                "tool".into(),
                "install".into(),
                "--tool-path".into(),
                bin.clone(),
            ],
        ),
        "winget" if cfg!(windows) => (
            "winget",
            vec![
                "install".into(),
                "--exact".into(),
                "--silent".into(),
                "--accept-source-agreements".into(),
                "--accept-package-agreements".into(),
                "--id".into(),
            ],
        ),
        _ => {
            return Err(format!(
                "Install {} using your package manager: {}",
                spec.label, spec.homepage
            ))
        }
    };
    args.extend(spec.package.split_whitespace().map(String::from));
    let program = find_program(program, &search_roots(""))
        .ok_or_else(|| format!("Required tool is missing: {program}. {}", spec.requirement))?;
    let mut environment = HashMap::new();
    if installer == "go" {
        environment.insert("GOBIN".into(), bin);
    }
    cache().lock().unwrap().clear();
    crate::process::run_process(app, state, task_id, program, args, None, Some(environment))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_server_reference_exists() {
        for language in crate::languages::catalog() {
            if let Some(id) = &language.server {
                assert!(specs().iter().any(|s| &s.id == id), "missing {id}");
            }
        }
    }
    #[test]
    fn windows_npm_wrappers_precede_shell_scripts() {
        let dir = env::temp_dir().join(format!("zenide-discovery-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("test-lsp"), "shell script").unwrap();
        std::fs::write(dir.join("test-lsp.cmd"), "@echo off").unwrap();
        #[cfg(windows)]
        assert!(find_program("test-lsp", &[dir.clone()])
            .unwrap()
            .ends_with(".cmd"));
        assert!(find_program("missing-lsp-xyz", &[dir.clone()]).is_none());
        std::fs::remove_file(dir.join("test-lsp")).unwrap();
        std::fs::remove_file(dir.join("test-lsp.cmd")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }
}

// program_discovery: kept in its original namespace.
pub(crate) mod program_discovery {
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
}
