#[cfg(target_os = "macos")]
#[macro_use]
extern crate objc;

mod pty;
mod git;
mod tunnel;
mod remote_fs;
mod keychain;

use pty::PtyState;
use tunnel::TunnelState;

struct TrayMenuItems {
    settings: tauri::menu::MenuItem<tauri::Wry>,
    quit: tauri::menu::MenuItem<tauri::Wry>,
}

fn detect_system_locale() -> &'static str {
    if let Ok(lang) = std::env::var("LANG") {
        if lang.starts_with("ko") {
            return "ko";
        }
    }
    if let Ok(lang) = std::env::var("LC_ALL") {
        if lang.starts_with("ko") {
            return "ko";
        }
    }
    "en"
}

#[tauri::command]
fn home_dir() -> Result<String, String> {
    std::env::var("HOME").map_err(|e| e.to_string())
}

#[tauri::command]
fn ssh_test(host: String, port: u16, user: String, password: Option<String>, identity: Option<String>) -> Result<String, String> {
    use std::process::{Command, Stdio};
    if let Some(ref pw) = password {
        if let Ok(status) = Command::new("which").arg("sshpass").stdout(Stdio::null()).stderr(Stdio::null()).status() {
            if status.success() {
                let output = Command::new("sshpass")
                    .arg("-p").arg(pw)
                    .arg("ssh")
                    .arg("-o").arg("StrictHostKeyChecking=no")
                    .arg("-o").arg("ConnectTimeout=5")
                    .arg("-p").arg(port.to_string())
                    .arg(format!("{}@{}", user, host))
                    .arg("echo").arg("ok")
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped())
                    .output()
                    .map_err(|e| e.to_string())?;
                if output.status.success() {
                    return Ok("ok".into());
                }
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(stderr.trim().to_string());
            }
        }
    }
    let mut cmd = Command::new("ssh");
    cmd.arg("-o").arg("BatchMode=yes")
       .arg("-o").arg("StrictHostKeyChecking=no")
       .arg("-o").arg("ConnectTimeout=5")
       .arg("-p").arg(port.to_string());
    if let Some(ref id) = identity {
        cmd.arg("-i").arg(id);
    }
    cmd.arg(format!("{}@{}", user, host))
       .arg("echo").arg("ok")
       .stdout(Stdio::piped())
       .stderr(Stdio::piped());
    let output = cmd.output().map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok("ok".into())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(stderr.trim().to_string())
    }
}

#[tauri::command]
fn pty_spawn(app: tauri::AppHandle, state: tauri::State<PtyState>, rows: u16, cols: u16, cwd: Option<String>, shell: Option<String>, env: Option<std::collections::HashMap<String, String>>) -> Result<u32, String> {
    pty::spawn_pty(&app, &state, rows, cols, cwd, shell, env)
}

#[tauri::command]
fn pty_write(state: tauri::State<PtyState>, tab_id: u32, data: String) -> Result<(), String> {
    pty::write_to_pty(&state, tab_id, &data)
}

#[tauri::command]
fn pty_resize(state: tauri::State<PtyState>, tab_id: u32, rows: u16, cols: u16) -> Result<(), String> {
    pty::resize_pty(&state, tab_id, rows, cols)
}

#[tauri::command]
fn pty_close(state: tauri::State<PtyState>, tab_id: u32) -> Result<(), String> {
    pty::close_pty(&state, tab_id)
}

static MONOSPACE_FONTS: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();

