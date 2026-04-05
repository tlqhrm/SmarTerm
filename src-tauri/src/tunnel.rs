use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

pub struct TunnelState {
    tunnels: Mutex<HashMap<String, TunnelEntry>>,
}

struct TunnelEntry {
    child: Child,
    config: TunnelInfo,
    askpass_path: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct TunnelInfo {
    pub id: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub ssh_host: String,
    pub ssh_user: Option<String>,
    pub ssh_port: Option<u16>,
    pub identity_file: Option<String>,
    pub active: bool,
}

impl TunnelState {
    pub fn new() -> Self {
        Self {
            tunnels: Mutex::new(HashMap::new()),
        }
    }
}

pub fn start_tunnel(state: &TunnelState, config: TunnelInfo, password: Option<String>) -> Result<TunnelInfo, String> {
    let mut cmd = Command::new("ssh");
    cmd.arg("-N"); // no remote command
    cmd.arg("-L");
    cmd.arg(format!(
        "{}:{}:{}",
        config.local_port, config.remote_host, config.remote_port
    ));

    if let Some(ref user) = config.ssh_user {
        cmd.arg("-l");
        cmd.arg(user);
    }

    if let Some(port) = config.ssh_port {
        cmd.arg("-p");
        cmd.arg(port.to_string());
    }

    if let Some(ref identity) = config.identity_file {
        cmd.arg("-i");
        cmd.arg(identity);
    }

    // Don't prompt for host key
    cmd.arg("-o");
    cmd.arg("StrictHostKeyChecking=accept-new");

    // Exit on forward failure
    cmd.arg("-o");
    cmd.arg("ExitOnForwardFailure=yes");

    cmd.arg(&config.ssh_host);

    // Password auth via SSH_ASKPASS
    let mut askpass_file: Option<String> = None;
    if let Some(ref pw) = password {
        let path = format!("/tmp/smarterm-askpass-{}.sh", config.id);
        let script = format!("#!/bin/bash\necho '{}'", pw.replace('\'', "'\\''"));
        fs::write(&path, &script).map_err(|e| format!("Failed to write askpass script: {}", e))?;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700))
            .map_err(|e| format!("Failed to set askpass permissions: {}", e))?;

        cmd.env("SSH_ASKPASS", &path);
        cmd.env("SSH_ASKPASS_REQUIRE", "force");
        cmd.env("DISPLAY", ":0");
        askpass_file = Some(path);

        cmd.stdin(Stdio::null());
    } else {
        cmd.stdin(Stdio::null());
    }

    cmd.stdout(Stdio::null());
    cmd.stderr(Stdio::null());

    let child = cmd.spawn().map_err(|e| format!("Failed to start tunnel: {}", e))?;

    let mut result = config.clone();
    result.active = true;

    let entry = TunnelEntry {
        child,
        config: result.clone(),
        askpass_path: askpass_file,
    };

    state
        .tunnels
        .lock()
        .unwrap()
        .insert(config.id.clone(), entry);

    Ok(result)
}

pub fn stop_tunnel(state: &TunnelState, id: &str) -> Result<(), String> {
    let mut tunnels = state.tunnels.lock().unwrap();
    if let Some(mut entry) = tunnels.remove(id) {
        let _ = entry.child.kill();
        let _ = entry.child.wait();
        if let Some(ref path) = entry.askpass_path {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

pub fn list_tunnels(state: &TunnelState) -> Vec<TunnelInfo> {
    let mut tunnels = state.tunnels.lock().unwrap();
    let mut result = Vec::new();
    let mut dead_ids = Vec::new();

    for (id, entry) in tunnels.iter_mut() {
        // Check if process is still alive
        match entry.child.try_wait() {
            Ok(Some(_)) => {
                // Process exited
                dead_ids.push(id.clone());
            }
            _ => {
                result.push(entry.config.clone());
            }
        }
    }

    for id in dead_ids {
        tunnels.remove(&id);
    }

    result
}

pub fn cleanup_all(state: &TunnelState) {
    let mut tunnels = state.tunnels.lock().unwrap();
    for (_, mut entry) in tunnels.drain() {
        let _ = entry.child.kill();
        let _ = entry.child.wait();
        if let Some(ref path) = entry.askpass_path {
            let _ = fs::remove_file(path);
        }
    }
}
