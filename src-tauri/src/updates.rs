use crate::{lifecycle, storage};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

const REPO: &str = "lionesslie/ZenIDE";
#[derive(Clone, Serialize, Deserialize)]
pub struct Preferences {
    pub channel: String,
    pub automatic: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            channel: "stable".into(),
            automatic: true,
        }
    }
}
#[derive(Clone, Default, Serialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub channel: String,
    pub channels: Vec<String>,
    pub version: Option<String>,
    pub notes: String,
    pub url: Option<String>,
    pub installable: bool,
    pub message: Option<String>,
}
#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}
#[derive(Deserialize)]
struct Release {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    prerelease: bool,
    draft: bool,
    published_at: Option<String>,
    assets: Vec<Asset>,
}
#[derive(Default)]
pub struct UpdateState {
    pub busy: AtomicBool,
    pub installing: AtomicBool,
    pending: Mutex<Option<tauri_plugin_updater::Update>>,
    cache: Mutex<Option<(Instant, UpdateInfo)>>,
}
#[derive(Clone, Serialize)]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
    stage: String,
}
pub fn open_https(url: &str) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("Only HTTPS links can be opened.".into());
    }
    #[cfg(windows)]
    let (program, args) = (
        "rundll32.exe",
        vec!["url.dll,FileProtocolHandler".into(), url.into()],
    );
    #[cfg(target_os = "macos")]
    let (program, args) = ("open", vec![url.into()]);
    #[cfg(not(any(windows, target_os = "macos")))]
    let (program, args) = ("xdg-open", vec![url.into()]);
    crate::process::command(program, &args)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
fn valid_channel(value: &str) -> bool {
    matches!(value, "stable" | "beta" | "nightly")
}
fn channel(release: &Release) -> &'static str {
    let name = format!(
        "{} {}",
        release.tag_name,
        release.name.as_deref().unwrap_or("")
    )
    .to_lowercase();
    if name.contains("nightly") {
        "nightly"
    } else if release.prerelease || name.contains("beta") {
        "beta"
    } else {
        "stable"
    }
}
fn platform() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}
#[tauri::command]
pub async fn update_preferences(
    channel: Option<String>,
    automatic: Option<bool>,
) -> Result<Preferences, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = storage::config_dir()?;
        let _lock = storage::lock(&root.join("updates.lock"))?;
        let path = root.join("updates.json");
        let mut prefs: Preferences = storage::read(&path)?;
        if let Some(channel) = channel {
            if !valid_channel(&channel) {
                return Err("Unknown update channel.".into());
            }
            prefs.channel = channel;
        }
        if let Some(automatic) = automatic {
            prefs.automatic = automatic;
        }
        storage::write(&path, &prefs)?;
        Ok(prefs)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn check_updates(
    app: tauri::AppHandle,
    channel: String,
    force: bool,
) -> Result<UpdateInfo, String> {
    if !valid_channel(&channel) {
        return Err("Unknown update channel.".into());
    }
    let state = app.state::<UpdateState>();
    if !force {
        if let Some((when, info)) = state.cache.lock().unwrap().as_ref() {
            if when.elapsed() < Duration::from_secs(900) && info.channel == channel {
                return Ok(info.clone());
            }
        }
    }
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("An update operation is already running.".into());
    }
    let result = check(&app, &channel).await;
    if let Ok(info) = &result {
        *state.cache.lock().unwrap() = Some((Instant::now(), info.clone()));
    }
    state.busy.store(false, Ordering::SeqCst);
    result
}
async fn check(app: &tauri::AppHandle, selected: &str) -> Result<UpdateInfo, String> {
    let releases = tauri::async_runtime::spawn_blocking(|| {
        let client = reqwest::blocking::Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent(concat!("ZenIDE/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| e.to_string())?;
        let response = client
            .get(format!(
                "https://api.github.com/repos/{REPO}/releases?per_page=50"
            ))
            .send()
            .map_err(|e| format!("Cannot reach GitHub Releases: {e}"))?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(Vec::<Release>::new());
        }
        response
            .error_for_status()
            .map_err(|e| format!("GitHub update check failed: {e}"))?
            .json::<Vec<Release>>()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut info = UpdateInfo {
        current_version: env!("CARGO_PKG_VERSION").into(),
        channel: selected.into(),
        channels: vec!["stable".into()],
        ..Default::default()
    };
    for release in releases.iter().filter(|r| !r.draft) {
        let value = channel(release).to_string();
        if !info.channels.contains(&value) {
            info.channels.push(value);
        }
    }
    let latest = releases
        .iter()
        .filter(|r| !r.draft && channel(r) == selected)
        .max_by_key(|r| r.published_at.as_deref());
    *app.state::<UpdateState>().pending.lock().unwrap() = None;
    let Some(release) = latest else {
        info.message = Some(format!("No published {selected} releases are available."));
        return Ok(info);
    };
    info.notes = release.body.clone().unwrap_or_default();
    info.url = Some(release.html_url.clone());
    let names = [
        format!("{selected}-{}.json", platform()),
        format!("{selected}.json"),
        "latest.json".into(),
    ];
    let manifest = names
        .iter()
        .find_map(|name| release.assets.iter().find(|a| &a.name == name));
    let Some(manifest) = manifest else {
        info.message = Some(
            "This release does not contain a signed update manifest for this platform.".into(),
        );
        return Ok(info);
    };
    if !manifest
        .browser_download_url
        .starts_with(&format!("https://github.com/{REPO}/releases/download/"))
    {
        return Err("GitHub returned an unexpected update manifest URL.".into());
    }
    let update = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .pubkey(include_str!("../updater.pub").trim())
        .endpoints(vec![manifest
            .browser_download_url
            .parse()
            .map_err(|_| "Invalid update URL")?])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| format!("Cannot validate update metadata: {e}"))?;
    if let Some(update) = update {
        if update.download_url.scheme() != "https" {
            return Err("Update downloads require HTTPS.".into());
        }
        info.version = Some(update.version.clone());
        info.installable = true;
        *app.state::<UpdateState>().pending.lock().unwrap() = Some(update);
    } else {
        info.message = Some("ZenIDE is up to date on this channel.".into());
    }
    Ok(info)
}

#[tauri::command]
pub async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    let _runtime_guard = storage::runtime_guard(true)?;
    if app
        .state::<lifecycle::Lifecycle>()
        .launching
        .load(Ordering::SeqCst)
        || app
            .state::<crate::project_templates::CloneState>()
            .running
            .load(Ordering::SeqCst)
    {
        return Err(
            "Wait for the current project operation to finish before installing an update.".into(),
        );
    }
    if lifecycle::active_sessions()? > 0 {
        return Err(
            "Close open projects before installing an update. Your launcher will remain open."
                .into(),
        );
    }
    let state = app.state::<UpdateState>();
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("An update operation is already running.".into());
    }
    let update = state.pending.lock().unwrap().take();
    let Some(mut update) = update else {
        state.busy.store(false, Ordering::SeqCst);
        return Err("Check for an update before installing.".into());
    };
    state.installing.store(true, Ordering::SeqCst);
    update.timeout = Some(Duration::from_secs(600));
    let mut downloaded = 0u64;
    let mut last_progress = Instant::now() - Duration::from_secs(1);
    let bytes = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                if last_progress.elapsed() < Duration::from_millis(75) {
                    return;
                }
                last_progress = Instant::now();
                let _ = app.emit(
                    "update-progress",
                    Progress {
                        downloaded,
                        total,
                        stage: "Downloading and verifying".into(),
                    },
                );
            },
            || {},
        )
        .await;
    let result = match bytes {
        Ok(bytes) => {
            let _ = app.emit("update-progress", Progress { downloaded, total: Some(downloaded), stage: "Installing".into() });
            update.install(bytes).map_err(|error|format!("Update installation failed: {error}. Retry from the launcher."))
        }
        Err(error) => Err(format!("Update download or signature verification failed; the installed application was not changed: {error}")),
    };
    if result.is_err() {
        *state.pending.lock().unwrap() = Some(update);
    } else {
        #[cfg(target_os = "linux")]
        {
            app.restart();
        }
    }
    state.busy.store(false, Ordering::SeqCst);
    state.installing.store(false, Ordering::SeqCst);
    result
}