fn enumerate_monospace_fonts() -> Vec<String> {
    use core_text::font;
    use core_text::font_collection::create_for_all_families;
    use core_text::font_descriptor::{SymbolicTraitAccessors, TraitAccessors};
    use core_text::font_manager::copy_available_font_family_names;

    let mut seen = std::collections::HashSet::new();
    let mut mono_fonts = Vec::new();

    // Pass 1: Descriptor symbolic trait — catches fonts where specific faces
    // (not the default) are monospace (e.g. Osaka-Mono face of Osaka family)
    let collection = create_for_all_families();
    if let Some(descriptors) = collection.get_descriptors() {
        for i in 0..descriptors.len() {
            let desc = descriptors.get(i).unwrap();
            if desc.traits().symbolic_traits().is_monospace() {
                let family = desc.family_name();
                if seen.insert(family.clone()) {
                    mono_fonts.push(family);
                }
            }
        }
    }

    // Pass 2: For families not caught above, create an actual CTFont and check
    // both the font-level monospace trait and glyph advance equality
    let families = copy_available_font_family_names();
    for family_cfstr in families.iter() {
        let name = family_cfstr.to_string();
        if seen.contains(&name) {
            continue;
        }
        let Ok(ct_font) = font::new_from_name(&name, 12.0) else {
            continue;
        };
        if ct_font.symbolic_traits().is_monospace() || is_fixed_pitch(&ct_font) {
            seen.insert(name.clone());
            mono_fonts.push(name);
        }
    }

    // Pass 3: Probe well-known monospace fonts that macOS hides from enumeration
    // but are still usable via CSS font-family (e.g. classic Courier)
    for name in &["Courier"] {
        if seen.contains(*name) {
            continue;
        }
        if let Ok(f) = font::new_from_name(name, 12.0) {
            if f.family_name() == *name && f.symbolic_traits().is_monospace() {
                seen.insert(name.to_string());
                mono_fonts.push(name.to_string());
            }
        }
    }

    mono_fonts.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    if mono_fonts.is_empty() {
        mono_fonts.push("monospace".into());
    }
    mono_fonts
}

/// Check if a font has fixed-width glyphs by comparing advances of
/// narrow ('i'), wide ('M'), and digit ('0') characters.
fn is_fixed_pitch(ct_font: &core_text::font::CTFont) -> bool {
    use core_graphics::geometry::CGSize;

    let chars: [u16; 3] = ['i' as u16, 'M' as u16, '0' as u16];
    let mut glyphs: [u16; 3] = [0; 3];

    let ok = unsafe {
        ct_font.get_glyphs_for_characters(chars.as_ptr(), glyphs.as_mut_ptr(), 3)
    };
    if !ok || glyphs.iter().any(|&g| g == 0) {
        return false;
    }

    let mut advances = [CGSize::new(0.0, 0.0); 3];
    unsafe {
        ct_font.get_advances_for_glyphs(
            0, // kCTFontOrientationDefault
            glyphs.as_ptr(),
            advances.as_mut_ptr(),
            3,
        );
    }

    let w = advances[0].width;
    w > 0.0 && advances[1..].iter().all(|a| (a.width - w).abs() < 0.5)
}

#[tauri::command]
fn list_monospace_fonts() -> Vec<String> {
    // Non-blocking: return cached list or empty vec (frontend listens for "fonts-loaded" event)
    MONOSPACE_FONTS.get().cloned().unwrap_or_default()
}

fn settings_position(app: &tauri::AppHandle) -> Option<(f64, f64)> {
    use tauri::Manager;
    let main_win = app.get_webview_window("main")?;
    let scale = main_win.scale_factor().ok().unwrap_or(1.0);
    let pos = main_win.outer_position().ok()?;
    let size = main_win.outer_size().ok()?;
    // physical → logical
    let win_x = pos.x as f64 / scale;
    let win_y = pos.y as f64 / scale;
    let win_w = size.width as f64 / scale;
    let win_h = size.height as f64 / scale;
    let sw = 680.0_f64;
    let sh = 520.0_f64;
    let x = win_x + (win_w - sw) / 2.0;
    let y = win_y + (win_h - sh) / 2.0;
    Some((x, y))
}

