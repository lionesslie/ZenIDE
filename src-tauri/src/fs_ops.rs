use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::Serialize;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use walkdir::WalkDir;

#[derive(Serialize, Clone)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Serialize, Clone)]
pub struct SearchMatch {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub preview: String,
}

fn path_string(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    let path = Path::new(&path).canonicalize().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let (program, args) = (
        "explorer.exe",
        vec![format!(
            "/select,{}",
            crate::open_paths_core::display_path(&path)
        )],
    );
    #[cfg(target_os = "macos")]
    let (program, args) = ("open", vec!["-R".into(), path_string(&path)]);
    #[cfg(not(any(windows, target_os = "macos")))]
    let (program, args) = (
        "xdg-open",
        vec![path_string(if path.is_dir() {
            &path
        } else {
            path.parent().unwrap_or(&path)
        })],
    );
    crate::process::command(program, &args)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn list_dir(path: String) -> Result<Vec<FileEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || list_dir_blocking(path))
        .await
        .map_err(|error| error.to_string())?
}

fn list_dir_blocking(path: String) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    let dir = fs::read_dir(&path).map_err(|e| format!("{path} could not be read: {e}"))?;
    for entry in dir {
        let entry = entry.map_err(|e| e.to_string())?;
        let entry_path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let is_dir = entry
            .file_type()
            .map(|file_type| file_type.is_dir())
            .unwrap_or(false);
        entries.push(FileEntry {
            name,
            path: path_string(&entry_path),
            is_dir,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_file_blocking(path))
        .await
        .map_err(|error| error.to_string())?
}

fn read_file_blocking(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(|e| format!("{path}: {e}"))?;
    if meta.len() > 10 * 1024 * 1024 {
        return Err("File exceeds 10 MB; not opened in editor.".into());
    }
    let bytes = fs::read(&path).map_err(|e| format!("{path} could not be read: {e}"))?;
    let text = String::from_utf8_lossy(&bytes).to_string();
    Ok(text.trim_start_matches('\u{feff}').to_string())
}

#[tauri::command]
pub async fn read_image(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read_image_blocking(path))
        .await
        .map_err(|error| error.to_string())?
}

fn read_image_blocking(path: String) -> Result<String, String> {
    let extension = Path::new(&path)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        _ => return Err("Unsupported image format.".into()),
    };
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 25 * 1024 * 1024 {
        return Err("Image exceeds 25 MB.".into());
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn write_file(path: String, content: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || write_file_blocking(path, content))
        .await
        .map_err(|error| error.to_string())?
}

fn write_file_blocking(path: String, content: String) -> Result<(), String> {
    if let Some(parent) = Path::new(&path).parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&path, content).map_err(|e| format!("{path} could not be written: {e}"))
}

#[tauri::command]
pub fn create_file(path: String) -> Result<(), String> {
    if let Some(parent) = Path::new(&path).parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map(|_| ())
        .map_err(|e| format!("{path} could not be created: {e}"))
}

#[tauri::command]
pub fn create_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| format!("{path} could not be created: {e}"))
}

#[tauri::command]
pub fn rename_path(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).exists() {
        return Err("An item with the same name already exists at the destination.".into());
    }
    fs::rename(&from, &to).map_err(|e| format!("Could not rename: {e}"))
}

fn copy_recursive(source: &Path, target: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(source)
        .map_err(|e| format!("{} could not be read: {e}", source.display()))?;
    if meta.file_type().is_symlink() {
        return Err(format!(
            "{} is a symbolic link and cannot be copied.",
            source.display()
        ));
    }
    if meta.is_dir() {
        fs::create_dir_all(target).map_err(|e| format!("{}: {e}", target.display()))?;
        let entries = fs::read_dir(source)
            .map_err(|e| format!("{} could not be read: {e}", source.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_recursive(&entry.path(), &target.join(entry.file_name()))?;
        }
        return Ok(());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::copy(source, target)
        .map(|_| ())
        .map_err(|e| format!("{} could not be copied: {e}", source.display()))
}

#[tauri::command]
pub fn copy_path(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).exists() {
        return Err("An item with the same name already exists at the destination.".into());
    }
    copy_recursive(Path::new(&from), Path::new(&to))
}

#[tauri::command]
pub fn delete_path(path: String) -> Result<(), String> {
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        fs::remove_dir_all(&path).map_err(|e| format!("{path} could not be deleted: {e}"))
    } else {
        fs::remove_file(&path).map_err(|e| format!("{path} could not be deleted: {e}"))
    }
}

