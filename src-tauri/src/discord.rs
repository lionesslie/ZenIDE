//! Automatic, local Discord RPC. No token, remote API or helper process is used.
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

const APPLICATION_ID: &str = "1582775262242934796";
const MAX_FRAME: usize = 64 * 1024;
const UPDATE_INTERVAL: Duration = Duration::from_secs(15);

#[derive(Clone, PartialEq, Eq)]
struct Presence {
    project: String,
    file: Option<String>,
    language: Option<String>,
    debugging: bool,
    started: u64,
}
impl Presence {
    fn activity(&self) -> Value {
        let action = if self.debugging {
            "Debugging"
        } else {
            "Editing"
        };
        let state = match (&self.file, &self.language) {
            (Some(file), Some(language)) => format!("{action} {file} ({language})"),
            (Some(file), None) => format!("{action} {file}"),
            _ => "Exploring project".into(),
        };
        json!({"type":0,"details":limited(&format!("Project: {}", self.project)),
            "state":limited(&state),"timestamps":{"start":self.started},"instance":false})
    }
}
fn basename(path: &str) -> String {
    path.trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("ZenIDE")
        .to_string()
}
fn limited(text: &str) -> String {
    let mut result = String::new();
    for ch in text.chars().filter(|ch| !ch.is_control()) {
        if result.len() + ch.len_utf8() > 124 {
            break;
        }
        result.push(ch);
    }
    result
}

#[derive(Clone, Serialize, PartialEq, Eq)]
pub struct Status {
    pub state: String,
    pub message: String,
}
impl Default for Status {
    fn default() -> Self {
        Self {
            state: "idle".into(),
            message: "Presence starts when a project is opened.".into(),
        }
    }
}
#[derive(Default)]
struct Shared {
    pending: Mutex<Option<(Presence, u64)>>,
    status: Mutex<Status>,
    wake: Condvar,
    stopped: AtomicBool,
}
#[derive(Default)]
pub struct DiscordState {
    shared: Arc<Shared>,
    worker: Mutex<Option<JoinHandle<()>>>,
}
fn status(shared: &Shared, state: &str, message: &str) {
    let value = Status {
        state: state.into(),
        message: limited(message),
    };
    let mut current = shared.status.lock().unwrap();
    if *current != value {
        *current = value;
    }
}
pub fn start(app: &tauri::AppHandle) {
    let lifecycle = app.state::<crate::lifecycle::Lifecycle>();
    let Some(project) = lifecycle.startup.project.as_deref() else {
        return;
    };
    let state = app.state::<DiscordState>();
    let mut worker = state.worker.lock().unwrap();
    if worker.is_some() {
        return;
    }
    state.shared.stopped.store(false, Ordering::SeqCst);
    *state.shared.pending.lock().unwrap() = Some((
        Presence {
            project: limited(&basename(project)),
            file: None,
            language: None,
            debugging: false,
            started: SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
        },
        1,
    ));
    let shared = state.shared.clone();
    match thread::Builder::new()
        .name("zenide-discord".into())
        .spawn(move || run(shared))
    {
        Ok(handle) => *worker = Some(handle),
        Err(error) => status(
            &state.shared,
            "error",
            &format!("Cannot start Discord RPC: {error}"),
        ),
    }
}
pub fn shutdown(app: &tauri::AppHandle) {
    let state = app.state::<DiscordState>();
    {
        let _pending = state.shared.pending.lock().unwrap();
        state.shared.stopped.store(true, Ordering::SeqCst);
        state.shared.wake.notify_all();
    }
    let worker = state.worker.lock().unwrap().take();
    if let Some(worker) = worker {
        let _ = worker.join();
    }
}
#[tauri::command]
pub fn discord_update(
    state: tauri::State<'_, DiscordState>,
    file: Option<String>,
    language: Option<String>,
    debugging: bool,
) {
    let mut pending = state.shared.pending.lock().unwrap();
    if let Some((presence, revision)) = pending.as_mut() {
        let file = file
            .filter(|s| !s.is_empty())
            .map(|s| limited(&basename(&s)));
        let language = language.filter(|s| !s.is_empty()).map(|id| {
            let label = crate::languages::catalog()
                .iter()
                .find(|item| item.id == id)
                .map(|item| item.label.as_str())
                .unwrap_or(&id);
            limited(label)
        });
        if presence.file != file || presence.language != language || presence.debugging != debugging
        {
            presence.file = file;
            presence.language = language;
            presence.debugging = debugging;
            *revision = revision.wrapping_add(1);
            state.shared.wake.notify_one();
        }
    }
}
#[tauri::command]
pub fn discord_status(state: tauri::State<'_, DiscordState>) -> Status {
    state.shared.status.lock().unwrap().clone()
}

