use std::process::Command;

#[derive(serde::Serialize, Clone)]
pub struct RemoteEntry {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub permissions: String,
    pub modified: String,
}

pub fn remote_ls(
    host: &str,
    user: Option<&str>,
    port: Option<u16>,
    path: &str,
    identity: Option<&str>,
) -> Result<Vec<RemoteEntry>, String> {
    let mut cmd = Command::new("ssh");

    cmd.arg("-o").arg("StrictHostKeyChecking=accept-new");
    cmd.arg("-o").arg("ConnectTimeout=5");
    cmd.arg("-o").arg("BatchMode=yes");

    if let Some(port) = port {
        cmd.arg("-p").arg(port.to_string());
    }

    if let Some(identity) = identity {
        cmd.arg("-i").arg(identity);
    }

    let target = match user {
        Some(u) => format!("{}@{}", u, host),
        None => host.to_string(),
    };
    cmd.arg(&target);

    // Use ls -la with machine-readable time format
    let escaped_path = path.replace('\'', "'\\''");
    cmd.arg(format!("ls -la --time-style=long-iso '{}' 2>/dev/null || ls -la '{}'", escaped_path, escaped_path));

    let output = cmd.output().map_err(|e| format!("SSH command failed: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Remote ls failed: {}", stderr.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = Vec::new();

    for line in stdout.lines().skip(1) {
        // skip "total N" line
        if line.starts_with("total ") {
            continue;
        }
        let entry = parse_ls_line(line);
        if let Some(entry) = entry {
            if entry.name != "." && entry.name != ".." {
                entries.push(entry);
            }
        }
    }

    // Sort: directories first, then alphabetical
    entries.sort_by(|a, b| {
        b.is_dir.cmp(&a.is_dir).then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}

fn parse_ls_line(line: &str) -> Option<RemoteEntry> {
    let parts: Vec<&str> = line.splitn(9, char::is_whitespace)
        .filter(|s| !s.is_empty())
        .collect();

    if parts.len() < 8 {
        return None;
    }

    let permissions = parts[0].to_string();
    let is_dir = permissions.starts_with('d');
    let size: u64 = parts[4].parse().unwrap_or(0);

    // Name is everything after the date/time fields
    // Try to find name (last field, which may contain spaces)
    let name = if parts.len() >= 9 {
        parts[8].to_string()
    } else {
        parts[parts.len() - 1].to_string()
    };

    // Handle symlinks: "name -> target"
    let display_name = if let Some(idx) = name.find(" -> ") {
        name[..idx].to_string()
    } else {
        name
    };

    let modified = format!("{} {}", parts[5], parts[6]);

    Some(RemoteEntry {
        name: display_name,
        is_dir,
        size,
        permissions,
        modified,
    })
}