static NEXT_STASH: AtomicU64 = AtomicU64::new(0);

fn remove_stashed_source(path: &Path) -> Result<(), String> {
    if path.is_dir() {
        fs::remove_dir_all(path).map_err(|error| error.to_string())
    } else {
        fs::remove_file(path).map_err(|error| error.to_string())
    }
}

fn relocate_path(source: &Path, target: &Path) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    if fs::rename(source, target).is_ok() {
        return Ok(());
    }
    copy_recursive(source, target)?;
    remove_stashed_source(source)
}

#[tauri::command]
pub fn stash_path(path: String) -> Result<String, String> {
    let source = Path::new(&path);
    if !source.exists() {
        return Err("The item no longer exists.".into());
    }
    let name = source
        .file_name()
        .ok_or("Invalid file name.")?
        .to_string_lossy();
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let sequence = NEXT_STASH.fetch_add(1, Ordering::Relaxed);
    let target = std::env::temp_dir()
        .join("zenide-undo")
        .join(format!("{}-{now}-{sequence}", std::process::id()))
        .join(name.as_ref());
    relocate_path(source, &target)?;
    Ok(path_string(&target))
}

#[tauri::command]
pub fn restore_stashed_path(stashed: String, original: String) -> Result<(), String> {
    let target = Path::new(&original);
    if target.exists() {
        return Err("An item already exists at the original location.".into());
    }
    relocate_path(Path::new(&stashed), target)
}

#[tauri::command]
pub fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
pub fn home_dir() -> String {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_else(|| ".".into())
}

#[cfg(test)]
mod undo_tests {
    use super::{restore_stashed_path, stash_path};
    use std::fs;

    #[test]
    fn stashed_folder_can_be_restored() {
        let root = std::env::temp_dir().join(format!("zenide-undo-test-{}", std::process::id()));
        let folder = root.join("A");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("sample.txt"), "hello").unwrap();
        let stashed = stash_path(folder.to_string_lossy().into_owned()).unwrap();
        assert!(!folder.exists());
        restore_stashed_path(stashed, folder.to_string_lossy().into_owned()).unwrap();
        assert_eq!(
            fs::read_to_string(folder.join("sample.txt")).unwrap(),
            "hello"
        );
        fs::remove_dir_all(root).unwrap();
    }
}

fn is_excluded(entry: &walkdir::DirEntry, excludes: &[String]) -> bool {
    if entry.depth() == 0 {
        return false;
    }
    let name = entry.file_name().to_string_lossy().to_string();
    entry.file_type().is_dir() && excludes.iter().any(|excluded| excluded == &name)
}

#[derive(Default)]
pub struct SearchIndexState {
    cache: Arc<Mutex<Option<SearchIndex>>>,
    generation: Arc<AtomicU64>,
}

struct SearchIndex {
    root: String,
    excludes: Vec<String>,
    generation: u64,
    files: Arc<Vec<IndexedFile>>,
}

struct IndexedFile {
    path: String,
    relative_lower: String,
}

impl SearchIndexState {
    pub fn invalidate(&self) {
        self.generation.fetch_add(1, Ordering::Relaxed);
    }
}

fn build_file_index(root: &str, excludes: &[String]) -> Vec<IndexedFile> {
    let mut files = Vec::new();
    let walker = WalkDir::new(root)
        .into_iter()
        .filter_entry(|entry| !is_excluded(entry, excludes));
    for entry in walker.filter_map(|entry| entry.ok()) {
        if !entry.file_type().is_file() {
            continue;
        }
        let relative_lower = entry
            .path()
            .strip_prefix(root)
            .unwrap_or(entry.path())
            .to_string_lossy()
            .replace('\\', "/")
            .to_lowercase();
        files.push(IndexedFile {
            path: path_string(entry.path()),
            relative_lower,
        });
    }
    files.sort_by(|a, b| a.relative_lower.cmp(&b.relative_lower));
    files
}

