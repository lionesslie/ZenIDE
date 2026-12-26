use notify::{EventKind, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct EditorConfig {
    pub font_family: String,
    pub font_size: u32,
    pub tab_size: u32,
    pub vim_mode: bool,
    pub word_wrap: bool,
    pub minimap: bool,
    pub line_numbers: bool,
    pub auto_save: bool,
    pub smooth_scrolling: bool,
}

impl Default for EditorConfig {
    fn default() -> Self {
        Self {
            font_family: "JetBrains Mono".into(),
            font_size: 13,
            tab_size: 4,
            vim_mode: false,
            word_wrap: false,
            minimap: true,
            line_numbers: true,
            auto_save: false,
            smooth_scrolling: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SyntaxConfig {
    pub keyword: String,
    pub string: String,
    pub function: String,
    pub number: String,
    pub comment: String,
    pub variable: String,
}

impl Default for SyntaxConfig {
    fn default() -> Self {
        Self {
            keyword: "#FF754D".into(),
            string: "#91CF58".into(),
            function: "#5FB3F5".into(),
            number: "#EAB95A".into(),
            comment: "#858585".into(),
            variable: "#E2E2E2".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ThemeConfig {
    pub name: String,
    pub appearance: String,
    pub background: String,
    pub panel: String,
    pub surface: String,
    pub toolbar: String,
    pub terminal: String,
    pub status_bar: String,
    pub hover: String,
    pub active_selection: String,
    pub text_selection: String,
    pub muted: String,
    pub success: String,
    pub warning: String,
    pub logo_background: String,
    pub border: String,
    pub text: String,
    pub accent: String,
    pub editor_background: String,
    pub syntax: SyntaxConfig,
}

impl Default for ThemeConfig {
    fn default() -> Self {
        Self {
            name: "ZenIDE Carbon Studio".into(),
            appearance: "dark".into(),
            background: "#101010".into(),
            panel: "#171717".into(),
            surface: "#202020".into(),
            toolbar: "#121212".into(),
            terminal: "#1B1B1B".into(),
            status_bar: "#171717".into(),
            hover: "#292929".into(),
            active_selection: "#352819".into(),
            text_selection: "#F59E3938".into(),
            muted: "#A0A0A0".into(),
            success: "#77C94F".into(),
            warning: "#E9A13C".into(),
            logo_background: "#292015".into(),
            border: "#303030".into(),
            text: "#E2E2E2".into(),
            accent: "#FF9D28".into(),
            editor_background: "#101010".into(),
            syntax: SyntaxConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UiConfig {
    pub sidebar_width: u32,
    pub bottom_panel_height: u32,
    pub right_panel_width: u32,
    pub show_right_panel: bool,
    pub animations_enabled: bool,
    pub show_diagnostics: bool,
    pub font_weight: u32,
}

impl Default for UiConfig {
    fn default() -> Self {
        Self {
            sidebar_width: 270,
            bottom_panel_height: 240,
            right_panel_width: 300,
            show_right_panel: false,
            animations_enabled: true,
            show_diagnostics: true,
            font_weight: 450,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct TerminalConfig {
    pub shell: String,
    pub font_family: String,
    pub font_size: u32,
    pub scrollback: u32,
}

impl Default for TerminalConfig {
    fn default() -> Self {
        Self {
            shell: String::new(),
            font_family: "JetBrains Mono".into(),
            font_size: 12,
            scrollback: 5000,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct LspConfig {
    pub servers: HashMap<String, CustomServer>,
    pub rust_analyzer_path: String,
    pub rust_analyzer_args: Vec<String>,
    pub clangd_path: String,
    pub clangd_args: Vec<String>,
    pub python_lsp: String,
    pub pylsp_path: String,
    pub pyright_path: String,
    pub python_path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct CustomServer {
    pub command: String,
    pub args: Vec<String>,
}

impl Default for LspConfig {
    fn default() -> Self {
        Self {
            servers: HashMap::new(),
            rust_analyzer_path: String::new(),
            rust_analyzer_args: Vec::new(),
            clangd_path: String::new(),
            clangd_args: Vec::new(),
            python_lsp: "pylsp".into(),
            pylsp_path: String::new(),
            pyright_path: String::new(),
            python_path: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct BuildConfig {
    pub cargo_extra_args: Vec<String>,
    pub cmake_extra_args: Vec<String>,
    pub python_extra_args: Vec<String>,
    pub cmake_build_dir: String,
}

impl Default for BuildConfig {
    fn default() -> Self {
        Self {
            cargo_extra_args: Vec::new(),
            cmake_extra_args: Vec::new(),
            python_extra_args: Vec::new(),
            cmake_build_dir: "build".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct DebugConfig {
    pub lldb_dap_path: String,
    pub debugpy_path: String,
    pub rust_program: String,
    pub cpp_program: String,
}

impl Default for DebugConfig {
    fn default() -> Self {
        Self {
            lldb_dap_path: String::new(),
            debugpy_path: String::new(),
            rust_program: String::new(),
            cpp_program: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ExplorerConfig {
    pub exclude: Vec<String>,
    pub font_size: u32,
}

impl Default for ExplorerConfig {
    fn default() -> Self {
        Self {
            font_size: 14,
            exclude: vec![
                ".git".into(),
                "node_modules".into(),
                "target".into(),
                "build".into(),
                ".venv".into(),
                "venv".into(),
                "__pycache__".into(),
                ".idea".into(),
                ".DS_Store".into(),
            ],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ZenConfig {
    pub editor: EditorConfig,
    pub theme: ThemeConfig,
    pub ui: UiConfig,
    pub terminal: TerminalConfig,
    pub lsp: LspConfig,
    pub build: BuildConfig,
    pub debug: DebugConfig,
    pub explorer: ExplorerConfig,
    pub keybindings: HashMap<String, String>,
}

impl Default for ZenConfig {
    fn default() -> Self {
        Self {
            editor: EditorConfig::default(),
            theme: ThemeConfig::default(),
            ui: UiConfig::default(),
            terminal: TerminalConfig::default(),
            lsp: LspConfig::default(),
            build: BuildConfig::default(),
            debug: DebugConfig::default(),
            explorer: ExplorerConfig::default(),
            keybindings: default_keybindings(),
        }
    }
}

fn default_keybindings() -> HashMap<String, String> {
    let mut map = HashMap::new();
    map.insert("open_folder".into(), "Ctrl+O".into());
    map.insert("save".into(), "Ctrl+S".into());
    map.insert("save_all".into(), "Ctrl+Shift+S".into());
    map.insert("close_tab".into(), "Ctrl+W".into());
    map.insert("quick_open".into(), "Ctrl+P".into());
    map.insert("search".into(), "Ctrl+Shift+F".into());
    map.insert("search_replace".into(), "Ctrl+Shift+H".into());
    map.insert("git".into(), "Ctrl+Shift+G".into());
    map.insert("problems".into(), "Ctrl+Shift+M".into());
    map.insert("toggle_terminal".into(), "Ctrl+`".into());
    map.insert("build".into(), "Ctrl+Shift+B".into());
    map.insert("run".into(), "Ctrl+F5".into());
    map.insert("debug".into(), "F5".into());
    map.insert("format".into(), "Shift+Alt+F".into());
    map.insert("settings".into(), "Ctrl+,".into());
    map.insert("new_project".into(), "Ctrl+Shift+N".into());
    map.insert("reload_config".into(), "Ctrl+Alt+R".into());
    map.insert("command_palette".into(), "Ctrl+Shift+P".into());
    map.insert("go_to_line".into(), "Ctrl+G".into());
    map.insert("go_to_symbol".into(), "Ctrl+Shift+O".into());
    map.insert("zoom_in".into(), "Ctrl+=".into());
    map.insert("zoom_out".into(), "Ctrl+-".into());
    map.insert("zoom_reset".into(), "Ctrl+0".into());
    map.insert("toggle_sidebar".into(), "Ctrl+B".into());
    map.insert("zen_mode".into(), "Ctrl+Alt+Z".into());
    map
}

impl ZenConfig {
    pub fn normalize(&mut self) {
        if self.theme.terminal.eq_ignore_ascii_case("#0A0A0A") {
            self.theme.terminal = "#1B1B1B".into();
        }
        // Upgrade the original default palette while preserving user-customized themes.
        if self.theme.background.eq_ignore_ascii_case("#050505")
            && self.theme.panel.eq_ignore_ascii_case("#101010")
            && self.theme.border.eq_ignore_ascii_case("#2a2a2a")
            && self.theme.text.eq_ignore_ascii_case("#f2f2f2")
            && self.theme.accent.eq_ignore_ascii_case("#f5f5f5")
            && self.theme.editor_background.eq_ignore_ascii_case("#0a0a0a")
        {
            self.theme = ThemeConfig::default();
            if self.editor.font_size == 14 {
                self.editor.font_size = 13;
            }
            if self.terminal.font_size == 13 {
                self.terminal.font_size = 12;
            }
        }
        let defaults = default_keybindings();
        for (key, value) in defaults {
            self.keybindings.entry(key).or_insert(value);
        }
        self.editor.font_size = self.editor.font_size.clamp(8, 40);
        self.editor.tab_size = self.editor.tab_size.clamp(1, 12);
        self.terminal.font_size = self.terminal.font_size.clamp(8, 32);
        self.terminal.scrollback = self.terminal.scrollback.clamp(500, 100_000);
        self.ui.sidebar_width = self.ui.sidebar_width.clamp(180, 600);
        self.ui.bottom_panel_height = self.ui.bottom_panel_height.clamp(120, 800);
        self.ui.right_panel_width = self.ui.right_panel_width.clamp(200, 700);
        if self.ui.font_weight == 400 {
            self.ui.font_weight = 450;
        }
        self.ui.font_weight = self.ui.font_weight.clamp(300, 800);
        self.explorer.font_size = self.explorer.font_size.clamp(10, 24);
        if self.build.cmake_build_dir.trim().is_empty() {
            self.build.cmake_build_dir = "build".into();
        }
        if self.lsp.python_lsp != "pyright" {
            self.lsp.python_lsp = "pylsp".into();
        }
    }
}

#[cfg(test)]
mod language_config_tests {
    use super::*;
    #[test]
    fn legacy_config_remains_compatible_and_presence_is_fixed() {
        let mut config: ZenConfig = toml::from_str("[discord]\nenabled = false\nshow_file = false\n[lsp]\nclangd_path = 'C:\\Tools\\clangd.exe'\n").unwrap();
        config.normalize();
        assert!(!toml::to_string(&config).unwrap().contains("[discord]"));
        assert!(config.lsp.servers.is_empty());
        assert_eq!(config.lsp.clangd_path, r"C:\Tools\clangd.exe");
    }
    #[test]
    fn custom_arguments_round_trip_without_splitting_paths() {
        let mut config = ZenConfig::default();
        config.lsp.servers.insert(
            "java".into(),
            CustomServer {
                command: "java".into(),
                args: vec![
                    "-jar".into(),
                    r"C:\Program Files\Server\launcher.jar".into(),
                ],
            },
        );
        let serialized = toml::to_string(&config).unwrap();
        let parsed: ZenConfig = toml::from_str(&serialized).unwrap();
        assert_eq!(
            parsed.lsp.servers["java"].args[1],
            r"C:\Program Files\Server\launcher.jar"
        );
    }
}

pub struct ConfigState {
    pub path: PathBuf,
    pub config: Mutex<ZenConfig>,
    pub watcher: Mutex<Option<notify::RecommendedWatcher>>,
}

fn read_config(path: &PathBuf) -> Result<ZenConfig, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("Config could not be read: {e}"))?;
    let mut config: ZenConfig =
        toml::from_str(&raw).map_err(|e| format!("Config could not be parsed: {e}"))?;
    config.normalize();
    Ok(config)
}

fn write_config(path: &PathBuf, config: &ZenConfig) -> Result<(), String> {
    let body = toml::to_string_pretty(config)
        .map_err(|e| format!("Config could not be serialized: {e}"))?;
    let header = "# ZenIDE configuration\n\
                  # This file is watched by the IDE; settings apply without restart when saved.\n\
                  # Colors, font, vim mode, keybindings, LSP paths and terminal are managed here.\n\n";
    fs::write(path, format!("{header}{body}"))
        .map_err(|e| format!("Config could not be written: {e}"))
}

pub fn init(app: &AppHandle) -> Result<(), String> {
    let dir = crate::storage::config_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("Config folder could not be created: {e}"))?;
    let path = dir.join("zenide.config.toml");

    let mut config = if path.exists() {
        match read_config(&path) {
            Ok(config) => config,
            Err(err) => {
                eprintln!("{err}");
                ZenConfig::default()
            }
        }
    } else {
        let config = ZenConfig::default();
        write_config(&path, &config)?;
        config
    };
    config.normalize();

    app.manage(ConfigState {
        path: path.clone(),
        config: Mutex::new(config),
        watcher: Mutex::new(None),
    });

    let handle = app.clone();
    let watched_path = path.clone();
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else { return };
        if !matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_)) {
            return;
        }
        let relevant = event.paths.iter().any(|p| {
            p == &watched_path
                || p.file_name()
                    .map(|n| n == "zenide.config.toml")
                    .unwrap_or(false)
        });
        if !relevant {
            return;
        }
        let state = handle.state::<ConfigState>();
        if let Ok(config) = read_config(&watched_path) {
            if let Ok(mut current) = state.config.lock() {
                *current = config.clone();
            }
            let _ = handle.emit("config-changed", config);
        }
    })
    .map_err(|e| format!("Config watcher could not be created: {e}"))?;

    watcher
        .watch(&dir, RecursiveMode::NonRecursive)
        .map_err(|e| format!("Config izlenemedi: {e}"))?;

    let state = app.state::<ConfigState>();
    *state.watcher.lock().unwrap() = Some(watcher);
    Ok(())
}

#[tauri::command]
pub fn get_config(state: tauri::State<'_, ConfigState>) -> ZenConfig {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
pub fn get_config_path(state: tauri::State<'_, ConfigState>) -> String {
    state.path.to_string_lossy().to_string()
}

#[tauri::command]
pub fn save_config(
    app: AppHandle,
    state: tauri::State<'_, ConfigState>,
    config: ZenConfig,
) -> Result<(), String> {
    let mut config = config;
    config.normalize();
    write_config(&state.path, &config)?;
    *state.config.lock().unwrap() = config.clone();
    let _ = app.emit("config-changed", config);
    Ok(())
}

#[tauri::command]
pub fn reload_config(
    app: AppHandle,
    state: tauri::State<'_, ConfigState>,
) -> Result<ZenConfig, String> {
    let config = read_config(&state.path)?;
    *state.config.lock().unwrap() = config.clone();
    let _ = app.emit("config-changed", config.clone());
    Ok(config)
}

// storage: kept in its original namespace.
pub(crate) mod storage {
    use serde::{de::DeserializeOwned, Serialize};
    use std::{
        fs::{self, File, OpenOptions},
        io::Write,
        path::{Path, PathBuf},
    };

    pub fn config_dir() -> Result<PathBuf, String> {
        let root = match dev_profile() {
            Some(root) => root,
            None => dirs::config_dir()
                .ok_or("Application configuration directory is unavailable.")?
                .join("com.zenide.ide"),
        };
        fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        Ok(root)
    }

    pub fn dev_profile() -> Option<PathBuf> {
        #[cfg(debug_assertions)]
        {
            std::env::var_os("ZENIDE_DEV_PROFILE")
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
        }
        #[cfg(not(debug_assertions))]
        {
            None
        }
    }

    pub fn token() -> Result<String, String> {
        let mut bytes = [0u8; 32];
        getrandom::getrandom(&mut bytes).map_err(|e| e.to_string())?;
        Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
    }

    pub fn lock(path: &Path) -> Result<File, String> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)
            .map_err(|e| e.to_string())?;
        file.lock().map_err(|e| e.to_string())?;
        Ok(file)
    }

    // Shared by every IDE process; an installer takes this lock exclusively.
    pub fn runtime_guard(exclusive: bool) -> Result<File, String> {
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(config_dir()?.join("runtime.lock"))
            .map_err(|e| e.to_string())?;
        let result = if exclusive {
            file.try_lock()
        } else {
            file.try_lock_shared()
        };
        result.map_err(|_| {
            if exclusive {
            "Close all project windows before installing an update."
        } else {
            "ZenIDE is installing an update. Open the project again after installation finishes."
        }
        .to_string()
        })?;
        Ok(file)
    }

    pub fn read<T: DeserializeOwned + Default>(path: &Path) -> Result<T, String> {
        match fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| format!("Cannot read {}: {e}", path.display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(T::default()),
            Err(e) => Err(e.to_string()),
        }
    }

    pub fn write<T: Serialize>(path: &Path, data: &T) -> Result<(), String> {
        let parent = path.parent().ok_or("Invalid settings path")?;
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let tmp = parent.join(format!(".zenide-{}.tmp", token()?));
        let result = (|| {
            let mut file = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&tmp)
                .map_err(|e| e.to_string())?;
            let bytes = serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|e| e.to_string())?;
            drop(file);
            fs::rename(&tmp, path).map_err(|e| e.to_string())
        })();
        if result.is_err() {
            let _ = fs::remove_file(tmp);
        }
        result
    }

    pub fn directory(path: &str) -> Result<PathBuf, String> {
        let path =
            fs::canonicalize(path).map_err(|e| format!("Project directory is unavailable: {e}"))?;
        if !path.is_dir() {
            return Err("Select a project directory, not a file.".into());
        }
        fs::read_dir(&path).map_err(|e| format!("Project directory cannot be read: {e}"))?;
        Ok(path)
    }

    pub fn key(path: &str) -> String {
        let normalized = path.replace('\\', "/");
        if cfg!(windows) {
            normalized.to_lowercase()
        } else {
            normalized
        }
    }

    /// Only for fresh operation-owned staging directories and native test fixtures.
    pub fn remove_owned_dir(path: &Path) -> Result<(), String> {
        if !path.exists() {
            return Ok(());
        }
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Invalid staging directory")?;
        if !(name.starts_with(".zenide-create-")
            || name.starts_with(".zenide-clone-")
            || cfg!(test) && name.starts_with("zenide-"))
        {
            return Err("Refusing to clean a directory not owned by the operation.".into());
        }
        let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
        if metadata.file_type().is_symlink() || !metadata.is_dir() {
            return Err("Refusing to follow a replaced staging directory.".into());
        }
        let parent = path
            .parent()
            .ok_or("Invalid staging parent")?
            .canonicalize()
            .map_err(|e| e.to_string())?;
        let root = path.canonicalize().map_err(|e| e.to_string())?;
        if root.parent() != Some(parent.as_path()) {
            return Err("Staging directory escaped its parent.".into());
        }
        #[cfg(windows)]
        for entry in walkdir::WalkDir::new(&root).follow_links(false) {
            let entry = entry.map_err(|e| e.to_string())?;
            if entry.file_type().is_file() {
                let mut permissions = entry.metadata().map_err(|e| e.to_string())?.permissions();
                if permissions.readonly() {
                    permissions.set_readonly(false);
                    fs::set_permissions(entry.path(), permissions).map_err(|e| e.to_string())?;
                }
            }
        }
        fs::remove_dir_all(root).map_err(|e| e.to_string())
    }

    #[cfg(test)]
    pub fn test_dir(label: &str) -> PathBuf {
        // Packaged Windows runners can redirect TEMP to a path already near MAX_PATH.
        let root = std::env::var_os("ZENIDE_TEST_ROOT")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        fs::create_dir_all(&root).unwrap();
        let path = root.join(format!("zenide-{label}-{}", &token().unwrap()[..16]));
        fs::create_dir(&path).unwrap();
        path
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn owned_cleanup_handles_readonly_files_and_rejects_project_directories() {
            let root = test_dir("cleanup");
            let project = root.join("user-project");
            fs::create_dir(&project).unwrap();
            let file = project.join("keep.txt");
            fs::write(&file, "original").unwrap();
            assert!(remove_owned_dir(&project).is_err());
            assert_eq!(fs::read_to_string(&file).unwrap(), "original");
            #[cfg(windows)]
            {
                let mut permissions = fs::metadata(&file).unwrap().permissions();
                permissions.set_readonly(true);
                fs::set_permissions(&file, permissions).unwrap();
            }
            remove_owned_dir(&root).unwrap();
            assert!(!root.exists());
        }
    }
}
