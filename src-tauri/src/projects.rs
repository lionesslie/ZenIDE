use crate::process::command;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

#[derive(Serialize, Clone)]
pub struct ProjectInfo {
    pub kind: String,
    pub name: String,
    pub path: String,
    pub venv: Option<String>,
    pub python: Option<String>,
    pub executable: Option<String>,
}

fn venv_python_in(dir: &Path) -> Option<String> {
    #[cfg(windows)]
    let candidate = dir.join("Scripts").join("python.exe");
    #[cfg(not(windows))]
    let candidate = dir.join("bin").join("python");

    if candidate.exists() {
        Some(candidate.to_string_lossy().to_string())
    } else {
        None
    }
}

fn find_venv(root: &Path) -> Option<(String, String)> {
    for name in [".venv", "venv", "env"] {
        let dir = root.join(name);
        if dir.is_dir() {
            if let Some(python) = venv_python_in(&dir) {
                return Some((dir.to_string_lossy().to_string(), python));
            }
        }
    }
    None
}

fn cargo_package_name(root: &Path) -> Option<String> {
    let raw = fs::read_to_string(root.join("Cargo.toml")).ok()?;
    let mut in_package = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_package = trimmed == "[package]";
            continue;
        }
        if in_package {
            if let Some(rest) = trimmed.strip_prefix("name") {
                if let Some(rest) = rest.trim_start().strip_prefix('=') {
                    return Some(rest.trim().trim_matches('"').trim_matches('\'').to_string());
                }
            }
        }
    }
    None
}

fn rust_executable(root: &Path) -> Option<String> {
    let name = cargo_package_name(root)?;
    #[cfg(windows)]
    let binaries = [format!("{name}.exe"), name.clone()];
    #[cfg(not(windows))]
    let binaries = [name.clone(), name.clone()];
    for profile in ["debug", "release"] {
        for binary in &binaries {
            let candidate = root.join("target").join(profile).join(binary);
            if candidate.exists() {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
    }
    None
}

#[cfg(windows)]
fn is_executable_file(path: &Path) -> bool {
    path.extension()
        .map(|ext| ext.to_string_lossy().eq_ignore_ascii_case("exe"))
        .unwrap_or(false)
}

#[cfg(not(windows))]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs::metadata(path)
        .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

fn cpp_executable(root: &Path) -> Option<String> {
    let build = root.join("build");
    if !build.is_dir() {
        return None;
    }
    let mut newest: Option<(std::time::SystemTime, String)> = None;
    let mut scanned = 0usize;
    for entry in WalkDir::new(&build)
        .max_depth(4)
        .into_iter()
        .filter_entry(|e| e.file_name() != "CMakeFiles")
        .filter_map(|entry| entry.ok())
    {
        scanned += 1;
        if scanned > 20_000 {
            break;
        }
        if !entry.file_type().is_file() || !is_executable_file(entry.path()) {
            continue;
        }
        let modified = entry
            .metadata()
            .ok()
            .and_then(|meta| meta.modified().ok())
            .unwrap_or(std::time::UNIX_EPOCH);
        let path = entry.path().to_string_lossy().to_string();
        if newest
            .as_ref()
            .map(|(time, _)| modified > *time)
            .unwrap_or(true)
        {
            newest = Some((modified, path));
        }
    }
    newest.map(|(_, path)| path)
}

fn detect_kind(root: &Path) -> String {
    for (file, kind) in [
        ("Cargo.toml", "rust"),
        ("CMakeLists.txt", "cpp"),
        ("go.mod", "go"),
        ("tsconfig.json", "typescript"),
        ("package.json", "javascript"),
        ("pyproject.toml", "python"),
        ("requirements.txt", "python"),
        ("setup.py", "python"),
        ("build.gradle.kts", "kotlin"),
        ("pom.xml", "java"),
    ] {
        if root.join(file).is_file() {
            return kind.into();
        }
    }
    let detected = crate::launcher_projects::languages(root);
    for kind in [
        "csharp",
        "python",
        "kotlin",
        "java",
        "rust",
        "cpp",
        "c",
        "typescript",
        "javascript",
        "go",
    ] {
        if detected.iter().any(|language| language == kind) {
            // Both C and C++ use the existing CMake build and debugging pipeline.
            return if kind == "c" { "cpp" } else { kind }.into();
        }
    }
    detected
        .into_iter()
        .next()
        .unwrap_or_else(|| "unknown".into())
}

fn detect_project_blocking(root: String) -> Result<ProjectInfo, String> {
    let path = crate::storage::directory(&root)?;
    let kind = detect_kind(&path);
    let venv = find_venv(&path);
    let executable = match kind.as_str() {
        "rust" => rust_executable(&path),
        "cpp" => cpp_executable(&path),
        _ => None,
    };
    Ok(ProjectInfo {
        kind,
        name: path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into(),
        path: crate::open_paths_core::display_path(&path),
        venv: venv.as_ref().map(|(dir, _)| dir.clone()),
        python: venv.map(|(_, python)| python),
        executable,
    })
}

#[tauri::command]
pub async fn detect_project(root: String) -> Result<ProjectInfo, String> {
    tauri::async_runtime::spawn_blocking(move || detect_project_blocking(root))
        .await
        .map_err(|e| e.to_string())?
}

fn venv_python_path(root: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        root.join(".venv").join("Scripts").join("python.exe")
    }
    #[cfg(not(windows))]
    {
        root.join(".venv").join("bin").join("python")
    }
}

fn spawn_venv(root: &Path, python: &str) -> Result<(), String> {
    let mut cmd = command(
        python,
        &["-m".to_string(), "venv".to_string(), ".venv".to_string()],
    );
    cmd.current_dir(root);
    let output = cmd
        .output()
        .map_err(|e| format!("Python could not be run ({python}): {e}"))?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    Ok(())
}

fn create_project_blocking(
    kind: String,
    parent: String,
    name: String,
    python_path: Option<String>,
) -> Result<String, String> {
    let path = crate::project_templates::create(&parent, name.trim(), &kind, false)?;
    if kind == "python" {
        let python = python_path.unwrap_or_else(|| "python".into());
        let _ = spawn_venv(Path::new(&path), &python);
    }
    Ok(path)
}

#[tauri::command]
pub async fn create_project(
    kind: String,
    parent: String,
    name: String,
    python_path: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        create_project_blocking(kind, parent, name, python_path)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn create_venv(root: String, python_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root_path = PathBuf::from(&root);
        if !root_path.is_dir() {
            return Err("Project folder not found.".into());
        }
        let python = if python_path.trim().is_empty() {
            "python".to_string()
        } else {
            python_path
        };
        let target = venv_python_path(&root_path);
        if !target.exists() {
            spawn_venv(&root_path, &python)?;
        }
        if target.exists() {
            Ok(target.to_string_lossy().to_string())
        } else {
            Err("Virtual environment could not be created. Check the Python path.".into())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn launcher_templates_are_detected_by_the_existing_ide() {
        let dir = crate::storage::test_dir("project-detection");
        for language in [
            "rust",
            "c",
            "cpp",
            "csharp",
            "python",
            "java",
            "javascript",
            "typescript",
            "go",
            "kotlin",
        ] {
            let path = crate::project_templates::create(
                &crate::open_paths_core::display_path(&dir),
                language,
                language,
                false,
            )
            .unwrap();
            let info = detect_project_blocking(path).unwrap();
            assert_eq!(info.kind, if language == "c" { "cpp" } else { language });
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
