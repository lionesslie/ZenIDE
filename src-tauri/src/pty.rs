use base64::{engine::general_purpose::STANDARD, Engine as _};
use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::Mutex;
use std::thread;
use tauri::{AppHandle, Emitter, Manager};

pub struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[derive(Default)]
pub struct PtyState {
    pub sessions: Mutex<HashMap<u32, PtySession>>,
}

#[derive(Clone, Serialize)]
struct PtyOutput {
    id: u32,
    data: String,
}

#[derive(Clone, Serialize)]
struct PtyExit {
    id: u32,
}

fn default_shell() -> String {
    #[cfg(windows)]
    {
        if let Some(pwsh) = crate::tool_discovery::locate("pwsh") {
            return pwsh;
        }
        if let Ok(system_root) = std::env::var("SystemRoot") {
            let powershell =
                format!("{system_root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
            if std::path::Path::new(&powershell).exists() {
                return powershell;
            }
        }
        std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into())
    }
    #[cfg(not(windows))]
    {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into())
    }
}

#[derive(Serialize)]
pub struct ShellProfile {
    label: String,
    command: String,
}

#[tauri::command]
pub fn pty_shells() -> Vec<ShellProfile> {
    let mut shells = vec![ShellProfile {
        label: "Default shell".into(),
        command: String::new(),
    }];
    #[cfg(windows)]
    let candidates = [
        ("PowerShell 7", "pwsh"),
        ("Windows PowerShell", "powershell"),
        ("Command Prompt", "cmd.exe"),
    ];
    #[cfg(not(windows))]
    let candidates = [
        ("Bash", "bash"),
        ("Zsh", "zsh"),
        ("Fish", "fish"),
        ("Shell", "sh"),
    ];
    for (label, name) in candidates {
        let found = crate::tool_discovery::locate(name).or_else(|| {
            if name == "powershell" {
                Some(default_shell())
            } else {
                None
            }
        });
        if let Some(command) = found {
            shells.push(ShellProfile {
                label: label.into(),
                command,
            });
        }
    }
    shells
}

#[tauri::command]
pub fn pty_spawn(
    app: AppHandle,
    state: tauri::State<'_, PtyState>,
    id: u32,
    cwd: Option<String>,
    shell: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<u32, String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.max(2),
            cols: cols.max(2),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("PTY could not be opened: {e}"))?;

    let shell_command = shell
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(default_shell);
    let is_powershell = std::path::Path::new(&shell_command)
        .file_stem()
        .and_then(|name| name.to_str())
        .map(|name| name.eq_ignore_ascii_case("powershell") || name.eq_ignore_ascii_case("pwsh"))
        .unwrap_or(false);
    let mut cmd = CommandBuilder::new(shell_command);
    if is_powershell {
        cmd.arg("-NoLogo");
    }
    let workdir = cwd
        .filter(|value| !value.is_empty())
        .or_else(|| dirs::home_dir().map(|path| path.to_string_lossy().to_string()));
    if let Some(workdir) = workdir {
        cmd.cwd(workdir);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("TERM_PROGRAM", "ZenIDE");
    cmd.env("COLORTERM", "truecolor");

    let child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("Terminal could not be started: {e}"))?;
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Terminal output could not be read: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Terminal input could not be read: {e}"))?;

    state.sessions.lock().unwrap().insert(
        id,
        PtySession {
            master: pair.master,
            writer,
            child,
        },
    );

    let app_output = app.clone();
    thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => {
                    let data = STANDARD.encode(&buffer[..n]);
                    if app_output
                        .emit("pty-output", PtyOutput { id, data })
                        .is_err()
                    {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
        let session = app_output
            .state::<PtyState>()
            .sessions
            .lock()
            .unwrap()
            .remove(&id);
        if let Some(mut session) = session {
            if matches!(session.child.try_wait(), Ok(None)) {
                let _ = session.child.kill();
            }
            let _ = session.child.wait();
        }
        let _ = app_output.emit("pty-exit", PtyExit { id });
    });

    Ok(id)
}

#[tauri::command]
pub fn pty_write(state: tauri::State<'_, PtyState>, id: u32, data: String) -> Result<(), String> {
    let mut sessions = state.sessions.lock().unwrap();
    let session = sessions
        .get_mut(&id)
        .ok_or_else(|| "Terminal session not found.".to_string())?;
    session
        .writer
        .write_all(data.as_bytes())
        .and_then(|_| session.writer.flush())
        .map_err(|e| format!("Could not write to terminal: {e}"))
}

#[tauri::command]
pub fn pty_resize(
    state: tauri::State<'_, PtyState>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions = state.sessions.lock().unwrap();
    let session = sessions
        .get(&id)
        .ok_or_else(|| "Terminal session not found.".to_string())?;
    session
        .master
        .resize(PtySize {
            rows: rows.max(2),
            cols: cols.max(2),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Terminal could not be resized: {e}"))
}

#[tauri::command]
pub fn pty_kill(state: tauri::State<'_, PtyState>, id: u32) -> Result<(), String> {
    if let Some(mut session) = state.sessions.lock().unwrap().remove(&id) {
        let _ = session.child.kill();
    }
    Ok(())
}

pub fn shutdown(app: &AppHandle) {
    let state = app.state::<PtyState>();
    let sessions: Vec<_> = state
        .sessions
        .lock()
        .unwrap()
        .drain()
        .map(|(_, session)| session)
        .collect();
    for mut session in sessions {
        let _ = session.child.kill();
    }
}