#[tauri::command]
fn open_settings(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    if let Some(win) = app.get_webview_window("settings") {
        win.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut builder = tauri::WebviewWindowBuilder::new(
        &app,
        "settings",
        tauri::WebviewUrl::App("index.html?settings".into()),
    )
    .title("Settings")
    .inner_size(680.0, 520.0)
    .resizable(true);
    if let Some((x, y)) = settings_position(&app) {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

fn do_open_settings(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.set_focus();
        return;
    }
    let mut builder = tauri::WebviewWindowBuilder::new(
        app,
        "settings",
        tauri::WebviewUrl::App("index.html?settings".into()),
    )
    .title("Settings")
    .inner_size(680.0, 520.0)
    .resizable(true);
    if let Some((x, y)) = settings_position(app) {
        builder = builder.position(x, y);
    } else {
        builder = builder.center();
    }
    let _ = builder.build();
}

fn build_app_menu(handle: &tauri::AppHandle, locale: &str) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem, Submenu, PredefinedMenuItem};

    let (about, settings, hide, hide_others, show_all, quit) = if locale == "ko" {
        ("SmarTerm에 관하여", "설정…", "SmarTerm 숨기기", "기타 숨기기", "모두 보기", "SmarTerm 종료")
    } else {
        ("About SmarTerm", "Settings…", "Hide SmarTerm", "Hide Others", "Show All", "Quit SmarTerm")
    };

    let app_submenu = Submenu::with_items(handle, "SmarTerm", true, &[
        &PredefinedMenuItem::about(handle, Some(about), None)?,
        &PredefinedMenuItem::separator(handle)?,
        &MenuItem::with_id(handle, "app-settings", settings, true, Some("CmdOrCtrl+,"))?,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::hide(handle, Some(hide))?,
        &PredefinedMenuItem::hide_others(handle, Some(hide_others))?,
        &PredefinedMenuItem::show_all(handle, Some(show_all))?,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::quit(handle, Some(quit))?,
    ])?;

    let edit_label = if locale == "ko" { "편집" } else { "Edit" };
    let (undo_label, copy_label, paste_label, select_all_label) = if locale == "ko" {
        ("실행 취소", "복사", "붙여넣기", "전체 선택")
    } else {
        ("Undo", "Copy", "Paste", "Select All")
    };
    let edit_submenu = Submenu::with_items(handle, edit_label, true, &[
        &MenuItem::with_id(handle, "edit-undo", undo_label, true, Some("CmdOrCtrl+Z"))?,
        &PredefinedMenuItem::separator(handle)?,
        &PredefinedMenuItem::cut(handle, None)?,
        &MenuItem::with_id(handle, "edit-copy", copy_label, true, Some("CmdOrCtrl+C"))?,
        &MenuItem::with_id(handle, "edit-paste", paste_label, true, Some("CmdOrCtrl+V"))?,
        &MenuItem::with_id(handle, "edit-select-all", select_all_label, true, Some("CmdOrCtrl+A"))?,
    ])?;

    Menu::with_items(handle, &[&app_submenu, &edit_submenu])
}

#[tauri::command]
fn git_status(cwd: String) -> Option<git::GitStatus> {
    git::get_git_status(&cwd)
}

#[tauri::command]
fn tunnel_start(state: tauri::State<TunnelState>, config: tunnel::TunnelInfo, password: Option<String>) -> Result<tunnel::TunnelInfo, String> {
    tunnel::start_tunnel(&state, config, password)
}

#[tauri::command]
fn tunnel_stop(state: tauri::State<TunnelState>, id: String) -> Result<(), String> {
    tunnel::stop_tunnel(&state, &id)
}

#[tauri::command]
fn tunnel_list(state: tauri::State<TunnelState>) -> Vec<tunnel::TunnelInfo> {
    tunnel::list_tunnels(&state)
}

#[tauri::command]
fn remote_ls(host: String, user: Option<String>, port: Option<u16>, path: String, identity: Option<String>) -> Result<Vec<remote_fs::RemoteEntry>, String> {
    remote_fs::remote_ls(&host, user.as_deref(), port, &path, identity.as_deref())
}