pub fn write_manifest(artifact: &Path, tag: Option<&str>, selected: &str) -> Result<(), String> {
    if !artifact.is_file() {
        return Err("The update artifact does not exist.".into());
    }
    if !valid_channel(selected) {
        return Err("Update channel must be stable, beta or nightly.".into());
    }
    let filename = artifact
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid artifact filename")?;
    let signature = fs::read_to_string(artifact.with_file_name(format!("{filename}.sig")))
        .map_err(|e| format!("Signed update artifact is required: {e}"))?;
    if signature.trim().is_empty() {
        return Err("The update signature is empty.".into());
    }
    let version = env!("CARGO_PKG_VERSION");
    semver::Version::parse(version).map_err(|e| e.to_string())?;
    let tag = tag
        .filter(|tag| *tag != "auto")
        .map(String::from)
        .unwrap_or_else(|| format!("v{version}"));
    let mut url = reqwest::Url::parse(&format!("https://github.com/{REPO}/releases/download/"))
        .map_err(|e| e.to_string())?;
    url.path_segments_mut()
        .map_err(|_| "Invalid release base URL")?
        .pop_if_empty()
        .push(&tag)
        .push(filename);
    let manifest = serde_json::json!({"version":version,"platforms":{(platform()):{"signature":signature.trim(),"url":url.as_str()}}});
    let output = artifact
        .parent()
        .ok_or("Invalid artifact directory")?
        .join(format!("{selected}-{}.json", platform()));
    storage::write(&output, &manifest)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn release(tag: &str, pre: bool) -> Release {
        Release {
            tag_name: tag.into(),
            name: None,
            body: None,
            html_url: String::new(),
            prerelease: pre,
            draft: false,
            published_at: None,
            assets: vec![],
        }
    }
    #[test]
    fn release_channels_are_separate() {
        assert_eq!(channel(&release("v1.0.0", false)), "stable");
        assert_eq!(channel(&release("v1.1.0-beta.1", true)), "beta");
        assert_eq!(channel(&release("nightly", true)), "nightly");
        assert!(!valid_channel("../../other"));
    }
    #[test]
    fn manifest_requires_signature_and_encodes_artifact_name() {
        let dir = storage::test_dir("manifest");
        let file = dir.join("ZenIDE setup.exe");
        fs::write(&file, b"test").unwrap();
        assert!(write_manifest(&file, None, "stable").is_err());
        fs::write(dir.join("ZenIDE setup.exe.sig"), "test-signature").unwrap();
        write_manifest(&file, Some("v0.1.0"), "stable").unwrap();
        let json: serde_json::Value = serde_json::from_slice(
            &fs::read(dir.join(format!("stable-{}.json", platform()))).unwrap(),
        )
        .unwrap();
        assert!(json["platforms"][platform()]["url"]
            .as_str()
            .unwrap()
            .ends_with("ZenIDE%20setup.exe"));
        fs::remove_dir_all(dir).unwrap();
    }
}
