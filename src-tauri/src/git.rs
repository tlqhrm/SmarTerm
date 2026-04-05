use serde::Serialize;
use std::process::Command;

#[derive(Serialize, Clone, Debug)]
pub struct GitStatus {
    pub branch: String,
    pub is_detached: bool,
    pub modified: u32,
    pub staged: u32,
    pub untracked: u32,
}

pub fn get_git_status(cwd: &str) -> Option<GitStatus> {
    let output = Command::new("git")
        .args(["status", "--porcelain=v2", "--branch"])
        .current_dir(cwd)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut branch = String::new();
    let mut is_detached = false;
    let mut modified: u32 = 0;
    let mut staged: u32 = 0;
    let mut untracked: u32 = 0;
    for line in stdout.lines() {
        if let Some(rest) = line.strip_prefix("# branch.head ") {
            branch = rest.to_string();
            if branch == "(detached)" {
                is_detached = true;
            }
        } else if line.starts_with("1 ") || line.starts_with("2 ") {
            let xy = line.split_whitespace().nth(1).unwrap_or("");
            let bytes = xy.as_bytes();
            if bytes.len() >= 2 {
                if bytes[0] != b'.' && bytes[0] != b'?' {
                    staged += 1;
                }
                if bytes[1] != b'.' && bytes[1] != b'?' {
                    modified += 1;
                }
            }
        } else if line.starts_with("? ") {
            untracked += 1;
        }
    }
    Some(GitStatus { branch, is_detached, modified, staged, untracked })
}
