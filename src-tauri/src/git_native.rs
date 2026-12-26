use git2::{
    build::CheckoutBuilder, BranchType, Cred, DiffFormat, DiffOptions, FetchOptions,
    IndexAddOption, PushOptions, RemoteCallbacks, Repository, Signature, Status, StatusOptions,
};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

#[derive(Serialize, Clone)]
pub struct GitEntry {
    pub path: String,
    pub status: String,
    pub staged: bool,
    pub index: String,
    pub worktree: String,
}
#[derive(Serialize, Clone)]
pub struct GitStatus {
    pub is_repo: bool,
    pub branch: String,
    pub entries: Vec<GitEntry>,
    pub error: Option<String>,
}
#[derive(Serialize, Clone)]
pub struct GitCommit {
    pub hash: String,
    pub author: String,
    pub message: String,
    pub date: String,
}
#[derive(Clone)]
struct GitHubAccount {
    username: String,
    token: String,
}
#[derive(Default)]
pub struct GitHubAuthState {
    account: Mutex<Option<GitHubAccount>>,
}
#[derive(Deserialize)]
struct GitHubUser {
    login: String,
}

async fn blocking<T, F>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}
fn repository(root: &str) -> Result<Repository, String> {
    Repository::discover(root).map_err(|e| e.to_string())
}
fn branch_name(repo: &Repository) -> String {
    repo.head()
        .ok()
        .and_then(|head| head.shorthand().ok().map(str::to_owned))
        .unwrap_or_default()
}
fn repo_relative<'a>(repo: &Repository, path: &'a str) -> Result<&'a Path, String> {
    let root = repo.workdir().ok_or("Bare repositories are unsupported.")?;
    Path::new(path)
        .strip_prefix(root)
        .map_err(|error| error.to_string())
}
fn error_text(error: git2::Error) -> String {
    error.to_string()
}
fn github_remote(repo: &Repository) -> Result<git2::Remote<'_>, String> {
    let remote = repo.find_remote("origin").map_err(error_text)?;
    let url = remote.url().map_err(error_text)?;
    if !url.starts_with("https://github.com/")
        || url.contains('@')
        || url.contains('?')
        || url.contains('#')
    {
        return Err(
            "Origin must be a GitHub HTTPS URL (https://github.com/owner/repo.git).".into(),
        );
    }
    Ok(remote)
}
fn auth_callbacks(account: GitHubAccount) -> RemoteCallbacks<'static> {
    let mut callbacks = RemoteCallbacks::new();
    callbacks.credentials(move |_url, _username, _allowed| {
        Cred::userpass_plaintext(&account.username, &account.token)
    });
    callbacks
}

#[tauri::command]
pub async fn github_connect(
    token: String,
    state: State<'_, GitHubAuthState>,
) -> Result<String, String> {
    let token = token.trim().to_string();
    if token.is_empty() || token.len() > 512 {
        return Err("Enter a valid GitHub access token.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|error| error.to_string())?;
    let response = client
        .get("https://api.github.com/user")
        .header("User-Agent", "ZenIDE/0.1")
        .bearer_auth(&token)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "GitHub sign-in failed (HTTP {}). Check the token and its permissions.",
            response.status()
        ));
    }
    let user: GitHubUser = response.json().await.map_err(|error| error.to_string())?;
    *state.account.lock().map_err(|error| error.to_string())? = Some(GitHubAccount {
        username: user.login.clone(),
        token,
    });
    Ok(user.login)
}
#[tauri::command]
pub fn github_status(state: State<'_, GitHubAuthState>) -> Option<String> {
    state
        .account
        .lock()
        .ok()?
        .as_ref()
        .map(|account| account.username.clone())
}
#[tauri::command]
pub fn github_disconnect(state: State<'_, GitHubAuthState>) {
    if let Ok(mut account) = state.account.lock() {
        *account = None;
    }
}

