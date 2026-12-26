use crate::{open_paths_core::display_path, storage};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct RecentProject {
    pub path: String,
    pub name: String,
    pub languages: Vec<String>,
    pub pinned: bool,
    pub last_opened: u64,
    pub exists: bool,
}
#[derive(Default, Serialize, Deserialize)]
struct Catalog {
    projects: Vec<RecentProject>,
    #[serde(default)]
    legacy_imported: bool,
    #[serde(default)]
    hidden: HashSet<String>,
}

fn with_catalog<T>(
    root: &Path,
    action: impl FnOnce(&mut Catalog) -> Result<T, String>,
) -> Result<T, String> {
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let _lock = storage::lock(&root.join("projects.lock"))?;
    let path = root.join("projects.json");
    let mut data: Catalog = match storage::read(&path) {
        Ok(data) => data,
        Err(error) if path.is_file() => {
            let backup = root.join(format!("projects-recovered-{}.json", storage::token()?));
            fs::rename(&path, backup).map_err(|e| e.to_string())?;
            eprintln!(
                "Recovered an unreadable project history without changing project files: {error}"
            );
            Catalog::default()
        }
        Err(error) => return Err(error),
    };
    let before = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    let result = action(&mut data)?;
    if !path.exists() || before != serde_json::to_vec(&data).map_err(|e| e.to_string())? {
        storage::write(&path, &data)?;
    }
    Ok(result)
}

pub fn languages(root: &Path) -> Vec<String> {
    let mut found = HashSet::new();
    for (manifest, language) in [
        ("Cargo.toml", "rust"),
        ("go.mod", "go"),
        ("pyproject.toml", "python"),
        ("requirements.txt", "python"),
        ("pom.xml", "java"),
        ("build.gradle.kts", "kotlin"),
        ("package.json", "javascript"),
        ("tsconfig.json", "typescript"),
    ] {
        if root.join(manifest).is_file() {
            found.insert(language.to_string());
        }
    }
    let mut count = 0;
    for entry in walkdir::WalkDir::new(root)
        .max_depth(3)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0
                || !matches!(
                    entry.file_name().to_str(),
                    Some(
                        "node_modules"
                            | "target"
                            | "dist"
                            | "build"
                            | "Build"
                            | ".git"
                            | ".venv"
                            | "venv"
                            | "bin"
                            | "obj"
                            | "__pycache__"
                    )
                )
        })
        .filter_map(Result::ok)
    {
        count += 1;
        if count > 600 {
            break;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        let path = display_path(entry.path());
        if path.ends_with(".csproj") {
            found.insert("csharp".into());
        }
        let language = crate::languages::detect_language(path, None);
        if !matches!(
            language.as_str(),
            "plaintext"
                | "json"
                | "toml"
                | "markdown"
                | "yaml"
                | "xml"
                | "ini"
                | "gitignore"
                | "makefile"
                | "cmake"
        ) {
            found.insert(language);
        }
    }
    let mut found: Vec<_> = found.into_iter().collect();
    found.sort();
    found
}

fn describe(root: &Path) -> RecentProject {
    RecentProject {
        path: display_path(root),
        name: root
            .file_name()
            .unwrap_or(root.as_os_str())
            .to_string_lossy()
            .into(),
        languages: languages(root),
        pinned: false,
        last_opened: 0,
        exists: true,
    }
}

pub fn remember_in(config: &Path, path: &str) -> Result<RecentProject, String> {
    let root = storage::directory(path)?;
    let mut project = describe(&root);
    project.last_opened = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    with_catalog(config, |data| {
        let key = storage::key(&project.path);
        if let Some(previous) = data.projects.iter().find(|p| storage::key(&p.path) == key) {
            project.pinned = previous.pinned;
        }
        data.projects.retain(|p| storage::key(&p.path) != key);
        data.hidden.remove(&key);
        data.projects.insert(0, project.clone());
        let mut ordinary = 0;
        data.projects.retain(|p| {
            if p.pinned {
                true
            } else {
                ordinary += 1;
                ordinary <= 200
            }
        });
        Ok(project)
    })
}
pub fn remember(path: &str) -> Result<RecentProject, String> {
    remember_in(&storage::config_dir()?, path)
}

fn list_in(config: &Path, query: &str) -> Result<Vec<RecentProject>, String> {
    with_catalog(config, |data| {
        for project in &mut data.projects {
            project.exists = Path::new(&project.path).is_dir();
        }
        let query = query.trim().to_lowercase();
        let mut projects: Vec<_> = data
            .projects
            .iter()
            .filter(|p| {
                format!("{} {} {}", p.name, p.path, p.languages.join(" "))
                    .to_lowercase()
                    .contains(&query)
            })
            .cloned()
            .collect();
        projects.sort_by(|a, b| {
            b.pinned
                .cmp(&a.pinned)
                .then_with(|| b.last_opened.cmp(&a.last_opened))
                .then_with(|| a.name.cmp(&b.name))
        });
        Ok(projects)
    })
}

fn remove_in(config: &Path, path: &str) -> Result<(), String> {
    with_catalog(config, |data| {
        let key = storage::key(path);
        data.projects.retain(|p| storage::key(&p.path) != key);
        data.hidden.insert(key);
        Ok(())
    })
}

