use std::process::Command;

const SERVICE: &str = "smarterm-ssh";

pub fn save_password(account: &str, password: &str) -> Result<(), String> {
    // Delete existing entry first (ignore errors if not found)
    let _ = Command::new("security")
        .args(["delete-generic-password", "-a", account, "-s", SERVICE])
        .output();

    let output = Command::new("security")
        .args([
            "add-generic-password",
            "-a", account,
            "-s", SERVICE,
            "-w", password,
            "-U", // Update if exists
        ])
        .output()
        .map_err(|e| e.to_string())?;

    if output.status.success() {
        Ok(())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("Keychain save failed: {}", stderr.trim()))
    }
}

pub fn get_password(account: &str) -> Result<Option<String>, String> {
    let output = Command::new("security")
        .args([
            "find-generic-password",
            "-a", account,
            "-s", SERVICE,
            "-w",
        ])
        .output()
        .map_err(|e| e.to_string())?;

    if output.status.success() {
        let pw = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if pw.is_empty() { None } else { Some(pw) })
    } else {
        // Item not found is not an error — just means no saved password
        Ok(None)
    }
}

pub fn delete_password(account: &str) -> Result<(), String> {
    let output = Command::new("security")
        .args(["delete-generic-password", "-a", account, "-s", SERVICE])
        .output()
        .map_err(|e| e.to_string())?;

    if output.status.success() {
        Ok(())
    } else {
        // Ignore "item not found" errors
        Ok(())
    }
}