#[tauri::command]
pub async fn git_status(root: String) -> Result<GitStatus, String> {
    blocking(move || {
        let repo = match repository(&root) {
            Ok(repo) => repo,
            Err(error) => {
                return Ok(GitStatus {
                    is_repo: false,
                    branch: String::new(),
                    entries: Vec::new(),
                    error: Some(error),
                })
            }
        };
        let mut options = StatusOptions::new();
        options
            .include_untracked(true)
            .recurse_untracked_dirs(true)
            .renames_head_to_index(true);
        let statuses = repo.statuses(Some(&mut options)).map_err(error_text)?;
        let mut entries = Vec::new();
        for entry in statuses.iter() {
            let flags = entry.status();
            let staged = flags.intersects(
                Status::INDEX_NEW
                    | Status::INDEX_MODIFIED
                    | Status::INDEX_DELETED
                    | Status::INDEX_RENAMED
                    | Status::INDEX_TYPECHANGE,
            );
            let index = if flags.contains(Status::INDEX_NEW) {
                "A"
            } else if flags.contains(Status::INDEX_DELETED) {
                "D"
            } else if flags.contains(Status::INDEX_RENAMED) {
                "R"
            } else if flags.intersects(Status::INDEX_MODIFIED | Status::INDEX_TYPECHANGE) {
                "M"
            } else {
                " "
            };
            let worktree = if flags.contains(Status::WT_NEW) {
                "?"
            } else if flags.contains(Status::WT_DELETED) {
                "D"
            } else if flags.contains(Status::WT_RENAMED) {
                "R"
            } else if flags.intersects(Status::WT_MODIFIED | Status::WT_TYPECHANGE) {
                "M"
            } else {
                " "
            };
            let status = if worktree != " " { worktree } else { index };
            entries.push(GitEntry {
                path: entry.path().unwrap_or_default().replace('\\', "/"),
                status: if status == "?" { "U" } else { status }.into(),
                staged,
                index: index.into(),
                worktree: worktree.into(),
            });
        }
        Ok(GitStatus {
            is_repo: true,
            branch: branch_name(&repo),
            entries,
            error: None,
        })
    })
    .await
}
#[tauri::command]
pub async fn git_file_head(root: String, path: String) -> Result<String, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let relative = repo_relative(&repo, &path)?;
        let Ok(head) = repo.head() else {
            return Ok(String::new());
        };
        let tree = head.peel_to_tree().map_err(error_text)?;
        let Ok(entry) = tree.get_path(relative) else {
            return Ok(String::new());
        };
        let blob = entry
            .to_object(&repo)
            .map_err(error_text)?
            .peel_to_blob()
            .map_err(error_text)?;
        Ok(String::from_utf8_lossy(blob.content()).to_string())
    })
    .await
}
#[tauri::command]
pub async fn git_diff(root: String, path: String, staged: bool) -> Result<String, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let relative = repo_relative(&repo, &path)?.to_path_buf();
        let mut options = DiffOptions::new();
        options.pathspec(relative);
        let diff = if staged {
            let head = repo.head().ok().and_then(|head| head.peel_to_tree().ok());
            repo.diff_tree_to_index(head.as_ref(), None, Some(&mut options))
                .map_err(error_text)?
        } else {
            repo.diff_index_to_workdir(None, Some(&mut options))
                .map_err(error_text)?
        };
        let mut output = String::new();
        diff.print(DiffFormat::Patch, |_delta, _hunk, line| {
            if matches!(line.origin(), '+' | '-' | ' ') {
                output.push(line.origin());
            }
            output.push_str(&String::from_utf8_lossy(line.content()));
            true
        })
        .map_err(error_text)?;
        Ok(output)
    })
    .await
}
#[tauri::command]
pub async fn git_log(root: String, limit: u32) -> Result<Vec<GitCommit>, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let mut walk = repo.revwalk().map_err(error_text)?;
        if walk.push_head().is_err() {
            return Ok(Vec::new());
        }
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64;
        let mut commits = Vec::new();
        for oid in walk.take(limit.min(100) as usize) {
            let commit = repo
                .find_commit(oid.map_err(error_text)?)
                .map_err(error_text)?;
            let elapsed = (now - commit.time().seconds()).max(0);
            let date = if elapsed < 3600 {
                format!("{}m ago", elapsed / 60)
            } else if elapsed < 86400 {
                format!("{}h ago", elapsed / 3600)
            } else {
                format!("{}d ago", elapsed / 86400)
            };
            commits.push(GitCommit {
                hash: commit.id().to_string().chars().take(7).collect(),
                author: commit.author().name().unwrap_or("Unknown").into(),
                message: commit.summary().ok().flatten().unwrap_or("").into(),
                date,
            });
        }
        Ok(commits)
    })
    .await
}
#[tauri::command]
pub async fn git_commit(
    root: String,
    message: String,
    state: State<'_, GitHubAuthState>,
) -> Result<String, String> {
    let account = state
        .account
        .lock()
        .map_err(|error| error.to_string())?
        .clone();
    blocking(move || {
        let repo = repository(&root)?;
        let mut index = repo.index().map_err(error_text)?;
        index
            .add_all(["*"], IndexAddOption::DEFAULT, None)
            .map_err(error_text)?;
        index.update_all(["*"], None).map_err(error_text)?;
        index.write().map_err(error_text)?;
        let tree_oid = index.write_tree().map_err(error_text)?;
        let tree = repo.find_tree(tree_oid).map_err(error_text)?;
        let signature = repo
            .signature()
            .or_else(|_| {
                let account = account.as_ref().ok_or_else(|| {
                    git2::Error::from_str("Set a Git author or connect a GitHub account.")
                })?;
                Signature::now(
                    &account.username,
                    &format!("{}@users.noreply.github.com", account.username),
                )
            })
            .map_err(error_text)?;
        let parent = repo.head().ok().and_then(|head| head.peel_to_commit().ok());
        let parents: Vec<&git2::Commit<'_>> = parent.iter().collect();
        let oid = repo
            .commit(
                Some("HEAD"),
                &signature,
                &signature,
                &message,
                &tree,
                &parents,
            )
            .map_err(error_text)?;
        Ok(format!(
            "Commit {} created.",
            oid.to_string().chars().take(7).collect::<String>()
        ))
    })
    .await
}
#[tauri::command]
pub async fn git_push(root: String, state: State<'_, GitHubAuthState>) -> Result<String, String> {
    let account = state
        .account
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Connect a GitHub account first.")?;
    blocking(move || {
        let repo = repository(&root)?;
        let branch = branch_name(&repo);
        if branch.is_empty() || branch == "HEAD" {
            return Err("Create a branch and commit first.".into());
        }
        let mut remote = github_remote(&repo)?;
        let rejected = Arc::new(Mutex::new(None::<String>));
        let rejection = Arc::clone(&rejected);
        let mut callbacks = auth_callbacks(account);
        callbacks.push_update_reference(move |_name, status| {
            if let Some(status) = status {
                *rejection.lock().unwrap() = Some(status.into());
            }
            Ok(())
        });
        let mut options = PushOptions::new();
        options.remote_callbacks(callbacks);
        remote
            .push(
                &[format!("refs/heads/{branch}:refs/heads/{branch}")],
                Some(&mut options),
            )
            .map_err(error_text)?;
        if let Some(error) = rejected.lock().unwrap().take() {
            return Err(error);
        }
        Ok(format!("Pushed {branch} to GitHub."))
    })
    .await
}
#[tauri::command]
pub async fn git_pull(root: String, state: State<'_, GitHubAuthState>) -> Result<String, String> {
    let account = state
        .account
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or("Connect a GitHub account first.")?;
    blocking(move || {
        let repo = repository(&root)?;
        let branch = branch_name(&repo);
        if branch.is_empty() {
            return Err("No current branch.".into());
        }
        let mut status_options = StatusOptions::new();
        status_options.include_untracked(false);
        if !repo
            .statuses(Some(&mut status_options))
            .map_err(error_text)?
            .is_empty()
        {
            return Err("Commit or discard local changes before pulling.".into());
        }
        let mut remote = github_remote(&repo)?;
        let mut options = FetchOptions::new();
        options.remote_callbacks(auth_callbacks(account));
        remote
            .fetch(&[branch.as_str()], Some(&mut options), None)
            .map_err(error_text)?;
        let remote_ref = repo
            .find_reference(&format!("refs/remotes/origin/{branch}"))
            .map_err(error_text)?;
        let remote_oid = remote_ref.target().ok_or("Remote branch has no commit.")?;
        let local_oid = repo
            .head()
            .map_err(error_text)?
            .target()
            .ok_or("Local branch has no commit.")?;
        if local_oid == remote_oid {
            return Ok("Already up to date.".into());
        }
        if !repo
            .graph_descendant_of(remote_oid, local_oid)
            .map_err(error_text)?
        {
            return Err("Branches diverged. Resolve the merge before pulling.".into());
        }
        let commit = repo.find_commit(remote_oid).map_err(error_text)?;
        repo.checkout_tree(commit.as_object(), Some(CheckoutBuilder::new().safe()))
            .map_err(error_text)?;
        repo.find_reference(&format!("refs/heads/{branch}"))
            .map_err(error_text)?
            .set_target(remote_oid, "ZenIDE fast-forward")
            .map_err(error_text)?;
        Ok(format!("Updated {branch} from GitHub."))
    })
    .await
}
#[tauri::command]
pub async fn git_branches(root: String) -> Result<Vec<String>, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let mut names = Vec::new();
        for branch in repo.branches(Some(BranchType::Local)).map_err(error_text)? {
            let (branch, _) = branch.map_err(error_text)?;
            if let Some(name) = branch.name().map_err(error_text)? {
                names.push(name.to_string());
            }
        }
        Ok(names)
    })
    .await
}
#[tauri::command]
pub async fn git_checkout(root: String, branch: String) -> Result<String, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let reference = repo
            .find_branch(&branch, BranchType::Local)
            .map_err(error_text)?;
        let commit = reference.get().peel_to_commit().map_err(error_text)?;
        repo.checkout_tree(commit.as_object(), Some(CheckoutBuilder::new().safe()))
            .map_err(error_text)?;
        repo.set_head(&format!("refs/heads/{branch}"))
            .map_err(error_text)?;
        Ok(format!("Switched to {branch}."))
    })
    .await
}
#[tauri::command]
pub async fn git_create_branch(root: String, branch: String) -> Result<String, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let head = repo
            .head()
            .map_err(error_text)?
            .peel_to_commit()
            .map_err(error_text)?;
        repo.branch(&branch, &head, false).map_err(error_text)?;
        repo.set_head(&format!("refs/heads/{branch}"))
            .map_err(error_text)?;
        Ok(format!("Created {branch}."))
    })
    .await
}
#[tauri::command]
pub async fn git_init(root: String) -> Result<String, String> {
    blocking(move || {
        Repository::init(root)
            .map(|_| "Repository initialized.".into())
            .map_err(error_text)
    })
    .await
}
#[tauri::command]
pub async fn git_set_remote(root: String, url: String) -> Result<String, String> {
    blocking(move || {
        let trimmed = url.trim();
        if !trimmed.starts_with("https://github.com/")
            || trimmed.contains('@')
            || trimmed.contains('?')
            || trimmed.contains('#')
        {
            return Err("Use a GitHub HTTPS repository URL.".into());
        }
        let path = trimmed
            .trim_start_matches("https://github.com/")
            .trim_end_matches(".git");
        if path.split('/').filter(|part| !part.is_empty()).count() != 2 {
            return Err("Use https://github.com/owner/repo.git.".into());
        }
        let repo = repository(&root)?;
        if repo.find_remote("origin").is_ok() {
            repo.remote_set_url("origin", trimmed).map_err(error_text)?;
        } else {
            repo.remote("origin", trimmed).map_err(error_text)?;
        }
        Ok(trimmed.into())
    })
    .await
}
#[tauri::command]
pub async fn git_remote_url(root: String) -> Result<Option<String>, String> {
    blocking(move || {
        let repo = repository(&root)?;
        let value = repo
            .find_remote("origin")
            .ok()
            .and_then(|remote| remote.url().ok().map(str::to_owned));
        Ok(value)
    })
    .await
}
