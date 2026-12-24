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
