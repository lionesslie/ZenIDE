use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{self, Read, Write};
use std::sync::{mpsc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CLIENT_ID: &str = "1582775262242934796";

trait RpcIo: Read + Write + Send {}
impl<T: Read + Write + Send> RpcIo for T {}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Activity {
    details: String,
    state: String,
    start: Option<i64>,
}

#[derive(Default)]
pub struct DiscordState {
    sender: Mutex<Option<mpsc::Sender<Option<Activity>>>>,
    started: Mutex<Option<i64>>,
}

#[derive(Deserialize)]
pub struct PresenceContext {
    project: Option<String>,
    file: Option<String>,
    language: Option<String>,
    task: Option<String>,
    debug_active: bool,
    debug_paused: bool,
}

fn activity_from_context(context: PresenceContext, started: Option<i64>) -> Activity {
    let basename = |value: String| {
        value
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(&value)
            .to_string()
    };
    let file = context.file.map(basename);
    let project = context.project.map(basename);
    let task = context.task.unwrap_or_default().to_lowercase();
    let action = if context.debug_paused {
        "Paused in debugger"
    } else if context.debug_active {
        "Debugging"
    } else if task.contains("test") {
        "Running tests"
    } else if task.contains("build") || task.contains("compile") {
        "Building"
    } else if !task.is_empty() {
        "Running a task"
    } else if file.is_some() {
        "Editing"
    } else if project.is_some() {
        "Exploring a project"
    } else {
        "Ready"
    };
    let details = file
        .map(|file| format!("{action}: {file}"))
        .unwrap_or_else(|| action.into());
    let language = context.language.filter(|id| id != "plaintext").map(|id| {
        crate::languages::catalog()
            .iter()
            .find(|language| language.id == id)
            .map(|language| language.label.clone())
            .unwrap_or(id)
    });
    let parts: Vec<_> = [language, project].into_iter().flatten().collect();
    Activity {
        details: details.chars().take(128).collect(),
        state: if parts.is_empty() {
            "ZenIDE Carbon Studio".into()
        } else {
            parts.join(" | ").chars().take(128).collect()
        },
        start: started,
    }
}

fn write_frame(stream: &mut dyn RpcIo, opcode: u32, payload: &Value) -> io::Result<()> {
    let body = serde_json::to_vec(payload).map_err(io::Error::other)?;
    stream.write_all(&opcode.to_le_bytes())?;
    stream.write_all(&(body.len() as u32).to_le_bytes())?;
    stream.write_all(&body)?;
    stream.flush()
}

fn read_frame(stream: &mut dyn RpcIo) -> io::Result<(u32, Value)> {
    let mut header = [0u8; 8];
    stream.read_exact(&mut header)?;
    let opcode = u32::from_le_bytes(header[..4].try_into().unwrap());
    let length = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
    if length > 1_000_000 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Discord RPC frame is too large",
        ));
    }
    let mut body = vec![0u8; length];
    stream.read_exact(&mut body)?;
    let value = serde_json::from_slice(&body).map_err(io::Error::other)?;
    Ok((opcode, value))
}

#[cfg(windows)]
fn open_pipe() -> io::Result<Box<dyn RpcIo>> {
    let mut last = None;
    for index in 0..10 {
        let path = format!(r"\\?\pipe\discord-ipc-{index}");
        match std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(path)
        {
            Ok(pipe) => return Ok(Box::new(pipe)),
            Err(error) => last = Some(error),
        }
    }
    Err(last
        .unwrap_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Discord IPC is unavailable")))
}

#[cfg(unix)]
fn open_pipe() -> io::Result<Box<dyn RpcIo>> {
    use std::os::unix::net::UnixStream;
    let mut roots: Vec<String> = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .filter_map(|key| std::env::var(key).ok())
        .collect();
    roots.push("/tmp".into());
    let mut last = None;
    for root in roots {
        for index in 0..10 {
            let path = format!("{root}/discord-ipc-{index}");
            match UnixStream::connect(path) {
                Ok(stream) => return Ok(Box::new(stream)),
                Err(error) => last = Some(error),
            }
        }
    }
    Err(last
        .unwrap_or_else(|| io::Error::new(io::ErrorKind::NotFound, "Discord IPC is unavailable")))
}

#[cfg(not(any(windows, unix)))]
fn open_pipe() -> io::Result<Box<dyn RpcIo>> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "Discord IPC is unsupported here",
    ))
}