#[tauri::command]
pub async fn launcher_projects(query: String) -> Result<Vec<RecentProject>, String> {
    tauri::async_runtime::spawn_blocking(move || list_in(&storage::config_dir()?, &query))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn launcher_remove_project(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || remove_in(&storage::config_dir()?, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn launcher_import_projects(legacy: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = storage::config_dir()?;
        if with_catalog(&config, |data| Ok(data.legacy_imported))? {
            return Ok(());
        }
        let paths: Vec<String> = legacy
            .as_deref()
            .and_then(|raw| serde_json::from_str(raw).ok())
            .unwrap_or_default();
        let projects: Vec<_> = paths
            .into_iter()
            .take(200)
            .filter_map(|path| storage::directory(&path).ok())
            .map(|path| describe(&path))
            .collect();
        with_catalog(&config, |data| {
            if !data.legacy_imported {
                for mut project in projects {
                    let key = storage::key(&project.path);
                    if !data.hidden.contains(&key)
                        && !data.projects.iter().any(|p| storage::key(&p.path) == key)
                    {
                        project.last_opened = 1;
                        data.projects.push(project);
                    }
                }
                data.legacy_imported = true;
            }
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn launcher_pin_project(path: String, pinned: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_catalog(&storage::config_dir()?, |data| {
            let project = data
                .projects
                .iter_mut()
                .find(|p| storage::key(&p.path) == storage::key(&path))
                .ok_or("Project is no longer in the list.")?;
            project.pinned = pinned;
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn launcher_discover_projects() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut roots = vec![];
        if let Some(home) = dirs::home_dir() {
            roots.extend([
                home.join("Projects"),
                home.join("Code"),
                home.join("Documents"),
            ]);
        }
        if let Some(documents) = dirs::document_dir() {
            roots.push(documents);
        }
        roots.sort();
        roots.dedup();
        let config = storage::config_dir()?;
        let known = with_catalog(&config, |data| {
            Ok(data
                .hidden
                .iter()
                .cloned()
                .chain(data.projects.iter().map(|p| storage::key(&p.path)))
                .collect::<HashSet<_>>())
        })?;
        let mut detected = vec![];
        let mut visited = 0;
        for root in roots.into_iter().filter(|r| r.is_dir()) {
            for entry in walkdir::WalkDir::new(root)
                .max_depth(2)
                .follow_links(false)
                .into_iter()
                .filter_entry(|e| {
                    e.depth() == 0
                        || !e.file_name().to_string_lossy().starts_with('.')
                            && !matches!(
                                e.file_name().to_str(),
                                Some("node_modules" | "target" | "Build" | "dist")
                            )
                })
                .filter_map(Result::ok)
            {
                visited += 1;
                if visited > 1200 {
                    break;
                }
                if !entry.file_type().is_dir() || entry.depth() == 0 {
                    continue;
                }
                let path = entry.path();
                if known.contains(&storage::key(&display_path(path))) {
                    continue;
                }
                let manifest = [
                    "Cargo.toml",
                    "CMakeLists.txt",
                    "package.json",
                    "go.mod",
                    "pyproject.toml",
                    "requirements.txt",
                    "pom.xml",
                    "build.gradle.kts",
                    ".git",
                ]
                .iter()
                .any(|m| path.join(m).exists());
                let sdk = fs::read_dir(path)
                    .ok()
                    .into_iter()
                    .flatten()
                    .flatten()
                    .take(100)
                    .any(|e| {
                        e.path()
                            .extension()
                            .map(|x| matches!(x.to_str(), Some("csproj" | "sln")))
                            .unwrap_or(false)
                    });
                if manifest || sdk {
                    detected.push(describe(path));
                }
            }
        }
        with_catalog(&config, |data| {
            for project in detected {
                let key = storage::key(&project.path);
                if !data.hidden.contains(&key)
                    && !data.projects.iter().any(|p| storage::key(&p.path) == key)
                {
                    data.projects.push(project);
                }
            }
            Ok(())
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pins_sort_first_and_corrupt_history_does_not_break_project_files() {
        let config = storage::test_dir("pins");
        let first = storage::test_dir("pinned");
        let second = storage::test_dir("ordinary");
        remember_in(&config, &display_path(&first)).unwrap();
        remember_in(&config, &display_path(&second)).unwrap();
        with_catalog(&config, |catalog| {
            catalog
                .projects
                .iter_mut()
                .find(|p| storage::key(&p.path) == storage::key(&display_path(&first)))
                .unwrap()
                .pinned = true;
            Ok(())
        })
        .unwrap();
        assert!(list_in(&config, "").unwrap()[0].pinned);
        remember_in(&config, &display_path(&first)).unwrap();
        assert!(list_in(&config, "").unwrap()[0].pinned);
        fs::write(config.join("projects.json"), "broken json").unwrap();
        assert!(list_in(&config, "").unwrap().is_empty());
        assert!(first.is_dir() && second.is_dir());
        assert!(fs::read_dir(&config).unwrap().flatten().any(|e| e
            .file_name()
            .to_string_lossy()
            .starts_with("projects-recovered-")));
        for dir in [config, first, second] {
            fs::remove_dir_all(dir).unwrap();
        }
    }
    #[test]
    fn recent_projects_survive_restart_and_removal_keeps_files() {
        let config = storage::test_dir("recent");
        let project = storage::test_dir("source");
        fs::write(project.join("main.rs"), "fn main() {}").unwrap();
        remember_in(&config, &display_path(&project)).unwrap();
        let rows = list_in(&config, "rust").unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(list_in(&config, "unmatched").unwrap().len(), 0);
        remove_in(&config, &rows[0].path).unwrap();
        assert!(list_in(&config, "").unwrap().is_empty());
        assert!(project.join("main.rs").is_file());
        fs::remove_dir_all(config).unwrap();
        fs::remove_dir_all(project).unwrap();
    }
    #[test]
    fn invalid_project_is_rejected() {
        assert!(storage::directory("zenide-nonexistent-xyz").is_err());
    }
}
