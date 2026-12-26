use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Clone, Deserialize, Serialize)]
pub struct Language {
    pub id: String,
    pub label: String,
    pub extensions: Vec<String>,
    #[serde(default)]
    pub filenames: Vec<String>,
    #[serde(default)]
    pub server: Option<String>,
}

pub fn catalog() -> &'static Vec<Language> {
    static CATALOG: OnceLock<Vec<Language>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        serde_json::from_str(include_str!("../../languages.json")).expect("language catalog")
    })
}

#[tauri::command]
pub fn detect_language(path: String, first_line: Option<String>) -> String {
    crate::language_core::detect(
        &path,
        first_line.as_deref(),
        catalog().iter().map(|language| {
            (
                language.id.as_str(),
                language.extensions.as_slice(),
                language.filenames.as_slice(),
            )
        }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_cross_platform_paths_and_special_files() {
        for (path, id) in [
            (r"C:\My Project\Test.CS", "csharp"),
            ("/tmp/hello.c", "c"),
            ("/tmp/main.tsx", "typescript"),
            ("Dockerfile", "dockerfile"),
            ("CMakeLists.txt", "cmake"),
            (".env.local", "ini"),
            ("shader.wgsl", "wgsl"),
            ("main.gd", "gdscript"),
        ] {
            assert_eq!(detect_language(path.into(), None), id);
        }
        assert_eq!(
            detect_language("script".into(), Some("#!/usr/bin/env python3".into())),
            "python"
        );
        assert_eq!(detect_language("unknown.xyzxyz".into(), None), "plaintext");
    }
    #[test]
    fn catalog_has_unique_ids_and_extensions() {
        let mut ids = std::collections::HashSet::new();
        let mut extensions = std::collections::HashSet::new();
        for lang in catalog() {
            assert!(ids.insert(&lang.id), "duplicate language {}", lang.id);
            for ext in &lang.extensions {
                assert!(extensions.insert(ext), "duplicate extension {ext}");
            }
        }
    }
}

// language_core: kept in its original namespace.
pub(crate) mod language_core {
    /// Detection is independent of Tauri and the LSP runtime, including extensionless scripts.
    pub fn detect<'a>(
        path: &str,
        first_line: Option<&str>,
        catalog: impl Iterator<Item = (&'a str, &'a [String], &'a [String])> + Clone,
    ) -> String {
        let name = path
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(path)
            .to_lowercase();
        if let Some((id, _, _)) = catalog
            .clone()
            .find(|(_, _, files)| files.iter().any(|file| file.eq_ignore_ascii_case(&name)))
        {
            return id.into();
        }
        if name.starts_with(".env.") {
            return "ini".into();
        }
        if let Some(ext) = name.rsplit('.').next().filter(|_| name.contains('.')) {
            if let Some((id, _, _)) = catalog
                .clone()
                .find(|(_, extensions, _)| extensions.iter().any(|item| item == ext))
            {
                return id.into();
            }
        }
        let line = first_line.unwrap_or_default();
        if line.starts_with("#!") {
            for (needle, language) in [
                ("python", "python"),
                ("node", "javascript"),
                ("ruby", "ruby"),
                ("perl", "perl"),
                ("bash", "shell"),
                ("/sh", "shell"),
                ("zsh", "shell"),
                ("fish", "shell"),
                ("pwsh", "powershell"),
            ] {
                if line.contains(needle) {
                    return language.into();
                }
            }
        }
        "plaintext".into()
    }
}