fn connect() -> io::Result<Box<dyn RpcIo>> {
    let mut stream = open_pipe()?;
    write_frame(&mut *stream, 0, &json!({"v": 1, "client_id": CLIENT_ID}))?;
    let (opcode, response) = read_frame(&mut *stream)?;
    if opcode != 1 || response["evt"] != "READY" {
        return Err(io::Error::new(
            io::ErrorKind::ConnectionRefused,
            "Discord rejected the RPC handshake",
        ));
    }
    Ok(stream)
}

fn send_activity(stream: &mut dyn RpcIo, activity: Option<&Activity>) -> io::Result<()> {
    let payload = if let Some(activity) = activity {
        let mut value = json!({
            "type": 0,
            "details": activity.details,
            "state": activity.state,
        });
        if let Some(start) = activity.start {
            value["timestamps"] = json!({"start": start});
        }
        value
    } else {
        Value::Null
    };
    write_frame(
        stream,
        1,
        &json!({
            "cmd": "SET_ACTIVITY",
            "args": { "pid": std::process::id(), "activity": payload },
            "nonce": format!("zenide-{}", std::process::id()),
        }),
    )?;
    for _ in 0..8 {
        let (opcode, response) = read_frame(stream)?;
        match opcode {
            1 if response["cmd"] == "SET_ACTIVITY" => {
                if response["evt"] == "ERROR" {
                    return Err(io::Error::new(
                        io::ErrorKind::Other,
                        format!("Discord RPC error: {}", response["data"]),
                    ));
                }
                return Ok(());
            }
            3 => write_frame(stream, 4, &response)?,
            2 => {
                return Err(io::Error::new(
                    io::ErrorKind::ConnectionAborted,
                    "Discord closed the IPC connection",
                ))
            }
            _ => {}
        }
    }
    Err(io::Error::new(
        io::ErrorKind::InvalidData,
        "Discord did not acknowledge the activity",
    ))
}

fn worker(receiver: mpsc::Receiver<Option<Activity>>) {
    let mut desired: Option<Activity> = None;
    let mut sent: Option<Activity> = None;
    let mut stream: Option<Box<dyn RpcIo>> = None;
    let mut last_attempt = Instant::now() - Duration::from_secs(20);
    let mut last_update = Instant::now() - Duration::from_secs(20);
    loop {
        match receiver.recv_timeout(Duration::from_millis(500)) {
            Ok(next) => desired = next,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
        while let Ok(next) = receiver.try_recv() {
            desired = next;
        }
        if desired.is_none() {
            if let Some(mut connection) = stream.take() {
                let _ = send_activity(&mut *connection, None);
            }
            sent = None;
            continue;
        }
        if stream.is_none() {
            if last_attempt.elapsed() < Duration::from_secs(5) {
                continue;
            }
            last_attempt = Instant::now();
            match connect() {
                Ok(connection) => {
                    stream = Some(connection);
                    sent = None;
                }
                Err(_) => continue,
            }
        }
        if sent == desired && last_update.elapsed() < Duration::from_secs(60) {
            continue;
        }
        if sent != desired && last_update.elapsed() < Duration::from_secs(5) {
            continue;
        }
        last_update = Instant::now();
        if let Some(connection) = stream.as_mut() {
            match send_activity(&mut **connection, desired.as_ref()) {
                Ok(()) => sent = desired.clone(),
                Err(_) => {
                    stream = None;
                    sent = None;
                }
            }
        }
    }
}

pub fn start(state: &DiscordState) {
    let (sender, receiver) = mpsc::channel();
    let start = Some(
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs() as i64,
    );
    *state.started.lock().unwrap() = start;
    let _ = sender.send(Some(Activity {
        details: "Ready".into(),
        state: "ZenIDE Carbon Studio".into(),
        start,
    }));
    *state.sender.lock().unwrap() = Some(sender);
    thread::spawn(move || worker(receiver));
}

#[tauri::command]
pub fn discord_update(
    state: tauri::State<'_, DiscordState>,
    context: Option<PresenceContext>,
) -> Result<(), String> {
    let clean =
        context.map(|context| activity_from_context(context, *state.started.lock().unwrap()));
    state
        .sender
        .lock()
        .unwrap()
        .as_ref()
        .ok_or_else(|| "Discord presence is not initialized".to_string())?
        .send(clean)
        .map_err(|error| error.to_string())
}

pub fn shutdown(state: &DiscordState) {
    if let Some(sender) = state.sender.lock().unwrap().take() {
        let _ = sender.send(None);
    }
}
