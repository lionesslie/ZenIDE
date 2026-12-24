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
