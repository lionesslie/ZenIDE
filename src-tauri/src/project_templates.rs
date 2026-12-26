use crate::{open_paths_core::display_path, storage, tool_discovery::locate};
use serde::Serialize;
use std::{
    fs,
    path::Path,
    process::Stdio,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};

#[derive(Serialize)]
pub struct Template {
    pub id: String,
    pub name: String,
    pub description: String,
    pub extension: Option<String>,
}
#[derive(Serialize)]
pub struct Tool {
    pub name: String,
    pub path: Option<String>,
    pub action: String,
    pub url: String,
}
fn tool(name: &str, commands: &[&str], action: &str, url: &str) -> Tool {
    Tool {
        name: name.into(),
        path: commands.iter().find_map(|cmd| locate(cmd)),
        action: action.into(),
        url: url.into(),
    }
}
pub fn tools(id: &str) -> Vec<Tool> {
    match id {
        "rust" => vec![tool(
            "Rust / Cargo",
            &["cargo"],
            "Install the Rust toolchain.",
            "https://rustup.rs",
        )],
        "c" | "cpp" => vec![
            tool(
                "CMake",
                &["cmake"],
                "Install CMake.",
                "https://cmake.org/download/",
            ),
            tool(
                "C/C++ compiler",
                &["clang", "gcc", "cl"],
                "Install LLVM, GCC or Visual Studio C++ Build Tools.",
                "https://clang.llvm.org/get_started.html",
            ),
        ],
        "csharp" | "fsharp" => vec![tool(
            ".NET SDK",
            &["dotnet"],
            "Install the .NET SDK.",
            "https://dotnet.microsoft.com/download",
        )],
        "python" => vec![tool(
            "Python",
            &["python3", "python", "py"],
            "Install Python.",
            "https://www.python.org/downloads/",
        )],
        "java" => vec![tool(
            "Java compiler",
            &["javac"],
            "Install a JDK.",
            "https://adoptium.net/",
        )],
        "javascript" | "typescript" => vec![tool(
            "Node.js",
            &["node"],
            "Install Node.js with npm.",
            "https://nodejs.org/en/download/",
        )],
        "go" => vec![tool(
            "Go",
            &["go"],
            "Install the Go toolchain.",
            "https://go.dev/dl/",
        )],
        "kotlin" => vec![
            tool(
                "Kotlin compiler",
                &["kotlinc"],
                "Install the Kotlin command-line compiler.",
                "https://kotlinlang.org/docs/command-line.html",
            ),
            tool("Java", &["java"], "Install a JDK.", "https://adoptium.net/"),
        ],
        "lua" => vec![tool(
            "Lua",
            &["lua", "luajit"],
            "Install Lua.",
            "https://www.lua.org/download.html",
        )],
        "ruby" => vec![tool(
            "Ruby",
            &["ruby"],
            "Install Ruby.",
            "https://www.ruby-lang.org/en/downloads/",
        )],
        "php" => vec![tool(
            "PHP",
            &["php"],
            "Install PHP.",
            "https://www.php.net/downloads.php",
        )],
        "swift" => vec![tool(
            "Swift",
            &["swift"],
            "Install Swift.",
            "https://www.swift.org/install/",
        )],
        "dart" => vec![tool(
            "Dart",
            &["dart"],
            "Install the Dart SDK.",
            "https://dart.dev/get-dart",
        )],
        _ => vec![],
    }
}
#[tauri::command]
pub async fn project_templates() -> Result<Vec<Template>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut result = vec![Template {
            id: "empty".into(),
            name: "Empty Project".into(),
            description: "An empty workspace, ready for any language.".into(),
            extension: None,
        }];
        let primary = [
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
        ];
        for id in primary.into_iter().chain(
            crate::languages::catalog()
                .iter()
                .filter(|l| !primary.contains(&l.id.as_str()) && l.id != "plaintext")
                .map(|l| l.id.as_str()),
        ) {
            if let Some(language) = crate::languages::catalog().iter().find(|l| l.id == id) {
                result.push(Template {
                    id: id.into(),
                    name: language.label.clone(),
                    description: if primary.contains(&id) {
                        format!("A minimal {} application.", language.label)
                    } else {
                        format!("A blank {} source workspace.", language.label)
                    },
                    extension: language.extensions.first().cloned(),
                });
            }
        }
        result
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn project_tools(language: String) -> Result<Vec<Tool>, String> {
    tauri::async_runtime::spawn_blocking(move || tools(&language))
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn open_tool_guide(language: String, index: usize) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let tools = tools(&language);
        let item = tools.get(index).ok_or("Unknown development tool")?;
        crate::updates::open_https(&item.url)
    })
    .await
    .map_err(|e| e.to_string())?
}
pub fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name != name.trim()
        || name.len() > 120
        || name.ends_with('.')
        || name
            .chars()
            .any(|c| c.is_control() || "/\\:*?\"<>|".contains(c))
        || matches!(name, "." | "..")
    {
        return Err("Use a project name without path separators, reserved characters, or trailing spaces/dots.".into());
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if [
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ]
    .contains(&stem.as_str())
    {
        return Err("This project name is reserved by Windows.".into());
    }
    Ok(())
}
fn ident(name: &str) -> String {
    let mut value: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    if value.starts_with(|c: char| c.is_ascii_digit()) || value.trim_matches('_').is_empty() {
        value = format!("project_{value}");
    }
    value
}
fn write(root: &Path, path: &str, content: impl AsRef<[u8]>) -> Result<(), String> {
    let path = root.join(path);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(path, content).map_err(|e| e.to_string())
}
fn dotnet_target() -> String {
    if let Some(dotnet) = locate("dotnet") {
        let mut cmd = crate::process::command(&dotnet, &["--list-sdks".into()]);
        cmd.stdout(Stdio::piped())
            .stderr(Stdio::null())
            .stdin(Stdio::null());
        if let Ok(mut child) = cmd.spawn() {
            let started = Instant::now();
            loop {
                if matches!(child.try_wait(), Ok(Some(_))) {
                    if let Ok(output) = child.wait_with_output() {
                        let text = String::from_utf8_lossy(&output.stdout);
                        if let Some(major) = text
                            .lines()
                            .filter_map(|line| line.split('.').next()?.parse::<u32>().ok())
                            .filter(|n| *n >= 6 && *n < 100)
                            .max()
                        {
                            return format!("net{major}.0");
                        }
                    }
                    break;
                }
                if started.elapsed() >= Duration::from_secs(3) {
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
                thread::sleep(Duration::from_millis(20));
            }
        }
    }
    "net8.0".into()
}

fn scaffold(root: &Path, id: &str, name: &str) -> Result<(), String> {
    let name = ident(name);
    match id {
        "empty" => {}
        "rust" => {
            write(
                root,
                "Cargo.toml",
                format!("[package]\nname = \"{name}\"\nversion = \"0.1.0\"\nedition = \"2021\"\n"),
            )?;
            write(
                root,
                "src/main.rs",
                "fn main() {\n    println!(\"Hello, ZenIDE!\");\n}\n",
            )?;
            write(root, ".gitignore", "/target/\n")?;
        }
        "c" | "cpp" => {
            let (language, ext, standard) = if id == "c" {
                (
                    "C",
                    "c",
                    "set(CMAKE_C_STANDARD 11)\nset(CMAKE_C_STANDARD_REQUIRED ON)",
                )
            } else {
                (
                    "CXX",
                    "cpp",
                    "set(CMAKE_CXX_STANDARD 17)\nset(CMAKE_CXX_STANDARD_REQUIRED ON)",
                )
            };
            write(root,"CMakeLists.txt",format!("cmake_minimum_required(VERSION 3.16)\nproject({name} LANGUAGES {language})\n{standard}\nset(CMAKE_EXPORT_COMPILE_COMMANDS ON)\nset(CMAKE_RUNTIME_OUTPUT_DIRECTORY ${{CMAKE_BINARY_DIR}}/bin)\nadd_executable({name} src/main.{ext})\n"))?;
            write(
                root,
                &format!("src/main.{ext}"),
                if id == "c" {
                    "#include <stdio.h>\n\nint main(void) {\n    puts(\"Hello, ZenIDE!\");\n    return 0;\n}\n"
                } else {
                    "#include <iostream>\n\nint main() {\n    std::cout << \"Hello, ZenIDE!\" << std::endl;\n    return 0;\n}\n"
                },
            )?;
            write(root, ".gitignore", "/build/\n")?;
        }
        "csharp" => {
            let target = dotnet_target();
            write(root,&format!("{name}.csproj"),format!("<Project Sdk=\"Microsoft.NET.Sdk\">\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n    <TargetFramework>{target}</TargetFramework>\n    <ImplicitUsings>enable</ImplicitUsings>\n    <Nullable>enable</Nullable>\n  </PropertyGroup>\n</Project>\n"))?;
            write(
                root,
                "Program.cs",
                "Console.WriteLine(\"Hello, ZenIDE!\");\n",
            )?;
            write(root, ".gitignore", "bin/\nobj/\n")?;
        }
        "python" => {
            write(root,"main.py","def main():\n    print(\"Hello, ZenIDE!\")\n\n\nif __name__ == \"__main__\":\n    main()\n")?;
            write(root, "requirements.txt", "")?;
            write(root, ".gitignore", ".venv/\n__pycache__/\n*.pyc\n")?;
        }
        "java" => {
            write(root,"src/Main.java","public class Main {\n    public static void main(String[] args) {\n        System.out.println(\"Hello, ZenIDE!\");\n    }\n}\n")?;
            write(root, ".gitignore", "*.class\n/build/\n")?;
            write(
                root,
                "README.md",
                "# Java project\n\nCompile: `javac src/Main.java`\n\nRun: `java -cp src Main`\n",
            )?;
        }
        "javascript" | "typescript" => {
            let is_ts = id == "typescript";
            let package = serde_json::json!({"name":name,"version":"0.1.0","private":true,"type":"module","scripts":if is_ts{serde_json::json!({"build":"tsc","start":"node dist/index.js"})}else{serde_json::json!({"start":"node src/index.js"})}});
            let mut package = package;
            if is_ts {
                package["devDependencies"] = serde_json::json!({"typescript":"^5.6.3"});
                write(root,"tsconfig.json","{\n  \"compilerOptions\": { \"target\": \"ES2022\", \"module\": \"NodeNext\", \"rootDir\": \"src\", \"outDir\": \"dist\", \"strict\": true },\n  \"include\": [\"src\"]\n}\n")?;
            }
            write(
                root,
                "package.json",
                serde_json::to_string_pretty(&package).map_err(|e| e.to_string())?,
            )?;
            write(
                root,
                if is_ts {
                    "src/index.ts"
                } else {
                    "src/index.js"
                },
                "console.log(\"Hello, ZenIDE!\");\n",
            )?;
            write(root, ".gitignore", "node_modules/\ndist/\n")?;
        }
        "go" => {
            write(
                root,
                "go.mod",
                format!("module example.com/{name}\n\ngo 1.21\n"),
            )?;
            write(root,"main.go","package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"Hello, ZenIDE!\")\n}\n")?;
        }
        "kotlin" => {
            write(
                root,
                "src/Main.kt",
                "fun main() {\n    println(\"Hello, ZenIDE!\")\n}\n",
            )?;
            write(root,"README.md","# Kotlin project\n\nCompile: `kotlinc src/Main.kt -include-runtime -d app.jar`\n\nRun: `java -jar app.jar`\n")?;
            write(root, ".gitignore", "*.jar\n*.class\n")?;
        }
        other => {
            let language = crate::languages::catalog()
                .iter()
                .find(|l| l.id == other)
                .ok_or("Unknown language template.")?;
            let filename = language
                .extensions
                .first()
                .map(|ext| format!("main.{ext}"))
                .or_else(|| {
                    language
                        .filenames
                        .iter()
                        .find(|name| !name.contains('*'))
                        .cloned()
                })
                .ok_or("This language has no source filename.")?;
            let content=match other{"lua"=>"print(\"Hello, ZenIDE!\")\n","ruby"=>"puts \"Hello, ZenIDE!\"\n","php"=>"<?php\necho \"Hello, ZenIDE!\\n\";\n","swift"=>"print(\"Hello, ZenIDE!\")\n","dart"=>"void main() {\n  print('Hello, ZenIDE!');\n}\n","html"=>"<!doctype html>\n<html lang=\"en\"><head><meta charset=\"UTF-8\"><title>ZenIDE</title></head><body><h1>Hello, ZenIDE!</h1></body></html>\n","json"=>"{}\n","yaml"=>"---\n","shell"=>"#!/usr/bin/env sh\nprintf '%s\\n' 'Hello, ZenIDE!'\n","powershell"=>"Write-Output 'Hello, ZenIDE!'\n","gdscript"=>"extends Node\n\nfunc _ready():\n    print(\"Hello, ZenIDE!\")\n","julia"=>"println(\"Hello, ZenIDE!\")\n","r"=>"print(\"Hello, ZenIDE!\")\n","nim"=>"echo \"Hello, ZenIDE!\"\n",_=>""};
            write(root, &filename, content)?;
        }
    }
    Ok(())
}

pub fn create(parent: &str, name: &str, language: &str, git: bool) -> Result<String, String> {
    validate_name(name)?;
    let parent = storage::directory(parent)?;
    let target = parent.join(name);
    if target.exists() {
        return Err("A file or directory with that name already exists.".into());
    }
    if language != "empty" && !crate::languages::catalog().iter().any(|l| l.id == language) {
        return Err("Unknown language template.".into());
    }
    let staging = parent.join(format!(".zenide-create-{}", &storage::token()?[..32]));
    fs::create_dir(&staging).map_err(|e| e.to_string())?;
    let result = (|| {
        scaffold(&staging, language, name)?;
        if git {
            git2::Repository::init(&staging).map_err(|e| e.to_string())?;
        }
        if target.exists() {
            return Err("The project destination was created by another application.".into());
        }
        fs::rename(&staging, &target).map_err(|e| e.to_string())?;
        Ok(display_path(&target))
    })();
    if result.is_err() {
        let _ = storage::remove_owned_dir(&staging);
    }
    result
}
#[tauri::command]
pub async fn launcher_create_project(
    app: tauri::AppHandle,
    parent: String,
    name: String,
    language: String,
    git: bool,
) -> Result<String, String> {
    if app
        .state::<crate::updates::UpdateState>()
        .installing
        .load(Ordering::SeqCst)
    {
        return Err("Wait for the update to finish before creating a project.".into());
    }
    if app
        .state::<crate::lifecycle::Lifecycle>()
        .launching
        .swap(true, Ordering::SeqCst)
    {
        return Err("A project operation is already running.".into());
    }
    let result =
        tauri::async_runtime::spawn_blocking(move || create(&parent, &name, &language, git))
            .await
            .map_err(|e| e.to_string())
            .and_then(|result| result);
    app.state::<crate::lifecycle::Lifecycle>()
        .launching
        .store(false, Ordering::SeqCst);
    result
}

#[derive(Default)]
pub struct CloneState {
    pub cancelled: Arc<AtomicBool>,
    pub running: AtomicBool,
}
#[derive(Clone, Serialize)]
struct CloneProgress {
    received: usize,
    total: usize,
    stage: String,
}
#[tauri::command]
pub fn cancel_clone(state: tauri::State<'_, CloneState>) {
    state.cancelled.store(true, Ordering::SeqCst);
}
pub fn clone_into(
    url: &str,
    parent: &str,
    name: &str,
    cancelled: Arc<AtomicBool>,
    progress: impl Fn(usize, usize) + Send,
) -> Result<String, String> {
    validate_name(name)?;
    let parent = storage::directory(parent)?;
    let target = parent.join(name);
    if target.exists() {
        return Err("The clone destination already exists.".into());
    }
    if cancelled.load(Ordering::SeqCst) {
        return Err("Clone cancelled.".into());
    }
    let staging = parent.join(format!(".zenide-clone-{}", &storage::token()?[..32]));
    let result = (|| {
        let mut callbacks = git2::RemoteCallbacks::new();
        let mut attempts = 0;
        callbacks.credentials(|url, username, allowed| {
            attempts += 1;
            if attempts > 4 { return Err(git2::Error::from_str("Git authentication failed. Configure your Git credential helper or SSH agent and retry.")); }
            if allowed.contains(git2::CredentialType::USERNAME) {
                return git2::Cred::username(username.unwrap_or("git"));
            }
            if allowed.contains(git2::CredentialType::SSH_KEY) {
                return git2::Cred::ssh_key_from_agent(username.unwrap_or("git"));
            }
            if let Ok(config) = git2::Config::open_default() {
                if let Ok(credential) = git2::Cred::credential_helper(&config, url, username) {
                    return Ok(credential);
                }
            }
            git2::Cred::default()
        });
        let mut last_progress = Instant::now() - Duration::from_secs(1);
        callbacks.transfer_progress(|stats| {
            if last_progress.elapsed() >= Duration::from_millis(50)
                || stats.received_objects() == stats.total_objects()
            {
                progress(stats.received_objects(), stats.total_objects());
                last_progress = Instant::now();
            }
            !cancelled.load(Ordering::SeqCst)
        });
        let mut fetch = git2::FetchOptions::new();
        fetch.remote_callbacks(callbacks);
        let repo = git2::build::RepoBuilder::new()
            .fetch_options(fetch)
            .clone(url, &staging)
            .map_err(|e| {
                format!("Clone failed. Check the repository address and Git credentials: {e}")
            })?;
        drop(repo);
        if cancelled.load(Ordering::SeqCst) {
            return Err("Clone cancelled.".into());
        }
        if target.exists() {
            return Err("The clone destination was created by another application.".into());
        }
        fs::rename(&staging, &target).map_err(|e| e.to_string())?;
        Ok(display_path(&target))
    })();
    if result.is_err() {
        let _ = storage::remove_owned_dir(&staging);
    }
    result
}
#[tauri::command]
pub async fn launcher_clone_project(
    app: tauri::AppHandle,
    url: String,
    parent: String,
    name: String,
) -> Result<String, String> {
    if app
        .state::<crate::updates::UpdateState>()
        .installing
        .load(Ordering::SeqCst)
    {
        return Err("Wait for the update to finish before cloning a project.".into());
    }
    let state = app.state::<CloneState>();
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("A clone is already running.".into());
    }
    state.cancelled.store(false, Ordering::SeqCst);
    let cancel = state.cancelled.clone();
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        clone_into(&url, &parent, &name, cancel, move |received, total| {
            let _ = handle.emit(
                "clone-progress",
                CloneProgress {
                    received,
                    total,
                    stage: "Receiving repository".into(),
                },
            );
        })
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    app.state::<CloneState>()
        .running
        .store(false, Ordering::SeqCst);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_catalog_language_can_create_a_source_workspace() {
        let root = storage::test_dir("catalog-templates");
        for language in crate::languages::catalog()
            .iter()
            .filter(|language| language.id != "plaintext")
        {
            let result = create(
                &display_path(&root),
                &format!("project_{}", language.id),
                &language.id,
                false,
            );
            assert!(result.is_ok(), "{}: {result:?}", language.id);
        }
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn templates_create_expected_sources_and_preserve_existing_paths() {
        let root = storage::test_dir("templates");
        for (id, file) in [
            ("empty", None),
            ("rust", Some("src/main.rs")),
            ("c", Some("src/main.c")),
            ("cpp", Some("src/main.cpp")),
            ("csharp", Some("Program.cs")),
            ("python", Some("main.py")),
            ("java", Some("src/Main.java")),
            ("javascript", Some("src/index.js")),
            ("typescript", Some("src/index.ts")),
            ("go", Some("main.go")),
            ("kotlin", Some("src/Main.kt")),
            ("lua", Some("main.lua")),
        ] {
            let path = create(&display_path(&root), id, id, true).unwrap();
            let path = Path::new(&path);
            if let Some(file) = file {
                assert!(path.join(file).is_file());
            }
            assert!(path.join(".git").is_dir());
            assert!(create(&display_path(&root), id, id, false).is_err());
        }
        for name in [
            "../escape",
            "CON",
            "bad/name",
            "bad\\name",
            "trailing.",
            "",
            " spaces ",
        ] {
            assert!(validate_name(name).is_err());
        }
        assert!(create(&display_path(&root), "unsupported", "not-a-language", false).is_err());
        assert!(!root.join("unsupported").exists());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn clones_local_repository_without_overwriting_destination() {
        let root = storage::test_dir("clone");
        let source = root.join("source");
        fs::create_dir(&source).unwrap();
        let repo = git2::Repository::init(&source).unwrap();
        fs::write(source.join("hello.txt"), "hello").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("hello.txt")).unwrap();
        let oid = index.write_tree().unwrap();
        let tree = repo.find_tree(oid).unwrap();
        let sig = git2::Signature::now("Test", "test@example.invalid").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "initial", &tree, &[])
            .unwrap();
        drop(tree);
        drop(index);
        drop(repo);
        let cancel = Arc::new(AtomicBool::new(false));
        let result = clone_into(
            &display_path(&source),
            &display_path(&root),
            "clone",
            cancel.clone(),
            |_, _| {},
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(Path::new(&result).join("hello.txt")).unwrap(),
            "hello"
        );
        assert!(clone_into(
            &display_path(&source),
            &display_path(&root),
            "clone",
            cancel,
            |_, _| {}
        )
        .is_err());
        assert!(clone_into(
            &display_path(&source),
            &display_path(&root),
            "cancelled",
            Arc::new(AtomicBool::new(true)),
            |_, _| {}
        )
        .is_err());
        assert!(!root.join("cancelled").exists());
        assert!(!fs::read_dir(&root).unwrap().flatten().any(|entry| entry
            .file_name()
            .to_string_lossy()
            .starts_with(".zenide-clone-")));
        storage::remove_owned_dir(&root).unwrap();
    }
}