#[tauri::command]
pub async fn search_files(
    root: String,
    query: String,
    excludes: Vec<String>,
    limit: usize,
    state: State<'_, SearchIndexState>,
) -> Result<Vec<String>, String> {
    let cache = Arc::clone(&state.cache);
    let generation = Arc::clone(&state.generation);
    tauri::async_runtime::spawn_blocking(move || {
        search_files_blocking(root, query, excludes, limit, cache, generation)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn search_files_blocking(
    root: String,
    query: String,
    excludes: Vec<String>,
    limit: usize,
    cache: Arc<Mutex<Option<SearchIndex>>>,
    generation: Arc<AtomicU64>,
) -> Result<Vec<String>, String> {
    if !Path::new(&root).is_dir() {
        return Err("Workspace folder is unavailable.".into());
    }
    let needle = query.to_lowercase();
    let limit = limit.max(1);
    let current_generation = generation.load(Ordering::Relaxed);
    let files = {
        let guard = cache.lock().map_err(|error| error.to_string())?;
        guard
            .as_ref()
            .filter(|index| {
                index.root == root
                    && index.excludes == excludes
                    && index.generation == current_generation
            })
            .map(|index| Arc::clone(&index.files))
    };
    let files = match files {
        Some(files) => files,
        None => {
            let files = Arc::new(build_file_index(&root, &excludes));
            if generation.load(Ordering::Relaxed) == current_generation {
                let mut guard = cache.lock().map_err(|error| error.to_string())?;
                *guard = Some(SearchIndex {
                    root,
                    excludes,
                    generation: current_generation,
                    files: Arc::clone(&files),
                });
            }
            files
        }
    };
    Ok(files
        .iter()
        .filter(|file| needle.is_empty() || file.relative_lower.contains(&needle))
        .take(limit)
        .map(|file| file.path.clone())
        .collect())
}

fn is_binary_extension(ext: &str) -> bool {
    matches!(
        ext,
        "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "bmp"
            | "ico"
            | "pdf"
            | "zip"
            | "gz"
            | "tar"
            | "7z"
            | "rar"
            | "exe"
            | "dll"
            | "so"
            | "dylib"
            | "a"
            | "lib"
            | "obj"
            | "o"
            | "class"
            | "pyc"
            | "woff"
            | "woff2"
            | "ttf"
            | "otf"
            | "mp3"
            | "mp4"
            | "mov"
            | "avi"
            | "webp"
            | "icns"
            | "lock"
    )
}

#[tauri::command]
pub async fn search_in_files(
    root: String,
    query: String,
    case_sensitive: bool,
    excludes: Vec<String>,
) -> Result<Vec<SearchMatch>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        search_in_files_blocking(root, query, case_sensitive, excludes)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn search_in_files_blocking(
    root: String,
    query: String,
    case_sensitive: bool,
    excludes: Vec<String>,
) -> Result<Vec<SearchMatch>, String> {
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let needle = if case_sensitive {
        query.clone()
    } else {
        query.to_lowercase()
    };
    let mut results = Vec::new();
    let walker = WalkDir::new(&root)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|entry| !is_excluded(entry, &excludes));

    for entry in walker.filter_map(|entry| entry.ok()) {
        if results.len() >= 800 {
            break;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(_) => continue,
        };
        if meta.len() > 1_500_000 {
            continue;
        }
        let extension = entry
            .path()
            .extension()
            .map(|ext| ext.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if is_binary_extension(&extension) {
            continue;
        }
        let file = match fs::File::open(entry.path()) {
            Ok(file) => file,
            Err(_) => continue,
        };
        let reader = BufReader::new(file);
        for (index, line) in reader.lines().enumerate() {
            let Ok(line) = line else { continue };
            let haystack = if case_sensitive {
                line.clone()
            } else {
                line.to_lowercase()
            };
            if let Some(byte_index) = haystack.find(&needle) {
                let column = line
                    .get(..byte_index)
                    .map(|prefix| prefix.chars().count() + 1)
                    .unwrap_or(1);
                let preview: String = line.trim().chars().take(200).collect();
                results.push(SearchMatch {
                    path: path_string(entry.path()),
                    line: index + 1,
                    column,
                    preview,
                });
                if results.len() >= 800 {
                    break;
                }
            }
        }
    }
    Ok(results)
}