#[tauri::command]
fn list_ssh_keys(dir: Option<String>) -> Vec<SshKeyInfo> {
    let home = std::env::var("HOME").unwrap_or_default();
    let ssh_dir = match dir {
        Some(ref d) if !d.is_empty() => std::path::PathBuf::from(d),
        _ => std::path::Path::new(&home).join(".ssh"),
    };

    // Parse ~/.ssh/config for IdentityFile → Host mappings
    let config_hosts = parse_ssh_config(&ssh_dir);

    let mut keys = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&ssh_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() { continue; }
            let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
            if name.starts_with('.') || name == "known_hosts" || name == "known_hosts.old"
                || name == "config" || name == "authorized_keys"
                || name.ends_with(".pub") { continue; }
            if let Ok(content) = std::fs::read_to_string(&path) {
                let first_line = content.lines().next().unwrap_or_default();
                let has_pub = std::path::Path::new(&format!("{}.pub", path.display())).exists();
                if has_pub || first_line.contains("PRIVATE KEY") || first_line.contains("BEGIN OPENSSH") {
                    let path_str = path.to_string_lossy().to_string();
                    let hosts = config_hosts.get(&path_str).cloned().unwrap_or_default();
                    keys.push(SshKeyInfo {
                        name: name.clone(),
                        path: path_str,
                        has_pub,
                        hosts,
                    });
                }
            }
        }
    }
    keys.sort_by(|a, b| a.name.cmp(&b.name));
    keys
}

fn parse_ssh_config(ssh_dir: &std::path::Path) -> std::collections::HashMap<String, Vec<SshConfigHost>> {
    let config_path = ssh_dir.join("config");
    let mut map: std::collections::HashMap<String, Vec<SshConfigHost>> = std::collections::HashMap::new();
    let content = match std::fs::read_to_string(&config_path) {
        Ok(c) => c,
        Err(_) => return map,
    };

    let home = std::env::var("HOME").unwrap_or_default();
    let mut current_alias = String::new();
    let mut current_host = String::new();
    let mut current_user = String::new();
    let mut current_port = String::new();
    let mut current_identity = String::new();
    let mut in_block = false;

    let flush = |alias: &str, host: &str, user: &str, port: &str, identity: &str, map: &mut std::collections::HashMap<String, Vec<SshConfigHost>>| {
        if !identity.is_empty() && !host.is_empty() {
            let entry = SshConfigHost {
                alias: alias.to_string(),
                hostname: host.to_string(),
                user: if user.is_empty() { None } else { Some(user.to_string()) },
                port: if port.is_empty() { None } else { port.parse().ok() },
            };
            map.entry(identity.to_string()).or_default().push(entry);
        }
    };

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') { continue; }

        if let Some(rest) = trimmed.strip_prefix("Host ").or_else(|| trimmed.strip_prefix("Host\t")) {
            if in_block {
                flush(&current_alias, &current_host, &current_user, &current_port, &current_identity, &mut map);
            }
            current_alias = rest.trim().to_string();
            current_host.clear();
            current_user.clear();
            current_port.clear();
            current_identity.clear();
            in_block = true;
        } else if in_block {
            let parts: Vec<&str> = trimmed.splitn(2, |c: char| c == ' ' || c == '\t').collect();
            if parts.len() == 2 {
                let key = parts[0].to_lowercase();
                let val = parts[1].trim();
                match key.as_str() {
                    "hostname" => current_host = val.to_string(),
                    "user" => current_user = val.to_string(),
                    "port" => current_port = val.to_string(),
                    "identityfile" => {
                        current_identity = val.replace("~", &home);
                    }
                    _ => {}
                }
            }
        }
    }
    if in_block {
        flush(&current_alias, &current_host, &current_user, &current_port, &current_identity, &mut map);
    }

    map
}

#[derive(serde::Serialize, Clone)]
struct SshConfigHost {
    alias: String,
    hostname: String,
    user: Option<String>,
    port: Option<u16>,
}

