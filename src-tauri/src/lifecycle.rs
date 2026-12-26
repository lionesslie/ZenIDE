use crate::{open_paths_core::display_path, storage};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};

#[derive(Clone, Default, Serialize)]
pub struct Startup {
    pub version: String,
    pub launcher: bool,
    pub project: Option<String>,
    pub files: Vec<String>,
    pub error: Option<String>,
    #[serde(skip)]
    pub port: Option<u16>,
    #[serde(skip)]
    pub token: Option<String>,
}
pub struct Lifecycle {
    pub startup: Startup,
    pub ready: AtomicBool,
    pub launching: AtomicBool,
    session: Mutex<Option<(File, PathBuf, File)>>,
}
impl Lifecycle {
    pub fn new(startup: Startup) -> Self {
        Self {
            startup,
            ready: AtomicBool::new(false),
            launching: AtomicBool::new(false),
            session: Mutex::new(None),
        }
    }
}
#[derive(Serialize, Deserialize)]
struct Ready {
    token: String,
    project: Option<String>,
    pid: u32,
    ok: bool,
    error: Option<String>,
}

pub fn parse(args: &[String], cwd: &Path) -> Startup {
    let mut startup = Startup {
        version: env!("CARGO_PKG_VERSION").into(),
        ..Default::default()
    };
    let mut paths = vec![];
    let mut force_launcher = false;
    let mut index = 0;
    let mut literal = false;
    while index < args.len() {
        let arg = &args[index];
        if !literal {
            match arg.as_str() {
                "--" => {
                    literal = true;
                    index += 1;
                    continue;
                }
                "--launcher" => {
                    force_launcher = true;
                    index += 1;
                    continue;
                }
                "--ide" => {
                    index += 1;
                    continue;
                }
                "--ready-port" | "--ready-token" => {
                    if let Some(value) = args.get(index + 1) {
                        if arg == "--ready-port" {
                            startup.port = value.parse().ok();
                        } else {
                            startup.token = Some(value.clone());
                        }
                    }
                    index += 2;
                    continue;
                }
                _ if arg.starts_with('-') => {
                    index += 1;
                    continue;
                }
                _ => {}
            }
        }
        let path = Path::new(arg);
        let path = if path.is_absolute() {
            path.to_path_buf()
        } else {
            cwd.join(path)
        };
        match path.canonicalize() {
            Ok(path) if path.is_dir() || path.is_file() => paths.push(path),
            _ => {
                startup.error = Some(format!(
                    "Cannot open {}: the path does not exist or cannot be read.",
                    arg
                ))
            }
        }
        index += 1;
    }
    startup.launcher = force_launcher || paths.is_empty() || startup.error.is_some();
    if !startup.launcher {
        if let Some(first) = paths.first() {
            let root = if first.is_dir() {
                Some(first.as_path())
            } else {
                first.parent()
            };
            startup.project = root.map(display_path);
        }
        startup.files = paths
            .into_iter()
            .filter(|p| p.is_file())
            .map(|p| display_path(&p))
            .collect();
    }
    startup
}

fn session_dir() -> Result<PathBuf, String> {
    let dir = storage::config_dir()?.join("sessions");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}
pub fn register(state: &Lifecycle) -> Result<(), String> {
    if state.startup.launcher {
        return Ok(());
    }
    let update_guard = storage::runtime_guard(false)?;
    let path = session_dir()?.join(format!("{}-{}.lock", std::process::id(), storage::token()?));
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    file.lock().map_err(|e| e.to_string())?;
    *state.session.lock().unwrap() = Some((file, path, update_guard));
    Ok(())
}
pub fn unregister(state: &Lifecycle) {
    if let Some((file, path, _update_guard)) = state.session.lock().unwrap().take() {
        drop(file);
        let _ = fs::remove_file(path);
    }
}
pub fn active_sessions() -> Result<usize, String> {
    active_sessions_in(&session_dir()?)
}
fn active_sessions_in(dir: &Path) -> Result<usize, String> {
    let mut count = 0;
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        if entry.path().extension().and_then(|s| s.to_str()) != Some("lock") {
            continue;
        }
        match OpenOptions::new().read(true).write(true).open(entry.path()) {
            Ok(file) => {
                if file.try_lock().is_err() {
                    count += 1;
                } else {
                    drop(file);
                    let _ = fs::remove_file(entry.path());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("Cannot determine open project sessions: {e}")),
        }
    }
    Ok(count)
}

fn notify(startup: &Startup, ok: bool, error: Option<String>) -> Result<(), String> {
    let (Some(port), Some(token)) = (startup.port, startup.token.clone()) else {
        return Ok(());
    };
    let mut stream =
        TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(2))
            .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(Duration::from_secs(2)))
        .map_err(|e| e.to_string())?;
    let ready = Ready {
        token,
        project: startup.project.clone(),
        pid: std::process::id(),
        ok,
        error,
    };
    let mut bytes = serde_json::to_vec(&ready).map_err(|e| e.to_string())?;
    bytes.push(b'\n');
    stream.write_all(&bytes).map_err(|e| e.to_string())
}