fn endpoints() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        (0..10)
            .map(|index| PathBuf::from(format!(r"\\.\pipe\discord-ipc-{index}")))
            .collect()
    }
    #[cfg(unix)]
    {
        let mut roots = Vec::new();
        for key in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
            if let Some(root) = std::env::var_os(key).map(PathBuf::from) {
                if !roots.contains(&root) {
                    roots.push(root);
                }
            }
        }
        if !roots.contains(&PathBuf::from("/tmp")) {
            roots.push("/tmp".into());
        }
        if let Some(runtime) = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from) {
            for id in [
                "com.discordapp.Discord",
                "com.discordapp.DiscordCanary",
                "com.discordapp.DiscordPTB",
            ] {
                roots.push(runtime.join("app").join(id));
            }
            roots.push(runtime.join("snap.discord"));
        }
        roots
            .into_iter()
            .flat_map(|root| (0..10).map(move |index| root.join(format!("discord-ipc-{index}"))))
            .collect()
    }
}

#[cfg(windows)]
mod transport {
    use super::*;
    use std::{
        ffi::c_void,
        fs::{File, OpenOptions},
        os::windows::io::AsRawHandle,
    };
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetNamedPipeHandleState(
            pipe: *mut c_void,
            mode: *const u32,
            max: *const u32,
            timeout: *const u32,
        ) -> i32;
        fn PeekNamedPipe(
            pipe: *mut c_void,
            buffer: *mut c_void,
            size: u32,
            read: *mut u32,
            available: *mut u32,
            left: *mut u32,
        ) -> i32;
    }
    pub struct Transport(File);
    impl Transport {
        pub fn connect(path: &Path) -> io::Result<Self> {
            let file = OpenOptions::new().read(true).write(true).open(path)?;
            // Nonblocking mode bounds writes too, including an unresponsive Discord client.
            let mode = 1u32;
            if unsafe {
                SetNamedPipeHandleState(
                    file.as_raw_handle(),
                    &mode,
                    std::ptr::null(),
                    std::ptr::null(),
                )
            } == 0
            {
                return Err(io::Error::last_os_error());
            }
            Ok(Self(file))
        }
    }
    impl Read for Transport {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            let mut available = 0;
            if unsafe {
                PeekNamedPipe(
                    self.0.as_raw_handle(),
                    std::ptr::null_mut(),
                    0,
                    std::ptr::null_mut(),
                    &mut available,
                    std::ptr::null_mut(),
                )
            } == 0
            {
                return Err(io::Error::last_os_error());
            }
            if available == 0 {
                return Err(io::ErrorKind::WouldBlock.into());
            }
            let len = buffer.len().min(available as usize);
            self.0.read(&mut buffer[..len])
        }
    }
    impl Write for Transport {
        fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
            self.0.write(buffer)
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
}
#[cfg(unix)]
mod transport {
    use super::*;
    use std::os::unix::net::UnixStream;
    pub struct Transport(UnixStream);
    impl Transport {
        pub fn connect(path: &Path) -> io::Result<Self> {
            let stream = UnixStream::connect(path)?;
            stream.set_nonblocking(true)?;
            Ok(Self(stream))
        }
    }
    impl Read for Transport {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            self.0.read(buffer)
        }
    }
    impl Write for Transport {
        fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
            self.0.write(buffer)
        }
        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }
}
use transport::Transport;