#[derive(serde::Serialize)]
struct SshKeyInfo {
    name: String,
    path: String,
    has_pub: bool,
    hosts: Vec<SshConfigHost>,
}

#[tauri::command]
fn keychain_save(account: String, password: String) -> Result<(), String> {
    keychain::save_password(&account, &password)
}

#[tauri::command]
fn keychain_get(account: String) -> Result<Option<String>, String> {
    keychain::get_password(&account)
}

#[tauri::command]
fn keychain_delete(account: String) -> Result<(), String> {
    keychain::delete_password(&account)
}

#[tauri::command]
fn set_menu_locale(app: tauri::AppHandle, locale: String) -> Result<(), String> {
    use tauri::Manager;

    // Rebuild app menu bar
    let menu = build_app_menu(&app, &locale).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;

    // Update tray menu item labels
    let items = app.state::<TrayMenuItems>();
    let (settings_text, quit_text) = if locale == "ko" {
        ("설정…", "SmarTerm 종료")
    } else {
        ("Settings…", "Quit SmarTerm")
    };
    items.settings.set_text(settings_text).map_err(|e| e.to_string())?;
    items.quit.set_text(quit_text).map_err(|e| e.to_string())?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(PtyState::new())
        .manage(TunnelState::new())
        .invoke_handler(tauri::generate_handler![pty_spawn, pty_write, pty_resize, pty_close, open_settings, list_monospace_fonts, set_menu_locale, git_status, tunnel_start, tunnel_stop, tunnel_list, remote_ls, list_ssh_keys, keychain_save, keychain_get, keychain_delete, home_dir, ssh_test])
        .menu(|handle| {
            build_app_menu(handle, detect_system_locale())
        })
        .on_menu_event(|app, event| {
            use tauri::Emitter;
            match event.id.as_ref() {
                "app-settings" => do_open_settings(app),
                "edit-undo" => { let _ = app.emit("menu-undo", ()); }
                "edit-copy" => { let _ = app.emit("menu-copy", ()); }
                "edit-paste" => { let _ = app.emit("menu-paste", ()); }
                "edit-select-all" => { let _ = app.emit("menu-select-all", ()); }
                _ => {}
            }
        })
        .setup(|app| {
            use tauri::tray::TrayIconBuilder;
            use tauri::menu::{Menu, MenuItem};
            use tauri::Manager;

            // Disable macOS press-and-hold accent popup (enable key repeat)
            // Must run synchronously BEFORE WebView processes any key events
            // Disable macOS press-and-hold accent popup for this app
            #[cfg(target_os = "macos")]
            {
                use cocoa_foundation::base::{id, nil};
                use cocoa_foundation::foundation::NSString;
                unsafe {
                    let defaults: id = msg_send![class!(NSUserDefaults), standardUserDefaults];
                    let key: id = NSString::alloc(nil).init_str("ApplePressAndHoldEnabled");
                    let _: () = msg_send![defaults, setBool:false forKey:key];
                }
            }

            let locale = detect_system_locale();
            let settings_label = if locale == "ko" { "설정…" } else { "Settings…" };
            let quit_label = if locale == "ko" { "SmarTerm 종료" } else { "Quit SmarTerm" };

            let settings_item = MenuItem::with_id(app, "settings", settings_label, true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&settings_item, &quit_item])?;

            app.manage(TrayMenuItems { settings: settings_item, quit: quit_item });

            TrayIconBuilder::new()
                .icon(app.default_window_icon().cloned().unwrap())
                .menu(&menu)
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
                        "settings" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                            do_open_settings(app);
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            // Pre-load monospace font list in background; emit event when ready
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                use tauri::Emitter;
                let fonts = enumerate_monospace_fonts();
                let _ = MONOSPACE_FONTS.set(fonts.clone());
                let _ = app_handle.emit("fonts-loaded", fonts);
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
