use serde::Serialize;
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct ProcState {
    pub children: Mutex<HashMap<u32, Arc<Mutex<Child>>>>,
}

#[derive(Clone, Serialize)]
struct TaskOutput {
    id: u32,
    stream: String,
    data: String,
}

#[derive(Clone, Serialize)]
struct TaskExit {
    id: u32,
    code: Option<i32>,
}

#[derive(Serialize)]
pub struct Capture {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

pub fn hide_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    {
        let _ = cmd;
    }
}

pub fn command(program: &str, args: &[String]) -> Command {
    #[cfg(windows)]
    {
        let lower = program.to_lowercase();
        if lower.ends_with(".cmd") || lower.ends_with(".bat") {
            let mut cmd = Command::new("cmd.exe");
            cmd.arg("/C").arg(program).args(args);
            hide_window(&mut cmd);
            return cmd;
        }
    }
    let mut cmd = Command::new(program);
    cmd.args(args);
    hide_window(&mut cmd);
    cmd
}

#[tauri::command]
pub fn run_process(
    app: AppHandle,
    state: tauri::State<'_, ProcState>,
    id: u32,
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
    env: Option<HashMap<String, String>>,
) -> Result<u32, String> {
    let mut cmd = command(&program, &args);
    if let Some(cwd) = cwd.filter(|value| !value.is_empty()) {
        cmd.current_dir(cwd);
    }
    if let Some(env) = env {
        for (key, value) in env {
            cmd.env(key, value);
        }
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("'{program}' could not be started: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let child = Arc::new(Mutex::new(child));
    state.children.lock().unwrap().insert(id, child.clone());

    let (output_sender, output_receiver) = mpsc::channel::<TaskOutput>();
    let app_output = app.clone();
    thread::spawn(move || {
        let mut pending: Option<TaskOutput> = None;
        let mut last_flush = Instant::now();
        let flush = |pending: &mut Option<TaskOutput>| {
            if let Some(output) = pending.take() {
                let _ = app_output.emit("task-output", output);
            }
        };
        loop {
            match output_receiver.recv_timeout(Duration::from_millis(16)) {
                Ok(output) => {
                    let mut merged = false;
                    if let Some(current) = pending.as_mut() {
                        if current.stream == output.stream
                            && current.data.len() + output.data.len() <= 32 * 1024
                        {
                            current.data.push_str(&output.data);
                            merged = true;
                        }
                    }
                    if !merged {
                        flush(&mut pending);
                        pending = Some(output);
                    }
                    if last_flush.elapsed() >= Duration::from_millis(16) {
                        flush(&mut pending);
                        last_flush = Instant::now();
                    }
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    flush(&mut pending);
                    last_flush = Instant::now();
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    flush(&mut pending);
                    break;
                }
            }
        }
    });

    if let Some(stdout) = stdout {
        let sender = output_sender.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines() {
                let Ok(line) = line else { break };
                if sender
                    .send(TaskOutput {
                        id,
                        stream: "stdout".into(),
                        data: format!("{line}\n"),
                    })
                    .is_err()
                {
                    break;
                }
            }
        });
    }

    if let Some(stderr) = stderr {
        let sender = output_sender.clone();
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines() {
                let Ok(line) = line else { break };
                if sender
                    .send(TaskOutput {
                        id,
                        stream: "stderr".into(),
                        data: format!("{line}\n"),
                    })
                    .is_err()
                {
                    break;
                }
            }
        });
    }
    drop(output_sender);

    let app_exit = app.clone();
    let child_exit = child.clone();
    thread::spawn(move || loop {
        let status = child_exit.lock().unwrap().try_wait();
        match status {
            Ok(Some(status)) => {
                let _ = app_exit.emit(
                    "task-exit",
                    TaskExit {
                        id,
                        code: status.code(),
                    },
                );
                app_exit
                    .state::<ProcState>()
                    .children
                    .lock()
                    .unwrap()
                    .remove(&id);
                break;
            }
            Ok(None) => thread::sleep(Duration::from_millis(120)),
            Err(_) => break,
        }
    });

    Ok(id)
}

#[tauri::command]
pub fn kill_process(state: tauri::State<'_, ProcState>, id: u32) -> Result<(), String> {
    if let Some(child) = state.children.lock().unwrap().remove(&id) {
        kill_tree(&mut child.lock().unwrap())
            .map_err(|e| format!("Process could not be stopped: {e}"))?;
    }
    Ok(())
}

fn kill_tree(child: &mut Child) -> std::io::Result<()> {
    if child.try_wait()?.is_some() {
        return Ok(());
    }
    #[cfg(windows)]
    {
        // npm and .cmd launch children; stopping only cmd.exe leaves installs running.
        let status = command(
            "taskkill.exe",
            &[
                "/PID".into(),
                child.id().to_string(),
                "/T".into(),
                "/F".into(),
            ],
        )
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
        if matches!(status, Ok(value) if value.success()) {
            return Ok(());
        }
    }
    if child.try_wait()?.is_some() {
        return Ok(());
    }
    child.kill()
}

#[tauri::command]
pub async fn run_capture(
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
) -> Result<Capture, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = command(&program, &args);
        if let Some(cwd) = cwd.filter(|value| !value.is_empty()) {
            cmd.current_dir(cwd);
        }
        cmd.stdin(Stdio::null());
        let output = cmd
            .output()
            .map_err(|e| format!("'{program}' could not be run: {e}"))?;
        Ok(Capture {
            code: output.status.code(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn shutdown(app: &AppHandle) {
    let state = app.state::<ProcState>();
    let children: Vec<_> = state
        .children
        .lock()
        .unwrap()
        .drain()
        .map(|(_, c)| c)
        .collect();
    for child in children {
        let _ = kill_tree(&mut child.lock().unwrap());
    }
}