fn write_frame(stream: &mut impl Write, opcode: u32, payload: &[u8]) -> io::Result<()> {
    if payload.len() > MAX_FRAME {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut packet = Vec::with_capacity(8 + payload.len());
    packet.extend(opcode.to_le_bytes());
    packet.extend((payload.len() as u32).to_le_bytes());
    packet.extend(payload);
    let deadline = Instant::now() + Duration::from_secs(1);
    let mut written = 0;
    while written < packet.len() {
        match stream.write(&packet[written..]) {
            Ok(0) => return Err(io::ErrorKind::WriteZero.into()),
            Ok(count) => written += count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error)
                if error.kind() == io::ErrorKind::WouldBlock && Instant::now() < deadline =>
            {
                thread::sleep(Duration::from_millis(10))
            }
            Err(error) => return Err(error),
        }
        if Instant::now() >= deadline && written < packet.len() {
            return Err(io::ErrorKind::TimedOut.into());
        }
    }
    Ok(())
}
fn decode(buffer: &mut Vec<u8>) -> Result<Option<(u32, Vec<u8>)>, String> {
    if buffer.len() < 8 {
        return Ok(None);
    }
    let opcode = u32::from_le_bytes(buffer[0..4].try_into().unwrap());
    let len = u32::from_le_bytes(buffer[4..8].try_into().unwrap()) as usize;
    if len > MAX_FRAME {
        return Err("Discord returned an oversized RPC frame.".into());
    }
    if buffer.len() < 8 + len {
        return Ok(None);
    }
    let data = buffer[8..8 + len].to_vec();
    buffer.drain(..8 + len);
    Ok(Some((opcode, data)))
}
struct Connection<S> {
    stream: S,
    incoming: Vec<u8>,
    ready: bool,
    opened: Instant,
    last_revision: Option<u64>,
    last_sent: Instant,
    awaiting: Option<(String, Instant)>,
    status: &'static str,
}
impl<S: Read + Write> Connection<S> {
    fn new(mut stream: S, id: &str) -> Result<Self, String> {
        write_frame(
            &mut stream,
            0,
            &serde_json::to_vec(&json!({"v":1,"client_id":id})).map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        Ok(Self {
            stream,
            incoming: vec![],
            ready: false,
            opened: Instant::now(),
            last_revision: None,
            last_sent: Instant::now(),
            awaiting: None,
            status: "connecting",
        })
    }
    fn step(&mut self, presence: &Presence, revision: u64) -> Result<(), String> {
        let mut data = [0u8; 4096];
        for _ in 0..16 {
            match self.stream.read(&mut data) {
                Ok(0) => return Err("Discord closed its IPC connection.".into()),
                Ok(count) => self.incoming.extend_from_slice(&data[..count]),
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => break,
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(error.to_string()),
            }
            if self.incoming.len() > MAX_FRAME + 8 {
                return Err("Discord RPC buffer limit exceeded.".into());
            }
        }
        while let Some((opcode, bytes)) = decode(&mut self.incoming)? {
            match opcode {
                1 => {
                    let value: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
                    if value["evt"] == "ERROR" {
                        return Err(value["data"]["message"]
                            .as_str()
                            .unwrap_or("Discord rejected the presence update.")
                            .into());
                    }
                    if value["evt"] == "READY" {
                        self.ready = true;
                    }
                    if value["cmd"] == "SET_ACTIVITY"
                        && self.awaiting.as_ref().is_some_and(|(nonce, _)| {
                            value["nonce"].as_str() == Some(nonce.as_str())
                        })
                    {
                        self.awaiting = None;
                        self.status = "connected";
                    }
                }
                2 => return Err("Discord is restarting or closed its IPC session.".into()),
                3 => write_frame(&mut self.stream, 4, &bytes).map_err(|e| e.to_string())?,
                4 => {}
                _ => return Err("Discord returned an unsupported IPC opcode.".into()),
            }
        }
        if !self.ready && self.opened.elapsed() > Duration::from_secs(5) {
            return Err("Discord did not confirm the application handshake.".into());
        }
        if self
            .awaiting
            .as_ref()
            .is_some_and(|(_, sent)| sent.elapsed() > Duration::from_secs(10))
        {
            return Err("Discord did not acknowledge the activity update.".into());
        }
        if self.ready
            && self.awaiting.is_none()
            && self.last_revision != Some(revision)
            && (self.last_revision.is_none() || self.last_sent.elapsed() >= UPDATE_INTERVAL)
        {
            let nonce = format!("{}-{revision}", std::process::id());
            let packet = json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":presence.activity()},"nonce":nonce});
            write_frame(
                &mut self.stream,
                1,
                &serde_json::to_vec(&packet).map_err(|e| e.to_string())?,
            )
            .map_err(|e| e.to_string())?;
            self.last_revision = Some(revision);
            self.last_sent = Instant::now();
            self.awaiting = Some((nonce, Instant::now()));
            self.status = "publishing";
        }
        Ok(())
    }
}
fn run(shared: Arc<Shared>) {
    let mut connection: Option<Connection<Transport>> = None;
    let mut retry_at = Instant::now();
    let mut retry = Duration::from_secs(5);
    while !shared.stopped.load(Ordering::SeqCst) {
        if connection.is_none() && Instant::now() >= retry_at {
            status(
                &shared,
                "waiting",
                "Waiting for the Discord desktop application.",
            );
            for endpoint in endpoints() {
                if shared.stopped.load(Ordering::SeqCst) {
                    return;
                }
                match Transport::connect(&endpoint) {
                    Ok(stream) => match Connection::new(stream, APPLICATION_ID) {
                        Ok(client) => {
                            connection = Some(client);
                            break;
                        }
                        Err(error) => status(&shared, "error", &error),
                    },
                    Err(error) if error.kind()==io::ErrorKind::PermissionDenied => status(&shared,"error","Discord IPC access denied. Run Discord and ZenIDE under the same user and privilege level."),
                    Err(_) => {},
                }
            }
            retry_at = Instant::now() + retry;
            retry = (retry * 2).min(Duration::from_secs(30));
        }
        let pending = shared.pending.lock().unwrap().clone();
        if let (Some(client), Some((presence, revision))) = (connection.as_mut(), pending) {
            match client.step(&presence, revision) {
                Ok(()) => {
                    status(
                        &shared,
                        client.status,
                        if client.status == "connected" {
                            "Discord acknowledged ZenIDE Rich Presence."
                        } else {
                            "Connecting to Discord and publishing the current project."
                        },
                    );
                    if client.status == "connected" {
                        retry = Duration::from_secs(5);
                    }
                }
                Err(error) => {
                    status(&shared, "error", &error);
                    connection = None;
                    retry_at = Instant::now() + retry;
                }
            }
        }
        let delay = if connection.is_some() {
            Duration::from_millis(250)
        } else {
            retry_at
                .saturating_duration_since(Instant::now())
                .max(Duration::from_millis(250))
        };
        let pending = shared.pending.lock().unwrap();
        if shared.stopped.load(Ordering::SeqCst) {
            break;
        }
        drop(shared.wake.wait_timeout(pending, delay));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    trait Duplex: Read + Write + Send {}
    impl<T: Read + Write + Send> Duplex for T {}

    #[cfg(windows)]
    fn fixture() -> (Transport, JoinHandle<Result<(), String>>) {
        use std::{
            ffi::c_void,
            fs::File,
            os::windows::io::{AsRawHandle, FromRawHandle},
        };
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn CreateNamedPipeW(
                name: *const u16,
                open: u32,
                mode: u32,
                instances: u32,
                out_size: u32,
                in_size: u32,
                timeout: u32,
                security: *mut c_void,
            ) -> *mut c_void;
            fn ConnectNamedPipe(pipe: *mut c_void, overlapped: *mut c_void) -> i32;
        }
        let path = PathBuf::from(format!(
            r"\\.\pipe\zenide-discord-test-{}",
            crate::storage::token().unwrap()
        ));
        let name: Vec<u16> = path
            .to_string_lossy()
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let raw = unsafe {
            CreateNamedPipeW(
                name.as_ptr(),
                3,
                0,
                1,
                4096,
                4096,
                1000,
                std::ptr::null_mut(),
            )
        };
        assert_ne!(raw as isize, -1, "{}", io::Error::last_os_error());
        let server = unsafe { File::from_raw_handle(raw) };
        let worker = thread::spawn(move || {
            if unsafe { ConnectNamedPipe(server.as_raw_handle(), std::ptr::null_mut()) } == 0
                && io::Error::last_os_error().raw_os_error() != Some(535)
            {
                return Err(io::Error::last_os_error().to_string());
            }
            serve(Box::new(server))
        });
        (Transport::connect(&path).unwrap(), worker)
    }
    #[cfg(unix)]
    fn fixture() -> (Transport, JoinHandle<Result<(), String>>) {
        use std::os::unix::net::UnixListener;
        let root = crate::storage::test_dir("discord-ipc");
        let path = root.join("socket");
        let listener = UnixListener::bind(&path).unwrap();
        let worker = thread::spawn(move || {
            let result = listener
                .accept()
                .map_err(|e| e.to_string())
                .and_then(|(stream, _)| serve(Box::new(stream)));
            drop(listener);
            let _ = std::fs::remove_dir_all(root);
            result
        });
        (Transport::connect(&path).unwrap(), worker)
    }
    fn read_packet(stream: &mut impl Read) -> Result<(u32, Value), String> {
        let mut header = [0u8; 8];
        stream.read_exact(&mut header).map_err(|e| e.to_string())?;
        let opcode = u32::from_le_bytes(header[..4].try_into().unwrap());
        let size = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
        if size > MAX_FRAME {
            return Err("Oversized test frame".into());
        }
        let mut payload = vec![0u8; size];
        stream.read_exact(&mut payload).map_err(|e| e.to_string())?;
        Ok((
            opcode,
            serde_json::from_slice(&payload).map_err(|e| e.to_string())?,
        ))
    }
    fn serve(mut server: Box<dyn Duplex>) -> Result<(), String> {
        let (opcode, hello) = read_packet(&mut server)?;
        assert_eq!(opcode, 0);
        assert_eq!(hello["client_id"], "test-local-only");
        assert_eq!(hello["v"], 1);
        write_frame(
            &mut server,
            1,
            br#"{"cmd":"DISPATCH","evt":"READY","data":{}}"#,
        )
        .map_err(|e| e.to_string())?;
        let (_, activity) = read_packet(&mut server)?;
        assert_eq!(activity["cmd"], "SET_ACTIVITY");
        assert_eq!(activity["args"]["activity"]["details"], "Project: example");
        let reply = json!({"cmd":"SET_ACTIVITY","nonce":activity["nonce"],"data":{}});
        write_frame(&mut server, 1, &serde_json::to_vec(&reply).unwrap())
            .map_err(|e| e.to_string())?;
        write_frame(&mut server, 3, br#""ping""#).map_err(|e| e.to_string())?;
        let (opcode, pong) = read_packet(&mut server)?;
        assert_eq!(opcode, 4);
        assert_eq!(pong, "ping");
        write_frame(&mut server, 2, br#"{}"#).map_err(|e| e.to_string())
    }
    #[test]
    fn local_ipc_confirms_activity_answers_ping_and_reconnects() {
        for _ in 0..2 {
            let (stream, server) = fixture();
            let mut connection = Connection::new(stream, "test-local-only").unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            let mut confirmed = false;
            let mut disconnected = false;
            while Instant::now() < deadline {
                if connection.step(&presence(), 1).is_err() {
                    disconnected = true;
                    break;
                }
                confirmed |= connection.status == "connected";
                thread::sleep(Duration::from_millis(5));
            }
            drop(connection);
            server.join().unwrap().unwrap();
            assert!(confirmed, "Activity was not acknowledged");
            assert!(disconnected, "Disconnect was not detected");
        }
    }
    fn presence() -> Presence {
        Presence {
            project: "example".into(),
            file: Some("main.rs".into()),
            language: Some("Rust".into()),
            debugging: false,
            started: 100,
        }
    }
    #[test]
    fn activity_uses_safe_basenames_and_bounded_unicode_text() {
        assert_eq!(basename(r"C:\Private\Project\main.rs"), "main.rs");
        assert_eq!(basename("/home/user/project/"), "project");
        let text = limited(&"🦀".repeat(100));
        assert!(text.len() <= 124);
        assert!(!text.contains('\n'));
        let activity = presence().activity();
        assert_eq!(activity["timestamps"]["start"], 100);
        assert_eq!(activity["state"], "Editing main.rs (Rust)");
    }
    #[test]
    fn framed_protocol_handles_partial_messages_and_rejects_oversized_frames() {
        let mut frame = vec![];
        write_frame(&mut frame, 3, b"ping").unwrap();
        let mut partial = frame[..9].to_vec();
        assert!(decode(&mut partial).unwrap().is_none());
        partial.extend_from_slice(&frame[9..]);
        assert_eq!(decode(&mut partial).unwrap(), Some((3, b"ping".to_vec())));
        assert!(partial.is_empty());
        let mut huge = 1u32.to_le_bytes().to_vec();
        huge.extend(((MAX_FRAME + 1) as u32).to_le_bytes());
        assert!(decode(&mut huge).is_err());
    }
}