pub fn acknowledge_existing(app: &tauri::AppHandle, args: &[String], cwd: &Path) {
    let state = app.state::<Lifecycle>();
    if state.ready.load(Ordering::SeqCst) {
        let request = parse(args, cwd);
        let _ = notify(&request, true, None);
    } else {
        let app = app.clone();
        let args = args.to_vec();
        let cwd = cwd.to_path_buf();
        thread::spawn(move || {
            let started = Instant::now();
            while started.elapsed() < Duration::from_secs(30) {
                if app.state::<Lifecycle>().ready.load(Ordering::SeqCst) {
                    let _ = notify(&parse(&args, &cwd), true, None);
                    return;
                }
                thread::sleep(Duration::from_millis(25));
            }
        });
    }
}

fn executable() -> Result<PathBuf, String> {
    #[cfg(target_os = "linux")]
    if let Some(path) = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .filter(|p| p.is_file())
    {
        return Ok(path);
    }
    std::env::current_exe().map_err(|e| e.to_string())
}

fn wait_ready(
    listener: TcpListener,
    token: &str,
    project: Option<&str>,
    timeout: Duration,
    mut child: Option<&mut Child>,
) -> Result<(), String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let started = Instant::now();
    while started.elapsed() < timeout {
        match listener.accept() {
            Ok((stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
                let mut bytes = vec![];
                let _ = stream.take(4096).read_to_end(&mut bytes);
                if let Ok(ready) = serde_json::from_slice::<Ready>(&bytes) {
                    let same = match (project, ready.project.as_deref()) {
                        (None, None) => true,
                        (Some(a), Some(b)) => storage::key(a) == storage::key(b),
                        _ => false,
                    };
                    if ready.token == token && same && ready.pid != 0 {
                        if ready.ok {
                            return Ok(());
                        }
                        return Err(ready
                            .error
                            .unwrap_or_else(|| "IDE initialization failed.".into()));
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
            Err(e) => return Err(e.to_string()),
        }
        if let Some(process) = child.as_deref_mut() {
            if let Some(status) = process.try_wait().map_err(|e| e.to_string())? {
                if !status.success() {
                    return Err(format!("ZenIDE exited before initialization ({status})."));
                }
            }
        }
        thread::sleep(Duration::from_millis(20));
    }
    Err(
        "ZenIDE did not confirm initialization within 30 seconds. The launcher has been kept open."
            .into(),
    )
}

fn spawn_and_wait(project: Option<&str>) -> Result<(), String> {
    let listener =
        TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).map_err(|e| e.to_string())?;
    let token = storage::token()?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let exe = executable()?;
    let mut command = crate::process::command(&display_path(&exe), &[]);
    command
        .arg(if project.is_some() {
            "--ide"
        } else {
            "--launcher"
        })
        .arg("--ready-port")
        .arg(port.to_string())
        .arg("--ready-token")
        .arg(&token);
    if let Some(path) = project {
        command.arg("--").arg(path);
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let mut child = command
        .spawn()
        .map_err(|e| format!("ZenIDE could not be started: {e}"))?;
    let result = wait_ready(
        listener,
        &token,
        project,
        Duration::from_secs(30),
        Some(&mut child),
    );
    if result.is_err() {
        if matches!(child.try_wait(), Ok(None)) {
            let _ = child.kill();
        }
        let _ = child.wait();
    }
    result
}

#[tauri::command]
pub fn startup_context(state: tauri::State<'_, Lifecycle>) -> Startup {
    state.startup.clone()
}
#[tauri::command]
pub async fn launcher_ready(app: tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<Lifecycle>();
    if !state.startup.launcher {
        return Err("This is not a launcher process.".into());
    }
    state.ready.store(true, Ordering::SeqCst);
    notify(&state.startup, true, None)
}
#[tauri::command]
pub async fn ide_ready(app: tauri::AppHandle, project: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = storage::directory(&project)?;
        let root = display_path(&root);
        let state = app.state::<Lifecycle>();
        if state.startup.launcher
            || state.startup.project.as_ref().map(|s| storage::key(s)) != Some(storage::key(&root))
        {
            return Err("IDE initialized a different project than requested.".into());
        }
        crate::launcher_projects::remember(&root)?;
        state.ready.store(true, Ordering::SeqCst);
        notify(&state.startup, true, None)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn ide_init_failed(app: tauri::AppHandle, error: String) {
    let state = app.state::<Lifecycle>();
    if !state.ready.load(Ordering::SeqCst) && state.startup.port.is_some() {
        let _ = notify(&state.startup, false, Some(error));
        app.exit(1);
    }
}

#[tauri::command]
pub async fn launch_project(app: tauri::AppHandle, path: String) -> Result<(), String> {
    if app
        .state::<crate::updates::UpdateState>()
        .installing
        .load(Ordering::SeqCst)
    {
        return Err(
            "An update is being installed. Wait for it to finish before opening a project.".into(),
        );
    }
    let state = app.state::<Lifecycle>();
    if state.launching.swap(true, Ordering::SeqCst) {
        return Err("Another project is already being opened.".into());
    }
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let root = storage::directory(&path)?;
        let path = display_path(&root);
        crate::launcher_projects::remember(&path)?;
        spawn_and_wait(Some(&path))?;
        if handle.state::<Lifecycle>().startup.launcher {
            handle.exit(0);
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    app.state::<Lifecycle>()
        .launching
        .store(false, Ordering::SeqCst);
    result
}
#[tauri::command]
pub async fn close_project(app: tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<Lifecycle>();
    if state.launching.swap(true, Ordering::SeqCst) {
        return Err("A project operation is already in progress.".into());
    }
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<Lifecycle>();
        unregister(&state);
        let result = active_sessions().and_then(|count| {
            if count == 0 {
                spawn_and_wait(None)
            } else {
                Ok(())
            }
        });
        if let Err(error) = result {
            register(&state)?;
            return Err(error);
        }
        handle.exit(0);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    app.state::<Lifecycle>()
        .launching
        .store(false, Ordering::SeqCst);
    result
}

pub fn handle_close(window: &tauri::Window, event: &tauri::WindowEvent) {
    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        let state = window.state::<Lifecycle>();
        if state.startup.launcher
            && (state.launching.load(Ordering::SeqCst)
                || window
                    .state::<crate::project_templates::CloneState>()
                    .running
                    .load(Ordering::SeqCst)
                || window
                    .state::<crate::updates::UpdateState>()
                    .installing
                    .load(Ordering::SeqCst))
        {
            api.prevent_close();
            return;
        }
        if !state.startup.launcher && state.ready.load(Ordering::SeqCst) {
            api.prevent_close();
            let _ = window.emit("request-close-project", ());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sessions_track_multiple_windows_and_recover_stale_locks() {
        let dir = storage::test_dir("sessions");
        let first = storage::lock(&dir.join("first.lock")).unwrap();
        let second = storage::lock(&dir.join("second.lock")).unwrap();
        fs::write(dir.join("stale.lock"), "").unwrap();
        assert_eq!(active_sessions_in(&dir).unwrap(), 2);
        assert!(!dir.join("stale.lock").exists());
        drop(first);
        assert_eq!(active_sessions_in(&dir).unwrap(), 1);
        drop(second);
        assert_eq!(active_sessions_in(&dir).unwrap(), 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unrelated_handshakes_cannot_confirm_initialization() {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let worker = thread::spawn(move || {
            notify(
                &Startup {
                    port: Some(port),
                    token: Some("wrong".into()),
                    ..Default::default()
                },
                true,
                None,
            )
            .unwrap();
        });
        assert!(wait_ready(listener, "expected", None, Duration::from_millis(100), None).is_err());
        worker.join().unwrap();
    }
    #[test]
    fn direct_paths_and_launcher_modes() {
        let root = storage::test_dir("startup");
        fs::write(root.join("file with spaces.rs"), "fn main(){}").unwrap();
        let startup = parse(&[display_path(&root.join("file with spaces.rs"))], &root);
        assert!(!startup.launcher);
        assert_eq!(
            startup.project.as_deref().map(storage::key),
            Some(storage::key(&display_path(&root)))
        );
        assert_eq!(startup.files.len(), 1);
        assert!(parse(&[], &root).launcher);
        assert!(parse(&["missing-abc".into()], &root).error.is_some());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn initialization_requires_matching_acknowledgement() {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let token = storage::token().unwrap();
        let request = Startup {
            port: Some(port),
            token: Some(token.clone()),
            project: Some("project".into()),
            ..Default::default()
        };
        let worker = thread::spawn(move || notify(&request, true, None).unwrap());
        assert!(wait_ready(
            listener,
            &token,
            Some("project"),
            Duration::from_secs(2),
            None
        )
        .is_ok());
        worker.join().unwrap();
    }
    #[test]
    fn failed_or_missing_initialization_does_not_succeed() {
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let request = Startup {
            port: Some(port),
            token: Some("token".into()),
            ..Default::default()
        };
        let worker = thread::spawn(move || {
            notify(&request, false, Some("test startup failure".into())).unwrap()
        });
        assert!(
            wait_ready(listener, "token", None, Duration::from_secs(1), None)
                .unwrap_err()
                .contains("test startup failure")
        );
        worker.join().unwrap();
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
        assert!(wait_ready(listener, "missing", None, Duration::from_millis(30), None).is_err());
    }
}
