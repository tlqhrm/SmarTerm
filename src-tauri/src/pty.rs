use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use std::collections::HashMap;
use std::io::Write;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

struct PtySession {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
}

pub struct PtyState {
    sessions: Arc<Mutex<HashMap<u32, PtySession>>>,
    next_id: AtomicU32,
}

impl PtyState {
    pub fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            next_id: AtomicU32::new(1),
        }
    }
}

#[derive(serde::Serialize, Clone)]
struct PtyOutputPayload {
    tab_id: u32,
    data: String,
}

pub fn spawn_pty(
    app: &AppHandle,
    state: &PtyState,
    rows: u16,
    cols: u16,
    cwd: Option<String>,
    shell: Option<String>,
    env: Option<HashMap<String, String>>,
) -> Result<u32, String> {
    let tab_id = state.next_id.fetch_add(1, Ordering::Relaxed);

    let pty_system = native_pty_system();

    let pair = pty_system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;

    let shell = shell.unwrap_or_else(|| std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string()));

    let mut cmd = CommandBuilder::new(&shell);
    cmd.arg("-l");
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");

    let lang = std::env::var("LANG").unwrap_or_else(|_| "en_US.UTF-8".to_string());
    cmd.env("LANG", &lang);
    cmd.env("LC_ALL", &lang);

    if let Some(extra_env) = env {
        for (k, v) in extra_env {
            cmd.env(k, v);
        }
    }

    let working_dir = cwd
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_dir())
        .or_else(dirs_home);
    if let Some(dir) = working_dir {
        cmd.cwd(dir);
    }

    let _child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| e.to_string())?;

    drop(pair.slave);

    let writer = pair
        .master
        .take_writer()
        .map_err(|e| e.to_string())?;

    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| e.to_string())?;

    state.sessions.lock().unwrap().insert(tab_id, PtySession {
        writer,
        master: pair.master,
    });

    let app_handle = app.clone();

    // Read PTY output — handle UTF-8 multibyte boundary splits
    std::thread::spawn(move || {
        let mut reader = reader;
        let mut buf = vec![0u8; 8192];
        let mut pending = Vec::new();

        loop {
            match std::io::Read::read(&mut reader, &mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);

                    let valid_up_to = match std::str::from_utf8(&pending) {
                        Ok(_) => pending.len(),
                        Err(e) => e.valid_up_to(),
                    };

                    if valid_up_to > 0 {
                        let output = String::from_utf8_lossy(&pending[..valid_up_to]).to_string();
                        let _ = app_handle.emit("pty-output", PtyOutputPayload {
                            tab_id,
                            data: output,
                        });
                        pending.drain(..valid_up_to);
                    }
                }
                Err(_) => break,
            }
        }

        let _ = app_handle.emit("pty-exit", tab_id);
    });

    Ok(tab_id)
}

pub fn write_to_pty(state: &PtyState, tab_id: u32, data: &str) -> Result<(), String> {
    let mut sessions = state.sessions.lock().unwrap();
    if let Some(session) = sessions.get_mut(&tab_id) {
        session.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
        session.writer.flush().map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn resize_pty(state: &PtyState, tab_id: u32, rows: u16, cols: u16) -> Result<(), String> {
    let sessions = state.sessions.lock().unwrap();
    if let Some(session) = sessions.get(&tab_id) {
        session
            .master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn close_pty(state: &PtyState, tab_id: u32) -> Result<(), String> {
    state.sessions.lock().unwrap().remove(&tab_id);
    Ok(())
}

fn dirs_home() -> Option<std::path::PathBuf> {
    std::env::var("HOME").ok().map(std::path::PathBuf::from)
}
