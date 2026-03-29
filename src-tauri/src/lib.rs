mod pty;

use pty::PtyState;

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
fn pty_spawn(app: tauri::AppHandle, state: tauri::State<PtyState>, rows: u16, cols: u16, cwd: Option<String>) -> Result<u32, String> {
    pty::spawn_pty(&app, &state, rows, cols, cwd)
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

    Menu::with_items(handle, &[&app_submenu])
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
        .manage(PtyState::new())
        .invoke_handler(tauri::generate_handler![pty_spawn, pty_write, pty_resize, pty_close, open_settings, list_monospace_fonts, set_menu_locale])
        .menu(|handle| {
            build_app_menu(handle, detect_system_locale())
        })
        .on_menu_event(|app, event| {
            if event.id.as_ref() == "app-settings" {
                do_open_settings(app);
            }
        })
        .setup(|app| {
            use tauri::tray::TrayIconBuilder;
            use tauri::menu::{Menu, MenuItem};
            use tauri::Manager;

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
