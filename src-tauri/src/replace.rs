use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;

#[derive(Deserialize)]
pub struct ReplaceOverride {
    path: String,
    content: String,
}

#[derive(Serialize)]
pub struct ReplacedFile {
    path: String,
    content: Option<String>,
}

#[derive(Serialize)]
pub struct ReplaceError {
    path: String,
    message: String,
}

#[derive(Serialize)]
pub struct ReplaceBatchResult {
    files: usize,
    occurrences: usize,
    changed: Vec<ReplacedFile>,
    errors: Vec<ReplaceError>,
}

fn replace_literal(text: &str, query: &str, replacement: &str, case_sensitive: bool) -> (String, usize) {
    if query.is_empty() { return (text.to_owned(), 0); }
    if case_sensitive {
        let count = text.matches(query).count();
        return if count == 0 { (text.to_owned(), 0) } else { (text.replace(query, replacement), count) };
    }

    let mut result = String::with_capacity(text.len());
    let mut from = 0;
    let mut count = 0;
    if query.is_ascii() {
        let haystack = text.as_bytes();
        let needle = query.as_bytes();
        let mut at = 0;
        while at + needle.len() <= haystack.len() {
            if haystack[at..at + needle.len()].eq_ignore_ascii_case(needle) {
                result.push_str(&text[from..at]);
                result.push_str(replacement);
                at += needle.len();
                from = at;
                count += 1;
            } else {
                at += 1;
            }
        }
    } else {
        let needle = query.to_lowercase();
        let width = query.chars().count();
        for (at, _) in text.char_indices() {
            if at < from { continue; }
            let Some(end) = text[at..].char_indices().nth(width).map(|(offset, _)| at + offset)
                .or_else(|| (text[at..].chars().count() == width).then_some(text.len())) else { break; };
            if text[at..end].to_lowercase() == needle {
                result.push_str(&text[from..at]);
                result.push_str(replacement);
                from = end;
                count += 1;
            }
        }
    }
    if count == 0 { return (text.to_owned(), 0); }
    result.push_str(&text[from..]);
    (result, count)
}

fn replace_batch(
    paths: Vec<String>, query: String, replacement: String, case_sensitive: bool,
    overrides: Vec<ReplaceOverride>,
) -> ReplaceBatchResult {
    let overrides: HashMap<String, String> = overrides.into_iter()
        .map(|item| (item.path, item.content)).collect();
    let mut result = ReplaceBatchResult { files: 0, occurrences: 0, changed: Vec::new(), errors: Vec::new() };
    if query.is_empty() { return result; }
    for path in paths {
        let source = match overrides.get(&path) {
            Some(content) => content.clone(),
            None => match fs::metadata(&path).and_then(|meta| {
                if meta.len() > 10 * 1024 * 1024 {
                    Err(std::io::Error::other("File exceeds 10 MB"))
                } else {
                    fs::read(&path)
                }
            }) {
                Ok(bytes) => String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_owned(),
                Err(error) => {
                    result.errors.push(ReplaceError { path, message: error.to_string() });
                    continue;
                }
            }
        };
        let (next, count) = replace_literal(&source, &query, &replacement, case_sensitive);
        if count == 0 { continue; }
        if let Err(error) = fs::write(&path, &next) {
            result.errors.push(ReplaceError { path, message: error.to_string() });
            continue;
        }
        let content = overrides.contains_key(&path).then_some(next);
        result.changed.push(ReplacedFile { path, content });
        result.files += 1;
        result.occurrences += count;
    }
    result
}

#[tauri::command]
pub async fn replace_in_files(
    paths: Vec<String>, query: String, replacement: String, case_sensitive: bool,
    overrides: Vec<ReplaceOverride>,
) -> Result<ReplaceBatchResult, String> {
    tauri::async_runtime::spawn_blocking(move ||
        replace_batch(paths, query, replacement, case_sensitive, overrides)
    ).await.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::replace_literal;

    #[test]
    fn replaces_plain_text_without_interpreting_patterns() {
        assert_eq!(replace_literal("a.b A.B a.b", "a.b", "x", false), ("x x x".into(), 3));
        assert_eq!(replace_literal("aaaa", "aa", "b", true), ("bb".into(), 2));
    }

    #[test]
    fn replaces_unicode_without_corrupting_text() {
        assert_eq!(replace_literal("Café café", "café", "tea", false), ("tea tea".into(), 2));
        assert_eq!(replace_literal("ö A ö", "a", "x", false), ("ö x ö".into(), 1));
    }
}
